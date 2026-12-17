import { promises as fs } from 'node:fs';
import { parseLottieMeta, type LottieMeta } from '../../src/engine/lottie.js';
import { probeMedia, type ProbeResult } from './ffmpeg.js';

export type IngestProbeResult = Omit<ProbeResult, 'kind'> & { kind: ProbeResult['kind'] | 'lottie' };

/** Parses `absPath` as a Bodymovin document when it is JSON (uploads are staged without an extension). */
export async function probeLottieFile(absPath: string): Promise<{ meta: LottieMeta; doc: unknown } | null> {
  const handle = await fs.open(absPath, 'r');
  try {
    const head = Buffer.alloc(64);
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    if (!/^\s*\{/.test(head.subarray(0, bytesRead).toString('utf8').replace(/^\uFEFF/, ''))) return null;
  } finally {
    await handle.close();
  }
  let doc: unknown;
  try {
    doc = JSON.parse((await fs.readFile(absPath, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  const meta = parseLottieMeta(doc);
  return meta ? { meta, doc } : null;
}

/** ffprobe for media files, plus Bodymovin JSON detected by content (canvas size, own fps, and duration). */
export async function probeMediaOrLottie(absPath: string): Promise<IngestProbeResult> {
  const lottie = await probeLottieFile(absPath);
  if (!lottie) return probeMedia(absPath);
  const { meta } = lottie;
  return {
    kind: 'lottie',
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    durationSec: meta.durationSec,
    frameCount: meta.frameCount,
    hasAudio: false,
  };
}
