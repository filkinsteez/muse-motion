import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HTTPException } from 'hono/http-exception';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../src/engine/defaults';
import { createApp } from '../routes/index';
import { createCloudStorageAdapter, type BlobClient, type SqlRunner } from '../storage/cloudStore';
import { splitSqlStatements } from '../storage/migrate';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Lightweight in-memory Postgres + Private Blob fake implementing the exact SQL queries in cloudStore.ts. */
export function createFakeCloudBackend() {
  const projects = new Map<
    string,
    {
      id: string;
      name: string;
      owner_id: string | null;
      visibility: 'team' | 'private';
      is_template: boolean;
      revision: number;
      data: unknown;
      created_at: string;
      updated_at: string;
    }
  >();
  const versions = new Map<
    string,
    { id: string; project_id: string; revision: number; data: unknown; created_by: string | null; created_at: string }
  >();
  const assets = new Map<
    string,
    {
      id: string;
      sha256: string;
      kind: string;
      logical_path: string;
      blob_pathname: string;
      proxy_blob_pathname: string | null;
      content_type: string | null;
      size_bytes: number | null;
      metadata: Record<string, unknown>;
      created_by: string | null;
      created_at: string;
    }
  >();
  const renderJobs = new Map<
    string,
    {
      id: string;
      workflow_run_id: string | null;
      project_id: string;
      project_revision: number | null;
      requested_by: string | null;
      spec: unknown;
      status: string;
      progress: Record<string, unknown>;
      outputs: unknown[];
      error: string | null;
      created_at: string;
      updated_at: string;
    }
  >();
  const motionCache = new Map<string, { cache_key: string; asset_sha256: string | null; data: unknown }>();
  const userConnections = new Map<
    string,
    {
      id: string;
      user_id: string;
      kind: 'figma' | 'mcp';
      name: string;
      server_url: string | null;
      auth_type: string;
      header_name: string | null;
      encrypted_secret: string | null;
      metadata: Record<string, unknown>;
      created_at: string;
      updated_at: string;
    }
  >();
  const userApiKeys = new Map<
    string,
    {
      id: string;
      user_id: string;
      name: string;
      prefix: string;
      token_hash: string;
      last_used_at: string | null;
      created_at: string;
      revoked_at: string | null;
    }
  >();
  const blobs = new Map<string, Buffer>();

  const sql: SqlRunner = {
    async query<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
      const q = text.replace(/\s+/g, ' ').trim();

      if (q.startsWith('CREATE TABLE IF NOT EXISTS') || q.startsWith('CREATE INDEX IF NOT EXISTS')) {
        return [];
      }

      if (q.startsWith('SELECT id, name, owner_id, visibility, is_template, revision')) {
        return [...projects.values()]
          .sort((a, b) => Number(b.is_template) - Number(a.is_template) || b.updated_at.localeCompare(a.updated_at))
          .map(({ data, ...rest }) => ({ ...rest, archived: (data as { archived?: boolean }).archived === true })) as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM projects WHERE id = $1')) {
        const row = projects.get(String(params[0]));
        return (row ? [row] : []) as unknown as T[];
      }
      if (q.startsWith('SELECT is_template FROM projects WHERE id = $1')) {
        const row = projects.get(String(params[0]));
        return (row ? [{ is_template: row.is_template }] : []) as unknown as T[];
      }
      if (q.startsWith('SELECT id, revision, is_template FROM projects WHERE id = $1')) {
        const row = projects.get(String(params[0]));
        return (row ? [{ id: row.id, revision: row.revision, is_template: row.is_template }] : []) as unknown as T[];
      }
      if (q.startsWith('INSERT INTO projects') && q.includes('ON CONFLICT (id) DO NOTHING')) {
        const id = String(params[0]);
        if (projects.has(id)) return [];
        const row = {
          id,
          name: String(params[1]),
          owner_id: (params[2] as string | null) ?? null,
          visibility: (params[3] as 'team' | 'private') ?? 'team',
          is_template: false,
          revision: 1,
          data: JSON.parse(String(params[4])),
          created_at: String(params[5]),
          updated_at: String(params[5]),
        };
        projects.set(id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('INSERT INTO projects') && q.includes('ON CONFLICT (id) DO UPDATE')) {
        const id = String(params[0]);
        const prev = projects.get(id);
        const row = {
          id,
          name: String(params[1]),
          owner_id: 'system',
          visibility: 'team' as const,
          is_template: true,
          revision: Math.max(prev?.revision ?? 0, Number(params[2])),
          data: JSON.parse(String(params[3])),
          created_at: prev?.created_at ?? String(params[4]),
          updated_at: String(params[4]),
        };
        projects.set(id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('UPDATE projects SET name = $1')) {
        const id = String(params[4]);
        const expectedRev = Number(params[5]);
        const row = projects.get(id);
        if (!row || row.revision !== expectedRev) return [];
        row.name = String(params[0]);
        row.data = JSON.parse(String(params[1]));
        row.revision = Number(params[2]);
        row.updated_at = String(params[3]);
        return [{ id: row.id, revision: row.revision, updated_at: row.updated_at }] as unknown as T[];
      }

      if (q.startsWith('SELECT id, project_id, revision, created_by, created_at FROM project_versions')) {
        const pid = String(params[0]);
        return [...versions.values()]
          .filter((v) => v.project_id === pid)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as unknown as T[];
      }
      if (q.startsWith('SELECT id, revision FROM project_versions WHERE project_id = $1')) {
        const pid = String(params[0]);
        const latest = [...versions.values()]
          .filter((v) => v.project_id === pid)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
        return (latest ? [{ id: latest.id, revision: latest.revision }] : []) as unknown as T[];
      }
      if (q.startsWith('INSERT INTO project_versions')) {
        const row = {
          id: String(params[0]),
          project_id: String(params[1]),
          revision: Number(params[2]),
          data: JSON.parse(String(params[3])),
          created_by: (params[4] as string | null) ?? null,
          created_at: new Date().toISOString(),
        };
        versions.set(row.id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM project_versions WHERE project_id = $1 AND id = $2')) {
        const row = versions.get(String(params[1]));
        return (row && row.project_id === String(params[0]) ? [row] : []) as unknown as T[];
      }

      if (q.startsWith('SELECT * FROM assets WHERE sha256 = $1')) {
        const match = [...assets.values()].find((a) => a.sha256 === String(params[0]));
        return (match ? [match] : []) as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM assets WHERE logical_path = $1')) {
        const match = [...assets.values()].find((a) => a.logical_path === String(params[0]));
        return (match ? [match] : []) as unknown as T[];
      }
      if (q.startsWith('UPDATE assets SET proxy_blob_pathname = COALESCE($1, proxy_blob_pathname)')) {
        const row = assets.get(String(params[2]));
        if (!row) return [];
        row.proxy_blob_pathname = (params[0] as string | null) ?? row.proxy_blob_pathname;
        row.metadata = { ...row.metadata, ...(JSON.parse(String(params[1])) as Record<string, unknown>) };
        return [row] as unknown as T[];
      }
      if (q.startsWith('INSERT INTO assets')) {
        const id = String(params[0]);
        const sha = String(params[1]);
        const kind = String(params[2]);
        const logicalPath = String(params[3]);
        const blobPathname = String(params[4]);
        const proxyBlobPathname = (params[5] as string | null) ?? null;
        const contentType = (params[6] as string | null) ?? null;
        const sizeBytes = params[7] !== null ? Number(params[7]) : null;
        const metadata = JSON.parse(String(params[8])) as Record<string, unknown>;

        if (q.includes('ON CONFLICT (logical_path) DO UPDATE')) {
          const existingByPath = [...assets.values()].find((a) => a.logical_path === logicalPath);
          const shaCollision = [...assets.values()].find((a) => a.sha256 === sha && a.id !== existingByPath?.id);
          if (shaCollision) {
            throw new Error(`duplicate key value violates unique constraint "assets_sha256_key" (${sha})`);
          }
          if (existingByPath) {
            existingByPath.sha256 = sha;
            existingByPath.kind = kind;
            existingByPath.blob_pathname = blobPathname;
            existingByPath.proxy_blob_pathname = proxyBlobPathname ?? existingByPath.proxy_blob_pathname;
            existingByPath.content_type = contentType;
            existingByPath.size_bytes = sizeBytes;
            existingByPath.metadata = { ...existingByPath.metadata, ...metadata };
            return [existingByPath] as unknown as T[];
          }
        } else {
          const existingBySha = [...assets.values()].find((a) => a.sha256 === sha);
          if (existingBySha) {
            existingBySha.proxy_blob_pathname = proxyBlobPathname ?? existingBySha.proxy_blob_pathname;
            existingBySha.metadata = { ...existingBySha.metadata, ...metadata };
            return [existingBySha] as unknown as T[];
          }
          if ([...assets.values()].some((a) => a.logical_path === logicalPath)) {
            throw new Error(`duplicate key value violates unique constraint "assets_logical_path_key" (${logicalPath})`);
          }
        }

        if (assets.has(id)) {
          throw new Error(`duplicate key value violates unique constraint "assets_pkey" (${id})`);
        }
        const row = {
          id,
          sha256: sha,
          kind,
          logical_path: logicalPath,
          blob_pathname: blobPathname,
          proxy_blob_pathname: proxyBlobPathname,
          content_type: contentType,
          size_bytes: sizeBytes,
          metadata,
          created_by: (params[9] as string | null) ?? null,
          created_at: new Date().toISOString(),
        };
        assets.set(row.id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM assets')) {
        const kind = params[0] ? String(params[0]) : null;
        return [...assets.values()].filter((a) => !kind || a.kind === kind) as unknown as T[];
      }

      if (q.startsWith('INSERT INTO render_jobs')) {
        const row = {
          id: String(params[0]),
          workflow_run_id: (params[1] as string | null) ?? null,
          project_id: String(params[2]),
          project_revision: params[3] !== null ? Number(params[3]) : null,
          requested_by: (params[4] as string | null) ?? null,
          spec: JSON.parse(String(params[5])),
          status: 'queued',
          progress: JSON.parse(String(params[6])) as Record<string, unknown>,
          outputs: [],
          error: null,
          created_at: String(params[7]),
          updated_at: String(params[7]),
        };
        renderJobs.set(row.id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM render_jobs WHERE id = $1')) {
        const row = renderJobs.get(String(params[0]));
        return (row ? [row] : []) as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM render_jobs WHERE project_id = $1')) {
        const pid = String(params[0]);
        return [...renderJobs.values()]
          .filter((j) => j.project_id === pid)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM render_jobs ORDER BY')) {
        return [...renderJobs.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)) as unknown as T[];
      }
      if (q.startsWith('UPDATE render_jobs SET workflow_run_id = $1')) {
        const row = renderJobs.get(String(params[1]));
        if (row) row.workflow_run_id = String(params[0]);
        return [];
      }
      if (q.startsWith('UPDATE render_jobs SET status = CASE')) {
        const row = renderJobs.get(String(params[2]));
        if (row && !['done', 'error', 'cancelled'].includes(row.status)) {
          row.status = String(params[0]);
          row.progress = JSON.parse(String(params[1])) as Record<string, unknown>;
          row.updated_at = new Date().toISOString();
        }
        return [];
      }
      if (q.startsWith("UPDATE render_jobs SET status = 'done'")) {
        const row = renderJobs.get(String(params[2]));
        if (row) {
          row.status = 'done';
          row.progress = JSON.parse(String(params[0])) as Record<string, unknown>;
          row.outputs = JSON.parse(String(params[1])) as unknown[];
          row.error = null;
          row.updated_at = new Date().toISOString();
        }
        return [];
      }
      if (q.startsWith("UPDATE render_jobs SET status = 'cancelled'")) {
        const row = renderJobs.get(String(params[0]));
        if (!row || ['done', 'error', 'cancelled'].includes(row.status)) return [];
        row.status = 'cancelled';
        row.error = 'Cancelled';
        row.progress = { jobId: row.id, phase: 'error', message: 'Cancelled' };
        return [{ id: row.id }] as unknown as T[];
      }
      if (q.startsWith('UPDATE render_jobs SET status = $1')) {
        const row = renderJobs.get(String(params[3]));
        if (row) {
          row.status = String(params[0]);
          row.progress = JSON.parse(String(params[1])) as Record<string, unknown>;
          row.error = String(params[2]);
        }
        return [];
      }

      if (q.startsWith('SELECT data FROM motion_cache')) {
        const row = motionCache.get(String(params[0]));
        return (row ? [{ data: row.data }] : []) as unknown as T[];
      }
      if (q.startsWith('INSERT INTO motion_cache')) {
        motionCache.set(String(params[0]), {
          cache_key: String(params[0]),
          asset_sha256: (params[1] as string | null) ?? null,
          data: JSON.parse(String(params[2])),
        });
        return [];
      }

      if (q.startsWith('SELECT * FROM user_connections WHERE user_id = $1 AND kind = $2')) {
        const uid = String(params[0]);
        const kind = String(params[1]);
        return [...userConnections.values()]
          .filter((r) => r.user_id === uid && r.kind === kind)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at)) as unknown as T[];
      }
      if (q.startsWith("SELECT * FROM user_connections WHERE user_id = $1 AND kind = 'figma'")) {
        const uid = String(params[0]);
        const match = [...userConnections.values()]
          .filter((r) => r.user_id === uid && r.kind === 'figma')
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
        return (match ? [match] : []) as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM user_connections WHERE user_id = $1 AND id = $2')) {
        const row = userConnections.get(String(params[1]));
        return (row && row.user_id === String(params[0]) ? [row] : []) as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM user_connections WHERE user_id = $1')) {
        const uid = String(params[0]);
        return [...userConnections.values()]
          .filter((r) => r.user_id === uid)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at)) as unknown as T[];
      }
      if (q.startsWith('INSERT INTO user_connections')) {
        const id = String(params[0]);
        const prev = userConnections.get(id);
        const row = {
          id,
          user_id: String(params[1]),
          kind: String(params[2]) as 'figma' | 'mcp',
          name: String(params[3]),
          server_url: (params[4] as string | null) ?? null,
          auth_type: String(params[5]),
          header_name: (params[6] as string | null) ?? null,
          encrypted_secret: (params[7] as string | null) ?? prev?.encrypted_secret ?? null,
          metadata: JSON.parse(String(params[8])) as Record<string, unknown>,
          created_at: prev?.created_at ?? String(params[9]),
          updated_at: String(params[9]),
        };
        userConnections.set(id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('UPDATE user_connections SET name = $1')) {
        const uid = String(params[7]);
        const id = String(params[8]);
        const row = userConnections.get(id);
        if (!row || row.user_id !== uid) return [];
        row.name = String(params[0]);
        row.server_url = (params[1] as string | null) ?? null;
        row.auth_type = String(params[2]);
        row.header_name = (params[3] as string | null) ?? null;
        row.encrypted_secret = (params[4] as string | null) ?? null;
        row.metadata = JSON.parse(String(params[5])) as Record<string, unknown>;
        row.updated_at = String(params[6]);
        return [row] as unknown as T[];
      }
      if (q.startsWith('UPDATE user_connections SET metadata = $1')) {
        const uid = String(params[2]);
        const id = String(params[3]);
        const row = userConnections.get(id);
        if (!row || row.user_id !== uid) return [];
        row.metadata = JSON.parse(String(params[0])) as Record<string, unknown>;
        row.updated_at = String(params[1]);
        return [row] as unknown as T[];
      }
      if (q.startsWith('UPDATE user_connections SET encrypted_secret = $1')) {
        const uid = String(params[4]);
        const id = String(params[5]);
        const row = userConnections.get(id);
        if (!row || row.user_id !== uid) return [];
        row.encrypted_secret = (params[0] as string | null) ?? null;
        row.auth_type = String(params[1]);
        row.metadata = JSON.parse(String(params[2])) as Record<string, unknown>;
        row.updated_at = String(params[3]);
        return [row] as unknown as T[];
      }
      if (q.startsWith('DELETE FROM user_connections WHERE user_id = $1 AND id = $2')) {
        const uid = String(params[0]);
        const id = String(params[1]);
        const row = userConnections.get(id);
        if (!row || row.user_id !== uid) return [];
        userConnections.delete(id);
        return [{ id }] as unknown as T[];
      }
      if (q.startsWith("DELETE FROM user_connections WHERE user_id = $1 AND kind = 'figma'")) {
        const uid = String(params[0]);
        const deleted: Array<{ id: string }> = [];
        for (const [id, row] of userConnections.entries()) {
          if (row.user_id === uid && row.kind === 'figma') {
            userConnections.delete(id);
            deleted.push({ id });
          }
        }
        return deleted as unknown as T[];
      }

      if (q.startsWith('SELECT * FROM user_api_keys WHERE user_id = $1')) {
        const uid = String(params[0]);
        return [...userApiKeys.values()]
          .filter((k) => k.user_id === uid && k.revoked_at === null)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as unknown as T[];
      }
      if (q.startsWith('INSERT INTO user_api_keys')) {
        const row = {
          id: String(params[0]),
          user_id: String(params[1]),
          name: String(params[2]),
          prefix: String(params[3]),
          token_hash: String(params[4]),
          last_used_at: null,
          created_at: String(params[5]),
          revoked_at: null,
        };
        userApiKeys.set(row.id, row);
        return [row] as unknown as T[];
      }
      if (q.startsWith('SELECT * FROM user_api_keys WHERE token_hash = $1')) {
        const hash = String(params[0]);
        const match = [...userApiKeys.values()].find((k) => k.token_hash === hash && k.revoked_at === null);
        return (match ? [match] : []) as unknown as T[];
      }
      if (q.startsWith('UPDATE user_api_keys SET last_used_at = $1')) {
        const row = userApiKeys.get(String(params[1]));
        if (row) row.last_used_at = String(params[0]);
        return [];
      }
      if (q.startsWith('UPDATE user_api_keys SET revoked_at = $1')) {
        const uid = String(params[1]);
        const id = String(params[2]);
        const row = userApiKeys.get(id);
        if (!row || row.user_id !== uid || row.revoked_at !== null) return [];
        row.revoked_at = String(params[0]);
        return [{ id }] as unknown as T[];
      }

      throw new Error(`Unhandled fake SQL query: ${q}`);
    },
  };

  const blob: BlobClient = {
    async put(pathname, data) {
      const clean = pathname.replace(/^\/+/, '');
      blobs.set(clean, Buffer.isBuffer(data) ? data : Buffer.from(data));
      return { pathname: clean, url: `https://private.blob.vercel-storage.test/${clean}` };
    },
    async getBuffer(pathname) {
      return blobs.get(pathname.replace(/^\/+/, '')) ?? null;
    },
    async presignGet(pathname, opts) {
      const clean = pathname.replace(/^\/+/, '');
      if (!blobs.has(clean)) return null;
      const op = opts?.method === 'head' ? 'head' : 'get';
      return `https://private.blob.vercel-storage.test/${clean}?op=${op}&sig=test${opts?.download && op === 'get' ? '&download=1' : ''}`;
    },
    async del(pathname) {
      blobs.delete(pathname.replace(/^\/+/, ''));
    },
  };

  return { sql, blob, projects, versions, assets, renderJobs, blobs };
}

