import type { Phone3DFinish, Phone3DTurn } from '../../engine/schema';
import { THREAD_SCREEN } from '../../engine/defaults';

/** World-unit conversion: 1 world unit = 100 mm (keeps camera near/far and depth buffer razor-clean). */
export const MM = 0.01;

const BODY_WIDTH_MM = 71.5;
const BODY_HEIGHT_MM = 149.6;
const BODY_DEPTH_MM = 8.25;

// Exact 393:852 display aperture with uniform border on all four sides:
//   sh - sw = BODY_HEIGHT_MM - BODY_WIDTH_MM  and  sw / sh = 393 / 852
const SCREEN_RATIO = THREAD_SCREEN.width / THREAD_SCREEN.height;
const SCREEN_HEIGHT_MM = (BODY_HEIGHT_MM - BODY_WIDTH_MM) / (1 - SCREEN_RATIO);
const SCREEN_WIDTH_MM = SCREEN_HEIGHT_MM * SCREEN_RATIO;
const TOTAL_BORDER_MM = (BODY_WIDTH_MM - SCREEN_WIDTH_MM) / 2; // ≈ 2.315 mm
const PT_TO_MM = SCREEN_WIDTH_MM / THREAD_SCREEN.width;

/** Outer body aspect ratio (71.5 / 149.6 ≈ 0.47794, matches PLACEHOLDER_DEVICE_ASPECT 0.478). */
export const PHONE_3D_ASPECT = BODY_WIDTH_MM / BODY_HEIGHT_MM;

/**
 * Physical dimensions of the procedural flagship phone in Three.js world units (1 unit = 100 mm).
 * Z = 0 is the mid-plane of the chassis; +Z faces the viewer.
 */
export const PHONE_DIMS = {
  width: BODY_WIDTH_MM * MM,
  height: BODY_HEIGHT_MM * MM,
  depth: BODY_DEPTH_MM * MM,
  halfDepth: (BODY_DEPTH_MM / 2) * MM,

  screenWidth: SCREEN_WIDTH_MM * MM,
  screenHeight: SCREEN_HEIGHT_MM * MM,
  totalBorder: TOTAL_BORDER_MM * MM,

  /** Visible titanium chamfer + front lip width measured inward from outer silhouette. */
  metalBorder: 1.06 * MM,
  /** Uniform black glass display bezel width between titanium lip and OLED active edge. */
  blackBezel: (TOTAL_BORDER_MM - 1.06) * MM,

  /** Nominal circular-equivalent screen corner radius (55 pt on 393 pt screen). */
  screenCornerRadius: 55 * PT_TO_MM * MM,
  /** G2 continuous superellipse exponent (> 2 ensures zero curvature discontinuity at straight joins). */
  squircleExponent: 2.85,
  /** Pullback multiplier so the superellipse matches the 45° visual corner inset of a circular radius R. */
  squirclePullbackRatio: 1.356,

  /** Z planes in phone local space. */
  zFrontGlass: (BODY_DEPTH_MM / 2) * MM, // +4.125 mm
  zBezel: 3.92 * MM, // black glass mask under cover glass
  zIsland: 3.94 * MM, // Dynamic Island flush beneath cover glass
  zOled: (BODY_DEPTH_MM / 2 - 0.35) * MM, // +3.775 mm (0.35 mm behind cover glass)
  zBackGlass: -(BODY_DEPTH_MM / 2 - 0.06) * MM, // -4.065 mm (subtle machined lip step)
  zBackOuter: -(BODY_DEPTH_MM / 2) * MM, // -4.125 mm
  /** Z plane where the outer titanium rail reaches full width/height before front chamfering. */
  zSilhouetteRef: 2.95 * MM,

  /** Dynamic Island pill dimensions (126 × 37 pt at top 11 pt in 393×852 screen coordinates). */
  islandWidth: 126 * PT_TO_MM * MM,
  islandHeight: 37 * PT_TO_MM * MM,
  islandTopInset: 11 * PT_TO_MM * MM,

  /** Scale factor from 393×852 logical screen points to world units. */
  ptToWorld: PT_TO_MM * MM,
} as const;

