import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function resolveFfmpegPath(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    const resolved = require('ffmpeg-static') as string | null;
    if (resolved) return resolved;
  } catch {
    // Fall back to system ffmpeg when the bundled binary is unavailable for this arch.
  }
  return 'ffmpeg';
}

function resolveFfprobePath(): string {
  if (process.env.FFPROBE_PATH) return process.env.FFPROBE_PATH;
  try {
    // ffprobe comes from @ffprobe-installer: ffprobe-static's "darwin/arm64" binary is actually x86_64.
    const mod = require('@ffprobe-installer/ffprobe') as { path?: string };
    if (mod?.path) return mod.path;
  } catch {
    // Fall back to system ffprobe when the platform-specific installer package is unavailable.
  }
  return 'ffprobe';
}

export const FFMPEG: string = resolveFfmpegPath();
export const FFPROBE: string = resolveFfprobePath();

export interface ProbeResult {
  kind: 'video' | 'image' | 'audio';
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  frameCount?: number;
  hasAudio: boolean;
  codec?: string;
}

export interface RunFfmpegOptions {
  cwd?: string;
  signal?: AbortSignal;
  onStderr?: (chunk: string) => void;
  /** Adds `-progress pipe:1` and reports the output frame / time as ffmpeg works. */
  onProgress?: (p: { frame?: number; outTimeSec?: number }) => void;
}

function lastLines(text: string, n: number): string {
  return text.trim().split('\n').slice(-n).join('\n');
}

/** Runs ffmpeg with `-hide_banner -nostdin -y` prepended; rejects with the stderr tail on failure. */
export function runFfmpeg(args: string[], opts: RunFfmpegOptions = {}): Promise<void> {
  const progressArgs = opts.onProgress ? ['-progress', 'pipe:1', '-nostats'] : [];
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...progressArgs, ...args], {
      cwd: opts.cwd,
      signal: opts.signal,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderrTail = '';
    let progressBuffer = '';
    let progress: { frame?: number; outTimeSec?: number } = {};
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-16000);
      opts.onStderr?.(chunk);
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (!opts.onProgress) return;
      progressBuffer += chunk;
      const lines = progressBuffer.split('\n');
      progressBuffer = lines.pop() ?? '';
      for (const line of lines) {
        const [key, value] = line.trim().split('=');
        if (key === 'frame') progress.frame = Number(value);
        else if (key === 'out_time_us' && value !== 'N/A') progress.outTimeSec = Number(value) / 1e6;
        else if (key === 'progress') {
          opts.onProgress(progress);
          progress = {};
        }
      }
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with ${code ?? signal}:\n${lastLines(stderrTail, 15)}`));
    });
  });
}

/** Runs ffprobe with `-v error -print_format json` prepended and returns the parsed JSON. */
export function runFfprobeJson(args: string[]): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFPROBE, ['-v', 'error', '-print_format', 'json', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (stdout += chunk));
    child.stderr.on('data', (chunk: string) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffprobe exited with ${code}:\n${lastLines(stderr, 15)}`));
      try {
        resolve(JSON.parse(stdout));
      } catch (error) {
        reject(new Error(`ffprobe returned invalid JSON: ${(error as Error).message}`));
      }
    });
  });
}

function parseRate(rate: string | undefined): number | undefined {
  if (!rate) return undefined;
  const [num, den] = rate.split('/').map(Number);
  if (!num || !den) return undefined;
  return Math.round((num / den) * 1000) / 1000;
}

function positive(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

const IMAGE_FORMATS = /(^|,)(image2|png_pipe|jpeg_pipe|webp_pipe|bmp_pipe|tiff_pipe|svg_pipe|gif_pipe|jpegxl_pipe)(,|$)/;

export async function probeMedia(absPath: string): Promise<ProbeResult> {
  const info = await runFfprobeJson(['-show_format', '-show_streams', absPath]);
  const streams: any[] = info.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio');
  const hasAudio = Boolean(audio);
  const formatName: string = info.format?.format_name ?? '';
  const formatDuration = positive(info.format?.duration);

  if (!video) return { kind: 'audio', durationSec: formatDuration, hasAudio, codec: audio?.codec_name };

  const rotation = Number(video.tags?.rotate ?? video.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0);
  const swap = Math.abs(rotation) % 180 === 90;
  const width = positive(swap ? video.height : video.width);
  const height = positive(swap ? video.width : video.height);

  if (IMAGE_FORMATS.test(formatName)) return { kind: 'image', width, height, hasAudio: false, codec: video.codec_name };

  const fps = parseRate(video.avg_frame_rate) ?? parseRate(video.r_frame_rate);
  const durationSec = positive(video.duration) ?? formatDuration;
  const frameCount = positive(video.nb_frames) ?? (durationSec && fps ? Math.round(durationSec * fps) : undefined);
  return { kind: 'video', width, height, fps, durationSec, frameCount, hasAudio, codec: video.codec_name };
}
