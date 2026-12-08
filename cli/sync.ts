// Reaction sync: each character's motion under the bubble cues, then cue snaps or a plate slide that lands bubbles on
// reactions. See USAGE below.
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { getBeatMotion, MotionError, type BeatMotion } from '../server/motion/analyze';
import { TYPING_LEAD_FRAMES } from '../src/engine/defaults';
import {
  applyTimingEdits,
  bestPlateTrim,
  DEFAULT_LEAD_FRAMES,
  DEFAULT_MIN_STRENGTH,
  DEFAULT_SNAP_WINDOW,
  snapLinesForBeat,
  snapLinesToReactions,
  timingEdits,
  type LineSnap,
  type SnapLine,
  type SnapResult,
  type TimingEdit,
  type TrimResult,
} from '../src/engine/motion';
import { parseProject, type Frame, type Project, type SceneBeat } from '../src/engine/schema';
import { labelCharacterZones } from '../src/engine/zones';

const USAGE = `Reaction sync: show each character's motion under the bubble cues, then snap cues to reactions or slide the plate.

Usage:
  npm run sync -- <project.muse.json> [options]

Options:
  --beat <id>                 Scene beat (default: the first enabled scene with a video plate)
  --locale <id|all>           Locale whose timing to check (default: the project's default locale). Other locales only
                              move cues they retime themselves; the rest follow the base timing.
  --mode cues|plate|both      cues: move cues onto reactions (default). plate: slide the plate (plateTrimInFrame) so
                              reactions land on the existing cues. both: best plate trim, then snap cues to it.
  --apply                     Write the proposal to the project (takes .fixture-lock; changes only those keys)
  --lead <frames>             Bubble pops this many frames before the reaction starts (default ${DEFAULT_LEAD_FRAMES})
  --window <frames>           A cue moves at most this far (default ${DEFAULT_SNAP_WINDOW})
  --min-gap <frames>          Minimum spacing between cues (default 0.5 s)
  --read-spacing preserve|off Keep each cue's read time before the next pops (default preserve)
  --label-zones               First write each character zone's participant and part (from the position fallback)
                              into the project; writes even without --apply, and only those two keys
  --refresh                   Re-run the motion analysis instead of using cache/motion
  --frames-per-col <n>        Chart resolution (default 2 for cues, 3 for the plate)
  --json                      Print the analysis and proposal as JSON instead of charts
  -h, --help                  Show this help`;

const OPTIONS = {
  beat: { type: 'string' },
  locale: { type: 'string' },
  mode: { type: 'string', default: 'cues' },
  apply: { type: 'boolean', default: false },
  lead: { type: 'string' },
  window: { type: 'string' },
  'min-gap': { type: 'string' },
  'read-spacing': { type: 'string', default: 'preserve' },
  'label-zones': { type: 'boolean', default: false },
  refresh: { type: 'boolean', default: false },
  'frames-per-col': { type: 'string' },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

type Mode = 'cues' | 'plate' | 'both';

class UsageError extends Error {}

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK_DIR = path.join(REPO_ROOT, '.fixture-lock');
const LOCK_TIMEOUT_MS = 120_000;
const BARS = '▁▂▃▄▅▆▇█';
const LABEL_W = 24;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function intOption(value: string | undefined, flag: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new UsageError(`${flag} expects a whole number of frames >= 0; got "${value}"`);
  return n;
}

async function loadProject(file: string): Promise<{ raw: Record<string, unknown>; project: Project }> {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`Could not read ${display(file)}: ${errorMessage(err)}`);
  }
  return { raw, project: parseProject(raw) };
}

function display(file: string): string {
  const rel = path.relative(process.cwd(), file);
  return rel && !rel.startsWith('..') ? rel : file;
}

function pickBeat(project: Project, id: string | undefined): SceneBeat {
  if (id) {
    const beat = project.beats.find((b) => b.id === id);
    if (!beat) throw new UsageError(`No beat "${id}". Beats: ${project.beats.map((b) => b.id).join(', ')}`);
    if (beat.type !== 'scene') throw new UsageError(`Beat "${id}" is a ${beat.type} beat; reaction sync needs a scene beat`);
    return beat;
  }
  const scene = project.beats.find(
    (b): b is SceneBeat => b.type === 'scene' && b.enabled !== false && project.assets.some((a) => a.id === b.plate && a.kind === 'video'),
  );
  if (!scene) throw new UsageError('No enabled scene beat with a video plate; pass --beat <id>');
  return scene;
}