export interface FinishPalette {
  id: Phone3DFinish;
  label: string;
  /** Primary brushed titanium rail base color (sRGB hex). */
  metalColor: number;
  /** Subtle darker brush streak tone mixed into the procedural texture. */
  metalStreakDark: string;
  /** Subtle brighter brush streak tone mixed into the procedural texture. */
  metalStreakLight: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  envMapIntensity: number;
  /** Button cap slightly crisper satin finish than the rail. */
  buttonColor: number;
  buttonRoughness: number;
  /** Flush polymer antenna band break color. */
  antennaColor: number;
  /** Matte satin textured back glass color. */
  backGlassColor: number;
  backGlassRoughness: number;
  /** Dark machined recess collar around side buttons and ports. */
  recessColor: number;
}

export const DEFAULT_FINISH: Phone3DFinish = 'natural-titanium';

/** Display order for the 2×5 studio finish swatch grid (4 classic titanium neutrals + obsidian, then 5 high-contrast anodized colors). */
export const STUDIO_FINISH_ORDER: readonly Phone3DFinish[] = [
  'natural-titanium',
  'silver',
  'desert-titanium',
  'black-titanium',
  'obsidian',
  'cobalt',
  'terracotta',
  'alpine-sage',
  'deep-plum',
  'starlight-cream',
] as const;

export const FINISH_PRESETS: Record<Phone3DFinish, FinishPalette> = {
  'natural-titanium': {
    id: 'natural-titanium',
    label: 'Natural Titanium',
    metalColor: 0xbcb6ab,
    metalStreakDark: '#9e988d',
    metalStreakLight: '#d4cec3',
    metalness: 0.92,
    roughness: 0.27,
    clearcoat: 0.14,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.25,
    buttonColor: 0xc2bcb1,
    buttonRoughness: 0.24,
    antennaColor: 0x9b958a,
    backGlassColor: 0xada79c,
    backGlassRoughness: 0.56,
    recessColor: 0x262523,
  },
  silver: {
    id: 'silver',
    label: 'Silver / White Titanium',
    metalColor: 0xe3e5e8,
    metalStreakDark: '#c6c9ce',
    metalStreakLight: '#f4f6f8',
    metalness: 0.94,
    roughness: 0.23,
    clearcoat: 0.18,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.22,
    buttonColor: 0xe8eaed,
    buttonRoughness: 0.21,
    antennaColor: 0xc8cbd0,
    backGlassColor: 0xeaecee,
    backGlassRoughness: 0.52,
    recessColor: 0x3b3d42,
  },
  'black-titanium': {
    id: 'black-titanium',
    label: 'Black Titanium',
    metalColor: 0x3d3f44,
    metalStreakDark: '#2a2c30',
    metalStreakLight: '#565960',
    metalness: 0.91,
    roughness: 0.29,
    clearcoat: 0.16,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.38,
    buttonColor: 0x42454b,
    buttonRoughness: 0.26,
    antennaColor: 0x2b2c30,
    backGlassColor: 0x282a2e,
    backGlassRoughness: 0.58,
    recessColor: 0x101113,
  },
  'desert-titanium': {
    id: 'desert-titanium',
    label: 'Desert Titanium',
    metalColor: 0xcfb89b,
    metalStreakDark: '#ae9679',
    metalStreakLight: '#e4cfb4',
    metalness: 0.92,
    roughness: 0.26,
    clearcoat: 0.16,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.24,
    buttonColor: 0xd6bfa2,
    buttonRoughness: 0.23,
    antennaColor: 0xb19a7e,
    backGlassColor: 0xd6c4ad,
    backGlassRoughness: 0.54,
    recessColor: 0x2b241d,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Black',
    metalColor: 0x1a1c22,
    metalStreakDark: '#101216',
    metalStreakLight: '#2c303a',
    metalness: 0.78,
    roughness: 0.34,
    clearcoat: 0.18,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.42,
    buttonColor: 0x20232b,
    buttonRoughness: 0.3,
    antennaColor: 0x14161b,
    backGlassColor: 0x17191f,
    backGlassRoughness: 0.54,
    recessColor: 0x090a0d,
  },
  cobalt: {
    id: 'cobalt',
    label: 'Ultramarine Cobalt',
    metalColor: 0x2b59e6,
    metalStreakDark: '#1d41b8',
    metalStreakLight: '#4e79f5',
    metalness: 0.76,
    roughness: 0.3,
    clearcoat: 0.28,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.32,
    buttonColor: 0x3363f0,
    buttonRoughness: 0.27,
    antennaColor: 0x2248ba,
    backGlassColor: 0x3564eb,
    backGlassRoughness: 0.48,
    recessColor: 0x0d1b4a,
  },
  terracotta: {
    id: 'terracotta',
    label: 'Cosmic Terracotta',
    metalColor: 0xd95d2b,
    metalStreakDark: '#ad441a',
    metalStreakLight: '#ed7d4e',
    metalness: 0.76,
    roughness: 0.3,
    clearcoat: 0.26,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.28,
    buttonColor: 0xe36634,
    buttonRoughness: 0.27,
    antennaColor: 0xb54a1f,
    backGlassColor: 0xdc6a3b,
    backGlassRoughness: 0.5,
    recessColor: 0x3f1809,
  },
  'alpine-sage': {
    id: 'alpine-sage',
    label: 'Alpine Sage',
    metalColor: 0x2c8a7b,
    metalStreakDark: '#1f695d',
    metalStreakLight: '#47ab9a',
    metalness: 0.76,
    roughness: 0.31,
    clearcoat: 0.24,
    clearcoatRoughness: 0.21,
    envMapIntensity: 1.28,
    buttonColor: 0x349686,
    buttonRoughness: 0.28,
    antennaColor: 0x226e61,
    backGlassColor: 0x389586,
    backGlassRoughness: 0.5,
    recessColor: 0x0e2f2a,
  },
  'deep-plum': {
    id: 'deep-plum',
    label: 'Deep Plum',
    metalColor: 0x6c387a,
    metalStreakDark: '#4f265b',
    metalStreakLight: '#8c539c',
    metalness: 0.78,
    roughness: 0.31,
    clearcoat: 0.24,
    clearcoatRoughness: 0.21,
    envMapIntensity: 1.34,
    buttonColor: 0x774087,
    buttonRoughness: 0.28,
    antennaColor: 0x542961,
    backGlassColor: 0x673974,
    backGlassRoughness: 0.52,
    recessColor: 0x241129,
  },
  'starlight-cream': {
    id: 'starlight-cream',
    label: 'Starlight Cream',
    metalColor: 0xefe6d4,
    metalStreakDark: '#d4cab5',
    metalStreakLight: '#faf5ea',
    metalness: 0.68,
    roughness: 0.32,
    clearcoat: 0.22,
    clearcoatRoughness: 0.2,
    envMapIntensity: 1.18,
    buttonColor: 0xf4ecdc,
    buttonRoughness: 0.29,
    antennaColor: 0xd6ccb8,
    backGlassColor: 0xf2ead9,
    backGlassRoughness: 0.48,
    recessColor: 0x453f34,
  },
};

