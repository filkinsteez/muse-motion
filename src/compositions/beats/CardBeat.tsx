import { Fragment, useMemo, type CSSProperties } from 'react';
import { AVATAR_CROPS } from '../thread/museChat/tokens';
import type {
  Asset,
  CardBeat,
  CardConnection,
  CardConnectionNode,
  CardPhoneOverlay,
  CardPlateAspect,
  CardPlateCrop,
  CardPlateStyle,
  CardPlateTreatment,
  FormatId,
  Frame,
  Locale,
  PhoneBeat,
  Point,
  Project,
} from '../../engine/schema';
import { useBeat, useFrameContext } from '../../engine/FrameContext';
import { defaultCardTextPos, getCardPlateCrop, getCardPlateFit } from '../../engine/defaults';
import { clamp, progress } from '../../engine/easing';
import { safeRect } from '../../engine/formats';
import { plateRect } from '../../engine/geometry';
import { ImageAsset } from '../../engine/media/ImageAsset';
import { VideoFrame } from '../../engine/media/VideoFrame';
import { getAsset, getCardHeadline, localizedString, resolveCardPlate, resolveCardSecondaryPlate } from '../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../styles/text';
import { PhoneOverlayRenderer } from '../device/PhoneOverlayRenderer';

export const CARD_BASE_FONT_PX = 88;
export const CARD_DEFAULT_MARK_SIZE = 88;
export const CARD_DEFAULT_REVEAL_SEC = 0.75; // 18 frames at 24 fps
export const CARD_INLINE_PLATE_TOKEN = '{{plate}}';
export const CARD_INLINE_PLATE2_TOKEN = '{{plate2}}';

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
  if (beat.reveal === 'none') return 0;
  return beat.fadeInFrames ?? Math.max(1, Math.round(fps * CARD_DEFAULT_REVEAL_SEC));
}

/** Subtle ease-out-back overshoot that settles cleanly to exact 1 at t = 1. */
function easeOutBack(t: number, overshoot = 1.35): number {
  const c3 = overshoot + 1;
  const u = clamp(t, 0, 1) - 1;
  return 1 + c3 * u * u * u + overshoot * u * u;
}

