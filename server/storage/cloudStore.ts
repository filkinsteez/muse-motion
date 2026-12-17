import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { del, get as blobGet, issueSignedToken, presignUrl, put as blobPut, type IssuedSignedToken } from '@vercel/blob';
import { HTTPException } from 'hono/http-exception';
import { createEmptyProject } from '../../src/engine/defaults.js';
import { safeParseProject, type Project } from '../../src/engine/schema.js';
import { createPostgresConnectionsStore } from '../connections/store.js';
import type { PlateMotion } from '../motion/analyze.js';
import { slugify } from '../projects.js';
import type {
  AssetStore,
  CreateProjectOptions,
  ExtendedProjectSummary,
  ExtendedVersionSummary,
  MotionCacheStore,
  ProjectStore,
  RenderArtifact,
  RenderJobStatus,
  RenderJobStore,
  SaveProjectOptions,
  StorageAdapter,
  StoredAssetRecord,
  StoredRenderJob,
} from './types.js';

export interface SqlRunner {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface BlobClient {
  put(
    pathname: string,
    data: Uint8Array | Buffer | string,
    opts?: { contentType?: string; allowOverwrite?: boolean },
  ): Promise<{ pathname: string; url: string }>;
  getBuffer(pathname: string): Promise<Buffer | null>;
  presignGet(
    pathname: string,
    opts?: { ttlSeconds?: number; download?: boolean; method?: 'get' | 'head' },
  ): Promise<string | null>;
  del(pathname: string): Promise<void>;
}

export interface CloudStoreOptions {
  repoRoot: string;
  databaseUrl?: string;
  sql?: SqlRunner;
  blob?: BlobClient;
}

const STEM_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function assertValidProjectId(id: string): void {
  const stem = id.startsWith('dev.') ? id.slice(4) : id;
  if (!STEM_RE.test(stem)) {
    throw new HTTPException(400, { message: `Invalid project id "${id}": use letters, digits, "-" or "_"` });
  }
}

function validateProjectOrThrow(raw: unknown, status: 400 | 422, context: string): Project {
  const parsed = safeParseProject(raw);
  if (!parsed.ok) throw new HTTPException(status, { message: `${context}: ${parsed.error}` });
  return parsed.project;
}

function createNeonRunner(databaseUrl?: string): SqlRunner {
  let cached: ReturnType<typeof neon> | null = null;
  const getClient = () => {
    if (!cached) {
      const url = databaseUrl || process.env.DATABASE_URL;
      if (!url) throw new HTTPException(500, { message: 'DATABASE_URL is not configured for cloud storage' });
      cached = neon(url);
    }
    return cached;
  };
  return {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
      const rows = await getClient().query(text, params);
      return rows as unknown as T[];
    },
  };
}

function createVercelBlobClient(): BlobClient {
  let cachedReadToken: IssuedSignedToken | null = null;

  async function getReadToken(): Promise<IssuedSignedToken> {
    const now = Date.now();
    // Refresh if expiring within 5 minutes.
    if (cachedReadToken && cachedReadToken.validUntil - now > 5 * 60_000) {
      return cachedReadToken;
    }
    cachedReadToken = await issueSignedToken({
      pathname: '*',
      operations: ['get', 'head'],
      validUntil: now + 55 * 60_000,
    });
    return cachedReadToken;
  }

  return {
    async put(pathname, data, opts) {
      const cleanPath = pathname.replace(/^\/+/, '');
      const result = await blobPut(cleanPath, typeof data === 'string' ? data : Buffer.from(data), {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: opts?.allowOverwrite ?? true,
        ...(opts?.contentType ? { contentType: opts.contentType } : {}),
      });
      return { pathname: result.pathname, url: result.url };
    },
    async getBuffer(pathname) {
      const cleanPath = pathname.replace(/^\/+/, '');
      const res = await blobGet(cleanPath, { access: 'private' });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const chunks: Buffer[] = [];
      const reader = res.stream.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(Buffer.from(value));
        }
      } finally {
        reader.releaseLock();
      }
      return Buffer.concat(chunks);
    },
    async presignGet(pathname, opts) {
      const cleanPath = pathname.replace(/^\/+/, '');
      const token = await getReadToken();
      const ttlMs = (opts?.ttlSeconds ?? 900) * 1000;
      const validUntil = Math.min(token.validUntil, Date.now() + ttlMs);
      const operation = opts?.method === 'head' ? 'head' : 'get';
      const { presignedUrl } = await presignUrl(token, {
        operation,
        pathname: cleanPath,
        access: 'private',
        validUntil,
      });
      if (opts?.download && operation === 'get') {
        const u = new URL(presignedUrl);
        u.searchParams.set('download', '1');
        return u.toString();
      }
      return presignedUrl;
    },
    async del(pathname) {
      await del(pathname.replace(/^\/+/, ''));
    },
  };
}

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : new Date().toISOString();
}

