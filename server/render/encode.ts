import fs from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { runFfmpeg } from '../media/ffmpeg';
import { RenderCancelledError, errorMessage } from './abort';
import { framePattern } from './paths';

/** An image sequence on disk, numbered with absolute timeline frames. */
export interface SequenceInput {
  /** ffmpeg image2 pattern, e.g. /x/frames/name_%06d.png */
  pattern: string;
  startNumber: number;
  frameCount: number;
  fps: number;
}

/** A slice of a soundtrack or plate placed on the output timeline. */
export interface AudioClip {
  path: string;
  sourceStartSec: number;
  durationSec: number;
  offsetSec: number;
}

// Chromium screenshots are sRGB; encode with the BT.709 matrix in limited range and tag the streams to match.
const RGB_TO_BT709 = 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int';
const BT709_TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];

export const PRORES_SETTINGS = { codec: 'prores_ks', profile: '4444 (profile 4)', pixFmt: 'yuva444p10le', vendor: 'apl0', colorspace: 'bt709' } as const;
export const MP4_SETTINGS = { codec: 'libx264', profile: 'high', pixFmt: 'yuv420p', crf: 18, preset: 'medium', faststart: true, colorspace: 'bt709', audio: 'aac 192k 48kHz stereo' } as const;

async function ffmpeg(label: string, args: string[], signal?: AbortSignal): Promise<void> {
  try {
    await runFfmpeg(['-loglevel', 'error', ...args], { signal });
  } catch (err) {
    if (signal?.aborted) throw new RenderCancelledError();
    throw new Error(`${label} failed: ${errorMessage(err)}`);
  }
}

function seconds(value: number): string {
  return value.toFixed(6);
}

function sequenceInputArgs(input: SequenceInput): string[] {
  return ['-framerate', String(input.fps), '-start_number', String(input.startNumber), '-i', input.pattern];
}

/** RGBA PNG sequence → ProRes 4444 with alpha (.mov), starting at `timecode`. */
export async function encodeProres(
  input: SequenceInput,
  outFile: string,
  opts: { timecode: string; title?: string; signal?: AbortSignal },
): Promise<void> {
  const args = [
    ...sequenceInputArgs(input),
    '-frames:v', String(input.frameCount),
    '-vf', `${RGB_TO_BT709},format=yuva444p10le`,
    '-c:v', 'prores_ks',
    '-profile:v', '4',
    '-pix_fmt', 'yuva444p10le',
    '-vendor', 'apl0',
    '-alpha_bits', '16',
    ...BT709_TAGS,
    '-r', String(input.fps),
    '-timecode', opts.timecode,
    ...(opts.title ? ['-metadata', `title=${opts.title}`] : []),
    '-an',
    outFile,
  ];
  await ffmpeg('ProRes 4444 encode', args, opts.signal);
}

/** JPEG/PNG sequence → H.264 High yuv420p MP4 for review and social, with optional audio. */
export async function encodeMp4(
  input: SequenceInput,
  outFile: string,
  opts: { audio?: AudioClip[]; title?: string; signal?: AbortSignal },
): Promise<void> {
  const durationSec = input.frameCount / input.fps;
  const clips = (opts.audio ?? []).filter((clip) => clip.durationSec > 0);
  const args = sequenceInputArgs(input);
  for (const clip of clips) {
    args.push('-ss', seconds(clip.sourceStartSec), '-t', seconds(clip.durationSec), '-i', clip.path);
  }

  // Decode JPEG (BT.601 full range) to RGB first so the BT.709 conversion uses the right matrices.
  const graph = [`[0:v]format=rgb24,${RGB_TO_BT709},format=yuv420p[v]`];
  if (clips.length) {
    clips.forEach((clip, i) => {
      const delayMs = Math.max(0, Math.round(clip.offsetSec * 1000));
      graph.push(`[${i + 1}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[a${i}]`);
    });
    const labels = clips.map((_, i) => `[a${i}]`).join('');
    graph.push(clips.length === 1 ? '[a0]apad[aout]' : `${labels}amix=inputs=${clips.length}:duration=longest:normalize=0,apad[aout]`);
  }
  args.push('-filter_complex', graph.join(';'), '-map', '[v]');
  // A millisecond movie timescale rounds AAC edit lists on fractional-second cuts.
  if (clips.length) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movie_timescale', '48000');
  else args.push('-an');

  args.push(
    '-frames:v', String(input.frameCount),
    '-c:v', 'libx264',
    '-profile:v', 'high',
    '-preset', 'medium',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    ...BT709_TAGS,
    '-r', String(input.fps),
    '-t', seconds(durationSec),
    '-movflags', '+faststart',
    ...(opts.title ? ['-metadata', `title=${opts.title}`] : []),
    outFile,
  );
  await ffmpeg('H.264 MP4 encode', args, opts.signal);
}

/** [start, end) runs of consecutive frames. */
export function contiguousRuns(frames: readonly number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const frame of [...new Set(frames)].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && frame === last[1]) last[1]++;
    else runs.push([frame, frame + 1]);
  }
  return runs;
}

/**
 * Converts `<srcDir>/<name>_NNNNNN.png` frames (motion-blurred) to `<dstDir>/<name>_NNNNNN.jpg`, beside the captured
 * JPEG frames of a combined sequence, with one ffmpeg pass per run of consecutive frames.
 */
export async function pngFramesToJpeg(srcDir: string, dstDir: string, name: string, frames: readonly number[], signal?: AbortSignal): Promise<void> {
  for (const [start, end] of contiguousRuns(frames)) {
    await ffmpeg(
      'Blurred frame JPEG conversion',
      [
        '-start_number', String(start),
        '-i', path.join(srcDir, framePattern(name, 'png')),
        '-frames:v', String(end - start),
        '-c:v', 'mjpeg',
        '-q:v', '1',
        '-qmin', '1',
        '-pix_fmt', 'yuvj420p',
        '-start_number', String(start),
        path.join(dstDir, framePattern(name, 'jpg')),
      ],
      signal,
    );
  }
}

/** A fully transparent RGBA PNG (same pixel format as Chromium's overlay screenshots). */
export async function writeTransparentPng(file: string, width: number, height: number): Promise<void> {
  const png = new PNG({ width, height, colorType: 6 });
  png.data.fill(0);
  await fs.writeFile(file, PNG.sync.write(png, { colorType: 6 }));
}

/** Hard-links `src` to `dest` (falls back to a copy across devices). Replaces `dest` if it exists. */
export async function linkOrCopy(src: string, dest: string): Promise<void> {
  await fs.rm(dest, { force: true });
  try {
    await fs.link(src, dest);
  } catch {
    await fs.copyFile(src, dest);
  }
}
