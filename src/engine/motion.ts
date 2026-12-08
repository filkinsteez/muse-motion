import { TYPING_LEAD_FRAMES } from './defaults.js';
import { minReadFrames } from './readingTime.js';
import type { Frame, Locale, Project, ReadingSpeed, SceneBeat, ZonePart } from './schema.js';
import { resolveLines } from './timeline.js';
import type { ResolvedZone } from './zones.js';

export const MOTION_VERSION = 1;

/** A reaction onset: the first frame of a rise in a participant's motion track. */
export interface MotionEvent {
  participant: string;
  /** Plate frame at the project fps. Beat frame = plateFrame − trimIn. */
  plateFrame: Frame;
  /** Rise height on the normalized track, 0..1. */
  strength: number;
  peakFrame?: Frame;
  /** Exclusive end of the movement. */
  endFrame?: Frame;
  /** The zone part that moved most during the rise. */
  part?: ZonePart;
}

/** GET /api/motion: one scene beat's plate, analyzed per participant. */
export interface MotionData {
  version: number;
  projectId?: string;
  beatId?: string;
  assetId?: string;
  fps: number;
  plateFrameCount: Frame;
  /** The beat's plateTrimInFrame: beat frame b shows plate frame b + trimIn. */
  trimIn: Frame;
  beatDuration?: Frame;
  participants?: string[];
  /** participant → motion 0..1 per plate frame (index = plate frame). */
  tracks: Record<string, number[]>;
  events: MotionEvent[];
  zones?: ResolvedZone[];
  cached?: boolean;
  analyzedAt?: string;
}

export const DEFAULT_LEAD_FRAMES = 3;
export const DEFAULT_SNAP_WINDOW = 18;
/** Alignment falls off linearly to zero at tolerance + 1 frames from the target. */
export const DEFAULT_TOLERANCE = 2;
export const DEFAULT_MIN_STRENGTH = 0.25;
/**
 * Alignment a cue gives up to move the full window. With the threshold below, a strong reaction (0.6+) can pull a cue
 * the whole ±18f window, a weak one (0.3) only ~11f.
 */
export const DEFAULT_MOVE_COST = 0.4;
/** Flat cost of moving a cue at all, so near-zero gains leave it where it is. */
export const DEFAULT_MOVE_THRESHOLD = 0.05;

export const plateToBeat = (plateFrame: Frame, trimIn: Frame): Frame => plateFrame - trimIn;
export const beatToPlate = (beatFrame: Frame, trimIn: Frame): Frame => beatFrame + trimIn;

/** One cue as the snapper sees it, in beat frames (conversationStart and locale timing applied). */
export interface SnapLine {
  id: string;
  speaker: string;
  text: string;
  inFrame: Frame;
  /** Explicit out point; undefined = holds until the beat ends. */
  outFrame?: Frame;
  typing?: boolean;
  /** Weight in alignment scores (default 1). */
  weight?: number;
  /** The cue can't move (e.g. a locale cue that follows the base timing); it still constrains its neighbors. */
  locked?: boolean;
}

export interface AlignOptions {
  /** The bubble pops this many frames before the reaction starts. */
  lead?: Frame;
  tolerance?: Frame;
  /** Onsets weaker than this are ignored. */
  minStrength?: number;
  /** Plate trim to evaluate (default motion.trimIn). */
  trimIn?: Frame;
}

export interface SnapOptions extends AlignOptions {
  fps: number;
  locale: Locale;
  readingSpeed: ReadingSpeed;
  beatDuration: Frame;
  /** A cue moves at most this many frames. */
  window?: Frame;
  /** Consecutive cues stay at least this far apart (default 0.5 s), unless they already were closer. */
  minGap?: Frame;
  /**
   * 'preserve' (default): a cue keeps its minimum read time before the next cue pops, or what it already had if that
   * was less. 'off': only minGap applies between cues.
   */
  readSpacing?: 'preserve' | 'off';
  /** Alignment given up to move a cue the full window; keeps cues put when a reaction is only marginally better. */
  moveCost?: number;
  /** Flat alignment cost of moving a cue at all (default 0.05). */
  moveThreshold?: number;
}

