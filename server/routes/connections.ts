import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { newId } from '../../src/engine/defaults.js';
import type { MuseAuthUser } from '../auth/betterAuth.js';
import {
  decryptSecret,
  encryptSecret,
  generateApiKey,
  signOAuthState,
  verifyOAuthState,
} from '../connections/crypto.js';
import {
  exchangeFigmaOAuthCode,
  fetchFigmaMe,
  FIGMA_OAUTH_AUTHORIZE_URL,
  getFigmaOAuthConfig,
  isFigmaOAuthAvailable,
  resolveFigmaTokenForUser,
} from '../connections/figmaAuth.js';
import { callMcpTool, testMcpConnection } from '../connections/mcpClient.js';
import {
  discoverMcpOAuthMetadata,
  exchangeMcpOAuthCode,
  generatePkcePair,
  refreshMcpOAuthToken,
  registerDynamicMcpClient,
} from '../connections/mcpOAuth.js';
import { toPublicApiKey, toPublicConnection } from '../connections/store.js';
import type { ConnectionAuthType, ConnectionSecretPayload, StoredConnection } from '../connections/types.js';
import { assertSafeUrlSyntax } from '../connections/urlGuard.js';
import { readFigmaToken } from '../figma.js';
import { errorMessage } from '../projects.js';
import type { ServerContext } from './context.js';
import { jsonBodyLimit, readJsonObject } from './http.js';

const FIGMA_OAUTH_COOKIE = 'muse_figma_oauth_state';
const MCP_OAUTH_COOKIE = 'muse_mcp_oauth_ctx';
const ALLOWED_MCP_AUTH_TYPES: readonly ConnectionAuthType[] = ['oauth', 'bearer', 'api_key', 'none'];

function currentUserId(c: Context): string {
  const user = c.get('museUser') as MuseAuthUser | undefined;
  return user?.id || 'local';
}

function resolveOrigin(c: Context, ctx: ServerContext): string {
  if (ctx.publicBaseUrl?.trim()) return ctx.publicBaseUrl.trim().replace(/\/+$/, '');
  return new URL(c.req.url).origin;
}

function isHttpsOrigin(origin: string): boolean {
  return origin.startsWith('https://');
}

function redirectWithQuery(origin: string, params: Record<string, string>): Response {
  const url = new URL('/', origin);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  return Response.redirect(url.toString(), 302);
}

interface FigmaOAuthState {
  nonce: string;
  userId: string;
  exp: number;
}

interface McpOAuthCookiePayload {
  nonce: string;
  userId: string;
  connectionId: string;
  codeVerifier: string;
  tokenEndpoint: string;
  clientId: string;
  clientSecret?: string;
  redirectUri: string;
  resource?: string;
  exp: number;
}

async function resolveFreshMcpSecret(
  ctx: ServerContext,
  userId: string,
  conn: StoredConnection,
): Promise<ConnectionSecretPayload | null> {
  if (!conn.encryptedSecret) return null;
  let secret: ConnectionSecretPayload;
  try {
    secret = decryptSecret<ConnectionSecretPayload>(conn.encryptedSecret);
  } catch {
    return null;
  }

  const nearExpiry =
    conn.authType === 'oauth' &&
    typeof secret.expiresAt === 'number' &&
    secret.expiresAt - Date.now() < 5 * 60_000;

  if (nearExpiry && secret.refreshToken && secret.tokenEndpoint && secret.clientId) {
    try {
      const refreshed = await refreshMcpOAuthToken({
        tokenEndpoint: secret.tokenEndpoint,
        refreshToken: secret.refreshToken,
        clientId: secret.clientId,
        clientSecret: secret.clientSecret,
        allowLocalhost: ctx.storage.mode === 'fs',
      });
      secret = {
        ...secret,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? secret.refreshToken,
        expiresAt: refreshed.expiresAt ?? secret.expiresAt,
      };
      await ctx.storage.connections.updateConnectionSecret(userId, conn.id, encryptSecret(secret));
    } catch {
      // Fall through so the downstream MCP request returns the upstream auth error cleanly.
    }
  }

  return secret;
}

