import { promises as dns } from 'node:dns';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { registerMuseTools } from '../../mcp/tools';
import { parseProject } from '../../src/engine/schema';
import {
  decryptSecret,
  encryptSecret,
  generateApiKey,
  hashApiKey,
  maskSecret,
  signOAuthState,
  verifyOAuthState,
} from '../connections/crypto';
import { resolveFigmaTokenForUser } from '../connections/figmaAuth';
import { parseMcpResponseText, testMcpConnection } from '../connections/mcpClient';
import { assertSafeUrlSyntax, safeFetch, validateExternalUrl } from '../connections/urlGuard';
import { createApp } from '../routes/index';
import { createCloudStorageAdapter } from '../storage/cloudStore';
import { createFakeCloudBackend } from './cloudStore.test';
import { jsonInit, makeTempRoot, removeTempRoot, renderNotExpected } from './helpers';

vi.mock('../render/renderJob', () => ({ runRenderJob: vi.fn() }));

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'projects/parents-school-pickup.muse.json');

function makeSolidPng(width = 16, height = 16, rgb: [number, number, number] = [230, 236, 255]): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) {
    png.data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  }
  return PNG.sync.write(png);
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('AES-256-GCM crypto & OAuth state signing', () => {
  it('encrypts, decrypts, and rejects tampered ciphertext, auth tags, IVs, or wrong keys', () => {
    const payload = { accessToken: 'figd_super_secret_token_9999', refreshToken: 'ref_abc123', expiresAt: 1999999999000 };
    const encrypted = encryptSecret(payload, 'unit-test-secret');
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(encrypted).not.toContain('figd_super_secret');

    expect(decryptSecret(encrypted, 'unit-test-secret')).toEqual(payload);

    // Wrong key fails authentication
    expect(() => decryptSecret(encrypted, 'different-secret')).toThrow();

    // Tampering with ciphertext fails GCM auth tag check
    const [prefix, iv, tag, data] = encrypted.split(':') as [string, string, string, string];
    const flippedData = (data[0] === 'A' ? 'B' : 'A') + data.slice(1);
    expect(() => decryptSecret(`${prefix}:${iv}:${tag}:${flippedData}`, 'unit-test-secret')).toThrow();

    // Tampering with auth tag fails
    const flippedTag = (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1);
    expect(() => decryptSecret(`${prefix}:${iv}:${flippedTag}:${data}`, 'unit-test-secret')).toThrow();

    // Malformed prefix fails
    expect(() => decryptSecret('v2:abc:def:ghi', 'unit-test-secret')).toThrow();
  });

  it('masks secrets cleanly and signs/verifies OAuth state with expiry', () => {
    expect(maskSecret('figd_abcdef1234561a2b')).toBe('figd_••••1a2b');
    expect(maskSecret('sk_live_9876543210abcd')).toBe('sk_l••••abcd');
    expect(maskSecret('short')).toBe('••••');
    expect(maskSecret('')).toBeNull();

    const state = signOAuthState({ nonce: 'n1', userId: 'u1', exp: Date.now() + 60_000 }, 'state-key');
    expect(verifyOAuthState(state, 'state-key')).toMatchObject({ nonce: 'n1', userId: 'u1' });
    expect(verifyOAuthState(state + 'x', 'state-key')).toBeNull();
    expect(verifyOAuthState(state, 'other-key')).toBeNull();

    const expired = signOAuthState({ nonce: 'n2', exp: Date.now() - 1000 }, 'state-key');
    expect(verifyOAuthState(expired, 'state-key')).toBeNull();
  });

  it('generates prefixed Personal API Keys with deterministic SHA-256 hashes', () => {
    const key = generateApiKey();
    expect(key.raw.startsWith('muse_pat_')).toBe(true);
    expect(key.prefix).toBe(key.raw.slice(0, 12));
    expect(key.tokenHash).toBe(hashApiKey(key.raw));
    expect(key.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('Personal API Keys & Cloud /api/mcp auth + discovery', () => {
  it('gates /api/mcp with 401 + WWW-Authenticate in cloud mode, accepts valid muse_pat_ keys, updates lastUsedAt, and rejects revoked keys', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });
    const fixtureRaw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    await storage.projects.seedTemplate!(parseProject(fixtureRaw));

    const authedUser = { id: 'user-eric', email: 'eric@muse.dev', name: 'Eric', source: 'better-auth' as const };
    const app = createApp({
      storage,
      cloudAuthMode: 'better-auth',
      publicBaseUrl: 'https://chattool-alpha.vercel.app',
      resolveSessionUser: async (headers) => (headers.get('x-test-session') === 'valid' ? authedUser : null),
      runRender: renderNotExpected,
    });

    // 1. Discovery endpoint is public and points at /api/mcp.
    const wellKnown = await app.request('/.well-known/oauth-protected-resource');
    expect(wellKnown.status).toBe(200);
    expect(await wellKnown.json()).toMatchObject({
      resource: 'https://chattool-alpha.vercel.app/api/mcp',
      bearer_methods_supported: ['header'],
    });

    // 2. Unauthenticated /api/mcp returns 401 with RFC 9728 WWW-Authenticate header.
    const unauth = await app.request('/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://chattool-alpha.vercel.app/.well-known/oauth-protected-resource"',
    );

    // 3. Create Personal API Key as authenticated browser user.
    const createRes = await app.request('/api/connections/api-keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-session': 'valid' },
      body: JSON.stringify({ name: 'Internal Chat Agent' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { apiKey: { id: string; prefix: string; name: string }; token: string };
    expect(created.token.startsWith('muse_pat_')).toBe(true);
    expect(created.apiKey.prefix).toBe(created.token.slice(0, 12));

    // Overview never leaks raw token or hash.
    const overviewRes = await app.request('/api/connections', { headers: { 'x-test-session': 'valid' } });
    expect(overviewRes.status).toBe(200);
    const overviewText = await overviewRes.text();
    expect(overviewText).not.toContain(created.token);
    expect(overviewText).not.toContain(hashApiKey(created.token));

    // 4. Valid PAT authenticates POST /api/mcp for initialize, tools/list, and tools/call.
    const initRes = await app.request('/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'chat-agent', version: '1.0' } },
      }),
    });
    expect(initRes.status).toBe(200);
    const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
    expect(initJson.result.serverInfo.name).toBe('muse-studio');

    const listRes = await app.request('/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((t) => t.name)).toContain('muse_import_asset_from_url');

    const callRes = await app.request('/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'muse_list_projects', arguments: {} },
      }),
    });
    expect(callRes.status).toBe(200);
    const callJson = (await callRes.json()) as { result: { content: Array<{ text: string }> } };
    expect(JSON.parse(callJson.result.content[0]!.text).count).toBe(1);

    // GET /api/mcp metadata & SSE 405 & DELETE 204
    const getMeta = await app.request('/api/mcp', {
      method: 'GET',
      headers: { authorization: `Bearer ${created.token}`, accept: 'application/json' },
    });
    expect(getMeta.status).toBe(200);
    expect(await getMeta.json()).toMatchObject({ name: 'muse-studio', transport: 'streamable-http' });

    const getSse = await app.request('/api/mcp', {
      method: 'GET',
      headers: { authorization: `Bearer ${created.token}`, accept: 'text/event-stream' },
    });
    expect(getSse.status).toBe(405);

    const delRes = await app.request('/api/mcp', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${created.token}` },
    });
    expect(delRes.status).toBe(204);

    // Verify lastUsedAt was recorded
    const afterOverview = (await (
      await app.request('/api/connections', { headers: { 'x-test-session': 'valid' } })
    ).json()) as { apiKeys: Array<{ id: string; lastUsedAt: string | null }> };
    expect(afterOverview.apiKeys[0]?.lastUsedAt).toBeTruthy();

    // 5. Revoking key immediately blocks further /api/mcp calls.
    const revokeRes = await app.request(`/api/connections/api-keys/${created.apiKey.id}`, {
      method: 'DELETE',
      headers: { 'x-test-session': 'valid' },
    });
    expect(revokeRes.status).toBe(200);

    const postRevoke = await app.request('/api/mcp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${created.token}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} }),
    });
    expect(postRevoke.status).toBe(401);
  });
});

describe('Per-user Figma Connect (priority over env, PAT validation, OAuth refresh)', () => {
  let root: string;
  let app: ReturnType<typeof createApp>;
  const seenTokens: Array<{ url: string; xFigma: string | null; auth: string | null }> = [];
  const samplePng = makeSolidPng(16, 16, [245, 246, 250]);

  beforeEach(async () => {
    root = await makeTempRoot();
    seenTokens.length = 0;
    vi.stubEnv('FIGMA_TOKEN', '');
    await fs.writeFile(path.join(root, '.env.local'), 'FIGMA_TOKEN=env_fallback_token_9999\n');

    const fakeFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const headers = new Headers(init?.headers);
      const xFigma = headers.get('X-Figma-Token');
      const auth = headers.get('Authorization');
      seenTokens.push({ url, xFigma, auth });

      if (url === 'https://api.figma.com/v1/me') {
        if (xFigma === 'figd_bad_token') {
          return jsonResponse({ status: 403, err: 'Invalid token' }, 403);
        }
        if (xFigma === 'figd_user_secret_1a2b') {
          return jsonResponse({ id: 'u1', handle: 'Eric Designer', email: 'eric@muse.dev' });
        }
        return jsonResponse({ status: 403, err: 'Unauthorized' }, 403);
      }
      if (url === 'https://api.figma.com/v1/oauth/token') {
        return jsonResponse({
          access_token: 'figu_refreshed_token_5555',
          refresh_token: 'figr_next_refresh',
          expires_in: 7200,
        });
      }
      if (url.startsWith('https://api.figma.com/v1/files/')) {
        return jsonResponse({
          version: '123',
          lastModified: '2026-12-01T00:00:00Z',
          nodes: { '1:2': { document: { id: '1:2', name: 'Hero Mock', type: 'FRAME' } } },
        });
      }
      if (url.startsWith('https://api.figma.com/v1/images/')) {
        return jsonResponse({ err: null, images: { '1:2': 'https://figma-cdn.example.com/mock.png' } });
      }
      if (url === 'https://figma-cdn.example.com/mock.png') {
        return new Response(new Uint8Array(samplePng), { headers: { 'content-type': 'image/png' } });
      }
      return new Response('unexpected', { status: 500 });
    });

    vi.stubGlobal('fetch', fakeFetch);
    app = createApp({ repoRoot: root, runRender: renderNotExpected });
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await removeTempRoot(root);
  });

  it('validates PAT via /v1/me, stores encrypted without plaintext on disk, prioritizes user token over env FIGMA_TOKEN, and falls back on disconnect', async () => {
    // Starts with env fallback.
    const statusEnv = await (await app.request('/api/figma/status')).json();
    expect(statusEnv).toMatchObject({ connected: true, tokenConfigured: true, source: 'env' });

    // Rejects invalid PAT cleanly.
    const badRes = await app.request('/api/connections/figma/token', jsonInit('POST', { token: 'figd_bad_token' }));
    expect(badRes.status).toBe(400);

    // Accepts valid PAT, stores encrypted on disk, masks preview in API response.
    const okRes = await app.request('/api/connections/figma/token', jsonInit('POST', { token: 'figd_user_secret_1a2b' }));
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as { connection: { secretPreview: string; metadata: { accountHandle: string } } };
    expect(okJson.connection.secretPreview).toBe('figd_••••1a2b');
    expect(okJson.connection.metadata.accountHandle).toBe('Eric Designer');

    // Disk file must NOT contain plaintext token!
    const rawDisk = await fs.readFile(path.join(root, '.muse-connections.json'), 'utf8');
    expect(rawDisk).not.toContain('figd_user_secret_1a2b');
    expect(rawDisk).toContain('"v1:');

    // Status now reports user PAT + account.
    const statusPat = await (await app.request('/api/figma/status')).json();
    expect(statusPat).toMatchObject({
      connected: true,
      source: 'pat',
      account: { handle: 'Eric Designer', email: 'eric@muse.dev' },
    });

    // Import uses user's PAT over env fallback.
    const imp = await app.request(
      '/api/figma/import',
      jsonInit('POST', { url: 'https://www.figma.com/design/ABC12345/Mock?node-id=1-2' }),
    );
    expect(imp.status).toBe(201);
    const nodesCall = seenTokens.find((c) => c.url.includes('/v1/files/'));
    expect(nodesCall?.xFigma).toBe('figd_user_secret_1a2b');

    // Disconnect falls back cleanly to env token.
    const del = await app.request('/api/connections/figma', { method: 'DELETE' });
    expect(del.status).toBe(200);
    const statusAfter = await (await app.request('/api/figma/status')).json();
    expect(statusAfter).toMatchObject({ connected: true, source: 'env' });
  });

  it('auto-refreshes an expiring Figma OAuth token and uses Bearer auth', async () => {
    vi.stubEnv('FIGMA_CLIENT_ID', 'cid');
    vi.stubEnv('FIGMA_CLIENT_SECRET', 'csec');
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: root, sql: backend.sql, blob: backend.blob });

    await storage.connections.upsertConnection({
      id: 'conn-figma-oauth',
      userId: 'user-1',
      kind: 'figma',
      name: 'Figma (Eric)',
      serverUrl: 'https://api.figma.com/v1',
      authType: 'oauth',
      headerName: 'Authorization',
      encryptedSecret: encryptSecret({
        accessToken: 'figu_old_expiring',
        refreshToken: 'figr_old_refresh',
        expiresAt: Date.now() + 60_000, // expires in 1 min (< 5 min threshold)
      }),
      metadata: { accountHandle: 'Eric' },
    });

    const resolved = await resolveFigmaTokenForUser({ userId: 'user-1', storage });
    expect(resolved).toMatchObject({
      token: 'figu_refreshed_token_5555',
      authMode: 'oauth',
      source: 'oauth',
    });
  });
});

describe('BYO Remote MCP Client (JSON + SSE) & SSRF URL guard + muse_import_asset_from_url', () => {
  it('parses both application/json and text/event-stream SSE MCP responses', () => {
    const jsonRpc = parseMcpResponseText(
      JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools: [{ name: 'generate_video' }] } }),
      'application/json',
      2,
    );
    expect(jsonRpc.result).toEqual({ tools: [{ name: 'generate_video' }] });

    const sseBody = [
      'event: message',
      'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
      '',
      'event: message',
      'data: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"get_design_context","description":"Read Figma frame"}]}}',
      '',
    ].join('\n');

    const sseRpc = parseMcpResponseText(sseBody, 'text/event-stream; charset=utf-8', 2);
    expect(sseRpc.id).toBe(2);
    expect(sseRpc.result).toEqual({
      tools: [{ name: 'get_design_context', description: 'Read Figma frame' }],
    });
  });

  it('connects to SSE and JSON remote MCP servers, persists discovered tools, and proxies tools/call', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });

    const fakeFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const reqBody = JSON.parse(String(init?.body ?? '{}')) as { id?: number; method?: string; params?: Record<string, unknown> };
      const auth = new Headers(init?.headers).get('Authorization');
      if (auth !== 'Bearer hf_secret_token_7788') {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }
      if (reqBody.method === 'initialize') {
        const sse = `event: message\ndata: ${JSON.stringify({
          jsonrpc: '2.0',
          id: reqBody.id,
          result: { protocolVersion: '2025-03-26', serverInfo: { name: 'higgsfield-mcp', version: '1.2.0' } },
        })}\n\n`;
        return new Response(sse, {
          status: 200,
          headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'sess-42' },
        });
      }
      if (reqBody.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (reqBody.method === 'tools/list') {
        const sse = `event: message\ndata: ${JSON.stringify({
          jsonrpc: '2.0',
          id: reqBody.id,
          result: {
            tools: [
              { name: 'generate_video', description: 'Generate video clip from prompt' },
              { name: 'generate_image', description: 'Generate still image' },
            ],
          },
        })}\n\n`;
        return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      if (reqBody.method === 'tools/call') {
        return jsonResponse({
          jsonrpc: '2.0',
          id: reqBody.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ echoed: reqBody.params }) }] },
        });
      }
      return jsonResponse({ error: 'Unknown method' }, 400);
    });

    vi.stubGlobal('fetch', fakeFetch);
    const dnsSpy = vi.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34', family: 4 }] as never);
    try {
      // Direct client test
      const tested = await testMcpConnection(
        { serverUrl: 'https://mcp.higgsfield.ai/mcp', authType: 'bearer', headerName: null },
        { accessToken: 'hf_secret_token_7788' },
        { fetchImpl: fakeFetch, resolveDns: false },
      );
      expect(tested.ok).toBe(true);
      expect(tested.serverInfo?.name).toBe('higgsfield-mcp');
      expect(tested.tools.map((t) => t.name)).toEqual(['generate_video', 'generate_image']);

      // Full route flow in cloud mode (rejects http://localhost, accepts https://, persists tools, proxies call)
      const authedUser = { id: 'user-eric', email: 'eric@muse.dev', name: 'Eric', source: 'better-auth' as const };
      const app = createApp({
        storage,
        cloudAuthMode: 'better-auth',
        resolveSessionUser: async () => authedUser,
        runRender: renderNotExpected,
      });

      const badUrl = await app.request(
        '/api/connections/mcp',
        jsonInit('POST', { name: 'Bad', serverUrl: 'http://127.0.0.1:9999/mcp', authType: 'none' }),
      );
      expect(badUrl.status).toBe(400);

      const addedRes = await app.request(
        '/api/connections/mcp',
        jsonInit('POST', {
          name: 'Higgsfield',
          serverUrl: 'https://mcp.higgsfield.ai/mcp',
          authType: 'bearer',
          token: 'hf_secret_token_7788',
          preset: 'higgsfield',
        }),
      );
      expect(addedRes.status).toBe(201);
      const { connection } = (await addedRes.json()) as { connection: { id: string; secretPreview: string } };
      expect(connection.secretPreview).toBe('hf_s••••7788');

      // Test route persists discovered tools from SSE stream
      const testRes = await app.request(`/api/connections/mcp/${connection.id}/test`, { method: 'POST' });
      expect(testRes.status).toBe(200);
      const testJson = (await testRes.json()) as { ok: boolean; tools: Array<{ name: string }> };
      expect(testJson.ok).toBe(true);
      expect(testJson.tools.map((t) => t.name)).toEqual(['generate_video', 'generate_image']);

      // Proxy tools/call route invokes authenticated MCP tool server-side
      const callRes = await app.request(
        `/api/connections/mcp/${connection.id}/call`,
        jsonInit('POST', { toolName: 'generate_video', arguments: { prompt: 'A sunny park' } }),
      );
      expect(callRes.status).toBe(200);
      const callJson = (await callRes.json()) as { ok: boolean; result: { content: Array<{ text: string }> } };
      expect(callJson.ok).toBe(true);
      expect(JSON.parse(callJson.result.content[0]!.text).echoed).toEqual({
        name: 'generate_video',
        arguments: { prompt: 'A sunny park' },
      });

      const delRes = await app.request(`/api/connections/mcp/${connection.id}`, { method: 'DELETE' });
      expect(delRes.status).toBe(200);
    } finally {
      dnsSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('blocks SSRF URLs (localhost, RFC1918, link-local, metadata, IPv6 loopback, DNS rebinding, unsafe redirects)', async () => {
    const blocked = [
      'http://localhost:8787/secret',
      'https://localhost/secret',
      'http://127.0.0.1/admin',
      'https://127.0.0.1/admin',
      'https://10.0.0.5/internal',
      'https://172.16.10.1/internal',
      'https://192.168.1.1/router',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::1]/loopback',
      'https://[::ffff:127.0.0.1]/mapped',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://2130706433/obfuscated',
      'file:///etc/passwd',
      'https://user:pass@cdn.example.com/a.png',
    ];

    for (const bad of blocked) {
      expect(() => assertSafeUrlSyntax(bad, { allowLocalhost: false, allowHttp: false }), `Expected ${bad} to be rejected`).toThrow();
    }

    // DNS rebinding protection: public hostname resolving to private RFC1918 IP is blocked.
    await expect(
      validateExternalUrl('https://evil-rebind.example.com/image.png', {
        allowLocalhost: false,
        resolveDns: true,
        dnsLookup: async () => [{ address: '10.20.30.40' }],
      }),
    ).rejects.toThrow(/private or loopback/i);

    // Unsafe redirect target (public HTTPS -> private 127.0.0.1) is blocked.
    const redirectFetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8787/api/connections' } }));
    await expect(
      safeFetch('https://cdn.example.com/start.png', {
        fetchImpl: redirectFetch,
        guard: { allowLocalhost: false, allowHttp: false, resolveDns: false },
      }),
    ).rejects.toThrow();
  });

  it('imports a remote HTTPS PNG via muse_import_asset_from_url in cloud mode and rejects private SSRF URLs', async () => {
    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });
    const fixtureRaw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    await storage.projects.seedTemplate!(parseProject(fixtureRaw));
    const cloned = await storage.projects.create({ name: 'Agent Media Cut', fromId: 'parents-school-pickup', ownerId: 'user-eric' });

    const pngBytes = makeSolidPng(32, 32, [34, 68, 220]);
    const fakeFetch = vi.fn(async () => new Response(new Uint8Array(pngBytes), { status: 200, headers: { 'content-type': 'image/png' } }));

    const server = new McpServer({ name: 'test', version: '1.0.0' }, { capabilities: { tools: {} } });
    registerMuseTools(server, { storage, actor: 'eric@muse.dev', userId: 'user-eric', fetchImpl: fakeFetch });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'agent', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      // 1. SSRF URL is blocked cleanly with isError: true and zero fetch calls.
      const ssrf = await client.callTool({
        name: 'muse_import_asset_from_url',
        arguments: {
          projectId: cloned.id,
          url: 'https://169.254.169.254/latest/meta-data/',
          kind: 'screen',
        },
      });
      expect(ssrf.isError).toBe(true);
      expect(fakeFetch).not.toHaveBeenCalled();

      // 2. Valid remote HTTPS PNG imports into cloud Blob, registers on project.assets, and attaches to beatId.
      const okRes = await client.callTool({
        name: 'muse_import_asset_from_url',
        arguments: {
          projectId: cloned.id,
          url: 'https://cdn.higgsfield.example/render-output.png',
          kind: 'screen',
          filename: 'higgsfield-mockup.png',
          beatId: 'payoff-phone',
        },
      });
      expect(okRes.isError).toBeFalsy();
      const body = JSON.parse((okRes.content as Array<{ text: string }>)[0]!.text) as {
        asset: { id: string; path: string; width: number; height: number };
        assigned: { beatId: string; role: string };
      };
      expect(body.asset.path).toMatch(/^assets\/images\/higgsfield-mockup-/);
      expect(body.asset.width).toBe(32);
      expect(body.asset.height).toBe(32);
      expect(body.assigned).toEqual({ beatId: 'payoff-phone', role: 'screen' });
      expect(backend.blobs.has(body.asset.path)).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
