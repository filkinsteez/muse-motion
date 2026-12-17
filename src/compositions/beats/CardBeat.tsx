import { Fragment, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { AVATAR_CROPS } from '../thread/museChat/tokens';
import type {
  Asset,
  CardBeat,
  CardConnection,
  CardConnectionNode,
  CardCycleDirection,
  CardFadeOut,
  CardPhoneOverlay,
  CardPlateAspect,
  CardPlateCrop,
  CardPlateStyle,
  CardPlateTreatment,
  CardReveal,
  CardWordmark,
  CardWordmarkWriteOn,
  Easing,
  FormatId,
  Frame,
  Locale,
  PhoneBeat,
  Point,
  Project,
} from '../../engine/schema';
import { useBeat, useFrameContext } from '../../engine/FrameContext';
import { defaultCardTextPos, getCardPlateCrop, getCardPlateFit } from '../../engine/defaults';
import { clamp, progress, resolveEasing } from '../../engine/easing';
import { safeRect } from '../../engine/formats';
import { plateRect } from '../../engine/geometry';
import { lottieFrameAt } from '../../engine/lottie';
import { ImageAsset } from '../../engine/media/ImageAsset';
import { LottieAsset } from '../../engine/media/LottieAsset';
import { VideoFrame } from '../../engine/media/VideoFrame';
import {
  getAsset,
  getCardHeadline,
  isLoneWordmarkText,
  localizedString,
  resolveCardPlate,
  resolveCardSecondaryPlate,
} from '../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../styles/text';
import { PhoneOverlayRenderer } from '../device/PhoneOverlayRenderer';

export const CARD_BASE_FONT_PX = 88;
export const CARD_DEFAULT_MARK_SIZE = 88;
export const CARD_DEFAULT_REVEAL_SEC = 0.75; // 18 frames at 24 fps
/** Reference staccato word pop-on metrics measured 1:1 from `Docs/5f7768a4` (24 fps). */
export const CARD_STACCATO_RISE_EM = 0.34;
export const CARD_STACCATO_STAGGER_24FPS = 2; // 83.3 ms per word at 24 fps
export const CARD_STACCATO_SETTLE_24FPS = 10; // 417 ms exponential snap per word at 24 fps
const STACCATO_DECAY_K = CARD_STACCATO_SETTLE_24FPS * -Math.log(0.63); // 0.63× per 24fps frame
const STACCATO_DECAY_FLOOR = Math.exp(-STACCATO_DECAY_K);
const STACCATO_EPS = 1e-6;
export const CARD_INLINE_PLATE_TOKEN = '{{plate}}';
export const CARD_INLINE_PLATE2_TOKEN = '{{plate2}}';
export const CARD_CYCLE_TOKEN = '{{cycle}}';
export const CARD_INLINE_WORDMARK_TOKEN = '{{wordmark}}';
/** Headline cap height in em (Optimistic AI VF: OS/2 sCapHeight 1400 / 2000 UPM). */
export const CARD_CAP_HEIGHT_EM = 0.7;
export const CARD_CYCLE_DEFAULT_HOLD_SEC = 0.5; // 12 frames at 24 fps
export const CARD_CYCLE_DEFAULT_TRANSITION_SEC = 1 / 3; // 8 frames at 24 fps
export const CARD_CYCLE_DEFAULT_START_DELAY_SEC = 0.5; // 12 frames after reveal finishes at 24 fps
export const CARD_CYCLE_DEFAULT_EASING: Easing = 'easeInOutCubic';
export const CARD_CYCLE_TRAVEL_PCT = 108;
export const CARD_FADEOUT_DEFAULT_SCALE = 0.96;
export const CARD_FADEOUT_DEFAULT_EASING: Easing = 'easeInOutCubic';
const CARD_LETTER_SPACING_EM = -0.025;

/** Default frame-centered headline position when a CardBeat carries a rising phone overlay (which passes over the text). */
export const CARD_PHONE_DEFAULT_TEXT_POS: Record<FormatId, Point> = {
  '9x16': { x: 540, y: 960 },
  '16x9': { x: 960, y: 540 },
  '4x5': { x: 540, y: 675 },
};

/** Optical default dimensions (px) of the compact avatar bubble perched above the headline, per format. */
export const CARD_BUBBLE_BASE_SIZE: Record<FormatId, { width: number; height: number }> = {
  '9x16': { width: 286, height: 208 },
  '16x9': { width: 244, height: 178 },
  '4x5': { width: 264, height: 192 },
};

const INLINE_PILL_HEIGHT_EM = 1.18;
const INLINE_PILL_ASPECT = 1.48;
const INLINE_PILL_MARGIN_EM = 0.22;

function cardPlateAspectRatio(aspect: CardPlateAspect, variant: 'inline' | 'bubble'): number {
  switch (aspect) {
    case 'pill':
      return variant === 'inline' ? INLINE_PILL_ASPECT : 286 / 208;
    case 'wide':
      return variant === 'inline' ? 1.85 : 1.75;
    case 'square':
      return variant === 'inline' ? 1.08 : 1.05;
    default: {
      const unhandled: never = aspect;
      throw new Error(`Unhandled CardPlateAspect: ${String(unhandled)}`);
    }
  }
}

function cardPlateTreatmentStyle(
  treatment: CardPlateTreatment,
  height: number,
): Pick<CSSProperties, 'borderRadius' | 'border' | 'boxShadow'> {
  switch (treatment) {
    case 'borderless':
      return {
        borderRadius: 9999,
        border: 'none',
        boxShadow: 'none',
      };
    case 'soft':
      return {
        borderRadius: 9999,
        border: '1px solid rgba(17, 17, 18, 0.06)',
        boxShadow: '0 8px 24px rgba(17, 17, 18, 0.10)',
      };
    case 'framed':
      return {
        borderRadius: 9999,
        border: '2px solid rgba(17, 17, 18, 0.14)',
        boxShadow: '0 4px 14px rgba(17, 17, 18, 0.06)',
      };
    case 'card':
      return {
        borderRadius: Math.round(height * 0.24),
        border: '1px solid rgba(17, 17, 18, 0.08)',
        boxShadow: '0 10px 26px rgba(17, 17, 18, 0.10)',
      };
    default: {
      const unhandled: never = treatment;
      throw new Error(`Unhandled CardPlateTreatment: ${String(unhandled)}`);
    }
  }
}

export function cardRevealFrames(beat: CardBeat, fps: number): number {
  const reveal: CardReveal = beat.reveal ?? 'words';
  switch (reveal) {
    case 'none':
      return 0;
    case 'staccato':
    case 'words':
    case 'fade':
      return beat.fadeInFrames ?? Math.max(1, Math.round(fps * CARD_DEFAULT_REVEAL_SEC));
    default: {
      const unhandled: never = reveal;
      throw new Error(`Unhandled CardReveal: ${String(unhandled)}`);
    }
  }
}

/** Beat-relative frame where the card's headline / mark / plate reveal begins. */
export function cardRevealStartFrame(beat: CardBeat): number {
  return Math.max(0, beat.revealStartFrame ?? 0);
}

/**
 * Computes per-word stagger and exponential settle duration for `reveal: 'staccato'` matching `Docs/5f7768a4`
 * (2-frame word stagger + 10-frame exponential snap at 24 fps), scaling proportionally so the last word
 * settles cleanly at exact `wordSpan`.
 */
export function staccatoRevealTiming(
  wordCount: number,
  wordSpan: number,
  fps: number,
): { wordStagger: number; wordDur: number } {
  if (wordCount <= 1) return { wordStagger: 0, wordDur: wordSpan };
  const safeFps = fps > 0 ? fps : 24;
  const idealStagger = Math.max(1, Math.round((safeFps * CARD_STACCATO_STAGGER_24FPS) / 24));
  const idealSettle = Math.max(2, Math.round((safeFps * CARD_STACCATO_SETTLE_24FPS) / 24));
  const refTotal = (wordCount - 1) * idealStagger + idealSettle;
  const ratio = wordSpan / refTotal;
  return {
    wordStagger: idealStagger * ratio,
    wordDur: idealSettle * ratio,
  };
}

/**
 * Crisp zero-fade staccato word pop-on matching `Docs/5f7768a4`:
 * - Strictly binary opacity: `0` before `start`, `1` on and after `start` (zero alpha fade).
 * - Unclipped upward exponential snap from `+maxRisePx` (~`0.34em`) at `0.63×` per 24fps frame,
 *   normalized to exact `0` at `frame >= start + duration`.
 */
export function evaluateStaccatoReveal(
  frame: number,
  start: number,
  duration: number,
  maxRisePx: number,
): { opacity: 0 | 1; risePx: number } {
  if (frame + STACCATO_EPS < start) {
    return { opacity: 0, risePx: maxRisePx };
  }
  if (duration <= 0 || frame + STACCATO_EPS >= start + duration) {
    return { opacity: 1, risePx: 0 };
  }
  const u = clamp((frame - start) / duration, 0, 1);
  const decay = (Math.exp(-STACCATO_DECAY_K * u) - STACCATO_DECAY_FLOOR) / (1 - STACCATO_DECAY_FLOOR);
  const risePx = decay <= 0 ? 0 : Math.round(maxRisePx * decay * 100) / 100;
  return { opacity: 1, risePx };
}

export interface CardFadeOutState {
  progress: number;
  opacity: number;
  scale: number;
}

/** Deterministically evaluates CardBeat `fadeOut` progress, opacity multiplier `(1 - p)`, and subtle recession scale from fractional beat-relative `frame`. */
export function evaluateCardFadeOut(fadeOut: CardFadeOut | undefined, frame: number): CardFadeOutState {
  if (!fadeOut) return { progress: 0, opacity: 1, scale: 1 };
  const p = progress(frame, fadeOut.startFrame, fadeOut.durationFrames, CARD_FADEOUT_DEFAULT_EASING);
  const scaleTo = fadeOut.scaleTo ?? CARD_FADEOUT_DEFAULT_SCALE;
  return {
    progress: p,
    opacity: clamp(1 - p, 0, 1),
    scale: 1 + (scaleTo - 1) * p,
  };
}

/** Subtle ease-out-back overshoot that settles cleanly to exact 1 at t = 1. */
function easeOutBack(t: number, overshoot = 1.35): number {
  const c3 = overshoot + 1;
  const u = clamp(t, 0, 1) - 1;
  return 1 + c3 * u * u * u + overshoot * u * u;
}

/** `pattern` must be global and capture-group free so the replacer receives `(match, offset, full)`. */
function removeInlineTokens(text: string, pattern: RegExp): string {
  return text
    .replace(pattern, (match, offset: number, full: string) => {
      const before = offset > 0 ? full[offset - 1] : '';
      const after = full[offset + match.length] ?? '';
      if (!before || before === '\n' || !after || after === '\n') return '';
      if (/^[,.;:!?、。！？）】」』]/.test(after)) return '';
      if (/[ \t]/.test(match)) return ' ';
      return '';
    })
    .replace(/ {2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n +/g, '\n')
    .trim();
}

/** Removes any `{{plate}}` / `{{plate2}}` tokens when rendering in non-inline modes (or when `showInlinePlates` is false) so raw tokens and stray spaces never leak onto screen. */
export function stripPlateToken(text: string): string {
  if (!text.includes(CARD_INLINE_PLATE_TOKEN) && !text.includes(CARD_INLINE_PLATE2_TOKEN)) return text;
  return removeInlineTokens(text, /[ \t]*\{\{plate2?\}\}[ \t]*/g);
}

/** Removes any `{{cycle}}` tokens when `cycleWords` is absent or empty so raw tokens and stray spaces never leak onto screen. */
export function stripCycleToken(text: string): string {
  if (!text.includes(CARD_CYCLE_TOKEN)) return text;
  return removeInlineTokens(text, /[ \t]*\{\{cycle\}\}[ \t]*/g);
}

/** Removes any `{{wordmark}}` tokens when the card has no drawable `wordmark` image so raw tokens and stray spaces never leak onto screen. */
export function stripWordmarkToken(text: string): string {
  if (!text.includes(CARD_INLINE_WORDMARK_TOKEN)) return text;
  return removeInlineTokens(text, /[ \t]*\{\{wordmark\}\}[ \t]*/g);
}

/** Asset kinds an inline `{{wordmark}}` can draw. */
export const CARD_WORDMARK_KINDS: readonly Asset['kind'][] = ['image', 'lottie'];

export function isCardWordmarkKind(kind: Asset['kind']): boolean {
  return CARD_WORDMARK_KINDS.includes(kind);
}

export interface CardWordmarkMetrics {
  width: number;
  height: number;
  /** Portion of the image below the wordmark's baseline, hung under the text baseline via a negative bottom margin. */
  descent: number;
  /** Visual-only vertical nudge in px (positive = down), applied as a transform so the line never reflows. */
  offsetY: number;
  /** Full asset canvas relative to the slot when the asset has a `contentBox`; the padding overflows the slot. */
  media?: { left: number; top: number; width: number; height: number };
}

/**
 * Sizes an inline wordmark so its visual cap height (`capTop` → `baseline`) equals the headline cap height times
 * `scale`. Scaling the layout box (not a transform) keeps the baseline anchored and the neighbouring word spaces natural.
 * An asset `contentBox` (e.g. a padded Lottie canvas) becomes the layout box, so only the drawn wordmark takes space.
 */
export function cardWordmarkMetrics(wordmark: CardWordmark, asset: Asset, fontSize: number): CardWordmarkMetrics {
  const capTop = wordmark.capTop ?? 0;
  const baseline = wordmark.baseline ?? 1;
  const scale = wordmark.scale ?? 1;
  const height = (fontSize * CARD_CAP_HEIGHT_EM * scale) / Math.max(0.01, baseline - capTop);
  const box = asset.contentBox && asset.width && asset.height ? asset.contentBox : undefined;
  const aspect = box ? box.width / box.height : asset.width && asset.height ? asset.width / asset.height : 1;
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const metrics: CardWordmarkMetrics = {
    width: round2(height * aspect),
    height: round2(height),
    descent: round2(height * (1 - baseline)),
    offsetY: round2(fontSize * (wordmark.offsetY ?? 0)),
  };
  if (!box) return metrics;
  const k = height / box.height;
  metrics.media = {
    left: round2(-box.x * k),
    top: round2(-box.y * k),
    width: round2(asset.width! * k),
    height: round2(asset.height! * k),
  };
  return metrics;
}

export interface CardWordmarkWriteOnState {
  /** Cover drawn over the not-yet-written strokes, or null once the wordmark is fully written. */
  coverIndex: number | null;
  /** Horizontal offset as a fraction of the wordmark width. */
  slide: number;
}

/** Write-on cover and slide on beat-relative `clock` (whole cover frames, mapped from the project fps). */
export function cardWordmarkWriteOnState(writeOn: CardWordmarkWriteOn, clock: number, fps: number): CardWordmarkWriteOnState {
  const coverFps = writeOn.fps ?? fps;
  const index = Math.floor((Math.max(0, clock) * coverFps) / (fps > 0 ? fps : coverFps) + 1e-6);
  if (index >= writeOn.frames) return { coverIndex: null, slide: 0 };
  return { coverIndex: index, slide: writeOn.slide?.[index] ?? 0 };
}

/** Draws the wordmark asset inside its slot: a Lottie seeks to `lottieFrame`; a `contentBox` canvas overflows the slot. */
function CardWordmarkMedia({
  asset,
  metrics,
  lottieFrame,
}: {
  asset: Asset;
  metrics: CardWordmarkMetrics;
  lottieFrame: number | null;
}) {
  const style: CSSProperties = metrics.media
    ? { position: 'absolute', left: metrics.media.left, top: metrics.media.top, width: metrics.media.width, height: metrics.media.height }
    : { width: '100%', height: '100%' };
  switch (asset.kind) {
    case 'lottie':
      return <LottieAsset asset={asset} frame={lottieFrame} style={style} />;
    case 'image':
      return <ImageAsset asset={asset} fit="contain" style={style} />;
    case 'video':
    case 'audio':
    case 'avatar':
    case 'device':
      return null;
    default: {
      const unhandled: never = asset.kind;
      throw new Error(`Unhandled Asset kind: ${String(unhandled)}`);
    }
  }
}

export interface CardCycleSchedule {
  words: readonly string[];
  startFrame: number;
  holdFrames: number;
  transitionFrames: number;
  easing: Easing;
  direction: CardCycleDirection;
  color?: string;
}

export interface CardCycleWindow {
  fromIndex: number;
  toIndex: number;
  from: number;
  to: number;
}

export interface CardCycleState {
  fromIndex: number;
  toIndex: number;
  fromWord: string;
  toWord: string;
  transitioning: boolean;
  rawT: number;
  t: number;
  outYPct: number;
  outOpacity: number;
  inYPct: number;
  inOpacity: number;
}

function cycleDirectionSign(direction: CardCycleDirection): -1 | 1 {
  switch (direction) {
    case 'up':
      return -1;
    case 'down':
      return 1;
    default: {
      const unhandled: never = direction;
      throw new Error(`Unhandled CardCycleDirection: ${String(unhandled)}`);
    }
  }
}

/** Resolves a CardBeat's optional `cycleWords` configuration with fps-aware timing defaults. */
export function resolveCardCycleSchedule(beat: CardBeat, fps: number): CardCycleSchedule | null {
  const cfg = beat.cycleWords;
  if (!cfg || cfg.words.length === 0) return null;
  const safeFps = fps > 0 ? fps : 24;
  const revealEnd = cardRevealStartFrame(beat) + cardRevealFrames(beat, safeFps);
  const startFrame = cfg.startFrame ?? revealEnd + Math.round(safeFps * CARD_CYCLE_DEFAULT_START_DELAY_SEC);
  const holdFrames = cfg.holdFrames ?? Math.max(0, Math.round(safeFps * CARD_CYCLE_DEFAULT_HOLD_SEC));
  const transitionFrames = cfg.transitionFrames ?? Math.max(1, Math.round(safeFps * CARD_CYCLE_DEFAULT_TRANSITION_SEC));
  return {
    words: cfg.words,
    startFrame,
    holdFrames,
    transitionFrames,
    easing: cfg.easing ?? CARD_CYCLE_DEFAULT_EASING,
    direction: cfg.direction ?? 'up',
    color: cfg.color,
  };
}

/** Beat-relative transition windows `[from, to]` for every word swap in `beat.cycleWords`. */
export function cardCycleWindows(beat: CardBeat, fps: number): CardCycleWindow[] {
  const schedule = resolveCardCycleSchedule(beat, fps);
  if (!schedule || schedule.words.length < 2) return [];
  const { words, startFrame, holdFrames, transitionFrames } = schedule;
  const step = transitionFrames + holdFrames;
  const windows: CardCycleWindow[] = [];
  for (let k = 0; k < words.length - 1; k++) {
    const from = startFrame + k * step;
    windows.push({
      fromIndex: k,
      toIndex: k + 1,
      from,
      to: from + transitionFrames,
    });
  }
  return windows;
}

/** Deterministically evaluates kinetic word-cycling state from fractional beat-relative `frame`. */
export function evaluateCardCycle(schedule: CardCycleSchedule, frame: number): CardCycleState {
  const { words, startFrame, holdFrames, transitionFrames, easing, direction } = schedule;
  const lastIdx = words.length - 1;
  const hold = (index: number): CardCycleState => {
    const word = words[index] ?? words[0] ?? '';
    return {
      fromIndex: index,
      toIndex: index,
      fromWord: word,
      toWord: word,
      transitioning: false,
      rawT: 0,
      t: 0,
      outYPct: 0,
      outOpacity: 1,
      inYPct: 0,
      inOpacity: 0,
    };
  };

  if (lastIdx <= 0) return hold(0);

  if (transitionFrames <= 0) {
    if (frame < startFrame) return hold(0);
    if (holdFrames <= 0) return hold(lastIdx);
    const idx = Math.min(lastIdx, 1 + Math.floor((frame - startFrame) / holdFrames));
    return hold(idx);
  }

  const elapsed = frame - startFrame;
  if (elapsed <= 0) return hold(0);

  const step = transitionFrames + holdFrames;
  const k = Math.floor(elapsed / step);
  if (k >= lastIdx) return hold(lastIdx);

  const local = elapsed - k * step;
  if (local <= 0) return hold(k);
  if (local >= transitionFrames) return hold(k + 1);

  const rawT = clamp(local / transitionFrames, 0, 1);
  const t = resolveEasing(easing)(rawT);
  const sign = cycleDirectionSign(direction);
  return {
    fromIndex: k,
    toIndex: k + 1,
    fromWord: words[k]!,
    toWord: words[k + 1]!,
    transitioning: true,
    rawT,
    t,
    outYPct: sign * CARD_CYCLE_TRAVEL_PCT * t,
    outOpacity: clamp(1 - t, 0, 1),
    inYPct: -sign * CARD_CYCLE_TRAVEL_PCT * (1 - t),
    inOpacity: clamp(t, 0, 1),
  };
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
const cycleWidthCache = new Map<string, number>();

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) return measureCtx;
  if (typeof document === 'undefined' || (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))) {
    measureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  } catch {
    measureCtx = null;
  }
  return measureCtx;
}