export function connectionRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  const allowLocalhost = ctx.storage.mode === 'fs';

  // Overview of all connections + personal API keys (NEVER returns plaintext secrets).
  app.get('/', async (c) => {
    const userId = currentUserId(c);
    const origin = resolveOrigin(c, ctx);
    const [figmaConn, mcpConns, apiKeys, resolvedFigma] = await Promise.all([
      ctx.storage.connections.getFigmaConnection(userId),
      ctx.storage.connections.listConnections(userId, 'mcp'),
      ctx.storage.connections.listApiKeys(userId),
      resolveFigmaTokenForUser({ userId, storage: ctx.storage, allowRefresh: false }),
    ]);

    const figmaOAuthAvailable = isFigmaOAuthAvailable();
    const envFallback = Boolean(readFigmaToken(ctx.repoRoot));

    return c.json({
      figma: {
        connected: Boolean(resolvedFigma),
        source: resolvedFigma?.source ?? 'none',
        oauthAvailable: figmaOAuthAvailable,
        envFallback,
        account: resolvedFigma?.account ?? null,
        connection: figmaConn ? toPublicConnection(figmaConn) : null,
      },
      mcpServers: mcpConns.map((conn) => toPublicConnection(conn)),
      apiKeys: apiKeys.map(toPublicApiKey),
      mcpEndpoint: `${origin}/api/mcp`,
      figmaOAuthAvailable,
    });
  });

  // ---------- Figma Connect (PAT + OAuth 2.0) ----------

  app.post('/figma/token', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    if (!token) {
      throw new HTTPException(400, { message: '"token" is required' });
    }

    const me = await fetchFigmaMe(token, 'pat');
    const userId = currentUserId(c);
    const saved = await ctx.storage.connections.upsertConnection({
      id: newId('conn'),
      userId,
      kind: 'figma',
      name: me.handle ? `Figma (${me.handle})` : 'Figma',
      serverUrl: 'https://api.figma.com/v1',
      authType: 'pat',
      headerName: 'X-Figma-Token',
      encryptedSecret: encryptSecret({ accessToken: token } satisfies ConnectionSecretPayload),
      metadata: {
        accountHandle: me.handle,
        accountEmail: me.email,
        accountImgUrl: me.imgUrl,
        lastTestedAt: new Date().toISOString(),
        lastError: null,
      },
    });

    return c.json({ ok: true, connection: toPublicConnection(saved) }, 201);
  });

  app.delete('/figma', async (c) => {
    const userId = currentUserId(c);
    const removed = await ctx.storage.connections.deleteFigmaConnection(userId);
    return c.json({ ok: true, removed });
  });

  app.get('/figma/oauth/start', (c) => {
    const config = getFigmaOAuthConfig();
    if (!config) {
      throw new HTTPException(501, {
        message: 'Figma OAuth is not configured on this server (set FIGMA_CLIENT_ID and FIGMA_CLIENT_SECRET), or connect with a Personal Access Token instead.',
      });
    }
    const userId = currentUserId(c);
    const origin = resolveOrigin(c, ctx);
    const redirectUri = `${origin}/api/connections/figma/oauth/callback`;
    const nonce = randomBytes(16).toString('base64url');
    const state = signOAuthState({
      nonce,
      userId,
      exp: Date.now() + 10 * 60_000,
    } satisfies FigmaOAuthState);

    setCookie(c, FIGMA_OAUTH_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isHttpsOrigin(origin),
      path: '/api/connections/figma/oauth',
      maxAge: 600,
    });

    const authUrl = new URL(FIGMA_OAUTH_AUTHORIZE_URL);
    authUrl.searchParams.set('client_id', config.clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('scope', 'files:read');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('response_type', 'code');
    return c.redirect(authUrl.toString(), 302);
  });

  app.get('/figma/oauth/callback', async (c) => {
    const origin = resolveOrigin(c, ctx);
    const oauthErr = c.req.query('error');
    if (oauthErr) {
      deleteCookie(c, FIGMA_OAUTH_COOKIE, { path: '/api/connections/figma/oauth' });
      return redirectWithQuery(origin, { connections: 'figma-error', reason: oauthErr });
    }

    const code = c.req.query('code')?.trim() ?? '';
    const stateParam = c.req.query('state')?.trim() ?? '';
    const cookieNonce = getCookie(c, FIGMA_OAUTH_COOKIE) ?? '';
    deleteCookie(c, FIGMA_OAUTH_COOKIE, { path: '/api/connections/figma/oauth' });

    const verified = verifyOAuthState<FigmaOAuthState>(stateParam);
    const userId = currentUserId(c);
    if (!code || !verified || !cookieNonce || verified.nonce !== cookieNonce || verified.userId !== userId) {
      return redirectWithQuery(origin, { connections: 'figma-error', reason: 'invalid_state' });
    }

    const config = getFigmaOAuthConfig();
    if (!config) {
      return redirectWithQuery(origin, { connections: 'figma-error', reason: 'not_configured' });
    }

    try {
      const redirectUri = `${origin}/api/connections/figma/oauth/callback`;
      const tokens = await exchangeFigmaOAuthCode({ code, redirectUri, config });
      const me = await fetchFigmaMe(tokens.accessToken, 'oauth').catch(() => ({
        handle: undefined,
        email: undefined,
        imgUrl: undefined,
      }));

      await ctx.storage.connections.upsertConnection({
        id: newId('conn'),
        userId,
        kind: 'figma',
        name: me.handle ? `Figma (${me.handle})` : 'Figma',
        serverUrl: 'https://api.figma.com/v1',
        authType: 'oauth',
        headerName: 'Authorization',
        encryptedSecret: encryptSecret({
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          expiresAt: tokens.expiresAt,
        } satisfies ConnectionSecretPayload),
        metadata: {
          accountHandle: me.handle,
          accountEmail: me.email,
          accountImgUrl: me.imgUrl,
          scope: 'files:read',
          lastTestedAt: new Date().toISOString(),
          lastError: null,
        },
      });

      return redirectWithQuery(origin, { connections: 'figma-connected' });
    } catch (err) {
      return redirectWithQuery(origin, {
        connections: 'figma-error',
        reason: errorMessage(err).slice(0, 140),
      });
    }
  });

  // ---------- BYO Remote MCP Servers ----------

  app.post('/mcp', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const serverUrlRaw = typeof body.serverUrl === 'string' ? body.serverUrl.trim() : '';
    const authTypeRaw = typeof body.authType === 'string' ? body.authType.trim() : 'bearer';
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const headerName = typeof body.headerName === 'string' ? body.headerName.trim() || null : null;
    const preset = typeof body.preset === 'string' ? body.preset.trim() || undefined : undefined;

    if (!name) throw new HTTPException(400, { message: '"name" is required' });
    if (!serverUrlRaw) throw new HTTPException(400, { message: '"serverUrl" is required' });

    const authType = ALLOWED_MCP_AUTH_TYPES.find((t) => t === authTypeRaw);
    if (!authType) {
      throw new HTTPException(400, { message: `"authType" must be one of ${ALLOWED_MCP_AUTH_TYPES.join(', ')}` });
    }

    const validatedUrl = assertSafeUrlSyntax(serverUrlRaw, { allowLocalhost, allowHttp: false });

    const customHeaders: Record<string, string> = {};
    if (body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers)) {
      for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
        if (k.trim() && typeof v === 'string') customHeaders[k.trim()] = v;
      }
    }

    const secretPayload: ConnectionSecretPayload = {
      ...(token ? { accessToken: token } : {}),
      ...(Object.keys(customHeaders).length > 0 ? { headers: customHeaders } : {}),
    };
    const encryptedSecret =
      Object.keys(secretPayload).length > 0 ? encryptSecret(secretPayload) : null;

    const userId = currentUserId(c);
    const saved = await ctx.storage.connections.upsertConnection({
      id: newId('mcp'),
      userId,
      kind: 'mcp',
      name,
      serverUrl: validatedUrl.toString(),
      authType,
      headerName: authType === 'api_key' ? headerName || 'Authorization' : headerName,
      encryptedSecret,
      metadata: {
        ...(preset ? { preset } : {}),
      },
    });

    return c.json({ connection: toPublicConnection(saved) }, 201);
  });

  app.delete('/mcp/:id', async (c) => {
    const userId = currentUserId(c);
    const id = c.req.param('id');
    const deleted = await ctx.storage.connections.deleteConnection(userId, id);
    if (!deleted) throw new HTTPException(404, { message: `MCP connection "${id}" not found` });
    return c.json({ ok: true });
  });

  app.post('/mcp/:id/test', async (c) => {
    const userId = currentUserId(c);
    const id = c.req.param('id');
    const conn = await ctx.storage.connections.getConnection(userId, id);
    if (!conn || conn.kind !== 'mcp') {
      throw new HTTPException(404, { message: `MCP connection "${id}" not found` });
    }

    const secret = await resolveFreshMcpSecret(ctx, userId, conn);
    const result = await testMcpConnection(conn, secret, {
      allowLocalhost,
    });

    const updated = await ctx.storage.connections.updateConnectionMetadata(userId, id, {
      ...(result.serverInfo ? { serverInfo: result.serverInfo } : {}),
      ...(result.ok ? { tools: result.tools } : {}),
      lastTestedAt: new Date().toISOString(),
      lastError: result.ok ? null : (result.error ?? 'Connection test failed'),
    });

    return c.json({
      ok: result.ok,
      serverInfo: result.serverInfo ?? null,
      tools: result.tools,
      ...(result.error ? { error: result.error } : {}),
      connection: updated ? toPublicConnection(updated) : toPublicConnection(conn),
    });
  });

  app.post('/mcp/:id/call', jsonBodyLimit, async (c) => {
    const userId = currentUserId(c);
    const id = c.req.param('id');
    const conn = await ctx.storage.connections.getConnection(userId, id);
    if (!conn || conn.kind !== 'mcp') {
      throw new HTTPException(404, { message: `MCP connection "${id}" not found` });
    }

    const body = await readJsonObject(c);
    const toolName = typeof body.toolName === 'string' ? body.toolName.trim() : '';
    if (!toolName) throw new HTTPException(400, { message: '"toolName" is required' });
    const args =
      body.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments)
        ? (body.arguments as Record<string, unknown>)
        : {};

    const secret = await resolveFreshMcpSecret(ctx, userId, conn);
    const result = await callMcpTool(conn, secret, toolName, args, { allowLocalhost });
    return c.json({ ok: true, result });
  });

  // MCP OAuth 2.1 + PKCE + Dynamic Client Registration
  app.get('/mcp/:id/oauth/start', async (c) => {
    const userId = currentUserId(c);
    const id = c.req.param('id');
    const conn = await ctx.storage.connections.getConnection(userId, id);
    if (!conn || conn.kind !== 'mcp' || !conn.serverUrl) {
      throw new HTTPException(404, { message: `MCP connection "${id}" not found` });
    }

    const origin = resolveOrigin(c, ctx);
    const redirectUri = `${origin}/api/connections/mcp/oauth/callback`;
    const meta = await discoverMcpOAuthMetadata(conn.serverUrl, { allowLocalhost });

    let existingSecret: ConnectionSecretPayload = {};
    if (conn.encryptedSecret) {
      try {
        existingSecret = decryptSecret<ConnectionSecretPayload>(conn.encryptedSecret);
      } catch {
        existingSecret = {};
      }
    }

    let clientId = existingSecret.clientId;
    let clientSecret = existingSecret.clientSecret;

    if (!clientId) {
      if (!meta.registrationEndpoint) {
        throw new HTTPException(400, {
          message: `OAuth authorization server for "${conn.name}" does not support Dynamic Client Registration. Connect with a Bearer token or API key instead.`,
        });
      }
      const registered = await registerDynamicMcpClient({
        registrationEndpoint: meta.registrationEndpoint,
        redirectUri,
        allowLocalhost,
      });
      clientId = registered.clientId;
      clientSecret = registered.clientSecret;
    }

    const pkce = generatePkcePair();
    const nonce = randomBytes(16).toString('base64url');
    const exp = Date.now() + 10 * 60_000;

    const state = signOAuthState({ nonce, userId, connectionId: conn.id, exp });
    const cookiePayload: McpOAuthCookiePayload = {
      nonce,
      userId,
      connectionId: conn.id,
      codeVerifier: pkce.codeVerifier,
      tokenEndpoint: meta.tokenEndpoint,
      clientId,
      clientSecret,
      redirectUri,
      resource: meta.resource,
      exp,
    };

    setCookie(c, MCP_OAUTH_COOKIE, encryptSecret(cookiePayload), {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isHttpsOrigin(origin),
      path: '/api/connections/mcp',
      maxAge: 600,
    });

    const authUrl = new URL(meta.authorizationEndpoint);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('code_challenge', pkce.codeChallenge);
    authUrl.searchParams.set('code_challenge_method', pkce.codeChallengeMethod);
    authUrl.searchParams.set('state', state);
    if (meta.resource) authUrl.searchParams.set('resource', meta.resource);
    if (meta.scopesSupported?.length) authUrl.searchParams.set('scope', meta.scopesSupported.join(' '));

    return c.redirect(authUrl.toString(), 302);
  });

  const handleMcpOAuthCallback = async (c: Context): Promise<Response> => {
    const origin = resolveOrigin(c, ctx);
    const oauthErr = c.req.query('error');
    const encryptedCtx = getCookie(c, MCP_OAUTH_COOKIE);
    deleteCookie(c, MCP_OAUTH_COOKIE, { path: '/api/connections/mcp' });

    if (oauthErr) {
      return redirectWithQuery(origin, { connections: 'mcp-error', reason: oauthErr });
    }

    const code = c.req.query('code')?.trim() ?? '';
    const stateParam = c.req.query('state')?.trim() ?? '';
    const verifiedState = verifyOAuthState<{ nonce: string; userId: string; connectionId: string; exp: number }>(stateParam);

    if (!code || !verifiedState || !encryptedCtx) {
      return redirectWithQuery(origin, { connections: 'mcp-error', reason: 'invalid_state' });
    }

    let oauthCtx: McpOAuthCookiePayload;
    try {
      oauthCtx = decryptSecret<McpOAuthCookiePayload>(encryptedCtx);
    } catch {
      return redirectWithQuery(origin, { connections: 'mcp-error', reason: 'invalid_context' });
    }

    const userId = currentUserId(c);
    if (
      Date.now() > oauthCtx.exp ||
      oauthCtx.nonce !== verifiedState.nonce ||
      oauthCtx.userId !== userId ||
      oauthCtx.connectionId !== verifiedState.connectionId
    ) {
      return redirectWithQuery(origin, { connections: 'mcp-error', reason: 'state_mismatch' });
    }

    try {
      const tokens = await exchangeMcpOAuthCode({
        tokenEndpoint: oauthCtx.tokenEndpoint,
        code,
        redirectUri: oauthCtx.redirectUri,
        codeVerifier: oauthCtx.codeVerifier,
        clientId: oauthCtx.clientId,
        clientSecret: oauthCtx.clientSecret,
        resource: oauthCtx.resource,
        allowLocalhost,
      });

      const payload: ConnectionSecretPayload = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt: tokens.expiresAt,
        clientId: oauthCtx.clientId,
        clientSecret: oauthCtx.clientSecret,
        tokenEndpoint: oauthCtx.tokenEndpoint,
      };

      await ctx.storage.connections.updateConnectionSecret(userId, oauthCtx.connectionId, encryptSecret(payload), {
        authType: 'oauth',
        metadata: {
          ...(tokens.scope ? { scope: tokens.scope } : {}),
          lastError: null,
        },
      });

      return redirectWithQuery(origin, { connections: 'mcp-connected', mcpId: oauthCtx.connectionId });
    } catch (err) {
      return redirectWithQuery(origin, {
        connections: 'mcp-error',
        reason: errorMessage(err).slice(0, 140),
      });
    }
  };

  app.get('/mcp/oauth/callback', handleMcpOAuthCallback);
  app.get('/mcp/:id/oauth/callback', handleMcpOAuthCallback);

  // ---------- Personal API Keys for Muse Remote MCP ----------

  app.post('/api-keys', jsonBodyLimit, async (c) => {
    const body = await readJsonObject(c);
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Agent API Key';
    if (name.length > 80) {
      throw new HTTPException(400, { message: '"name" must be 80 characters or fewer' });
    }

    const userId = currentUserId(c);
    const generated = generateApiKey();
    const record = await ctx.storage.connections.createApiKey({
      id: newId('key'),
      userId,
      name,
      prefix: generated.prefix,
      tokenHash: generated.tokenHash,
    });

    return c.json(
      {
        apiKey: toPublicApiKey(record),
        token: generated.raw,
      },
      201,
    );
  });

  app.delete('/api-keys/:id', async (c) => {
    const userId = currentUserId(c);
    const id = c.req.param('id');
    const revoked = await ctx.storage.connections.revokeApiKey(userId, id);
    if (!revoked) throw new HTTPException(404, { message: `API key "${id}" not found` });
    return c.json({ ok: true });
  });

  return app;
}
