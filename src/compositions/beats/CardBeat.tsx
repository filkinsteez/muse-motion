import { Fragment, useMemo, type CSSProperties } from 'react';
import { AVATAR_CROPS } from '../thread/museChat/tokens';
import type {
  Asset,
  CardBeat,
  CardPhoneOverlay,
  CardPlateCrop,
  CardPlateStyle,
  FormatId,
  Frame,
  Locale,
  PhoneBeat,
  Point,
} from '../../engine/schema';
import { useBeat, useFrameContext } from '../../engine/FrameContext';
import { defaultCardTextPos, getCardPlateCrop, getCardPlateFit } from '../../engine/defaults';
import { clamp, progress } from '../../engine/easing';
import { safeRect } from '../../engine/formats';
import { plateRect } from '../../engine/geometry';
import { ImageAsset } from '../../engine/media/ImageAsset';
import { VideoFrame } from '../../engine/media/VideoFrame';
import { getAsset, localizedString, resolveCardPlate } from '../../engine/timeline';
import { FONT_STACK, langAttr, localeTextStyle } from '../../styles/text';
import { PhoneOverlayRenderer } from '../device/PhoneOverlayRenderer';

export const CARD_BASE_FONT_PX = 88;
export const CARD_DEFAULT_MARK_SIZE = 88;
export const CARD_DEFAULT_REVEAL_SEC = 0.75; // 18 frames at 24 fps
export const CARD_INLINE_PLATE_TOKEN = '{{plate}}';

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