function parseJsonColumn<T>(value: unknown): T {
  return typeof value === 'string' ? (JSON.parse(value) as T) : (value as T);
}

interface ProjectRow {
  id: string;
  name: string;
  owner_id: string | null;
  visibility: 'team' | 'private';
  is_template: boolean;
  revision: number;
  data: unknown;
  created_at: Date | string;
  updated_at: Date | string;
}

interface VersionRow {
  id: string;
  project_id: string;
  revision: number;
  data: unknown;
  created_by: string | null;
  created_at: Date | string;
}

interface AssetRow {
  id: string;
  sha256: string;
  kind: StoredAssetRecord['kind'];
  logical_path: string;
  blob_pathname: string;
  proxy_blob_pathname: string | null;
  content_type: string | null;
  size_bytes: string | number | null;
  metadata: unknown;
  created_by: string | null;
  created_at: Date | string;
}

interface RenderJobRow {
  id: string;
  workflow_run_id: string | null;
  project_id: string;
  project_revision: number | null;
  requested_by: string | null;
  spec: unknown;
  status: RenderJobStatus;
  progress: unknown;
  outputs: unknown;
  error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapAssetRow(row: AssetRow): StoredAssetRecord {
  return {
    id: row.id,
    sha256: row.sha256,
    kind: row.kind,
    logicalPath: row.logical_path,
    blobPathname: row.blob_pathname,
    proxyBlobPathname: row.proxy_blob_pathname,
    contentType: row.content_type,
    sizeBytes: row.size_bytes !== null && row.size_bytes !== undefined ? Number(row.size_bytes) : null,
    metadata: parseJsonColumn<Record<string, unknown>>(row.metadata ?? {}),
    createdBy: row.created_by,
    createdAt: asIso(row.created_at),
  };
}

function mapRenderJobRow(row: RenderJobRow): StoredRenderJob {
  const outputs = parseJsonColumn<RenderArtifact[]>(row.outputs ?? []);
  const progress = parseJsonColumn<StoredRenderJob['progress']>(row.progress ?? {});
  const spec = parseJsonColumn<StoredRenderJob['spec']>(row.spec);
  const doneResult =
    row.status === 'done'
      ? {
          jobId: row.id,
          outputDir: `exports/${row.id}`,
          outputs: outputs.map((o) => o.downloadUrl),
          manifests: outputs.filter((o) => o.kind === 'manifest').map((o) => o.downloadUrl),
          artifacts: outputs,
        }
      : undefined;
  return {
    id: row.id,
    workflowRunId: row.workflow_run_id,
    projectId: row.project_id,
    projectRevision: row.project_revision,
    requestedBy: row.requested_by,
    spec,
    status: row.status,
    progress: {
      ...progress,
      jobId: row.id,
      phase: progress.phase ?? (row.status === 'cancelled' ? 'error' : row.status),
    },
    outputs,
    ...(doneResult ? { result: doneResult } : {}),
    error: row.error,
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function makeCloudProjectStore(sql: SqlRunner): ProjectStore {
  return {
    async list(): Promise<ExtendedProjectSummary[]> {
      const rows = await sql.query<Omit<ProjectRow, 'data'> & { archived: boolean }>(
        `SELECT id, name, owner_id, visibility, is_template, revision, created_at, updated_at,
                data->'archived' = 'true'::jsonb AS archived
         FROM projects
         ORDER BY is_template DESC, updated_at DESC, id ASC`,
      );
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        path: `projects/${row.id}.muse.json`,
        revision: row.revision,
        updatedAt: asIso(row.updated_at),
        isTemplate: row.is_template,
        ...(row.archived ? { archived: true } : {}),
        ownerId: row.owner_id,
        visibility: row.visibility,
      }));
    },

    async get(id: string): Promise<Project> {
      assertValidProjectId(id);
      const rows = await sql.query<ProjectRow>(`SELECT * FROM projects WHERE id = $1 LIMIT 1`, [id]);
      const row = rows[0];
      if (!row) throw new HTTPException(404, { message: `Project "${id}" not found` });
      const project = validateProjectOrThrow(parseJsonColumn(row.data), 422, `Project "${id}" failed validation`);
      return {
        ...project,
        id: row.id,
        revision: row.revision,
        updatedAt: asIso(row.updated_at),
      };
    },

    async isTemplate(id: string): Promise<boolean> {
      assertValidProjectId(id);
      const rows = await sql.query<{ is_template: boolean }>(`SELECT is_template FROM projects WHERE id = $1 LIMIT 1`, [id]);
      return Boolean(rows[0]?.is_template);
    },

    async create(input: CreateProjectOptions): Promise<Project> {
      const name = input.name.trim();
      if (!name) throw new HTTPException(400, { message: '"name" is required' });
      const base =
        input.fromId !== undefined
          ? structuredClone(await this.get(input.fromId))
          : createEmptyProject(name);
      delete base.archived;
      const now = new Date().toISOString();
      const slug = slugify(name) || 'project';

      for (let n = 1; n <= 999; n++) {
        const id = n === 1 ? slug : `${slug}-${n}`;
        const project = validateProjectOrThrow(
          {
            ...base,
            id,
            name,
            ...(input.notes !== undefined ? { notes: input.notes } : {}),
            revision: 1,
            createdAt: now,
            updatedAt: now,
          },
          400,
          'Invalid project',
        );
        const inserted = await sql.query<ProjectRow>(
          `INSERT INTO projects (id, name, owner_id, visibility, is_template, revision, data, created_at, updated_at)
           VALUES ($1, $2, $3, $4, FALSE, 1, $5::jsonb, $6::timestamptz, $6::timestamptz)
           ON CONFLICT (id) DO NOTHING
           RETURNING *`,
          [id, name, input.ownerId ?? null, input.visibility ?? 'team', JSON.stringify(project), now],
        );
        if (inserted.length > 0) {
          return project;
        }
      }
      throw new HTTPException(409, { message: `Could not find a free id for "${name}"` });
    },

    async save(id: string, body: unknown, opts?: SaveProjectOptions): Promise<Project> {
      assertValidProjectId(id);
      const parsed = validateProjectOrThrow(body, 400, 'Invalid project');
      if (parsed.id !== id) {
        throw new HTTPException(409, {
          message: `Refusing to save project "${parsed.id}" into "${id}". Reopen the project you meant to edit.`,
        });
      }

      const existingRows = await sql.query<Pick<ProjectRow, 'id' | 'revision' | 'is_template'>>(
        `SELECT id, revision, is_template FROM projects WHERE id = $1 LIMIT 1`,
        [id],
      );
      const existing = existingRows[0];
      if (!existing) {
        throw new HTTPException(404, { message: `Project "${id}" not found (create projects with POST /api/projects)` });
      }
      if (existing.is_template && !opts?.allowTemplateMutation) {
        throw new HTTPException(403, {
          message: `Project "${id}" is a read-only template. Clone it first via createProject({ name, fromId: "${id}" }) before editing.`,
        });
      }

      const expectedRevision = opts?.expectedRevision ?? parsed.revision;
      if (expectedRevision !== existing.revision) {
        throw new HTTPException(409, {
          message: `Conflict saving "${id}": your copy is at revision r${expectedRevision}, but the latest saved revision is r${existing.revision}. Reload to sync recent changes.`,
        });
      }

      const now = new Date().toISOString();
      const nextRevision = existing.revision + 1;
      const nextProject: Project = {
        ...parsed,
        id,
        revision: nextRevision,
        updatedAt: now,
      };

      const updated = await sql.query<ProjectRow>(
        `UPDATE projects
         SET name = $1, data = $2::jsonb, revision = $3, updated_at = $4::timestamptz
         WHERE id = $5 AND revision = $6
         RETURNING id, revision, updated_at`,
        [nextProject.name, JSON.stringify(nextProject), nextRevision, now, id, expectedRevision],
      );
      if (updated.length === 0) {
        throw new HTTPException(409, {
          message: `Conflict saving "${id}": another edit landed concurrently. Reload and retry.`,
        });
      }
      return nextProject;
    },

    async listVersions(id: string): Promise<ExtendedVersionSummary[]> {
      assertValidProjectId(id);
      const rows = await sql.query<Omit<VersionRow, 'data'>>(
        `SELECT id, project_id, revision, created_by, created_at
         FROM project_versions
         WHERE project_id = $1
         ORDER BY created_at DESC, revision DESC`,
        [id],
      );
      return rows.map((row) => ({
        id: row.id,
        path: `/api/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(row.id)}`,
        revision: row.revision,
        createdAt: asIso(row.created_at),
        createdBy: row.created_by,
      }));
    },

    async snapshotVersion(id: string, actor?: string | null): Promise<{ id?: string; path: string; revision: number }> {
      const current = await this.get(id);
      const latest = await sql.query<Pick<VersionRow, 'id' | 'revision'>>(
        `SELECT id, revision FROM project_versions WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [id],
      );
      if (latest[0] && latest[0].revision === current.revision) {
        return {
          id: latest[0].id,
          path: `/api/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(latest[0].id)}`,
          revision: latest[0].revision,
        };
      }
      const versionId = `v-${randomUUID().slice(0, 12)}-r${current.revision}`;
      await sql.query(
        `INSERT INTO project_versions (id, project_id, revision, data, created_by)
         VALUES ($1, $2, $3, $4::jsonb, $5)`,
        [versionId, id, current.revision, JSON.stringify(current), actor ?? null],
      );
      return {
        id: versionId,
        path: `/api/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
        revision: current.revision,
      };
    },