// ---------- charts ----------

const pad = (text: string, width: number) => (text.length >= width ? text.slice(0, width - 1) + ' ' : text + ' '.repeat(width - text.length));

function columns(from: Frame, to: Frame, fpc: number): number {
  return Math.max(1, Math.ceil((to - from) / fpc));
}

function sparkline(track: number[], from: Frame, to: Frame, fpc: number): string {
  let s = '';
  for (let f = from; f < to; f += fpc) {
    let v = 0;
    for (let k = f; k < Math.min(to, f + fpc); k++) v = Math.max(v, track[k] ?? 0);
    s += BARS[Math.min(BARS.length - 1, Math.floor(v * BARS.length))];
  }
  return s;
}

function markerRow(from: Frame, to: Frame, fpc: number, marks: { frame: Frame; char: string }[], fill = ' '): string {
  const row = new Array<string>(columns(from, to, fpc)).fill(fill);
  for (const m of marks) {
    const c = Math.floor((m.frame - from) / fpc);
    if (c >= 0 && c < row.length) row[c] = m.char;
  }
  return row.join('');
}

function axis(from: Frame, to: Frame, fpc: number, fps: number): [string, string] {
  const width = columns(from, to, fpc);
  const labels = new Array<string>(width).fill(' ');
  const ticks = new Array<string>(width).fill(' ');
  for (let f = Math.ceil(from / fps) * fps; f < to; f += fps) {
    const c = Math.floor((f - from) / fpc);
    ticks[c] = '|';
    const text = String(f);
    if (c + text.length > width) continue;
    for (let k = 0; k < text.length; k++) labels[c + k] = text[k]!;
  }
  return [labels.join(''), ticks.join('')];
}

const cueChar = (index: number) => (index < 9 ? String(index + 1) : String.fromCharCode(97 + index - 9));
const onsetChar = (strength: number) => (strength >= 0.6 ? '▲' : strength >= DEFAULT_MIN_STRENGTH ? '△' : '·');
const popFrame = (line: Pick<SnapLine, 'inFrame' | 'typing'>, inFrame = line.inFrame) => inFrame - (line.typing ? TYPING_LEAD_FRAMES : 0);

interface Ctx {
  project: Project;
  beat: SceneBeat;
  motion: BeatMotion;
  fps: number;
  label: (participant: string) => string;
  lineNo: (lineId: string) => number;
}

/** Motion under the cues for the beat window: per participant a sparkline, its reaction onsets, and its cues. */
function beatChart(ctx: Ctx, lines: SnapLine[], result: SnapResult | undefined, trim: Frame, fpc: number): string[] {
  const { motion, beat, fps } = ctx;
  const from = 0;
  const to = beat.durationFrames;
  const out: string[] = [];
  const [labels, ticks] = axis(from, to, fpc, fps);
  out.push(`${pad('beat frame', LABEL_W)}${labels}`, `${' '.repeat(LABEL_W)}${ticks}`);
  const snapById = new Map(result?.lines.map((s) => [s.lineId, s]));
  for (const participant of motion.participants) {
    const track = motion.tracks[participant] ?? [];
    const shifted = Array.from({ length: to }, (_, f) => track[f + trim] ?? 0);
    const mine = lines.filter((l) => l.speaker === participant);
    out.push(`${pad(`${ctx.label(participant)}  motion`, LABEL_W)}${sparkline(shifted, from, to, fpc)}`);
    const onsets = motion.events.filter((e) => e.participant === participant).map((e) => ({ frame: e.plateFrame - trim, char: onsetChar(e.strength) }));
    out.push(`${pad('  reactions', LABEL_W)}${markerRow(from, to, fpc, onsets)}`);
    out.push(`${pad('  cues now', LABEL_W)}${markerRow(from, to, fpc, mine.map((l) => ({ frame: popFrame(l), char: cueChar(ctx.lineNo(l.id)) })))}`);
    if (result?.changed) {
      const moved = mine.map((l) => ({ frame: popFrame(l, snapById.get(l.id)?.to ?? l.inFrame), char: cueChar(ctx.lineNo(l.id)) }));
      out.push(`${pad('  cues snapped', LABEL_W)}${markerRow(from, to, fpc, moved)}`);
    }
  }
  return out;
}

