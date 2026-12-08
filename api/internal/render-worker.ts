/**
 * Dedicated long-running Vercel Function (`/api/internal/render-worker`) that runs
 * the ephemeral Vercel Sandbox video render pipeline independently of the calling
 * API / MCP request timeout.
 */
import { safeTokenEquals } from '../../server/auth/middleware.js';
import { createStorageAdapter } from '../../server/storage/index.js';
import { executeRenderWorkflowDirect, type CloudRenderWorkflowInput } from '../../server/workflows/renderWorkflow.js';

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.MUSE_INTERNAL_WORKER_SECRET?.trim();
  const header = request.headers.get('x-muse-internal-secret')?.trim() || '';
  if (!secret || !header || !safeTokenEquals(header, secret)) {
    return Response.json({ error: 'Unauthorized worker call' }, { status: 401 });
  }

  let input: CloudRenderWorkflowInput;
  try {
    input = (await request.json()) as CloudRenderWorkflowInput;
  } catch {
    return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  if (!input?.jobId || !input?.projectId || !input?.spec) {
    return Response.json({ error: '"jobId", "projectId", and "spec" are required' }, { status: 400 });
  }

  try {
    console.log(`[render-worker] Starting Sandbox render job=${input.jobId} project=${input.projectId}`);
    const storage = createStorageAdapter({ mode: 'cloud' });
    const result = await executeRenderWorkflowDirect(input, storage);
    return Response.json({ ok: true, ...result });
  } catch (err) {
    console.error(`[render-worker] Job ${input.jobId} failed:`, err);
    return Response.json(
      { error: err instanceof Error ? err.message : 'Render worker failed' },
      { status: 500 },
    );
  }
}
