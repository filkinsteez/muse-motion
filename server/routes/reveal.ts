import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ServerContext } from './context.js';
import { jsonBodyLimit, readJsonObject, resolveInsideRepo } from './http.js';

export function revealInFinder(absPath: string): Promise<void> {
  if (process.platform !== 'darwin') {
    return Promise.reject(new HTTPException(501, { message: 'Reveal in Finder is only available on macOS' }));
  }
  return new Promise((resolve, reject) => {
    execFile('open', ['-R', absPath], (err) => (err ? reject(new Error(`open -R failed: ${err.message}`)) : resolve()));
  });
}

export function revealRoutes(ctx: ServerContext): Hono {
  const app = new Hono();

  app.post('/', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    if (typeof body.path !== 'string' || !body.path.trim()) throw new HTTPException(400, { message: '"path" is required' });
    const { abs } = resolveInsideRepo(ctx.repoRoot, body.path.trim());
    if (!existsSync(abs)) throw new HTTPException(404, { message: `Path not found: ${body.path}` });
    await ctx.reveal(abs);
    return c.json({ ok: true });
  });

  return app;
}