export function finishSwatchHex(finish?: Phone3DFinish): string {
  const palette = FINISH_PRESETS[finish ?? DEFAULT_FINISH] ?? FINISH_PRESETS[DEFAULT_FINISH];
  return `#${palette.metalColor.toString(16).padStart(6, '0')}`;
}

export interface ResolvedTurn {
  yawStartDeg: number;
  yawEndDeg: number;
  pitchStartDeg: number;
  pitchEndDeg: number;
  rollStartDeg: number;
  rollEndDeg: number;
  holdFloatDeg: number;
}

export const DEFAULT_TURN: ResolvedTurn = {
  yawStartDeg: -42,
  yawEndDeg: 0,
  pitchStartDeg: 18,
  pitchEndDeg: 0,
  rollStartDeg: -6,
  rollEndDeg: 0,
  holdFloatDeg: 0,
};

export function resolveTurn(turn?: Phone3DTurn): ResolvedTurn {
  return {
    yawStartDeg: turn?.yawStartDeg ?? DEFAULT_TURN.yawStartDeg,
    yawEndDeg: turn?.yawEndDeg ?? DEFAULT_TURN.yawEndDeg,
    pitchStartDeg: turn?.pitchStartDeg ?? DEFAULT_TURN.pitchStartDeg,
    pitchEndDeg: turn?.pitchEndDeg ?? DEFAULT_TURN.pitchEndDeg,
    rollStartDeg: turn?.rollStartDeg ?? DEFAULT_TURN.rollStartDeg,
    rollEndDeg: turn?.rollEndDeg ?? DEFAULT_TURN.rollEndDeg,
    holdFloatDeg: turn?.holdFloatDeg ?? DEFAULT_TURN.holdFloatDeg,
  };
}
