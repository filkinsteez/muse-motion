/**
 * Durable Vercel Workflow for on-demand cloud video rendering via Vercel Sandbox.
 *
 * Orchestrates 3 steps:
 *   1. `prepareRenderStep` — reads the project from Neon Postgres and signs short-lived
 *      Private Vercel Blob download URLs for every referenced asset + OptimisticAIVF.ttf.
 *   2. `executeRenderInSandboxStep` — boots an ephemeral Firecracker microVM from the
 *      pre-baked VCR render image (`docker/render.Dockerfile`), runs `cli/sandbox-render.ts`
 *      (Playwright Chromium + Linux SwiftShader WebGL + 180° motion blur + ffmpeg), uploads
 *      outputs directly to Private Vercel Blob, and always stops the VM in `finally`.
 *   3. `finalizeRenderStep` — records output artifact URLs into Neon `render_jobs`.
 */
import Module, { createRequire } from 'node:module';
import type { Sandbox as SandboxClass } from '@vercel/sandbox';
import { FatalError, RetryableError } from 'workflow';
import type { SandboxJobManifest, SandboxJobOutput } from '../../cli/sandbox-render';
import type { PreviewFrameResult } from '../../mcp/tools';
import type { FormatId, Project } from '../../src/engine/schema.js';
import type { LayerId, RenderJobSpec } from '../../src/engine/contracts.js';
import { OPTIMISTIC_FONT_URL } from '../../src/styles/text.js';
import { resolveRepoRoot } from '../projects.js';
import { createCloudStorageAdapter } from '../storage/cloudStore.js';
import type { RenderArtifact, StorageAdapter } from '../storage/types.js';

/**
 * Lazy-loads `@vercel/sandbox` so routine API routes never pay its cold-start cost, and pre-seeds
 * Node's CJS module cache for `@workflow/serde` (which exports only two `Symbol.for()` constants)
 * so CJS `@vercel/drives` (re-exported by `@vercel/sandbox@5.2.0`) does not trigger
 * `ERR_REQUIRE_ESM` under Vercel Fluid Compute's bytecode loader (`/opt/rust/bytecode.js`).
 */
async function loadSandbox(): Promise<typeof SandboxClass> {
  try {
    const req = createRequire(import.meta.url);
    const cache = (Module as unknown as { _cache?: Record<string, unknown> })._cache;
    if (cache) {
      const serdeExports = {
        WORKFLOW_SERIALIZE: Symbol.for('workflow-serialize'),
        WORKFLOW_DESERIALIZE: Symbol.for('workflow-deserialize'),
      };
      const resolvers: Array<() => string> = [
        () => req.resolve('@workflow/serde'),
        () => createRequire(req.resolve('@vercel/drives')).resolve('@workflow/serde'),
      ];
      for (const resolvePath of resolvers) {
        try {
          const serdePath = resolvePath();
          if (!cache[serdePath]) {
            cache[serdePath] = { id: serdePath, filename: serdePath, loaded: true, exports: serdeExports };
          }
        } catch {
          // Ignore if a candidate resolution path doesn't exist.
        }
      }
    }
  } catch {
    // Non-fatal: fall through to standard ESM import.
  }
  const mod = await import('@vercel/sandbox');
  return mod.Sandbox;
}

export interface CloudRenderWorkflowInput {
  jobId: string;
  projectId: string;
  spec: RenderJobSpec;
  publicBaseUrl: string;
  previewOnly?: boolean;
}

export interface PreparedRenderPayload {
  jobId: string;
  projectId: string;
  project: Project;
  spec: RenderJobSpec;
  assetDownloads: Array<{ logicalPath: string; url: string }>;
  publicBaseUrl: string;
  previewOnly?: boolean;
}

const DEFAULT_SANDBOX_VCPUS = 4;
const DEFAULT_SANDBOX_TIMEOUT_MS = 20 * 60_000;

function collectProjectAssetPaths(project: Project): string[] {
  const paths = new Set<string>();
  for (const asset of project.assets) {
    if (asset.path) paths.add(asset.path.replace(/^\/+/, ''));
  }
  paths.add(OPTIMISTIC_FONT_URL.replace(/^\/+/, ''));
  return [...paths];
}

function getStorage(explicit?: StorageAdapter): StorageAdapter {
  return explicit ?? createCloudStorageAdapter({ repoRoot: resolveRepoRoot() });
}

