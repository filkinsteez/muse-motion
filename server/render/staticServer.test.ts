import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chromiumLaunchArgs } from './browser';
import { startStaticRenderServer } from './staticServer';

describe('Linux SwiftShader WebGL flags & static render server', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    while (dirs.length) {
      await fs.rm(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('adds SwiftShader ANGLE WebGL flags on Linux or when MUSE_CHROMIUM_SWIFTSHADER=1', () => {
    const macArgs = chromiumLaunchArgs('darwin', {});
    expect(macArgs).toContain('--force-color-profile=srgb');
    expect(macArgs).not.toContain('--enable-unsafe-swiftshader');

    const linuxArgs = chromiumLaunchArgs('linux', {});
    expect(linuxArgs).toEqual(
      expect.arrayContaining(['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--no-sandbox']),
    );

    const forced = chromiumLaunchArgs('darwin', { MUSE_CHROMIUM_SWIFTSHADER: '1' });
    expect(forced).toContain('--enable-unsafe-swiftshader');
  });

  it('serves pre-built dist/render.html and staged repo assets while blocking path traversal', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-static-render-'));
    dirs.push(tmp);
    await fs.mkdir(path.join(tmp, 'dist/assets'), { recursive: true });
    await fs.mkdir(path.join(tmp, 'assets/fonts/optimistic'), { recursive: true });
    await fs.mkdir(path.join(tmp, 'projects'), { recursive: true });

    await fs.writeFile(path.join(tmp, 'dist/render.html'), '<!doctype html><div id="root"></div>');
    await fs.writeFile(path.join(tmp, 'dist/assets/bundle.js'), 'console.log("ok")');
    await fs.writeFile(path.join(tmp, 'assets/fonts/optimistic/OptimisticAIVF.ttf'), Buffer.from('TTF'));
    await fs.writeFile(path.join(tmp, 'projects/demo.muse.json'), '{"ok":true}');

    const server = await startStaticRenderServer({ repoRoot: tmp });
    try {
      const htmlRes = await fetch(`${server.url}/render.html`);
      expect(htmlRes.status).toBe(200);
      expect(htmlRes.headers.get('content-type')).toContain('text/html');
      expect(htmlRes.headers.get('cache-control')).toBe('no-store');
      expect(await htmlRes.text()).toContain('id="root"');

      const jsRes = await fetch(`${server.url}/assets/bundle.js`);
      expect(jsRes.status).toBe(200);
      expect(jsRes.headers.get('content-type')).toContain('application/javascript');

      const fontRes = await fetch(`${server.url}/assets/fonts/optimistic/OptimisticAIVF.ttf`);
      expect(fontRes.status).toBe(200);
      expect(fontRes.headers.get('content-type')).toBe('font/ttf');

      const projRes = await fetch(`${server.url}/projects/demo.muse.json`);
      expect(projRes.status).toBe(200);
      expect(projRes.headers.get('cache-control')).toBe('no-store');

      const traversal = await fetch(`${server.url}/..%2F..%2Fetc%2Fpasswd`);
      expect(traversal.status).toBe(404);
    } finally {
      await server.close();
    }
  });
});