/** The whole plate: motion and onsets per participant, and the beat window (with its cues) at the current / best trim. */
function plateChart(ctx: Ctx, lines: SnapLine[], trims: { label: string; trim: Frame }[], fpc: number): string[] {
  const { motion, beat, fps } = ctx;
  const to = motion.plateFrameCount;
  const out: string[] = [];
  const [labels, ticks] = axis(0, to, fpc, fps);
  out.push(`${pad('plate frame', LABEL_W)}${labels}`, `${' '.repeat(LABEL_W)}${ticks}`);
  for (const participant of motion.participants) {
    out.push(`${pad(`${ctx.label(participant)}  motion`, LABEL_W)}${sparkline(motion.tracks[participant] ?? [], 0, to, fpc)}`);
    const onsets = motion.events.filter((e) => e.participant === participant).map((e) => ({ frame: e.plateFrame, char: onsetChar(e.strength) }));
    out.push(`${pad('  reactions', LABEL_W)}${markerRow(0, to, fpc, onsets)}`);
  }
  const seen = new Set<string>();
  for (const { label, trim } of trims) {
    const key = `${label}:${trim}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const end = Math.min(to, trim + beat.durationFrames) - 1;
    const marks = [
      ...Array.from({ length: Math.max(0, end - trim + 1) }, (_, k) => ({ frame: trim + k, char: '─' })),
      { frame: trim, char: '[' },
      { frame: end, char: ']' },
      ...lines.map((l) => ({ frame: popFrame(l) + trim, char: cueChar(ctx.lineNo(l.id)) })),
    ];
    out.push(`${pad(label, LABEL_W)}${markerRow(0, to, fpc, marks)}`);
  }
  return out;
}

// ---------- tables ----------

function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
}

function describeSnap(ctx: Ctx, s: LineSnap, lead: Frame, window: Frame): string {
  const who = ctx.label(s.speaker);
  switch (s.status) {
    case 'snapped':
      return `snapped: pops ${lead}f before ${who}'s reaction`;
    case 'aligned':
      return `already on ${who}'s reaction (${s.residual === 0 ? 'exact' : `${Math.abs(s.residual!)}f ${s.residual! > 0 ? 'late' : 'early'}`})`;
    case 'partial':
      return `${Math.abs(s.residual!)}f ${s.residual! > 0 ? 'late' : 'early'}: gaps / read times stop it short`;
    case 'pushed':
      return 'moved to keep gaps / read times next to a snapped cue';
    case 'kept':
      return s.note.startsWith('locked') ? 'locked: follows the base timing' : `${who}'s ${s.note}`;
    case 'no-reaction':
      return `no ${who} reaction within ±${window}f`;
  }
}

function onsetText(o: LineSnap['onset']): string {
  return o ? `beat ${o.beatFrame} (plate ${o.plateFrame}) ${o.strength.toFixed(2)}${o.part ? ` ${o.part}` : ''}` : '—';
}

function cueTable(ctx: Ctx, result: SnapResult): string[] {
  const rows = [['#', 'line', 'speaker', 'in now', '→ new', 'Δ', 'reaction onset', 'conf', 'status']];
  for (const s of result.lines) {
    rows.push([
      String(ctx.lineNo(s.lineId) + 1),
      s.lineId,
      ctx.label(s.speaker),
      String(s.from),
      String(s.to),
      signed(s.delta),
      onsetText(s.onset),
      s.onset ? s.confidence.toFixed(2) : '—',
      describeSnap(ctx, s, result.lead, result.window),
    ]);
  }
  return table(rows, [false, false, false, true, true, true, false, true, false]);
}

