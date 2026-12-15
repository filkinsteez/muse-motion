import { promises as fs, statSync } from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { streamSSE } from 'hono/streaming';
import { z } from 'zod';
import type { LayerId, RenderJobSpec, RenderProgress, RenderResult } from '../../src/engine/contracts.js';
import { newId } from '../../src/engine/defaults.js';
import { FORMAT_IDS } from '../../src/engine/formats.js';
import type { FormatId } from '../../src/engine/schema.js';
import { errorMessage } from '../projects.js';
import type { RenderArtifact, StoredRenderJob } from '../storage/types.js';
import { serveBytesWithRange } from './assets.js';
import type { ServerContext } from './context.js';
import { jsonBodyLimit, readJsonBody, resolveInsideRepo } from './http.js';

export type RunRenderFn = (
  spec: RenderJobSpec,
  onProgress: (p: RenderProgress) => void,
  opts?: { jobId?: string; baseUrl?: string; signal?: AbortSignal },
) => Promise<RenderResult>;

type ProgressListener = (p: RenderProgress) => void;

export interface RenderJob {
  id: string;
  spec: RenderJobSpec;
  createdAt: string;
  progress: RenderProgress;
  result?: RenderResult;
  controller: AbortController;
  listeners: Set<ProgressListener>;
}

const LAYER_IDS = ['phone', 'bubbles', 'combined'] as const satisfies readonly LayerId[];
const frame = z.number().int().nonnegative();

const RenderJobSpecSchema = z
  .object({
    projectPath: z.string().min(1),
    formats: z.array(z.enum(FORMAT_IDS as [FormatId, ...FormatId[]])).min(1),
    layers: z.array(z.enum(LAYER_IDS)).min(1),
    locales: z.array(z.string().min(1)).min(1),
    outputs: z.object({
      pngSequence: z.boolean(),
      prores: z.boolean(),
      mp4: z.boolean(),
      stills: z.array(frame).optional(),
    }),
    beatIds: z.array(z.string().min(1)).optional(),
    frameRange: z.tuple([frame, frame]).refine(([start, end]) => end > start, 'end must be greater than start').optional(),
    outDir: z.string().min(1).optional(),
    includePlateAudio: z.boolean().optional(),
    concurrency: z.number().int().min(1).max(32).optional(),
  })
  .passthrough();

export function isTerminal(progress: RenderProgress): boolean {
  return progress.phase === 'done' || progress.phase === 'error';
}

/** In-memory render jobs for local FS mode, run one at a time in submission order. */
export class RenderQueue {
  private readonly jobs = new Map<string, RenderJob>();
  private readonly pending: RenderJob[] = [];
  private active: RenderJob | undefined;

  constructor(private readonly run: RunRenderFn) {}

  enqueue(spec: RenderJobSpec): RenderJob {
    const id = newId('job');
    const job: RenderJob = {
      id,
      spec,
      createdAt: new Date().toISOString(),
      progress: { jobId: id, phase: 'queued' },
      controller: new AbortController(),
      listeners: new Set(),
    };
    this.jobs.set(id, job);
    this.pending.push(job);
    this.refreshQueuedMessages();
    void this.pump();
    return job;
  }

  get(id: string): RenderJob | undefined {
    return this.jobs.get(id);
  }

  list(): RenderJob[] {
    return [...this.jobs.values()].reverse();
  }

  /** Drops a queued job or aborts the running one; false when the job already finished. */
  cancel(job: RenderJob): boolean {
    if (isTerminal(job.progress)) return false;
    const index = this.pending.indexOf(job);
    if (index >= 0) {
      this.pending.splice(index, 1);
      this.emit(job, { jobId: job.id, phase: 'error', message: 'Cancelled' });
      this.refreshQueuedMessages();
    } else {
      job.controller.abort(new Error('Cancelled'));
    }
    return true;
  }

  subscribe(job: RenderJob, listener: ProgressListener): () => void {
    job.listeners.add(listener);
    return () => job.listeners.delete(listener);
  }

  private emit(job: RenderJob, progress: RenderProgress): void {
    job.progress = progress;
    for (const listener of job.listeners) {
      try {
        listener(progress);
      } catch (err) {
        console.warn(`[api] render progress listener failed: ${errorMessage(err)}`);
      }
    }
  }

  private refreshQueuedMessages(): void {
    this.pending.forEach((job, index) => {
      const ahead = index + (this.active ? 1 : 0);
      this.emit(job, { jobId: job.id, phase: 'queued', message: ahead ? `Waiting for ${ahead} job(s) ahead` : 'Starting soon' });
    });
  }

