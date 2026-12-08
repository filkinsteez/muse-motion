import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MotionData } from '../../src/engine/motion';
import { parseProject, type Project, type ZonePart } from '../../src/engine/schema';
import type { ResolvedZone } from '../../src/engine/zones';
import { FFMPEG } from '../media/ffmpeg';
import { createApp } from '../routes/index';
import { analyzePlateMotion, getBeatMotion } from './analyze';

const W = 640;
const H = 360;
const FPS = 24;
const FRAMES = 150;
/** Head nods start on these frames (first frame that differs from the one before). */
const NODS: Record<string, number[]> = { a: [30, 95], b: [60] };
const CHARACTERS = [
  { id: 'a', x: 100 },
  { id: 'b', x: 400 },
];

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Vertical head offset: a 12-frame nod down and back, 2 px on its first frame, 8 px at the bottom. */
function nodOffset(id: string, t: number): number {
  for (const start of NODS[id] ?? []) {
    if (t >= start && t < start + 12) return Math.round(8 * Math.sin((Math.PI * (t - start + 1)) / 13));
  }
  return 0;
}

/** Two plush stand-ins: textured heads that nod at known frames and bodies with constant "typing" flicker. */
function renderFrames(): Buffer[] {
  const random = rng(7);
  const texture = (x: number, y: number) => (((x >> 3) + (y >> 3)) % 2 ? 70 : 170) + ((x * 7 + y * 13) % 23);
  const frames: Buffer[] = [];
  for (let t = 0; t < FRAMES; t++) {
    const f = Buffer.alloc(W * H);
    for (let p = 0; p < f.length; p++) f[p] = 236 + Math.floor(random() * 4);
    for (const c of CHARACTERS) {
      const dy = nodOffset(c.id, t);
      for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) f[(90 + dy + y) * W + c.x + x] = texture(x, y);
      for (let y = 0; y < 60; y++) for (let x = -10; x < 70; x++) f[(170 + y) * W + c.x + x] = texture(x + 3, y + 5);
      // Hands typing: a patch that changes every frame.
      for (let y = 5; y < 25; y++) for (let x = 10; x < 50; x++) f[(170 + y) * W + c.x + x] = 40 + Math.floor(random() * 180);
    }
    frames.push(f);
  }
  return frames;
}

function encode(frames: Buffer[], out: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0'];
    const child = spawn(FFMPEG, [...args, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', out], { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}: ${stderr}`))));
    for (const f of frames) child.stdin.write(f);
    child.stdin.end();
  });
}

function zone(id: string, part: ZonePart, x: number, y: number, w: number, h: number, index: number): ResolvedZone {
  return { x: x / W, y: y / H, width: w / W, height: h / H, participant: id, part, index, assignedBy: 'label', partInferred: false };
}

const ZONES: ResolvedZone[] = CHARACTERS.flatMap((c, i) => [zone(c.id, 'head', c.x - 10, 80, 80, 85, i * 2), zone(c.id, 'body', c.x - 15, 166, 90, 70, i * 2 + 1)]);

