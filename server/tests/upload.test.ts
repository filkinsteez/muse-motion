import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FFMPEG, FFPROBE } from '../media/ffmpeg';
import { createApp } from '../routes/index';
import { makeTempRoot, removeTempRoot, renderNotExpected } from './helpers';

vi.mock('../render/renderJob', () => ({ runRenderJob: vi.fn() }));

const execFileAsync = promisify(execFile);

function upload(app: ReturnType<typeof createApp>, bytes: Buffer, name: string, type: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(bytes)], name, { type }));
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return app.request('/api/assets/upload', { method: 'POST', body: form });
}

function expectColorNear(actual: string, expected: string, tolerance = 8) {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  expect(actual).toMatch(/^#[0-9a-f]{6}$/);
  channels(actual).forEach((value, i) => expect(Math.abs(value - channels(expected)[i])).toBeLessThanOrEqual(tolerance));
}

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

describe('asset upload pipeline', () => {
  let root: string;
  let fixtures: string;
  let app: ReturnType<typeof createApp>;
  let clipPath: string;
  let clip: Buffer;

  beforeAll(async () => {
    root = await makeTempRoot();
    fixtures = await makeTempRoot();
    app = createApp({ repoRoot: root, runRender: renderNotExpected });
    // 1 s test pattern + 440 Hz tone, padded with a solid #3366cc border so the edge color is known.
    clipPath = path.join(fixtures, 'Test Clip.mp4');
    await execFileAsync(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc=size=256x144:rate=24:duration=1',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
      '-vf', 'pad=320:180:32:18:color=0x3366cc',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
      clipPath,
    ]);
    clip = await readFile(clipPath);
  }, 60_000);

  afterAll(async () => {
    await removeTempRoot(root);
    await removeTempRoot(fixtures);
  });

  it('copies, probes, proxies, and samples the edge color of a video', async () => {
    const before = await stat(clipPath);
    const res = await upload(app, clip, 'Test Clip.mp4', 'video/mp4');
    expect(res.status).toBe(201);
    const asset = await res.json();
    const hash = sha256(clip);

    expect(asset).toMatchObject({
      kind: 'video',
      path: `assets/videos/test-clip-${hash.slice(0, 8)}.mp4`,
      proxyPath: `cache/proxies/test-clip-${hash.slice(0, 8)}.mp4`,
      width: 320,
      height: 180,
      fps: 24,
      hasAudio: true,
      label: 'Test Clip.mp4',
      source: { type: 'file', originalPath: 'Test Clip.mp4', sha256: hash },
    });
    expect(typeof asset.id).toBe('string');
    expect(asset.durationSec).toBeGreaterThan(0.9);
    expect(asset.durationSec).toBeLessThan(1.1);
    expect(asset.frameCount).toBeGreaterThanOrEqual(24);
    expect(asset.frameCount).toBeLessThanOrEqual(25);
    expectColorNear(asset.edgeColor, '#3366cc');

    // The copy is byte-identical and the original is untouched.
    expect(sha256(await readFile(path.join(root, asset.path)))).toBe(hash);
    const after = await stat(clipPath);
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(sha256(await readFile(clipPath))).toBe(hash);

    const { stdout } = await execFileAsync(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path.join(root, asset.proxyPath)]);
    const probe = JSON.parse(stdout) as { streams: Record<string, unknown>[]; format: { format_name: string } };
    const video = probe.streams.find((s) => s.codec_type === 'video');
    const audio = probe.streams.find((s) => s.codec_type === 'audio');
    expect(video).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', width: 320, height: 180, has_b_frames: 0 });
    expect(audio).toMatchObject({ codec_name: 'aac' });
    expect(probe.format.format_name).toContain('mp4');

    expect(await readdir(path.join(root, 'cache/uploads'))).toEqual([]);
  });

  it('dedupes identical content by sha256 regardless of file name', async () => {
    const first = await (await upload(app, clip, 'Test Clip.mp4', 'video/mp4')).json();
    const renamed = await (await upload(app, clip, 'Another Name.mov', 'video/quicktime')).json();
    expect(renamed.path).toBe(first.path);
    expect(renamed.source.originalPath).toBe('Another Name.mov');
    expect(renamed.id).not.toBe(first.id);
    expect(await readdir(path.join(root, 'assets/videos'))).toEqual([path.basename(first.path)]);
  });

  it('imports a PNG as an image with an edge color and no proxy; honors kind and originalPath', async () => {
    const png = new PNG({ width: 64, height: 48 });
    for (let i = 0; i < 64 * 48; i++) png.data.set([255, 0, 0, 255], i * 4);
    const bytes = PNG.sync.write(png);

    const res = await upload(app, bytes, 'Red Frame.PNG', 'image/png', { kind: 'device', originalPath: '/Users/me/Red Frame.PNG' });
    expect(res.status).toBe(201);
    const asset = await res.json();
    expect(asset).toMatchObject({
      kind: 'device',
      path: `assets/devices/red-frame-${sha256(bytes).slice(0, 8)}.png`,
      width: 64,
      height: 48,
      edgeColor: '#ff0000',
      source: { type: 'file', originalPath: '/Users/me/Red Frame.PNG' },
    });
    expect(asset.proxyPath).toBeUndefined();
    expect(asset.fps).toBeUndefined();
    expect(asset.hasAudio).toBeUndefined();
  });

  it('leaves edgeColor unset when the border is transparent', async () => {
    const png = new PNG({ width: 40, height: 40 });
    png.data.fill(0);
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) png.data.set([0, 0, 0, 255], (y * 40 + x) * 4);
    const asset = await (await upload(app, PNG.sync.write(png), 'cutout.png', 'image/png')).json();
    expect(asset.kind).toBe('image');
    expect(asset.edgeColor).toBeUndefined();
  });

  it('rejects mismatched kinds, non-media files, and missing files', async () => {
    const mismatched = await upload(app, clip, 'clip.mp4', 'video/mp4', { kind: 'avatar' });
    expect(mismatched.status).toBe(400);
    expect((await mismatched.json()).error).toMatch(/can't be imported as avatar/);

    const bogusKind = await upload(app, clip, 'clip.mp4', 'video/mp4', { kind: 'hologram' });
    expect(bogusKind.status).toBe(400);

    const notMedia = await upload(app, Buffer.from('hello, not a video'), 'notes.txt', 'text/plain');
    expect(notMedia.status).toBe(415);
    expect(await readdir(path.join(root, 'cache/uploads'))).toEqual([]);

    const empty = new FormData();
    empty.append('kind', 'video');
    const missing = await app.request('/api/assets/upload', { method: 'POST', body: empty });
    expect(missing.status).toBe(400);
  });

  it('rejects uploads over the size limit from Content-Length', async () => {
    const res = await app.request('/api/assets/upload', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(3 * 1024 ** 3) },
      body: '--x--',
    });
    expect(res.status).toBe(413);
  });

  it('rejects empty files', async () => {
    const res = await upload(app, Buffer.alloc(0), 'empty.bin', 'application/octet-stream');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/empty/);
  });
});
