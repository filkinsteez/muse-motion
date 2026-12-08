// Exact pixel comparison of two folders of same-named PNGs (e.g. two `npm run snap` outputs).
//   npx tsx src/ui/dev/compareDirs.ts <dirA> <dirB> [--heatmaps <outDir>]
// Exits 1 when any image differs or is missing from <dirB>.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { diffPng } from './pixelDiff';

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { heatmaps: { type: 'string' } } });
  const [dirA, dirB] = positionals;
  if (!dirA || !dirB) throw new Error('usage: compareDirs.ts <dirA> <dirB> [--heatmaps <outDir>]');
  const names = (await readdir(dirA)).filter((name) => name.endsWith('.png')).sort();
  if (!names.length) throw new Error(`No PNGs in ${dirA}`);
  if (values.heatmaps) await mkdir(values.heatmaps, { recursive: true });
  let failures = 0;
  for (const name of names) {
    const other = await readFile(path.join(dirB, name)).catch(() => undefined);
    if (!other) {
      failures++;
      console.log(`${name}: missing from ${dirB}`);
      continue;
    }
    const { diff, heatmap } = diffPng(await readFile(path.join(dirA, name)), other);
    if (diff.changed) failures++;
    console.log(`${name}: ${diff.changed} of ${diff.width * diff.height} pixels differ (max channel delta ${diff.maxDelta})`);
    if (heatmap && values.heatmaps) await writeFile(path.join(values.heatmaps, name.replace(/\.png$/, '_diff.png')), heatmap);
  }
  console.log(failures ? `${failures} of ${names.length} images differ` : `All ${names.length} images are identical`);
  process.exitCode = failures ? 1 : 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