let dir = '';
let clip = '';

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'muse-motion-'));
  await mkdir(path.join(dir, 'assets'), { recursive: true });
  clip = path.join(dir, 'assets', 'synthetic.mp4');
  await encode(renderFrames(), clip);
}, 60_000);

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('analyzePlateMotion on a synthetic clip', () => {
  it('finds every head nod within ±2 frames and nothing from the typing hands', async () => {
    const result = await analyzePlateMotion(clip, { fps: FPS, zones: ZONES, plateSize: { width: W, height: H } });
    expect(result.plateFrameCount).toBe(FRAMES);
    expect(result.participants).toEqual(['a', 'b']);
    for (const id of ['a', 'b']) {
      const found = result.events.filter((e) => e.participant === id);
      expect(found.map((e) => e.plateFrame)).toHaveLength(NODS[id]!.length);
      found.forEach((e, k) => {
        expect(Math.abs(e.plateFrame - NODS[id]![k]!)).toBeLessThanOrEqual(2);
        expect(e.part).toBe('head');
        expect(e.strength).toBeGreaterThan(0.5);
      });
      expect(result.tracks[id]).toHaveLength(FRAMES);
      expect(Math.max(...result.tracks[id]!)).toBeLessThanOrEqual(1);
    }
    // The body zones are busy the whole time; their raw energy is far above the heads' at rest.
    const restHead = result.zoneEnergy[0]!.slice(5, 25);
    const typing = result.zoneEnergy[1]!.slice(5, 25);
    expect(Math.min(...typing)).toBeGreaterThan(Math.max(...restHead) * 3);
  }, 60_000);

  it('caches per plate + zones and re-analyzes when the zones change', async () => {
    const project = syntheticProject();
    let analyses = 0;
    const onAnalyze = () => analyses++;
    const first = await getBeatMotion(dir, project, 'scene', { onAnalyze });
    const second = await getBeatMotion(dir, project, 'scene', { onAnalyze });
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(analyses).toBe(1);
    expect(second).toMatchObject({ trimIn: 20, beatDuration: 100, plateFrameCount: FRAMES, participants: ['a', 'b'] });
    expect(second.events).toEqual(first.events);
    expect(existsSync(path.join(dir, 'cache', 'motion', `${first.key}.json`))).toBe(true);

    const scene = project.beats[0]!;
    if (scene.type !== 'scene') throw new Error('expected a scene');
    scene.characterZones[0]!.height += 0.01;
    const third = await getBeatMotion(dir, project, 'scene', { onAnalyze });
    expect(third.cached).toBe(false);
    expect(third.key).not.toBe(first.key);
    expect(await readdir(path.join(dir, 'cache', 'motion'))).toHaveLength(2);

    await expect(getBeatMotion(dir, project, 'nope')).rejects.toMatchObject({ status: 404 });
  }, 60_000);

  it('serves GET /api/motion', async () => {
    await mkdir(path.join(dir, 'projects'), { recursive: true });
    await writeFile(path.join(dir, 'projects', 'synthetic.muse.json'), JSON.stringify(syntheticProject(), null, 2));
    const app = createApp({ repoRoot: dir });
    const res = await app.request('/api/motion?projectId=synthetic&beatId=scene');
    expect(res.status).toBe(200);
    const body = (await res.json()) as MotionData;
    expect(body).toMatchObject({ fps: FPS, plateFrameCount: FRAMES, trimIn: 20, beatId: 'scene' });
    expect(Object.keys(body.tracks)).toEqual(['a', 'b']);
    expect(body.events.map((e) => [e.participant, e.plateFrame])).toEqual([
      ['a', 30],
      ['b', 60],
      ['a', 95],
    ]);
    expect((await app.request('/api/motion?projectId=synthetic')).status).toBe(400);
    expect((await app.request('/api/motion?projectId=synthetic&beatId=missing')).status).toBe(404);
    expect((await app.request('/api/motion?projectId=nope&beatId=scene')).status).toBe(404);
  }, 60_000);
});

function syntheticProject(): Project {
  return parseProject({
    schemaVersion: 1,
    id: 'synthetic',
    name: 'synthetic',
    participants: ['a', 'b'].map((id) => ({ id, kind: 'agent', displayName: id, ownerLabel: id, color: { bubbleFill: '#eee', bubbleText: '#111', label: '#333' } })),
    assets: [{ id: 'plate', kind: 'video', path: 'assets/synthetic.mp4', width: W, height: H, fps: FPS }],
    conversations: [{ id: 'c', variant: 'agent-agent', participants: ['a', 'b'], lines: [{ id: 'l1', speaker: 'a', text: 'Hi.', inFrame: 5 }] }],
    beats: [
      {
        id: 'scene',
        type: 'scene',
        durationFrames: 100,
        plate: 'plate',
        plateTrimInFrame: 20,
        conversation: 'c',
        characterZones: ZONES.map(({ x, y, width, height, participant, part }) => ({ x, y, width, height, participant, part })),
      },
    ],
  });
}
