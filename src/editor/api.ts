import { upload as uploadToBlob } from '@vercel/blob/client';
import type { RenderJobSpec, RenderProgress, RenderResult } from '../engine/contracts';
import type { Asset, Project } from '../engine/schema';
import { getSessionSnapshot } from './session';

export interface ProjectSummary {
  id: string;
  name: string;
  path: string;
  revision: number;
  updatedAt: string;
  /** projects/dev/* experiments, addressed as 'dev.<stem>' */
  dev?: boolean;
  archived?: boolean;
  /** Read-only golden deliverable template in cloud mode. */
  isTemplate?: boolean;
  ownerId?: string | null;
  error?: string;
}

export interface VersionSummary {
  id?: string;
  path: string;
  revision: number;
  createdAt: string;
  createdBy?: string | null;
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

export interface RenderJobStatusResponse {
  jobId?: string;
  projectId?: string;
  status?: string;
  createdAt?: string;
  spec?: RenderJobSpec;
  progress: RenderProgress;
  result?: RenderResult & { artifacts?: RenderArtifact[] };
  artifacts?: RenderArtifact[];
  error?: string | null;
}

export interface SessionInfo {
  mode: 'fs' | 'cloud';
  authMode: 'local' | 'none' | 'google-sso' | 'better-auth' | 'passport' | 'token';
  authRequired: boolean;
  user: { id: string; email: string | null; name?: string | null; source: string } | null;
  capabilities: {
    blobUpload: boolean;
    cloudRender: boolean;
    reveal: boolean;
    googleSso: boolean;
  };
}

export interface FigmaAccountSummary {
  handle?: string;
  email?: string;
  imgUrl?: string;
}

export interface FigmaStatusResponse {
  tokenConfigured: boolean;
  connected: boolean;
  source: 'oauth' | 'pat' | 'env' | 'none';
  oauthAvailable: boolean;
  account?: FigmaAccountSummary | null;
}

export interface DiscoveredMcpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface PublicConnection {
  id: string;
  kind: 'figma' | 'mcp';
  name: string;
  serverUrl: string | null;
  authType: 'oauth' | 'bearer' | 'api_key' | 'pat' | 'none';
  headerName: string | null;
  hasSecret: boolean;
  secretPreview: string | null;
  tokenExpiresAt: number | null;
  metadata: {
    accountHandle?: string;
    accountEmail?: string;
    accountImgUrl?: string;
    preset?: string;
    serverInfo?: { name?: string; version?: string };
    tools?: DiscoveredMcpTool[];
    lastTestedAt?: string;
    lastError?: string | null;
    scope?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface PublicApiKey {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface ConnectionsOverview {
  figma: {
    connected: boolean;
    source: 'oauth' | 'pat' | 'env' | 'none';
    oauthAvailable: boolean;
    envFallback: boolean;
    account?: FigmaAccountSummary | null;
    connection: PublicConnection | null;
  };
  mcpServers: PublicConnection[];
  apiKeys: PublicApiKey[];
  mcpEndpoint: string;
  figmaOAuthAvailable: boolean;
}

export interface McpTestResponse {
  ok: boolean;
  serverInfo: { name?: string; version?: string } | null;
  tools: DiscoveredMcpTool[];
  error?: string;
  connection: PublicConnection;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function errorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text) as { error?: unknown; message?: unknown };
    const msg = body.error ?? body.message;
    if (typeof msg === 'string') return msg;
    if (msg) return JSON.stringify(msg);
  } catch {
    // not JSON
  }
  return text.trim() || `${res.status} ${res.statusText}`;
}

/** Waits after a transient failure: 200, 400, 800, then 1500 ms (~2.9 s in all). */
export const RETRY_DELAYS_MS = [200, 400, 800, 1500];
/** What the Vite proxy answers while the API restarts under `tsx watch`, plus overloaded/timeout statuses. */
const TRANSIENT_STATUS = new Set([502, 503, 504]);
/** Only requests that are safe to send twice are retried. */
const IDEMPOTENT = new Set(['GET', 'HEAD', 'PUT', 'DELETE']);

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal!));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * fetch() that rides out an API restart: idempotent requests that fail with a network error or 502/503/504 are
 * retried with backoff. Aborted requests are never retried; the final response or error is passed through.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  opts: { delays?: number[]; fetchImpl?: typeof fetch; wait?: (ms: number, signal?: AbortSignal | null) => Promise<void> } = {},
): Promise<Response> {
  const doFetch = opts.fetchImpl ?? fetch;
  const wait = opts.wait ?? sleep;
  const delays = IDEMPOTENT.has((init.method ?? 'GET').toUpperCase()) ? (opts.delays ?? RETRY_DELAYS_MS) : [];
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined;
    let failure: unknown;
    try {
      res = await doFetch(url, init);
    } catch (e) {
      if (init.signal?.aborted) throw e;
      failure = e;
    }
    const transient = res === undefined || TRANSIENT_STATUS.has(res.status);
    if (!transient || attempt >= delays.length || init.signal?.aborted) {
      if (res === undefined) throw failure;
      return res;
    }
    await res?.body?.cancel().catch(() => undefined);
    await wait(delays[attempt], init.signal);
  }
}

