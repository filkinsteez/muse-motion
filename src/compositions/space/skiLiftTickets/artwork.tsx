import type { CSSProperties, JSX } from 'react';
import { EASINGS } from '../../../engine/easing';

// Custom crisp geometric vector artwork for the Ski Lift Tickets editorial Space.
// All animations remain strictly 2D (translate/rotate/scale) so Chromium's Skia GPU layer
// never snaps Phone3D text baselines during the payoff push-in.

/** Layered Buck-style geometric alpine peaks + crisp diagonal slope ribbon for Phase 1 banner. */
export function AlpineBannerArt(props: { confirmT: number }): JSX.Element {
  const shift = 5 * props.confirmT;
  return (
    <svg
      aria-hidden
      viewBox="0 0 361 136"
      preserveAspectRatio="xMaxYMax slice"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        pointerEvents: 'none',
      }}
    >
      {/* Crisp geometric alpine winter sun */}
      <circle cx={314} cy={30} r={22} fill="rgba(255, 255, 255, 0.44)" />
      <circle cx={314} cy={30} r={12} fill="rgba(255, 255, 255, 0.84)" />

      {/* Diagonal Zig-inspired graphic light beam sweeping across upper sky */}
      <path d="M188 -12 L254 -12 L176 140 L118 140 Z" fill="rgba(255, 255, 255, 0.26)" />

      {/* Far alpine mountain silhouette */}
      <path d="M150 138 L224 38 L292 138 Z" fill="rgba(0, 87, 255, 0.10)" />
      {/* Hero snow-capped peak positioned cleanly between headline & price */}
      <path d={`M198 138 L266 ${32 - shift * 0.25} L342 138 Z`} fill="rgba(255, 255, 255, 0.72)" />
      {/* Shaded east face for bold graphic facet contrast */}
      <path d={`M266 ${32 - shift * 0.25} L342 138 L280 138 Z`} fill="rgba(14, 92, 224, 0.13)" />
      {/* Crisp secondary foreground ridge */}
      <path d="M262 138 L318 76 L374 138 Z" fill="rgba(255, 255, 255, 0.86)" />

      {/* Minimalist 6-point snow crystal accent */}
      <g transform="translate(218, 26)" stroke="rgba(11, 53, 110, 0.28)" strokeWidth="1.75" strokeLinecap="round">
        <line x1="0" y1="-6.5" x2="0" y2="6.5" />
        <line x1="-5.63" y1="-3.25" x2="5.63" y2="3.25" />
        <line x1="-5.63" y1="3.25" x2="5.63" y2="-3.25" />
      </g>
    </svg>
  );
}

/** Crisp geometric ski lift ticket stub icon. */
export function SkiPassIcon(props: { size?: number; color: string; style?: CSSProperties }): JSX.Element {
  const s = props.size ?? 14;
  return (
    <svg aria-hidden width={s} height={s} viewBox="0 0 16 16" fill="none" style={{ display: 'block', flexShrink: 0, ...props.style }}>
      <path
        d="M2 4.5C2 3.67 2.67 3 3.5 3H12.5C13.33 3 14 3.67 14 4.5V6.3C13.15 6.42 12.5 7.14 12.5 8C12.5 8.86 13.15 9.58 14 9.7V11.5C14 12.33 13.33 13 12.5 13H3.5C2.67 13 2 12.33 2 11.5V9.7C2.85 9.58 3.5 8.86 3.5 8C3.5 7.14 2.85 6.42 2 6.3V4.5Z"
        stroke={props.color}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M5.5 10L7.6 6.8L9.3 9L10.3 7.8L11.5 10H5.5Z" fill={props.color} />
    </svg>
  );
}

