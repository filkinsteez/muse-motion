/**
 * Builds a pre-baked Vercel Sandbox snapshot containing Node.js 24, Playwright Chromium,
 * Linux Mesa/SwiftShader WebGL libraries, ffmpeg, compiled `dist/render.html`, and the
 * Muse render pipeline — completely in the cloud with ZERO local Docker required.
 *
 * Usage:
 *   npm run build
 *   npm run sandbox:snapshot
 *
 * Output:
 *   Prints `MUSE_SANDBOX_SNAPSHOT_ID=snap_...` which `server/workflows/renderWorkflow.ts`
 *   boots in seconds on every cloud render.
 */
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Sandbox } from '@vercel/sandbox';
import dotenv from 'dotenv';
import { resolveRepoRoot } from '../server/projects';

const INCLUDE_PATHS = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  'render.html',
  'dist',
  'src',
  'server',
  'cli',
  'assets/figma',
];

async function buildBundleTarball(repoRoot: string): Promise<Buffer> {
  const existing: string[] = [];
  for (const rel of INCLUDE_PATHS) {
    const ok = await fs.stat(path.join(repoRoot, rel)).then(() => true, () => false);
    if (ok) existing.push(rel);
  }
  if (!existing.includes('dist')) {
    throw new Error('dist/ not found. Run `npm run build` first so dist/render.html is included.');
  }
  const tmpTar = path.join(os.tmpdir(), `muse-sandbox-bundle-${Date.now()}.tar.gz`);
  try {
    execFileSync(
      'tar',
      ['--exclude=assets/figma/reference', '--exclude=assets/figma/muse-chat/reference', '-czf', tmpTar, ...existing],
      { cwd: repoRoot, stdio: 'inherit' },
    );
    return await fs.readFile(tmpTar);
  } finally {
    await fs.rm(tmpTar, { force: true }).catch(() => undefined);
  }
}

async function runChecked(
  sandbox: Sandbox,
  label: string,
  opts: { cmd: string; args?: string[]; sudo?: boolean; cwd?: string; env?: Record<string, string> },
): Promise<string> {
  console.log(`[sandbox:snapshot] ${label}...`);
  const res = await sandbox.runCommand(opts);
  const stdout = await res.stdout();
  const stderr = await res.stderr();
  if (res.exitCode !== 0) {
    throw new Error(`${label} failed (exit ${res.exitCode}):\n${stderr || stdout}`);
  }
  return stdout.trim();
}

