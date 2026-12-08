import { promises as fs } from 'node:fs';
import path from 'node:path';
import { HTTPException } from 'hono/http-exception';
import { safeParseProject, type Project } from '../../src/engine/schema.js';
import { createFsConnectionsStore } from '../connections/store.js';
import type { PlateMotion } from '../motion/analyze.js';
import {
  createProject,
  listProjects,
  listVersions,
  readProject,
  snapshotVersion,
  writeFileAtomic,
  writeProject,
} from '../projects.js';
import { resolveInsideRepo } from '../routes/http.js';
import type {
  AssetStore,
  CreateProjectOptions,
  ExtendedProjectSummary,
  ExtendedVersionSummary,
  MotionCacheStore,
  ProjectStore,
  RenderArtifact,
  RenderJobStore,
  SaveProjectOptions,
  StorageAdapter,
  StoredAssetRecord,
  StoredRenderJob,
} from './types.js';

function makeFsProjectStore(repoRoot: string): ProjectStore {
  return {
    async list(): Promise<ExtendedProjectSummary[]> {
      return listProjects(repoRoot);
    },
    async get(id: string): Promise<Project> {
      return readProject(repoRoot, id);
    },
    async isTemplate(): Promise<boolean> {
      return false;
    },
    async create(input: CreateProjectOptions): Promise<Project> {
      const created = await createProject(repoRoot, { name: input.name, fromId: input.fromId });
      if (input.notes !== undefined) {
        return writeProject(repoRoot, created.id, { ...created, notes: input.notes });
      }
      return created;
    },
    async save(id: string, body: unknown, _opts?: SaveProjectOptions): Promise<Project> {
      return writeProject(repoRoot, id, body);
    },
    async listVersions(id: string): Promise<ExtendedVersionSummary[]> {
      const versions = await listVersions(repoRoot, id);
      return versions.map((v) => ({
        ...v,
        id: path.posix.basename(v.path),
      }));
    },
    async snapshotVersion(id: string): Promise<{ id?: string; path: string; revision: number }> {
      const snapped = await snapshotVersion(repoRoot, id);
      return { ...snapped, id: path.posix.basename(snapped.path) };
    },
    async getVersionData(id: string, versionIdOrPath: string): Promise<Project> {
      const rel = versionIdOrPath.includes('/')
        ? versionIdOrPath
        : `projects/versions/${id}/${versionIdOrPath}`;
      const { abs } = resolveInsideRepo(repoRoot, rel);
      const rawText = await fs.readFile(abs, 'utf8').catch(() => {
        throw new HTTPException(404, { message: `Version "${versionIdOrPath}" not found` });
      });
      const parsed = safeParseProject(JSON.parse(rawText));
      if (!parsed.ok) throw new HTTPException(422, { message: `Invalid version snapshot: ${parsed.error}` });
      return parsed.project;
    },
  };
}

function makeFsAssetStore(repoRoot: string): AssetStore {
  const bySha = new Map<string, StoredAssetRecord>();
  const byPath = new Map<string, StoredAssetRecord>();

  return {
    async findBySha256(sha256: string) {
      return bySha.get(sha256) ?? null;
    },
    async findByLogicalPath(logicalPath: string) {
      const normalized = logicalPath.replace(/^\/+/, '');
      const cached = byPath.get(normalized);
      if (cached) return cached;
      const abs = path.join(repoRoot, normalized);
      const stat = await fs.stat(abs).catch(() => undefined);
      if (!stat?.isFile()) return null;
      return {
        id: normalized,
        sha256: '',
        kind: 'other',
        logicalPath: normalized,
        blobPathname: normalized,
        sizeBytes: stat.size,
        metadata: {},
        createdAt: stat.mtime.toISOString(),
      };
    },
    async upsert(record) {
      const full: StoredAssetRecord = { ...record, createdAt: new Date().toISOString() };
      if (full.sha256) bySha.set(full.sha256, full);
      byPath.set(full.logicalPath.replace(/^\/+/, ''), full);
      return full;
    },
    async list(kind) {
      const all = [...byPath.values()];
      return kind ? all.filter((a) => a.kind === kind) : all;
    },
    async putBlob(pathname, data) {
      const rel = pathname.replace(/^\/+/, '');
      const abs = path.join(repoRoot, rel);
      await writeFileAtomic(abs, typeof data === 'string' ? data : new Uint8Array(data));
      return { pathname: rel, url: '/' + encodeURI(rel) };
    },
    async getBlobBuffer(pathname) {
      const rel = pathname.replace(/^\/+/, '');
      const abs = path.join(repoRoot, rel);
      return fs.readFile(abs).catch(() => null);
    },
    async getPresignedUrl(pathname) {
      const rel = pathname.replace(/^\/+/, '');
      const abs = path.join(repoRoot, rel);
      const exists = await fs.stat(abs).then((s) => s.isFile(), () => false);
      return exists ? '/' + encodeURI(rel) : null;
    },
    async deleteBlob(pathname) {
      const rel = pathname.replace(/^\/+/, '');
      await fs.rm(path.join(repoRoot, rel), { force: true });
    },
  };
}