export async function prepareRenderStep(
  input: CloudRenderWorkflowInput,
  storageOverride?: StorageAdapter,
): Promise<PreparedRenderPayload> {
  'use step';
  console.log(`[renderWorkflow] prepareRenderStep start jobId=${input.jobId} projectId=${input.projectId}`);
  const storage = getStorage(storageOverride);

  if (!input.previewOnly) {
    await storage.renderJobs.updateProgress(input.jobId, {
      jobId: input.jobId,
      phase: 'preparing',
      message: 'Snapshotting project & signing asset URLs',
    });
  }

  let project: Project;
  try {
    project = await storage.projects.get(input.projectId);
  } catch (err) {
    throw new FatalError(`Project "${input.projectId}" could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
  }

  const assetPaths = collectProjectAssetPaths(project);
  const assetDownloads: Array<{ logicalPath: string; url: string }> = [];

  for (const logicalPath of assetPaths) {
    const record = await storage.assets.findByLogicalPath(logicalPath);
    const blobPathname = record?.blobPathname ?? logicalPath;
    const url = await storage.assets.getPresignedUrl(blobPathname, { ttlSeconds: 1800 });
    if (url) {
      assetDownloads.push({ logicalPath, url });
    }
  }

  console.log(`[renderWorkflow] prepareRenderStep done jobId=${input.jobId} assets=${assetDownloads.length}`);
  return {
    jobId: input.jobId,
    projectId: input.projectId,
    project,
    spec: input.spec,
    assetDownloads,
    publicBaseUrl: input.publicBaseUrl,
    previewOnly: input.previewOnly,
  };
}

export async function executeRenderInSandboxStep(
  prepared: PreparedRenderPayload,
  storageOverride?: StorageAdapter,
): Promise<SandboxJobOutput> {
  'use step';
  console.log(`[renderWorkflow] executeRenderInSandboxStep start jobId=${prepared.jobId}`);
  const storage = getStorage(storageOverride);

  const image = process.env.MUSE_SANDBOX_IMAGE?.trim();
  const snapshotId = process.env.MUSE_SANDBOX_SNAPSHOT_ID?.trim();
  const vcpus = Number(process.env.MUSE_SANDBOX_VCPUS) || DEFAULT_SANDBOX_VCPUS;
  const timeout = Number(process.env.MUSE_SANDBOX_TIMEOUT_MS) || DEFAULT_SANDBOX_TIMEOUT_MS;
  const callbackSecret = process.env.MUSE_INTERNAL_WORKER_SECRET?.trim();
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();

  if (!image && !snapshotId) {
    throw new FatalError(
      'Neither MUSE_SANDBOX_IMAGE nor MUSE_SANDBOX_SNAPSHOT_ID is configured. Build & push docker/render.Dockerfile via `npm run vcr:build` and set MUSE_SANDBOX_IMAGE in Vercel env vars.',
    );
  }

  if (!prepared.previewOnly) {
    await storage.renderJobs.updateProgress(prepared.jobId, {
      jobId: prepared.jobId,
      phase: 'preparing',
      message: `Booting ${vcpus}-vCPU Vercel Sandbox`,
    });
  }

  const createOptions: Record<string, unknown> = {
    resources: { vcpus },
    timeout,
    persistent: false,
    env: {
      NODE_ENV: 'production',
      PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright',
      MUSE_CHROMIUM_SWIFTSHADER: '1',
      MUSE_RENDER_STATIC: '1',
      ...(blobToken ? { BLOB_READ_WRITE_TOKEN: blobToken } : {}),
      ...(process.env.BLOB_STORE_ID ? { BLOB_STORE_ID: process.env.BLOB_STORE_ID } : {}),
      ...(process.env.VERCEL_OIDC_TOKEN ? { VERCEL_OIDC_TOKEN: process.env.VERCEL_OIDC_TOKEN } : {}),
    },
    ...(snapshotId ? { source: { type: 'snapshot', snapshotId } } : { image }),
  };

  const Sandbox = await loadSandbox();
  const sandbox = await Sandbox.create(createOptions as Parameters<typeof Sandbox.create>[0]);
  try {
    const manifest: SandboxJobManifest = {
      jobId: prepared.jobId,
      projectId: prepared.projectId,
      project: prepared.project,
      spec: prepared.spec,
      assetDownloads: prepared.assetDownloads,
      callbackUrl: prepared.publicBaseUrl ? `${prepared.publicBaseUrl.replace(/\/+$/, '')}/api/internal/render-progress` : undefined,
      callbackSecret,
      uploadToBlob: Boolean(blobToken || process.env.BLOB_STORE_ID),
      publicBaseUrl: prepared.publicBaseUrl,
      previewOnly: prepared.previewOnly,
    };

    await sandbox.writeFiles([
      {
        path: '/vercel/sandbox/job-manifest.json',
        content: Buffer.from(JSON.stringify(manifest)),
      },
    ]);

    const cmdResult = await sandbox.runCommand({
      cmd: 'npx',
      args: [
        'tsx',
        '/vercel/sandbox/cli/sandbox-render.ts',
        '--manifest',
        '/vercel/sandbox/job-manifest.json',
        '--result',
        '/vercel/sandbox/result.json',
        '--root',
        '/vercel/sandbox',
      ],
      cwd: '/vercel/sandbox',
    });

    if (cmdResult.exitCode !== 0) {
      const stderr = (await cmdResult.stderr()).slice(-2000);
      const stdout = (await cmdResult.stdout()).slice(-1000);
      const msg = `Sandbox render exited with code ${cmdResult.exitCode}: ${stderr || stdout}`;
      console.error(`[renderWorkflow] ${msg}`);
      if (/ECONNRESET|ETIMEDOUT|Target crashed|503|502/i.test(msg)) {
        throw new RetryableError(msg, { retryAfter: '15s' });
      }
      throw new FatalError(msg);
    }

    const resultBuf = await sandbox.readFileToBuffer({ path: '/vercel/sandbox/result.json' });
    if (!resultBuf) {
      throw new FatalError('Sandbox render completed without writing /vercel/sandbox/result.json');
    }
    const output = JSON.parse(resultBuf.toString('utf8')) as SandboxJobOutput;
    console.log(`[renderWorkflow] executeRenderInSandboxStep done jobId=${prepared.jobId} artifacts=${output.artifacts.length}`);
    return output;
  } finally {
    await sandbox.stop().catch((err: unknown) => {
      console.warn(`[renderWorkflow] sandbox.stop warning: ${err instanceof Error ? err.message : String(err)}`);
    });
  }
}

export async function finalizeRenderStep(
  jobId: string,
  output: SandboxJobOutput,
  storageOverride?: StorageAdapter,
): Promise<{ jobId: string; artifacts: RenderArtifact[] }> {
  'use step';
  console.log(`[renderWorkflow] finalizeRenderStep start jobId=${jobId}`);
  const storage = getStorage(storageOverride);

  await storage.renderJobs.complete(
    jobId,
    {
      jobId,
      outputDir: `exports/${jobId}`,
      outputs: output.artifacts.map((a) => a.downloadUrl),
      manifests: output.artifacts.filter((a) => a.kind === 'manifest').map((a) => a.downloadUrl),
      artifacts: output.artifacts,
    },
    output.artifacts,
  );
  console.log(`[renderWorkflow] finalizeRenderStep done jobId=${jobId}`);
  return { jobId, artifacts: output.artifacts };
}

export async function markRenderFailedStep(
  jobId: string,
  message: string,
  storageOverride?: StorageAdapter,
): Promise<void> {
  'use step';
  console.error(`[renderWorkflow] markRenderFailedStep jobId=${jobId} message=${message}`);
  const storage = getStorage(storageOverride);
  await storage.renderJobs.fail(jobId, message, false);
}

/** Durable Vercel Workflow entrypoint (`start(renderVideoWorkflow, [input])`). */
export async function renderVideoWorkflow(input: CloudRenderWorkflowInput): Promise<{ jobId: string; artifacts: RenderArtifact[] }> {
  'use workflow';
  console.log(`[renderWorkflow] workflow started jobId=${input.jobId} projectId=${input.projectId}`);
  try {
    const prepared = await prepareRenderStep(input);
    const output = await executeRenderInSandboxStep(prepared);
    return await finalizeRenderStep(input.jobId, output);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markRenderFailedStep(input.jobId, message);
    throw err;
  }
}

/**
 * Direct step execution path for standard Vercel Fluid Compute Functions (`/api/internal/render-worker`)
 * when running outside a Nitro/Workflow compiler build.
 */
export async function executeRenderWorkflowDirect(
  input: CloudRenderWorkflowInput,
  storageOverride?: StorageAdapter,
): Promise<{ jobId: string; artifacts: RenderArtifact[] }> {
  try {
    const prepared = await prepareRenderStep(input, storageOverride);
    const output = await executeRenderInSandboxStep(prepared, storageOverride);
    return await finalizeRenderStep(input.jobId, output, storageOverride);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markRenderFailedStep(input.jobId, message, storageOverride);
    throw err;
  }
}

/** Fast 1-5 frame preview capture in Vercel Sandbox for MCP `muse_preview_frames`. */
export async function runCloudPreviewInSandbox(
  storage: StorageAdapter,
  input: {
    projectId: string;
    format: FormatId;
    layer: LayerId;
    locale: string;
    frames: number[];
    publicBaseUrl: string;
  },
): Promise<PreviewFrameResult[]> {
  const jobId = `preview-${Date.now()}`;
  const prepared = await prepareRenderStep(
    {
      jobId,
      projectId: input.projectId,
      spec: {
        projectPath: `projects/${input.projectId}.muse.json`,
        formats: [input.format],
        layers: [input.layer],
        locales: [input.locale],
        outputs: { mp4: false, prores: false, pngSequence: false, stills: input.frames },
        motionBlur: { enabled: false },
        concurrency: Math.min(4, input.frames.length),
      },
      publicBaseUrl: input.publicBaseUrl,
      previewOnly: true,
    },
    storage,
  );

  const output = await executeRenderInSandboxStep(prepared, storage);
  const frames = output.previewFrames ?? [];
  const results: PreviewFrameResult[] = [];
  for (const item of frames) {
    const url = item.blobPathname
      ? (await storage.assets.getPresignedUrl(item.blobPathname, { ttlSeconds: 900 })) ?? undefined
      : undefined;
    results.push({
      frame: item.frame,
      ...(url ? { url } : {}),
      base64Png: item.base64Png,
    });
  }
  return results;
}