async function request<T>(method: string, url: string, body?: unknown, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithRetry(url, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...init,
    });
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new ApiError(`Can't reach the API server (${(e as Error).message}). Is it running?`, 0);
  }
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return (await res.json()) as T;
}

export const api = {
  health: () => request<{ ok: true }>('GET', '/api/health'),
  session: () => request<SessionInfo>('GET', '/api/session'),

  listProjects: () => request<{ projects: ProjectSummary[] }>('GET', '/api/projects').then((r) => r.projects),
  getProject: (id: string) => request<unknown>('GET', `/api/projects/${encodeURIComponent(id)}`),
  /** `key` is the id the project was opened with ('dev.<stem>' for dev projects), not necessarily project.id */
  saveProject: (key: string, project: Project, init?: RequestInit) =>
    request<Project>('PUT', `/api/projects/${encodeURIComponent(key)}`, project, init),
  createProject: (name: string, fromId?: string) => request<Project>('POST', '/api/projects', fromId ? { name, fromId } : { name }),
  saveVersion: (id: string) => request<{ id?: string; path: string; revision: number }>('POST', `/api/projects/${encodeURIComponent(id)}/versions`),
  listVersions: (id: string) =>
    request<{ versions: VersionSummary[] }>('GET', `/api/projects/${encodeURIComponent(id)}/versions`).then((r) => r.versions),
  getVersionData: (id: string, versionId: string) =>
    request<unknown>('GET', `/api/projects/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`),

  figmaStatus: () => request<FigmaStatusResponse>('GET', '/api/figma/status'),
  figmaImport: (url: string, scale: number) => request<Asset>('POST', '/api/figma/import', { url, scale }),
  figmaResync: (asset: Asset) => request<{ asset: Asset; changed: boolean }>('POST', '/api/figma/resync', { asset }),

  getConnections: () => request<ConnectionsOverview>('GET', '/api/connections'),
  connectFigmaToken: (token: string) =>
    request<{ ok: true; connection: PublicConnection }>('POST', '/api/connections/figma/token', { token }),
  disconnectFigma: () => request<{ ok: true; removed: boolean }>('DELETE', '/api/connections/figma'),
  addMcpServer: (input: {
    name: string;
    serverUrl: string;
    authType: 'oauth' | 'bearer' | 'api_key' | 'none';
    token?: string;
    headerName?: string;
    preset?: 'figma-mcp' | 'higgsfield' | 'custom';
  }) => request<{ connection: PublicConnection }>('POST', '/api/connections/mcp', input),
  deleteMcpServer: (id: string) => request<{ ok: true }>('DELETE', `/api/connections/mcp/${encodeURIComponent(id)}`),
  testMcpServer: (id: string) => request<McpTestResponse>('POST', `/api/connections/mcp/${encodeURIComponent(id)}/test`),
  callMcpTool: (id: string, toolName: string, args: Record<string, unknown> = {}) =>
    request<{ ok: true; result: unknown }>('POST', `/api/connections/mcp/${encodeURIComponent(id)}/call`, {
      toolName,
      arguments: args,
    }),
  createApiKey: (name: string) =>
    request<{ apiKey: PublicApiKey; token: string }>('POST', '/api/connections/api-keys', { name }),
  revokeApiKey: (id: string) => request<{ ok: true }>('DELETE', `/api/connections/api-keys/${encodeURIComponent(id)}`),

  finalizeBlobAsset: (input: { blobPathname: string; fileName: string; contentType?: string; kind?: string }) =>
    request<Asset>('POST', '/api/assets/finalize', input),

  startRender: (spec: RenderJobSpec) => request<{ jobId: string }>('POST', '/api/render', spec),
  listRenders: (projectId?: string) =>
    request<{ jobs: RenderJobStatusResponse[] }>(
      'GET',
      projectId ? `/api/render?projectId=${encodeURIComponent(projectId)}` : '/api/render',
    ).then((r) => r.jobs),
  getRender: (jobId: string) => request<RenderJobStatusResponse>('GET', `/api/render/${encodeURIComponent(jobId)}`),
  renderEventsUrl: (jobId: string) => `/api/render/${encodeURIComponent(jobId)}/events`,
  cancelRender: (jobId: string) => request<unknown>('DELETE', `/api/render/${encodeURIComponent(jobId)}`),

  reveal: (path: string) => request<{ ok: true }>('POST', '/api/reveal', { path }),
};