export interface MatchedOnset {
  plateFrame: Frame;
  beatFrame: Frame;
  strength: number;
  part?: ZonePart;
}

export type SnapStatus = 'snapped' | 'partial' | 'aligned' | 'kept' | 'pushed' | 'no-reaction';

export interface LineSnap {
  lineId: string;
  speaker: string;
  from: Frame;
  to: Frame;
  delta: Frame;
  /** Explicit out point before / after (moves with the in point). */
  outFrom?: Frame;
  outTo?: Frame;
  onset?: MatchedOnset;
  /** to − (onset beat frame − lead): 0 means the bubble pops exactly `lead` frames before the reaction. */
  residual?: Frame;
  /** 0..1: onset strength × closeness × how clearly it beats rival onsets in the window. */
  confidence: number;
  /** Alignment 0..1 before / after. */
  alignmentBefore: number;
  alignmentAfter: number;
  /** Onsets of this speaker inside the window. */
  candidates: number;
  status: SnapStatus;
  note: string;
}

export interface SnapResult {
  trimIn: Frame;
  lead: Frame;
  window: Frame;
  /** Input order. */
  lines: LineSnap[];
  /** Weighted mean alignment 0..1. */
  score: { before: number; after: number };
  changed: boolean;
}

interface Target {
  frame: Frame;
  onset: MotionEvent;
}

const kernel = (distance: number, tolerance: number) => Math.max(0, 1 - Math.abs(distance) / (tolerance + 1));
const typingLead = (line: Pick<SnapLine, 'typing'>) => (line.typing ? TYPING_LEAD_FRAMES : 0);

/** In-frames at which `line`'s bubble would pop `lead` frames before each of its speaker's reactions. */
function targetsFor(line: SnapLine, motion: Pick<MotionData, 'events'>, trimIn: Frame, lead: Frame, minStrength: number): Target[] {
  return motion.events
    .filter((e) => e.participant === line.speaker && e.strength >= minStrength)
    .map((e) => ({ frame: plateToBeat(e.plateFrame, trimIn) - lead + typingLead(line), onset: e }));
}

function bestTarget(x: Frame, targets: Target[], tolerance: number): { value: number; target?: Target } {
  let value = 0;
  let target: Target | undefined;
  for (const t of targets) {
    const v = t.onset.strength * kernel(x - t.frame, tolerance);
    if (v > value || (v === value && v > 0 && target && Math.abs(x - t.frame) < Math.abs(x - target.frame))) {
      value = v;
      target = t;
    }
  }
  return { value, target };
}

function weightedMean(values: number[], weights: number[]): number {
  const total = weights.reduce((s, w) => s + w, 0);
  return total > 0 ? values.reduce((s, v, i) => s + v * weights[i]!, 0) / total : 0;
}

/** How well each cue already lands on a reaction of its speaker: weighted mean 0..1 plus per-line values. */
export function alignmentScore(lines: SnapLine[], motion: Pick<MotionData, 'events' | 'trimIn'>, opts: AlignOptions = {}): { score: number; lines: number[] } {
  const trimIn = opts.trimIn ?? motion.trimIn;
  const lead = opts.lead ?? DEFAULT_LEAD_FRAMES;
  const tolerance = opts.tolerance ?? DEFAULT_TOLERANCE;
  const minStrength = opts.minStrength ?? DEFAULT_MIN_STRENGTH;
  const values = lines.map((line) => bestTarget(line.inFrame, targetsFor(line, motion, trimIn, lead, minStrength), tolerance).value);
  return { score: weightedMean(values, lines.map((l) => l.weight ?? 1)), lines: values };
}

/**
 * Proposes new in-frames so each cue's bubble pops `lead` frames before its speaker's nearest reaction onset within
 * ±window. Solved jointly (dynamic programming over integer frames), so cues never reorder, keep minGap between them,
 * keep their read time before the next cue pops (readSpacing 'preserve'), and keep minReadFrames on screen before
 * their out point or the beat end. A constraint that already fails stays where it is, never worse. Explicit out
 * points move with their in points.
 */
