import { BUBBLE_EXIT_FRAMES, BUBBLE_REVEAL_FRAMES } from '../../engine/defaults';
import { clamp, EASINGS, interpolate } from '../../engine/easing';
import type { FormatId, Frame, Locale, Rect } from '../../engine/schema';
import type { ResolvedLine } from '../../engine/timeline';
import { langAttr } from '../../styles/text';
import { lineVisibleFrom } from '../layout/bubbleLayout';
import type { AvatarCrop } from '../thread/museChat/tokens';
import { ReadyImage } from '../thread/ReadyImage';
import type { MeasuredBubble } from './BubbleMeasureLayer';
import {
  blockStyle,
  labelStyle,
  notchedAvatarInnerStyle,
  notchedAvatarRingStyle,
  notchedBadgeGeometry,
  notchedLabelStyle,
  pillStyle,
} from './bubbleStyle';
import { bubbleMetrics, pillRadius } from './metrics';
import type { BubbleSpec } from './specs';
import { TypingIndicator } from './TypingIndicator';

/** Frames over which the typing dots fade out beneath the incoming text pill. */
const TYPING_HANDOFF_FRAMES = 4;

/** Eased reveal; the start frame already shows the first step so a cue is visible on its in-frame. */
export function revealProgress(frame: Frame, start: Frame): number {
  return EASINGS.easeOutCubic(clamp((frame - start + 1) / BUBBLE_REVEAL_FRAMES, 0, 1));
}

/** Sub-pixel rise transform during reveal; returns undefined once settled (never emits `translateY(0.00px)`). */
export function revealRiseTransform(progress: number, rise: number): string | undefined {
  const offset = (1 - clamp(progress, 0, 1)) * rise;
  return offset >= 0.005 ? `translateY(${offset.toFixed(2)}px)` : undefined;
}

/** Fade over BUBBLE_EXIT_FRAMES ending at outFrame; lines that run to the beat's end cut with it. */
export function exitOpacity(frame: Frame, outFrame: Frame, beatDuration: Frame): number {
  if (outFrame >= beatDuration) return 1;
  return interpolate(frame, [outFrame - BUBBLE_EXIT_FRAMES, outFrame], [1, 0]);
}

function NotchedOwnerBadge(props: {
  src: string;
  crop?: AvatarCrop;
  size: number;
  ring: number;
  left: number;
  top: number;
  zIndex: number;
  bubbleFill: string;
}) {
  const { src, crop, size, ring, left, top, zIndex, bubbleFill } = props;
  return (
    <span data-bubble-owner-avatar="" style={notchedAvatarRingStyle(size, ring, left, top, zIndex)}>
      <span style={notchedAvatarInnerStyle(bubbleFill)}>
        <ReadyImage
          src={src}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            mixBlendMode: 'multiply',
            ...(crop
              ? {
                  transformOrigin: `${crop.x * 100}% ${crop.y * 100}%`,
                  transform: `translate(${(0.5 - crop.x) * 100}%, ${(0.5 - crop.y) * 100}%) scale(${crop.zoom})`,
                }
              : null),
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 9999,
            boxShadow: 'inset 0 0 0 1px rgba(17, 17, 18, 0.08)',
            pointerEvents: 'none',
          }}
        />
      </span>
    </span>
  );
}

export function SpeechBubble(props: {
  line: ResolvedLine;
  spec: BubbleSpec;
  measured: MeasuredBubble;
  rect: Rect;
  /** Beat-relative frame. */
  frame: Frame;
  beatDuration: Frame;
  format: FormatId;
  locale: Locale;
  fps: number;
  assetUrl?: (path: string) => string;
}) {
  const { line, spec, measured, rect, frame, beatDuration, format, locale, fps, assetUrl } = props;
  const start = lineVisibleFrom(line);
  if (frame < start || frame >= line.outFrame) return null;

  const m = bubbleMetrics(format);
  const blockIn = revealProgress(frame, start);
  const opacity = blockIn * exitOpacity(frame, line.outFrame, beatDuration);
  const textIn = line.typing ? (frame >= line.inFrame ? revealProgress(frame, line.inFrame) : 0) : 1;
  const typingOpacity = line.typing ? 1 - clamp((frame - line.inFrame + 1) / TYPING_HANDOFF_FRAMES, 0, 1) : 0;
  const radius = pillRadius(measured.pillWidth, measured.pillHeight, m);
  const hasNotchedOwner = Boolean(spec.label && spec.ownerAvatar && assetUrl);

  if (hasNotchedOwner && spec.ownerAvatar && assetUrl) {
    const geom = notchedBadgeGeometry(m);
    return (
      <div
        data-bubble-line={line.id}
        data-bubble-notched="1"
        lang={langAttr(locale)}
        style={{
          position: 'absolute',
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          opacity,
          transform: revealRiseTransform(blockIn, m.rise),
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: geom.pillTop,
            width: measured.pillWidth,
            height: measured.pillHeight,
            zIndex: 1,
          }}
        >
          {typingOpacity > 0 ? (
            <TypingIndicator
              m={m}
              frame={frame - start}
              fps={fps}
              fill={spec.fill}
              color={spec.textColor}
              align="left"
              opacity={typingOpacity}
            />
          ) : null}
          {textIn > 0 ? (
            <div
              style={{
                ...pillStyle(m, locale, spec.fill, spec.textColor, measured.pillWidth, radius, {
                  top: geom.pillPadTop,
                  bottom: geom.pillPadBottom,
                }),
                position: 'absolute',
                left: 0,
                top: 0,
                opacity: textIn,
                transform: revealRiseTransform(textIn, m.rise),
              }}
            >
              <span>{line.text}</span>
            </div>
          ) : null}
        </div>
        <NotchedOwnerBadge
          src={assetUrl(spec.ownerAvatar.path)}
          crop={spec.ownerAvatar.crop}
          size={m.notchOwnerSize}
          ring={m.notchRing}
          left={geom.ownerLeft}
          top={geom.ownerTop}
          zIndex={3}
          bubbleFill={spec.fill}
        />
        <div
          data-bubble-label=""
          style={{
            ...notchedLabelStyle(m, spec.labelColor),
            position: 'absolute',
            left: geom.labelLeft,
            top: geom.labelTop,
            zIndex: 2,
          }}
        >
          <span>{spec.label}</span>
        </div>
      </div>
    );
  }

  return (
    <div
      data-bubble-line={line.id}
      lang={langAttr(locale)}
      style={{
        ...blockStyle(spec.align),
        position: 'absolute',
        left: rect.x,
        top: rect.y,
        width: rect.width,
        opacity,
        transform: revealRiseTransform(blockIn, m.rise),
      }}
    >
      {spec.label ? (
        <div data-bubble-label="" style={labelStyle(m, spec.align, spec.labelColor)}>
          <span>{spec.label}</span>
        </div>
      ) : null}
      <div style={{ position: 'relative', flex: 'none', width: measured.pillWidth, height: measured.pillHeight }}>
        {typingOpacity > 0 ? (
          <TypingIndicator
            m={m}
            frame={frame - start}
            fps={fps}
            fill={spec.fill}
            color={spec.textColor}
            align={spec.align}
            opacity={typingOpacity}
          />
        ) : null}
        {textIn > 0 ? (
          <div
            style={{
              ...pillStyle(m, locale, spec.fill, spec.textColor, measured.pillWidth, radius),
              position: 'absolute',
              left: 0,
              top: 0,
              opacity: textIn,
              transform: revealRiseTransform(textIn, m.rise),
            }}
          >
            <span>{line.text}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
