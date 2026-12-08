import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { Hono } from 'hono';
import { registerMuseTools, type CloudPreviewFramesFn } from '../../mcp/tools.js';
import type { MuseAuthUser } from '../auth/betterAuth.js';
import type { ServerContext } from './context.js';

export interface McpRouteOptions {
  cloudPreviewFrames?: CloudPreviewFramesFn;
}

/**
 * Ensures simple JSON-RPC clients that omit `text/event-stream` in their `Accept` header
 * still succeed on `POST /api/mcp` since `enableJsonResponse: true` always responds with JSON.
 */
function normalizePostRequest(req: Request): Request {
  const accept = req.headers.get('accept') ?? '';
  if (accept.includes('application/json') && accept.includes('text/event-stream')) {
    return req;
  }
  const headers = new Headers(req.headers);
  headers.set('accept', 'application/json, text/event-stream');
  return new Request(req, { headers });
}

/**
 * Mounts the Muse Studio MCP server over Streamable HTTP (`POST/GET/DELETE /api/mcp`)
 * in stateless mode so every request works across any Vercel Fluid Compute instance
 * without sticky sessions.
 */
export function mcpRoutes(ctx: ServerContext, opts: McpRouteOptions = {}): Hono<{ Variables: { museUser?: MuseAuthUser } }> {
  const app = new Hono<{ Variables: { museUser?: MuseAuthUser } }>();

  const handleMcpPost = async (req: Request, user: MuseAuthUser | undefined, requestOrigin: string): Promise<Response> => {
    const server = new McpServer(
      { name: 'muse-studio', version: '0.2.0' },
      { capabilities: { tools: {} } },
    );
    const actor = user?.email ?? user?.id ?? null;
    registerMuseTools(server, {
      storage: ctx.storage,
      publicBaseUrl: ctx.publicBaseUrl ?? requestOrigin,
      actor,
      userId: user?.id ?? null,
      dispatchCloudRender: ctx.dispatchCloudRender,
      cloudPreviewFrames: opts.cloudPreviewFrames,
      log: (msg) => console.log(`[mcp-http] ${msg}`),
    });

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await server.connect(transport);
    try {
      return await transport.handleRequest(normalizePostRequest(req));
    } finally {
      await server.close().catch(() => undefined);
    }
  };

  app.post('/', async (c) => {
    const user = c.get('museUser') as MuseAuthUser | undefined;
    const origin = new URL(c.req.url).origin;
    return handleMcpPost(c.req.raw, user, origin);
  });

  app.get('/', (c) => {
    const accept = (c.req.header('accept') ?? '').toLowerCase();
    // Per MCP Streamable HTTP spec, stateless servers without standalone GET SSE streams return 405.
    if (accept.includes('text/event-stream')) {
      return c.json(
        { error: 'Standalone SSE streams are not enabled on this stateless MCP endpoint. Send JSON-RPC 2.0 requests via POST /api/mcp.' },
        405,
        { allow: 'POST, DELETE' },
      );
    }
    const origin = ctx.publicBaseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
    return c.json({
      name: 'muse-studio',
      version: '0.2.0',
      transport: 'streamable-http',
      endpoint: `${origin}/api/mcp`,
      resourceMetadata: `${origin}/.well-known/oauth-protected-resource`,
      stateless: true,
    });
  });

  app.delete('/', (c) => c.body(null, 204));

  return app;
}
