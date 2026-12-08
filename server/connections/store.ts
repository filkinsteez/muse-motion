import { promises as fs } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../projects.js';
import type { SqlRunner } from '../storage/cloudStore.js';
import { decryptSecret, hashApiKey, maskSecret } from './crypto.js';
import type {
  ConnectionAuthType,
  ConnectionKind,
  ConnectionMetadata,
  ConnectionSecretPayload,
  ConnectionsStore,
  PublicApiKey,
  PublicConnection,
  StoredApiKey,
  StoredConnection,
  UpsertConnectionInput,
} from './types.js';

export function toPublicConnection(conn: StoredConnection, encryptionSecret?: string): PublicConnection {
  let secretPreview: string | null = null;
  let tokenExpiresAt: number | null = null;
  let hasSecret = false;

  if (conn.encryptedSecret) {
    hasSecret = true;
    try {
      const payload = decryptSecret<ConnectionSecretPayload>(conn.encryptedSecret, encryptionSecret);
      secretPreview = maskSecret(payload.accessToken);
      tokenExpiresAt = typeof payload.expiresAt === 'number' ? payload.expiresAt : null;
    } catch {
      secretPreview = '••••';
    }
  }

  return {
    id: conn.id,
    kind: conn.kind,
    name: conn.name,
    serverUrl: conn.serverUrl,
    authType: conn.authType,
    headerName: conn.headerName,
    hasSecret,
    secretPreview,
    tokenExpiresAt,
    metadata: conn.metadata ?? {},
    createdAt: conn.createdAt,
    updatedAt: conn.updatedAt,
  };
}

export function toPublicApiKey(key: StoredApiKey): PublicApiKey {
  return {
    id: key.id,
    name: key.name,
    prefix: key.prefix,
    lastUsedAt: key.lastUsedAt,
    createdAt: key.createdAt,
    revokedAt: key.revokedAt,
  };
}

// ---------- Local FS JSON store (.muse-connections.json) ----------

interface LocalConnectionsFile {
  version: 1;
  connections: StoredConnection[];
  apiKeys: StoredApiKey[];
}

function emptyFile(): LocalConnectionsFile {
  return { version: 1, connections: [], apiKeys: [] };
}

