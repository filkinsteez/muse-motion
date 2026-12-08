import { promises as fs } from 'node:fs';
import { serve, type ServerType } from '@hono/node-server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseProject } from '../../src/engine/schema';
import { resolveCloudAuthMode } from '../auth/middleware';
import { createApp } from '../routes/index';
import { createCloudStorageAdapter } from '../storage/cloudStore';
import { createFakeCloudBackend } from './cloudStore.test';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'projects/parents-school-pickup.muse.json');

function makeTinyPngBase64(): string {
  const png = new PNG({ width: 16, height: 16 });
  for (let i = 0; i < 16 * 16; i++) {
    png.data[i * 4] = 240;
    png.data[i * 4 + 1] = 244;
    png.data[i * 4 + 2] = 255;
    png.data[i * 4 + 3] = 255;
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}

function parseToolResult(result: Awaited<ReturnType<Client['callTool']>>): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text?: string }>;
  const first = content[0]!;
  expect(first.type).toBe('text');
  return JSON.parse(first.text ?? '') as Record<string, unknown>;
}

describe('Remote Streamable HTTP MCP (/api/mcp) + Cloud Auth', () => {
  let server: ServerType;
  let baseUrl = '';
  const mcpToken = 'muse_test_secret_token_12345';
  const internalSecret = 'internal_worker_secret_98765';
  const backend = createFakeCloudBackend();
  const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });
  const dispatchSpy = vi.fn(async ({ jobId }: { jobId: string }) => ({ workflowRunId: `wf-${jobId}` }));

  beforeAll(async () => {
    const fixtureRaw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    await storage.projects.seedTemplate!(parseProject(fixtureRaw));

    const app = createApp({
      storage,
      cloudAuthMode: 'better-auth',
      mcpTokens: [mcpToken],
      internalSecret,
      publicBaseUrl: 'https://muse-studio.example.vercel.app',
      dispatchCloudRender: dispatchSpy,
      cloudPreviewFrames: async ({ frames }) =>
        frames.map((frame) => ({
          frame,
          url: `https://private.blob.vercel-storage.test/previews/f${frame}.png`,
          base64Png: makeTinyPngBase64().split(',')[1]!,
        })),
    });

    await new Promise<void>((resolve) => {
      server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) => {
        baseUrl = `http://127.0.0.1:${info.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects unauthenticated requests to /api/mcp and /api/projects with 401', async () => {
    const unauthMcp = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauthMcp.status).toBe(401);

    const unauthProjects = await fetch(`${baseUrl}/api/projects`);
    expect(unauthProjects.status).toBe(401);

    const sessionRes = await fetch(`${baseUrl}/api/session`);
    expect(sessionRes.status).toBe(200);
    const session = (await sessionRes.json()) as { mode: string; authRequired: boolean; user: unknown };
    expect(session).toMatchObject({ mode: 'cloud', authRequired: true, user: null });
  });

  it('connects a real StreamableHTTPClientTransport with Bearer auth, clones a template, edits, imports base64, previews frames, and runs async render', async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/api/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${mcpToken}`,
          'X-Muse-User': 'maya@company.com',
        },
      },
    });
    const client = new Client({ name: 'internal-work-agent', version: '1.0.0' });
    await client.connect(transport);

    try {
      // 1. All 14 tools exposed over Streamable HTTP.
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(
        expect.arrayContaining(['muse_list_projects', 'muse_render', 'muse_get_render_status', 'muse_preview_frames']),
      );

      // 2. Direct edit on read-only template is blocked with a clear clone hint.
      const blocked = await client.callTool({
        name: 'muse_set_dialogue',
        arguments: {
          projectId: 'parents-school-pickup',
          conversationId: 'pickup',
          lines: [{ speaker: 'muse-a', text: 'Should fail on template' }],
        },
      });
      expect(blocked.isError).toBe(true);
      expect(parseToolResult(blocked).isTemplate).toBe(true);

      // 3. Clone template with X-Muse-User attribution & hosted Vercel editor URL.
      const created = parseToolResult(
        await client.callTool({
          name: 'muse_create_project',
          arguments: { name: 'Team Promo Cut', fromId: 'parents-school-pickup' },
        }),
      );
      expect(created.id).toBe('team-promo-cut');
      expect(created.ownerId).toBe('maya@company.com');
      expect(created.editorUrl).toBe('https://muse-studio.example.vercel.app/?project=team-promo-cut');

      // 4. Import a PNG via dataUrl into cloud Blob & assign to a phone beat.
      const imported = parseToolResult(
        await client.callTool({
          name: 'muse_import_asset',
          arguments: {
            projectId: 'team-promo-cut',
            base64: makeTinyPngBase64(),
            fileName: 'hero-screen.png',
            kind: 'image',
            assignToBeatId: 'payoff-phone',
          },
        }),
      );
      expect((imported.asset as { path: string }).path).toMatch(/^assets\/images\/hero-screen-/);
      expect(imported.assigned).toMatchObject({ beatId: 'payoff-phone', role: 'screen' });

      // 5. Fast preview frames return both metadata and inline PNG image blocks.
      const preview = await client.callTool({
        name: 'muse_preview_frames',
        arguments: { projectId: 'team-promo-cut', frames: [10, 60], format: '9x16' },
      });
      expect(preview.isError).toBeFalsy();
      const blocks = preview.content as Array<{ type: string; mimeType?: string; data?: string }>;
      expect(blocks.filter((b) => b.type === 'image' && b.mimeType === 'image/png')).toHaveLength(2);

      // 6. Async muse_render returns immediately with jobId & dispatches workflow.
      const renderRes = parseToolResult(
        await client.callTool({
          name: 'muse_render',
          arguments: { projectId: 'team-promo-cut', formats: ['9x16'], locales: ['en-US'] },
        }),
      );
      const jobId = String(renderRes.jobId);
      expect(jobId).toMatch(/^job-/);
      expect(renderRes.status).toBe('queued');
      expect(renderRes.pollWith).toBe('muse_get_render_status');
      expect(dispatchSpy).toHaveBeenCalledTimes(1);

      // 7. Signed Sandbox progress callback updates Neon render_jobs and muse_get_render_status reflects it.
      const cb = await fetch(`${baseUrl}/api/internal/render-progress`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-muse-internal-secret': internalSecret,
        },
        body: JSON.stringify({
          jobId,
          progress: { jobId, phase: 'capturing', frame: 220, totalFrames: 439, format: '9x16', layer: 'combined', locale: 'en-US' },
        }),
      });
      expect(cb.status).toBe(200);

      const status = parseToolResult(
        await client.callTool({
          name: 'muse_get_render_status',
          arguments: { jobId },
        }),
      );
      expect(status.status).toBe('capturing');
      expect(status.percent).toBe(50);

      // 8. muse_open_editor returns deep-linked hosted URL in cloud mode.
      const opened = parseToolResult(
        await client.callTool({
          name: 'muse_open_editor',
          arguments: { projectId: 'team-promo-cut', format: '16x9', locale: 'ja-JP', beatId: 'agents-scene' },
        }),
      );
      expect(opened.mode).toBe('cloud');
      expect(opened.url).toBe('https://muse-studio.example.vercel.app/?project=team-promo-cut&format=16x9&locale=ja-JP&beat=agents-scene');
    } finally {
      await client.close();
      await transport.close();
    }
  });
});

