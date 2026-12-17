import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { probeLottieFile, probeMediaOrLottie } from './lottie';

let dir = '';
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-lottie-'));
});
afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('probeMediaOrLottie', () => {
  it('detects Bodymovin JSON by content, even when staged without an extension', async () => {
    const staged = path.join(dir, 'upload.part');
    await fs.writeFile(staged, '\uFEFF  ' + JSON.stringify({ v: '5.12.2', fr: 30, ip: 0, op: 45, w: 800, h: 400, layers: [] }));
    expect(await probeMediaOrLottie(staged)).toEqual({
      kind: 'lottie',
      width: 800,
      height: 400,
      fps: 30,
      durationSec: 1.5,
      frameCount: 45,
      hasAudio: false,
    });
  });

  it('leaves other JSON and non-JSON files to the regular media probe', async () => {
    const pkg = path.join(dir, 'package.json');
    await fs.writeFile(pkg, JSON.stringify({ name: 'x' }));
    expect(await probeLottieFile(pkg)).toBeNull();
    const svg = path.join(dir, 'mark.svg');
    await fs.writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(await probeLottieFile(svg)).toBeNull();
  });
});
