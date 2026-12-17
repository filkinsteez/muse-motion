import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../../src/engine/schema';
import { buildTimeline } from '../../src/engine/timeline';
import { runFfmpeg, runFfprobeJson } from '../media/ffmpeg';
import { encodeMp4 } from '../render/encode';
import { compose } from './compose';
import { scoreCues } from './cues';
import { renderScore } from './renderScore';
import { RATE, synthesize } from './synth';

function pickup() {
  return parseProject(JSON.parse(readFileSync(new URL('../../projects/parents-school-pickup.muse.json', import.meta.url), 'utf8')));
}

describe('procedural score', () => {
  it('uses actual send and reveal frames, skipping existing chat history and disabled beats', () => {
    const project = pickup();
    const timeline = buildTimeline(project);
    const { sections, messages } = scoreCues(project, timeline, 'en-US');
    expect(sections.map(section => section.role)).toEqual(['opening', 'request', 'dialogue', 'payoff', 'closing', 'wordmark']);
    expect(messages.map(m => [m.kind, m.frame])).toEqual([
      ['incoming', 92], ['send', 171], ['exchange', 200], ['exchange', 246],
      ['exchange', 271], ['exchange', 300], ['confirmation', 385], ['send', 421],
    ]);
    project.beats[1].enabled = false;
    expect(scoreCues(project, buildTimeline(project), 'en-US').messages[0].lineId).toBe('pickup-1');
  });

  it('adapts to local timing, invisible content and a longer edit while retaining the theme', () => {
    const project = pickup();
    const timeline = buildTimeline(project);
    const cues = scoreCues(project, timeline, 'en-US');
    const original = compose(project.id, cues, project.fps, timeline.durationFrames);
    project.locales['en-US'].timing['request-2'] = { inFrame: 60 };
    project.locales['en-US'].timing['pickup-1'] = { inFrame: 300 };
    project.beats[2].durationFrames += 48;
    const longer = buildTimeline(project);
    const changed = scoreCues(project, longer, 'en-US');
    const next = compose(project.id, changed, project.fps, longer.durationFrames);
    expect(changed.messages.find(m => m.lineId === 'request-2')?.frame).toBe(164);
    expect(changed.messages.some(m => m.lineId === 'pickup-1')).toBe(false);
    expect(changed.messages.find(m => m.lineId === 'payoff-1')?.frame).toBe(433);
    expect(next.notes.filter(n => n.time < 5)).toEqual(original.notes.filter(n => n.time < 5));
    expect(next.notes.filter(n => n.voice === 'kick').length).toBeGreaterThan(original.notes.filter(n => n.voice === 'kick').length);
    const pulse = 60 / next.bpm;
    expect(Math.abs(next.notes.at(-1)!.time - changed.sections.at(-1)!.reveal / 24)).toBeLessThanOrEqual(pulse / 2);
    expect(next.notes.some(n => n.voice === 'pop' && Math.abs(n.time - 164 / 24) <= pulse / 8)).toBe(true);
  });

  it('keeps the kick and bass together from the opening through the closing copy', () => {
    const project = pickup();
    const timeline = buildTimeline(project);
    const cues = scoreCues(project, timeline, 'en-US');
    const score = compose(project.id, cues, project.fps, timeline.durationFrames);
    const pulse = 60 / score.bpm;
    const kicks = score.notes.filter(n => n.voice === 'kick');
    const bass = score.notes.filter(n => n.voice === 'bass');
    const end = Math.round(cues.sections.at(-1)!.reveal / project.fps / pulse);
    expect(kicks[0].time).toBe(0);
    expect(kicks.at(-1)!.time).toBeCloseTo(end * pulse);
    kicks.slice(0, -1).forEach((kick, i) => {
      expect(kick.time).toBeCloseTo(i * 2 * pulse);
      expect(bass.some(n => n.time === kick.time)).toBe(true);
    });
    expect(kicks.length).toBe(Math.ceil(end / 2) + 1);
    const withoutMessages = compose(project.id, { ...cues, messages: [] }, project.fps, timeline.durationFrames);
    expect(withoutMessages.notes).toEqual(score.notes.filter(n => n.voice !== 'pop'));
  });

  it('renders identical samples for the same musical identity, with clean boundaries', () => {
    const project = pickup();
    const cues = scoreCues(project, buildTimeline(project, { beatIds: ['intro-connect'] }), 'en-US');
    const make = () => synthesize(compose(project.id, cues, 24, 68));
    const first = make();
    expect(first.length).toBe(68 * 2 * RATE / 24);
    expect(first.every(Number.isFinite)).toBe(true);
    expect(first.some(x => Math.abs(x) > 0.05)).toBe(true);
    expect([first[0], first[1], first.at(-2), first.at(-1)].every(v => v === 0)).toBe(true);
    expect(Buffer.from(first.buffer).equals(Buffer.from(make().buffer))).toBe(true);
  });

  it('masters the full cut once per render and trims exact 24-bit PCM samples for excerpts', async () => {
    const project = pickup();
    const timeline = buildTimeline(project);
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-score-'));
    try {
      const master = await renderScore(project, timeline, 'en-US', [0, timeline.durationFrames], folder, []);
      const probe = await runFfprobeJson(['-show_streams', master.file]);
      expect(probe.streams[0]).toMatchObject({ codec_name: 'pcm_s24le', sample_rate: '48000', channels: 2, duration_ts: 1202000 });
      expect(master.metadata.integratedLufs).toBeCloseTo(-18, 0);
      expect(master.metadata.truePeakDbtp).toBeLessThan(-2);
      const pcm = (await fs.readFile(master.file)).subarray(-1202000 * 6);
      const excerpt = await renderScore(project, timeline, 'en-US', [195, 220], folder, []);
      const part = (await fs.readFile(excerpt.file)).subarray(-25 * 2000 * 6);
      expect(part.equals(pcm.subarray(195 * 2000 * 6, 220 * 2000 * 6))).toBe(true);

      const pattern = path.join(folder, 'frame-%03d.jpg');
      const movie = path.join(folder, 'combined.mp4');
      await runFfmpeg(['-f', 'lavfi', '-i', 'color=size=64x64:rate=24', '-frames:v', '25', pattern]);
      await encodeMp4({ pattern, startNumber: 1, frameCount: 25, fps: 24 }, movie, {
        audio: [{ path: excerpt.file, sourceStartSec: 0, durationSec: 25 / 24, offsetSec: 0 }],
      });
      const muxed = await runFfprobeJson(['-show_streams', movie]);
      expect(muxed.streams[0].nb_frames).toBe('25');
      expect(muxed.streams[1]).toMatchObject({ codec_name: 'aac', sample_rate: '48000', channels: 2, duration_ts: 50000 });
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  }, 30000);
});
