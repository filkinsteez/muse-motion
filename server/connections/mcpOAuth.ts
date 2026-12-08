import { createHash, randomBytes } from 'node:crypto';
import { HTTPException } from 'hono/http-exception';
import { errorMessage } from '../projects.js';
import { readResponseWithLimit, safeFetch, validateExternalUrl, type UrlGuardOptions } from './urlGuard.js';

const MAX_METADATA_BYTES = 256 * 1024;

export interface DiscoveredMcpOAuth {
  resource: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  scopesSupported?: string[];
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export function generatePkcePair(): PkcePair {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge, codeChallengeMethod: 'S256' };
}

async function fetchJsonSafe(
  url: string,
  guard: UrlGuardOptions,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown> | null> {
  try {
    const { response } = await safeFetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
      guard,
      fetchImpl,
    });
    if (!response.ok) return null;
    const buf = await readResponseWithLimit(response, MAX_METADATA_BYTES);
    const parsed = JSON.parse(buf.toString('utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function parseResourceMetadataFromWwwAuthenticate(header: string | null): string | null {
  if (!header) return null;
  const match = /resource_metadata="([^"]+)"/i.exec(header);
  return match?.[1] ?? null;
}

/**
 * Discovers MCP OAuth 2.1 metadata via RFC 9728 (`/.well-known/oauth-protected-resource`)
 * and RFC 8414 (`/.well-known/oauth-authorization-server` / OIDC fallback).
 */
export async function discoverMcpOAuthMetadata(
  serverUrl: string,
  opts: { allowLocalhost?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<DiscoveredMcpOAuth> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const guard: UrlGuardOptions = {
    allowLocalhost: Boolean(opts.allowLocalhost),
    allowHttp: false,
    resolveDns: fetchImpl === fetch,
  };

  const parsedServer = await validateExternalUrl(serverUrl, guard);
  const origin = parsedServer.origin;
  const pathname = parsedServer.pathname.replace(/\/+$/, '');

  // 1. Check RFC 9728 protected resource metadata (path-scoped first, then root, then WWW-Authenticate probe).
  const prmCandidates: string[] = [];
  if (pathname && pathname !== '/') {
    prmCandidates.push(`${origin}/.well-known/oauth-protected-resource${pathname}`);
  }
  prmCandidates.push(`${origin}/.well-known/oauth-protected-resource`);

  let prm: Record<string, unknown> | null = null;
  for (const candidate of prmCandidates) {
    prm = await fetchJsonSafe(candidate, guard, fetchImpl);
    if (prm) break;
  }

  if (!prm) {
    // Probe server with unauthenticated POST to read WWW-Authenticate resource_metadata hint.
    try {
      const { response } = await safeFetch(parsedServer.toString(), {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'muse-studio', version: '0.2.0' } } }),
        signal: AbortSignal.timeout(10_000),
        guard,
        fetchImpl,
      });
      await response.body?.cancel().catch(() => undefined);
      const hintUrl = parseResourceMetadataFromWwwAuthenticate(response.headers.get('www-authenticate'));
      if (hintUrl) {
        prm = await fetchJsonSafe(hintUrl, guard, fetchImpl);
      }
    } catch {
      // Ignore probe error; fall back to origin discovery below.
    }
  }

  const authServers = Array.isArray(prm?.authorization_servers)
    ? (prm.authorization_servers as unknown[]).filter((s): s is string => typeof s === 'string' && s.length > 0)
    : [];
  const authServerBase = (authServers[0] ?? origin).replace(/\/+$/, '');
  const authServerUrl = await validateExternalUrl(authServerBase, guard);

  // 2. Discover RFC 8414 Authorization Server metadata (with OIDC fallback).
  const asPath = authServerUrl.pathname.replace(/\/+$/, '');
  const asCandidates = asPath && asPath !== '/'
    ? [
        `${authServerUrl.origin}/.well-known/oauth-authorization-server${asPath}`,
        `${authServerUrl.origin}/.well-known/openid-configuration${asPath}`,
        `${authServerBase}/.well-known/oauth-authorization-server`,
      ]
    : [
        `${authServerUrl.origin}/.well-known/oauth-authorization-server`,
        `${authServerUrl.origin}/.well-known/openid-configuration`,
      ];

  let asMeta: Record<string, unknown> | null = null;
  for (const candidate of asCandidates) {
    asMeta = await fetchJsonSafe(candidate, guard, fetchImpl);
    if (asMeta && typeof asMeta.authorization_endpoint === 'string' && typeof asMeta.token_endpoint === 'string') {
      break;
    }
  }

  if (!asMeta || typeof asMeta.authorization_endpoint !== 'string' || typeof asMeta.token_endpoint !== 'string') {
    throw new HTTPException(502, {
      message: `Could not discover OAuth endpoints for "${serverUrl}". If this MCP server uses an API key or Bearer token instead, switch its auth type.`,
    });
  }

  // Validate discovered endpoints against SSRF rules.
  await validateExternalUrl(asMeta.authorization_endpoint, guard);
  await validateExternalUrl(asMeta.token_endpoint, guard);
  const registrationEndpoint =
    typeof asMeta.registration_endpoint === 'string' ? asMeta.registration_endpoint : undefined;
  if (registrationEndpoint) {
    await validateExternalUrl(registrationEndpoint, guard);
  }

  const scopesSupported = Array.isArray(prm?.scopes_supported)
    ? (prm.scopes_supported as unknown[]).filter((s): s is string => typeof s === 'string')
    : Array.isArray(asMeta.scopes_supported)
      ? (asMeta.scopes_supported as unknown[]).filter((s): s is string => typeof s === 'string')
      : undefined;

  return {
    resource: typeof prm?.resource === 'string' ? prm.resource : parsedServer.toString(),
    authorizationEndpoint: asMeta.authorization_endpoint,
    tokenEndpoint: asMeta.token_endpoint,
    ...(registrationEndpoint ? { registrationEndpoint } : {}),
    ...(scopesSupported?.length ? { scopesSupported } : {}),
  };
}

