import { customAlphabet } from 'nanoid';
import { safeRect, type FormatSpec } from './formats.js';
import {
  SCHEMA_VERSION,
  type Anchor,
  type CardBeat,
  type CardPlateCrop,
  type FormatId,
  type LocaleOverrides,
  type Participant,
  type PhoneBeat,
  type PhoneRest,
  type PlateFit,
  type Point,
  type Project,
  type ReadingSpeed,
  type SceneBeat,
} from './schema.js';

export const DEFAULT_FPS = 24;
export const DEFAULT_READING_SPEED: ReadingSpeed = { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 };
export const PLACEHOLDER_DEVICE_ASPECT = 0.478;
export const THREAD_SCREEN: { width: 393; height: 852 } = { width: 393, height: 852 };
export const BUBBLE_REVEAL_FRAMES = 10,
  BUBBLE_EXIT_FRAMES = 6,
  TYPING_LEAD_FRAMES = 16,
  ROW_REVEAL_FRAMES = 8;

export const DEFAULT_PHONE_RESTS: Record<FormatId, PhoneRest> = {
  '9x16': { cx: 540, cy: 960, height: 1240 },
  '16x9': { cx: 960, cy: 540, height: 940 },
  '4x5': { cx: 540, cy: 675, height: 1120 },
};

/** Calibrated dual-phone Side-by-Side layouts across all supported formats. */
export const DUAL_SIDE_BY_SIDE_LAYOUTS: Record<'left' | 'right', Record<FormatId, PhoneRest>> = {
  left: {
    '16x9': { cx: 650, cy: 540, height: 840 },
    '9x16': { cx: 300, cy: 960, height: 980 },
    '4x5': { cx: 305, cy: 675, height: 900 },
  },
  right: {
    '16x9': { cx: 1270, cy: 540, height: 840 },
    '9x16': { cx: 780, cy: 960, height: 980 },
    '4x5': { cx: 775, cy: 675, height: 900 },
  },
};

/** Calibrated dual-phone Focus Swap (A → B) layouts: front hero + scaled-down recessed back positions. */
export const DUAL_FOCUS_SWAP_LAYOUTS: Record<'front' | 'backRight' | 'backLeft', Record<FormatId, PhoneRest>> = {
  front: {
    '16x9': { cx: 960, cy: 540, height: 880 },
    '9x16': { cx: 540, cy: 960, height: 1140 },
    '4x5': { cx: 540, cy: 675, height: 960 },
  },
  backRight: {
    '16x9': { cx: 1290, cy: 560, height: 670 },
    '9x16': { cx: 740, cy: 985, height: 860 },
    '4x5': { cx: 735, cy: 695, height: 730 },
  },
  backLeft: {
    '16x9': { cx: 630, cy: 560, height: 670 },
    '9x16': { cx: 340, cy: 985, height: 860 },
    '4x5': { cx: 345, cy: 695, height: 730 },
  },
};

export const DEFAULT_PLATE_FITS: Record<FormatId, PlateFit> = {
  '9x16': { mode: 'contain', scale: 1.6, offsetX: 0, offsetY: 0 },
  '16x9': { mode: 'cover', scale: 1, offsetX: 0, offsetY: 0 },
  '4x5': { mode: 'contain', scale: 1.3, offsetX: 0, offsetY: 0 },
};

/** Default closing video / image plate framing on a CardBeat (bottom-weighted so characters sit cleanly below the headline). */
export const DEFAULT_CARD_PLATE_FITS: Record<FormatId, PlateFit> = {
  '9x16': { mode: 'contain', scale: 1.5, offsetX: 0, offsetY: 240 },
  '16x9': { mode: 'cover', scale: 1, offsetX: 0, offsetY: 105 },
  '4x5': { mode: 'contain', scale: 1.25, offsetX: 0, offsetY: 200 },
};

