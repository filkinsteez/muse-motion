// Deterministic text fitting for overlay captions, without measuring the DOM. Advance widths approximate Inter
// (the overlay font) and lean wide, so fitted text never runs past its max width; dev/capture.ts checks this in
// the browser with getComputedTextLength().

const WIDE_LOWER: Record<string, number> = { m: 0.88, w: 0.82 };
const NARROW_LOWER: Record<string, number> = { i: 0.26, j: 0.26, l: 0.26, f: 0.37, t: 0.37, r: 0.39 };
const UPPER: Record<string, number> = { I: 0.29, J: 0.56, M: 0.92, W: 1.0 };
const PUNCT: Record<string, number> = {
  ' ': 0.28,
  '.': 0.27,
  ',': 0.27,
  ':': 0.28,
  ';': 0.28,
  "'": 0.23,
  '’': 0.23,
  '!': 0.3,
  '-': 0.43,
  '–': 0.6,
  '…': 0.82,
  '·': 0.28,
  '@': 1.0,
};

function charEm(ch: string): number {
  if (ch in PUNCT) return PUNCT[ch]!;
  if (ch >= 'a' && ch <= 'z') return WIDE_LOWER[ch] ?? NARROW_LOWER[ch] ?? 0.61;
  if (ch >= 'A' && ch <= 'Z') return UPPER[ch] ?? 0.74;
  if (ch >= '0' && ch <= '9') return 0.64;
  return 0.75;
}

function weightFactor(weight: number): number {
  return 1 + Math.max(0, weight - 400) * 0.00024;
}

/** Estimated rendered width in px (upper-bound-ish for Inter). */
export function estimateTextWidth(text: string, fontSize: number, weight = 400): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return em * fontSize * weightFactor(weight);
}

/**
 * Text shortened at a word boundary so `text + suffix` fits `maxWidth`. Returns the text unchanged when it fits;
 * a single word that doesn't fit is cut by characters.
 */
export function fitText(
  text: string,
  maxWidth: number,
  fontSize: number,
  opts: { weight?: number; suffix?: string; suffixWeight?: number } = {},
): { text: string; truncated: boolean } {
  const { weight = 400, suffix = '', suffixWeight = weight } = opts;
  const room = maxWidth - estimateTextWidth(suffix, fontSize, suffixWeight);
  const fits = (t: string) => estimateTextWidth(t, fontSize, weight) <= room;
  if (fits(text)) return { text, truncated: false };
  const words = text.split(' ');
  while (words.length > 1) {
    words.pop();
    const candidate = words.join(' ').replace(/[\s,.;:–-]+$/, '');
    if (fits(candidate)) return { text: candidate, truncated: true };
  }
  let cut = words[0] ?? '';
  while (cut.length > 1 && !fits(cut)) cut = cut.slice(0, -1);
  return { text: cut, truncated: true };
}