export function snapLinesToReactions(lines: SnapLine[], motion: Pick<MotionData, 'events' | 'trimIn'>, opts: SnapOptions): SnapResult {
  const trimIn = opts.trimIn ?? motion.trimIn;
  const lead = opts.lead ?? DEFAULT_LEAD_FRAMES;
  const window = Math.max(0, Math.round(opts.window ?? DEFAULT_SNAP_WINDOW));
  const tolerance = opts.tolerance ?? DEFAULT_TOLERANCE;
  const minStrength = opts.minStrength ?? DEFAULT_MIN_STRENGTH;
  const minGap = Math.max(0, Math.round(opts.minGap ?? opts.fps * 0.5));
  const moveCost = opts.moveCost ?? DEFAULT_MOVE_COST;
  const moveThreshold = opts.moveThreshold ?? DEFAULT_MOVE_THRESHOLD;
  const beatEnd = opts.beatDuration;

  const order = lines.map((line, index) => ({ line, index })).sort((a, b) => a.line.inFrame - b.line.inFrame || a.index - b.index);
  const n = order.length;
  const reads = order.map(({ line }) => minReadFrames(line.text, opts.locale, opts.fps, opts.readingSpeed));
  const targets = order.map(({ line }) => targetsFor(line, motion, trimIn, lead, minStrength));
  const inWindow = order.map(({ line }, i) => targets[i]!.filter((t) => Math.abs(t.frame - line.inFrame) <= window));

  // Feasible in-frames per cue.
  const domains = order.map(({ line }, i) => {
    const c = line.inFrame;
    const lo = Math.min(c, typingLead(line));
    const visible = Math.min(line.outFrame ?? beatEnd, beatEnd) - c;
    const hi = Math.max(c, beatEnd - Math.min(reads[i]!, Math.max(0, visible)));
    if (line.locked) return [c];
    const frames: Frame[] = [];
    for (let x = Math.max(lo, c - window); x <= Math.min(hi, c + window); x++) frames.push(x);
    return frames;
  });
  const floors = order.slice(0, -1).map(({ line }, i) => {
    const spacing = order[i + 1]!.line.inFrame - line.inFrame;
    const needed = opts.readSpacing === 'off' ? minGap : Math.max(minGap, reads[i]!);
    return Math.min(spacing, needed);
  });
  const value = (i: number, x: Frame) => {
    const line = order[i]!.line;
    const w = line.weight ?? 1;
    const align = bestTarget(x, inWindow[i]!, tolerance).value;
    if (x === line.inFrame) return w * align;
    const move = (window > 0 ? (moveCost * Math.abs(x - line.inFrame)) / window : 0) + moveThreshold;
    // A hair of preference for the current frame so exact ties never move a cue.
    return w * (align - move) - 1e-9;
  };

  // best[i][k] = best total for cues 0..i with cue i at domains[i][k]; from[i][k] = argmax for cue i − 1.
  const best: number[][] = [];
  const from: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    const back: number[] = [];
    domains[i]!.forEach((x) => {
      let prevBest = 0;
      let prevK = -1;
      if (i > 0) {
        prevBest = -Infinity;
        domains[i - 1]!.forEach((px, k) => {
          if (x - px >= floors[i - 1]! && best[i - 1]![k]! > prevBest) {
            prevBest = best[i - 1]![k]!;
            prevK = k;
          }
        });
      }
      row.push(prevBest + value(i, x));
      back.push(prevK);
    });
    best.push(row);
    from.push(back);
  }

  const chosen: Frame[] = new Array(n);
  if (n > 0) {
    const last = best[n - 1]!;
    let k = last.indexOf(Math.max(...last));
    for (let i = n - 1; i >= 0; i--) {
      // The current timing is always feasible, so a dead end can only come from rounding; fall back to it.
      if (k < 0 || !Number.isFinite(best[i]![k]!)) {
        for (let j = i; j >= 0; j--) chosen[j] = order[j]!.line.inFrame;
        break;
      }
      chosen[i] = domains[i]![k]!;
      k = from[i]![k]!;
    }
  }

  const snaps: LineSnap[] = new Array(n);
  order.forEach(({ line }, i) => {
    const to = chosen[i]!;
    const delta = to - line.inFrame;
    const window_ = inWindow[i]!;
    const before = bestTarget(line.inFrame, targets[i]!, tolerance);
    const after = bestTarget(to, targets[i]!, tolerance);
    let onset: MatchedOnset | undefined;
    let residual: Frame | undefined;
    let confidence = 0;
    if (after.target) {
      const e = after.target.onset;
      onset = { plateFrame: e.plateFrame, beatFrame: plateToBeat(e.plateFrame, trimIn), strength: e.strength, ...(e.part ? { part: e.part } : {}) };
      residual = to - after.target.frame;
      const rival = Math.max(0, ...window_.filter((t) => t !== after.target).map((t) => t.onset.strength));
      confidence = e.strength * kernel(residual, tolerance) * (1 - 0.5 * Math.min(1, rival / Math.max(e.strength, 1e-6)));
    }
    let status: SnapStatus;
    let note: string;
    const who = line.speaker;
    if (after.target && delta === 0) {
      status = 'aligned';
      note = `already pops ${lead - (residual ?? 0)}f before ${who}'s reaction`;
    } else if (after.target && residual === 0) {
      status = 'snapped';
      note = `pops ${lead}f before ${who}'s reaction at beat ${onset!.beatFrame}`;
    } else if (after.target) {
      status = 'partial';
      note = `${Math.abs(residual!)}f ${residual! > 0 ? 'late' : 'early'}: gaps / read times stop it short`;
    } else if (delta !== 0) {
      status = 'pushed';
      note = 'moved to keep gaps / read times next to a snapped cue';
    } else if (line.locked) {
      status = 'kept';
      note = window_.length ? 'locked (follows the base timing)' : `locked; no ${who} reaction within ±${window}f`;
    } else if (window_.length) {
      const nearest = [...window_].sort((a, b) => Math.abs(a.frame - line.inFrame) - Math.abs(b.frame - line.inFrame))[0]!;
      status = 'kept';
      note = `reaction at beat ${plateToBeat(nearest.onset.plateFrame, trimIn)} is out of reach (gaps / read times / move cost)`;
    } else {
      status = 'no-reaction';
      note = `no ${who} reaction within ±${window}f`;
    }
    snaps[i] = {
      lineId: line.id,
      speaker: line.speaker,
      from: line.inFrame,
      to,
      delta,
      ...(line.outFrame !== undefined ? { outFrom: line.outFrame, outTo: line.outFrame + delta } : {}),
      ...(onset ? { onset, residual } : {}),
      confidence: Math.round(confidence * 1000) / 1000,
      alignmentBefore: Math.round(before.value * 1000) / 1000,
      alignmentAfter: Math.round(after.value * 1000) / 1000,
      candidates: window_.length,
      status,
      note,
    };
  });

  const inputOrder = order.map((o, i) => ({ index: o.index, snap: snaps[i]! })).sort((a, b) => a.index - b.index).map((o) => o.snap);
  const weights = lines.map((l) => l.weight ?? 1);
  return {
    trimIn,
    lead,
    window,
    lines: inputOrder,
    score: {
      before: round3(weightedMean(inputOrder.map((s) => s.alignmentBefore), weights)),
      after: round3(weightedMean(inputOrder.map((s) => s.alignmentAfter), weights)),
    },
    changed: inputOrder.some((s) => s.delta !== 0),
  };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

