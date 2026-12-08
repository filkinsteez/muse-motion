import { promises as dns } from 'node:dns';
import net from 'node:net';
import { HTTPException } from 'hono/http-exception';

export interface UrlGuardOptions {
  /** Allow loopback hosts (localhost, 127.0.0.1, [::1]) — ONLY in local FS mode. */
  allowLocalhost?: boolean;
  /** Allow plain http:// — when true without allowLocalhost, allows http to public hosts; when allowLocalhost is true and allowHttp is false, allows http ONLY to loopback. */
  allowHttp?: boolean;
  /** Perform DNS lookup and reject if any A/AAAA record resolves to a private/loopback IP. */
  resolveDns?: boolean;
  /** Injectable DNS resolver for deterministic testing. */
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string }>>;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
]);

function normalizeHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.+$/, '');
}

export function isLoopbackHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (host === 'localhost' || host === '::1' || host === '0:0:0:0:0:0:0:1') return true;
  if (host.endsWith('.localhost')) return true;
  if (/^127\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)$/.test(host)) {
    return true;
  }
  return false;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value;
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return false;
  const a = (n >>> 24) & 0xff;
  const b = (n >>> 16) & 0xff;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT / Tailscale)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (a === 192 && b === 0 && ((n >>> 8) & 0xff) === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && ((n >>> 8) & 0xff) === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateOrLoopbackIp(rawIp: string): boolean {
  const ip = normalizeHost(rawIp).split('%')[0]!;
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    // IPv4-mapped IPv6 addresses: ::ffff:a.b.c.d or ::ffff:XXXX:XXXX
    const mappedDotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mappedDotted) return isPrivateIpv4(mappedDotted[1]!);
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1]!, 16);
      const lo = parseInt(mappedHex[2]!, 16);
      return isPrivateIpv4(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
    }
    const firstHextet = ip.split(':')[0] || '0';
    const first = parseInt(firstHextet, 16);
    if (!Number.isNaN(first)) {
      if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
      if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    }
    return false;
  }
  return false;
}

/** Rejects octal/hex/integer IP obfuscations like http://2130706433 or http://0x7f000001. */
function isObfuscatedNumericHost(host: string): boolean {
  if (/^\d+$/.test(host)) return true;
  if (/^0x[0-9a-f]+$/i.test(host)) return true;
  const labels = host.split('.');
  if (labels.length >= 2 && labels.every((l) => /^(?:0x[0-9a-f]+|\d+)$/i.test(l))) {
    // Only valid standard dotted IPv4 passes net.isIP; anything else like 0177.0.0.1 is obfuscated.
    return net.isIP(host) !== 4;
  }
  return false;
}

export function assertSafeUrlSyntax(raw: string, opts: UrlGuardOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HTTPException(400, { message: `Invalid URL: "${raw}"` });
  }

  if (url.username || url.password) {
    throw new HTTPException(400, { message: 'URLs must not embed credentials' });
  }

  const host = normalizeHost(url.hostname);
  if (!host) {
    throw new HTTPException(400, { message: 'URL is missing a hostname' });
  }

  const loopback = isLoopbackHost(host);

  if (url.protocol === 'https:') {
    // Allowed unless host is blocked below.
  } else if (url.protocol === 'http:') {
    const httpOk = Boolean(opts.allowHttp) || (Boolean(opts.allowLocalhost) && loopback);
    if (!httpOk) {
      throw new HTTPException(400, {
        message: opts.allowLocalhost
          ? 'URL must use https:// (plain http:// is only allowed for localhost in local mode)'
          : 'URL must use https://',
      });
    }
  } else {
    throw new HTTPException(400, { message: `Unsupported URL protocol "${url.protocol}"` });
  }

  if (isObfuscatedNumericHost(host)) {
    throw new HTTPException(400, { message: `Blocked URL hostname "${host}"` });
  }

  if (loopback) {
    if (!opts.allowLocalhost) {
      throw new HTTPException(400, { message: `Loopback URL "${host}" is not allowed` });
    }
    return url;
  }

  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new HTTPException(400, { message: `Private/internal hostname "${host}" is not allowed` });
  }

  if (net.isIP(host) !== 0 && isPrivateOrLoopbackIp(host)) {
    throw new HTTPException(400, { message: `Private or link-local IP "${host}" is not allowed` });
  }

  return url;
}

export async function validateExternalUrl(raw: string, opts: UrlGuardOptions = {}): Promise<URL> {
  const url = assertSafeUrlSyntax(raw, opts);
  const host = normalizeHost(url.hostname);
  if (isLoopbackHost(host) && opts.allowLocalhost) return url;
  if (net.isIP(host) !== 0) return url;

  if (opts.resolveDns) {
    const lookup =
      opts.dnsLookup ??
      ((hostname: string) => dns.lookup(hostname, { all: true }));
    let records: Array<{ address: string }>;
    try {
      records = await lookup(host);
    } catch {
      throw new HTTPException(400, { message: `Could not resolve hostname "${host}"` });
    }
    if (records.length === 0) {
      throw new HTTPException(400, { message: `Hostname "${host}" resolved to no addresses` });
    }
    for (const rec of records) {
      if (isPrivateOrLoopbackIp(rec.address)) {
        throw new HTTPException(400, {
          message: `Hostname "${host}" resolves to a private or loopback IP address and is blocked`,
        });
      }
    }
  }

  return url;
}

export async function readResponseWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const contentLength = res.headers.get('content-length');
  if (contentLength) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new HTTPException(413, {
        message: `Remote response (${Math.round(declared / (1024 * 1024))} MB) exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit`,
      });
    }
  }

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new HTTPException(413, { message: `Remote response exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit` });
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new HTTPException(413, {
          message: `Remote response exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit`,
        });
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/**
 * Fetch helper that validates the initial URL and every redirect hop against SSRF rules.
 */
export async function safeFetch(
  rawUrl: string,
  init: RequestInit & { guard?: UrlGuardOptions; fetchImpl?: typeof fetch; maxRedirects?: number } = {},
): Promise<{ response: Response; finalUrl: URL }> {
  const { guard = {}, fetchImpl = fetch, maxRedirects = 5, ...fetchInit } = init;
  let currentUrl = await validateExternalUrl(rawUrl, guard);

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetchImpl(currentUrl.toString(), {
      ...fetchInit,
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { response: res, finalUrl: currentUrl };
      if (hop === maxRedirects) {
        throw new HTTPException(502, { message: 'Too many redirects while fetching remote URL' });
      }
      await res.body?.cancel().catch(() => undefined);
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await validateExternalUrl(nextRaw, guard);
      continue;
    }
    return { response: res, finalUrl: currentUrl };
  }

  throw new HTTPException(502, { message: 'Too many redirects while fetching remote URL' });
}