/** Removes any `{{plate}}` token when rendering in non-inline modes so raw tokens never leak onto screen. */
function stripPlateToken(text: string): string {
  if (!text.includes(CARD_INLINE_PLATE_TOKEN)) return text;
  return text
    .replace(/[ \t]*\{\{plate\}\}[ \t]*/g, ' ')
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
  | { kind: 'plate'; wordIndex: number; hasLeft: boolean; hasRight: boolean }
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

    if (!inlinePlate || !line.includes(CARD_INLINE_PLATE_TOKEN)) {
      appendSegmentedChunk(line, segmenter, parts, nextWordIndex);
      return;
    }

    const rawChunks = line.split(CARD_INLINE_PLATE_TOKEN);
    rawChunks.forEach((rawChunk, chunkIdx) => {
      const isAfterPlate = chunkIdx > 0;
      const isBeforePlate = chunkIdx < rawChunks.length - 1;
      let chunk = rawChunk;
      if (isAfterPlate) chunk = chunk.replace(/^[ \t]+/, '');
      if (isBeforePlate) chunk = chunk.replace(/[ \t]+$/, '');
      appendSegmentedChunk(chunk, segmenter, parts, nextWordIndex);
      if (isBeforePlate) {
        const nextChunk = rawChunks[chunkIdx + 1]?.replace(/^[ \t]+/, '') ?? '';
        const hasLeft = chunk.length > 0 || chunkIdx > 0;
        const hasRight = nextChunk.length > 0 || chunkIdx + 1 < rawChunks.length - 1;
        parts.push({ kind: 'plate', wordIndex: nextWordIndex(), hasLeft, hasRight });
      }
    });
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

/** Plate frames available at the project fps, when known. */
function plateFrameCount(asset: Asset, fps: number, extracted?: number): number | undefined {
  if (extracted) return extracted;
  if (asset.frameCount && (!asset.fps || Math.abs(asset.fps - fps) < 0.01)) return asset.frameCount;
  if (asset.durationSec) return Math.max(1, Math.floor(asset.durationSec * fps + 1e-6));
  return asset.frameCount;
}

/** Borderless pure-white rounded capsule cutout housing a deterministically cropped live video or image plate. */
function CardPlatePill({
  beatId,
  asset,
  sourceFrame,
  width,
  height,
  crop,
  variant,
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
      style={{
        position: 'relative',
        display: 'block',
        width,
        height,
        borderRadius: 9999,
        overflow: 'hidden',
        background: '#FFFFFF',
        border: 'none',
        boxShadow: 'none',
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
  const baseText = beat.headlinesByFormat?.[format.id] ?? beat.text;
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
  const contentHalfSpan = plateStyle === 'inline' ? Math.max(halfSpan, Math.round(format.width * 0.425)) : halfSpan;

  // Optional closing video or image plate (resolved per locale)
  const { assetId: plateId, trimInFrame: plateTrimInFrame } = resolveCardPlate(beat, locale);
  const plateAsset = plateId ? getAsset(project, plateId) : undefined;
  const drawablePlate = plateAsset && (plateAsset.kind === 'video' || plateAsset.kind === 'image') ? plateAsset : undefined;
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
  if (plateId) {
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

  const plateSizeMult = beat.plateSize ?? 1;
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
      hasInlinePlate = Boolean(drawablePlate);
      break;
    }
    default: {
      const unhandled: never = plateStyle;
      throw new Error(`Unhandled CardPlateStyle: ${String(unhandled)}`);
    }
  }

  const displayText = hasInlinePlate ? injectInlinePlateToken(localizedText) : stripPlateToken(localizedText);

  const markAssets = (beat.mark?.assets ?? [])
    .map((id) => getAsset(project, id))
    .filter((a): a is Asset => !!a);
  const hasMark = markAssets.length > 0 && !hasBubblePlate;
  const markSize = Math.round((beat.mark?.size ?? CARD_DEFAULT_MARK_SIZE) * scale);
  const markGap = Math.round(fontSize * 0.45);

  // Bubble pill metrics + entrance spring (scale 0.88 → 1.0, opacity 0 → 1 over first 10 frames)
  const bubbleBase = CARD_BUBBLE_BASE_SIZE[format.id];
  const bubbleW = Math.round(bubbleBase.width * plateSizeMult);
  const bubbleH = Math.round(bubbleBase.height * plateSizeMult);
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
  const inlinePillH = Math.round(fontSize * INLINE_PILL_HEIGHT_EM * plateSizeMult);
  const inlinePillW = Math.round(inlinePillH * INLINE_PILL_ASPECT);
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
  const wordLead = hasMark || hasBubblePlate ? Math.min(2.5, totalFrames * 0.12) : 0;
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
            gap: hasBubblePlate ? bubbleGap : hasMark ? markGap : 0,
            zIndex: 1,
          }}
        >
          {hasBubblePlate && drawablePlate && (
            <CardPlatePill
              beatId={beat.id}
              asset={drawablePlate}
              sourceFrame={plateSourceFrame}
              width={bubbleW}
              height={bubbleH}
              crop={bubbleCrop}
              variant="bubble"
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
                    if (!drawablePlate) return null;
                    let pillOpacity = 1;
                    let pillScale = 1;
                    if (isWordRevealing) {
                      const start = wordLead + part.wordIndex * wordStagger;
                      const rawT = clamp((frame - start) / Math.max(1, wordDur), 0, 1);
                      pillOpacity = progress(frame, start, Math.max(0.5, wordDur * 0.45), 'easeOutCubic');
                      pillScale = Math.round((0.72 + 0.28 * easeOutBack(rawT, 1.35)) * 10000) / 10000;
                    }
                    return (
                      <span
                        key={idx}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: inlinePillW,
                          height: inlinePillH,
                          verticalAlign: 'middle',
                          transform: inlineOpticalOffsetPx !== 0 ? `translateY(${inlineOpticalOffsetPx}px)` : undefined,
                          marginLeft: part.hasLeft ? inlineMarginPx : 0,
                          marginRight: part.hasRight ? inlineMarginPx : 0,
                        }}
                      >
                        <CardPlatePill
                          beatId={beat.id}
                          asset={drawablePlate}
                          sourceFrame={plateSourceFrame}
                          width={inlinePillW}
                          height={inlinePillH}
                          crop={inlineCrop}
                          variant="inline"
                          opacity={pillOpacity}
                          scale={pillScale}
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