export interface TrimOptions extends Omit<AlignOptions, 'trimIn'> {
  beatDuration: Frame;
  /** Trims to search, inclusive (default: every trim that keeps the whole beat inside the plate). */
  range?: [Frame, Frame];
  /** Score given up per frame of change from the current trim; breaks ties toward it. */
  stickiness?: number;
  /** How many alternatives to return. */
  alternatives?: number;
}

export interface TrimLine {
  lineId: string;
  speaker: string;
  inFrame: Frame;
  alignment: number;
  onset?: MatchedOnset;
  residual?: Frame;
}

export interface TrimCandidate {
  trim: Frame;
  score: number;
  lines: TrimLine[];
}

export interface TrimResult {
  range: [Frame, Frame];
  current: TrimCandidate;
  best: TrimCandidate;
  /** Other local maxima, best first, at least 4 frames apart. */
  alternatives: TrimCandidate[];
  curve: { trim: Frame; score: number }[];
}

function evaluateTrim(lines: SnapLine[], motion: Pick<MotionData, 'events'>, trim: Frame, lead: Frame, tolerance: number, minStrength: number): TrimCandidate {
  const rows = lines.map((line) => {
    const { value, target } = bestTarget(line.inFrame, targetsFor(line, motion, trim, lead, minStrength), tolerance);
    const row: TrimLine = { lineId: line.id, speaker: line.speaker, inFrame: line.inFrame, alignment: round3(value) };
    if (target && value > 0) {
      const e = target.onset;
      row.onset = { plateFrame: e.plateFrame, beatFrame: plateToBeat(e.plateFrame, trim), strength: e.strength, ...(e.part ? { part: e.part } : {}) };
      row.residual = line.inFrame - target.frame;
    }
    return row;
  });
  return { trim, score: round3(weightedMean(rows.map((r) => r.alignment), lines.map((l) => l.weight ?? 1))), lines: rows };
}

