import { HTTPException } from 'hono/http-exception';
import { readFigmaToken } from '../figma.js';
import { errorMessage } from '../projects.js';
import type { StorageAdapter } from '../storage/types.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import type { ConnectionSecretPayload } from './types.js';

export const FIGMA_OAUTH_AUTHORIZE_URL = 'https://www.figma.com/oauth';
export const FIGMA_OAUTH_TOKEN_URL = 'https://api.figma.com/v1/oauth/token';
export const FIGMA_ME_URL = 'https://api.figma.com/v1/me';

export interface FigmaAccountInfo {
  id?: string;
  handle?: string;
  email?: string;
  imgUrl?: string;
}

export interface ResolvedFigmaToken {
  token: string;
  authMode: 'pat' | 'oauth';
  source: 'oauth' | 'pat' | 'env';
  account?: FigmaAccountInfo;
}

export interface FigmaOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export function getFigmaOAuthConfig(): FigmaOAuthConfig | null {
  const clientId = process.env.FIGMA_CLIENT_ID?.trim();
  const clientSecret = process.env.FIGMA_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function isFigmaOAuthAvailable(): boolean {
  return getFigmaOAuthConfig() !== null;
}

export async function fetchFigmaMe(
  token: string,
  authMode: 'pat' | 'oauth',
  fetchImpl: typeof fetch = fetch,
): Promise<FigmaAccountInfo> {
  let res: Response;
  try {
    res = await fetchImpl(FIGMA_ME_URL, {
      headers: authMode === 'oauth' ? { Authorization: `Bearer ${token}` } : { 'X-Figma-Token': token },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new HTTPException(502, { message: `Could not reach Figma API: ${errorMessage(err)}` });
  }

  const text = await res.text().catch(() => '');
  let body: Record<string, unknown> | undefined;
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = undefined;
  }

  if (!res.ok) {
    const detail =
      typeof body?.err === 'string'
        ? `: ${body.err}`
        : typeof body?.message === 'string'
          ? `: ${body.message}`
          : '';
    if (res.status === 401 || res.status === 403) {
      throw new HTTPException(400, {
        message: `Figma rejected this token (${res.status}${detail}). Check that the token is valid and has read access.`,
      });
    }
    throw new HTTPException(502, { message: `Figma API returned HTTP ${res.status}${detail}` });
  }

  return {
    id: typeof body?.id === 'string' ? body.id : undefined,
    handle: typeof body?.handle === 'string' ? body.handle : undefined,
    email: typeof body?.email === 'string' ? body.email : undefined,
    imgUrl: typeof body?.img_url === 'string' ? body.img_url : undefined,
  };
}

export async function exchangeFigmaOAuthCode(opts: {
  code: string;
  redirectUri: string;
  config: FigmaOAuthConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: number }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const params = new URLSearchParams({
    client_id: opts.config.clientId,
    client_secret: opts.config.clientSecret,
    redirect_uri: opts.redirectUri,
    code: opts.code,
    grant_type: 'authorization_code',
  });

  let res: Response;
  try {
    res = await fetchImpl(FIGMA_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new HTTPException(502, { message: `Figma OAuth token exchange failed: ${errorMessage(err)}` });
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof data.access_token !== 'string') {
    const errText =
      typeof data.error_description === 'string'
        ? data.error_description
        : typeof data.message === 'string'
          ? data.message
          : typeof data.error === 'string'
            ? data.error
            : `HTTP ${res.status}`;
    throw new HTTPException(502, { message: `Figma OAuth failed: ${errText}` });
  }

  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : undefined;
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
  };
}

export async function refreshFigmaOAuthToken(opts: {
  refreshToken: string;
  config: FigmaOAuthConfig;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: number }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const params = new URLSearchParams({
    client_id: opts.config.clientId,
    client_secret: opts.config.clientSecret,
    refresh_token: opts.refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await fetchImpl(FIGMA_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof data.access_token !== 'string') {
    throw new Error(`Figma OAuth refresh failed (HTTP ${res.status})`);
  }
  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : undefined;
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : opts.refreshToken,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
  };
}

/**
 * Resolves the active Figma token for a user in priority order:
 * 1. User's connected Figma account (OAuth with automatic refresh, or Personal Access Token)
 * 2. Repo `.env.local` / `process.env.FIGMA_TOKEN` fallback
 */
export async function resolveFigmaTokenForUser(opts: {
  userId?: string | null;
  storage: StorageAdapter;
  fetchImpl?: typeof fetch;
  allowRefresh?: boolean;
}): Promise<ResolvedFigmaToken | null> {
  const effectiveUserId = opts.userId || (opts.storage.mode === 'fs' ? 'local' : null);

  if (effectiveUserId && opts.storage.connections) {
    const conn = await opts.storage.connections.getFigmaConnection(effectiveUserId).catch(() => null);
    if (conn?.encryptedSecret) {
      try {
        let payload = decryptSecret<ConnectionSecretPayload>(conn.encryptedSecret);
        const authMode: 'pat' | 'oauth' = conn.authType === 'oauth' ? 'oauth' : 'pat';

        // Auto-refresh OAuth token if expiring within 5 minutes.
        const nearExpiry =
          authMode === 'oauth' &&
          typeof payload.expiresAt === 'number' &&
          payload.expiresAt - Date.now() < 5 * 60_000;

        if (nearExpiry && opts.allowRefresh !== false && payload.refreshToken) {
          const oauthCfg = getFigmaOAuthConfig();
          if (oauthCfg) {
            try {
              const refreshed = await refreshFigmaOAuthToken({
                refreshToken: payload.refreshToken,
                config: oauthCfg,
                fetchImpl: opts.fetchImpl,
              });
              payload = {
                ...payload,
                accessToken: refreshed.accessToken,
                refreshToken: refreshed.refreshToken ?? payload.refreshToken,
                expiresAt: refreshed.expiresAt ?? payload.expiresAt,
              };
              await opts.storage.connections.updateConnectionSecret(
                effectiveUserId,
                conn.id,
                encryptSecret(payload),
              );
            } catch {
              // If refresh fails, fall through and let the caller surface the Figma auth error cleanly.
            }
          }
        }

        if (payload.accessToken) {
          return {
            token: payload.accessToken,
            authMode,
            source: authMode === 'oauth' ? 'oauth' : 'pat',
            account: {
              handle: conn.metadata.accountHandle,
              email: conn.metadata.accountEmail,
              imgUrl: conn.metadata.accountImgUrl,
            },
          };
        }
      } catch {
        // Corrupted or undecryptable token; fall back to env.
      }
    }
  }

  const envToken = readFigmaToken(opts.storage.repoRoot);
  if (envToken) {
    return {
      token: envToken,
      authMode: 'pat',
      source: 'env',
    };
  }

  return null;
}
