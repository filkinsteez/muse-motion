import { createContext, useContext, useId, useLayoutEffect, useMemo, type CSSProperties, type ReactNode } from 'react';
import { getCardPlateFit, getPlateFit } from '../../engine/defaults';
import { useFrameContext } from '../../engine/FrameContext';
import type { FormatSpec } from '../../engine/formats';
import { continueRender, delayRender } from '../../engine/readiness';
import type { Beat, BeatTransition, Locale, Project, TransitionDirection } from '../../engine/schema';
import { getAsset, resolveCardPlate, resolveScenePlate } from '../../engine/timeline';
import {
  DEFAULT_TRANSITION_FOCUS,
  effectiveTransitionDurations,
  resolveTransitionWarp,
  sampleBeatTransition,
} from './lensWarp';
import { getOpticalWarpMap, resolveOpticalWarpFilter, type OpticalWarpMap } from './warpMap';

export interface TransitionTransformInfo {
  /** Effective CSS scale applied to the beat subtree around `(focusX, focusY)`. */
  scale: number;
  focusX: number;
  focusY: number;
}

const TransitionTransformContext = createContext<TransitionTransformInfo | null>(null);

/** Reads the active TransitionWrap scale/origin so raster children (like Phone3D's WebGL canvas) can overscan when scaled < 1. */
export function useTransitionTransform(): TransitionTransformInfo | null {
  return useContext(TransitionTransformContext);
}

export interface TransitionWrapProps {
  beat: Beat;
  /** Beat-relative (possibly fractional) frame for smooth 180° shutter motion blur. */
  frame: number;
  durationFrames: number;
  children: ReactNode;
}

const FILL: CSSProperties = { position: 'absolute', inset: 0 };

const HIDDEN_SVG_STYLE: CSSProperties = {
  position: 'absolute',
  width: 0,
  height: 0,
  overflow: 'hidden',
  pointerEvents: 'none',
};

const MAX_DECODED_URL_CACHE = 48;
const decodedDataUrls = new Set<string>();

function rememberDecodedUrl(url: string): void {
  if (decodedDataUrls.size >= MAX_DECODED_URL_CACHE) {
    const oldest = decodedDataUrls.values().next().value;
    if (oldest !== undefined) decodedDataUrls.delete(oldest);
  }
  decodedDataUrls.add(url);
}

/** Resolves the beat's background color so pull-out (`scale < 1`) reveals seamless edge-to-edge fill. */
function resolveBeatBackdrop(beat: Beat, project: Project, format: FormatSpec, locale: Locale): string {
  switch (beat.type) {
    case 'phone': {
      switch (beat.background.kind) {
        case 'transparent':
          return 'transparent';
        case 'color':
          return beat.background.color ?? '#FFFFFF';
        case 'image':
        case 'video': {
          const asset = getAsset(project, beat.background.asset);
          return beat.background.color ?? asset?.edgeColor ?? '#FFFFFF';
        }
        default: {
          const unhandled: never = beat.background.kind;
          throw new Error(`Unknown background kind: ${String(unhandled)}`);
        }
      }
    }
    case 'scene': {
      const { assetId } = resolveScenePlate(beat, locale);
      const asset = getAsset(project, assetId);
      const fit = getPlateFit(beat, format);
      return fit.fill ?? asset?.edgeColor ?? '#FFFFFF';
    }
    case 'card': {
      const plateStyle = beat.plateStyle ?? 'full';
      const { assetId } = resolveCardPlate(beat, locale);
      const plateFit = assetId && plateStyle === 'full' ? getCardPlateFit(beat, format) : undefined;
      return plateStyle === 'full' ? (plateFit?.fill ?? beat.background) : beat.background;
    }
    default: {
      const unhandled: never = beat;
      throw new Error(`Unknown beat type: ${JSON.stringify(unhandled)}`);
    }
  }
}

function hasActiveLensWarp(transition: BeatTransition | undefined): transition is BeatTransition {
  return Boolean(
    transition &&
      transition.kind === 'lens-warp' &&
      transition.durationFrames > 0 &&
      resolveTransitionWarp(transition) > 1e-6,
  );
}