/** RFC 7591 OAuth 2.0 Dynamic Client Registration. */
export async function registerDynamicMcpClient(opts: {
  registrationEndpoint: string;
  redirectUri: string;
  allowLocalhost?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ clientId: string; clientSecret?: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const guard: UrlGuardOptions = {
    allowLocalhost: Boolean(opts.allowLocalhost),
    allowHttp: false,
    resolveDns: fetchImpl === fetch,
  };

  let response: Response;
  try {
    ({ response } = await safeFetch(opts.registrationEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client_name: 'Muse Studio',
        redirect_uris: [opts.redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
      signal: AbortSignal.timeout(20_000),
      guard,
      fetchImpl,
    }));
  } catch (err) {
    throw new HTTPException(502, { message: `Dynamic OAuth client registration failed: ${errorMessage(err)}` });
  }

  const buf = await readResponseWithLimit(response, MAX_METADATA_BYTES);
  const body = JSON.parse(buf.toString('utf8') || '{}') as Record<string, unknown>;
  if (!response.ok || typeof body.client_id !== 'string') {
    throw new HTTPException(502, {
      message: `MCP OAuth client registration failed (HTTP ${response.status})`,
    });
  }

  return {
    clientId: body.client_id,
    clientSecret: typeof body.client_secret === 'string' ? body.client_secret : undefined,
  };
}

export async function exchangeMcpOAuthCode(opts: {
  tokenEndpoint: string;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  clientId: string;
  clientSecret?: string;
  resource?: string;
  allowLocalhost?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: number; scope?: string }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const guard: UrlGuardOptions = {
    allowLocalhost: Boolean(opts.allowLocalhost),
    allowHttp: false,
    resolveDns: fetchImpl === fetch,
  };

  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: opts.code,
    redirect_uri: opts.redirectUri,
    code_verifier: opts.codeVerifier,
    client_id: opts.clientId,
  });
  if (opts.clientSecret) form.set('client_secret', opts.clientSecret);
  if (opts.resource) form.set('resource', opts.resource);

  const { response } = await safeFetch(opts.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(20_000),
    guard,
    fetchImpl,
  });

  const buf = await readResponseWithLimit(response, MAX_METADATA_BYTES);
  const data = JSON.parse(buf.toString('utf8') || '{}') as Record<string, unknown>;
  if (!response.ok || typeof data.access_token !== 'string') {
    const desc =
      typeof data.error_description === 'string'
        ? data.error_description
        : typeof data.error === 'string'
          ? data.error
          : `HTTP ${response.status}`;
    throw new HTTPException(502, { message: `MCP OAuth token exchange failed: ${desc}` });
  }

  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : undefined;
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
    scope: typeof data.scope === 'string' ? data.scope : undefined,
  };
}

export async function refreshMcpOAuthToken(opts: {
  tokenEndpoint: string;
  refreshToken: string;
  clientId: string;
  clientSecret?: string;
  allowLocalhost?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ accessToken: string; refreshToken?: string; expiresAt?: number }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const guard: UrlGuardOptions = {
    allowLocalhost: Boolean(opts.allowLocalhost),
    allowHttp: false,
    resolveDns: fetchImpl === fetch,
  };

  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: opts.refreshToken,
    client_id: opts.clientId,
  });
  if (opts.clientSecret) form.set('client_secret', opts.clientSecret);

  const { response } = await safeFetch(opts.tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form.toString(),
    signal: AbortSignal.timeout(20_000),
    guard,
    fetchImpl,
  });
  const buf = await readResponseWithLimit(response, MAX_METADATA_BYTES);
  const data = JSON.parse(buf.toString('utf8') || '{}') as Record<string, unknown>;
  if (!response.ok || typeof data.access_token !== 'string') {
    throw new Error(`MCP OAuth token refresh failed (HTTP ${response.status})`);
  }
  const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : undefined;
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : opts.refreshToken,
    expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
  };
}