    async getVersionData(id: string, versionIdOrPath: string): Promise<Project> {
      assertValidProjectId(id);
      const versionId = versionIdOrPath.split('/').pop() ?? versionIdOrPath;
      const rows = await sql.query<VersionRow>(
        `SELECT * FROM project_versions WHERE project_id = $1 AND id = $2 LIMIT 1`,
        [id, versionId],
      );
      const row = rows[0];
      if (!row) throw new HTTPException(404, { message: `Version "${versionId}" not found for project "${id}"` });
      return validateProjectOrThrow(parseJsonColumn(row.data), 422, `Invalid version snapshot "${versionId}"`);
    },

    async seedTemplate(project: Project): Promise<Project> {
      const validated = validateProjectOrThrow(project, 400, 'Invalid template project');
      const now = new Date().toISOString();
      await sql.query(
        `INSERT INTO projects (id, name, owner_id, visibility, is_template, revision, data, created_at, updated_at)
         VALUES ($1, $2, 'system', 'team', TRUE, $3, $4::jsonb, $5::timestamptz, $5::timestamptz)
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             is_template = TRUE,
             revision = GREATEST(projects.revision, EXCLUDED.revision),
             data = EXCLUDED.data,
             updated_at = EXCLUDED.updated_at`,
        [validated.id, validated.name, validated.revision, JSON.stringify(validated), now],
      );
      return validated;
    },
  };
}