/** Bold geometric alpine peak badge (Day 1 arrival / afternoon runs). */
export function MountainPeakIcon(props: { size?: number; color: string }): JSX.Element {
  const s = props.size ?? 16;
  return (
    <svg aria-hidden width={s} height={s} viewBox="0 0 18 18" fill="none" style={{ display: 'block', flexShrink: 0 }}>
      <path
        d="M2 14.5L7.5 4.8L11.4 11.2L13.4 8.2L16.5 14.5H2Z"
        fill={props.color}
        fillOpacity={0.18}
        stroke={props.color}
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M5.9 7.6L7.5 8.6L9.1 7.6" stroke={props.color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Crisp 6-axis snow crystal icon (Day 2 full-day all-mountain ski). */
export function SnowflakeIcon(props: { size?: number; color: string }): JSX.Element {
  const s = props.size ?? 16;
  return (
    <svg aria-hidden width={s} height={s} viewBox="0 0 18 18" fill="none" style={{ display: 'block', flexShrink: 0 }}>
      <g stroke={props.color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <line x1="9" y1="2.2" x2="9" y2="15.8" />
        <line x1="3.1" y1="5.6" x2="14.9" y2="12.4" />
        <line x1="3.1" y1="12.4" x2="14.9" y2="5.6" />
        <path d="M7.2 3.8L9 5.3L10.8 3.8" />
        <path d="M7.2 14.2L9 12.7L10.8 14.2" />
      </g>
    </svg>
  );
}

/** Minimal geometric morning alpine sun over ridge (Day 3 morning runs / drive home). */
export function AlpineSunIcon(props: { size?: number; color: string }): JSX.Element {
  const s = props.size ?? 16;
  return (
    <svg aria-hidden width={s} height={s} viewBox="0 0 18 18" fill="none" style={{ display: 'block', flexShrink: 0 }}>
      <circle cx="9" cy="8.5" r="3.4" fill={props.color} fillOpacity={0.22} stroke={props.color} strokeWidth="1.65" />
      <path
        d="M9 2.2V3.6M4.2 4.2L5.2 5.2M13.8 4.2L12.8 5.2M2.5 8.5H3.9M14.1 8.5H15.5"
        stroke={props.color}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path d="M2.5 14.2L6.8 10.6L10.2 13L12.6 11.2L15.5 14.2" stroke={props.color} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Minimal crisp solid checkmark for static or micro badges. */
export function MiniCheckIcon(props: { size?: number; color: string }): JSX.Element {
  const s = props.size ?? 11;
  return (
    <svg aria-hidden width={s} height={s} viewBox="0 0 12 12" fill="none" style={{ display: 'block', flexShrink: 0 }}>
      <path d="M2.2 6.3L4.8 8.9L9.8 3.3" stroke={props.color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface ConfettiPiece {
  x0: number;
  y0: number;
  vx0: number;
  vy0: number;
  dragX: number;
  dragY: number;
  vTerm: number;
  driftX: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  rot0: number;
  rotSpeed: number;
  tumblePhase: number;
  tumbleFreq: number;
  delay: number;
  lifespan: number;
  color: string;
  backColor: string;
  kind: 'ribbon' | 'pill' | 'diamond' | 'dot';
  size: number;
}

export interface ConfettiSample {
  x: number;
  y: number;
  rotDeg: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  fill: string;
}

const CONFETTI_COLORS = {
  cobalt: { front: '#0057FF', back: '#699EFF' },
  emerald: { front: '#14B866', back: '#6EE7A8' },
  orange: { front: '#FF7A2F', back: '#FFB685' },
  glacier: { front: '#4DA8FF', back: '#A8D8FF' },
  gold: { front: '#F5C418', back: '#FDE68A' },
} as const;

// Deterministic, art-directed Buck-style celebratory burst launching cleanly around the emerald Booked CTA
// (screen coordinates 393x852; CTA sits at x = 32..361, y = 387..439). Every particle obeys continuous
// analytical drag + gravity + flutter + 3D-projected tumble so nothing ever freezes mid-air.
export const CONFETTI_PIECES: readonly ConfettiPiece[] = [
  // Left flank & lower-left corner fountain
  { x0: 34, y0: 404, vx0: -108, vy0: -415, dragX: 4.1, dragY: 3.1, vTerm: 335, driftX: -8, swayAmp: 15, swayFreq: 6.4, swayPhase: 0.4, rot0: -28, rotSpeed: -290, tumblePhase: 0.2, tumbleFreq: 9.8, delay: 0.0, lifespan: 1.56, color: CONFETTI_COLORS.cobalt.front, backColor: CONFETTI_COLORS.cobalt.back, kind: 'ribbon', size: 1.05 },
  { x0: 44, y0: 392, vx0: -148, vy0: -485, dragX: 4.4, dragY: 3.0, vTerm: 315, driftX: -6, swayAmp: 19, swayFreq: 5.8, swayPhase: 1.7, rot0: 22, rotSpeed: 245, tumblePhase: 1.1, tumbleFreq: 8.6, delay: 0.015, lifespan: 1.66, color: CONFETTI_COLORS.emerald.front, backColor: CONFETTI_COLORS.emerald.back, kind: 'diamond', size: 1.0 },
  { x0: 28, y0: 422, vx0: -76, vy0: -320, dragX: 3.8, dragY: 3.3, vTerm: 380, driftX: 4, swayAmp: 12, swayFreq: 7.2, swayPhase: 2.8, rot0: -42, rotSpeed: -340, tumblePhase: 2.3, tumbleFreq: 11.2, delay: 0.01, lifespan: 1.42, color: CONFETTI_COLORS.orange.front, backColor: CONFETTI_COLORS.orange.back, kind: 'pill', size: 1.0 },
  { x0: 60, y0: 432, vx0: -128, vy0: -285, dragX: 4.0, dragY: 3.4, vTerm: 405, driftX: -5, swayAmp: 13, swayFreq: 6.9, swayPhase: 4.1, rot0: 14, rotSpeed: 210, tumblePhase: 0.9, tumbleFreq: 7.5, delay: 0.025, lifespan: 1.38, color: CONFETTI_COLORS.glacier.front, backColor: CONFETTI_COLORS.glacier.back, kind: 'dot', size: 1.05 },
  { x0: 78, y0: 389, vx0: -162, vy0: -520, dragX: 4.3, dragY: 3.1, vTerm: 305, driftX: 7, swayAmp: 21, swayFreq: 5.5, swayPhase: 5.2, rot0: -16, rotSpeed: -265, tumblePhase: 3.0, tumbleFreq: 10.4, delay: 0.02, lifespan: 1.72, color: CONFETTI_COLORS.gold.front, backColor: CONFETTI_COLORS.gold.back, kind: 'ribbon', size: 0.98 },
  { x0: 52, y0: 416, vx0: -92, vy0: -365, dragX: 3.9, dragY: 3.2, vTerm: 360, driftX: 9, swayAmp: 16, swayFreq: 7.6, swayPhase: 0.9, rot0: 36, rotSpeed: 315, tumblePhase: 1.8, tumbleFreq: 12.0, delay: 0.04, lifespan: 1.52, color: CONFETTI_COLORS.cobalt.front, backColor: CONFETTI_COLORS.cobalt.back, kind: 'pill', size: 0.92 },
  { x0: 94, y0: 435, vx0: -135, vy0: -250, dragX: 4.2, dragY: 3.5, vTerm: 420, driftX: -10, swayAmp: 14, swayFreq: 6.1, swayPhase: 3.5, rot0: -50, rotSpeed: -230, tumblePhase: 4.2, tumbleFreq: 9.2, delay: 0.03, lifespan: 1.35, color: CONFETTI_COLORS.emerald.front, backColor: CONFETTI_COLORS.emerald.back, kind: 'ribbon', size: 0.94 },
  { x0: 66, y0: 398, vx0: -185, vy0: -445, dragX: 4.5, dragY: 3.2, vTerm: 340, driftX: 6, swayAmp: 17, swayFreq: 6.7, swayPhase: 2.1, rot0: 18, rotSpeed: 365, tumblePhase: 5.1, tumbleFreq: 11.6, delay: 0.05, lifespan: 1.60, color: CONFETTI_COLORS.orange.front, backColor: CONFETTI_COLORS.orange.back, kind: 'diamond', size: 0.92 },

  // Upper shoulder celebratory crown (arcs cleanly above the Booked CTA and cascades wide)
  { x0: 112, y0: 386, vx0: -145, vy0: -545, dragX: 4.2, dragY: 3.1, vTerm: 318, driftX: -7, swayAmp: 22, swayFreq: 5.4, swayPhase: 1.1, rot0: -24, rotSpeed: -310, tumblePhase: 0.7, tumbleFreq: 9.4, delay: 0.01, lifespan: 1.74, color: CONFETTI_COLORS.glacier.front, backColor: CONFETTI_COLORS.glacier.back, kind: 'ribbon', size: 1.04 },
  { x0: 142, y0: 385, vx0: -110, vy0: -495, dragX: 4.0, dragY: 3.2, vTerm: 345, driftX: 8, swayAmp: 18, swayFreq: 6.2, swayPhase: 2.6, rot0: 30, rotSpeed: 275, tumblePhase: 2.0, tumbleFreq: 10.8, delay: 0.025, lifespan: 1.64, color: CONFETTI_COLORS.orange.front, backColor: CONFETTI_COLORS.orange.back, kind: 'pill', size: 0.98 },
  { x0: 168, y0: 384, vx0: -78, vy0: -555, dragX: 3.9, dragY: 3.0, vTerm: 308, driftX: -9, swayAmp: 20, swayFreq: 5.7, swayPhase: 4.0, rot0: -12, rotSpeed: -240, tumblePhase: 3.5, tumbleFreq: 8.9, delay: 0.0, lifespan: 1.76, color: CONFETTI_COLORS.emerald.front, backColor: CONFETTI_COLORS.emerald.back, kind: 'diamond', size: 1.02 },
  { x0: 192, y0: 384, vx0: -38, vy0: -460, dragX: 3.8, dragY: 3.3, vTerm: 365, driftX: 11, swayAmp: 15, swayFreq: 7.0, swayPhase: 0.6, rot0: 44, rotSpeed: 330, tumblePhase: 1.4, tumbleFreq: 12.4, delay: 0.04, lifespan: 1.56, color: CONFETTI_COLORS.gold.front, backColor: CONFETTI_COLORS.gold.back, kind: 'dot', size: 1.0 },
  { x0: 206, y0: 384, vx0: 48, vy0: -525, dragX: 4.0, dragY: 3.1, vTerm: 325, driftX: -8, swayAmp: 19, swayFreq: 6.0, swayPhase: 3.2, rot0: -34, rotSpeed: -285, tumblePhase: 2.7, tumbleFreq: 10.1, delay: 0.015, lifespan: 1.72, color: CONFETTI_COLORS.cobalt.front, backColor: CONFETTI_COLORS.cobalt.back, kind: 'ribbon', size: 1.05 },
  { x0: 230, y0: 385, vx0: 88, vy0: -475, dragX: 4.1, dragY: 3.2, vTerm: 350, driftX: 9, swayAmp: 17, swayFreq: 6.8, swayPhase: 5.0, rot0: 26, rotSpeed: 295, tumblePhase: 4.4, tumbleFreq: 9.6, delay: 0.035, lifespan: 1.62, color: CONFETTI_COLORS.gold.front, backColor: CONFETTI_COLORS.gold.back, kind: 'pill', size: 0.96 },
  { x0: 256, y0: 386, vx0: 122, vy0: -550, dragX: 4.2, dragY: 3.0, vTerm: 312, driftX: -6, swayAmp: 21, swayFreq: 5.6, swayPhase: 1.9, rot0: -18, rotSpeed: -355, tumblePhase: 0.5, tumbleFreq: 11.4, delay: 0.005, lifespan: 1.75, color: CONFETTI_COLORS.orange.front, backColor: CONFETTI_COLORS.orange.back, kind: 'ribbon', size: 1.0 },
  { x0: 282, y0: 388, vx0: 152, vy0: -490, dragX: 4.3, dragY: 3.2, vTerm: 340, driftX: 7, swayAmp: 18, swayFreq: 6.5, swayPhase: 4.6, rot0: 38, rotSpeed: 260, tumblePhase: 3.1, tumbleFreq: 8.8, delay: 0.03, lifespan: 1.65, color: CONFETTI_COLORS.emerald.front, backColor: CONFETTI_COLORS.emerald.back, kind: 'diamond', size: 0.98 },

  // Right flank & lower-right corner fountain
  { x0: 359, y0: 404, vx0: 105, vy0: -425, dragX: 4.1, dragY: 3.1, vTerm: 330, driftX: 7, swayAmp: 15, swayFreq: 6.3, swayPhase: 2.3, rot0: 30, rotSpeed: 295, tumblePhase: 1.6, tumbleFreq: 9.9, delay: 0.0, lifespan: 1.58, color: CONFETTI_COLORS.emerald.front, backColor: CONFETTI_COLORS.emerald.back, kind: 'ribbon', size: 1.05 },
  { x0: 349, y0: 392, vx0: 144, vy0: -490, dragX: 4.4, dragY: 3.0, vTerm: 318, driftX: 5, swayAmp: 20, swayFreq: 5.9, swayPhase: 3.9, rot0: -20, rotSpeed: -250, tumblePhase: 2.9, tumbleFreq: 8.4, delay: 0.02, lifespan: 1.68, color: CONFETTI_COLORS.cobalt.front, backColor: CONFETTI_COLORS.cobalt.back, kind: 'diamond', size: 1.0 },
  { x0: 365, y0: 422, vx0: 72, vy0: -315, dragX: 3.8, dragY: 3.3, vTerm: 385, driftX: -5, swayAmp: 12, swayFreq: 7.4, swayPhase: 0.8, rot0: 46, rotSpeed: 345, tumblePhase: 4.0, tumbleFreq: 11.5, delay: 0.01, lifespan: 1.40, color: CONFETTI_COLORS.orange.front, backColor: CONFETTI_COLORS.orange.back, kind: 'pill', size: 1.0 },
  { x0: 333, y0: 432, vx0: 124, vy0: -280, dragX: 4.0, dragY: 3.4, vTerm: 410, driftX: 6, swayAmp: 13, swayFreq: 7.1, swayPhase: 5.4, rot0: -16, rotSpeed: -215, tumblePhase: 0.4, tumbleFreq: 7.8, delay: 0.025, lifespan: 1.38, color: CONFETTI_COLORS.gold.front, backColor: CONFETTI_COLORS.gold.back, kind: 'dot', size: 1.05 },
  { x0: 315, y0: 389, vx0: 158, vy0: -515, dragX: 4.3, dragY: 3.1, vTerm: 308, driftX: -8, swayAmp: 20, swayFreq: 5.5, swayPhase: 1.5, rot0: 18, rotSpeed: 270, tumblePhase: 2.1, tumbleFreq: 10.6, delay: 0.015, lifespan: 1.70, color: CONFETTI_COLORS.glacier.front, backColor: CONFETTI_COLORS.glacier.back, kind: 'ribbon', size: 0.98 },
  { x0: 341, y0: 416, vx0: 96, vy0: -370, dragX: 3.9, dragY: 3.2, vTerm: 355, driftX: -9, swayAmp: 16, swayFreq: 7.5, swayPhase: 3.1, rot0: -38, rotSpeed: -320, tumblePhase: 3.7, tumbleFreq: 12.2, delay: 0.045, lifespan: 1.54, color: CONFETTI_COLORS.gold.front, backColor: CONFETTI_COLORS.gold.back, kind: 'pill', size: 0.92 },
  { x0: 299, y0: 435, vx0: 132, vy0: -255, dragX: 4.2, dragY: 3.5, vTerm: 415, driftX: 9, swayAmp: 14, swayFreq: 6.2, swayPhase: 4.8, rot0: 52, rotSpeed: 235, tumblePhase: 5.0, tumbleFreq: 9.0, delay: 0.03, lifespan: 1.36, color: CONFETTI_COLORS.cobalt.front, backColor: CONFETTI_COLORS.cobalt.back, kind: 'ribbon', size: 0.94 },
  { x0: 327, y0: 398, vx0: 180, vy0: -440, dragX: 4.5, dragY: 3.2, vTerm: 342, driftX: -6, swayAmp: 17, swayFreq: 6.6, swayPhase: 0.3, rot0: -22, rotSpeed: -360, tumblePhase: 1.2, tumbleFreq: 11.8, delay: 0.055, lifespan: 1.62, color: CONFETTI_COLORS.glacier.front, backColor: CONFETTI_COLORS.glacier.back, kind: 'diamond', size: 0.92 },
];

export const CONFETTI_MAX_DURATION_SEC = Math.max(...CONFETTI_PIECES.map((p) => p.delay + p.lifespan));
export const CONFETTI_STATIC_BOOKED_SEC = 0.28;

/**
 * Pure closed-form physics evaluation for one confetti piece at continuous time `elapsedSec` since burst trigger.
 * Solves dv_x/dt = -dragX * v_x (+ flutter & breeze) and dv_y/dt = g - dragY * v_y (where g = dragY * vTerm).
 */
export function evaluateConfettiPiece(piece: ConfettiPiece, elapsedSec: number): ConfettiSample | null {
  const localT = elapsedSec - piece.delay;
  if (localT <= 0 || localT >= piece.lifespan) return null;

  // Ballistic outward launch slowed by linear air drag + organic paper flutter + gentle breeze.
  const expX = Math.exp(-piece.dragX * localT);
  const ballisticX = (piece.vx0 / piece.dragX) * (1 - expX);
  const flutterRamp = 1 - Math.exp(-4.2 * localT);
  const flutterX = piece.swayAmp * flutterRamp * Math.sin(piece.swayFreq * localT + piece.swayPhase);
  const x = piece.x0 + ballisticX + flutterX + piece.driftX * localT;

  // Vertical upward impulse transitioning smoothly under drag & continuous gravity into terminal fall.
  const expY = Math.exp(-piece.dragY * localT);
  const y = piece.y0 + piece.vTerm * localT + ((piece.vy0 - piece.vTerm) / piece.dragY) * (1 - expY);

  // Continuous in-plane spin (extra burst spin at launch, steady cadence while falling) + 3D-projected paper flip.
  const spinIntegral = localT + 0.22 * (1 - Math.exp(-2.6 * localT));
  const rotDeg = piece.rot0 + piece.rotSpeed * spinIntegral;
  const cosFlip = Math.cos(piece.tumblePhase + piece.tumbleFreq * localT);
  const flipMag = Math.abs(cosFlip);

  // Crisp 2-frame pop-in scale.
  const popScale = piece.size * (0.3 + 0.7 * EASINGS.easeOutCubic(Math.min(1, localT / 0.085)));
  let scaleX = popScale;
  let scaleY = popScale;
  if (piece.kind === 'ribbon' || piece.kind === 'pill') {
    scaleY = popScale * (0.18 + 0.82 * flipMag);
  } else if (piece.kind === 'diamond') {
    scaleX = popScale * (0.24 + 0.76 * flipMag);
  }

  // Quick fade-in, smooth smoothstep fade-out near end of lifespan and near phone bottom edge.
  const fadeIn = Math.min(1, localT / 0.05);
  const fadeWindowSec = 0.36;
  const lifeRem = (piece.lifespan - localT) / fadeWindowSec;
  const fadeOut = lifeRem >= 1 ? 1 : lifeRem <= 0 ? 0 : lifeRem * lifeRem * (3 - 2 * lifeRem);
  const bottomFade = y <= 760 ? 1 : y >= 848 ? 0 : 1 - (y - 760) / 88;
  const opacity = fadeIn * fadeOut * bottomFade;
  if (opacity <= 0.005) return null;

  const fill = piece.kind !== 'dot' && cosFlip < 0 ? piece.backColor : piece.color;
  return { x, y, rotDeg, scaleX, scaleY, opacity, fill };
}

/** Restrained Buck-style 2D SVG celebratory confetti burst with continuous deterministic physics. */
export function ConfettiBurst(props: { elapsedSec: number }): JSX.Element | null {
  const { elapsedSec } = props;
  if (elapsedSec <= 0 || elapsedSec >= CONFETTI_MAX_DURATION_SEC) return null;

  const active: Array<{ idx: number; piece: ConfettiPiece; sample: ConfettiSample }> = [];
  for (let idx = 0; idx < CONFETTI_PIECES.length; idx++) {
    const piece = CONFETTI_PIECES[idx]!;
    const sample = evaluateConfettiPiece(piece, elapsedSec);
    if (sample) active.push({ idx, piece, sample });
  }
  if (active.length === 0) return null;

  return (
    <svg
      aria-hidden
      data-ski-lift="confetti-burst"
      viewBox="0 0 393 852"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: 393,
        height: 852,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      {active.map(({ idx, piece, sample }) => (
        <g
          key={idx}
          data-confetti-piece={idx}
          transform={`translate(${sample.x.toFixed(2)} ${sample.y.toFixed(2)}) rotate(${sample.rotDeg.toFixed(1)}) scale(${sample.scaleX.toFixed(3)} ${sample.scaleY.toFixed(3)})`}
          opacity={Number(sample.opacity.toFixed(3))}
        >
          {piece.kind === 'ribbon' ? (
            <rect x={-5.8} y={-2.3} width={11.6} height={4.6} rx={1.1} fill={sample.fill} />
          ) : piece.kind === 'pill' ? (
            <rect x={-5.2} y={-2.1} width={10.4} height={4.2} rx={2.1} fill={sample.fill} />
          ) : piece.kind === 'diamond' ? (
            <path d="M0 -5.0 L3.9 0 L0 5.0 L-3.9 0 Z" fill={sample.fill} />
          ) : (
            <circle cx={0} cy={0} r={3.1} fill={sample.fill} />
          )}
        </g>
      ))}
    </svg>
  );
}
