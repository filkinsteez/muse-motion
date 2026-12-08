import { waitUntil } from '@vercel/functions';
import type { DispatchCloudRenderFn } from '../routes/context.js';
import type { StorageAdapter } from '../storage/types.js';
import { executeRenderWorkflowDirect, renderVideoWorkflow, type CloudRenderWorkflowInput } from './renderWorkflow.js';

export interface CloudRenderDispatcherOptions {
  storage: StorageAdapter;
  publicBaseUrl: string;
}

/**
 * Dispatches an async cloud render job without blocking the HTTP / MCP caller:
 * - When `MUSE_WORKFLOW_ENABLED=1` (Workflow-compiled runtime), invokes `start(renderVideoWorkflow, [input])`.
 * - Otherwise triggers `/api/internal/render-worker` (or `waitUntil` direct Sandbox execution) in the background.
 */
export function createCloudRenderDispatcher(opts: CloudRenderDispatcherOptions): DispatchCloudRenderFn {
  return async ({ jobId, projectId, spec }) => {
    const input: CloudRenderWorkflowInput = {
      jobId,
      projectId,
      spec,
      publicBaseUrl: opts.publicBaseUrl,
    };

    if (process.env.MUSE_WORKFLOW_ENABLED === '1') {
      const { start } = await import('workflow/api');
      const run = await start(renderVideoWorkflow, [input]);
      return { workflowRunId: run.runId };
    }

    const internalSecret = process.env.MUSE_INTERNAL_WORKER_SECRET?.trim();
    const base = opts.publicBaseUrl.replace(/\/+$/, '');

    // Prefer calling the dedicated `/api/internal/render-worker` Vercel Function so it gets its own
    // full `maxDuration` budget independent of the calling API/MCP request.
    if (internalSecret && base.startsWith('http')) {
      const trigger = fetch(`${base}/api/internal/render-worker`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-muse-internal-secret': internalSecret,
        },
        body: JSON.stringify(input),
      }).catch(async (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        await opts.storage.renderJobs.fail(jobId, `Failed to dispatch render worker: ${msg}`);
      });

      waitUntil(trigger);
      return { workflowRunId: `worker-${jobId}` };
    }

    // Fallback: run in background via Vercel Fluid Compute `waitUntil`.
    waitUntil(
      executeRenderWorkflowDirect(input, opts.storage).catch((err: unknown) => {
        console.error(`[render-dispatch] job ${jobId} failed:`, err);
      }),
    );
    return { workflowRunId: `direct-${jobId}` };
  };
}
