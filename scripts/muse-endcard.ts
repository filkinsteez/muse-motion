// Appends the Muse end card as a project's last beat after a hard cut: black Figma end card (7KJoATvRTQIpCjlAzWMmdw
// 8279:3511) whose blue script wordmark writes itself on (reference timing from Docs/muse_endcard.mp4, 1.2x faster)
// while sliding to center, then holds 1 s. Re-running replaces the beat and refreshes the assets.
// Recipe: cache/wordmark-endcard-recipe.md · covers: scripts/build-endcard-writeon.ts
// Usage: npx tsx scripts/muse-endcard.ts <project.muse.json>... [--dry-run]
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { REPO_ROOT } from '../server/render/paths';
import { CARD_BASE_FONT_PX, CARD_CAP_HEIGHT_EM } from '../src/compositions/beats/CardBeat';
import { FORMATS } from '../src/engine/formats';
import { parseProject, type Asset, type CardBeat } from '../src/engine/schema';

export const MUSE_ENDCARD_BEAT_ID = 'muse-endcard';
export const MUSE_ENDCARD_WRITEON_META = 'assets/brand/endcard/muse-wordmark-writeon.json';
const HOLD_SEC = 1;
/** Figma 8279:3511: the 584.943 × 208 wordmark centered on the 1920 × 1080 frame. */
const WORDMARK = { width: 584.943, height: 208 };
/** 16:9 headline size whose cap-height match draws the wordmark at its Figma size (fontSize 149 px × 0.7 × 1.9942 = 208 px). */
const FONT_SCALE_16X9 = 1.27;

export interface WriteOnMeta {
  fps: number;
  frames: number;
  coverSize: { width: number; height: number };
  slide: number[];
}

export function museEndCardAssets(meta: WriteOnMeta): Asset[] {
  return [
    {
      id: 'brand-muse-wordmark-figma',
      kind: 'image',
      path: 'assets/brand/endcard/muse-wordmark-union.svg',
      width: WORDMARK.width,
      height: WORDMARK.height,
      label: 'Muse script wordmark (Figma 7KJoATvRTQIpCjlAzWMmdw 8279:3511 › Union)',
      source: { type: 'file' },
    },
    {
      id: 'brand-muse-wordmark-writeon-cover',
      kind: 'image',
      path: 'assets/brand/endcard/muse-wordmark-writeon-cover.png',
      width: meta.coverSize.width,
      height: meta.coverSize.height * meta.frames,
      label: `Muse wordmark write-on covers (${meta.frames} × ${meta.fps} fps, from Docs/muse_endcard.mp4)`,
      source: { type: 'file' },
    },
    {
      id: 'brand-muse-endcard-footer-16x9',
      kind: 'image',
      path: 'assets/brand/endcard/muse-endcard-footer-16x9.svg',
      width: 1920,
      height: 1080,
      label: 'Muse end card footer: black, muse.ai/security-and-privacy, Meta logo (Figma 8279:3511)',
      source: { type: 'file' },
    },
  ];
}

/** Wordmark `scale` that, with the 16:9 font size, draws the wordmark exactly `WORDMARK.height` tall. */
export function museEndCardWordmarkScale(): number {
  const fontSize = Math.round(CARD_BASE_FONT_PX * FONT_SCALE_16X9 * Math.sqrt(FORMATS['16x9'].width / 1080));
  return Math.round((WORDMARK.height / (fontSize * CARD_CAP_HEIGHT_EM)) * 1e4) / 1e4;
}

export function museEndCardBeat(meta: WriteOnMeta, fps: number): CardBeat {
  const writeOnFrames = Math.ceil((meta.frames * fps) / meta.fps - 1e-6);
  return {
    id: MUSE_ENDCARD_BEAT_ID,
    label: 'Muse end card (wordmark write-on)',
    durationFrames: writeOnFrames + Math.round(fps * HOLD_SEC),
    enabled: true,
    type: 'card',
    text: '{{wordmark}}',
    background: '#000000',
    color: '#FFFFFF',
    reveal: 'none',
    fontScales: { '16x9': FONT_SCALE_16X9 },
    positions: { '16x9': { x: 960, y: 540 } },
    plate: 'brand-muse-endcard-footer-16x9',
    plateStyle: 'full',
    plateLayout: { '16x9': { mode: 'cover', scale: 1, offsetX: 0, offsetY: 0, fill: '#000000' } },
    wordmark: {
      asset: 'brand-muse-wordmark-figma',
      scale: museEndCardWordmarkScale(),
      writeOn: { cover: 'brand-muse-wordmark-writeon-cover', frames: meta.frames, fps: meta.fps, slide: meta.slide },
    },
  };
}

type RawBeat = Record<string, unknown> & { id: string; enabled?: boolean };
type RawProject = Record<string, unknown> & { fps: number; revision?: number; assets: Asset[]; beats: RawBeat[] };

/** Upserts the assets, drops the out-transition into the end card (hard cut), and (re)appends it as the last beat. */
export function applyMuseEndCard(raw: RawProject, meta: WriteOnMeta, now = new Date().toISOString()): RawProject {
  const fresh = museEndCardAssets(meta);
  const assets = raw.assets.map((a) => fresh.find((f) => f.id === a.id) ?? a);
  for (const a of fresh) if (!assets.some((x) => x.id === a.id)) assets.push(a);
  const beats = raw.beats.filter((b) => b.id !== MUSE_ENDCARD_BEAT_ID).map((b) => ({ ...b }));
  const previous = [...beats].reverse().find((b) => b.enabled !== false);
  if (previous) delete previous.outTransition;
  beats.push(museEndCardBeat(meta, raw.fps) as unknown as RawBeat);
  return { ...raw, revision: (raw.revision ?? 0) + 1, updatedAt: now, assets, beats };
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { 'dry-run': { type: 'boolean' } } });
  if (positionals.length === 0) {
    console.error('Usage: npx tsx scripts/muse-endcard.ts <project.muse.json>... [--dry-run]');
    return 1;
  }
  const meta = JSON.parse(await fs.readFile(path.join(REPO_ROOT, MUSE_ENDCARD_WRITEON_META), 'utf8')) as WriteOnMeta;
  for (const file of positionals) {
    const raw = JSON.parse(await fs.readFile(file, 'utf8')) as RawProject;
    const next = applyMuseEndCard(raw, meta);
    parseProject(next);
    const beat = next.beats[next.beats.length - 1]!;
    console.log(`${file}: r${raw.revision ?? 0} -> r${next.revision}, ${beat.id} ${String(beat.durationFrames)}f`);
    if (!values['dry-run']) await fs.writeFile(file, JSON.stringify(next, null, 2) + '\n');
  }
  return 0;
}

function samePath(a: string | undefined, b: string): boolean {
  if (!a) return false;
  try {
    return realpathSync(path.resolve(a)) === realpathSync(path.resolve(b));
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

if (samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    },
  );
}