function trimTable(ctx: Ctx, result: TrimResult, lines: SnapLine[]): string[] {
  const ids = [...new Set(lines.map((l) => l.id))];
  const rows = [['trim', 'score', ...ids.map((id) => `${cueChar(ctx.lineNo(id))} ${id}`)]];
  const list = [
    { tag: 'now', c: result.current },
    ...(result.best.trim !== result.current.trim ? [{ tag: 'best', c: result.best }] : []),
    ...result.alternatives.map((c) => ({ tag: '', c })),
  ];
  for (const { tag, c } of list) {
    const cells = ids.map((id) => {
      const matches = c.lines.filter((l) => l.lineId === id);
      const best = matches.sort((a, b) => b.alignment - a.alignment)[0];
      if (!best?.onset) return '—';
      const off = best.residual === 0 ? 'on cue' : `${Math.abs(best.residual!)}f ${best.residual! > 0 ? 'late' : 'early'}`;
      return `${off} (plate ${best.onset.plateFrame}, ${best.onset.strength.toFixed(2)})`;
    });
    rows.push([`${c.trim}${tag ? ` ${tag}` : ''}`, c.score.toFixed(2), ...cells]);
  }
  return table(rows, [false, true, ...ids.map(() => false)]);
}

function table(rows: string[][], right: boolean[]): string[] {
  const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => [...(r[c] ?? '')].length)));
  return rows.map((r) =>
    r
      .map((cell, c) => {
        const gap = ' '.repeat(widths[c]! - [...cell].length);
        return right[c] ? gap + cell : cell + gap;
      })
      .join('  ')
      .trimEnd(),
  );
}

// ---------- verdicts ----------

/** Moves this small are below what a viewer can see at 24 fps; they only tidy the lead. */
const NUDGE_FRAMES = 2;

function cueVerdict(result: SnapResult): { recommend: boolean; text: string } {
  if (!result.changed) return { recommend: false, text: 'nothing to change' };
  const gain = result.score.after - result.score.before;
  const moved = result.lines.filter((s) => s.delta !== 0);
  const shaky = moved.filter((s) => (s.status === 'pushed' ? Math.abs(s.delta) > 4 : s.confidence < 0.4));
  const parts = [`alignment ${result.score.before.toFixed(2)} → ${result.score.after.toFixed(2)}`];
  if (shaky.length) parts.push(`check by eye: ${shaky.map((s) => `${s.lineId} (${s.status}, ${signed(s.delta)}f${s.onset ? `, conf ${s.confidence.toFixed(2)}` : ''})`).join(', ')}`);
  if (moved.every((s) => Math.abs(s.delta) <= NUDGE_FRAMES)) parts.push(`only ±${NUDGE_FRAMES}f nudges: the cues already sit on their reactions`);
  return { recommend: gain >= 0.15 && shaky.length === 0 && moved.some((s) => Math.abs(s.delta) > NUDGE_FRAMES), text: parts.join('; ') };
}

function trimVerdict(result: TrimResult): { recommend: boolean; text: string } {
  if (result.best.trim === result.current.trim) return { recommend: false, text: `trim ${result.current.trim} is already the best (score ${result.current.score.toFixed(2)})` };
  const gain = result.best.score - result.current.score;
  const matched = (c: TrimResult['best']) => new Set(c.lines.filter((l) => l.alignment > 0).map((l) => l.lineId));
  const lost = [...matched(result.current)].filter((id) => !matched(result.best).has(id));
  const small = Math.abs(result.best.trim - result.current.trim) <= NUDGE_FRAMES;
  const text = `score ${result.current.score.toFixed(2)} → ${result.best.score.toFixed(2)}${lost.length ? `; loses ${lost.join(', ')}` : ''}${small ? `; a ${Math.abs(result.best.trim - result.current.trim)}f slide only tidies the lead` : ''}`;
  return { recommend: gain >= 0.15 && lost.length === 0 && !small, text };
}

// ---------- writing ----------

