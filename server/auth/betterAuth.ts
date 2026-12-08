import { Pool } from 'pg';
import { betterAuth } from 'better-auth';

export interface MuseAuthUser {
  id: string;
  email: string | null;
  name?: string | null;
  source: 'better-auth' | 'passport' | 'bearer' | 'studio' | 'local';
}

export function isGoogleSsoConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

function parseAllowedDomains(raw = process.env.MUSE_ALLOWED_EMAIL_DOMAINS): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

export function isEmailDomainAllowed(email: string, domains = parseAllowedDomains()): boolean {
  if (domains.length === 0) return true;
  const at = email.lastIndexOf('@');
  if (at < 0) return false;
  const domain = email.slice(at + 1).toLowerCase();
  return domains.includes(domain);
}

type BetterAuthInstance = ReturnType<typeof createBetterAuthInstance>;

function createBetterAuthInstance() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to initialize Better Auth');
  }

  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  const baseURL =
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.PUBLIC_BASE_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined);
  const allowedDomains = parseAllowedDomains();
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

  return betterAuth({
    database: new Pool({ connectionString: databaseUrl }),
    ...(secret ? { secret } : {}),
    ...(baseURL ? { baseURL } : {}),
    emailAndPassword: {
      enabled: false,
    },
    ...(googleClientId && googleClientSecret
      ? {
          socialProviders: {
            google: {
              clientId: googleClientId,
              clientSecret: googleClientSecret,
            },
          },
        }
      : {}),
    session: {
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    databaseHooks:
      allowedDomains.length > 0
        ? {
            user: {
              create: {
                before: async (user) => {
                  if (!isEmailDomainAllowed(user.email, allowedDomains)) {
                    throw new Error(`Sign-up is restricted to company domains: ${allowedDomains.join(', ')}`);
                  }
                  return { data: user };
                },
              },
            },
          }
        : undefined,
  });
}

let cachedAuth: BetterAuthInstance | null = null;

/** Lazy-initialized Better Auth singleton (build-time safe when DATABASE_URL is absent). */
export function getBetterAuth(): BetterAuthInstance | null {
  if (!process.env.DATABASE_URL?.trim()) return null;
  if (!cachedAuth) {
    cachedAuth = createBetterAuthInstance();
  }
  return cachedAuth;
}

export async function getBetterAuthSessionUser(headers: Headers): Promise<MuseAuthUser | null> {
  const auth = getBetterAuth();
  if (!auth) return null;
  try {
    const session = await auth.api.getSession({ headers });
    if (!session?.user) return null;
    return {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name ?? null,
      source: 'better-auth',
    };
  } catch {
    return null;
  }
}
