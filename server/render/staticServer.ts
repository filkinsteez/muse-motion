import fs from 'node:fs';
import { promises as fsp } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { RenderServer } from './viteServer';
import { findFreePort } from './viteServer';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
};

function mimeFor(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function safeResolve(rootAbs: string, relPath: string): string | null {
  if (!relPath || relPath.includes('\0')) return null;
  const resolved = path.resolve(rootAbs, relPath.replace(/^\/+/, ''));
  const rel = path.relative(rootAbs, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

export interface StartStaticRenderServerOptions {
  /** Workspace root containing `assets/`, `cache/`, `projects/`, and `dist/`. */
  repoRoot: string;
  /** Directory containing pre-built Vite output (`render.html`, bundled `assets/*.js`). Defaults to `<repoRoot>/dist`. */
  distDir?: string;
  port?: number;
}

/**
 * Lightweight zero-dependency HTTP server for headless rendering inside Vercel Sandbox / containers.
 * Serves pre-built `dist/render.html` + bundled JS/CSS from `distDir`, and falls back to `repoRoot`
 * for staged `/assets/*`, `/cache/*`, and `/projects/*` files — completely eliminating Vite dev
 * server startup & transform overhead during cloud renders.
 */
export async function startStaticRenderServer(opts: StartStaticRenderServerOptions): Promise<RenderServer> {
  const repoRoot = path.resolve(opts.repoRoot);
  const distDir = path.resolve(opts.distDir ?? path.join(repoRoot, 'dist'));
  const port = opts.port ?? (await findFreePort('127.0.0.1'));

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      const reqPath = decodeURIComponent(url.pathname);

      // Prefer dynamic repo files for /cache/* and /projects/*; for /assets/* check dist first (Vite chunks), then repoRoot (media/fonts).
      const searchRoots =
        reqPath.startsWith('/cache/') || reqPath.startsWith('/projects/')
          ? [repoRoot]
          : [distDir, repoRoot];

      let chosen: string | null = null;
      for (const root of searchRoots) {
        const candidate = safeResolve(root, reqPath === '/' ? 'render.html' : reqPath);
        if (!candidate) continue;
        const stat = await fsp.stat(candidate).catch(() => null);
        if (stat?.isFile()) {
          chosen = candidate;
          break;
        }
      }

      if (!chosen) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      const stat = await fsp.stat(chosen);
      const ext = path.extname(chosen).toLowerCase();
      const noCache = ext === '.json' || ext === '.html';
      res.writeHead(200, {
        'content-type': mimeFor(chosen),
        'content-length': String(stat.size),
        'cache-control': noCache ? 'no-store' : 'public, max-age=3600',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(chosen).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
