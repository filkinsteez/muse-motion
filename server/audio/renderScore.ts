import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locale, Project } from '../../src/engine/schema';
import type { Timeline } from '../../src/engine/timeline';
import { runFfmpeg } from '../media/ffmpeg';
import type { AudioClip } from '../render/encode';
import { compose } from './compose';
import { scoreCues, type Cues } from './cues';
import { RATE, synthesize } from './synth';

export interface ScoreMetadata {
  preset: string;
  seed: string;
  bpm: number;
  tonicMidi: number;
  cues: Cues;
  integratedLufs: number | null;
  truePeakDbtp: number | null;
}

export interface RenderedScore {
  file: string;
  metadata: ScoreMetadata;
}

async function measure(file: string, signal?: AbortSignal) {
  let log = '';
  await runFfmpeg(['-nostats', '-i', file, '-vn', '-af', 'loudnorm=I=-18:TP=-2.5:print_format=json', '-f', 'null', '-'], {
    signal, onStderr: chunk => { log += chunk; },
  });
  const report = log.match(/\{\s*"input_i"[^}]+\}/);
  if (!report) throw new Error('FFmpeg did not report score loudness');
  const { input_i, input_tp } = JSON.parse(report[0]);
  // The integrated meter requires at least 400 ms, so a short excerpt can have no reading.
  const reading = (value: string) => Number.isFinite(Number(value)) ? Number(value) : null;
  return { integratedLufs: reading(input_i), truePeakDbtp: reading(input_tp) };
}

async function mixPlates(raw: string, file: string, clips: AudioClip[], signal?: AbortSignal) {
  const args = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2', '-i', raw];
  const graph: string[] = [];
  const inputs = ['[0:a]'];
  clips.forEach((clip, i) => {
    args.push('-ss', String(clip.sourceStartSec), '-t', String(clip.durationSec), '-i', clip.path);
    const delay = Math.round(clip.offsetSec * RATE);
    graph.push(`[${i + 1}:a]aresample=${RATE},aformat=channel_layouts=stereo,adelay=${delay}S:all=1,volume=-9dB[plate${i}]`);
    inputs.push(`[plate${i}]`);
  });
  if (clips.length) {
    graph.push(inputs.join('') + `amix=inputs=${inputs.length}:duration=first:normalize=0[mix]`);
    args.push('-filter_complex', graph.join(';'), '-map', '[mix]');
  }
  await runFfmpeg([...args, '-c:a', 'pcm_f32le', file], { signal });
}

export async function renderScore(
  project: Project, timeline: Timeline, locale: Locale, range: [number, number],
  workDir: string, plates: AudioClip[], signal?: AbortSignal,
): Promise<RenderedScore> {
  const cues = scoreCues(project, timeline, locale);
  const score = compose(project.id, cues, timeline.fps, timeline.durationFrames);
  const raw = path.join(workDir, 'synth.f32');
  const mix = path.join(workDir, 'mix.wav');
  const file = path.join(workDir, 'score.wav');
  await fs.mkdir(workDir, { recursive: true });
  await fs.writeFile(raw, synthesize(score), { signal });
  await mixPlates(raw, mix, plates, signal);
  const measured = await measure(mix, signal);
  // A single gain for the entire cut preserves dynamics and makes frame-range
  // exports sample-identical to slices of the mastered full-length score.
  const gain = Math.min(-18 - (measured.integratedLufs ?? -18), -2.6 - (measured.truePeakDbtp ?? -3));
  const [from, to] = range.map(frame => Math.round(frame * RATE / timeline.fps));
  const filter = `volume=${gain}dB:precision=double,atrim=start_sample=${from}:end_sample=${to},asetpts=PTS-STARTPTS`;
  await runFfmpeg(['-i', mix, '-af', filter, '-ar', String(RATE), '-c:a', 'pcm_s24le', file], { signal });
  const final = await measure(file, signal);
  return {
    file,
    metadata: { preset: score.preset, seed: score.seed, bpm: score.bpm, tonicMidi: score.tonic, cues, ...final },
  };
}
