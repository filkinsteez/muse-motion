import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../routes/index';
import { jsonInit, makeTempRoot, removeTempRoot, renderNotExpected } from './helpers';

vi.mock('../render/renderJob', () => ({ runRenderJob: vi.fn() }));

const FILE_KEY = 'TKGDKdTAx6urxoYiBvgiIV';
const LINK = `https://www.figma.com/design/${FILE_KEY}/Untitled?node-id=0-106&t=abc-1`;
const RENDER_HOST = 'https://figma-renders.example.com';

function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) png.data.set([r, g, b, 255], i * 4);
  return PNG.sync.write(png);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Stands in for api.figma.com and its pre-signed render URLs. */
class FakeFigma {
  version = '1001';
  nodeName = 'Conversation History';
  failWith: number | undefined;
  nodeMissing = false;
  png = solidPng(12, 26, [243, 244, 245]);
  readonly calls: { url: string; token: string | null }[] = [];

  readonly fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    this.calls.push({ url, token: new Headers(init?.headers).get('X-Figma-Token') });
    if (url.startsWith(RENDER_HOST)) return new Response(new Uint8Array(this.png), { headers: { 'content-type': 'image/png' } });
    if (this.failWith) return json({ status: this.failWith, err: this.failWith === 403 ? 'Invalid token' : 'Not found' }, this.failWith);
    if (url.startsWith(`https://api.figma.com/v1/files/${FILE_KEY}/nodes?`)) {
      return json({
        name: 'Untitled',
        version: this.version,
        lastModified: '2026-12-01T10:00:00Z',
        nodes: { '0:106': this.nodeMissing ? null : { document: { id: '0:106', name: this.nodeName, type: 'FRAME' } } },
      });
    }
    if (url.startsWith(`https://api.figma.com/v1/images/${FILE_KEY}?`)) {
      return json({ err: null, images: { '0:106': `${RENDER_HOST}/render-${this.version}.png` } });
    }
    return new Response('unexpected request', { status: 500 });
  });

  apiCalls(kind: 'nodes' | 'images'): string[] {
    return this.calls.map((c) => c.url).filter((u) => u.includes(kind === 'nodes' ? '/nodes?' : '/v1/images/'));
  }
}

