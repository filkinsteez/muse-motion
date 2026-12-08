import type { CSSProperties, JSX } from 'react';
import { ReadyImage } from '../thread/ReadyImage';
import { regionReveal, type BuildStep } from './animation';
import {
  CAPTURE_HEIGHT,
  CAPTURE_LEFT,
  CAPTURE_SLICES,
  CAPTURE_WIDTH,
  COLORS,
  CONTENT,
  SPACE_REGIONS,
  SPACE_SCREEN,
  type SpaceRegion,
} from './tokens';

function fadeMask(fade: SpaceRegion['fade']): CSSProperties {
  if (!fade) return {};
  const ramp = (dir: string, start = 0, end = 0) =>
    `linear-gradient(${dir}, transparent 0px, black ${start}px, black calc(100% - ${end}px), transparent 100%)`;
  const mask = `${ramp('to right', fade.left, fade.right)}, ${ramp('to bottom', fade.top, fade.bottom)}`;
  return { maskImage: mask, WebkitMaskImage: mask, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' };
}

// A window onto the stitched captures, clipped to one region, so each region can fade and rise on its own.
function RegionWindow(props: { region: SpaceRegion; step: BuildStep | undefined; frame: number; assetUrl: (path: string) => string }): JSX.Element {
  const { region } = props;
  const reveal = regionReveal(props.frame, props.step);
  const slices = CAPTURE_SLICES.filter((s) => s.top < region.y + region.height && s.top + s.height > region.y);
  return (
    <div
      data-space-region={region.id}
      style={{
        position: 'absolute',
        left: region.x,
        top: region.y - CONTENT.top,
        width: region.width,
        height: region.height,
        overflow: 'hidden',
        visibility: reveal.visible ? 'visible' : 'hidden',
        opacity: reveal.opacity < 1 ? reveal.opacity : undefined,
        transform: reveal.shiftY ? `translateY(${reveal.shiftY}px)` : undefined,
        ...fadeMask(region.fade),
      }}
    >
      {slices.map((slice) => (
        <div
          key={slice.path}
          style={{
            position: 'absolute',
            left: -region.x,
            top: slice.top - region.y,
            width: SPACE_SCREEN.width,
            height: slice.height,
            overflow: 'hidden',
          }}
        >
          <ReadyImage
            src={props.assetUrl(slice.path)}
            style={{
              position: 'absolute',
              left: CAPTURE_LEFT,
              top: slice.imageTop,
              width: CAPTURE_WIDTH,
              height: CAPTURE_HEIGHT,
              maxWidth: 'none',
              display: 'block',
            }}
          />
        </div>
      ))}
    </div>
  );
}

export function SpaceContent(props: {
  frame: number;
  schedule: readonly BuildStep[] | null;
  assetUrl: (path: string) => string;
  label: string;
}): JSX.Element {
  const steps = new Map((props.schedule ?? []).map((s) => [s.id, s]));
  return (
    <div
      role="img"
      aria-label={props.label}
      style={{
        position: 'absolute',
        left: 0,
        top: CONTENT.top,
        width: SPACE_SCREEN.width,
        height: CONTENT.height,
        background: COLORS.content,
        overflow: 'hidden',
      }}
    >
      {SPACE_REGIONS.map((region) => (
        <RegionWindow
          key={region.id}
          region={region}
          step={props.schedule ? steps.get(region.id) : undefined}
          frame={props.frame}
          assetUrl={props.assetUrl}
        />
      ))}
      <div
        aria-hidden
        style={{
          position: 'absolute',
          inset: 0,
          boxSizing: 'border-box',
          border: `1px solid ${COLORS.contentStroke}`,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
