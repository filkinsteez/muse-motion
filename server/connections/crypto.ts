import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const CIPHER_PREFIX = 'v1:';
const IV_BYTES = 12;
const KEY_ENV_FALLBACK = 'muse-local-dev-key';

export function deriveEncryptionKey(secret?: string): Buffer {
  const material =
    secret?.trim() ||
    process.env.MUSE_CONNECTIONS_SECRET?.trim() ||
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    KEY_ENV_FALLBACK;
  return createHash('sha256').update(material).digest();
}

export function encryptSecret(payload: unknown, secret?: string): string {
  const key = deriveEncryptionKey(secret);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${CIPHER_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret<T = Record<string, unknown>>(encoded: string, secret?: string): T {
  if (!encoded || !encoded.startsWith(CIPHER_PREFIX)) {
    throw new Error('Encrypted secret has an unsupported format');
  }
  const rest = encoded.slice(CIPHER_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) {
    throw new Error('Encrypted secret payload is malformed');
  }
  const [ivB64, tagB64, dataB64] = parts as [string, string, string];
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const data = Buffer.from(dataB64, 'base64url');
  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw new Error('Encrypted secret has invalid IV or authentication tag length');
  }
  const key = deriveEncryptionKey(secret);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export function maskSecret(token: string | undefined | null): string | null {
  const trimmed = token?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '••••';
  const prefixLen = trimmed.startsWith('figd_') || trimmed.startsWith('figu_') ? 5 : 4;
  return `${trimmed.slice(0, prefixLen)}••••${trimmed.slice(-4)}`;
}

export function hashApiKey(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

export function generateApiKey(): { raw: string; prefix: string; tokenHash: string } {
  const raw = `muse_pat_${randomBytes(32).toString('base64url')}`;
  return {
    raw,
    prefix: raw.slice(0, 12),
    tokenHash: hashApiKey(raw),
  };
}

export function signOAuthState(payload: Record<string, unknown>, secret?: string): string {
  const key = deriveEncryptionKey(secret);
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', key).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOAuthState<T extends { exp?: number }>(token: string, secret?: string): T | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const key = deriveEncryptionKey(secret);
  const expected = createHmac('sha256', key).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