async function withFixtureLock<T>(fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  let warned = false;
  for (;;) {
    try {
      await mkdir(LOCK_DIR);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (!warned && Date.now() - started > 4000) {
        console.log('Waiting for .fixture-lock (another worker is writing)…');
        warned = true;
      }
      if (Date.now() - started > LOCK_TIMEOUT_MS) throw new Error(`.fixture-lock is still held after ${LOCK_TIMEOUT_MS / 1000}s; if no one is writing, remove it (rmdir .fixture-lock)`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  try {
    return await fn();
  } finally {
    await rmdir(LOCK_DIR).catch(() => undefined);
  }
}

async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`);
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

type Json = Record<string, any>;

/** Timing the analysis saw, to refuse writing over a project that changed meanwhile. */
function timingSnapshot(project: Project, beat: SceneBeat): string {
  const b = project.beats.find((x) => x.id === beat.id) as SceneBeat | undefined;
  const conversation = project.conversations.find((c) => c.id === beat.conversation);
  return JSON.stringify({
    trim: b?.plateTrimInFrame ?? 0,
    start: b?.conversationStart ?? 0,
    lines: conversation?.lines.map((l) => [l.id, l.inFrame, l.outFrame ?? null]),
    locales: Object.fromEntries(Object.entries(project.locales).map(([k, v]) => [k, v.timing])),
  });
}

/** Re-reads the file under the lock, edits only the given keys, validates, and writes 2-space JSON. */
async function writeChanges(file: string, beat: SceneBeat, expected: string | undefined, edit: (raw: Json) => string[]): Promise<string[]> {
  return withFixtureLock(async () => {
    const raw = JSON.parse(await readFile(file, 'utf8')) as Json;
    if (expected !== undefined && timingSnapshot(parseProject(raw), beat) !== expected) {
      throw new Error(`${display(file)} changed while this ran (cue timing or trim); nothing written. Run again.`);
    }
    const changed = edit(raw);
    parseProject(raw);
    if (changed.length) await writeJsonAtomic(file, raw);
    return changed;
  });
}

function rawBeat(raw: Json, beatId: string): Json {
  const beat = (raw.beats as Json[] | undefined)?.find((b) => b.id === beatId);
  if (!beat) throw new Error(`Beat "${beatId}" disappeared from the file`);
  return beat;
}

function applyTimingToRaw(raw: Json, edits: TimingEdit[]): string[] {
  const changed: string[] = [];
  for (const e of edits) {
    if (e.locale === undefined) {
      const line = (raw.conversations as Json[]).find((c) => c.id === e.conversationId)?.lines?.find((l: Json) => l.id === e.lineId);
      if (!line) throw new Error(`Line ${e.conversationId}/${e.lineId} not found`);
      line.inFrame = e.inFrame;
      if (e.outFrame === undefined) delete line.outFrame;
      else line.outFrame = e.outFrame;
      changed.push(`conversations.${e.conversationId}.lines.${e.lineId}: inFrame ${e.inFrame}${e.outFrame !== undefined ? `, outFrame ${e.outFrame}` : ''}`);
    } else {
      raw.locales ??= {};
      raw.locales[e.locale] ??= {};
      raw.locales[e.locale].timing ??= {};
      raw.locales[e.locale].timing[e.lineId] = e.outFrame === undefined ? { inFrame: e.inFrame } : { inFrame: e.inFrame, outFrame: e.outFrame };
      changed.push(`locales.${e.locale}.timing.${e.lineId}: inFrame ${e.inFrame}${e.outFrame !== undefined ? `, outFrame ${e.outFrame}` : ''}`);
    }
  }
  return changed;
}

// ---------- main ----------

async function main(argv: string[]): Promise<number> {
  let values: Record<string, string | boolean | undefined>;
  let positionals: string[];
  try {
    const parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
    values = parsed.values as Record<string, string | boolean | undefined>;
    positionals = parsed.positionals;
  } catch (err) {
    console.error(`${errorMessage(err)}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  if (positionals.length !== 1) {
    console.error(`Give exactly one project file.\n\n${USAGE}`);
    return 2;
  }

  const file = path.resolve(process.cwd(), positionals[0]!);
  let { project } = await loadProject(file);
  const mode = values.mode as Mode;
  if (!['cues', 'plate', 'both'].includes(mode)) throw new UsageError(`--mode must be cues, plate, or both; got "${mode}"`);
  const readSpacing = values['read-spacing'] as string;
  if (readSpacing !== 'preserve' && readSpacing !== 'off') throw new UsageError(`--read-spacing must be preserve or off; got "${readSpacing}"`);
  const lead = intOption(values.lead as string | undefined, '--lead', DEFAULT_LEAD_FRAMES);
  const window = intOption(values.window as string | undefined, '--window', DEFAULT_SNAP_WINDOW);
  const minGap = intOption(values['min-gap'] as string | undefined, '--min-gap', Math.round(project.fps * 0.5));
  const fpcOption = values['frames-per-col'] === undefined ? undefined : Math.max(1, intOption(values['frames-per-col'] as string, '--frames-per-col', 2));
  const json = Boolean(values.json);
  const log = (...lines: string[]) => {
    if (!json) for (const line of lines) console.log(line);
  };

  let beat = pickBeat(project, values.beat as string | undefined);
  const localeArg = (values.locale as string | undefined) ?? project.defaultLocale;
  const known = [project.defaultLocale, ...Object.keys(project.locales).filter((l) => l !== project.defaultLocale)];
  const locales = localeArg === 'all' ? known : [localeArg];
  for (const l of locales) if (!known.includes(l)) throw new UsageError(`Unknown locale "${l}". Locales: ${known.join(', ')}`);

  if (values['label-zones']) {
    const labeled = labelCharacterZones(project, beat);
    const changed = await writeChanges(file, beat, undefined, (raw) => {
      const zones = rawBeat(raw, beat.id).characterZones as Json[] | undefined;
      if (!zones || zones.length !== labeled.length) throw new Error('characterZones changed while this ran; nothing written');
      const out: string[] = [];
      zones.forEach((z, i) => {
        const { participant, part } = labeled[i]!;
        if (z.participant === participant && z.part === part) return;
        z.participant = participant;
        z.part = part;
        out.push(`beats.${beat.id}.characterZones[${i}]: ${participant} ${part}`);
      });
      return out;
    });
    log(changed.length ? `Labeled zones in ${display(file)}:\n  ${changed.join('\n  ')}` : 'Zones already labeled.');
    ({ project } = await loadProject(file));
    beat = pickBeat(project, beat.id);
  }

  const label = (id: string) => project.participants.find((p) => p.id === id)?.ownerLabel || id;
  const conversation = project.conversations.find((c) => c.id === beat.conversation);
  const lineNo = (id: string) => Math.max(0, conversation?.lines.findIndex((l) => l.id === id) ?? 0);
  const motion = await getBeatMotion(REPO_ROOT, project, beat.id, {
    refresh: Boolean(values.refresh),
    onAnalyze: ({ assetId, path: p }) => log(`Analyzing ${assetId} (${p}) at ${project.fps} fps…`),
  });
  const ctx: Ctx = { project, beat, motion, fps: project.fps, label, lineNo };
  const trimNow = motion.trimIn;

  log(
    `\n${project.name} · ${beat.id} (${beat.durationFrames}f) · plate ${motion.assetId}: ${motion.plateFrameCount} frames, trim ${trimNow} → plate ${trimNow}–${trimNow + beat.durationFrames - 1}`,
    `Motion: ${motion.cached ? 'cached' : `analyzed in ${(motion.analysis.elapsedMs / 1000).toFixed(1)}s`} (cache/motion/${motion.key}.json), ${motion.analysis.width}x${motion.analysis.height} gray over plate px ${motion.analysis.crop.x},${motion.analysis.crop.y} ${motion.analysis.crop.width}x${motion.analysis.crop.height}`,
    `Zones: ${motion.participants
      .map((p) => {
        const zones = motion.zones.filter((z) => z.participant === p);
        const how = zones.every((z) => z.assignedBy === 'label') ? 'labeled' : `by ${[...new Set(zones.map((z) => z.assignedBy))].join('/')}`;
        return `${label(p)} (${p}) ← ${zones.map((z) => z.part).join(', ')} [${how}]`;
      })
      .join(' · ')}`,
    `Reactions (plate frame, strength, part): ${motion.participants
      .map((p) => `${label(p)}: ${motion.events.filter((e) => e.participant === p).map((e) => `${e.plateFrame} ${e.strength.toFixed(2)} ${e.part ?? ''}`.trim()).join(', ') || 'none'}`)
      .join(' · ')}`,
    `Legend: ▁▂▃▄▅▆▇█ motion 0..1 (heads weigh most) · ▲ strong / △ weak reaction onset · digits = cues (where the bubble pops)`,
  );

  const output: Json = { project: project.id, beat: beat.id, mode, locales, motion: { ...motion, tracks: undefined } };
  let trim = trimNow;
  let trimChange: { from: Frame; to: Frame } | undefined;
  let edits: TimingEdit[] = [];
  const verdicts: { what: string; recommend: boolean; text: string }[] = [];

  if (mode === 'plate' || mode === 'both') {
    const lines = locales.flatMap((l) => snapLinesForBeat(project, beat, l).map((line) => ({ ...line, weight: 1 / locales.length })));
    const result = bestPlateTrim(lines, motion, { lead, beatDuration: beat.durationFrames });
    output.plate = result;
    const fpc = fpcOption ?? 3;
    const unique = snapLinesForBeat(project, beat, locales[0]!);
    log(
      `\nPlate slide (${locales.join(', ')}): trims ${result.range[0]}–${result.range[1]} keep the whole beat on the plate · lead ${lead}f · ${fpc} frames per column`,
      ...plateChart(ctx, unique, [
        { label: `window now (trim ${trimNow})`, trim: trimNow },
        { label: `window best (trim ${result.best.trim})`, trim: result.best.trim },
      ], fpc),
      '',
      ...trimTable(ctx, result, unique),
    );
    const verdict = trimVerdict(result);
    verdicts.push({ what: 'plate', ...verdict });
    if (result.best.trim !== trimNow) trimChange = { from: trimNow, to: result.best.trim };
    if (mode === 'both') trim = result.best.trim;
  }

  if (mode === 'cues' || mode === 'both') {
    let working = project;
    output.cues = {};
    for (const locale of locales) {
      const workingBeat = working.beats.find((b) => b.id === beat.id) as SceneBeat;
      const lines = snapLinesForBeat(working, workingBeat, locale, { lockBaseTiming: true });
      const result = snapLinesToReactions(lines, motion, {
        fps: project.fps,
        locale,
        readingSpeed: project.readingSpeed,
        beatDuration: beat.durationFrames,
        lead,
        window,
        minGap,
        readSpacing,
        trimIn: trim,
      });
      output.cues[locale] = result;
      const fpc = fpcOption ?? 2;
      const locked = lines.filter((l) => l.locked).length;
      log(
        `\nCue snap · ${locale} · trim ${trim} · lead ${lead}f · window ±${window}f · min gap ${minGap}f · read spacing ${readSpacing} · ${fpc} frames per column`,
        ...beatChart(ctx, lines, result, trim, fpc),
        '',
        ...cueTable(ctx, result),
        ...(locked ? [`(${locked} ${locale} cue${locked === 1 ? '' : 's'} follow the base timing and stay put; snap ${project.defaultLocale} to move them)`] : []),
      );
      const verdict = cueVerdict(result);
      verdicts.push({ what: `cues ${locale}`, ...verdict });
      const localeEdits = timingEdits(working, workingBeat, locale, result.lines);
      working = applyTimingEdits(working, localeEdits);
      edits = [...edits, ...localeEdits];
    }
  } else if (trimChange) {
    const lines = snapLinesForBeat(project, beat, locales[0]!);
    log(`\nAt the best trim (${trim = trimChange.to}), ${locales[0]}:`, ...beatChart(ctx, lines, undefined, trim, fpcOption ?? 2));
  }

  log('');
  for (const v of verdicts) log(`${v.recommend ? 'Recommended' : 'Not clearly better'} (${v.what}): ${v.text}`);
  output.verdicts = verdicts;
  output.changes = { trim: trimChange, edits };

  const hasChanges = Boolean(trimChange) || edits.length > 0;
  if (!hasChanges) {
    log('No changes to write.');
  } else if (!values.apply) {
    log(`Dry run: nothing written. Re-run with --apply to write ${[trimChange ? `plateTrimInFrame ${trimChange.from} → ${trimChange.to}` : '', edits.length ? `${edits.length} cue time${edits.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')}.`);
  } else {
    const changed = await writeChanges(file, beat, timingSnapshot(project, beat), (raw) => {
      const out: string[] = [];
      if (trimChange) {
        rawBeat(raw, beat.id).plateTrimInFrame = trimChange.to;
        out.push(`beats.${beat.id}.plateTrimInFrame: ${trimChange.from} → ${trimChange.to}`);
      }
      return [...out, ...applyTimingToRaw(raw, edits)];
    });
    output.written = changed;
    log(`Wrote ${display(file)}:\n  ${changed.join('\n  ')}`);
  }
  if (json) console.log(JSON.stringify(output, null, 2));
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    if (err instanceof UsageError) {
      console.error(`${err.message}\n\nRun with --help for usage.`);
      process.exitCode = 2;
    } else {
      console.error(err instanceof MotionError ? `Motion analysis: ${err.message}` : errorMessage(err));
      process.exitCode = 1;
    }
  },
);