/**
 * Slides the plate instead of the cues: scores every plate trim by how well each speaker's reactions land on their
 * existing cues (same alignment measure as the snapper) and returns the best, the current one, and alternatives.
 */
export function bestPlateTrim(lines: SnapLine[], motion: Pick<MotionData, 'events' | 'trimIn' | 'plateFrameCount'>, opts: TrimOptions): TrimResult {
  const lead = opts.lead ?? DEFAULT_LEAD_FRAMES;
  const tolerance = opts.tolerance ?? DEFAULT_TOLERANCE;
  const minStrength = opts.minStrength ?? DEFAULT_MIN_STRENGTH;
  const stickiness = opts.stickiness ?? 0.002;
  const maxTrim = Math.max(0, motion.plateFrameCount - opts.beatDuration);
  const range: [Frame, Frame] = opts.range ? [Math.max(0, opts.range[0]), Math.max(opts.range[0], opts.range[1])] : [0, maxTrim];
  const evaluate = (trim: Frame) => evaluateTrim(lines, motion, trim, lead, tolerance, minStrength);

  const candidates: TrimCandidate[] = [];
  for (let t = range[0]; t <= range[1]; t++) candidates.push(evaluate(t));
  const current = evaluate(motion.trimIn);
  const adjusted = (c: TrimCandidate) => c.score - stickiness * Math.abs(c.trim - motion.trimIn);
  let best = current;
  for (const c of candidates) if (adjusted(c) > adjusted(best) + 1e-12) best = c;

  const peaks = candidates.filter((c, i) => c.score > 0 && c.score >= (candidates[i - 1]?.score ?? -1) && c.score >= (candidates[i + 1]?.score ?? -1));
  const alternatives: TrimCandidate[] = [];
  for (const c of [...peaks].sort((a, b) => adjusted(b) - adjusted(a))) {
    if (alternatives.length >= (opts.alternatives ?? 4)) break;
    if ([best, ...alternatives].some((a) => Math.abs(a.trim - c.trim) < 4)) continue;
    alternatives.push(c);
  }
  return { range, current, best, alternatives, curve: candidates.map((c) => ({ trim: c.trim, score: c.score })) };
}

/**
 * The cue a dragged bubble should snap to (the editor's magnet): the in-frame that pops `lead` frames before the
 * nearest reaction of `speaker` within `radius` frames of `inFrame`, else `inFrame` unchanged.
 */