/**
 * Picks the nearest active or upcoming `lens-warp` displacement map for this beat so the `<feImage>`
 * bitmap is pre-decoded BEFORE the playhead crosses into the transition window (zero first-frame flicker).
 */
function resolvePrewarmWarpTarget(
  beat: Beat,
  frame: number,
  durationFrames: number,
): { direction: TransitionDirection; focusX: number; focusY: number } | null {
  const { inDur, outDur } = effectiveTransitionDurations(beat, durationFrames);
  const inWarp = inDur > 0 && hasActiveLensWarp(beat.inTransition) ? beat.inTransition : null;
  const outWarp = outDur > 0 && hasActiveLensWarp(beat.outTransition) ? beat.outTransition : null;

  const chosen =
    inWarp && frame <= inDur
      ? inWarp
      : outWarp
        ? outWarp
        : inWarp;
  if (!chosen) return null;

  return {
    direction: chosen.direction,
    focusX: chosen.focusX ?? DEFAULT_TRANSITION_FOCUS,
    focusY: chosen.focusY ?? DEFAULT_TRANSITION_FOCUS,
  };
}

/**
 * Applies beat-level directional C¹ exponential whip zoom and Optics-Compensation radial lens-warp transitions
 * (`sampleBeatTransition`: ease-in whip into the cut on `outTransition`, exact mirrored ease-out release on `inTransition`).
 * - Uses a unified SVG `<feDisplacementMap>` radial lens pass over DOM + WebGL children (`PhoneBeat`, `SceneBeat`,
 *   `CardBeat`) with pre-scaled normalized inverse-FOV maps so edges never clip or reveal black borders.
 * - Keeps a single stable DOM fiber path around `children` across active/inactive frames so stateful children
 *   (such as WebGL Phone3D canvases) never unmount or flash when crossing transition boundaries.
 */
