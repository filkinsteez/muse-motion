import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { isFigmaOAuthAvailable, resolveFigmaTokenForUser } from '../connections/figmaAuth.js';
import { importFigmaNode, resyncFigmaAsset } from '../figma.js';
import type { ServerContext } from './context.js';
import { jsonBodyLimit, readJsonObject } from './http.js';

function requestUser(c: { get: (key: string) => unknown }): { id?: string; email?: string | null } | undefined {
  return c.get('museUser') as { id?: string; email?: string | null } | undefined;
}

function requestActor(c: { get: (key: string) => unknown }): string | null {
  const user = requestUser(c);
  return user?.email ?? user?.id ?? null;
}

export function figmaRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  const cloudAssetStore = ctx.storage?.mode === 'cloud' ? ctx.storage.assets : undefined;

  app.get('/status', async (c) => {
    const user = requestUser(c);
    const resolved = await resolveFigmaTokenForUser({
      userId: user?.id ?? null,
      storage: ctx.storage,
      allowRefresh: false,
    });
    return c.json({
      tokenConfigured: Boolean(resolved),
      connected: Boolean(resolved),
      source: resolved?.source ?? 'none',
      oauthAvailable: isFigmaOAuthAvailable(),
      ...(resolved?.account ? { account: resolved.account } : {}),
    });
  });

  app.post('/import', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    if (typeof body.url !== 'string' || !body.url.trim()) {
      throw new HTTPException(400, { message: '"url" is required' });
    }
    const user = requestUser(c);
    const resolved = await resolveFigmaTokenForUser({
      userId: user?.id ?? null,
      storage: ctx.storage,
    });
    const asset = await importFigmaNode({
      root: ctx.repoRoot,
      token: resolved?.token,
      authMode: resolved?.authMode,
      url: body.url,
      scale: body.scale,
      assetStore: cloudAssetStore,
      actor: requestActor(c),
    });
    return c.json(asset, 201);
  });

  app.post('/resync', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    const user = requestUser(c);
    const resolved = await resolveFigmaTokenForUser({
      userId: user?.id ?? null,
      storage: ctx.storage,
    });
    return c.json(
      await resyncFigmaAsset({
        root: ctx.repoRoot,
        token: resolved?.token,
        authMode: resolved?.authMode,
        asset: body.asset,
        assetStore: cloudAssetStore,
        actor: requestActor(c),
      }),
    );
  });

  return app;
}