/** Removes any `{{plate}}` / `{{plate2}}` tokens when rendering in non-inline modes (or when `showInlinePlates` is false) so raw tokens and stray spaces never leak onto screen. */
export function stripPlateToken(text: string): string {
  if (!text.includes(CARD_INLINE_PLATE_TOKEN) && !text.includes(CARD_INLINE_PLATE2_TOKEN)) return text;
  return text
    .replace(/[ \t]*\{\{plate2?\}\}[ \t]*/g, (match, offset: number, full: string) => {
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
 * Splits headline copy into masked word tokens (and optional inline `{{plate}}` tokens) using Intl.Segmenter while
 * keeping adjacent punctuation glued to its word and preserving explicit line breaks.
 */
function segmentHeadline(text: string, locale: Locale, inlinePlate = false): { parts: TextPart[]; wordCount: number } {
  const parts: TextPart[] = [];
  let wordCount = 0;
  const nextWordIndex = () => wordCount++;
  const lines = text.split('\n');
  const SegmenterCtor = typeof Intl !== 'undefined' ? (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter : undefined;
  const segmenter = SegmenterCtor ? new SegmenterCtor(langAttr(locale), { granularity: 'word' }) : null;

  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) parts.push({ kind: 'br' });
    if (!line) return;

    const hasInlineToken =
      inlinePlate && (line.includes(CARD_INLINE_PLATE_TOKEN) || line.includes(CARD_INLINE_PLATE2_TOKEN));
    if (!hasInlineToken) {
      appendSegmentedChunk(line, segmenter, parts, nextWordIndex);
      return;
    }

    const tokenRe = /(\{\{plate2?\}\})/g;
    const segments = line.split(tokenRe);
    // segments alternates: [text, token, text, token, ..., text]
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      if (seg === CARD_INLINE_PLATE_TOKEN || seg === CARD_INLINE_PLATE2_TOKEN) {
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
      let chunk = seg;
      if (i > 0) chunk = chunk.replace(/^[ \t]+/, '');
      if (i < segments.length - 1) chunk = chunk.replace(/[ \t]+$/, '');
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

/** End card: solid or gradient fill with optional closing plate (full-bleed, compact bubble above, or inline inside headline), Muse mark lockup, word-masked (or fade / instant) headline, and optional rising 3D/2D phone overlay. */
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

  const revealMode = beat.reveal ?? 'words';
  const totalFrames = cardRevealFrames(beat, fps);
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

  const displayText = hasInlinePlate ? injectInlinePlateToken(localizedText) : stripPlateToken(localizedText);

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
  const bubbleRawT = revealMode === 'none' || totalFrames <= 0 ? 1 : clamp(frame / bubbleEntranceFrames, 0, 1);
  const bubbleOpacity =
    revealMode === 'none' || totalFrames <= 0
      ? 1
      : progress(frame, 0, Math.min(6, Math.max(2, totalFrames * 0.4)), 'easeOutCubic');
  const bubbleScale =
    revealMode === 'none' || totalFrames <= 0 ? 1 : Math.round((0.88 + 0.12 * easeOutBack(bubbleRawT, 1.15)) * 10000) / 10000;
  const bubbleRisePx =
    revealMode === 'none' || totalFrames <= 0
      ? 0
      : Math.round(12 * scale * (1 - progress(frame, 0, bubbleEntranceFrames, 'easeOutQuint')) * 100) / 100;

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
      : progress(frame, 0, Math.min(totalFrames, Math.max(4, totalFrames * 0.6)), 'easeOutQuint');
  const markOpacity =
    revealMode === 'none' || totalFrames <= 0
      ? 1
      : progress(frame, 0, Math.min(totalFrames, Math.max(2, totalFrames * 0.35)), 'easeOutCubic');
  const markScale = 0.88 + 0.12 * markAnimT;
  const markRisePx = Math.round(14 * scale * (1 - markAnimT) * 100) / 100;

  // Block fade / rise (used when revealMode === 'fade')
  const fadeReveal = revealMode === 'fade' && totalFrames > 0 ? progress(frame, 0, totalFrames, 'easeOutQuint') : 1;
  const fadeOpacity =
    revealMode === 'fade' && totalFrames > 0 ? progress(frame, 0, Math.max(1, totalFrames * 0.7), 'easeOutCubic') : 1;
  const fadeRisePx = revealMode === 'fade' ? Math.round(28 * scale * (1 - fadeReveal) * 100) / 100 : 0;

  // Word-by-word masked reveal while animating; in inline mode we always render parsed tokens so the inline pill
  // keeps its exact box width & baseline from frame 0 through the final hold (zero layout shift).
  const isWordRevealing = revealMode === 'words' && totalFrames > 0 && frame < totalFrames;
  const segmented = isWordRevealing || hasInlinePlate ? segmentHeadline(displayText, locale, hasInlinePlate) : null;
  const wordLead = hasConnection
    ? Math.min(4, totalFrames * 0.2)
    : hasMark || hasBubblePlate
      ? Math.min(2.5, totalFrames * 0.12)
      : 0;
  const wordSpan = Math.max(1, totalFrames - wordLead);
  const wordCount = segmented?.wordCount ?? 0;
  const wordDur = wordCount <= 1 ? wordSpan : Math.max(Math.min(wordSpan, 4), wordSpan * 0.54);
  const wordStagger = wordCount <= 1 ? 0 : (wordSpan - wordDur) / (wordCount - 1);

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
              frame={frame}
              scale={scale}
              animate={revealMode !== 'none' && totalFrames > 0}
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
              opacity={bubbleOpacity}
              scale={bubbleScale}
              risePx={bubbleRisePx}
            />
          )}

          {hasMark && (
            <CardMarkLockup
              assets={markAssets}
              size={markSize}
              background={beat.background}
              opacity={markOpacity}
              scale={markScale}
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
              opacity: revealMode === 'fade' ? fadeOpacity : 1,
              transform: fadeRisePx > 0 ? `translateY(${fadeRisePx}px)` : undefined,
              whiteSpace: hasExplicitBreaks ? 'pre-line' : undefined,
              textWrap: hasInlinePlate || hasExplicitBreaks ? undefined : 'balance',
              ...localeTextStyle(locale),
            }}
          >
            {segmented
              ? segmented.parts.map((part, idx) => {
                  if (part.kind === 'br') return <br key={idx} />;
                  if (part.kind === 'space') return <Fragment key={idx}>{part.text}</Fragment>;
                  if (part.kind === 'plate') {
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
                      const start = wordLead + part.wordIndex * wordStagger;
                      const slideT = progress(frame, start, wordDur, 'easeOutQuint');
                      pillOpacity = progress(frame, start, Math.max(0.5, wordDur * 0.45), 'easeOutCubic');
                      pillRisePx = Math.round(slotH * 1.05 * (1 - slideT) * 100) / 100;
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
                          transform: inlineOpticalOffsetPx !== 0 ? `translateY(${inlineOpticalOffsetPx}px)` : undefined,
                          marginLeft: part.hasLeft ? inlineMarginPx : 0,
                          marginRight: part.hasRight ? inlineMarginPx : 0,
                          ...(isWordRevealing ? { clipPath: 'inset(-28% -28% 0% -28%)' } : null),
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

                  if (!isWordRevealing) {
                    return <Fragment key={idx}>{part.text}</Fragment>;
                  }

                  const start = wordLead + part.wordIndex * wordStagger;
                  const slideT = progress(frame, start, wordDur, 'easeOutQuint');
                  const alpha = progress(frame, start, Math.max(0.5, wordDur * 0.45), 'easeOutCubic');
                  const yPct = Math.round((1 - slideT) * 105 * 100) / 100;
                  // In inline-pill mode, mask with clip-path instead of overflow:hidden so CSS aligns words on their
                  // true typographic baseline next to the taller inline pill (zero vertical snap on settle).
                  const maskStyle: CSSProperties = hasInlinePlate
                    ? {
                        display: 'inline-block',
                        verticalAlign: 'baseline',
                        clipPath: 'inset(-8% -4% 0% -4%)',
                        paddingBottom: '0.16em',
                        marginBottom: '-0.16em',
                      }
                    : {
                        display: 'inline-block',
                        overflow: 'hidden',
                        verticalAlign: 'bottom',
                        paddingBottom: '0.16em',
                        marginBottom: '-0.16em',
                        paddingTop: '0.04em',
                        marginTop: '-0.04em',
                      };
                  return (
                    <span key={idx} style={maskStyle}>
                      <span
                        style={{
                          display: 'inline-block',
                          opacity: alpha,
                          transform: yPct > 0 ? `translateY(${yPct}%)` : undefined,
                        }}
                      >
                        {part.text}
                      </span>
                    </span>
                  );
                })
              : displayText}
          </p>
        </div>
      )}
      {showPhone && beat.phone && <CardPhoneOverlayView beat={beat} phone={beat.phone} frame={frame} />}
    </div>
  );
}
