/**
 * Vercel Function entrypoint (Node.js 24 LTS on Fluid Compute) serving the Hono API
 * and Remote Streamable HTTP MCP server (`/api/mcp`).
 */
import { createApp } from '../server/routes/index.js';

let appInstance: ReturnType<typeof createApp> | null = null;

function getApp() {
  if (!appInstance) {
    appInstance = createApp({ logRequests: true });
  }
  return appInstance;
}

function handle(request: Request): Promise<Response> | Response {
  try {
    return getApp().fetch(request);
  } catch (err) {
    console.error('[vercel-api] unhandled error:', err);
    return Response.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
