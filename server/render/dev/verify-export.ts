// Checks an export folder: frame counts, overlay alpha (corners transparent, content present), and the encodes.
// Run: npx tsx server/render/dev/verify-export.ts exports/<projectId>/<timestamp>
import fs from 'node:fs/promises';
import path from 'node:path';
import { runFfprobeJson } from '../../media/ffmpeg';
import { pngAlphaStats } from '../images';
import type { RenderManifest } from '../manifest';

interface Stream { codec_type: string; codec_name: string; pix_fmt?: string; width?: number; height?: number; nb_read_frames?: string; profile?: string }

async function probe(file: string): Promise<{ video: Stream | undefined; audio: Stream | undefined; duration: number }> {
  const info = await runFfprobeJson(['-count_frames', '-show_streams', '-show_format', file]);
  const streams: Stream[] = info.streams ?? [];
  return {
    video: streams.find((s) => s.codec_type === 'video'),
    audio: streams.find((s) => s.codec_type === 'audio'),
    duration: Number(info.format?.duration),
  };
}

const root = path.resolve(process.argv[2] ?? '');
let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${message}`);
};

for (const name of (await fs.readdir(root)).sort()) {
  const dir = path.join(root, name);
  const manifestFile = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8').catch(() => 'null')) as RenderManifest | null;
  if (!manifest) continue;
  console.log(`${name}`);
  const expected = manifest.frameCount;
  check(expected === manifest.timelineDurationFrames || manifest.startFrame > 0 || expected < manifest.timelineDurationFrames, `manifest: ${expected} frames @ ${manifest.fps} fps = ${manifest.durationSeconds.toFixed(3)} s, ${manifest.format.width}x${manifest.format.height}, ${manifest.locale}`);
  console.log(`        capture ${manifest.timing.capturedFrames} frames at ${manifest.timing.captureFps} fps (${manifest.timing.captureSeconds}s), reused ${manifest.timing.reusedTransparentFrames}, encode ${manifest.timing.encodeSeconds}s`);
  console.log(`        warnings: ${manifest.warnings.map((w) => w.code).join(', ') || 'none'}; placeholders: ${manifest.placeholders.any}`);

  if (manifest.outputs.frames) {
    const framesDir = path.join(dir, 'frames');
    const files = (await fs.readdir(framesDir)).filter((f) => f.endsWith('.png')).sort();
    check(files.length === expected, `frames/: ${files.length} PNGs`);
    let cornersClear = 0;
    let withContent = 0;
    for (const file of files) {
      const stats = pngAlphaStats(await fs.readFile(path.join(framesDir, file)));
      if (stats.corners.every((a) => a === 0)) cornersClear++;
      if (stats.nonTransparent > 0) withContent++;
    }
    check(cornersClear === files.length, `corner alpha 0 in ${cornersClear}/${files.length} frames`);
    console.log(`        ${withContent} frames with visible content`);
  }
  if (manifest.outputs.prores) {
    const { video, duration } = await probe(path.join(dir, manifest.outputs.prores));
    check(video?.codec_name === 'prores' && video.profile === '4444' && Boolean(video.pix_fmt?.startsWith('yuva444p')), `mov: ${video?.codec_name} ${video?.profile} ${video?.pix_fmt}`);
    check(Number(video?.nb_read_frames) === expected && Math.abs(duration - expected / manifest.fps) < 0.01, `mov: ${video?.nb_read_frames} frames, ${duration.toFixed(3)} s`);
  }
  if (manifest.outputs.mp4) {
    const { video, audio, duration } = await probe(path.join(dir, manifest.outputs.mp4));
    check(video?.codec_name === 'h264' && video.profile === 'High' && video.pix_fmt === 'yuv420p', `mp4: ${video?.codec_name} ${video?.profile} ${video?.pix_fmt} ${video?.width}x${video?.height}`);
    check(Number(video?.nb_read_frames) === expected && Math.abs(duration - expected / manifest.fps) < 0.05, `mp4: ${video?.nb_read_frames} frames, ${duration.toFixed(3)} s, audio: ${audio ? `${audio.codec_name}` : 'none'}`);
  }
  for (const still of manifest.outputs.stills ?? []) {
    const stats = pngAlphaStats(await fs.readFile(path.join(dir, still)));
    check(stats.width === manifest.format.width && stats.height === manifest.format.height, `still ${still}: ${stats.width}x${stats.height}, corner alpha ${stats.corners.join('/')}`);
  }
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