export function createFsConnectionsStore(filePath: string): ConnectionsStore {
  const absPath = path.resolve(filePath);
  let writeChain: Promise<unknown> = Promise.resolve();

  async function readData(): Promise<LocalConnectionsFile> {
    try {
      const raw = await fs.readFile(absPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalConnectionsFile>;
      return {
        version: 1,
        connections: Array.isArray(parsed.connections) ? parsed.connections : [],
        apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : [],
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return emptyFile();
      return emptyFile();
    }
  }

  async function writeData(data: LocalConnectionsFile): Promise<void> {
    await writeFileAtomic(absPath, JSON.stringify(data, null, 2) + '\n');
    await fs.chmod(absPath, 0o600).catch(() => undefined);
  }

  function mutate<T>(fn: (data: LocalConnectionsFile) => T | Promise<T>): Promise<T> {
    const run = writeChain.then(async () => {
      const data = await readData();
      const result = await fn(data);
      await writeData(data);
      return result;
    });
    writeChain = run.catch(() => undefined);
    return run;
  }

  return {
    async listConnections(userId: string, kind?: ConnectionKind) {
      const data = await readData();
      return data.connections
        .filter((c) => c.userId === userId && (!kind || c.kind === kind))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async getConnection(userId: string, id: string) {
      const data = await readData();
      return data.connections.find((c) => c.userId === userId && c.id === id) ?? null;
    },

    async getFigmaConnection(userId: string) {
      const data = await readData();
      return data.connections.find((c) => c.userId === userId && c.kind === 'figma') ?? null;
    },

    async upsertConnection(input: UpsertConnectionInput) {
      return mutate((data) => {
        const now = new Date().toISOString();
        const existingIdx =
          input.kind === 'figma'
            ? data.connections.findIndex((c) => c.userId === input.userId && c.kind === 'figma')
            : data.connections.findIndex((c) => c.userId === input.userId && c.id === input.id);
        const prev = existingIdx >= 0 ? data.connections[existingIdx]! : null;
        const record: StoredConnection = {
          id: prev?.id ?? input.id,
          userId: input.userId,
          kind: input.kind,
          name: input.name,
          serverUrl: input.serverUrl ?? null,
          authType: input.authType,
          headerName: input.headerName ?? null,
          encryptedSecret: input.encryptedSecret !== undefined ? input.encryptedSecret : (prev?.encryptedSecret ?? null),
          metadata: input.metadata ?? prev?.metadata ?? {},
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
        };
        if (existingIdx >= 0) data.connections[existingIdx] = record;
        else data.connections.push(record);
        return record;
      });
    },

    async updateConnectionMetadata(userId: string, id: string, patch: Partial<ConnectionMetadata>) {
      return mutate((data) => {
        const target = data.connections.find((c) => c.userId === userId && c.id === id);
        if (!target) return null;
        target.metadata = { ...target.metadata, ...patch };
        target.updatedAt = new Date().toISOString();
        return { ...target };
      });
    },

    async updateConnectionSecret(userId: string, id: string, encryptedSecret: string | null, extra) {
      return mutate((data) => {
        const target = data.connections.find((c) => c.userId === userId && c.id === id);
        if (!target) return null;
        target.encryptedSecret = encryptedSecret;
        if (extra?.authType) target.authType = extra.authType;
        if (extra?.metadata) target.metadata = { ...target.metadata, ...extra.metadata };
        target.updatedAt = new Date().toISOString();
        return { ...target };
      });
    },

    async deleteConnection(userId: string, id: string) {
      return mutate((data) => {
        const before = data.connections.length;
        data.connections = data.connections.filter((c) => !(c.userId === userId && c.id === id));
        return data.connections.length !== before;
      });
    },

    async deleteFigmaConnection(userId: string) {
      return mutate((data) => {
        const before = data.connections.length;
        data.connections = data.connections.filter((c) => !(c.userId === userId && c.kind === 'figma'));
        return data.connections.length !== before;
      });
    },

    async listApiKeys(userId: string) {
      const data = await readData();
      return data.apiKeys
        .filter((k) => k.userId === userId && !k.revokedAt)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async createApiKey(input) {
      return mutate((data) => {
        const now = new Date().toISOString();
        const record: StoredApiKey = {
          id: input.id,
          userId: input.userId,
          name: input.name,
          prefix: input.prefix,
          tokenHash: input.tokenHash,
          lastUsedAt: null,
          createdAt: now,
          revokedAt: null,
        };
        data.apiKeys.push(record);
        return record;
      });
    },

    async verifyApiKey(rawToken: string) {
      if (!rawToken.startsWith('muse_pat_')) return null;
      const hash = hashApiKey(rawToken);
      const data = await readData();
      const match = data.apiKeys.find((k) => k.tokenHash === hash && !k.revokedAt);
      if (!match) return null;
      const now = new Date().toISOString();
      await mutate((next) => {
        const row = next.apiKeys.find((k) => k.id === match.id && !k.revokedAt);
        if (row) row.lastUsedAt = now;
      });
      return { key: { ...match, lastUsedAt: now }, userId: match.userId };
    },

    async revokeApiKey(userId: string, id: string) {
      return mutate((data) => {
        const match = data.apiKeys.find((k) => k.userId === userId && k.id === id && !k.revokedAt);
        if (!match) return false;
        match.revokedAt = new Date().toISOString();
        return true;
      });
    },
  };
}

// ---------- Cloud Postgres store (Neon / pg via SqlRunner) ----------

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : new Date().toISOString();
}

function asNullableIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return asIso(value);
}

function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  return typeof value === 'string' ? (JSON.parse(value) as T) : (value as T);
}

interface ConnectionRow {
  id: string;
  user_id: string;
  kind: ConnectionKind;
  name: string;
  server_url: string | null;
  auth_type: ConnectionAuthType;
  header_name: string | null;
  encrypted_secret: string | null;
  metadata: unknown;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ApiKeyRow {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  last_used_at: Date | string | null;
  created_at: Date | string;
  revoked_at: Date | string | null;
}

function mapConnectionRow(row: ConnectionRow): StoredConnection {
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    name: row.name,
    serverUrl: row.server_url,
    authType: row.auth_type,
    headerName: row.header_name,
    encryptedSecret: row.encrypted_secret,
    metadata: parseJsonColumn<ConnectionMetadata>(row.metadata, {}),
    createdAt: asIso(row.created_at),
    updatedAt: asIso(row.updated_at),
  };
}

function mapApiKeyRow(row: ApiKeyRow): StoredApiKey {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    prefix: row.prefix,
    tokenHash: row.token_hash,
    lastUsedAt: asNullableIso(row.last_used_at),
    createdAt: asIso(row.created_at),
    revokedAt: asNullableIso(row.revoked_at),
  };
}

