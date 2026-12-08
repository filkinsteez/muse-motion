import type { RenderJobSpec } from '../../src/engine/contracts';
import type { StorageAdapter } from '../storage/types';
import type { RenderQueue } from './render';

export type RevealFn = (absPath: string) => Promise<void>;

export type DispatchCloudRenderFn = (input: {
  jobId: string;
  projectId: string;
  spec: RenderJobSpec;
  requestedBy?: string | null;
}) => Promise<{ workflowRunId?: string | null }>;

export interface ServerContext {
  repoRoot: string;
  storage: StorageAdapter;
  reveal: RevealFn;
  renderQueue: RenderQueue;
  publicBaseUrl?: string;
  dispatchCloudRender?: DispatchCloudRenderFn;
}