describe('CloudStorageAdapter (Neon Postgres + Private Vercel Blob)', () => {
  it('parses server/storage/schema.sql into clean executable DDL statements', async () => {
    const raw = await fs.readFile(path.join(REPO_ROOT, 'server/storage/schema.sql'), 'utf8');
    const stmts = splitSqlStatements(raw);
    expect(stmts.length).toBeGreaterThanOrEqual(10);
    expect(stmts.some((s) => s.includes('CREATE TABLE IF NOT EXISTS projects'))).toBe(true);
    expect(stmts.some((s) => s.includes('CREATE TABLE IF NOT EXISTS render_jobs'))).toBe(true);
  });

  it('protects read-only templates, clones with ownerId, and enforces optimistic revision locking (409)', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });

    const tpl = createEmptyProject('Parents Pickup');
    tpl.id = 'parents-school-pickup';
    tpl.archived = true;
    await storage.projects.seedTemplate!(tpl);

    const listed = await storage.projects.list();
    expect(listed[0]).toMatchObject({ id: 'parents-school-pickup', isTemplate: true, archived: true });

    // Direct mutation of a read-only template must be rejected with 403.
    await expect(storage.projects.save('parents-school-pickup', tpl)).rejects.toMatchObject({ status: 403 });

    // Cloning produces a writable project attributed to ownerId.
    const cloned = await storage.projects.create({ name: 'Q1 Launch Cut', fromId: 'parents-school-pickup', ownerId: 'alice@company.com' });
    expect(cloned.id).toBe('q1-launch-cut');
    expect(cloned.archived).toBeUndefined();
    expect(cloned.revision).toBe(1);

    // First save succeeds and bumps revision to 2.
    const saved = await storage.projects.save(cloned.id, { ...cloned, name: 'Q1 Launch Cut v2' });
    expect(saved.revision).toBe(2);

    // Stale save at revision 1 fails with 409 Conflict instead of overwriting.
    let conflict: unknown;
    try {
      await storage.projects.save(cloned.id, { ...cloned, name: 'Stale overwrite' });
    } catch (err) {
      conflict = err;
    }
    expect(conflict).toBeInstanceOf(HTTPException);
    expect((conflict as HTTPException).status).toBe(409);

    // Version snapshot & restore work end-to-end.
    const snap = await storage.projects.snapshotVersion(cloned.id, 'alice@company.com');
    expect(snap.revision).toBe(2);
    const restored = await storage.projects.getVersionData(cloned.id, snap.id!);
    expect(restored.name).toBe('Q1 Launch Cut v2');
  });

  it('deduplicates assets by sha256 and serves private Blob presigned URLs', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });

    await storage.assets.putBlob('assets/images/logo-abc12345.png', Buffer.from('pngbytes'), { contentType: 'image/png' });
    const first = await storage.assets.upsert({
      id: 'asset-1',
      sha256: 'abc12345',
      kind: 'image',
      logicalPath: 'assets/images/logo-abc12345.png',
      blobPathname: 'assets/images/logo-abc12345.png',
      contentType: 'image/png',
      sizeBytes: 8,
      metadata: { width: 100 },
      createdBy: 'alice@company.com',
    });

    const dup = await storage.assets.upsert({
      id: 'asset-2',
      sha256: 'abc12345',
      kind: 'image',
      logicalPath: 'assets/images/logo-copy.png',
      blobPathname: 'assets/images/logo-copy.png',
      metadata: { height: 200 },
    });
    expect(dup.id).toBe(first.id);
    expect(dup.metadata).toEqual({ width: 100, height: 200 });

    const signed = await storage.assets.getPresignedUrl('assets/images/logo-abc12345.png', { download: true });
    expect(signed).toContain('download=1');
  });

  it('replaces an existing logical_path in-place when its sha256 changes and handles cross-path sha256 collisions safely', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });

    const original = await storage.assets.upsert({
      id: 'asset-avatar-1',
      sha256: 'sha-v1',
      kind: 'avatar',
      logicalPath: 'assets/avatars/ski-left.png',
      blobPathname: 'assets/avatars/ski-left.png',
      proxyBlobPathname: 'cache/proxies/ski-left.mp4',
      contentType: 'image/png',
      sizeBytes: 1200,
      metadata: { seededFrom: 'assets/avatars/ski-left.png', width: 256 },
      createdBy: 'seed-cloud',
    });

    // Replacing the same logical_path with new bytes (new sha256) updates in place and keeps existing id + proxy.
    const replaced = await storage.assets.upsert({
      id: 'asset-avatar-new-id',
      sha256: 'sha-v2',
      kind: 'avatar',
      logicalPath: 'assets/avatars/ski-left.png',
      blobPathname: 'assets/avatars/ski-left.png',
      proxyBlobPathname: null,
      contentType: 'image/png',
      sizeBytes: 1500,
      metadata: { height: 256 },
      createdBy: 'seed-cloud',
    });
    expect(replaced.id).toBe(original.id);
    expect(replaced.sha256).toBe('sha-v2');
    expect(replaced.sizeBytes).toBe(1500);
    expect(replaced.proxyBlobPathname).toBe('cache/proxies/ski-left.mp4');
    expect(replaced.metadata).toEqual({ seededFrom: 'assets/avatars/ski-left.png', width: 256, height: 256 });
    expect((await storage.assets.findByLogicalPath('assets/avatars/ski-left.png'))?.sha256).toBe('sha-v2');

    // A second logical_path with the exact same sha256 deduplicates cleanly instead of crashing on assets_sha256_key.
    const alias = await storage.assets.upsert({
      id: 'asset-avatar-alias',
      sha256: 'sha-v2',
      kind: 'avatar',
      logicalPath: 'assets/avatars/ski-left-copy.png',
      blobPathname: 'assets/avatars/ski-left-copy.png',
      contentType: 'image/png',
      sizeBytes: 1500,
      metadata: { aliasPath: 'assets/avatars/ski-left-copy.png' },
      createdBy: 'seed-cloud',
    });
    expect(alias.id).toBe(original.id);
    expect(alias.metadata).toEqual({
      seededFrom: 'assets/avatars/ski-left.png',
      width: 256,
      height: 256,
      aliasPath: 'assets/avatars/ski-left-copy.png',
    });
  });

  it('tracks cloud render jobs through queued -> capturing -> done and cancel', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });

    const job = await storage.renderJobs.create({
      id: 'job-test-1',
      projectId: 'q1-launch-cut',
      projectRevision: 2,
      requestedBy: 'alice@company.com',
      spec: {
        projectPath: 'projects/q1-launch-cut.muse.json',
        formats: ['9x16'],
        layers: ['combined'],
        locales: ['en-US'],
        outputs: { mp4: true, prores: false, pngSequence: false },
      },
    });
    expect(job.status).toBe('queued');

    await storage.renderJobs.updateProgress(job.id, { jobId: job.id, phase: 'capturing', frame: 50, totalFrames: 100 });
    const mid = await storage.renderJobs.get(job.id);
    expect(mid?.status).toBe('capturing');
    expect(mid?.progress.frame).toBe(50);

    await storage.renderJobs.complete(
      job.id,
      { jobId: job.id, outputDir: `exports/${job.id}`, outputs: ['/api/render/job-test-1/download/out.mp4'], manifests: [] },
      [{ name: 'out.mp4', label: 'out.mp4', kind: 'mp4', blobPathname: 'exports/job-test-1/out.mp4', downloadUrl: '/api/render/job-test-1/download/out.mp4' }],
    );

    const finished = await storage.renderJobs.get(job.id);
    expect(finished?.status).toBe('done');
    expect(finished?.outputs[0]?.name).toBe('out.mp4');
    expect(await storage.renderJobs.cancel(job.id)).toBe(false);
  });

  it('serves /assets/* and /cache/proxies/* directly (matching Vercel rewrite pathname preservation)', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });
    await storage.assets.putBlob('assets/figma/avatars/jollybot.png', Buffer.from('png'), { contentType: 'image/png' });
    await storage.assets.putBlob('cache/proxies/clip.mp4', Buffer.from('mp4'), { contentType: 'video/mp4' });

    const openApp = createApp({ storage, cloudAuthMode: 'none' });

    for (const [url, expectedPath] of [
      ['/assets/figma/avatars/jollybot.png', 'assets/figma/avatars/jollybot.png'],
      ['/api/assets/file/figma/avatars/jollybot.png', 'assets/figma/avatars/jollybot.png'],
      ['/cache/proxies/clip.mp4', 'cache/proxies/clip.mp4'],
      ['/api/assets/proxy/clip.mp4', 'cache/proxies/clip.mp4'],
    ] as const) {
      const res = await openApp.request(url);
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toContain(`private.blob.vercel-storage.test/${expectedPath}?op=get`);
      expect(res.headers.get('cache-control')).toBe('no-store');

      const headRes = await openApp.request(url, { method: 'HEAD' });
      expect(headRes.status).toBe(307);
      expect(headRes.headers.get('location')).toContain(`private.blob.vercel-storage.test/${expectedPath}?op=head`);
      expect(headRes.headers.get('cache-control')).toBe('no-store');
    }

    // Cloud ?stream=1 supports HTTP Range (206 Partial Content) + HEAD.
    await storage.assets.putBlob('assets/videos/sample.mp4', Buffer.from('0123456789'), { contentType: 'video/mp4' });
    const partial = await openApp.request('/assets/videos/sample.mp4?stream=1', { headers: { range: 'bytes=0-3' } });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('accept-ranges')).toBe('bytes');
    expect(partial.headers.get('content-range')).toBe('bytes 0-3/10');
    expect(partial.headers.get('content-length')).toBe('4');
    expect(await partial.text()).toBe('0123');

    const suffix = await openApp.request('/assets/videos/sample.mp4?stream=1', { headers: { range: 'bytes=-2' } });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get('content-range')).toBe('bytes 8-9/10');
    expect(await suffix.text()).toBe('89');

    const oob = await openApp.request('/assets/videos/sample.mp4?stream=1', { headers: { range: 'bytes=50-60' } });
    expect(oob.status).toBe(416);
    expect(oob.headers.get('content-range')).toBe('bytes */10');

    const headStream = await openApp.request('/assets/videos/sample.mp4?stream=1', { method: 'HEAD' });
    expect(headStream.status).toBe(200);
    expect(headStream.headers.get('accept-ranges')).toBe('bytes');
    expect(headStream.headers.get('content-length')).toBe('10');
    expect(await headStream.text()).toBe('');

    const traversal = await openApp.request('/assets/figma/..bad/secret.txt');
    expect(traversal.status).toBe(400);

    const lockedApp = createApp({ storage, cloudAuthMode: 'token', mcpTokens: ['secret-tok'] });
    const unauth = await lockedApp.request('/assets/figma/avatars/jollybot.png');
    expect(unauth.status).toBe(401);
    const unauthProxy = await lockedApp.request('/cache/proxies/clip.mp4');
    expect(unauthProxy.status).toBe(401);
  });
});