/**
 * Media upload with progress.
 * - In cloud mode: streams directly from browser to Private Vercel Blob via `@vercel/blob/client`
 *   (bypassing the 4.5 MB Vercel Function limit for multi-GB plates), then finalizes/probes via API.
 * - In local FS mode: uses multipart XHR straight to `/api/assets/upload`.
 */
export function uploadAsset(
  file: File,
  kind: string | undefined,
  onProgress: (fraction: number) => void,
): { promise: Promise<Asset>; abort: () => void } {
  const session = getSessionSnapshot();
  if (session?.capabilities.blobUpload) {
    const controller = new AbortController();
    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, '-');
    const promise = (async () => {
      const blob = await uploadToBlob(`uploads/${safeName}`, file, {
        access: 'private',
        handleUploadUrl: '/api/assets/upload-token',
        multipart: file.size > 4 * 1024 * 1024,
        abortSignal: controller.signal,
        onUploadProgress: (event) => {
          const pct = Number.isFinite(event.percentage) ? event.percentage / 100 : 0;
          onProgress(Math.min(0.99, Math.max(0, pct)));
        },
      });
      onProgress(1);
      return api.finalizeBlobAsset({
        blobPathname: blob.pathname,
        fileName: file.name,
        contentType: file.type || blob.contentType || undefined,
        kind,
      });
    })();
    return { promise, abort: () => controller.abort() };
  }

  const xhr = new XMLHttpRequest();
  const promise = new Promise<Asset>((resolve, reject) => {
    const form = new FormData();
    form.append('file', file, file.name);
    if (kind) form.append('kind', kind);
    xhr.open('POST', '/api/assets/upload');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as Asset);
        } catch {
          reject(new ApiError('Upload returned invalid JSON', xhr.status));
        }
        return;
      }
      let msg = xhr.responseText || `${xhr.status} ${xhr.statusText}`;
      try {
        const body = JSON.parse(xhr.responseText) as { error?: string; message?: string };
        msg = body.error ?? body.message ?? msg;
      } catch {
        // keep text
      }
      reject(new ApiError(msg, xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("Upload failed: can't reach the API server", 0));
    xhr.onabort = () => reject(new ApiError('Upload cancelled', 0));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

export function assetUrl(path: string): string {
  return '/' + encodeURI(path);
}