function makeCloudAssetStore(sql: SqlRunner, blob: BlobClient): AssetStore {
  return {
    async findBySha256(sha256: string) {
      const rows = await sql.query<AssetRow>(`SELECT * FROM assets WHERE sha256 = $1 LIMIT 1`, [sha256]);
      return rows[0] ? mapAssetRow(rows[0]) : null;
    },
    async findByLogicalPath(logicalPath: string) {
      const clean = logicalPath.replace(/^\/+/, '');
      const rows = await sql.query<AssetRow>(`SELECT * FROM assets WHERE logical_path = $1 LIMIT 1`, [clean]);
      return rows[0] ? mapAssetRow(rows[0]) : null;
    },
    async upsert(record) {
      const cleanPath = record.logicalPath.replace(/^\/+/, '');
      const existingBySha = await this.findBySha256(record.sha256);
      if (existingBySha && existingBySha.logicalPath !== cleanPath) {
        const rows = await sql.query<AssetRow>(
          `UPDATE assets
           SET proxy_blob_pathname = COALESCE($1, proxy_blob_pathname),
               metadata = metadata || $2::jsonb
           WHERE id = $3
           RETURNING *`,
          [record.proxyBlobPathname ?? null, JSON.stringify(record.metadata ?? {}), existingBySha.id],
        );
        return mapAssetRow(rows[0]!);
      }

      const rows = await sql.query<AssetRow>(
        `INSERT INTO assets (id, sha256, kind, logical_path, blob_pathname, proxy_blob_pathname, content_type, size_bytes, metadata, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
         ON CONFLICT (logical_path) DO UPDATE
         SET sha256 = EXCLUDED.sha256,
             kind = EXCLUDED.kind,
             blob_pathname = EXCLUDED.blob_pathname,
             proxy_blob_pathname = COALESCE(EXCLUDED.proxy_blob_pathname, assets.proxy_blob_pathname),
             content_type = EXCLUDED.content_type,
             size_bytes = EXCLUDED.size_bytes,
             metadata = assets.metadata || EXCLUDED.metadata
         RETURNING *`,
        [
          record.id,
          record.sha256,
          record.kind,
          cleanPath,
          record.blobPathname,
          record.proxyBlobPathname ?? null,
          record.contentType ?? null,
          record.sizeBytes ?? null,
          JSON.stringify(record.metadata ?? {}),
          record.createdBy ?? null,
        ],
      );
      return mapAssetRow(rows[0]!);
    },
    async list(kind) {
      const rows = kind
        ? await sql.query<AssetRow>(`SELECT * FROM assets WHERE kind = $1 ORDER BY created_at DESC`, [kind])
        : await sql.query<AssetRow>(`SELECT * FROM assets ORDER BY created_at DESC`);
      return rows.map(mapAssetRow);
    },
    putBlob(pathname, data, opts) {
      return blob.put(pathname, data, opts);
    },
    getBlobBuffer(pathname) {
      return blob.getBuffer(pathname);
    },
    getPresignedUrl(pathname, opts) {
      return blob.presignGet(pathname, opts);
    },
    deleteBlob(pathname) {
      return blob.del(pathname);
    },
  };
}