  private async pump(): Promise<void> {
    if (this.active) return;
    const job = this.pending.shift();
    if (!job) return;
    this.active = job;
    this.refreshQueuedMessages();
    this.emit(job, { jobId: job.id, phase: 'preparing', message: 'Starting' });
    let reportedDone: RenderProgress | undefined;
    try {
      const result = await this.run(
        job.spec,
        (p) => {
          const progress: RenderProgress = { ...p, jobId: job.id };
          if (p.phase === 'done') reportedDone = progress;
          else if (p.phase !== 'error') this.emit(job, progress);
        },
        { jobId: job.id, signal: job.controller.signal },
      );
      job.result = { ...result, jobId: job.id };
      this.emit(job, { ...reportedDone, jobId: job.id, phase: 'done', outputs: result.outputs, message: reportedDone?.message ?? 'Done' });
    } catch (err) {
      const message = job.controller.signal.aborted ? 'Cancelled' : errorMessage(err);
      this.emit(job, { ...job.progress, phase: 'error', message });
    } finally {
      this.active = undefined;
      void this.pump();
    }
  }
}

function describeZodError(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; ');
}

function projectIdFromPath(projectPath: string): string {
  const clean = projectPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const devMatch = /^projects\/dev\/([^/]+)\.muse\.json$/.exec(clean);
  if (devMatch) return `dev.${devMatch[1]!}`;
  const mainMatch = /^(?:projects\/)?([^/]+)\.muse\.json$/.exec(clean);
  return mainMatch ? mainMatch[1]! : path.posix.basename(clean, '.muse.json');
}

function normalizeSpecFs(root: string, spec: RenderJobSpec): RenderJobSpec {
  const project = resolveInsideRepo(root, spec.projectPath);
  const isFile = (() => {
    try {
      return statSync(project.abs).isFile();
    } catch {
      return false;
    }
  })();
  if (!isFile) throw new HTTPException(404, { message: `Project file not found: ${spec.projectPath}` });
  const outDir = spec.outDir === undefined ? undefined : resolveInsideRepo(root, spec.outDir).rel;
  return { ...spec, projectPath: project.rel, ...(outDir !== undefined ? { outDir } : {}) };
}

function jobView(job: RenderJob): { progress: RenderProgress; result?: RenderResult } {
  return { progress: job.progress, ...(job.result ? { result: job.result } : {}) };
}

function cloudJobView(job: StoredRenderJob): {
  jobId: string;
  projectId: string;
  status: StoredRenderJob['status'];
  createdAt: string;
  spec: RenderJobSpec;
  progress: RenderProgress;
  result?: RenderResult & { artifacts?: RenderArtifact[] };
  artifacts: RenderArtifact[];
  error?: string | null;
} {
  return {
    jobId: job.id,
    projectId: job.projectId,
    status: job.status,
    createdAt: job.createdAt,
    spec: job.spec,
    progress: job.progress,
    ...(job.result ? { result: job.result } : {}),
    artifacts: job.outputs,
    ...(job.error ? { error: job.error } : {}),
  };
}

function mimeForArtifact(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.mov') return 'video/quicktime';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.json') return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

function requestActor(c: { get: (key: string) => unknown }): string | null {
  const user = c.get('museUser') as { email?: string | null; id?: string } | undefined;
  return user?.email ?? user?.id ?? null;
}

