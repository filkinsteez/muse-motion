import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';

export const JSON_BODY_LIMIT_BYTES = 32 * 1024 * 1024;

export const jsonBodyLimit: MiddlewareHandler = bodyLimit({
  maxSize: JSON_BODY_LIMIT_BYTES,
  onError: (c) => c.json({ error: 'JSON body exceeds the 32 MB limit' }, 413),
});

export async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new HTTPException(400, { message: 'Request body must be valid JSON' });
  }
}

export async function readJsonObject(c: Context): Promise<Record<string, unknown>> {
  const body = await readJsonBody(c);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HTTPException(400, { message: 'Request body must be a JSON object' });
  }
  return body as Record<string, unknown>;
}

function relativeInside(rootAbs: string, abs: string): string | undefined {
  const rel = path.relative(rootAbs, abs);
  if (rel === '') return '';
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return undefined;
  return rel;
}

function realpathOrSelf(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * Resolves a repo-relative or absolute path and rejects anything outside the repo root (403).
 * Accepts absolute paths through either the configured root or its realpath (the repo is reached via a symlink).
 */
export function resolveInsideRepo(root: string, input: string): { abs: string; rel: string } {
  if (!input || input.includes('\0')) throw new HTTPException(400, { message: 'Path is empty or invalid' });
  const roots = [...new Set([path.resolve(root), realpathOrSelf(path.resolve(root))])];
  const abs = path.resolve(root, input);
  const candidates = existsSync(abs) ? [abs, realpathOrSelf(abs)] : [abs];
  for (const candidate of candidates) {
    for (const rootAbs of roots) {
      const rel = relativeInside(rootAbs, candidate);
      if (rel !== undefined) return { abs: candidate, rel: rel.split(path.sep).join('/') };
    }
  }
  throw new HTTPException(403, { message: `Path is outside the repo: ${input}` });
}