/** Deterministic proportional fallback width (px) used during SSR / jsdom when 2D canvas measurement is unavailable. */
export function estimateCycleWordWidthPx(
  word: string,
  fontSize: number,
  letterSpacingEm = CARD_LETTER_SPACING_EM,
): number {
  const chars = Array.from(word);
  if (chars.length === 0) return 0;
  let units = 0;
  for (const ch of chars) {
    if (ch === ' ') units += 0.28;
    else if (/^[ilI1.,!|:;'`’‘]$/.test(ch)) units += 0.26;
    else if (/^[fjrt()\[\]{}\-\/\\]$/.test(ch)) units += 0.36;
    else if (/^[mwMW@%]$/.test(ch)) units += 0.86;
    else if (/^[A-Z]$/.test(ch)) units += 0.68;
    else if (/^[sczea]$/.test(ch)) units += 0.53;
    else if (/[\u3000-\u9FFF\uF900-\uFAFF\uAC00-\uD7AF]/.test(ch)) units += 1.0;
    else units += 0.58;
  }
  const tracking = Math.max(0, chars.length - 1) * letterSpacingEm;
  return Math.round(Math.max(0, (units + tracking) * fontSize) * 100) / 100;
}

function measureCycleWordWidthPx(word: string, fontSize: number, fontEpoch: number): number {
  const key = `${fontEpoch}:${fontSize}:${word}`;
  const cached = cycleWidthCache.get(key);
  if (cached !== undefined) return cached;

  const ctx = getMeasureContext();
  let width = 0;
  if (ctx) {
    ctx.font = `600 ${fontSize}px ${FONT_STACK}`;
    const letterSpacingCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    const hasNativeLetterSpacing = typeof letterSpacingCtx.letterSpacing === 'string';
    if (hasNativeLetterSpacing) {
      letterSpacingCtx.letterSpacing = `${(CARD_LETTER_SPACING_EM * fontSize).toFixed(4)}px`;
    }
    const measured = ctx.measureText(word).width;
    if (Number.isFinite(measured) && measured > 0) {
      const trackingAdjust = hasNativeLetterSpacing
        ? 0
        : Math.max(0, Array.from(word).length - 1) * CARD_LETTER_SPACING_EM * fontSize;
      width = Math.round(Math.max(0, measured + trackingAdjust) * 100) / 100;
    }
  }
  if (width <= 0) {
    width = estimateCycleWordWidthPx(word, fontSize, CARD_LETTER_SPACING_EM);
  }
  cycleWidthCache.set(key, width);
  return width;
}

/**
 * Ensures inline-plate copy contains a `{{plate}}` token: preserves explicit placement, otherwise inserts right after
 * "together" (with trailing punctuation) or at the headline midpoint so switching to Inline works immediately.
 */
export function injectInlinePlateToken(text: string): string {
  if (text.includes(CARD_INLINE_PLATE_TOKEN)) return text;
  if (!text.trim()) return CARD_INLINE_PLATE_TOKEN;
  const togetherRe = /(\btogether[,.;:!?]?)/i;
  if (togetherRe.test(text)) {
    return text.replace(togetherRe, `$1 ${CARD_INLINE_PLATE_TOKEN}`);
  }
  const tokens = text.split(/(\s+)/);
  const wordIndexes = tokens.reduce<number[]>((acc, tok, i) => {
    if (tok && !/^\s+$/.test(tok)) acc.push(i);
    return acc;
  }, []);
  if (wordIndexes.length >= 2) {
    const midIdx = wordIndexes[Math.floor(wordIndexes.length / 2) - 1]!;
    tokens.splice(midIdx + 1, 0, ' ', CARD_INLINE_PLATE_TOKEN);
    return tokens.join('');
  }
  const cjkPause = text.search(/[、，]/);
  if (cjkPause >= 0 && cjkPause < text.length - 1) {
    return `${text.slice(0, cjkPause + 1)}${CARD_INLINE_PLATE_TOKEN}${text.slice(cjkPause + 1)}`;
  }
  const mid = Math.max(1, Math.floor(text.length / 2));
  return `${text.slice(0, mid)}${CARD_INLINE_PLATE_TOKEN}${text.slice(mid)}`;
}

type TextPart =
  | { kind: 'word'; text: string; wordIndex: number }
  | { kind: 'plate'; slot: 'primary' | 'secondary'; wordIndex: number; hasLeft: boolean; hasRight: boolean }
  | { kind: 'cycle'; wordIndex: number }
  | { kind: 'wordmark'; wordIndex: number }
  | { kind: 'space'; text: string }
  | { kind: 'br' };

const CJK_TRAILING_PUNCT = /^[。、！？，．：；」』】）〕〉》・…—]+$/;

function appendSegmentedChunk(
  chunk: string,
  segmenter: Intl.Segmenter | null,
  parts: TextPart[],
  nextWordIndex: () => number,
): void {
  if (!chunk) return;
  if (!segmenter) {
    for (const token of chunk.split(/(\s+)/)) {
      if (!token) continue;
      if (/^\s+$/.test(token)) parts.push({ kind: 'space', text: token });
      else parts.push({ kind: 'word', text: token, wordIndex: nextWordIndex() });
    }
    return;
  }

  const raw = [...segmenter.segment(chunk)];
  for (const seg of raw) {
    const t = seg.segment;
    if (!t) continue;
    if (/^\s+$/.test(t)) {
      parts.push({ kind: 'space', text: t });
      continue;
    }
    const prev = parts[parts.length - 1];
    // Attach punctuation (like "," "." "!" or CJK "。") to the preceding word so it never orphans or splits rhythm.
    if (!seg.isWordLike && prev?.kind === 'word') {
      prev.text += t;
      continue;
    }
    if (CJK_TRAILING_PUNCT.test(t) && prev?.kind === 'word') {
      prev.text += t;
      continue;
    }
    // Attach opening quotes/brackets to the following word by merging when a word follows a non-word-like prefix.
    if (seg.isWordLike && prev?.kind === 'word' && /^["'“‘(\[【「『]+$/.test(prev.text)) {
      prev.text += t;
      continue;
    }
    parts.push({ kind: 'word', text: t, wordIndex: nextWordIndex() });
  }
}

/**
 * Splits headline copy into masked word tokens (and optional inline `{{plate}}` / `{{plate2}}` / `{{cycle}}` /
 * `{{wordmark}}` tokens) using Intl.Segmenter while keeping adjacent punctuation glued to its word and preserving
 * explicit line breaks.
 */
function segmentHeadline(
  text: string,
  locale: Locale,
  inlinePlate = false,
  inlineCycle = false,
  inlineWordmark = false,
): { parts: TextPart[]; wordCount: number } {
  const parts: TextPart[] = [];
  let wordCount = 0;
  const nextWordIndex = () => wordCount++;
  const lines = text.split('\n');
  const SegmenterCtor = typeof Intl !== 'undefined' ? (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter : undefined;
  const segmenter = SegmenterCtor ? new SegmenterCtor(langAttr(locale), { granularity: 'word' }) : null;

  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) parts.push({ kind: 'br' });
    if (!line) return;

    const hasPlateToken =
      inlinePlate && (line.includes(CARD_INLINE_PLATE_TOKEN) || line.includes(CARD_INLINE_PLATE2_TOKEN));
    const hasCycleToken = inlineCycle && line.includes(CARD_CYCLE_TOKEN);
    const hasWordmarkToken = inlineWordmark && line.includes(CARD_INLINE_WORDMARK_TOKEN);
    if (!hasPlateToken && !hasCycleToken && !hasWordmarkToken) {
      appendSegmentedChunk(line, segmenter, parts, nextWordIndex);
      return;
    }

    const tokenRe = /(\{\{plate2?\}\}|\{\{cycle\}\}|\{\{wordmark\}\})/g;
    const segments = line.split(tokenRe);
    // segments alternates: [text, token, text, token, ..., text]
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (inlinePlate && (seg === CARD_INLINE_PLATE_TOKEN || seg === CARD_INLINE_PLATE2_TOKEN)) {
        const prevText = (segments[i - 1] ?? '').replace(/[ \t]+$/, '');
        const nextText = (segments[i + 1] ?? '').replace(/^[ \t]+/, '');
        const hasLeft = prevText.length > 0 || i > 1;
        const hasRight = nextText.length > 0 || i < segments.length - 2;
        parts.push({
          kind: 'plate',
          slot: seg === CARD_INLINE_PLATE2_TOKEN ? 'secondary' : 'primary',
          wordIndex: nextWordIndex(),
          hasLeft,
          hasRight,
        });
        continue;
      }
      if (inlineCycle && seg === CARD_CYCLE_TOKEN) {
        parts.push({
          kind: 'cycle',
          wordIndex: nextWordIndex(),
        });
        continue;
      }
      if (inlineWordmark && seg === CARD_INLINE_WORDMARK_TOKEN) {
        parts.push({ kind: 'wordmark', wordIndex: nextWordIndex() });
        continue;
      }
      let chunk = seg;
      const prevSeg = segments[i - 1];
      const nextSeg = segments[i + 1];
      const prevIsPlate =
        inlinePlate && (prevSeg === CARD_INLINE_PLATE_TOKEN || prevSeg === CARD_INLINE_PLATE2_TOKEN);
      const nextIsPlate =
        inlinePlate && (nextSeg === CARD_INLINE_PLATE_TOKEN || nextSeg === CARD_INLINE_PLATE2_TOKEN);
      if (prevIsPlate) chunk = chunk.replace(/^[ \t]+/, '');
      if (nextIsPlate) chunk = chunk.replace(/[ \t]+$/, '');
      appendSegmentedChunk(chunk, segmenter, parts, nextWordIndex);
    }
  });

  return { parts, wordCount };
}