function makeCloudRenderJobStore(sql: SqlRunner): RenderJobStore {
  return {
    async create(input) {
      const now = new Date().toISOString();
      const progress = { jobId: input.id, phase: 'queued' as const, message: 'Queued for cloud render' };
      const rows = await sql.query<RenderJobRow>(
        `INSERT INTO render_jobs (id, workflow_run_id, project_id, project_revision, requested_by, spec, status, progress, outputs, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'queued', $7::jsonb, '[]'::jsonb, $8::timestamptz, $8::timestamptz)
         RETURNING *`,
        [
          input.id,
          input.workflowRunId ?? null,
          input.projectId,
          input.projectRevision ?? null,
          input.requestedBy ?? null,
          JSON.stringify(input.spec),
          JSON.stringify(progress),
          now,
        ],
      );
      return mapRenderJobRow(rows[0]!);
    },
    async get(id: string) {
      const rows = await sql.query<RenderJobRow>(`SELECT * FROM render_jobs WHERE id = $1 LIMIT 1`, [id]);
      return rows[0] ? mapRenderJobRow(rows[0]) : null;
    },
    async list(opts) {
      const limit = opts?.limit ?? 50;
      const rows = opts?.projectId
        ? await sql.query<RenderJobRow>(
            `SELECT * FROM render_jobs WHERE project_id = $1 ORDER BY created_at DESC LIMIT $2`,
            [opts.projectId, limit],
          )
        : await sql.query<RenderJobRow>(`SELECT * FROM render_jobs ORDER BY created_at DESC LIMIT $1`, [limit]);
      return rows.map(mapRenderJobRow);
    },
    async setWorkflowRunId(id, workflowRunId) {
      await sql.query(`UPDATE render_jobs SET workflow_run_id = $1, updated_at = NOW() WHERE id = $2`, [workflowRunId, id]);
    },
    async updateProgress(id, progress) {
      await sql.query(
        `UPDATE render_jobs
         SET status = CASE WHEN status IN ('done', 'error', 'cancelled') THEN status ELSE $1 END,
             progress = $2::jsonb,
             updated_at = NOW()
         WHERE id = $3`,
        [progress.phase, JSON.stringify({ ...progress, jobId: id }), id],
      );
    },
    async complete(id, result, outputs) {
      const progress = {
        jobId: id,
        phase: 'done' as const,
        outputs: outputs.map((o) => o.downloadUrl),
        message: `${outputs.filter((o) => o.kind === 'mp4' || o.kind === 'prores').length || outputs.length} output(s) ready`,
      };
      await sql.query(
        `UPDATE render_jobs
         SET status = 'done',
             progress = $1::jsonb,
             outputs = $2::jsonb,
             error = NULL,
             updated_at = NOW()
         WHERE id = $3`,
        [JSON.stringify(progress), JSON.stringify(outputs), id],
      );
      void result;
    },
    async fail(id, message, cancelled) {
      const status: RenderJobStatus = cancelled ? 'cancelled' : 'error';
      const progress = { jobId: id, phase: 'error' as const, message };
      await sql.query(
        `UPDATE render_jobs
         SET status = $1,
             progress = $2::jsonb,
             error = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [status, JSON.stringify(progress), message, id],
      );
    },
    async cancel(id) {
      const rows = await sql.query<{ id: string }>(
        `UPDATE render_jobs
         SET status = 'cancelled',
             error = 'Cancelled',
             progress = jsonb_build_object('jobId', $1::text, 'phase', 'error', 'message', 'Cancelled'),
             updated_at = NOW()
         WHERE id = $1 AND status NOT IN ('done', 'error', 'cancelled')
         RETURNING id`,
        [id],
      );
      return rows.length > 0;
    },
  };
}

function makeCloudMotionCacheStore(sql: SqlRunner): MotionCacheStore {
  return {
    async get(cacheKey: string) {
      const rows = await sql.query<{ data: unknown }>(`SELECT data FROM motion_cache WHERE cache_key = $1 LIMIT 1`, [cacheKey]);
      return rows[0] ? parseJsonColumn<PlateMotion>(rows[0].data) : null;
    },
    async set(cacheKey: string, assetSha256: string | null, data: PlateMotion) {
      await sql.query(
        `INSERT INTO motion_cache (cache_key, asset_sha256, data)
         VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (cache_key) DO UPDATE SET data = EXCLUDED.data, created_at = NOW()`,
        [cacheKey, assetSha256, JSON.stringify(data)],
      );
    },
  };
}

export function createCloudStorageAdapter(opts: CloudStoreOptions): StorageAdapter {
  const sql = opts.sql ?? createNeonRunner(opts.databaseUrl);
  const blob = opts.blob ?? createVercelBlobClient();
  return {
    mode: 'cloud',
    repoRoot: path.resolve(opts.repoRoot),
    projects: makeCloudProjectStore(sql),
    assets: makeCloudAssetStore(sql, blob),
    renderJobs: makeCloudRenderJobStore(sql),
    motionCache: makeCloudMotionCacheStore(sql),
    connections: createPostgresConnectionsStore(sql),
  };
}