export function renderRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  const queue = ctx.renderQueue;
  const isCloud = ctx.storage.mode === 'cloud';

  const findLocalJob = (id: string): RenderJob => {
    const job = queue.get(id);
    if (!job) throw new HTTPException(404, { message: `Render job "${id}" not found` });
    return job;
  };

  app.post('/', jsonBodyLimit, async (c) => {
    const parsed = RenderJobSpecSchema.safeParse(await readJsonBody(c));
    if (!parsed.success) throw new HTTPException(400, { message: `Invalid render spec: ${describeZodError(parsed.error)}` });

    if (isCloud) {
      const projectId = projectIdFromPath(parsed.data.projectPath);
      const project = await ctx.storage.projects.get(projectId);
      const jobId = newId('job');
      const spec: RenderJobSpec = { ...parsed.data, projectPath: `projects/${project.id}.muse.json` };
      await ctx.storage.renderJobs.create({
        id: jobId,
        projectId: project.id,
        projectRevision: project.revision,
        requestedBy: requestActor(c),
        spec,
      });
      if (ctx.dispatchCloudRender) {
        const dispatched = await ctx.dispatchCloudRender({
          jobId,
          projectId: project.id,
          spec,
          requestedBy: requestActor(c),
        });
        if (dispatched.workflowRunId) {
          await ctx.storage.renderJobs.setWorkflowRunId(jobId, dispatched.workflowRunId);
        }
      }
      return c.json({ jobId }, 202);
    }

    const job = queue.enqueue(normalizeSpecFs(ctx.repoRoot, parsed.data));
    return c.json({ jobId: job.id }, 202);
  });

  app.get('/', async (c) => {
    const projectId = c.req.query('projectId')?.trim() || undefined;
    if (isCloud) {
      const jobs = await ctx.storage.renderJobs.list({ projectId, limit: 30 });
      return c.json({ jobs: jobs.map(cloudJobView) });
    }
    const jobs = queue.list().filter((job) => !projectId || projectIdFromPath(job.spec.projectPath) === projectId);
    return c.json({ jobs: jobs.map((job) => ({ jobId: job.id, createdAt: job.createdAt, ...jobView(job) })) });
  });

  app.get('/:jobId', async (c) => {
    const jobId = c.req.param('jobId');
    if (isCloud) {
      const job = await ctx.storage.renderJobs.get(jobId);
      if (!job) throw new HTTPException(404, { message: `Render job "${jobId}" not found` });
      return c.json(cloudJobView(job));
    }
    return c.json(jobView(findLocalJob(jobId)));
  });

  app.delete('/:jobId', async (c) => {
    const jobId = c.req.param('jobId');
    if (isCloud) {
      const existing = await ctx.storage.renderJobs.get(jobId);
      if (!existing) throw new HTTPException(404, { message: `Render job "${jobId}" not found` });
      const cancelled = await ctx.storage.renderJobs.cancel(jobId);
      if (!cancelled) throw new HTTPException(409, { message: `Render job "${jobId}" already finished` });
      return c.json({ ok: true });
    }
    const job = findLocalJob(jobId);
    if (!queue.cancel(job)) throw new HTTPException(409, { message: `Render job "${job.id}" already finished` });
    return c.json({ ok: true });
  });

  app.get('/:jobId/download/:artifact', async (c) => {
    const jobId = c.req.param('jobId');
    const artifactName = decodeURIComponent(c.req.param('artifact'));
    const forceDownload = c.req.query('inline') !== '1';

    if (isCloud) {
      const job = await ctx.storage.renderJobs.get(jobId);
      if (!job) throw new HTTPException(404, { message: `Render job "${jobId}" not found` });
      const artifact = job.outputs.find((a) => a.name === artifactName);
      if (!artifact?.blobPathname) throw new HTTPException(404, { message: `Artifact "${artifactName}" not found` });
      const method = c.req.method === 'HEAD' ? 'head' : 'get';
      const url = await ctx.storage.assets.getPresignedUrl(artifact.blobPathname, {
        ttlSeconds: 900,
        download: forceDownload,
        method,
      });
      if (!url) throw new HTTPException(404, { message: `Artifact "${artifactName}" is unavailable` });
      c.header('cache-control', method === 'head' ? 'no-store' : 'private, max-age=300');
      return c.redirect(url, 307);
    }

    const job = queue.get(jobId);
    const stored = job ? null : await ctx.storage.renderJobs.get(jobId);
    const candidates = job?.result?.outputs ?? stored?.outputs.map((o) => o.localPath).filter((x): x is string => Boolean(x)) ?? [];
    const match = candidates.find((p) => path.basename(p) === artifactName);
    if (!match) throw new HTTPException(404, { message: `Artifact "${artifactName}" not found for job "${jobId}"` });
    const bytes = await fs.readFile(match).catch(() => null);
    if (!bytes) throw new HTTPException(404, { message: `Artifact file missing: ${artifactName}` });
    return serveBytesWithRange(c.req.raw, bytes, mimeForArtifact(artifactName), {
      ...(forceDownload ? { 'content-disposition': `attachment; filename="${artifactName}"` } : {}),
    });
  });

  app.get('/:jobId/events', async (c) => {
    const jobId = c.req.param('jobId');

    if (isCloud) {
      const initial = await ctx.storage.renderJobs.get(jobId);
      if (!initial) throw new HTTPException(404, { message: `Render job "${jobId}" not found` });

      return streamSSE(c, async (stream) => {
        let aborted = false;
        stream.onAbort(() => {
          aborted = true;
        });

        let lastPayload = '';
        for (let tick = 0; tick < 180 && !aborted; tick++) {
          const current = await ctx.storage.renderJobs.get(jobId);
          if (!current) break;
          const serialized = JSON.stringify(current.progress);
          if (serialized !== lastPayload) {
            lastPayload = serialized;
            await stream.writeSSE({ event: 'progress', data: serialized });
          }
          if (current.status === 'done' || current.status === 'error' || current.status === 'cancelled') {
            break;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      });
    }

    const job = findLocalJob(jobId);
    return streamSSE(c, async (stream) => {
      let writes = Promise.resolve();
      const enqueueWrite = (write: () => Promise<unknown>) => {
        writes = writes.then(write).then(
          () => undefined,
          () => undefined,
        );
      };
      const sendProgress = (p: RenderProgress) => enqueueWrite(() => stream.writeSSE({ event: 'progress', data: JSON.stringify(p) }));

      await new Promise<void>((resolve) => {
        let finished = false;
        const keepAlive = setInterval(() => enqueueWrite(() => stream.write(': keep-alive\n\n')), 15_000);
        const finish = () => {
          if (finished) return;
          finished = true;
          clearInterval(keepAlive);
          unsubscribe();
          resolve();
        };
        const unsubscribe = queue.subscribe(job, (p) => {
          sendProgress(p);
          if (isTerminal(p)) finish();
        });
        stream.onAbort(finish);
        sendProgress(job.progress);
        if (isTerminal(job.progress)) finish();
      });
      await writes;
    });
  });

  return app;
}