const CONNECTIONS_DDL = [
  `CREATE TABLE IF NOT EXISTS user_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('figma', 'mcp')),
    name TEXT NOT NULL,
    server_url TEXT,
    auth_type TEXT NOT NULL CHECK (auth_type IN ('oauth', 'bearer', 'api_key', 'pat', 'none')),
    header_name TEXT,
    encrypted_secret TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_connections_user ON user_connections (user_id, kind)`,
  `CREATE TABLE IF NOT EXISTS user_api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_api_keys_user ON user_api_keys (user_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_user_api_keys_hash ON user_api_keys (token_hash)`,
];

export function createPostgresConnectionsStore(sql: SqlRunner): ConnectionsStore {
  let ensured: Promise<void> | null = null;

  async function ensureTables(): Promise<void> {
    if (!ensured) {
      ensured = (async () => {
        for (const ddl of CONNECTIONS_DDL) {
          await sql.query(ddl);
        }
      })().catch((err) => {
        ensured = null;
        throw err;
      });
    }
    return ensured;
  }

  return {
    async listConnections(userId: string, kind?: ConnectionKind) {
      await ensureTables();
      const rows = kind
        ? await sql.query<ConnectionRow>(
            `SELECT * FROM user_connections WHERE user_id = $1 AND kind = $2 ORDER BY updated_at DESC`,
            [userId, kind],
          )
        : await sql.query<ConnectionRow>(
            `SELECT * FROM user_connections WHERE user_id = $1 ORDER BY updated_at DESC`,
            [userId],
          );
      return rows.map(mapConnectionRow);
    },

    async getConnection(userId: string, id: string) {
      await ensureTables();
      const rows = await sql.query<ConnectionRow>(
        `SELECT * FROM user_connections WHERE user_id = $1 AND id = $2 LIMIT 1`,
        [userId, id],
      );
      return rows[0] ? mapConnectionRow(rows[0]) : null;
    },

    async getFigmaConnection(userId: string) {
      await ensureTables();
      const rows = await sql.query<ConnectionRow>(
        `SELECT * FROM user_connections WHERE user_id = $1 AND kind = 'figma' ORDER BY updated_at DESC LIMIT 1`,
        [userId],
      );
      return rows[0] ? mapConnectionRow(rows[0]) : null;
    },

    async upsertConnection(input: UpsertConnectionInput) {
      await ensureTables();
      const now = new Date().toISOString();
      if (input.kind === 'figma') {
        const existing = await this.getFigmaConnection(input.userId);
        if (existing) {
          const rows = await sql.query<ConnectionRow>(
            `UPDATE user_connections
             SET name = $1, server_url = $2, auth_type = $3, header_name = $4,
                 encrypted_secret = $5, metadata = $6::jsonb, updated_at = $7::timestamptz
             WHERE user_id = $8 AND id = $9
             RETURNING *`,
            [
              input.name,
              input.serverUrl ?? null,
              input.authType,
              input.headerName ?? null,
              input.encryptedSecret !== undefined ? input.encryptedSecret : existing.encryptedSecret,
              JSON.stringify(input.metadata ?? existing.metadata ?? {}),
              now,
              input.userId,
              existing.id,
            ],
          );
          return mapConnectionRow(rows[0]!);
        }
      }

      const rows = await sql.query<ConnectionRow>(
        `INSERT INTO user_connections (id, user_id, kind, name, server_url, auth_type, header_name, encrypted_secret, metadata, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $10::timestamptz)
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name,
             server_url = EXCLUDED.server_url,
             auth_type = EXCLUDED.auth_type,
             header_name = EXCLUDED.header_name,
             encrypted_secret = COALESCE(EXCLUDED.encrypted_secret, user_connections.encrypted_secret),
             metadata = EXCLUDED.metadata,
             updated_at = EXCLUDED.updated_at
         RETURNING *`,
        [
          input.id,
          input.userId,
          input.kind,
          input.name,
          input.serverUrl ?? null,
          input.authType,
          input.headerName ?? null,
          input.encryptedSecret ?? null,
          JSON.stringify(input.metadata ?? {}),
          now,
        ],
      );
      return mapConnectionRow(rows[0]!);
    },

    async updateConnectionMetadata(userId: string, id: string, patch: Partial<ConnectionMetadata>) {
      await ensureTables();
      const existing = await this.getConnection(userId, id);
      if (!existing) return null;
      const merged: ConnectionMetadata = { ...existing.metadata, ...patch };
      const now = new Date().toISOString();
      const rows = await sql.query<ConnectionRow>(
        `UPDATE user_connections SET metadata = $1::jsonb, updated_at = $2::timestamptz WHERE user_id = $3 AND id = $4 RETURNING *`,
        [JSON.stringify(merged), now, userId, id],
      );
      return rows[0] ? mapConnectionRow(rows[0]) : null;
    },

    async updateConnectionSecret(userId: string, id: string, encryptedSecret: string | null, extra) {
      await ensureTables();
      const existing = await this.getConnection(userId, id);
      if (!existing) return null;
      const merged: ConnectionMetadata = extra?.metadata ? { ...existing.metadata, ...extra.metadata } : existing.metadata;
      const nextAuthType = extra?.authType ?? existing.authType;
      const now = new Date().toISOString();
      const rows = await sql.query<ConnectionRow>(
        `UPDATE user_connections
         SET encrypted_secret = $1, auth_type = $2, metadata = $3::jsonb, updated_at = $4::timestamptz
         WHERE user_id = $5 AND id = $6
         RETURNING *`,
        [encryptedSecret, nextAuthType, JSON.stringify(merged), now, userId, id],
      );
      return rows[0] ? mapConnectionRow(rows[0]) : null;
    },

    async deleteConnection(userId: string, id: string) {
      await ensureTables();
      const rows = await sql.query<{ id: string }>(
        `DELETE FROM user_connections WHERE user_id = $1 AND id = $2 RETURNING id`,
        [userId, id],
      );
      return rows.length > 0;
    },

    async deleteFigmaConnection(userId: string) {
      await ensureTables();
      const rows = await sql.query<{ id: string }>(
        `DELETE FROM user_connections WHERE user_id = $1 AND kind = 'figma' RETURNING id`,
        [userId],
      );
      return rows.length > 0;
    },

    async listApiKeys(userId: string) {
      await ensureTables();
      const rows = await sql.query<ApiKeyRow>(
        `SELECT * FROM user_api_keys WHERE user_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
        [userId],
      );
      return rows.map(mapApiKeyRow);
    },

    async createApiKey(input) {
      await ensureTables();
      const now = new Date().toISOString();
      const rows = await sql.query<ApiKeyRow>(
        `INSERT INTO user_api_keys (id, user_id, name, prefix, token_hash, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
         RETURNING *`,
        [input.id, input.userId, input.name, input.prefix, input.tokenHash, now],
      );
      return mapApiKeyRow(rows[0]!);
    },

    async verifyApiKey(rawToken: string) {
      if (!rawToken.startsWith('muse_pat_')) return null;
      await ensureTables();
      const hash = hashApiKey(rawToken);
      const rows = await sql.query<ApiKeyRow>(
        `SELECT * FROM user_api_keys WHERE token_hash = $1 AND revoked_at IS NULL LIMIT 1`,
        [hash],
      );
      const row = rows[0];
      if (!row) return null;
      const now = new Date().toISOString();
      await sql.query(`UPDATE user_api_keys SET last_used_at = $1::timestamptz WHERE id = $2`, [now, row.id]);
      const mapped = mapApiKeyRow(row);
      mapped.lastUsedAt = now;
      return { key: mapped, userId: mapped.userId };
    },

    async revokeApiKey(userId: string, id: string) {
      await ensureTables();
      const now = new Date().toISOString();
      const rows = await sql.query<{ id: string }>(
        `UPDATE user_api_keys SET revoked_at = $1::timestamptz WHERE user_id = $2 AND id = $3 AND revoked_at IS NULL RETURNING id`,
        [now, userId, id],
      );
      return rows.length > 0;
    },
  };
}
