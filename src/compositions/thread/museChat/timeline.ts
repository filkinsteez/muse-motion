import { TYPING_LEAD_FRAMES } from '../../../engine/defaults';
import { EASINGS, clamp } from '../../../engine/easing';
import { revealT } from '../animation';
import { MOTION } from './tokens';

// Every function here is a pure function of the (possibly fractional) thread clock, so sub-frame motion blur
// samples land between frames smoothly.

export interface ChatLine {
  inFrame: number;
  typing: boolean;
  kind: 'user' | 'agent';
}

// The typed user line (either the opening user line at index 0, or a proactive reply with `typing: true`)
// is typed into the composer from its inFrame, then sent.
export interface ChatIntro {
  lineIndex: number;
  typeStart: number;
  typeEnd: number;
  send: number;
}

export interface ChatRowTiming {
  kind: 'user' | 'agent';
  // Clock frame the message lands in the list (sent, or the agent's text shown).
  appear: number;
  // First frame the row is on screen: the typing bubble's start for agent lines with `typing`, else `appear`.
  start: number;
}

export interface ChatTimeline {
  intro: ChatIntro | null;
  rows: ChatRowTiming[];
}

export function framesFor(seconds: number, fps: number): number {
  return Math.max(1, Math.round(seconds * fps));
}

export interface ChatTiming {
  // Seconds to type the opening user line; 0 sends it at its inFrame with no typing (and no pause).
  typeSeconds?: number;
  // Seconds between the last typed grapheme and the send.
  sendPauseSeconds?: number;
}

export function chatTimeline(lines: readonly ChatLine[], fps: number, timing: ChatTiming = {}): ChatTimeline {
  const first = lines[0];
  let intro: ChatIntro | null = null;
  if (first?.kind === 'user') {
    const typeFrames = Math.max(0, Math.round((timing.typeSeconds ?? MOTION.typeSeconds) * fps));
    const pauseFrames = typeFrames > 0 ? Math.max(0, Math.round((timing.sendPauseSeconds ?? MOTION.sendPauseSeconds) * fps)) : 0;
    const typeEnd = first.inFrame + typeFrames;
    intro = { lineIndex: 0, typeStart: first.inFrame, typeEnd, send: typeEnd + pauseFrames };
  } else {
    const u = lines.findIndex((line, i) => i > 0 && line.kind === 'user' && line.typing);
    if (u > 0) {
      const line = lines[u]!;
      const typeFrames = Math.max(0, Math.round((timing.typeSeconds ?? MOTION.typeSeconds) * fps));
      const pauseFrames = typeFrames > 0 ? Math.max(0, Math.round((timing.sendPauseSeconds ?? MOTION.sendPauseSeconds) * fps)) : 0;
      const typeStart = line.inFrame;
      const typeEnd = typeStart + typeFrames;
      intro = { lineIndex: u, typeStart, typeEnd, send: typeEnd + pauseFrames };
    }
  }
  let previous = -Infinity;
  const rows = lines.map((line, i): ChatRowTiming => {
    // A message never lands before the one above it.
    const appear = Math.max(i === intro?.lineIndex ? intro.send : line.inFrame, previous);
    const start = line.kind === 'agent' && line.typing ? Math.max(appear - TYPING_LEAD_FRAMES, previous) : appear;
    previous = appear;
    return { kind: line.kind, appear, start };
  });
  return { intro, rows };
}

// 0 while the keyboard is up, 1 once it has slid away. Without a typed opening there is no keyboard.
export function keyboardProgress(frame: number, intro: ChatIntro | null, fps: number): number {
  if (!intro) return 1;
  return EASINGS[MOTION.keyboardEasing](revealT(frame, intro.send, framesFor(MOTION.keyboardSeconds, fps)));
}

export interface TypingPlan {
  graphemes: string[];
  // Clock frame each grapheme appears; the first lands on the typing start, the last on its end.
  appear: number[];
}

function segmenter(locale: string, granularity: 'grapheme' | 'word'): Intl.Segmenter {
  try {
    return new Intl.Segmenter(locale, { granularity });
  } catch {
    return new Intl.Segmenter('en', { granularity });
  }
}

export function graphemes(text: string, locale: string): string[] {
  return Array.from(segmenter(locale, 'grapheme').segment(text), (s) => s.segment);
}

export interface TypingOptions {
  // How uneven the rhythm is: 0 types at a dead-even pace, 1 swings the most (default MOTION.typeVariation).
  variation?: number;
  // Picks the rhythm's random variation (default 0).
  seed?: number;
}