function CardMarkLockup({
  assets,
  size,
  background,
  opacity,
  scale,
  risePx,
}: {
  assets: Asset[];
  size: number;
  background: string;
  opacity: number;
  scale: number;
  risePx: number;
}) {
  const isPair = assets.length >= 2;
  const overlap = isPair ? Math.round(size * 0.18) : 0;
  const ring = isPair ? Math.max(3, Math.round(size * 0.045)) : 0;
  const ringColor = background.trim().startsWith('#') ? background : '#FFFFFF';

  return (
    <div
      data-muse-card-mark
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity,
        transform: scale !== 1 || risePx > 0 ? `translateY(${risePx}px) scale(${scale})` : undefined,
        transformOrigin: 'center center',
      }}
    >
      {assets.slice(0, 2).map((asset, i) => {
        const crop = AVATAR_CROPS[asset.path];
        return (
          <div
            key={`${asset.id}:${i}`}
            style={{
              position: 'relative',
              width: size,
              height: size,
              borderRadius: 9999,
              overflow: 'hidden',
              flexShrink: 0,
              marginLeft: i > 0 ? -overlap : 0,
              background: '#f2f3f5',
              boxShadow: isPair
                ? `0 0 0 ${ring}px ${ringColor}, 0 8px 22px rgba(0, 0, 0, 0.08)`
                : '0 8px 22px rgba(0, 0, 0, 0.08)',
              zIndex: i === 0 ? 2 : 1,
            }}
          >
            <ImageAsset
              asset={asset}
              fit="cover"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                ...(crop
                  ? {
                      transformOrigin: `${crop.x * 100}% ${crop.y * 100}%`,
                      transform: `translate(${(0.5 - crop.x) * 100}%, ${(0.5 - crop.y) * 100}%) scale(${crop.zoom})`,
                    }
                  : null),
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

function CircularCardAvatar({
  asset,
  size,
  ringPx,
  ringColor,
  shadow,
  rotateDeg = 0,
  zIndex = 1,
  marginLeft = 0,
  marginTop = 0,
  dataAttr,
}: {
  asset: Asset | undefined;
  size: number;
  ringPx: number;
  ringColor: string;
  shadow: string;
  rotateDeg?: number;
  zIndex?: number;
  marginLeft?: number;
  marginTop?: number;
  dataAttr?: string;
}) {
  const crop = asset ? AVATAR_CROPS[asset.path] : undefined;
  return (
    <div
      data-muse-connection-avatar={dataAttr}
      style={{
        position: 'relative',
        width: size,
        height: size,
        borderRadius: 9999,
        overflow: 'hidden',
        flexShrink: 0,
        marginLeft,
        marginTop,
        background: '#f2f3f5',
        boxShadow: ringPx > 0 ? `0 0 0 ${ringPx}px ${ringColor}, ${shadow}` : shadow,
        transform: rotateDeg !== 0 ? `rotate(${rotateDeg}deg)` : undefined,
        zIndex,
      }}
    >
      {asset ? (
        <ImageAsset
          asset={asset}
          fit="cover"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            ...(crop
              ? {
                  transformOrigin: `${crop.x * 100}% ${crop.y * 100}%`,
                  transform: `translate(${(0.5 - crop.x) * 100}%, ${(0.5 - crop.y) * 100}%) scale(${crop.zoom})`,
                }
              : null),
          }}
        />
      ) : null}
    </div>
  );
}

function CardConnectionPod({
  side,
  node,
  personAsset,
  museAsset,
  personLabel,
  museLabel,
  personSize,
  museSize,
  overlap,
  ringPx,
  ringColor,
  captionSize,
  subCaptionSize,
  locale,
  slideX,
  enterOpacity,
  enterScale,
  enterRisePx,
}: {
  side: 'left' | 'right';
  node: CardConnectionNode;
  personAsset: Asset | undefined;
  museAsset: Asset | undefined;
  personLabel: string;
  museLabel: string;
  personSize: number;
  museSize: number;
  overlap: number;
  ringPx: number;
  ringColor: string;
  captionSize: number;
  subCaptionSize: number;
  locale: Locale;
  slideX: number;
  enterOpacity: number;
  enterScale: number;
  enterRisePx: number;
}) {
  const accent = node.accentColor ?? (side === 'left' ? '#116B4B' : '#5D34B8');
  const pillBg = side === 'left' ? 'rgba(207, 245, 228, 0.88)' : 'rgba(232, 220, 255, 0.88)';
  const shadow = '0 10px 26px rgba(17, 17, 18, 0.10)';
  const museDropOffset = Math.round((personSize - museSize) * 0.55);

  const personEl = (
    <CircularCardAvatar
      asset={personAsset}
      size={personSize}
      ringPx={Math.max(2, Math.round(ringPx * 0.6))}
      ringColor={ringColor}
      shadow={shadow}
      rotateDeg={side === 'left' ? -4 : 4}
      zIndex={1}
      marginLeft={side === 'right' ? -overlap : 0}
      dataAttr={`${side}-person`}
    />
  );

  const museEl = (
    <CircularCardAvatar
      asset={museAsset}
      size={museSize}
      ringPx={ringPx}
      ringColor={ringColor}
      shadow="0 10px 24px rgba(17, 17, 18, 0.14)"
      rotateDeg={side === 'left' ? 5 : -5}
      zIndex={2}
      marginLeft={side === 'left' ? -overlap : 0}
      marginTop={museDropOffset}
      dataAttr={`${side}-muse`}
    />
  );

  const transforms: string[] = [];
  if (slideX !== 0) transforms.push(`translateX(${slideX.toFixed(2)}px)`);
  if (enterRisePx !== 0) transforms.push(`translateY(${enterRisePx.toFixed(2)}px)`);
  if (enterScale !== 1) transforms.push(`scale(${enterScale.toFixed(4)})`);

  return (
    <div
      data-muse-connection-pod={side}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: Math.round(captionSize * 0.55),
        opacity: enterOpacity,
        transform: transforms.length ? transforms.join(' ') : undefined,
        transformOrigin: 'center center',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'center' }}>
        {side === 'left' ? (
          <>
            {personEl}
            {museEl}
          </>
        ) : (
          <>
            {museEl}
            {personEl}
          </>
        )}
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: Math.max(4, Math.round(subCaptionSize * 0.25)),
        }}
      >
        <span
          style={{
            fontFamily: FONT_STACK,
            fontSize: captionSize,
            lineHeight: 1.15,
            fontWeight: 600,
            color: '#111112',
            letterSpacing: '-0.015em',
            whiteSpace: 'nowrap',
            ...localeTextStyle(locale),
          }}
        >
          {personLabel}
        </span>
        <span
          style={{
            fontFamily: FONT_STACK,
            fontSize: subCaptionSize,
            lineHeight: 1.15,
            fontWeight: 600,
            color: accent,
            background: pillBg,
            padding: `${Math.max(4, Math.round(subCaptionSize * 0.22))}px ${Math.round(subCaptionSize * 0.62)}px`,
            borderRadius: 9999,
            whiteSpace: 'nowrap',
            ...localeTextStyle(locale),
          }}
        >
          {museLabel}
        </span>
      </div>
    </div>
  );
}

