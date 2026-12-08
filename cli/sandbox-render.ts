/**
 * Render worker entrypoint executed inside an ephemeral Vercel Sandbox microVM.
 *
 * Reads a JSON job manifest, stages the project JSON + referenced assets from presigned
 * Private Vercel Blob URLs into the workspace, starts the zero-overhead static render server
 * (`dist/render.html`), runs `runRenderJob` with Linux SwiftShader WebGL enabled, streams
 * progress callbacks back to the API, uploads finished MP4 / ProRes / stills / manifest.json
 * directly to Private Vercel Blob (bypassing Function payload limits), and writes result.json.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { put as blobPut } from '@vercel/blob';
import type { RenderJobSpec, RenderProgress } from '../src/engine/contracts';
import type { Project } from '../src/engine/schema';
import { runRenderJob } from '../server/render/renderJob';
import { startStaticRenderServer } from '../server/render/staticServer';
import type { RenderArtifact } from '../server/storage/types';

export interface SandboxJobManifest {
  jobId: string;
  projectId: string;
  project: Project;
  spec: RenderJobSpec;
  assetDownloads: Array<{ logicalPath: string; url: string }>;
  callbackUrl?: string;
  callbackSecret?: string;
  uploadToBlob: boolean;
  publicBaseUrl?: string;
  previewOnly?: boolean;
}

export interface SandboxJobOutput {
  jobId: string;
  artifacts: RenderArtifact[];
  previewFrames?: Array<{ frame: number; base64Png: string; blobPathname?: string }>;
  manifests: string[];
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
};

function mimeForFile(filePath: string): string {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function parseArgs(argv: string[]): { manifestPath: string; resultPath: string; workRoot: string } {
  let manifestPath = '/vercel/sandbox/job-manifest.json';
  let resultPath = '/vercel/sandbox/result.json';
  let workRoot = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--manifest' && argv[i + 1]) manifestPath = argv[++i]!;
    else if (argv[i] === '--result' && argv[i + 1]) resultPath = argv[++i]!;
    else if (argv[i] === '--root' && argv[i + 1]) workRoot = argv[++i]!;
  }
  return { manifestPath, resultPath, workRoot };
}

async function downloadAssets(workRoot: string, downloads: SandboxJobManifest['assetDownloads']): Promise<void> {
  const concurrency = 4;
  let idx = 0;
  async function worker(): Promise<void> {
    while (idx < downloads.length) {
      const item = downloads[idx++]!;
      const dest = path.join(workRoot, item.logicalPath.replace(/^\/+/, ''));
      const exists = await fs.stat(dest).then((s) => s.isFile() && s.size > 0, () => false);
      if (exists) continue;
      await fs.mkdir(path.dirname(dest), { recursive: true });
      const res = await fetch(item.url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) {
        throw new Error(`Failed to fetch staged asset ${item.logicalPath}: HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.writeFile(dest, buf);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, downloads.length)) }, () => worker()));
}

async function postProgress(manifest: SandboxJobManifest, progress: RenderProgress): Promise<void> {
  if (!manifest.callbackUrl || !manifest.callbackSecret) return;
  try {
    await fetch(manifest.callbackUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-muse-internal-secret': manifest.callbackSecret,
      },
      body: JSON.stringify({ jobId: manifest.jobId, progress }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Non-fatal: final result is returned directly through Sandbox result.json.
  }
}

async function collectFiles(paths: string[]): Promise<string[]> {
  const files: string[] = [];
  for (const p of paths) {
    const stat = await fs.stat(p).catch(() => null);
    if (!stat) continue;
    if (stat.isFile()) {
      files.push(p);
    } else if (stat.isDirectory()) {
      const entries = await fs.readdir(p);
      for (const name of entries.sort()) {
        const sub = path.join(p, name);
        const s = await fs.stat(sub).catch(() => null);
        if (s?.isFile()) files.push(sub);
      }
    }
  }
  return files;
}

async function main(): Promise<void> {
  const { manifestPath, resultPath, workRoot } = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as SandboxJobManifest;

  process.env.MUSE_CHROMIUM_SWIFTSHADER = '1';
  process.env.MUSE_RENDER_STATIC = '1';

  const projectRel = `projects/${manifest.projectId}.muse.json`;
  const projectAbs = path.join(workRoot, projectRel);
  await fs.mkdir(path.dirname(projectAbs), { recursive: true });
  await fs.writeFile(projectAbs, JSON.stringify(manifest.project, null, 2));

  await postProgress(manifest, { jobId: manifest.jobId, phase: 'preparing', message: `Downloading ${manifest.assetDownloads.length} asset(s)` });
  await downloadAssets(workRoot, manifest.assetDownloads);

  const staticServer = await startStaticRenderServer({ repoRoot: workRoot });
  const outDir = path.join(workRoot, 'exports', manifest.jobId);

  let lastReport = 0;
  try {
    const renderResult = await runRenderJob(
      {
        ...manifest.spec,
        projectPath: projectAbs,
        outDir,
      },
      (p) => {
        const now = Date.now();
        if (p.phase === 'done' || p.phase === 'error' || now - lastReport >= 1000) {
          lastReport = now;
          void postProgress(manifest, p);
        }
      },
      { jobId: manifest.jobId, baseUrl: staticServer.url },
    );

    const allFiles = await collectFiles([...renderResult.outputs, ...renderResult.manifests]);
    const uniqueFiles = [...new Set(allFiles)];

    const artifacts: RenderArtifact[] = [];
    const previewFrames: Array<{ frame: number; base64Png: string; blobPathname?: string }> = [];

    for (const absFile of uniqueFiles) {
      const rel = path.relative(outDir, absFile).split(path.sep).join('/');
      const base = path.basename(absFile);
      const ext = path.extname(base).toLowerCase();
      const kind: RenderArtifact['kind'] =
        ext === '.mp4' ? 'mp4' : ext === '.mov' ? 'prores' : ext === '.json' ? 'manifest' : 'still';
      const stat = await fs.stat(absFile);

      let blobPathname: string | undefined;
      if (manifest.uploadToBlob && (kind !== 'still' || rel.includes('/stills/') || manifest.previewOnly)) {
        const targetBlobPath = `exports/${manifest.jobId}/${rel}`;
        const buf = await fs.readFile(absFile);
        const putRes = await blobPut(targetBlobPath, buf, {
          access: 'private',
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: mimeForFile(absFile),
          multipart: buf.byteLength > 8 * 1024 * 1024,
        });
        blobPathname = putRes.pathname;

        if (manifest.previewOnly && ext === '.png') {
          const frameMatch = /_(\d{6})\.png$/.exec(base);
          previewFrames.push({
            frame: frameMatch ? Number(frameMatch[1]) : previewFrames.length,
            base64Png: buf.toString('base64'),
            blobPathname,
          });
        }
      } else if (manifest.previewOnly && ext === '.png') {
        const buf = await fs.readFile(absFile);
        const frameMatch = /_(\d{6})\.png$/.exec(base);
        previewFrames.push({
          frame: frameMatch ? Number(frameMatch[1]) : previewFrames.length,
          base64Png: buf.toString('base64'),
        });
      }

      if (kind !== 'still' || rel.includes('/stills/') || manifest.previewOnly) {
        artifacts.push({
          name: base,
          label: rel,
          kind,
          ...(blobPathname ? { blobPathname } : { localPath: absFile }),
          downloadUrl: `/api/render/${encodeURIComponent(manifest.jobId)}/download/${encodeURIComponent(base)}`,
          sizeBytes: stat.size,
        });
      }
    }

    const output: SandboxJobOutput = {
      jobId: manifest.jobId,
      artifacts,
      ...(manifest.previewOnly ? { previewFrames } : {}),
      manifests: renderResult.manifests,
    };
    await fs.writeFile(resultPath, JSON.stringify(output, null, 2));
    console.log(`[sandbox-render] Finished ${manifest.jobId}: ${artifacts.length} artifact(s)`);
  } finally {
    await staticServer.close().catch(() => undefined);
  }
}

main().catch((err: unknown) => {
  console.error(`[sandbox-render] Fatal: ${err instanceof Error ? err.stack || err.message : String(err)}`);
  process.exit(1);
});