describe('Figma import (mocked fetch)', () => {
  let root: string;
  let figma: FakeFigma;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    root = await makeTempRoot();
    figma = new FakeFigma();
    vi.stubGlobal('fetch', figma.fetch);
    vi.stubEnv('FIGMA_TOKEN', '');
    await writeFile(path.join(root, '.env.local'), 'FIGMA_TOKEN=test-token\n');
    app = createApp({ repoRoot: root, runRender: renderNotExpected });
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await removeTempRoot(root);
  });

  it('reports token status from .env.local without exposing it', async () => {
    const res = await app.request('/api/figma/status');
    expect(await res.json()).toMatchObject({ tokenConfigured: true, connected: true, source: 'env' });
    await rm(path.join(root, '.env.local'));
    const after = await app.request('/api/figma/status');
    expect(await after.json()).toMatchObject({ tokenConfigured: false, connected: false, source: 'none' });
  });

  it('exports the node PNG into a versioned path and returns a complete Asset', async () => {
    const res = await app.request('/api/figma/import', jsonInit('POST', { url: LINK, scale: 2 }));
    expect(res.status).toBe(201);
    const asset = await res.json();

    expect(asset).toMatchObject({
      kind: 'image',
      path: `assets/figma/${FILE_KEY}/0-106_v1001@2x.png`,
      width: 12,
      height: 26,
      edgeColor: '#f3f4f5',
      label: 'Conversation History',
      source: {
        type: 'figma',
        figma: {
          url: LINK,
          fileKey: FILE_KEY,
          nodeId: '0:106',
          nodeName: 'Conversation History',
          version: '1001',
          lastModified: '2026-12-01T10:00:00Z',
          scale: 2,
        },
      },
    });
    expect(typeof asset.id).toBe('string');
    expect(asset.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Date.parse(asset.source.importedAt)).not.toBeNaN();
    expect(await readFile(path.join(root, asset.path))).toEqual(figma.png);

    const [nodesUrl] = figma.apiCalls('nodes');
    expect(nodesUrl).toContain('ids=0%3A106');
    const [imagesUrl] = figma.apiCalls('images');
    expect(imagesUrl).toContain('format=png');
    expect(imagesUrl).toContain('scale=2');
    for (const call of figma.calls) {
      expect(call.token).toBe(call.url.startsWith(RENDER_HOST) ? null : 'test-token');
    }
  });

  it('defaults to 3x and reuses an export already on disk', async () => {
    const first = await (await app.request('/api/figma/import', jsonInit('POST', { url: LINK }))).json();
    expect(first.path).toBe(`assets/figma/${FILE_KEY}/0-106_v1001@3x.png`);
    const second = await (await app.request('/api/figma/import', jsonInit('POST', { url: LINK }))).json();
    expect(second.path).toBe(first.path);
    expect(second.id).not.toBe(first.id);
    expect(figma.apiCalls('images')).toHaveLength(1);
  });

  it('resyncs: unchanged version keeps the asset; a new version exports a new file and keeps the old one', async () => {
    const imported = await (await app.request('/api/figma/import', jsonInit('POST', { url: LINK }))).json();

    const same = await app.request('/api/figma/resync', jsonInit('POST', { asset: imported }));
    expect(same.status).toBe(200);
    expect(await same.json()).toEqual({ asset: imported, changed: false });
    expect(figma.apiCalls('images')).toHaveLength(1);

    figma.version = '2002';
    figma.nodeName = 'Conversation History v2';
    figma.png = solidPng(12, 26, [17, 17, 18]);
    const res = await app.request('/api/figma/resync', jsonInit('POST', { asset: imported }));
    const { asset, changed } = await res.json();
    expect(changed).toBe(true);
    expect(asset.id).toBe(imported.id);
    expect(asset.path).toBe(`assets/figma/${FILE_KEY}/0-106_v2002@3x.png`);
    expect(asset.edgeColor).toBe('#111112');
    expect(asset.label).toBe('Conversation History v2');
    expect(asset.source.figma).toMatchObject({ version: '2002', nodeName: 'Conversation History v2', scale: 3 });
    expect(asset.source.sha256).not.toBe(imported.source.sha256);
    expect(existsSync(path.join(root, imported.path))).toBe(true);
    expect(existsSync(path.join(root, asset.path))).toBe(true);
  });

  it('rejects resync for assets that did not come from Figma', async () => {
    const res = await app.request(
      '/api/figma/resync',
      jsonInit('POST', { asset: { id: 'a', kind: 'image', path: 'assets/images/x.png', source: { type: 'file' } } }),
    );
    expect(res.status).toBe(400);
  });

  it('explains how to add a token when none is configured', async () => {
    await rm(path.join(root, '.env.local'));
    const res = await app.request('/api/figma/import', jsonInit('POST', { url: LINK }));
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error).toContain('FIGMA_TOKEN');
    expect(error).toContain('.env.local');
    expect(figma.calls).toHaveLength(0);
  });

  it.each([
    [403, /denied access.*Invalid token/],
    [404, /could not find the file/],
    [429, /rate limit/],
    [500, /Figma API error 500/],
  ])('surfaces Figma HTTP %i clearly', async (status, message) => {
    figma.failWith = status;
    const res = await app.request('/api/figma/import', jsonInit('POST', { url: LINK }));
    expect(res.status).toBe(status === 500 ? 502 : status);
    expect((await res.json()).error).toMatch(message);
  });

  it('reports a missing node as 404', async () => {
    figma.nodeMissing = true;
    const res = await app.request('/api/figma/import', jsonInit('POST', { url: LINK }));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatch(/Node 0:106 was not found/);
  });

  it('rejects links without a node id before calling Figma', async () => {
    const res = await app.request('/api/figma/import', jsonInit('POST', { url: `https://www.figma.com/design/${FILE_KEY}/Untitled` }));
    expect(res.status).toBe(400);
    expect(figma.calls).toHaveLength(0);
  });
});