export function magnetSnap(
  inFrame: Frame,
  speaker: string,
  motion: Pick<MotionData, 'events' | 'trimIn'>,
  opts: AlignOptions & { radius?: number; typing?: boolean } = {},
): { inFrame: Frame; onset?: MotionEvent } {
  const trimIn = opts.trimIn ?? motion.trimIn;
  const radius = opts.radius ?? 4;
  const targets = targetsFor({ id: '', speaker, text: '', inFrame, typing: opts.typing }, motion, trimIn, opts.lead ?? DEFAULT_LEAD_FRAMES, opts.minStrength ?? DEFAULT_MIN_STRENGTH);
  const near = targets.filter((t) => Math.abs(t.frame - inFrame) <= radius).sort((a, b) => Math.abs(a.frame - inFrame) - Math.abs(b.frame - inFrame))[0];
  return near ? { inFrame: near.frame, onset: near.onset } : { inFrame };
}

/**
 * The scene beat's cues for one locale as SnapLines (blank lines draw no bubble and are skipped). With
 * `lockBaseTiming`, a non-default locale's cues that have no timing override of their own are locked: they follow
 * the base timing, which is snapped in the default locale.
 */
export function snapLinesForBeat(project: Project, beat: SceneBeat, locale: Locale, opts: { lockBaseTiming?: boolean } = {}): SnapLine[] {
  const conversation = project.conversations.find((c) => c.id === beat.conversation);
  if (!conversation) return [];
  const offset = beat.conversationStart ?? 0;
  const resolved = resolveLines(project, beat.conversation, locale, offset, beat.durationFrames);
  const overrides = project.locales[locale]?.timing ?? {};
  const lockBase = Boolean(opts.lockBaseTiming) && locale !== project.defaultLocale;
  return conversation.lines.flatMap((line, i) => {
    const r = resolved[i]!;
    if (!r.text.trim()) return [];
    const own = Boolean(overrides[line.id]);
    const out = own ? overrides[line.id]!.outFrame : line.outFrame;
    return [
      {
        id: line.id,
        speaker: line.speaker,
        text: r.text,
        inFrame: r.inFrame,
        ...(out !== undefined ? { outFrame: out + offset } : {}),
        typing: r.typing,
        ...(lockBase && !own ? { locked: true } : {}),
      },
    ];
  });
}

/** Where a retimed cue is written: the base line, or a locale's timing override. */
export interface TimingEdit {
  conversationId: string;
  lineId: string;
  /** undefined = the base line (default locale without its own override). */
  locale?: Locale;
  /** Conversation-relative (conversationStart removed), like the stored values. */
  inFrame: Frame;
  outFrame?: Frame;
}

/**
 * Turns snaps into stored timing, mirroring resolveLines: a locale with its own override for the line gets the
 * override edited; otherwise the default locale edits the base line and any other locale gets a new override
 * (carrying the out point too, since an override replaces both).
 */
export function timingEdits(project: Project, beat: SceneBeat, locale: Locale, snaps: Pick<LineSnap, 'lineId' | 'to' | 'outTo' | 'delta'>[]): TimingEdit[] {
  const offset = beat.conversationStart ?? 0;
  const overrides = project.locales[locale]?.timing ?? {};
  return snaps
    .filter((s) => s.delta !== 0)
    .map((s) => {
      const own = Boolean(overrides[s.lineId]);
      const base = locale === project.defaultLocale && !own;
      return {
        conversationId: beat.conversation,
        lineId: s.lineId,
        ...(base ? {} : { locale }),
        inFrame: s.to - offset,
        ...(s.outTo !== undefined ? { outFrame: s.outTo - offset } : {}),
      };
    });
}

/** Applies timing edits to a copy of the project. */
export function applyTimingEdits(project: Project, edits: TimingEdit[]): Project {
  const next = structuredClone(project);
  for (const edit of edits) {
    if (edit.locale === undefined) {
      const line = next.conversations.find((c) => c.id === edit.conversationId)?.lines.find((l) => l.id === edit.lineId);
      if (!line) continue;
      line.inFrame = edit.inFrame;
      if (edit.outFrame === undefined) delete line.outFrame;
      else line.outFrame = edit.outFrame;
    } else {
      const overrides = (next.locales[edit.locale] ??= { text: {}, timing: {}, participants: {}, strings: {} });
      overrides.timing[edit.lineId] = edit.outFrame === undefined ? { inFrame: edit.inFrame } : { inFrame: edit.inFrame, outFrame: edit.outFrame };
    }
  }
  return next;
}
