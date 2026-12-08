import { resolveRepoRoot } from '../projects.js';
import { createCloudStorageAdapter, type CloudStoreOptions } from './cloudStore.js';
import { createFsStorageAdapter } from './fsStore.js';
import type { StorageAdapter, StorageMode } from './types.js';

export type * from './types.js';
export { createCloudStorageAdapter } from './cloudStore.js';
export { createFsStorageAdapter } from './fsStore.js';

/**
 * Resolves the active storage mode:
 * - explicit `MUSE_STORAGE_MODE=fs|cloud` wins
 * - otherwise selects `'cloud'` when `DATABASE_URL` is configured (or on Vercel)
 * - defaults to `'fs'` for local development and unit tests
 */
export function resolveStorageMode(explicit?: StorageMode): StorageMode {
  if (explicit) return explicit;
  const fromEnv = process.env.MUSE_STORAGE_MODE?.trim().toLowerCase();
  if (fromEnv === 'fs' || fromEnv === 'cloud') return fromEnv;
  if (process.env.DATABASE_URL?.trim()) return 'cloud';
  return 'fs';
}

export function createStorageAdapter(opts: { repoRoot?: string; mode?: StorageMode } & Partial<CloudStoreOptions> = {}): StorageAdapter {
  const repoRoot = opts.repoRoot ?? resolveRepoRoot();
  const mode = resolveStorageMode(opts.mode);
  if (mode === 'cloud') {
    return createCloudStorageAdapter({
      repoRoot,
      databaseUrl: opts.databaseUrl,
      sql: opts.sql,
      blob: opts.blob,
    });
  }
  return createFsStorageAdapter(repoRoot);
}