// Deterministic 0..1 noise (no Math.random in compositions): murmur3's finalizer over (seed, index, salt).
function noise(seed: number, index: number, salt: number): number {
  let h = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(index + 1, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface TypedWord {
  text: string;
  first: number; // grapheme index of its first grapheme
  length: number; // in graphemes
}

// Short connecting words people tend to pause on before carrying on.
const CONNECTIVES = new Set([
  'and', 'but', 'or', 'so', 'for', 'with', 'then', 'because', 'to',
  'und', 'oder', 'aber', 'mit', 'für', 'dann', 'weil',
  'et', 'ou', 'mais', 'avec', 'pour', 'y', 'o', 'pero', 'con', 'para',
]);

const SPACE = /^\s+$/u;
const SYMBOL = /^[\p{P}\p{S}]+$/u;
const DIGIT = /^\p{Nd}$/u;
const UPPER = /^\p{Lu}/u;
const SENTENCE_END = /^[.!?…。！？]+$/u;
const CLAUSE_MARK = /^[,;:、，；：\p{Pd}]+$/u;

// Word-like segments in grapheme indices, and the word each grapheme belongs to (-1 for spaces and punctuation).
function typedWords(text: string, list: readonly string[], locale: string): { words: TypedWord[]; wordOf: number[] } {
  const starts: number[] = [];
  let offset = 0;
  for (const g of list) {
    starts.push(offset);
    offset += g.length;
  }
  const wordOf = list.map(() => -1);
  const words: TypedWord[] = [];
  let k = 0;
  for (const segment of segmenter(locale, 'word').segment(text)) {
    if (!segment.isWordLike) continue;
    while (k < list.length && starts[k]! < segment.index) k++;
    const first = k;
    while (k < list.length && starts[k]! < segment.index + segment.segment.length) wordOf[k++] = words.length;
    words.push({ text: segment.segment, first, length: k - first });
  }
  return { words, wordOf };
}

// Graphemes that get a short clause pause before them: in each sentence 1 word start (from 4 words) or 2 (from 8),
// at least 3 words apart and never on the first two words or the last, favouring words after a comma, connectives,
// then capitalised, numeric and long words.
function clausePauses(words: readonly TypedWord[], list: readonly string[], locale: string, seed: number): Set<number> {
  const between = (w: number) => list.slice(w > 0 ? words[w - 1]!.first + words[w - 1]!.length : 0, words[w]!.first);
  const weight = (w: number) => {
    const word = words[w]!;
    return (
      (between(w).some((g) => CLAUSE_MARK.test(g)) ? 1 : 0) +
      (CONNECTIVES.has(word.text.toLocaleLowerCase(locale)) ? 0.8 : 0) +
      (UPPER.test(word.text) || /\p{Nd}/u.test(word.text) ? 0.4 : 0) +
      (word.length >= 7 ? 0.2 : 0) +
      0.5 * noise(seed, w, 1)
    );
  };
  const pauses = new Set<number>();
  let sentence: number[] = [];
  const close = () => {
    const wanted = sentence.length >= 8 ? 2 : sentence.length >= 4 ? 1 : 0;
    const ranked = sentence.slice(2, -1).map((w) => ({ w, weight: weight(w) })).sort((a, b) => b.weight - a.weight);
    const picked: number[] = [];
    for (const { w } of ranked) if (picked.length < wanted && picked.every((p) => Math.abs(p - w) >= 3)) picked.push(w);
    for (const w of picked) pauses.add(words[w]!.first);
    sentence = [];
  };
  words.forEach((_, w) => {
    if (sentence.length && between(w).some((g) => SENTENCE_END.test(g))) close();
    sentence.push(w);
  });
  close();
  return pauses;
}

// The gap before grapheme k (k >= 1) at full variation, in even taps: a finger ripple inside words (each word at its
// own tempo, double letters quick), a light breath on the space bar, a crisp beat for shift, symbols and the number
// layer, and the odd short clause pause. None is long enough to squeeze a word into a single frame.
function rhythm(list: readonly string[], k: number, wordOf: readonly number[], pauses: ReadonlySet<number>, seed: number): number {
  const g = list[k]!;
  const prev = list[k - 1]!;
  if (pauses.has(k)) return 2.2 + 0.8 * noise(seed, k, 2);
  if (SPACE.test(g)) return 1.35 + 0.5 * noise(seed, k, 3);
  const digitRun = DIGIT.test(g) && (DIGIT.test(prev) || SYMBOL.test(prev));
  if (UPPER.test(g) || SYMBOL.test(g) || (DIGIT.test(g) && !digitRun)) return 1.5 + 0.7 * noise(seed, k, 4);
  if (g === prev) return 0.65;
  const tempo = wordOf[k]! >= 0 ? noise(seed, wordOf[k]!, 5) : 0.5;
  return 0.72 + 0.63 * (0.6 * tempo + 0.4 * noise(seed, k, 6));
}

// Grapheme appear times for typing `text` over [start, start + duration]: deterministic, strictly increasing, one
// grapheme at a time, first on `start` and last on `start + duration`. Variation 0 spaces them evenly; above 0 each
// gap moves toward its thumb-typing rhythm by that much, with `seed` picking the random part.
export function typingPlan(text: string, locale: string, start: number, duration: number, options: TypingOptions = {}): TypingPlan {
  const list = graphemes(text, locale);
  const variation = clamp(options.variation ?? MOTION.typeVariation, 0, 1);
  const seed = options.seed ?? 0;
  const { words, wordOf } = typedWords(text, list, locale);
  const pauses = clausePauses(words, list, locale, seed);
  const cumulative = [0];
  for (let k = 1; k < list.length; k++) {
    cumulative.push(cumulative[k - 1]! + 1 + (rhythm(list, k, wordOf, pauses, seed) - 1) * variation);
  }
  const total = cumulative[cumulative.length - 1]!;
  const appear = cumulative.map((c) => (total > 0 ? start + (duration * c) / total : start));
  if (appear.length > 1) appear[appear.length - 1] = start + duration;
  return { graphemes: list, appear };
}

export function typedCount(plan: TypingPlan, frame: number): number {
  let count = 0;
  while (count < plan.appear.length && plan.appear[count]! <= frame) count++;
  return count;
}

export function typedText(plan: TypingPlan, frame: number): string {
  return plan.graphemes.slice(0, typedCount(plan, frame)).join('');
}

// The key of the newest grapheme lights up and fades over MOTION.keyPressSeconds.
export function keyPress(plan: TypingPlan, frame: number, fps: number): { grapheme: string; strength: number } | null {
  const count = typedCount(plan, frame);
  if (count === 0) return null;
  const since = frame - plan.appear[count - 1]!;
  const strength = 1 - since / (MOTION.keyPressSeconds * fps);
  return strength > 0 ? { grapheme: plan.graphemes[count - 1]!, strength: clamp(strength, 0, 1) } : null;
}

// The idle caret blinks (on, fade, off, fade) and is fully on at `anchor`, where typing takes over.
export function caretBlink(frame: number, anchor: number, fps: number): number {
  const period = MOTION.blinkPeriodSeconds * fps;
  const phase = ((((frame - anchor) / period) % 1) + 1) % 1;
  const fade = 0.08;
  if (phase < 0.5 - fade) return 1;
  if (phase < 0.5) return (0.5 - phase) / fade;
  if (phase < 1 - fade) return 0;
  return (phase - (1 - fade)) / fade;
}

export interface RowFrame {
  visible: boolean;
  opacity: number;
  riseY: number;
  scale: number;
  // Distance from the list's bottom edge to the row's bottom edge.
  offset: number;
  height: number;
  typing: boolean;
  typingElapsed: number;
}

// New rows grow in at the bottom and push the rows above up by their (eased) height plus the gap.
export function rowFrames(
  timeline: ChatTimeline,
  heights: readonly number[],
  typingHeight: number | readonly number[],
  gap: number,
  frame: number,
  fps: number,
): RowFrame[] {
  const duration = framesFor(MOTION.rowSeconds, fps);
  const ease = EASINGS[MOTION.rowEasing];
  const frames: RowFrame[] = new Array(timeline.rows.length);
  let below = 0;
  for (let i = timeline.rows.length - 1; i >= 0; i--) {
    const row = timeline.rows[i]!;
    const full = heights[i] ?? 0;
    const rowTypingHeight = typeof typingHeight === 'number' ? typingHeight : (typingHeight[i] ?? 0);
    const grow = ease(revealT(frame, row.start, duration));
    const typing = row.start < row.appear && frame < row.appear;
    const height =
      row.start < row.appear
        ? rowTypingHeight + (full - rowTypingHeight) * ease(revealT(frame, row.appear, duration))
        : full;
    // The sent typed message rises out from behind the composer; other lines only settle into place.
    const rise = i === timeline.intro?.lineIndex ? MOTION.sendRisePx : MOTION.rowRisePx;
    frames[i] = {
      visible: grow > 0,
      opacity: ease(revealT(frame, row.start, Math.max(1, Math.round(duration * 0.6)))),
      riseY: (1 - grow) * rise,
      scale: MOTION.rowStartScale + (1 - MOTION.rowStartScale) * grow,
      offset: below,
      height,
      typing,
      typingElapsed: frame - row.start,
    };
    below += (height + gap) * grow;
  }
  return frames;
}

export type ChatSpan = [from: number, to: number, reason: string];

// Clock windows in which the chat moves, for motion blur: typing, the keyboard slide when it is shown, and every
// message reveal (plus live typing dots).
export function chatMotionSpans(
  lines: readonly ChatLine[],
  fps: number,
  options: ChatTiming & { keyboard?: boolean } = {},
): ChatSpan[] {
  const timeline = chatTimeline(lines, fps, options);
  const row = framesFor(MOTION.rowSeconds, fps);
  const spans: ChatSpan[] = [];
  const { intro } = timeline;
  if (intro) {
    const keyFade = options.keyboard ? Math.ceil(MOTION.keyPressSeconds * fps) : 0;
    if (intro.typeEnd > intro.typeStart) spans.push([intro.typeStart, intro.typeEnd + keyFade, 'muse chat typing']);
    if (options.keyboard) spans.push([intro.send, intro.send + framesFor(MOTION.keyboardSeconds, fps), 'muse chat keyboard']);
  }
  for (const r of timeline.rows) {
    spans.push([r.start, r.start + row, 'muse chat message']);
    if (r.appear > r.start) spans.push([r.start, r.appear + row, 'muse chat typing dots']);
  }
  return spans;
}
