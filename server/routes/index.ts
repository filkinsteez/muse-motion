import path from 'node:path';
import { Hono, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { CloudPreviewFramesFn } from '../../mcp/tools.js';
import type { RenderProgress } from '../../src/engine/contracts.js';
import { getBetterAuth, isGoogleSsoConfigured } from '../auth/betterAuth.js';
import {
  createApiAuthMiddleware,
  createInternalWorkerAuthMiddleware,
  createMcpAuthMiddleware,
  resolveCloudAuthMode,
  resolveRequestUser,
  type AuthConfig,
  type CloudAuthMode,
} from '../auth/middleware.js';
import { errorMessage, resolveRepoRoot } from '../projects.js';
import { createStorageAdapter, type StorageAdapter, type StorageMode } from '../storage/index.js';
import { createCloudRenderDispatcher } from '../workflows/dispatch.js';
import { executeRenderWorkflowDirect, runCloudPreviewInSandbox, type CloudRenderWorkflowInput } from '../workflows/renderWorkflow.js';
import { assetRoutes, serveAssetFile, serveAssetProxy } from './assets.js';
import { connectionRoutes } from './connections.js';
import type { DispatchCloudRenderFn, RevealFn, ServerContext } from './context.js';
import { figmaRoutes } from './figma.js';
import { jsonBodyLimit, readJsonObject } from './http.js';
import { mcpRoutes } from './mcp.js';
import { motionRoutes } from './motion.js';
import { projectRoutes } from './projects.js';
import { RenderQueue, renderRoutes, type RunRenderFn } from './render.js';
import { revealInFinder, revealRoutes } from './reveal.js';

const defaultRunRender: RunRenderFn = async (spec, onProgress, opts) => {
  if (process.env.VERCEL) {
    throw new HTTPException(501, { message: 'Local Playwright rendering is unavailable on Vercel; use cloud Sandbox rendering.' });
  }
  // Computed specifier keeps Playwright/Vite out of Vercel serverless function tracing.
  const localRenderer = ['..', 'render', 'renderJob.js'].join('/');
  const { runRenderJob } = (await import(/* @vite-ignore */ localRenderer)) as typeof import('../render/renderJob.js');
  return runRenderJob(spec, onProgress, opts);
};

export interface AppOptions {
  repoRoot?: string;
  storage?: StorageAdapter;
  storageMode?: StorageMode;
  cloudAuthMode?: CloudAuthMode | 'open';
  mcpTokens?: string[];
  internalSecret?: string;
  resolveSessionUser?: AuthConfig['resolveSessionUser'];
  publicBaseUrl?: string;
  reveal?: RevealFn;
  runRender?: RunRenderFn;
  dispatchCloudRender?: DispatchCloudRenderFn;
  cloudPreviewFrames?: CloudPreviewFramesFn;
  logRequests?: boolean;
}

const requestLog: MiddlewareHandler = async (c, next) => {
  const started = performance.now();
  await next();
  if (c.req.method !== 'GET' || c.res.status >= 400) {
    console.log(`[api] ${c.req.method} ${c.req.path} ${c.res.status} ${Math.round(performance.now() - started)}ms`);
  }
};

export function createApp(opts: AppOptions = {}): Hono {
  const repoRoot = path.resolve(opts.repoRoot ?? resolveRepoRoot());
  const storage =
    opts.storage ??
    createStorageAdapter({
      repoRoot,
      mode: opts.storageMode ?? (opts.repoRoot ? 'fs' : undefined),
    });

  const publicBaseUrl =
    opts.publicBaseUrl?.trim() ||
    process.env.PUBLIC_BASE_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined);

  const dispatchCloudRender =
    opts.dispatchCloudRender ??
    (storage.mode === 'cloud'
      ? createCloudRenderDispatcher({ storage, publicBaseUrl: publicBaseUrl ?? 'https://muse-studio.vercel.app' })
      : undefined);

  const cloudPreviewFrames: CloudPreviewFramesFn | undefined =
    opts.cloudPreviewFrames ??
    (storage.mode === 'cloud'
      ? (input) =>
          runCloudPreviewInSandbox(storage, {
            ...input,
            publicBaseUrl: publicBaseUrl ?? 'https://muse-studio.vercel.app',
          })
      : undefined);

  const ctx: ServerContext = {
    repoRoot,
    storage,
    reveal: opts.reveal ?? revealInFinder,
    renderQueue: new RenderQueue(opts.runRender ?? defaultRunRender),
    publicBaseUrl,
    dispatchCloudRender,
  };

  const authConfig: AuthConfig = {
    mode: storage.mode,
    cloudAuthMode: opts.cloudAuthMode,
    mcpTokens: opts.mcpTokens,
    internalSecret: opts.internalSecret,
    publicBaseUrl,
    resolveSessionUser: opts.resolveSessionUser,
    verifyApiKey: async (rawToken) => {
      const verified = await storage.connections.verifyApiKey(rawToken);
      if (!verified) return null;
      return {
        id: verified.userId,
        email: verified.userId.includes('@') ? verified.userId : `${verified.userId}@muse.pat`,
        name: verified.key.name,
        source: 'bearer',
      };
    },
  };

  const app = new Hono();
  if (opts.logRequests) app.use('*', requestLog);

  // RFC 9728 OAuth Protected Resource Metadata for MCP discovery (public).
  const protectedResourceMetadata = (c: { req: { url: string }; json: (data: unknown) => Response }) => {
    const origin = publicBaseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
    return c.json({
      resource: `${origin}/api/mcp`,
      resource_name: 'Muse Studio MCP',
      bearer_methods_supported: ['header'],
      scopes_supported: ['projects:read', 'projects:write', 'assets:write', 'render:run'],
      resource_documentation: `${origin}/mcp`,
    });
  };
  app.get('/.well-known/oauth-protected-resource', protectedResourceMetadata);
  app.get('/.well-known/oauth-protected-resource/api/mcp', protectedResourceMetadata);

  const apiAuth = createApiAuthMiddleware(authConfig);
  app.use('/api/*', apiAuth);
  app.use('/assets/*', apiAuth);
  app.use('/cache/proxies/*', apiAuth);

  app.get('/api/health', (c) => c.json({ ok: true }));

  app.get('/api/session', async (c) => {
    const user = await resolveRequestUser(c, authConfig);
    const cloudAuth = resolveCloudAuthMode(opts.cloudAuthMode);
    return c.json({
      mode: storage.mode,
      authMode: storage.mode === 'cloud' ? cloudAuth : 'local',
      authRequired: storage.mode === 'cloud' && cloudAuth !== 'none',
      user,
      capabilities: {
        blobUpload: storage.mode === 'cloud',
        cloudRender: storage.mode === 'cloud',
        reveal: storage.mode === 'fs' && process.platform === 'darwin',
        googleSso: isGoogleSsoConfigured(),
      },
    });
  });

  // Better Auth handler (/api/auth/*) for Google SSO only when explicitly enabled (email/password is disabled).
  app.all('/api/auth/*', async (c) => {
    const pathname = c.req.path.toLowerCase();
    if (
      pathname.includes('/sign-in/email') ||
      pathname.includes('/sign-up/email') ||
      pathname.includes('/email-password')
    ) {
      return c.json({ error: 'Email/password authentication is disabled in Muse Studio.' }, 403);
    }
    const cloudAuth = resolveCloudAuthMode(opts.cloudAuthMode);
    if (cloudAuth !== 'google-sso' && cloudAuth !== 'better-auth') {
      return c.json({ error: 'Browser SSO authentication is not enabled.' }, 404);
    }
    const auth = getBetterAuth();
    if (!auth) {
      return c.json({ error: 'Authentication is only enabled when DATABASE_URL is configured' }, 503);
    }
    return auth.handler(c.req.raw);
  });

  // Remote Streamable HTTP MCP endpoint for internal work agents.
  app.use('/api/mcp', createMcpAuthMiddleware(authConfig));
  app.use('/api/mcp/*', createMcpAuthMiddleware(authConfig));
  app.route('/api/mcp', mcpRoutes(ctx, { cloudPreviewFrames }));

  // Internal Sandbox worker endpoints (authenticated via X-Muse-Internal-Secret).
  app.use('/api/internal/*', createInternalWorkerAuthMiddleware(opts.internalSecret));
  app.post('/api/internal/render-progress', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    const jobId = typeof body.jobId === 'string' ? body.jobId : '';
    const progress = body.progress as RenderProgress | undefined;
    if (!jobId || !progress || typeof progress.phase !== 'string') {
      throw new HTTPException(400, { message: '"jobId" and "progress" are required' });
    }
    await ctx.storage.renderJobs.updateProgress(jobId, { ...progress, jobId });
    return c.json({ ok: true });
  });
  app.post('/api/internal/render-worker', jsonBodyLimit, async (c) => {
    const input = (await readJsonObject(c)) as unknown as CloudRenderWorkflowInput;
    if (!input.jobId || !input.projectId || !input.spec) {
      throw new HTTPException(400, { message: 'Invalid render worker payload' });
    }
    const result = await executeRenderWorkflowDirect(input, ctx.storage);
    return c.json({ ok: true, ...result });
  });

  app.route('/api/projects', projectRoutes(ctx));
  app.route('/api/assets', assetRoutes(ctx));
  app.route('/api/figma', figmaRoutes(ctx));
  app.route('/api/connections', connectionRoutes(ctx));
  app.route('/api/render', renderRoutes(ctx));
  app.route('/api/reveal', revealRoutes(ctx));
  app.route('/api/motion', motionRoutes(ctx));

  // Browser media & proxy paths rewritten by Vercel directly to /api/index (original pathname preserved).
  app.get('/assets/*', serveAssetFile(ctx));
  app.get('/cache/proxies/*', serveAssetProxy(ctx));

  app.notFound((c) => c.json({ error: `No route for ${c.req.method} ${c.req.path}` }, 404));
  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      return err.res ? err.getResponse() : c.json({ error: err.message || 'Request failed' }, err.status);
    }
    console.error('[api]', err);
    return c.json({ error: errorMessage(err) || 'Internal server error' }, 500);
  });
  return app;
}