function makeFsRenderJobStore(): RenderJobStore {
  const jobs = new Map<string, StoredRenderJob>();

  return {
    async create(input) {
      const now = new Date().toISOString();
      const job: StoredRenderJob = {
        id: input.id,
        workflowRunId: input.workflowRunId ?? null,
        projectId: input.projectId,
        projectRevision: input.projectRevision ?? null,
        requestedBy: input.requestedBy ?? null,
        spec: input.spec,
        status: 'queued',
        progress: { jobId: input.id, phase: 'queued' },
        outputs: [],
        error: null,
        createdAt: now,
        updatedAt: now,
      };
      jobs.set(job.id, job);
      return job;
    },
    async get(id) {
      return jobs.get(id) ?? null;
    },
    async list(opts) {
      let all = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      if (opts?.projectId) all = all.filter((j) => j.projectId === opts.projectId);
      if (opts?.limit) all = all.slice(0, opts.limit);
      return all;
    },
    async setWorkflowRunId(id, workflowRunId) {
      const job = jobs.get(id);
      if (job) {
        job.workflowRunId = workflowRunId;
        job.updatedAt = new Date().toISOString();
      }
    },
    async updateProgress(id, progress) {
      const job = jobs.get(id);
      if (!job) return;
      job.progress = progress;
      job.status = progress.phase;
      job.updatedAt = new Date().toISOString();
    },
    async complete(id, result, outputs: RenderArtifact[]) {
      const job = jobs.get(id);
      if (!job) return;
      job.status = 'done';
      job.outputs = outputs;
      job.result = { ...result, artifacts: outputs };
      job.progress = { jobId: id, phase: 'done', outputs: result.outputs, message: 'Done' };
      job.updatedAt = new Date().toISOString();
    },
    async fail(id, message, cancelled) {
      const job = jobs.get(id);
      if (!job) return;
      job.status = cancelled ? 'cancelled' : 'error';
      job.error = message;
      job.progress = { ...job.progress, jobId: id, phase: 'error', message };
      job.updatedAt = new Date().toISOString();
    },
    async cancel(id) {
      const job = jobs.get(id);
      if (!job || job.status === 'done' || job.status === 'error' || job.status === 'cancelled') return false;
      job.status = 'cancelled';
      job.error = 'Cancelled';
      job.progress = { ...job.progress, jobId: id, phase: 'error', message: 'Cancelled' };
      job.updatedAt = new Date().toISOString();
      return true;
    },
  };
}

function makeFsMotionCacheStore(repoRoot: string): MotionCacheStore {
  return {
    async get(cacheKey: string) {
      const file = path.join(repoRoot, 'cache', 'motion', `${cacheKey}.json`);
      return fs
        .readFile(file, 'utf8')
        .then((raw) => JSON.parse(raw) as PlateMotion)
        .catch(() => null);
    },
    async set(cacheKey: string, _assetSha256: string | null, data: PlateMotion) {
      const file = path.join(repoRoot, 'cache', 'motion', `${cacheKey}.json`);
      await writeFileAtomic(file, JSON.stringify(data));
    },
  };
}

export function createFsStorageAdapter(repoRoot: string): StorageAdapter {
  const absRoot = path.resolve(repoRoot);
  return {
    mode: 'fs',
    repoRoot: absRoot,
    projects: makeFsProjectStore(absRoot),
    assets: makeFsAssetStore(absRoot),
    renderJobs: makeFsRenderJobStore(),
    motionCache: makeFsMotionCacheStore(absRoot),
    connections: createFsConnectionsStore(path.join(absRoot, '.muse-connections.json')),
  };
}
