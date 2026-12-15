import type { RenderJobSpec, RenderProgress, RenderResult } from '../../src/engine/contracts';
import type { Asset, Project } from '../../src/engine/schema';
import type { ConnectionsStore } from '../connections/types';
import type { PlateMotion } from '../motion/analyze';
import type { ProjectSummary, VersionSummary } from '../projects';

export type StorageMode = 'fs' | 'cloud';

export interface ExtendedProjectSummary extends ProjectSummary {
  isTemplate?: boolean;
  ownerId?: string | null;
  visibility?: 'team' | 'private';
}

export interface ExtendedVersionSummary extends VersionSummary {
  id?: string;
  createdBy?: string | null;
}

export interface SaveProjectOptions {
  expectedRevision?: number;
  actor?: string | null;
  allowTemplateMutation?: boolean;
}

export interface CreateProjectOptions {
  name: string;
  fromId?: string;
  ownerId?: string | null;
  visibility?: 'team' | 'private';
  notes?: string;
}

export interface StoredAssetRecord {
  id: string;
  sha256: string;
  kind: Asset['kind'] | 'font' | 'other';
  logicalPath: string;
  blobPathname: string;
  proxyBlobPathname?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
  metadata: Record<string, unknown>;
  createdBy?: string | null;
  createdAt: string;
}

export interface RenderArtifact {
  name: string;
  label: string;
  kind: 'mp4' | 'prores' | 'still' | 'manifest';
  format?: string;
  layer?: string;
  locale?: string;
  blobPathname?: string;
  localPath?: string;
  downloadUrl: string;
  sizeBytes?: number;
}

export type RenderJobStatus =
  | 'queued'
  | 'preparing'
  | 'extracting'
  | 'capturing'
  | 'encoding'
  | 'done'
  | 'error'
  | 'cancelled';

export interface StoredRenderJob {
  id: string;
  workflowRunId?: string | null;
  projectId: string;
  projectRevision?: number | null;
  requestedBy?: string | null;
  spec: RenderJobSpec;
  status: RenderJobStatus;
  progress: RenderProgress;
  outputs: RenderArtifact[];
  result?: RenderResult & { artifacts?: RenderArtifact[] };
  error?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectStore {
  list(): Promise<ExtendedProjectSummary[]>;
  get(id: string): Promise<Project>;
  isTemplate(id: string): Promise<boolean>;
  create(input: CreateProjectOptions): Promise<Project>;
  save(id: string, body: unknown, opts?: SaveProjectOptions): Promise<Project>;
  listVersions(id: string): Promise<ExtendedVersionSummary[]>;
  snapshotVersion(id: string, actor?: string | null): Promise<{ id?: string; path: string; revision: number }>;
  getVersionData(id: string, versionIdOrPath: string): Promise<Project>;
  seedTemplate?(project: Project): Promise<Project>;
}

export interface AssetStore {
  findBySha256(sha256: string): Promise<StoredAssetRecord | null>;
  findByLogicalPath(logicalPath: string): Promise<StoredAssetRecord | null>;
  upsert(record: Omit<StoredAssetRecord, 'createdAt'>): Promise<StoredAssetRecord>;
  list(kind?: StoredAssetRecord['kind']): Promise<StoredAssetRecord[]>;
  putBlob(pathname: string, data: Uint8Array | Buffer | string, opts?: { contentType?: string; allowOverwrite?: boolean }): Promise<{ pathname: string; url: string }>;
  getBlobBuffer(pathname: string): Promise<Buffer | null>;
  getPresignedUrl(
    pathname: string,
    opts?: { ttlSeconds?: number; download?: boolean; method?: 'get' | 'head' },
  ): Promise<string | null>;
  deleteBlob(pathname: string): Promise<void>;
}

export interface RenderJobStore {
  create(input: {
    id: string;
    projectId: string;
    projectRevision?: number | null;
    requestedBy?: string | null;
    spec: RenderJobSpec;
    workflowRunId?: string | null;
  }): Promise<StoredRenderJob>;
  get(id: string): Promise<StoredRenderJob | null>;
  list(opts?: { projectId?: string; limit?: number }): Promise<StoredRenderJob[]>;
  setWorkflowRunId(id: string, workflowRunId: string): Promise<void>;
  updateProgress(id: string, progress: RenderProgress): Promise<void>;
  complete(id: string, result: RenderResult & { artifacts?: RenderArtifact[] }, outputs: RenderArtifact[]): Promise<void>;
  fail(id: string, message: string, cancelled?: boolean): Promise<void>;
  cancel(id: string): Promise<boolean>;
}

export interface MotionCacheStore {
  get(cacheKey: string): Promise<PlateMotion | null>;
  set(cacheKey: string, assetSha256: string | null, data: PlateMotion): Promise<void>;
}

export interface StorageAdapter {
  readonly mode: StorageMode;
  readonly repoRoot: string;
  readonly projects: ProjectStore;
  readonly assets: AssetStore;
  readonly renderJobs: RenderJobStore;
  readonly motionCache: MotionCacheStore;
  readonly connections: ConnectionsStore;
}