export function TransitionWrap({ beat, frame, durationFrames, children }: TransitionWrapProps): JSX.Element {
  const { project, format, locale, layers, mode } = useFrameContext();
  const rawId = useId();
  const filterId = `muse-warp-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const sample = sampleBeatTransition(beat, frame, durationFrames);
  const backdrop = layers.background ? resolveBeatBackdrop(beat, project, format, locale) : 'transparent';
  const isOpaque = layers.background && backdrop !== 'transparent';

  const activeFilter = resolveOpticalWarpFilter({
    sample,
    width: format.width,
    height: format.height,
    opaque: isOpaque,
  });

  // Pre-warm the `<feImage>` bitmap on any beat that carries a `lens-warp` transition.
  let warmMap: OpticalWarpMap | null = activeFilter ? activeFilter.map : null;
  if (!warmMap) {
    const target = resolvePrewarmWarpTarget(beat, frame, durationFrames);
    if (target) {
      warmMap = getOpticalWarpMap({
        width: format.width,
        height: format.height,
        direction: target.direction,
        focusX: target.focusX,
        focusY: target.focusY,
      });
    }
  }

  // In headless Chromium render mode, hold readiness until the `<feImage>` data URI PNG is decoded once.
  const warmUrl = warmMap?.dataUrl;
  useLayoutEffect(() => {
    if (!warmUrl || decodedDataUrls.has(warmUrl) || typeof Image === 'undefined') return;
    let cancelled = false;
    const handle = mode === 'render' ? delayRender('lens-warp-map') : null;
    const finish = () => {
      if (!cancelled) rememberDecodedUrl(warmUrl);
      if (handle !== null) continueRender(handle);
    };

    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = warmUrl;

    return () => {
      cancelled = true;
      if (handle !== null) continueRender(handle);
    };
  }, [warmUrl, mode]);

  const effectiveScale = sample.active ? (activeFilter ? activeFilter.preScale : sample.scale) : 1;
  const transitionTransform = useMemo<TransitionTransformInfo | null>(
    () =>
      sample.active && Math.abs(effectiveScale - 1) > 1e-6
        ? { scale: effectiveScale, focusX: sample.focusX, focusY: sample.focusY }
        : null,
    [sample.active, effectiveScale, sample.focusX, sample.focusY],
  );

  let outerStyle: CSSProperties = FILL;
  let filterStyle: CSSProperties = FILL;
  let transformStyle: CSSProperties = FILL;

  if (sample.active) {
    const panPx = sample.offsetY * format.height;
    const transforms: string[] = [];
    if (Math.abs(panPx) > 1e-3) transforms.push(`translateY(${Math.round(panPx * 100) / 100}px)`);
    if (Math.abs(effectiveScale - 1) > 1e-6) transforms.push(`scale(${effectiveScale})`);
    const transformCss = transforms.length > 0 ? transforms.join(' ') : undefined;
    const originCss = `${sample.focusX * 100}% ${sample.focusY * 100}%`;

    outerStyle = {
      ...FILL,
      overflow: 'hidden',
      background: backdrop,
    };
    if (activeFilter) {
      filterStyle = {
        position: 'absolute',
        left: 0,
        top: 0,
        width: format.width,
        height: format.height,
        overflow: 'hidden',
        background: backdrop,
        filter: `url(#${filterId})`,
      };
    }
    transformStyle = transformCss ? { ...FILL, transform: transformCss, transformOrigin: originCss } : FILL;
  }

  const warpFilterDefs = warmMap ? (
    <svg aria-hidden="true" focusable="false" style={HIDDEN_SVG_STYLE}>
      <defs>
        <filter
          id={filterId}
          filterUnits="userSpaceOnUse"
          primitiveUnits="userSpaceOnUse"
          x={0}
          y={0}
          width={format.width}
          height={format.height}
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={warmMap.dataUrl}
            x={0}
            y={0}
            width={format.width}
            height={format.height}
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feOffset
            in="SourceGraphic"
            dx={activeFilter ? activeFilter.neutralOffsetPx : 0}
            dy={activeFilter ? activeFilter.neutralOffsetPx : 0}
            result="srcShifted"
          />
          {activeFilter?.useChromaticAb ? (
            <>
              <feDisplacementMap
                in="srcShifted"
                in2="dispMap"
                scale={activeFilter.feScaleR}
                xChannelSelector="R"
                yChannelSelector="G"
                result="warpR"
              />
              <feColorMatrix
                in="warpR"
                type="matrix"
                values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="chR"
              />
              <feDisplacementMap
                in="srcShifted"
                in2="dispMap"
                scale={activeFilter.feScale}
                xChannelSelector="R"
                yChannelSelector="G"
                result="warpG"
              />
              <feColorMatrix
                in="warpG"
                type="matrix"
                values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="chG"
              />
              <feDisplacementMap
                in="srcShifted"
                in2="dispMap"
                scale={activeFilter.feScaleB}
                xChannelSelector="R"
                yChannelSelector="G"
                result="warpB"
              />
              <feColorMatrix
                in="warpB"
                type="matrix"
                values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                result="chB"
              />
              <feComposite in="chR" in2="chG" operator="arithmetic" k1={0} k2={1} k3={1} k4={0} result="chRG" />
              <feComposite in="chRG" in2="chB" operator="arithmetic" k1={0} k2={1} k3={1} k4={0} />
            </>
          ) : (
            <feDisplacementMap
              in="srcShifted"
              in2="dispMap"
              scale={activeFilter ? activeFilter.feScale : 0}
              xChannelSelector="R"
              yChannelSelector="G"
            />
          )}
        </filter>
      </defs>
    </svg>
  ) : null;

  return (
    <div
      data-muse-transition={sample.active ? sample.direction : undefined}
      data-muse-transition-edge={sample.active && sample.edge ? sample.edge : undefined}
      data-muse-transition-warp={activeFilter ? 'lens-warp' : undefined}
      style={outerStyle}
    >
      <div style={filterStyle}>
        <div style={transformStyle}>
          <TransitionTransformContext.Provider value={transitionTransform}>{children}</TransitionTransformContext.Provider>
        </div>
      </div>
      {warpFilterDefs}
    </div>
  );
}