/** Default headline center when a CardBeat has a closing video/image plate and no explicit per-format text position. */
export const DEFAULT_CARD_PLATE_TEXT_POS: Record<FormatId, Point> = {
  '9x16': { x: 540, y: 580 },
  '16x9': { x: 960, y: 195 },
  '4x5': { x: 540, y: 340 },
};

export function getPhoneRest(beat: PhoneBeat, format: FormatSpec): PhoneRest {
  return beat.layout[format.id] ?? DEFAULT_PHONE_RESTS[format.id];
}

export function getPlateFit(beat: SceneBeat, format: FormatSpec): PlateFit {
  return beat.plateLayout[format.id] ?? DEFAULT_PLATE_FITS[format.id];
}

/** Default crop/framing for a CardBeat closing video inside a bubble or inline pill (tight face/shoulders portrait). */
export const DEFAULT_CARD_PLATE_CROP: Record<'bubble' | 'inline', Required<CardPlateCrop>> = {
  bubble: { zoom: 2.05, x: 0.5, y: 0.44 },
  inline: { zoom: 2.15, x: 0.5, y: 0.435 },
};

export function getCardPlateCrop(beat: CardBeat, style: 'bubble' | 'inline'): Required<CardPlateCrop> {
  const base = DEFAULT_CARD_PLATE_CROP[style];
  return {
    zoom: beat.plateCrop?.zoom ?? base.zoom,
    x: beat.plateCrop?.x ?? base.x,
    y: beat.plateCrop?.y ?? base.y,
  };
}

export function getCardPlateFit(beat: CardBeat, format: FormatSpec): PlateFit {
  return beat.plateLayout?.[format.id] ?? DEFAULT_CARD_PLATE_FITS[format.id];
}

export function defaultCardTextPos(beat: CardBeat, format: FormatSpec): Point {
  if (beat.plate && (beat.plateStyle ?? 'full') === 'full') return DEFAULT_CARD_PLATE_TEXT_POS[format.id];
  return { x: format.width / 2, y: format.height / 2 };
}

/** Explicit anchor for the format, else even indexes sit left and odd indexes right, stepping down the safe area. */
export function getAnchor(p: Participant, index: number, format: FormatSpec): Anchor {
  const explicit = p.sceneAnchors[format.id];
  if (explicit) return explicit;
  const safe = safeRect(format.id);
  const left = index % 2 === 0;
  const row = Math.floor(index / 2);
  const maxWidth = Math.round(Math.min(safe.width * 0.62, 640));
  const y = Math.round(safe.y + safe.height * (0.06 + row * 0.3 + (left ? 0 : 0.12)));
  return left
    ? { x: safe.x, y, align: 'left', maxWidth }
    : { x: safe.x + safe.width, y, align: 'right', maxWidth };
}

export function deviceAspect(project: Project, beat: PhoneBeat): number {
  if (beat.device.kind === 'asset') {
    const id = beat.device.asset;
    const asset = project.assets.find((a) => a.id === id);
    if (asset?.width && asset.height) return asset.width / asset.height;
  }
  return PLACEHOLDER_DEVICE_ASPECT;
}

export function emptyLocaleOverrides(): LocaleOverrides {
  return { text: {}, timing: {}, participants: {}, strings: {} };
}

function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function createEmptyProject(name: string): Project {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    id: slugify(name) || newId('project'),
    name,
    revision: 0,
    createdAt: now,
    updatedAt: now,
    fps: DEFAULT_FPS,
    formats: ['9x16', '16x9', '4x5'],
    defaultLocale: 'en-US',
    locales: { 'en-US': emptyLocaleOverrides() },
    readingSpeed: { ...DEFAULT_READING_SPEED },
    participants: [],
    assets: [],
    conversations: [],
    beats: [],
    deviceOverlays: [],
  };
}

const idSuffix = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 8);

export function newId(prefix: string): string {
  return `${prefix}-${idSuffix()}`;
}
