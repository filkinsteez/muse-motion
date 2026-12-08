import type { Frame, Locale, ReadingSpeed } from './schema.js';
import { isCJKLocale } from './locale.js';

export type Script = 'latin' | 'cjk' | 'mixed';

export interface ScriptStats {
  /** Han, Hiragana, Katakana, Hangul and Bopomofo code points. */
  cjk: number;
  /** Letters from every other script (Latin, Cyrillic, Greek, …). Digits and punctuation count as neither. */
  latin: number;
}

export const DEFAULT_GAP_SECONDS = 0.5;

// Inclusive code point ranges.
const CJK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x11ff], // Hangul Jamo
  [0x2e80, 0x2fdf], // CJK Radicals Supplement, Kangxi Radicals
  [0x3005, 0x3007], // 々 〆 〇
  [0x3021, 0x3029], // Hangzhou numerals
  [0x3031, 0x3035], // kana repeat marks
  [0x3038, 0x303c],
  [0x3040, 0x30ff], // Hiragana, Katakana (incl. ー and ・)
  [0x3100, 0x312f], // Bopomofo
  [0x3130, 0x318f], // Hangul Compatibility Jamo
  [0x31a0, 0x31bf], // Bopomofo Extended
  [0x31f0, 0x31ff], // Katakana Phonetic Extensions
  [0x3400, 0x4dbf], // CJK Unified Ideographs Extension A
  [0x4e00, 0x9fff], // CJK Unified Ideographs
  [0xa960, 0xa97f], // Hangul Jamo Extended-A
  [0xac00, 0xd7ff], // Hangul Syllables, Hangul Jamo Extended-B
  [0xf900, 0xfaff], // CJK Compatibility Ideographs
  [0xff66, 0xff9f], // Halfwidth Katakana
  [0xffa0, 0xffdc], // Halfwidth Hangul
  [0x1b000, 0x1b16f], // Kana Supplement, Kana Extended-A, Small Kana Extension
  [0x20000, 0x3134f], // CJK Extensions B–G, Compatibility Ideographs Supplement
];

const LETTER = /\p{L}/u;
// Zero-width spaces, word joiners, soft hyphens and BOMs are invisible break hints, not reading load.
const INVISIBLE = /[\u00ad\u200b\u2060\ufeff]/gu;

function isCJKCodePoint(cp: number): boolean {
  for (const [start, end] of CJK_RANGES) {
    if (cp < start) return false;
    if (cp <= end) return true;
  }
  return false;
}

function normalizeText(text: string): string {
  return text.replace(INVISIBLE, '').replace(/\s+/gu, ' ').trim();
}

const segmenters = new Map<string, Intl.Segmenter | null>();

function graphemeSegmenter(locale?: Locale): Intl.Segmenter | null {
  const key = locale ?? '';
  const cached = segmenters.get(key);
  if (cached !== undefined) return cached;
  let segmenter: Intl.Segmenter | null = null;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    try {
      segmenter = new Intl.Segmenter(locale || undefined, { granularity: 'grapheme' });
    } catch {
      segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    }
  }
  segmenters.set(key, segmenter);
  return segmenter;
}

/** User-perceived characters after collapsing whitespace; emoji ZWJ sequences and combining marks count once. */
export function countGraphemes(text: string, locale?: Locale): number {
  const normalized = normalizeText(text);
  if (!normalized) return 0;
  const segmenter = graphemeSegmenter(locale);
  if (!segmenter) return Array.from(normalized).length;
  let count = 0;
  for (const _segment of segmenter.segment(normalized)) count++;
  return count;
}

export function scriptStats(text: string): ScriptStats {
  const stats: ScriptStats = { cjk: 0, latin: 0 };
  for (const ch of text) {
    if (isCJKCodePoint(ch.codePointAt(0) ?? 0)) stats.cjk++;
    else if (LETTER.test(ch)) stats.latin++;
  }
  return stats;
}

export function detectScript(text: string): Script {
  const { cjk, latin } = scriptStats(text);
  if (cjk > 0 && latin > 0) return 'mixed';
  return cjk > 0 ? 'cjk' : 'latin';
}

/**
 * Characters per second for `text`. Mixed text uses a letter-weighted harmonic mean, which is the
 * same as summing per-script reading times; text without letters follows the locale.
 */
export function readingCps(text: string, locale: Locale, speed: ReadingSpeed): number {
  const latinCps = Math.max(speed.latinCps, 0.1);
  const cjkCps = Math.max(speed.cjkCps, 0.1);
  const { cjk, latin } = scriptStats(text);
  if (cjk + latin === 0) return isCJKLocale(locale) ? cjkCps : latinCps;
  const cjkShare = cjk / (cjk + latin);
  return 1 / (cjkShare / cjkCps + (1 - cjkShare) / latinCps);
}

export function minReadFrames(text: string, locale: Locale, fps: number, speed: ReadingSpeed): Frame {
  const graphemes = countGraphemes(text, locale);
  const seconds = Math.max(speed.minSeconds, speed.leadSeconds + graphemes / readingCps(text, locale, speed));
  return Math.max(0, Math.round(fps * seconds));
}

/**
 * Sequential cues: each line gets at least its minimum read time before the next starts, separated by
 * `gapFrames` (default ≈ 0.5 s), and holds to the beat end (outFrame omitted). When `beatDuration` is
 * too short, gaps shrink first; read times never do, so an overlong script overruns and validate() warns.
 */
export function autoTime(
  lines: { speaker: string; text: string }[],
  opts: { fps: number; locale: Locale; speed: ReadingSpeed; startFrame?: Frame; gapFrames?: Frame; beatDuration?: Frame },
): { inFrame: Frame; outFrame?: Frame }[] {
  if (lines.length === 0) return [];
  const start = Math.max(0, Math.round(opts.startFrame ?? 0));
  const reads = lines.map((line) => minReadFrames(line.text, opts.locale, opts.fps, opts.speed));
  let gap = Math.max(0, Math.round(opts.gapFrames ?? opts.fps * DEFAULT_GAP_SECONDS));

  if (opts.beatDuration !== undefined && lines.length > 1) {
    const slack = opts.beatDuration - start - reads.reduce((sum, frames) => sum + frames, 0);
    if (slack < gap * (lines.length - 1)) gap = Math.max(0, Math.floor(slack / (lines.length - 1)));
  }

  const cues: { inFrame: Frame; outFrame?: Frame }[] = [];
  let cursor = start;
  for (const read of reads) {
    cues.push({ inFrame: cursor });
    cursor += read + gap;
  }
  return cues;
}