describe('Cloud Auth defaults (open Studio + PAT-gated /api/mcp, no email/password)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults cloud Studio to authMode: "none" with workspace user "studio", while keeping /api/mcp strictly PAT/token-gated and disabling email/password auth', async () => {
    vi.stubEnv('MUSE_AUTH_MODE', '');
    vi.stubEnv('MUSE_MCP_AUTH_TOKEN', '');
    vi.stubEnv('MUSE_MCP_AUTH_TOKENS', '');
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '');

    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });
    const fixtureRaw = JSON.parse(await fs.readFile(FIXTURE_PATH, 'utf8'));
    await storage.projects.seedTemplate!(parseProject(fixtureRaw));

    const app = createApp({
      storage,
      publicBaseUrl: 'https://chattool-alpha.vercel.app',
    });

    // 1. /api/session opens Studio directly with workspace user "studio".
    const sessionRes = await app.request('/api/session');
    expect(sessionRes.status).toBe(200);
    expect(await sessionRes.json()).toEqual({
      mode: 'cloud',
      authMode: 'none',
      authRequired: false,
      user: { id: 'studio', email: null, name: 'Muse Studio', source: 'studio' },
      capabilities: {
        blobUpload: true,
        cloudRender: true,
        reveal: false,
        googleSso: false,
      },
    });

    // 2. Normal Studio UI routes work smoothly without a login gate.
    const projectsRes = await app.request('/api/projects');
    expect(projectsRes.status).toBe(200);
    expect(((await projectsRes.json()) as { projects: unknown[] }).projects).toHaveLength(1);

    const connRes = await app.request('/api/connections');
    expect(connRes.status).toBe(200);

    const figmaRes = await app.request('/api/figma/status');
    expect(figmaRes.status).toBe(200);

    const renderRes = await app.request('/api/render');
    expect(renderRes.status).toBe(200);

    // 3. CRITICAL SECURITY GUARD: /api/mcp stays strictly gated in cloud mode even when Studio auth is "none".
    const unauthPostMcp = await app.request('/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(unauthPostMcp.status).toBe(401);
    expect(unauthPostMcp.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://chattool-alpha.vercel.app/.well-known/oauth-protected-resource"',
    );

    const unauthGetMcp = await app.request('/api/mcp', { headers: { accept: 'application/json' } });
    expect(unauthGetMcp.status).toBe(401);

    // 4. Studio UI can generate a Personal API Key (`muse_pat_...`) under workspace user "studio" to call /api/mcp.
    const keyRes = await app.request('/api/connections/api-keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Eric Agent Key' }),
    });
    expect(keyRes.status).toBe(201);
    const { apiKey, token } = (await keyRes.json()) as { apiKey: { id: string }; token: string };
    expect(token.startsWith('muse_pat_')).toBe(true);

    const authedMcp = await app.request('/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(authedMcp.status).toBe(200);

    // Revoking the key immediately blocks /api/mcp again.
    const revokeRes = await app.request(`/api/connections/api-keys/${apiKey.id}`, { method: 'DELETE' });
    expect(revokeRes.status).toBe(200);
    const afterRevokeMcp = await app.request('/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }),
    });
    expect(afterRevokeMcp.status).toBe(401);

    // 5. Email/password auth endpoints are hard-disabled (never invocable).
    const signInEmail = await app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'eric@company.com', password: 'never-allowed' }),
    });
    expect(signInEmail.status).toBe(403);

    const signUpEmail = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Eric', email: 'eric@company.com', password: 'never-allowed' }),
    });
    expect(signUpEmail.status).toBe(403);
  });

  it('resolves MUSE_AUTH_MODE cleanly: better-auth without Google SSO falls back to "none", google-sso and token require auth', async () => {
    vi.stubEnv('MUSE_AUTH_MODE', 'better-auth');
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', '');
    expect(resolveCloudAuthMode()).toBe('none');

    vi.stubEnv('MUSE_AUTH_MODE', 'none');
    expect(resolveCloudAuthMode()).toBe('none');

    vi.stubEnv('MUSE_AUTH_MODE', 'open');
    expect(resolveCloudAuthMode()).toBe('none');

    vi.stubEnv('MUSE_AUTH_MODE', 'google-sso');
    vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client-id');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-client-secret');
    expect(resolveCloudAuthMode()).toBe('google-sso');

    const backend = createFakeCloudBackend();
    const storage = createCloudStorageAdapter({ repoRoot: REPO_ROOT, sql: backend.sql, blob: backend.blob });
    const ssoApp = createApp({ storage, resolveSessionUser: async () => null });
    const ssoSession = await (await ssoApp.request('/api/session')).json();
    expect(ssoSession).toMatchObject({
      mode: 'cloud',
      authMode: 'google-sso',
      authRequired: true,
      user: null,
      capabilities: { googleSso: true },
    });
    expect((await ssoApp.request('/api/projects')).status).toBe(401);
    expect((await ssoApp.request('/api/auth/sign-in/email', { method: 'POST' })).status).toBe(403);

    vi.stubEnv('MUSE_AUTH_MODE', 'token');
    expect(resolveCloudAuthMode()).toBe('token');
    const tokenApp = createApp({ storage, mcpTokens: ['secret-service-token'] });
    expect((await tokenApp.request('/api/projects')).status).toBe(401);
    expect(
      (await tokenApp.request('/api/projects', { headers: { authorization: 'Bearer secret-service-token' } })).status,
    ).toBe(200);
  });
});
