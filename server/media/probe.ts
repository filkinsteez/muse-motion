import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { FFMPEG } from './ffmpeg.js';

export async function sha256File(absPath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(absPath)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

// Four border bands (about 1% thick, at least 1 px), each area-averaged to a single RGBA pixel and
// stacked into a 4x1 strip: top, bottom, left, right.
const EDGE_FILTER = [
  '[0:v]format=rgba,split=4[t][b][l][r]',
  '[t]crop=iw:trunc(ih/100)+1:0:0,scale=1:1:flags=area[t1]',
  '[b]crop=iw:trunc(ih/100)+1:0:ih-oh,scale=1:1:flags=area[b1]',
  '[l]crop=trunc(iw/100)+1:ih:0:0,scale=1:1:flags=area[l1]',
  '[r]crop=trunc(iw/100)+1:ih:iw-ow:0,scale=1:1:flags=area[r1]',
  '[t1][b1][l1][r1]hstack=inputs=4[out]',
].join(';');

function runFfmpegToBuffer(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(FFMPEG, args, { encoding: 'buffer', maxBuffer: 1 << 20, timeout: 120_000 }, (err, stdout, stderr) => {
      if (err) {
        const detail = stderr.toString('utf8').trim().split('\n').slice(-3).join(' ');
        reject(new Error(`ffmpeg failed: ${detail || err.message}`));
      } else {
        resolve(stdout);
      }
    });
  });
}

function toHex(rgb: number[]): string {
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Average color of the image or video frame border as '#rrggbb' (the letterbox fill).
 * Returns undefined when the border is mostly transparent. For videos, pass `atSec` to pick the frame.
 */
export async function sampleEdgeColor(absPath: string, opts: { atSec?: number } = {}): Promise<string | undefined> {
  const sample = (atSec: number | undefined) =>
    runFfmpegToBuffer([
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      ...(atSec && atSec > 0 ? ['-ss', atSec.toFixed(3)] : []),
      '-i', absPath,
      '-filter_complex', EDGE_FILTER,
      '-map', '[out]', '-frames:v', '1',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ]);
  let raw = await sample(opts.atSec);
  // Seeking past the last decodable frame yields no output; fall back to the first frame.
  if (raw.length < 16 && opts.atSec) raw = await sample(undefined);
  if (raw.length < 16) throw new Error(`Edge sampling produced ${raw.length} bytes for ${absPath}`);

  const bands = [0, 1, 2, 3].map((i) => raw.subarray(i * 4, i * 4 + 4));
  const meanAlpha = bands.reduce((sum, px) => sum + px[3], 0) / bands.length;
  if (meanAlpha < 128) return undefined;
  return toHex([0, 1, 2].map((ch) => bands.reduce((sum, px) => sum + px[ch], 0) / bands.length));
}
