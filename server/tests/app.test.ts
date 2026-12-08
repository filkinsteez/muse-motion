import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../routes/index';
import { jsonInit, makeTempRoot, removeTempRoot, renderNotExpected } from './helpers';

vi.mock('../render/renderJob', () => ({ runRenderJob: vi.fn() }));

describe('app basics', () => {
  let root: string;
  const reveal = vi.fn(async (_absPath: string) => {});
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    root = await makeTempRoot();
    reveal.mockClear();
    app = createApp({ repoRoot: root, reveal, runRender: renderNotExpected });
  });

  afterEach(async () => {
    await removeTempRoot(root);
  });

  it('answers health checks and unknown routes with JSON', async () => {
    expect(await (await app.request('/api/health')).json()).toEqual({ ok: true });
    const missing = await app.request('/api/nope');
    expect(missing.status).toBe(404);
    expect((await missing.json()).error).toMatch(/No route/);
  });

  it('rejects other origins and non-loopback hosts', async () => {
    const evil = await app.request('/api/health', { headers: { origin: 'https://evil.example' } });
    expect(evil.status).toBe(403);
    const rebound = await app.request('/api/health', { headers: { host: 'attacker.example:8787' } });
    expect(rebound.status).toBe(403);
    for (const origin of ['http://localhost:5206', 'http://127.0.0.1:5173', 'http://[::1]:5173']) {
      expect((await app.request('/api/health', { headers: { origin, host: '127.0.0.1:8787' } })).status).toBe(200);
    }
  });

  it('rejects malformed JSON bodies', async () => {
    const res = await app.request('/api/reveal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/valid JSON/);
  });

  it('reveals paths inside the repo only', async () => {
    await mkdir(path.join(root, 'exports/demo'), { recursive: true });
    await writeFile(path.join(root, 'exports/demo/manifest.json'), '{}');

    const ok = await app.request('/api/reveal', jsonInit('POST', { path: 'exports/demo/manifest.json' }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(await realpath(reveal.mock.calls[0][0])).toBe(await realpath(path.join(root, 'exports/demo/manifest.json')));

    const absolute = await app.request('/api/reveal', jsonInit('POST', { path: path.join(await realpath(root), 'exports/demo') }));
    expect(absolute.status).toBe(200);

    expect((await app.request('/api/reveal', jsonInit('POST', { path: '/etc/hosts' }))).status).toBe(403);
    expect((await app.request('/api/reveal', jsonInit('POST', { path: '../outside' }))).status).toBe(403);
    expect((await app.request('/api/reveal', jsonInit('POST', { path: 'exports/missing.txt' }))).status).toBe(404);
    expect((await app.request('/api/reveal', jsonInit('POST', {}))).status).toBe(400);
    expect(reveal).toHaveBeenCalledTimes(2);
  });
});
