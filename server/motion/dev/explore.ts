// Dev probe for tuning the motion analysis: per-zone raw energies, tracks, and onsets for one scene beat.
//   npx tsx server/motion/dev/explore.ts [projects/x.muse.json] [--beat agents-scene] [--refresh]
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseProject } from '../../../src/engine/schema';
import { getBeatMotion, type PlateMotion } from '../analyze';
import { percentile } from '../signal';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const { values, positionals } = parseArgs({
  options: { beat: { type: 'string', default: 'agents-scene' }, refresh: { type: 'boolean', default: false } },
  allowPositionals: true,
});
const file = path.resolve(positionals[0] ?? path.join(root, 'projects/parents-school-pickup.muse.json'));
const project = parseProject(JSON.parse(await readFile(file, 'utf8')));
const m = await getBeatMotion(root, project, values.beat, { refresh: values.refresh });
const full = JSON.parse(await readFile(path.join(root, 'cache', 'motion', `${m.key}.json`), 'utf8')) as PlateMotion;

const BARS = ' ▁▂▃▄▅▆▇█';
const spark = (v: number[], max = 1, step = 2) => {
  let s = '';
  for (let i = 0; i < v.length; i += step) {
    const x = Math.max(...v.slice(i, i + step));
    s += BARS[Math.min(8, Math.max(0, Math.round((x / Math.max(max, 1e-6)) * 8)))];
  }
  return s;
};
const stats = (e: number[]) => ['p10', 'p50', 'p95'].map((k, i) => `${k} ${percentile(e, [0.1, 0.5, 0.95][i]!).toFixed(2)}`).join(' ') + ` max ${Math.max(...e).toFixed(2)}`;

console.log(`analysis ${m.analysis.elapsedMs} ms (cached ${m.cached}), ${m.plateFrameCount} frames, crop`, m.analysis.crop, `→ ${m.analysis.width}x${m.analysis.height}`);
console.log('background'.padEnd(16), stats(full.background));
console.log(''.padEnd(16), spark(full.background, Math.max(...full.background)));
full.zones.forEach((z, i) => {
  const e = full.zoneEnergy[i]!;
  console.log(`${z.participant}/${z.part}`.padEnd(16), stats(e));
  console.log(''.padEnd(16), spark(e, Math.max(...e)));
});
console.log('scales', m.analysis.scales);
for (const p of m.participants) {
  console.log(`${p} track`.padEnd(16), spark(m.tracks[p]!));
  const marks = Array.from({ length: Math.ceil(m.plateFrameCount / 2) }, () => ' ');
  for (const e of m.events.filter((x) => x.participant === p)) marks[Math.floor(e.plateFrame / 2)] = e.strength >= 0.6 ? '▲' : '^';
  console.log(''.padEnd(16), marks.join(''));
}
let axis = '';
for (let f = 0; f < m.plateFrameCount; f += 2) axis += f % 24 === 0 ? '|' : ' ';
console.log('plate s'.padEnd(16), axis);
for (const e of m.events) console.log(`  ${e.participant} onset ${e.plateFrame} strength ${e.strength} part ${e.part} peak ${e.peakFrame} end ${e.endFrame}`);
