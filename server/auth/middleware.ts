import { timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { getBetterAuthSessionUser, isGoogleSsoConfigured, type MuseAuthUser } from './betterAuth.js';

export type CloudAuthMode = 'none' | 'google-sso' | 'better-auth' | 'passport' | 'token';

export const STUDIO_USER: MuseAuthUser = {
  id: 'studio',
  email: null,
  name: 'Muse Studio',
  source: 'studio',
};

export interface AuthConfig {
  mode: 'fs' | 'cloud';
  cloudAuthMode?: CloudAuthMode | 'open';
  mcpTokens?: string[];
  internalSecret?: string;
  publicBaseUrl?: string;
  verifyApiKey?: (rawToken: string) => Promise<MuseAuthUser | null>;
  resolveSessionUser?: (headers: Headers) => Promise<MuseAuthUser | null>;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isLoopback(value: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(value.includes('://') ? value : `http://${value}`).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Local dev protection: blocks cross-site requests and DNS rebinding when API writes to local disk. */
export const loopbackOnly: MiddlewareHandler = async (c, next) => {
  const origin = c.req.header('origin');
  if (origin && !isLoopback(origin)) throw new HTTPException(403, { message: `Cross-origin request from ${origin} rejected` });
  const host = c.req.header('host');
  if (host && !isLoopback(host)) throw new HTTPException(403, { message: `Host ${host} rejected` });
  await next();
};

export function safeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function configuredMcpTokens(explicit?: string[]): string[] {
  if (explicit) return explicit.filter(Boolean);
  const tokens: string[] = [];
  if (process.env.MUSE_MCP_AUTH_TOKEN?.trim()) tokens.push(process.env.MUSE_MCP_AUTH_TOKEN.trim());
  if (process.env.MUSE_MCP_AUTH_TOKENS?.trim()) {
    for (const t of process.env.MUSE_MCP_AUTH_TOKENS.split(',')) {
      if (t.trim()) tokens.push(t.trim());
    }
  }
  return tokens;
}

export function resolveCloudAuthMode(explicit?: CloudAuthMode | 'open'): CloudAuthMode {
  if (explicit) {
    return explicit === 'open' ? 'none' : explicit;
  }
  const raw = process.env.MUSE_AUTH_MODE?.trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'open') return 'none';
  if (raw === 'google-sso') return 'google-sso';
  if (raw === 'passport') return 'passport';
  if (raw === 'token') return 'token';
  if (raw === 'better-auth') {
    return isGoogleSsoConfigured() ? 'better-auth' : 'none';
  }
  return 'none';
}

function extractBearer(c: Context): string | null {
  const auth = c.req.header('authorization');
  if (!auth) return null;
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m?.[1]?.trim() || null;
}

function userFromBearerHeader(c: Context): MuseAuthUser {
  const forwarded = c.req.header('x-muse-user')?.trim();
  return {
    id: forwarded || 'mcp-agent',
    email: forwarded || 'mcp-agent@internal',
    name: forwarded || 'Internal Agent',
    source: 'bearer',
  };
}

function userFromPassportHeaders(c: Context): MuseAuthUser | null {
  const email = c.req.header('x-vercel-passport-user-email')?.trim() || c.req.header('x-forwarded-email')?.trim();
  const sub = c.req.header('x-vercel-passport-user-id')?.trim() || email;
  if (!email && !sub) return null;
  return {
    id: sub!,
    email: email ?? `${sub}@passport`,
    name: c.req.header('x-vercel-passport-user-name')?.trim() ?? null,
    source: 'passport',
  };
}

function matchesAnyToken(candidate: string, allowed: readonly string[]): boolean {
  return allowed.some((token) => safeTokenEquals(candidate, token));
}

function mcpUnauthorizedResponse(c: Context, cfg: AuthConfig): Response {
  const origin = cfg.publicBaseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
  const resourceMetadata = `${origin}/.well-known/oauth-protected-resource`;
  return new Response(
    JSON.stringify({
      error:
        'Unauthorized MCP request. Supply `Authorization: Bearer <muse_pat_...>` (generate one in Muse Connections > Agent API) or a valid `MUSE_MCP_AUTH_TOKEN`.',
    }),
    {
      status: 401,
      headers: {
        'content-type': 'application/json',
        'www-authenticate': `Bearer resource_metadata="${resourceMetadata}"`,
      },
    },
  );
}

export async function resolveRequestUser(c: Context, cfg: AuthConfig): Promise<MuseAuthUser | null> {
  const bearer = extractBearer(c);
  if (bearer && bearer.startsWith('muse_pat_') && cfg.verifyApiKey) {
    const patUser = await cfg.verifyApiKey(bearer);
    if (patUser) return patUser;
  }

  if (cfg.mode === 'fs') {
    return { id: 'local', email: 'local@localhost', name: 'Local User', source: 'local' };
  }

  const tokens = configuredMcpTokens(cfg.mcpTokens);
  if (bearer && tokens.length > 0 && matchesAnyToken(bearer, tokens)) {
    return userFromBearerHeader(c);
  }

  const authMode = resolveCloudAuthMode(cfg.cloudAuthMode);
  switch (authMode) {
    case 'none':
      return { ...STUDIO_USER };
    case 'token':
      return null;
    case 'passport':
      return userFromPassportHeaders(c);
    case 'google-sso':
    case 'better-auth': {
      const sessionResolver = cfg.resolveSessionUser ?? getBetterAuthSessionUser;
      return sessionResolver(c.req.raw.headers);
    }
    default: {
      const exhaustive: never = authMode;
      throw new Error(`Unhandled cloud auth mode: ${String(exhaustive)}`);
    }
  }
}

/** Protects browser & REST API routes in cloud mode; enforces loopbackOnly in local FS mode. */
export function createApiAuthMiddleware(cfg: AuthConfig): MiddlewareHandler {
  if (cfg.mode === 'fs') {
    return async (c, next) => {
      await loopbackOnly(c, async () => {
        const bearer = extractBearer(c);
        if (bearer && bearer.startsWith('muse_pat_') && cfg.verifyApiKey) {
          const patUser = await cfg.verifyApiKey(bearer);
          if (patUser) {
            c.set('museUser', patUser);
            await next();
            return;
          }
        }
        c.set('museUser', { id: 'local', email: 'local@localhost', name: 'Local User', source: 'local' } satisfies MuseAuthUser);
        await next();
      });
    };
  }

  const PUBLIC_PREFIXES = ['/api/health', '/api/session', '/api/auth', '/api/mcp', '/api/internal'];

  return async (c, next) => {
    const pathname = c.req.path;
    if (PUBLIC_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
      await next();
      return;
    }

    const user = await resolveRequestUser(c, cfg);
    if (!user) {
      throw new HTTPException(401, { message: 'Authentication required. Sign in to Muse Studio or provide a valid Bearer token.' });
    }
    c.set('museUser', user);
    await next();
  };
}

/** Protects POST/GET/DELETE /api/mcp with Personal API Key (`muse_pat_...`), static service token, or active SSO session. */
export function createMcpAuthMiddleware(cfg: AuthConfig): MiddlewareHandler {
  return async (c, next) => {
    const tokens = configuredMcpTokens(cfg.mcpTokens);
    const bearer = extractBearer(c);

    // 1. Static service token (`MUSE_MCP_AUTH_TOKEN`).
    if (bearer && tokens.length > 0 && matchesAnyToken(bearer, tokens)) {
      c.set('museUser', userFromBearerHeader(c));
      await next();
      return;
    }

    // 2. Per-user Personal API Key (`muse_pat_...`).
    if (bearer && bearer.startsWith('muse_pat_')) {
      if (cfg.verifyApiKey) {
        const patUser = await cfg.verifyApiKey(bearer);
        if (patUser) {
          c.set('museUser', patUser);
          await next();
          return;
        }
      }
      // Explicitly supplied invalid/revoked PAT always returns 401.
      return mcpUnauthorizedResponse(c, cfg);
    }

    // 3. In local FS mode without static tokens, allow unauthenticated loopback requests smoothly.
    if (cfg.mode === 'fs' && tokens.length === 0 && !bearer) {
      c.set('museUser', { id: 'local', email: 'local@localhost', name: 'Local User', source: 'local' } satisfies MuseAuthUser);
      await next();
      return;
    }

    // 4. In cloud mode, only honor an active Better Auth / Google SSO session when SSO auth is enabled.
    //    When Studio auth is 'none' (default) or 'token', /api/mcp ALWAYS requires a valid PAT or static token.
    const authMode = resolveCloudAuthMode(cfg.cloudAuthMode);
    if (authMode === 'better-auth' || authMode === 'google-sso') {
      const sessionUser = await (cfg.resolveSessionUser ?? getBetterAuthSessionUser)(c.req.raw.headers);
      if (sessionUser) {
        c.set('museUser', sessionUser);
        await next();
        return;
      }
    }

    return mcpUnauthorizedResponse(c, cfg);
  };
}

/** Protects /api/internal/* callbacks from Vercel Sandbox render workers. */
export function createInternalWorkerAuthMiddleware(explicitSecret?: string): MiddlewareHandler {
  return async (c, next) => {
    const secret = explicitSecret ?? process.env.MUSE_INTERNAL_WORKER_SECRET?.trim();
    if (!secret) {
      throw new HTTPException(503, { message: 'MUSE_INTERNAL_WORKER_SECRET is not configured' });
    }
    const header = c.req.header('x-muse-internal-secret')?.trim() || extractBearer(c) || '';
    if (!header || !safeTokenEquals(header, secret)) {
      throw new HTTPException(401, { message: 'Invalid internal worker secret' });
    }
    await next();
  };
}
