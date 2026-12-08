import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { runFfmpeg } from './ffmpeg.js';

export const PROXY_DIR = 'cache/proxies';
export const PROXY_LONG_EDGE = 1280;

/** cache/proxies/<asset file stem>.mp4; asset files are content-addressed, so the stem identifies the content. */
export function proxyRelPath(assetRelPath: string): string {
  const stem = path.posix.basename(assetRelPath).replace(/\.[^.]*$/, '');
  return `${PROXY_DIR}/${stem}.mp4`;
}

export function proxyFfmpegArgs(srcAbs: string, outAbs: string, hasAudio: boolean): string[] {
  // Scale the long edge down to PROXY_LONG_EDGE (never up), keeping even dimensions. The expressions
  // run after ffmpeg's autorotate, so rotated phone recordings keep their displayed orientation.
  const edge = PROXY_LONG_EDGE;
  const w = `'if(gte(iw,ih),trunc(min(${edge},iw)/2)*2,-2)'`;
  const h = `'if(gte(iw,ih),-2,trunc(min(${edge},ih)/2)*2)'`;
  return [
    '-loglevel', 'error',
    '-i', srcAbs,
    '-map', '0:v:0',
    ...(hasAudio ? ['-map', '0:a:0?'] : []),
    '-vf', `scale=w=${w}:h=${h},setsar=1`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-g', '6', '-bf', '0', '-pix_fmt', 'yuv420p',
    ...(hasAudio ? ['-c:a', 'aac', '-b:a', '160k', '-ac', '2'] : ['-an']),
    '-movflags', '+faststart',
    '-f', 'mp4', outAbs,
  ];
}

/** Builds the H.264 preview proxy for a repo-relative video unless it already exists; returns its repo-relative path. */
export async function ensureProxy(root: string, assetRelPath: string, opts: { hasAudio: boolean }): Promise<string> {
  const rel = proxyRelPath(assetRelPath);
  const abs = path.join(root, rel);
  try {
    await fs.access(abs);
    return rel;
  } catch {
    // Not built yet.
  }
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs.slice(0, -'.mp4'.length)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp.mp4`;
  try {
    await runFfmpeg(proxyFfmpegArgs(path.join(root, assetRelPath), tmp, opts.hasAudio));
    await fs.rename(tmp, abs);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
  return rel;
}
