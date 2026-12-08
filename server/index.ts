import { serve } from '@hono/node-server';
import { resolveRepoRoot } from './projects.js';
import { createApp } from './routes/index.js';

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