async function main(): Promise<void> {
  const repoRoot = resolveRepoRoot();
  dotenv.config({ path: path.join(repoRoot, '.env.local') });

  if (!process.env.VERCEL_OIDC_TOKEN) {
    throw new Error('VERCEL_OIDC_TOKEN missing in .env.local. Run `npx vercel env pull .env.local --yes` first.');
  }

  console.log('[sandbox:snapshot] Packing compiled app & render runtime tarball...');
  const tarball = await buildBundleTarball(repoRoot);
  console.log(`[sandbox:snapshot] Tarball size: ${(tarball.byteLength / (1024 * 1024)).toFixed(1)} MB`);

  console.log('[sandbox:snapshot] Creating 4-vCPU Ubuntu + Node 24 Vercel Sandbox...');
  const sandbox = await Sandbox.create({
    image: 'vercel/sandbox/node:24',
    resources: { vcpus: 4 },
    timeout: 20 * 60_000,
    persistent: false,
  });

  let snapshotted = false;
  try {
    await sandbox.writeFiles([{ path: '/vercel/sandbox/bundle.tar.gz', content: tarball }]);

    await runChecked(sandbox, 'Extracting bundle & creating runtime directories', {
      cmd: 'bash',
      args: [
        '-c',
        'tar -xzf /vercel/sandbox/bundle.tar.gz -C /vercel/sandbox && rm -f /vercel/sandbox/bundle.tar.gz && mkdir -p /vercel/sandbox/projects /vercel/sandbox/assets /vercel/sandbox/cache /vercel/sandbox/exports /ms-playwright && chmod 777 /ms-playwright',
      ],
      sudo: true,
    });

    await runChecked(sandbox, 'Installing Linux ffmpeg, Mesa/SwiftShader WebGL, CJK fonts & Chromium libs', {
      cmd: 'bash',
      args: [
        '-c',
        [
          'export DEBIAN_FRONTEND=noninteractive',
          'apt-get update',
          'apt-get install -y --no-install-recommends ca-certificates curl ffmpeg fonts-noto-cjk fonts-liberation libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libdrm2 libegl1 libgbm1 libgl1 libgl1-mesa-dri libgles2 libglib2.0-0t64 libgtk-3-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 || apt-get install -y --no-install-recommends ca-certificates curl ffmpeg fonts-noto-cjk fonts-liberation libasound2 libatk-bridge2.0-0 libatk1.0-0 libcairo2 libcups2 libdbus-1-3 libdrm2 libegl1 libgbm1 libgl1 libgl1-mesa-dri libgles2 libglib2.0-0 libgtk-3-0 libnspr4 libnss3 libpango-1.0-0 libx11-6 libx11-xcb1 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2',
          'rm -rf /var/lib/apt/lists/*',
        ].join(' && '),
      ],
      sudo: true,
    });

    await runChecked(sandbox, 'Installing npm dependencies (npm ci)', {
      cmd: 'npm',
      args: ['ci', '--no-audit', '--no-fund'],
      cwd: '/vercel/sandbox',
    });

    await runChecked(sandbox, 'Installing Playwright Chromium into /ms-playwright', {
      cmd: 'bash',
      args: ['-c', 'PLAYWRIGHT_BROWSERS_PATH=/ms-playwright npx playwright install chromium'],
      cwd: '/vercel/sandbox',
    });

    const verifyOut = await runChecked(sandbox, 'Verifying Chromium, ffmpeg, tsx, and dist/render.html inside Sandbox', {
      cmd: 'bash',
      args: [
        '-c',
        'node -v && ffmpeg -version | head -n 1 && ls -d /ms-playwright/chromium-* && test -f /vercel/sandbox/dist/render.html && echo "READY"',
      ],
      cwd: '/vercel/sandbox',
    });
    console.log(verifyOut);

    console.log('[sandbox:snapshot] Creating non-expiring snapshot (stops sandbox automatically)...');
    const snap = await sandbox.snapshot({ expiration: 0 });
    snapshotted = true;
    console.log('');
    console.log(`[sandbox:snapshot] Snapshot created: ${snap.snapshotId}`);
    console.log(`MUSE_SANDBOX_SNAPSHOT_ID=${snap.snapshotId}`);

    if (process.argv.includes('--save-env')) {
      console.log('[sandbox:snapshot] Saving MUSE_SANDBOX_SNAPSHOT_ID to Vercel Production & Preview...');
      for (const envName of ['production', 'preview']) {
        try {
          execFileSync('npx', ['--yes', 'vercel@latest', 'env', 'rm', 'MUSE_SANDBOX_SNAPSHOT_ID', envName, '--yes'], {
            cwd: repoRoot,
            stdio: 'ignore',
          });
        } catch {
          // Variable may not exist yet on first run.
        }
        execFileSync('npx', ['--yes', 'vercel@latest', 'env', 'add', 'MUSE_SANDBOX_SNAPSHOT_ID', envName], {
          cwd: repoRoot,
          input: snap.snapshotId,
          stdio: ['pipe', 'inherit', 'inherit'],
        });
      }
      console.log('[sandbox:snapshot] Saved MUSE_SANDBOX_SNAPSHOT_ID in Vercel env vars.');
    }
  } finally {
    if (!snapshotted) {
      await sandbox.stop().catch(() => undefined);
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((err: unknown) => {
    const e = err as Error & { cause?: unknown; status?: number; json?: unknown };
    console.error(`[sandbox:snapshot] Failed: ${e?.message ?? String(err)}`);
    if (e?.cause) console.error('[sandbox:snapshot] Cause:', e.cause);
    if (e?.json) console.error('[sandbox:snapshot] API response:', JSON.stringify(e.json, null, 2));
    process.exit(1);
  });
}
