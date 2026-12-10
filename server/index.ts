import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { resolveRepoRoot } from './projects.js';
import { createApp } from './routes/index.js';

/**
 * If a sandboxed shell overrides PLAYWRIGHT_BROWSERS_PATH to a missing or empty directory while the OS-default
 * Playwright cache is populated, point PLAYWRIGHT_BROWSERS_PATH at the populated cache before any render route
 * lazily imports Playwright (which snapshots the env var when its registry initializes).
 */
function normalizePlaywrightBrowsersPath(): void {
  const envPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (!envPath || envPath === '0') return;
  try {
    if (fs.readdirSync(envPath).length > 0) return;
  } catch {
    // Missing or unreadable override directory; check OS-default cache below.
  }

  const defaultCache =
    process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
      : process.platform === 'linux'
        ? path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'ms-playwright')
        : process.platform === 'win32'
          ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ms-playwright')
          : undefined;
  if (!defaultCache) return;

  try {
    if (fs.readdirSync(defaultCache).length > 0) {
      process.env.PLAYWRIGHT_BROWSERS_PATH = defaultCache;
    }
  } catch {
    // Default cache absent; leave env untouched so launchBrowser() reports the install message.
  }
}

normalizePlaywrightBrowsersPath();

const repoRoot = resolveRepoRoot();
const port = Number(process.env.PORT || process.env.MUSE_API_PORT || 8787);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`[api] invalid port "${process.env.PORT || process.env.MUSE_API_PORT}"`);
  process.exit(1);
}

const app = createApp({ repoRoot, logRequests: true });
const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`[api] Muse API listening on http://127.0.0.1:${info.port} (repo: ${repoRoot})`);
});

server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `[api] port ${port} is already in use` : `[api] ${err.message}`);
  process.exit(1);
});

function shutdown(): void {
  // Open SSE streams would otherwise keep close() waiting.
  if ('closeAllConnections' in server) server.closeAllConnections();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
