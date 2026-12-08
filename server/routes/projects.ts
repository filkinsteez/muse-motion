import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ServerContext } from './context.js';
import { jsonBodyLimit, readJsonBody, readJsonObject } from './http.js';

function requestActor(c: { get: (key: string) => unknown }): string | null {
  const user = c.get('museUser') as { email?: string | null; id?: string } | undefined;
  return user?.email ?? user?.id ?? null;
}

export function projectRoutes(ctx: ServerContext): Hono {
  const app = new Hono();

  app.get('/', async (c) => c.json({ projects: await ctx.storage.projects.list() }));

  app.post('/', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    const name = typeof body.name === 'string' ? body.name : '';
    if (!name.trim()) throw new HTTPException(400, { message: '"name" is required' });
    if (body.fromId !== undefined && typeof body.fromId !== 'string') {
      throw new HTTPException(400, { message: '"fromId" must be a project id string' });
    }
    const created = await ctx.storage.projects.create({
      name,
      fromId: body.fromId,
      ownerId: requestActor(c),
      visibility: body.visibility === 'private' ? 'private' : 'team',
    });
    return c.json(created, 201);
  });

  app.get('/:id', async (c) => c.json(await ctx.storage.projects.get(c.req.param('id'))));

  app.put('/:id', jsonBodyLimit, async (c) => {
    const body = await readJsonBody(c);
    const ifMatch = c.req.header('if-match')?.replace(/^"|"$/g, '');
    const parsedRev = ifMatch && /^\d+$/.test(ifMatch) ? Number(ifMatch) : undefined;
    const saved = await ctx.storage.projects.save(c.req.param('id'), body, {
      expectedRevision: parsedRev,
      actor: requestActor(c),
    });
    return c.json(saved);
  });

  app.post('/:id/versions', async (c) =>
    c.json(await ctx.storage.projects.snapshotVersion(c.req.param('id'), requestActor(c)), 201),
  );

  app.get('/:id/versions', async (c) => c.json({ versions: await ctx.storage.projects.listVersions(c.req.param('id')) }));

  app.get('/:id/versions/:versionId', async (c) =>
    c.json(await ctx.storage.projects.getVersionData(c.req.param('id'), c.req.param('versionId'))),
  );

  return app;
}