/** Animated 2D Person-to-Muse connection lockup showing two people paired with their Muses as the Muses connect. */
function CardConnectionLockup({
  beatId,
  connection,
  project,
  locale,
  formatId,
  background,
  frame,
  scale,
  animate,
  fadeOutOpacity = 1,
  fadeOutScale = 1,
}: {
  beatId: string;
  connection: CardConnection;
  project: Project;
  locale: Locale;
  formatId: FormatId;
  background: string;
  frame: Frame;
  scale: number;
  animate: boolean;
  fadeOutOpacity?: number;
  fadeOutScale?: number;
}) {
  const compact = formatId === '9x16' ? 0.92 : formatId === '4x5' ? 0.96 : 1;
  const unit = Math.round(108 * scale * compact);
  const personSize = Math.round(unit * 1.12);
  const museSize = Math.round(unit * 0.98);
  const overlap = Math.round(museSize * 0.22);
  const ringPx = Math.max(4, Math.round(unit * 0.048));
  const bridgeWidth = Math.round(unit * 1.16);
  const badgeSize = Math.round(unit * 0.34);
  const captionSize = Math.round(25 * scale * compact);
  const subCaptionSize = Math.round(19 * scale * compact);
  const ringColor = background.trim().startsWith('#') ? background : '#FFFFFF';

  const leftPerson = getAsset(project, connection.left.personAvatar);
  const leftMuse = getAsset(project, connection.left.museAvatar);
  const rightPerson = getAsset(project, connection.right.personAvatar);
  const rightMuse = getAsset(project, connection.right.museAvatar);

  const leftPersonLabel = localizedString(project, locale, `card:${beatId}:left:person`, connection.left.personName);
  const leftMuseLabel = localizedString(project, locale, `card:${beatId}:left:muse`, connection.left.museLabel);
  const rightPersonLabel = localizedString(project, locale, `card:${beatId}:right:person`, connection.right.personName);
  const rightMuseLabel = localizedString(project, locale, `card:${beatId}:right:muse`, connection.right.museLabel);

  const connectFrame = connection.connectFrame ?? 14;
  const enterT = animate ? clamp(frame / 12, 0, 1) : 1;
  const enterOpacity = animate ? progress(frame, 0, 6, 'easeOutCubic') : 1;
  const enterScale = animate ? 0.88 + 0.12 * easeOutBack(enterT, 1.1) : 1;
  const enterRisePx = animate ? 14 * scale * (1 - progress(frame, 0, 12, 'easeOutQuint')) : 0;

  const connectT = animate ? progress(frame, connectFrame, 18, 'easeOutQuint') : 1;
  const badgeRawT = animate ? clamp((frame - (connectFrame + 4)) / 12, 0, 1) : 1;
  const badgeScale = animate ? (badgeRawT <= 0 ? 0 : easeOutBack(badgeRawT, 1.35)) : 1;
  const badgeOpacity = animate ? progress(frame, connectFrame + 3, 5, 'easeOutCubic') : 1;
  const pulseRaw = animate ? clamp((frame - (connectFrame + 6)) / 18, 0, 1) : 0;
  const pulseScale = 1 + pulseRaw * 1.45;
  const pulseOpacity = animate && pulseRaw > 0 && pulseRaw < 1 ? Math.sin(pulseRaw * Math.PI) * 0.42 : 0;
  const slidePx = Math.round(unit * 0.08 * connectT);

  const leftAccent = connection.left.accentColor ?? '#116B4B';
  const rightAccent = connection.right.accentColor ?? '#5D34B8';
  const bridgeTopOffset = Math.round(personSize * 0.54);

  return (
    <div
      data-muse-card-connection={beatId}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        gap: Math.round(unit * 0.14),
        opacity: fadeOutOpacity < 1 ? fadeOutOpacity : undefined,
        transform: fadeOutScale !== 1 ? `scale(${fadeOutScale})` : undefined,
        transformOrigin: fadeOutScale !== 1 ? 'center center' : undefined,
      }}
    >
      <CardConnectionPod
        side="left"
        node={connection.left}
        personAsset={leftPerson}
        museAsset={leftMuse}
        personLabel={leftPersonLabel}
        museLabel={leftMuseLabel}
        personSize={personSize}
        museSize={museSize}
        overlap={overlap}
        ringPx={ringPx}
        ringColor={ringColor}
        captionSize={captionSize}
        subCaptionSize={subCaptionSize}
        locale={locale}
        slideX={slidePx}
        enterOpacity={enterOpacity}
        enterScale={enterScale}
        enterRisePx={enterRisePx}
      />

      {/* Animated connection bridge linking the two inner Muses */}
      <div
        data-muse-connection-bridge=""
        style={{
          position: 'relative',
          width: bridgeWidth,
          height: badgeSize,
          marginTop: Math.max(0, bridgeTopOffset - Math.round(badgeSize / 2)),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          opacity: enterOpacity,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            height: Math.max(3, Math.round(3.5 * scale)),
            borderRadius: 9999,
            background: 'rgba(17, 17, 18, 0.10)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            height: Math.max(3, Math.round(4 * scale)),
            borderRadius: 9999,
            background: `linear-gradient(90deg, ${leftAccent}, ${rightAccent})`,
            transform: `scaleX(${connectT.toFixed(4)})`,
            transformOrigin: 'center center',
            opacity: connectT > 0.01 ? 0.9 : 0,
          }}
        />
        {pulseOpacity > 0.005 ? (
          <div
            style={{
              position: 'absolute',
              width: badgeSize,
              height: badgeSize,
              borderRadius: 9999,
              border: `${Math.max(2, Math.round(2.5 * scale))}px solid ${leftAccent}`,
              opacity: pulseOpacity,
              transform: `scale(${pulseScale.toFixed(4)})`,
            }}
          />
        ) : null}
        <div
          data-muse-connection-node=""
          style={{
            position: 'relative',
            width: badgeSize,
            height: badgeSize,
            borderRadius: 9999,
            background: '#111112',
            color: '#FFFFFF',
            boxShadow: `0 0 0 ${Math.max(3, Math.round(3.5 * scale))}px ${ringColor}, 0 6px 16px rgba(17, 17, 18, 0.16)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: badgeOpacity,
            transform: `scale(${badgeScale.toFixed(4)})`,
          }}
        >
          <svg
            aria-hidden="true"
            width={Math.round(badgeSize * 0.56)}
            height={Math.round(badgeSize * 0.56)}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
        </div>
      </div>

      <CardConnectionPod
        side="right"
        node={connection.right}
        personAsset={rightPerson}
        museAsset={rightMuse}
        personLabel={rightPersonLabel}
        museLabel={rightMuseLabel}
        personSize={personSize}
        museSize={museSize}
        overlap={overlap}
        ringPx={ringPx}
        ringColor={ringColor}
        captionSize={captionSize}
        subCaptionSize={subCaptionSize}
        locale={locale}
        slideX={-slidePx}
        enterOpacity={enterOpacity}
        enterScale={enterScale}
        enterRisePx={enterRisePx}
      />
    </div>
  );
}

/** Plate frames available at the project fps, when known. */
function plateFrameCount(asset: Asset, fps: number, extracted?: number): number | undefined {
  if (extracted) return extracted;
  if (asset.frameCount && (!asset.fps || Math.abs(asset.fps - fps) < 0.01)) return asset.frameCount;
  if (asset.durationSec) return Math.max(1, Math.floor(asset.durationSec * fps + 1e-6));
  return asset.frameCount;
}

/** Pure-white rounded capsule or card housing a deterministically cropped live video or image plate. */
function CardPlatePill({
  beatId,
  asset,
  sourceFrame,
  width,
  height,
  crop,
  variant,
  treatment,
  aspect,
  opacity,
  scale,
  risePx = 0,
}: {
  beatId: string;
  asset: Asset;
  sourceFrame: number;
  width: number;
  height: number;
  crop: Required<CardPlateCrop>;
  variant: 'bubble' | 'inline';
  treatment: CardPlateTreatment;
  aspect: CardPlateAspect;
  opacity: number;
  scale: number;
  risePx?: number;
}) {
  const srcAspect = asset.width && asset.height ? asset.width / asset.height : 16 / 9;
  const baseW = Math.max(width, height * srcAspect);
  const baseH = baseW / srcAspect;
  const renderW = Math.round(baseW * crop.zoom * 100) / 100;
  const renderH = Math.round(baseH * crop.zoom * 100) / 100;
  const left = Math.round((width / 2 - crop.x * renderW) * 100) / 100;
  const top = Math.round((height / 2 - crop.y * renderH) * 100) / 100;
  const treatmentStyle = cardPlateTreatmentStyle(treatment, height);

  const mediaStyle: CSSProperties = {
    position: 'absolute',
    left,
    top,
    width: renderW,
    height: renderH,
    maxWidth: 'none',
    maxHeight: 'none',
  };

  const transforms: string[] = [];
  if (risePx !== 0) transforms.push(`translateY(${risePx}px)`);
  if (scale !== 1) transforms.push(`scale(${scale})`);

  return (
    <span
      data-muse-card-plate={beatId}
      data-muse-card-plate-style={variant}
      data-muse-card-plate-treatment={treatment}
      data-muse-card-plate-aspect={aspect}
      style={{
        position: 'relative',
        display: 'block',
        width,
        height,
        boxSizing: 'border-box',
        overflow: 'hidden',
        background: '#FFFFFF',
        ...treatmentStyle,
        opacity,
        transform: transforms.length ? transforms.join(' ') : undefined,
        transformOrigin: 'center center',
        flexShrink: 0,
      }}
    >
      {asset.kind === 'video' ? (
        <VideoFrame asset={asset} sourceFrame={sourceFrame} fit="cover" style={mediaStyle} />
      ) : (
        <ImageAsset asset={asset} fit="cover" style={mediaStyle} />
      )}
    </span>
  );
}

/** Unclipped floating Y-rise + smooth opacity fade-in for a single word/token during `reveal: 'words'`. */
function evaluateWordReveal(
  frame: number,
  start: number,
  duration: number,
  maxRisePx: number,
): { opacity: number; risePx: number } {
  const riseT = progress(frame, start, duration, 'easeOutCubic');
  const rawOpacity = progress(frame, start, Math.max(0.5, duration * 0.85), 'easeOutCubic');
  const opacity = rawOpacity >= 1 ? 1 : Math.round(rawOpacity * 10000) / 10000;
  const risePx = riseT >= 1 ? 0 : Math.round(maxRisePx * (1 - riseT) * 100) / 100;
  return { opacity, risePx };
}

/** Inline-block slot for kinetic word cycling with smooth width interpolation and fractional-frame Y/opacity motion. */
function CardCycleSlot({
  beatId,
  schedule,
  state,
  fontSize,
  revealActive,
  revealOpacity,
  revealRisePx,
}: {
  beatId: string;
  schedule: CardCycleSchedule;
  state: CardCycleState;
  fontSize: number;
  revealActive: boolean;
  revealOpacity: number;
  revealRisePx: number;
}) {
  const [fontEpoch, setFontEpoch] = useState(0);
  useEffect(() => {
    if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts?.ready) return;
    if (document.fonts.status === 'loaded') return;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (!cancelled) setFontEpoch((n) => n + 1);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const fromWidth = measureCycleWordWidthPx(state.fromWord, fontSize, fontEpoch);
  const toWidth = state.transitioning ? measureCycleWordWidthPx(state.toWord, fontSize, fontEpoch) : fromWidth;
  const slotWidthPx = Math.round((fromWidth + (toWidth - fromWidth) * state.t) * 100) / 100;

  const outYPct = Math.round(state.outYPct * 100) / 100;
  const inYPct = Math.round(state.inYPct * 100) / 100;
  const outOpacity = Math.round(state.outOpacity * 10000) / 10000;
  const inOpacity = Math.round(state.inOpacity * 10000) / 10000;

  const layerBaseStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    paddingTop: '0.06em',
    boxSizing: 'border-box',
    display: 'flex',
    justifyContent: 'center',
    whiteSpace: 'nowrap',
  };

  const wordContent = state.transitioning ? (
    <>
      <span
        data-muse-card-cycle-word="outgoing"
        style={{
          ...layerBaseStyle,
          opacity: outOpacity,
          transform: outYPct !== 0 ? `translateY(${outYPct}%)` : undefined,
        }}
      >
        {state.fromWord}
      </span>
      <span
        data-muse-card-cycle-word="incoming"
        style={{
          ...layerBaseStyle,
          opacity: inOpacity,
          transform: inYPct !== 0 ? `translateY(${inYPct}%)` : undefined,
        }}
      >
        {state.toWord}
      </span>
    </>
  ) : (
    <span
      data-muse-card-cycle-word="active"
      style={{
        ...layerBaseStyle,
        opacity: 1,
      }}
    >
      {state.fromWord}
    </span>
  );

  const swapContent = state.transitioning ? (
    <span
      style={{
        position: 'absolute',
        inset: 0,
        clipPath: 'inset(0 -9999px 0 -9999px)',
      }}
    >
      {wordContent}
    </span>
  ) : (
    wordContent
  );

  return (
    <span
      data-muse-card-cycle={beatId}
      data-muse-card-cycle-index={state.transitioning ? `${state.fromIndex}->${state.toIndex}` : String(state.fromIndex)}
      data-muse-card-cycle-state={state.transitioning ? 'transitioning' : 'holding'}
      style={{
        position: 'relative',
        display: 'inline-block',
        verticalAlign: 'baseline',
        width: slotWidthPx,
        paddingTop: '0.06em',
        marginTop: '-0.06em',
        paddingBottom: '0.18em',
        marginBottom: '-0.18em',
        overflow: 'visible',
        whiteSpace: 'nowrap',
        color: schedule.color || undefined,
      }}
    >
      <span aria-hidden="true" style={{ display: 'inline-block', width: 0, visibility: 'hidden' }}>
        {'\u200B'}
      </span>
      {revealActive ? (
        <span
          style={{
            position: 'absolute',
            inset: 0,
            opacity: revealOpacity,
            transform: revealRisePx > 0 ? `translateY(${revealRisePx}px)` : undefined,
          }}
        >
          {swapContent}
        </span>
      ) : (
        swapContent
      )}
    </span>
  );
}

/** Rising 3D/2D phone overlay mounted above the card text layer of a composite CardBeat. */
function CardPhoneOverlayView({ beat, phone, frame }: { beat: CardBeat; phone: CardPhoneOverlay; frame: Frame }) {
  const phoneBeat = useMemo<PhoneBeat>(
    () => ({
      id: beat.id,
      label: beat.label,
      durationFrames: beat.durationFrames,
      enabled: beat.enabled,
      type: 'phone',
      device: phone.device,
      entrance: phone.entrance,
      exit: phone.exit,
      punchIn: phone.punchIn,
      layout: phone.layout,
      screen: phone.screen,
      screenStartFrame: phone.screenStartFrame,
      background: { kind: 'transparent' },
      contactShadow: phone.contactShadow,
    }),
    [beat.id, beat.label, beat.durationFrames, beat.enabled, phone],
  );

  return (
    <PhoneOverlayRenderer
      phoneBeat={phoneBeat}
      frame={frame}
      zIndex={2}
      dataAttr={{ 'data-muse-card-phone': beat.id }}
    />
  );
}

/** End card: solid or gradient fill with optional closing plate (full-bleed, compact bubble above, or inline inside headline), Muse mark lockup, word-by-word floating rise + fade (or block fade / instant) headline, and optional rising 3D/2D phone overlay. */
export function CardBeatView({ beat }: { beat: CardBeat }) {
  const { project, locale, format, fps, layers, frameSources, showPlaceholderLabels } = useFrameContext();
  const { frame } = useBeat();
  const showBackground = layers.background;
  const showPhone = layers.phone && Boolean(beat.phone);
  if (!showBackground && !showPhone) return <></>;

  const plateStyle: CardPlateStyle = beat.plateStyle ?? 'full';
  const inlinePlatesHidden = plateStyle === 'inline' && beat.showInlinePlates === false;
  const plateTreatment: CardPlateTreatment = beat.plateTreatment ?? 'borderless';
  const plateAspect: CardPlateAspect = beat.plateAspect ?? 'pill';
  const baseText = getCardHeadline(beat, format.id);
  const localizedText = localizedString(project, locale, `card:${beat.id}`, baseText);

  const revealMode: CardReveal = beat.reveal ?? 'words';
  const totalFrames = cardRevealFrames(beat, fps);
  const revealClock = frame - cardRevealStartFrame(beat);
  // Staccato words step on whole frames: motion-blur sub-frames (shutter centered on each frame) must never average a pop-on into a fade.
  const wordClock = revealMode === 'staccato' ? Math.round(revealClock) : revealClock;
  const scale = Math.sqrt(format.width / 1080);
  const fontScale = beat.fontScales?.[format.id] ?? beat.fontScale ?? 1;
  const fontSize = Math.round(CARD_BASE_FONT_PX * fontScale * scale);

  const safe = safeRect(format.id);
  // Centered on the frame on both axes (safe insets can be lopsided); the text box stays inside the safe area.
  const centerX = format.width / 2;
  const centerY = format.height / 2;
  const halfSpan = Math.min(centerX - safe.x, safe.x + safe.width - centerX);
  const halfSpanY = Math.min(centerY - safe.y, safe.y + safe.height - centerY);
  // Inline display lockups need comfortable symmetric breathing room in 9:16 so an inline pill line doesn't force-wrap awkwardly.
  const contentHalfSpan =
    plateStyle === 'inline' && !inlinePlatesHidden ? Math.max(halfSpan, Math.round(format.width * 0.425)) : halfSpan;

  // Optional closing video or image plate (resolved per locale) + optional second inline plate (`{{plate2}}`)
  const { assetId: plateId, trimInFrame: plateTrimInFrame } = resolveCardPlate(beat, locale);
  const plateAsset = plateId ? getAsset(project, plateId) : undefined;
  const drawablePlate = plateAsset && (plateAsset.kind === 'video' || plateAsset.kind === 'image') ? plateAsset : undefined;
  const { assetId: secondaryPlateId, trimInFrame: secondaryPlateTrimInFrame } = resolveCardSecondaryPlate(beat);
  const secondaryPlateAsset = secondaryPlateId ? getAsset(project, secondaryPlateId) : undefined;
  const drawableSecondaryPlate =
    secondaryPlateAsset && (secondaryPlateAsset.kind === 'video' || secondaryPlateAsset.kind === 'image')
      ? secondaryPlateAsset
      : undefined;
  const plateFit = plateId && plateStyle === 'full' ? getCardPlateFit(beat, format) : undefined;
  const bg = plateStyle === 'full' ? (plateFit?.fill ?? beat.background) : beat.background;

  // A moved card keeps the same text box (so it doesn't rewrap), centered on its position.
  const defaultPos = beat.phone
    ? CARD_PHONE_DEFAULT_TEXT_POS[format.id]
    : defaultCardTextPos(plateId ? { ...beat, plate: plateId } : beat, format);
  const moved = beat.positions?.[format.id];
  const boxX = moved ? moved.x : defaultPos.x;
  const boxY = moved ? moved.y : defaultPos.y;

  let platePlaceholder: string | null = null;
  if (plateId && !inlinePlatesHidden) {
    if (!plateAsset) platePlaceholder = `plate asset "${plateId}" is missing`;
    else if (!drawablePlate) platePlaceholder = `plate asset "${plateAsset.id}" is not a video or image`;
    else if (plateAsset.placeholder) platePlaceholder = plateAsset.label ?? 'plate is not approved';
  }

  let plateSourceFrame = 0;
  if (drawablePlate?.kind === 'video') {
    const count = plateFrameCount(drawablePlate, fps, frameSources?.[drawablePlate.id]?.frameCount);
    const wanted = Math.max(0, frame + plateTrimInFrame);
    plateSourceFrame = count ? Math.min(wanted, count - 1) : wanted;
  }

  let secondaryPlateSourceFrame = 0;
  if (drawableSecondaryPlate?.kind === 'video') {
    const count = plateFrameCount(drawableSecondaryPlate, fps, frameSources?.[drawableSecondaryPlate.id]?.frameCount);
    const wanted = Math.max(0, frame + secondaryPlateTrimInFrame);
    secondaryPlateSourceFrame = count ? Math.min(wanted, count - 1) : wanted;
  }

  const plateSizeMult = beat.plateSize ?? 1;
  const secondaryPlateSizeMult = beat.secondaryPlateSize ?? plateSizeMult;
  let fullPlateNode = null;
  let hasBubblePlate = false;
  let hasInlinePlate = false;

  switch (plateStyle) {
    case 'full': {
      if (drawablePlate && plateFit) {
        const rect = plateRect(
          { width: drawablePlate.width ?? format.width, height: drawablePlate.height ?? format.height },
          plateFit,
          format,
        );
        const fill100 = { width: '100%', height: '100%' };
        const media =
          drawablePlate.kind === 'video' ? (
            <VideoFrame asset={drawablePlate} sourceFrame={plateSourceFrame} fit="cover" style={fill100} />
          ) : (
            <ImageAsset asset={drawablePlate} fit="cover" style={fill100} />
          );
        fullPlateNode = (
          <div
            data-muse-card-plate={beat.id}
            data-muse-card-plate-style="full"
            style={{ position: 'absolute', left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
          >
            {media}
          </div>
        );
      }
      break;
    }
    case 'bubble': {
      hasBubblePlate = Boolean(drawablePlate);
      break;
    }
    case 'inline': {
      hasInlinePlate = !inlinePlatesHidden && Boolean(drawablePlate);
      break;
    }
    default: {
      const unhandled: never = plateStyle;
      throw new Error(`Unhandled CardPlateStyle: ${String(unhandled)}`);
    }
  }

  const wordmarkAsset = beat.wordmark ? getAsset(project, beat.wordmark.asset) : undefined;
  const drawableWordmark = wordmarkAsset && isCardWordmarkKind(wordmarkAsset.kind) ? wordmarkAsset : undefined;
  const wordmarkMetrics =
    beat.wordmark && drawableWordmark ? cardWordmarkMetrics(beat.wordmark, drawableWordmark, fontSize) : null;
  const writeOn = beat.wordmark?.writeOn;
  const writeOnCover = writeOn ? getAsset(project, writeOn.cover) : undefined;
  const writeOnState =
    writeOn && writeOnCover?.kind === 'image' ? cardWordmarkWriteOnState(writeOn, revealClock, fps) : null;

  const cycleSchedule = resolveCardCycleSchedule(beat, fps);
  if (cycleSchedule) {
    cycleSchedule.words = cycleSchedule.words.map((word, index) =>
      localizedString(project, locale, 'card:' + beat.id + ':cycle:' + index, word),
    );
  }
  const plateText = hasInlinePlate ? injectInlinePlateToken(localizedText) : stripPlateToken(localizedText);
  const hasWordmarkSlot = Boolean(wordmarkMetrics) && plateText.includes(CARD_INLINE_WORDMARK_TOKEN);
  // A wordmark alone is laid out as a block so its (content) box, not the text line box, centers on the card position.
  const loneWordmark = hasWordmarkSlot && isLoneWordmarkText(plateText);
  const rawDisplayText = hasWordmarkSlot ? plateText : stripWordmarkToken(plateText);
  const hasCycleSlot = Boolean(cycleSchedule) && rawDisplayText.includes(CARD_CYCLE_TOKEN);
  const displayText = hasCycleSlot ? rawDisplayText : stripCycleToken(rawDisplayText);
  const cycleState = hasCycleSlot && cycleSchedule ? evaluateCardCycle(cycleSchedule, frame) : null;

  const hasConnection = Boolean(beat.connection) && !hasBubblePlate;
  const markAssets = (beat.mark?.assets ?? [])
    .map((id) => getAsset(project, id))
    .filter((a): a is Asset => !!a);
  const hasMark = markAssets.length > 0 && !hasBubblePlate && !hasConnection;
  const markSize = Math.round((beat.mark?.size ?? CARD_DEFAULT_MARK_SIZE) * scale);
  const markGap = Math.round(fontSize * 0.45);
  const connectionGap = Math.round(fontSize * 0.62);

  // Bubble pill metrics + entrance spring (scale 0.88 → 1.0, opacity 0 → 1 over first 10 frames)
  const bubbleBase = CARD_BUBBLE_BASE_SIZE[format.id];
  const bubbleH = Math.round(bubbleBase.height * plateSizeMult);
  const bubbleW = Math.round(bubbleH * cardPlateAspectRatio(plateAspect, 'bubble'));
  const bubbleGap = Math.round(fontSize * 0.5);
  const bubbleCrop = getCardPlateCrop(beat, 'bubble');
  const bubbleEntranceFrames = 10;
  const bubbleRawT = revealMode === 'none' || totalFrames <= 0 ? 1 : clamp(revealClock / bubbleEntranceFrames, 0, 1);
  const bubbleOpacity =
    revealMode === 'none' || totalFrames <= 0
      ? 1
      : progress(revealClock, 0, Math.min(6, Math.max(2, totalFrames * 0.4)), 'easeOutCubic');
  const bubbleScale =
    revealMode === 'none' || totalFrames <= 0 ? 1 : Math.round((0.88 + 0.12 * easeOutBack(bubbleRawT, 1.15)) * 10000) / 10000;
  const bubbleRisePx =
    revealMode === 'none' || totalFrames <= 0
      ? 0
      : Math.round(12 * scale * (1 - progress(revealClock, 0, bubbleEntranceFrames, 'easeOutQuint')) * 100) / 100;

  // Inline pill metrics (optically aligned with font cap-height)
  const inlineCrop = getCardPlateCrop(beat, 'inline');
  const secondaryInlineCrop: Required<CardPlateCrop> = {
    zoom: beat.secondaryPlateCrop?.zoom ?? inlineCrop.zoom,
    x: beat.secondaryPlateCrop?.x ?? 0.5,
    y: beat.secondaryPlateCrop?.y ?? 0.5,
  };
  const inlinePillH = Math.round(fontSize * INLINE_PILL_HEIGHT_EM * plateSizeMult);
  const inlinePillW = Math.round(inlinePillH * cardPlateAspectRatio(plateAspect, 'inline'));
  const secondaryPillH = Math.round(fontSize * INLINE_PILL_HEIGHT_EM * secondaryPlateSizeMult);
  const secondaryPillW = Math.round(secondaryPillH * cardPlateAspectRatio(plateAspect, 'inline'));
  const inlineMarginPx = Math.round(fontSize * INLINE_PILL_MARGIN_EM);
  // Nudge pill slightly above CSS `vertical-align: middle` (which centers on x-height) so it optically centers on cap-height.
  const inlineOpticalOffsetPx = Math.round(-fontSize * 0.06);

  // Mark entrance animation (subtle scale + rise + fade right at frame 0, ahead of words)
  const markAnimT =
    revealMode === 'none' || totalFrames <= 0
      ? 1
      : progress(revealClock, 0, Math.min(totalFrames, Math.max(4, totalFrames * 0.6)), 'easeOutQuint');
  const markOpacity =
    revealMode === 'none' || totalFrames <= 0
      ? 1
      : progress(revealClock, 0, Math.min(totalFrames, Math.max(2, totalFrames * 0.35)), 'easeOutCubic');
  const markScale = 0.88 + 0.12 * markAnimT;
  const markRisePx = Math.round(14 * scale * (1 - markAnimT) * 100) / 100;

  // Block fade / rise (used when revealMode === 'fade')
  const fadeReveal = revealMode === 'fade' && totalFrames > 0 ? progress(revealClock, 0, totalFrames, 'easeOutQuint') : 1;
  const fadeOpacity =
    revealMode === 'fade' && totalFrames > 0 ? progress(revealClock, 0, Math.max(1, totalFrames * 0.7), 'easeOutCubic') : 1;
  const fadeRisePx = revealMode === 'fade' ? Math.round(28 * scale * (1 - fadeReveal) * 100) / 100 : 0;

  // Optional exit fade-out & subtle depth recession (e.g. headline dissolving behind a rising 3D phone)
  const fadeOutState = evaluateCardFadeOut(beat.fadeOut, frame);
  const fadeOutActive = fadeOutState.progress > 0;
  const fadeOutOpacity = Math.round(fadeOutState.opacity * 10000) / 10000;
  const fadeOutScale = Math.round(fadeOutState.scale * 10000) / 10000;
  const baseHeadlineOpacity = revealMode === 'fade' ? fadeOpacity : 1;
  const headlineOpacity = fadeOutActive
    ? Math.round(baseHeadlineOpacity * fadeOutState.opacity * 10000) / 10000
    : baseHeadlineOpacity;
  const headlineTransforms: string[] = [];
  if (fadeRisePx > 0) headlineTransforms.push(`translateY(${fadeRisePx}px)`);
  if (fadeOutScale !== 1) headlineTransforms.push(`scale(${fadeOutScale})`);
  const effectiveBubbleOpacity = fadeOutActive ? Math.round(bubbleOpacity * fadeOutState.opacity * 10000) / 10000 : bubbleOpacity;
  const effectiveBubbleScale = fadeOutActive ? Math.round(bubbleScale * fadeOutState.scale * 10000) / 10000 : bubbleScale;
  const effectiveMarkOpacity = fadeOutActive ? Math.round(markOpacity * fadeOutState.opacity * 10000) / 10000 : markOpacity;
  const effectiveMarkScale = fadeOutActive ? Math.round(markScale * fadeOutState.scale * 10000) / 10000 : markScale;

  // Word-by-word reveal while animating (`staccato` zero-fade crisp pop-on or `words` floating Y-rise + fade);
  // in inline-plate, cycle-word, or wordmark mode we always render parsed tokens so inline pills, the cycling word
  // slot, and the wordmark hold exact geometry & baseline from frame 0 through the final hold.
  let isWordMode = false;
  switch (revealMode) {
    case 'staccato':
    case 'words':
      isWordMode = true;
      break;
    case 'fade':
    case 'none':
      isWordMode = false;
      break;
    default: {
      const unhandled: never = revealMode;
      throw new Error(`Unhandled CardReveal: ${String(unhandled)}`);
    }
  }
  const isWordRevealing = isWordMode && totalFrames > 0 && wordClock < totalFrames;
  const segmented =
    isWordRevealing || hasInlinePlate || hasCycleSlot || hasWordmarkSlot
      ? segmentHeadline(displayText, locale, hasInlinePlate, hasCycleSlot, hasWordmarkSlot)
      : null;
  const wordLead = hasConnection
    ? Math.min(4, totalFrames * 0.2)
    : hasMark || hasBubblePlate
      ? Math.min(2.5, totalFrames * 0.12)
      : 0;
  const wordSpan = Math.max(1, totalFrames - wordLead);
  const wordCount = segmented?.wordCount ?? 0;

  let wordDur = wordSpan;
  let wordStagger = 0;
  let wordRisePx = Math.round(22 * scale);
  if (revealMode === 'staccato') {
    const timing = staccatoRevealTiming(wordCount, wordSpan, fps);
    wordStagger = timing.wordStagger;
    wordDur = timing.wordDur;
    wordRisePx = Math.round(fontSize * CARD_STACCATO_RISE_EM);
  } else {
    wordDur = wordCount <= 1 ? wordSpan : Math.max(Math.min(wordSpan, 4), wordSpan * 0.54);
    wordStagger = wordCount <= 1 ? 0 : (wordSpan - wordDur) / (wordCount - 1);
    wordRisePx = Math.round(22 * scale);
  }

  const tokenRevealStart = (wordIndex: number): number => (isWordMode ? wordLead + wordIndex * wordStagger : 0);

  const evalTokenReveal = (wordIndex: number): { opacity: number; risePx: number } => {
    const start = wordLead + wordIndex * wordStagger;
    switch (revealMode) {
      case 'staccato':
        return evaluateStaccatoReveal(wordClock, start, wordDur, wordRisePx);
      case 'words':
        return evaluateWordReveal(wordClock, start, wordDur, wordRisePx);
      case 'fade':
      case 'none':
        return { opacity: 1, risePx: 0 };
      default: {
        const unhandled: never = revealMode;
        throw new Error(`Unhandled CardReveal: ${String(unhandled)}`);
      }
    }
  };

  const lineHeight = hasInlinePlate ? Math.max(1.26, Number((INLINE_PILL_HEIGHT_EM * plateSizeMult + 0.12).toFixed(2))) : 1.08;
  const hasExplicitBreaks = displayText.includes('\n');

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: format.width,
        height: format.height,
        background: showBackground ? bg : undefined,
        overflow: 'hidden',
      }}
    >
      {showBackground && fullPlateNode}
      {showBackground && platePlaceholder && showPlaceholderLabels ? (
        <div
          style={{
            position: 'absolute',
            left: format.safe.left,
            top: format.safe.top,
            maxWidth: format.width - format.safe.left - format.safe.right,
            padding: '10px 18px',
            borderRadius: 12,
            background: 'rgba(17, 17, 18, 0.78)',
            color: '#ffffff',
            fontFamily: FONT_STACK,
            fontSize: 24,
            lineHeight: '30px',
            fontWeight: 600,
            boxSizing: 'border-box',
          }}
        >
          {`PLACEHOLDER — ${platePlaceholder}`}
        </div>
      ) : null}
      {showBackground && (
        <div
          data-muse-card-content={beat.id}
          style={{
            position: 'absolute',
            left: boxX - contentHalfSpan,
            top: boxY - halfSpanY,
            width: 2 * contentHalfSpan,
            height: 2 * halfSpanY,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: hasConnection ? connectionGap : hasBubblePlate ? bubbleGap : hasMark ? markGap : 0,
            zIndex: 1,
          }}
        >
          {hasConnection && beat.connection && (
            <CardConnectionLockup
              beatId={beat.id}
              connection={beat.connection}
              project={project}
              locale={locale}
              formatId={format.id}
              background={beat.background}
              frame={revealClock}
              scale={scale}
              animate={revealMode !== 'none' && totalFrames > 0}
              fadeOutOpacity={fadeOutOpacity}
              fadeOutScale={fadeOutScale}
            />
          )}

          {hasBubblePlate && drawablePlate && (
            <CardPlatePill
              beatId={beat.id}
              asset={drawablePlate}
              sourceFrame={plateSourceFrame}
              width={bubbleW}
              height={bubbleH}
              crop={bubbleCrop}
              variant="bubble"
              treatment={plateTreatment}
              aspect={plateAspect}
              opacity={effectiveBubbleOpacity}
              scale={effectiveBubbleScale}
              risePx={bubbleRisePx}
            />
          )}

          {hasMark && (
            <CardMarkLockup
              assets={markAssets}
              size={markSize}
              background={beat.background}
              opacity={effectiveMarkOpacity}
              scale={effectiveMarkScale}
              risePx={markRisePx}
            />
          )}

          <p
            data-muse-card-text={beat.id}
            lang={langAttr(locale)}
            style={{
              margin: 0,
              maxWidth: 2 * contentHalfSpan,
              fontFamily: FONT_STACK,
              fontSize,
              lineHeight,
              fontWeight: 600,
              letterSpacing: '-0.025em',
              textAlign: 'center',
              color: beat.color,
              opacity: headlineOpacity,
              transform: headlineTransforms.length ? headlineTransforms.join(' ') : undefined,
              transformOrigin: fadeOutScale !== 1 ? 'center center' : undefined,
              whiteSpace: hasExplicitBreaks ? 'pre-line' : undefined,
              textWrap: hasInlinePlate || hasCycleSlot || hasWordmarkSlot || hasExplicitBreaks ? undefined : 'balance',
              ...localeTextStyle(locale),
            }}
          >
            {segmented
              ? segmented.parts.map((part, idx) => {
                  switch (part.kind) {
                    case 'br':
                      return <br key={idx} />;
                    case 'space':
                      return <Fragment key={idx}>{part.text}</Fragment>;
                    case 'plate': {
                      const isSecondary = part.slot === 'secondary';
                      const slotAsset = isSecondary ? drawableSecondaryPlate : drawablePlate;
                      if (!slotAsset) return null;
                      const slotW = isSecondary ? secondaryPillW : inlinePillW;
                      const slotH = isSecondary ? secondaryPillH : inlinePillH;
                      const slotCrop = isSecondary ? secondaryInlineCrop : inlineCrop;
                      const slotFrame = isSecondary ? secondaryPlateSourceFrame : plateSourceFrame;
                      let pillOpacity = 1;
                      let pillRisePx = 0;
                      if (isWordRevealing) {
                        const rev = evalTokenReveal(part.wordIndex);
                        pillOpacity = rev.opacity;
                        pillRisePx = rev.risePx;
                      }
                      return (
                        <span
                          key={idx}
                          data-muse-card-plate-slot={part.slot}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: slotW,
                            height: slotH,
                            verticalAlign: 'middle',
                            overflow: 'visible',
                            transform: inlineOpticalOffsetPx !== 0 ? `translateY(${inlineOpticalOffsetPx}px)` : undefined,
                            marginLeft: part.hasLeft ? inlineMarginPx : 0,
                            marginRight: part.hasRight ? inlineMarginPx : 0,
                          }}
                        >
                          <CardPlatePill
                            beatId={isSecondary ? `${beat.id}:secondary` : beat.id}
                            asset={slotAsset}
                            sourceFrame={slotFrame}
                            width={slotW}
                            height={slotH}
                            crop={slotCrop}
                            variant="inline"
                            treatment={plateTreatment}
                            aspect={plateAspect}
                            opacity={pillOpacity}
                            scale={1}
                            risePx={pillRisePx}
                          />
                        </span>
                      );
                    }
                    case 'cycle': {
                      if (!cycleSchedule || !cycleState) return null;
                      let revealOpacity = 1;
                      let revealRisePx = 0;
                      if (isWordRevealing) {
                        const rev = evalTokenReveal(part.wordIndex);
                        revealOpacity = rev.opacity;
                        revealRisePx = rev.risePx;
                      }
                      return (
                        <CardCycleSlot
                          key={idx}
                          beatId={beat.id}
                          schedule={cycleSchedule}
                          state={cycleState}
                          fontSize={fontSize}
                          revealActive={isWordRevealing}
                          revealOpacity={revealOpacity}
                          revealRisePx={revealRisePx}
                        />
                      );
                    }
                    case 'wordmark': {
                      if (!drawableWordmark || !wordmarkMetrics) return null;
                      // A Lottie wordmark is its own entrance: it starts playing at its staccato slot instead of popping on.
                      const isLottie = drawableWordmark.kind === 'lottie';
                      const lottieFrame = isLottie
                        ? lottieFrameAt(revealClock, tokenRevealStart(part.wordIndex), fps, drawableWordmark)
                        : null;
                      const rev =
                        isWordRevealing && !isLottie ? evalTokenReveal(part.wordIndex) : { opacity: 1, risePx: 0 };
                      const shiftPx = rev.risePx + wordmarkMetrics.offsetY;
                      const slidePx = writeOnState ? Math.round(writeOnState.slide * wordmarkMetrics.width * 100) / 100 : 0;
                      const slotTransforms: string[] = [];
                      if (slidePx !== 0) slotTransforms.push(`translateX(${slidePx}px)`);
                      if (shiftPx !== 0) slotTransforms.push(`translateY(${shiftPx}px)`);
                      const coverIndex = writeOnState?.coverIndex ?? null;
                      return (
                        <span
                          key={idx}
                          data-muse-card-wordmark={beat.id}
                          style={{
                            display: loneWordmark ? 'block' : 'inline-block',
                            // An inline-block without line boxes sits its bottom margin edge on the baseline.
                            verticalAlign: loneWordmark ? undefined : 'baseline',
                            position: wordmarkMetrics.media || writeOnState ? 'relative' : undefined,
                            width: wordmarkMetrics.width,
                            height: wordmarkMetrics.height,
                            marginBottom: loneWordmark ? undefined : -wordmarkMetrics.descent,
                            opacity: rev.opacity,
                            transform: slotTransforms.length ? slotTransforms.join(' ') : undefined,
                          }}
                        >
                          <CardWordmarkMedia asset={drawableWordmark} metrics={wordmarkMetrics} lottieFrame={lottieFrame} />
                          {coverIndex !== null && writeOn && writeOnCover ? (
                            <span
                              data-muse-card-wordmark-cover={coverIndex}
                              style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
                            >
                              <ImageAsset
                                asset={writeOnCover}
                                fit="cover"
                                style={{
                                  position: 'absolute',
                                  left: 0,
                                  top: `${-coverIndex * 100}%`,
                                  width: '100%',
                                  height: `${writeOn.frames * 100}%`,
                                  maxWidth: 'none',
                                  maxHeight: 'none',
                                }}
                              />
                            </span>
                          ) : null}
                        </span>
                      );
                    }
                    case 'word': {
                      if (!isWordRevealing) {
                        return <Fragment key={idx}>{part.text}</Fragment>;
                      }

                      const { opacity: alpha, risePx: yPx } = evalTokenReveal(part.wordIndex);
                      return (
                        <span
                          key={idx}
                          data-muse-card-word=""
                          style={{
                            display: 'inline-block',
                            verticalAlign: 'baseline',
                            overflow: 'visible',
                            opacity: alpha,
                            transform: yPx > 0 ? `translateY(${yPx}px)` : undefined,
                          }}
                        >
                          {part.text}
                        </span>
                      );
                    }
                    default: {
                      const unhandled: never = part;
                      throw new Error(`Unhandled TextPart: ${JSON.stringify(unhandled)}`);
                    }
                  }
                })
              : displayText}
          </p>
        </div>
      )}
      {showPhone && beat.phone && <CardPhoneOverlayView beat={beat} phone={beat.phone} frame={frame} />}
    </div>
  );
}
