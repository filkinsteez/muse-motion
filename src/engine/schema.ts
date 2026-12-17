import { z } from 'zod';
import { COLLABORATOR_STEP_IDS, type CollaboratorStepId } from '../compositions/space/figmaSkiTripCollaborators/steps.js';
import { SPACE_IDS, type SpaceId } from '../compositions/space/spaces.js';
import { CUBIC_BEZIER_PATTERN, CUBIC_BEZIER_Y_RANGE, isCubicBezierEasing } from './easing.js';

export type { CollaboratorStepId, SpaceId };

export const SCHEMA_VERSION = 1;

export type FormatId = '9x16' | '16x9' | '4x5';
export type Locale = string; // BCP-47, e.g. 'en-US', 'ja-JP'
export type Frame = number; // integer frames at project fps
export type EasingPreset =
  | 'linear'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeInOutSine'
  | 'easeInOutSoft'
  | 'easeOutQuint'
  | 'easeOutExpo';
export const EASING_PRESETS = [
  'linear',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInOutSine',
  'easeInOutSoft',
  'easeOutQuint',
  'easeOutExpo',
] as const satisfies readonly EasingPreset[];
/**
 * Custom timing curve in CSS syntax, e.g. `cubic-bezier(0.6, 0, 0.5, 1)`: x1, x2 in [0, 1]; y1, y2 in [-1, 2] so a
 * curve can overshoot (see `parseCubicBezier`).
 */
export type CubicBezierEasing = `cubic-bezier(${string})`;
export type Easing = EasingPreset | CubicBezierEasing;

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }

export interface FigmaSource { url: string; fileKey: string; nodeId: string; nodeName?: string; version?: string; lastModified?: string; scale: number }
export interface AssetSource { type: 'file' | 'figma' | 'generated'; originalPath?: string; sha256?: string; figma?: FigmaSource; importedAt?: string }
export interface DeviceSpec { screen: Rect & { radius: number }; glassPath?: string; shadowPath?: string } // aperture in device-image px

export interface Asset {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'avatar' | 'device' | 'lottie';
  path: string; // repo-relative, no spaces, e.g. 'assets/plates/x.mov'
  proxyPath?: string; // repo-relative H.264 preview proxy (videos)
  width?: number; height?: number; fps?: number; durationSec?: number; frameCount?: number; hasAudio?: boolean;
  /** Box (asset px) of the visible content on its settled final frame, e.g. a padded Lottie canvas; inline wordmarks lay out to it. */
  contentBox?: Rect;
  edgeColor?: string; // '#rrggbb' sampled from the border; letterbox fill
  device?: DeviceSpec; // kind === 'device'
  placeholder?: boolean; // stand-in, not approved
  label?: string;
  source: AssetSource;
}

// Bubble anchor for one speaker in one format (frame px).
// align 'left' → bubble's left edge at x; 'right' → right edge at x; 'center' → centered on x.
// y = top of the speaker's first bubble; later bubbles stack (see bubbleLayout).
export interface Anchor { x: number; y: number; align: 'left' | 'right' | 'center'; maxWidth: number }

export interface Participant {
  id: string;
  kind: 'agent' | 'user';
  displayName: string;
  ownerLabel: string;
  isOwnMuse?: boolean;
  avatar?: string; // asset id
  /** Optional human-owner portrait asset id shown inline in the top corner of scene speech bubbles. */
  ownerAvatar?: string;
  color: { bubbleFill: string; bubbleText: string; label: string };
  sceneAnchors: Partial<Record<FormatId, Anchor>>;
}

export interface LineEyebrow {
  /** Concise topic text shown above a Muse chat bubble (Figma 145:2314), e.g. "Date night with Ed". */
  text: string;
  /** Optional substring (typically the person's name) emphasized in Medium weight, e.g. "Ed". */
  highlight?: string;
  /** Optional circular human-avatar asset id rendered at 16px beside the eyebrow label. */
  avatar?: string;
  /** Optional 1-2 character monogram initial (e.g. "D" for Dan / "A" for Ally) rendered as a 16px circular tinted badge when `showEyebrowAvatar` is false or no photo `avatar` is provided. */
  initial?: string;
}
export interface Line {
  id: string;
  speaker: string; // participant id
  text: string; // plain text, defaultLocale
  inFrame: Frame; // relative to the conversation start in the displaying beat
  outFrame?: Frame; // exclusive; omitted → until the beat ends
  timestamp?: string; // display-only thread meta, e.g. '8:40am'
  typing?: boolean;
  /** Scene speech bubbles only: overrides beat.speakerAvatars (`undefined` inherits the scene default). */
  showAvatar?: boolean;
  /** Phone MuseChat only: product-accurate eyebrow badge above an agent bubble (Figma 145:2314). */
  eyebrow?: LineEyebrow;
  positions?: Partial<Record<FormatId, Point>>; // manual top-left bubble position per format
}
export interface Conversation { id: string; title?: string; variant: 'agent-agent' | 'agent-user'; participants: string[]; lines: Line[] }

// conversationHistory: the Figma 0:106 history sheet (Muse-to-Muse threads); museChat: the approved user-to-Muse
// chat from Figma Page 1 (typed request, keyboard, replies).
export const THREAD_TEMPLATES = ['conversationHistory', 'museChat'] as const;
export type ThreadTemplate = (typeof THREAD_TEMPLATES)[number];

/** One tap of a scripted space flow: the space-clock frame the finger lands, and how long the UI's answer runs. */
export interface SpaceFlowCue {
  id: CollaboratorStepId;
  atFrame: Frame;
  durationFrames?: Frame;
}

// atFrame is beat-relative; the active state is the last with atFrame <= beat frame (hard cuts).
export type ScreenState =
  | { kind: 'image'; atFrame: Frame; asset: string; fit?: 'cover' | 'contain' | 'top' }
  | { kind: 'video'; atFrame: Frame; asset: string; trimInFrame?: Frame; playbackRate?: number }
  | {
      kind: 'thread';
      atFrame: Frame;
      conversation: string;
      template: ThreadTemplate;
      conversationStart?: Frame;
      title?: string;
      // museChat only: seconds to type the opening user line (0 sends it at its inFrame, no typing), the pause
      // between typing and sending, and whether it is typed over the iOS keyboard (default false).
      typeSeconds?: number;
      sendPauseSeconds?: number;
      showKeyboard?: boolean;
      // museChat only: how uneven the typing rhythm is, 0 (metronome) to 1 (default 0.55), and the seed that picks
      // the rhythm's random variation (default 0).
      typeVariation?: number;
      typeSeed?: number;
      // museChat only: toggle 28px avatars beside user & Muse chat bubbles (default true), the Figma 145:2314 eyebrow
      // above Muse bubbles (default true), and the human photo inside the eyebrow (default true; false shows a clean
      // 16px circular initial monogram badge instead of a photo).
      showChatAvatars?: boolean;
      showEyebrow?: boolean;
      showEyebrowAvatar?: boolean;
    }
  | {
      kind: 'space';
      atFrame: Frame;
      template: 'sharedSpace';
      space?: SpaceId;
      buildStart?: Frame;
      animate?: boolean;
      /** Optional toggle for spaces that support member portrait photos (default true; false shows circular initial badges). */
      showHumanPhotos?: boolean;
      /** Optional toggle for figma-friends-trip (default true; false keeps the clean 161:1410 trip plan without "3 invitations sent"). */
      showInvitations?: boolean;
      /** figma-ski-trip-collaborators only: per-step tap timing; omitted steps keep their default timing. */
      flow?: SpaceFlowCue[];
      placeholderReason?: string;
      /** Dissolves in over the previous screen state across this many frames from `atFrame`, inside the screen only (default 0 = hard cut). */
      crossfadeFrames?: Frame;
    } // space defaults to 'field-notebook'
  | { kind: 'placeholder'; atFrame: Frame; title: string; body?: string };

export interface PhoneRest { cx: number; cy: number; height: number } // device center + device height, frame px
export interface PhoneMove { direction: 'bottom' | 'top' | 'left' | 'right' | 'none'; startFrame: Frame; durationFrames: Frame; easing: Easing }
export type PhonePunchInMode = 'cut' | 'match' | 'zoom';
export const PHONE_PUNCH_IN_MODES = ['cut', 'match', 'zoom'] as const satisfies readonly PhonePunchInMode[];
export interface PhonePunchInFraming {
  scale?: number;
  focusX?: number;
  focusY?: number;
  /** 3D hero tilt angle (degrees) once punched in! Negative/positive yaw reveals the titanium rail & strip highlight. */
  yawDeg?: number;
  pitchDeg?: number;
  rollDeg?: number;
}
export interface PhonePunchIn {
  startFrame: Frame;
  durationFrames: Frame;
  scale: number;
  /** Normalized 0..1 vertical point on the phone to hold in focus (0 = top, 0.5 = center, default 0.24). */
  focusY?: number;
  /** Normalized 0..1 horizontal point on the phone to hold in focus (default 0.5). */
  focusX?: number;
  /** Default 3D hero tilt (degrees) once punched in (e.g. yaw 11, pitch 7, roll -2.5). */
  yawDeg?: number;
  pitchDeg?: number;
  rollDeg?: number;
  /** Per-format overrides (9x16, 16x9, 4x5) for scale, focusX, focusY, and 3D tilt. */
  formats?: Partial<Record<FormatId, PhonePunchInFraming>>;
  easing?: Easing;
  /**
   * cut: jump to `scale` at startFrame. zoom: ease there over durationFrames. match: ramp up over rampFrames, cut at
   * startFrame, then ease the rest of the way over easeFrames at the same zoom speed. Omitted: cut when
   * durationFrames is 0, else zoom.
   */
  mode?: PhonePunchInMode;
  /** match: frames of accelerating zoom before the cut (default 6). */
  rampFrames?: Frame;
  /** match: frames of easing into `scale` after the cut (default 10). */
  easeFrames?: Frame;
}
export interface Background { kind: 'transparent' | 'color' | 'image' | 'video'; color?: string; asset?: string; fit?: 'cover' | 'contain' }
export interface PlateFit { mode: 'cover' | 'contain'; scale: number; offsetX: number; offsetY: number; fill?: string } // scale multiplies the fit; offsets in px from centered

export const PHONE_3D_FINISHES = [
  'natural-titanium',
  'black-titanium',
  'silver',
  'desert-titanium',
  'obsidian',
  'cobalt',
  'terracotta',
  'alpine-sage',
  'deep-plum',
  'starlight-cream',
] as const;
export type Phone3DFinish = (typeof PHONE_3D_FINISHES)[number];

export interface Phone3DKeyframePose {
  id: string;
  startFrame: Frame;
  durationFrames: Frame;
  easing: Easing;
  layout?: Partial<Record<FormatId, PhoneRest>>;
  yawDeg?: number;
  pitchDeg?: number;
  rollDeg?: number;
  /** 0 = front hero, negative = recessed behind (e.g. -1). Drives tzWorld perspective recession & dynamic zIndex. */
  depth?: number;
  /** Lateral orbital bow multiplier via sin(π * e) so swapping phones arc cleanly around each other without colliding. */
  arcX?: number;
  /** Vertical orbital bow multiplier via sin(π * e). */
  arcY?: number;
  /** Container opacity 0..1 (e.g. 0.55 when recessed in back, 1.0 in front — no blur). */
  opacity?: number;
}

/**
 * How chained keyframe poses connect.
 * - `eased` (default): every pose eases to a full stop on its target.
 * - `smooth`: poses that start at or before the previous pose's end form one glide that passes through each target
 *   at that pose's end frame without stopping, timed by the first pose's easing. A gap between poses is still a
 *   dead-still hold, and a lone pose plays exactly as in `eased`.
 */
export type PoseInterpolation = 'eased' | 'smooth';
export const POSE_INTERPOLATIONS = ['eased', 'smooth'] as const satisfies readonly PoseInterpolation[];

export interface Phone3DTurn {
  yawStartDeg?: number;
  yawEndDeg?: number;
  pitchStartDeg?: number;
  pitchEndDeg?: number;
  rollStartDeg?: number;
  rollEndDeg?: number;
  holdFloatDeg?: number;
}

export interface WebGL3DDevice {
  kind: 'webgl3d';
  finish?: Phone3DFinish;
  modelAsset?: string;
  screenMeshName?: string;
  turn?: Phone3DTurn;
}

export type TransitionKind = 'none' | 'velocity' | 'lens-warp';
export const TRANSITION_KINDS = ['none', 'velocity', 'lens-warp'] as const satisfies readonly TransitionKind[];
export type TransitionDirection = 'in' | 'out';
export const TRANSITION_DIRECTIONS = ['in', 'out'] as const satisfies readonly TransitionDirection[];

export interface BeatTransition {
  kind: TransitionKind;
  /** 'in' = dive forward into the phone/world; 'out' = pull back out (reversed). */
  direction: TransitionDirection;
  /** Frames of ramp (for outTransition at beat tail) or settle (for inTransition at beat head). */
  durationFrames: Frame;
  /** Peak zoom multiplier (e.g. 2.4 for dive-in exit / 0.72 for dive-in entry; inverse for pull-out). Default ~2.2 / 0.76. */
  zoom?: number;
  /** Radial lens-warp intensity 0..1 (0 = pure velocity match cut; 0.55-0.85 = dramatic Optics Compensation edge warp). */
  warp?: number;
  /** Normalized focus point 0..1 (default 0.5, 0.5). */
  focusX?: number;
  focusY?: number;
  /**
   * Vertical travel at the cut as a fraction of frame height (negative = up), on the same whip curve as `zoom`.
   * Out: the beat accelerates to `panY` on the cut; in: it starts `panY` away and settles (so an upward match cut is
   * a negative out `panY` into a positive in `panY`). Cut speed is `5 * |panY| * frameHeight / durationFrames` px/frame.
   */
  panY?: number;
}

interface BeatBase {
  id: string;
  label?: string;
  durationFrames: Frame;
  enabled?: boolean;
  inTransition?: BeatTransition;
  outTransition?: BeatTransition;
} // enabled defaults to true; disabled beats are skipped
export type PhoneDevice = { kind: 'placeholder' } | { kind: 'asset'; asset: string } | WebGL3DDevice;

export interface PhoneBeat extends BeatBase {
  type: 'phone';
  device: PhoneDevice;
  entrance: PhoneMove; // off-screen (direction) → rest
  exit?: PhoneMove; // rest → off-screen
  punchIn?: PhonePunchIn; // optional camera punch-in / zoom onto a vertical focus region
  poses?: Phone3DKeyframePose[]; // optional 3D choreography keyframe poses
  poseInterpolation?: PoseInterpolation; // default 'eased'
  layout: Partial<Record<FormatId, PhoneRest>>;
  screen: ScreenState[];
  screenStartFrame: Frame; // beat-relative start of the screen clock; keep >= settle frame (negative on the back half of a split clip)
  background: Background; // drawn only when layers.background
  contactShadow?: boolean;
  /** Optional participant id whose perspective this phone represents (drives MuseChat & ConversationHistory). */
  owner?: string;
}
export interface SceneBeat extends BeatBase {
  type: 'scene';
  plate?: string; // asset id (video or image)
  plateTrimInFrame?: Frame;
  localePlates?: Record<Locale, string>; // per-locale plate asset id; other locales use `plate`
  localePlateTrims?: Record<Locale, Frame>; // per-locale trim; other locales use `plateTrimInFrame`
  plateLayout: Partial<Record<FormatId, PlateFit>>;
  conversation: string;
  conversationStart?: Frame; // beat-relative offset added to line in/out
  speakerLabels?: boolean; // default true
  speakerAvatars?: boolean; // default true
  characterZones: CharacterZone[]; // normalized 0..1 in PLATE coordinates (format-independent)
}
export type ZonePart = 'head' | 'body' | 'legs';
/** A character zone (normalized plate rect). Unlabeled zones are assigned to participants by position (see zones.ts). */
export interface CharacterZone extends Rect { participant?: string; part?: ZonePart }
export type CardReveal = 'staccato' | 'words' | 'fade' | 'none';
export const CARD_REVEALS = ['staccato', 'words', 'fade', 'none'] as const satisfies readonly CardReveal[];
export type CardPlateStyle = 'full' | 'bubble' | 'inline';
export const CARD_PLATE_STYLES = ['full', 'bubble', 'inline'] as const satisfies readonly CardPlateStyle[];
export const CARD_PLATE_TREATMENTS = ['borderless', 'soft', 'framed', 'card'] as const;
export type CardPlateTreatment = (typeof CARD_PLATE_TREATMENTS)[number];
export const CARD_PLATE_ASPECTS = ['pill', 'wide', 'square'] as const;
export type CardPlateAspect = (typeof CARD_PLATE_ASPECTS)[number];
export interface CardPlateCrop {
  /** Zoom multiplier inside the bubble or inline pill (default varies by style). */
  zoom?: number;
  /** Normalized 0..1 horizontal focus point inside the source plate (default 0.5). */
  x?: number;
  /** Normalized 0..1 vertical focus point inside the source plate (default 0.5). */
  y?: number;
}
export interface CardMark {
  /** 1 or 2 asset ids from project.assets rendered above the headline. */
  assets: string[];
  /** Logical px at 1080w (default 88). */
  size?: number;
}
export interface CardConnectionNode {
  /** Human owner portrait asset id (Jolly-DNA person avatar). */
  personAvatar: string;
  /** Styled Muse portrait asset id belonging to this person. */
  museAvatar: string;
  personName: string;
  museLabel: string;
  accentColor?: string;
}
export interface CardConnection {
  left: CardConnectionNode;
  right: CardConnectionNode;
  /** Beat-relative frame when the two Muses draw closer and lock into a connected state (default 14). */
  connectFrame?: Frame;
}
export interface CardPhoneOverlay {
  device: PhoneDevice;
  entrance: PhoneMove; // off-screen (direction) → rest
  exit?: PhoneMove; // optional rest → off-screen
  punchIn?: PhonePunchIn; // optional camera punch-in / zoom / 3D hero tilt
  layout: Partial<Record<FormatId, PhoneRest>>;
  screen: ScreenState[];
  screenStartFrame: Frame; // beat-relative start of the screen clock
  contactShadow?: boolean;
}
export const CARD_CYCLE_DIRECTIONS = ['up', 'down'] as const;
export type CardCycleDirection = (typeof CARD_CYCLE_DIRECTIONS)[number];
export interface CardCycleWords {
  words: string[];
  startFrame?: Frame;
  holdFrames?: Frame;
  transitionFrames?: Frame;
  easing?: Easing;
  direction?: CardCycleDirection;
  color?: string;
}
export interface CardFadeOut {
  startFrame: Frame;
  durationFrames: Frame;
  /** Target headline scale when fully faded out (default 0.96). */
  scaleTo?: number;
}
/** Brand wordmark image set inline at the `{{wordmark}}` token, scaled so its cap height matches the headline's. */
export interface CardWordmark {
  /** Image or Lottie asset id (an SVG keeps the wordmark crisp at any size; a Lottie plays from its staccato slot and holds its last frame). */
  asset: string;
  /** Normalized y (0..1) of the wordmark's visual cap top inside the asset box (its `contentBox` when set; default 0). */
  capTop?: number;
  /** Normalized y (0..1) of the wordmark's visual baseline inside the asset box (its `contentBox` when set; default 1). */
  baseline?: number;
  /** Size multiplier on top of the cap-height match, anchored at the baseline (default 1). */
  scale?: number;
  /** Vertical nudge as a fraction of the headline font size; positive moves down (default 0). */
  offsetY?: number;
  /** Handwritten write-on for an image wordmark on a solid card background. */
  writeOn?: CardWordmarkWriteOn;
}
/** Write-on covers for a wordmark: from beat frame `frames` (at `fps`) on, the wordmark is fully written and at rest. */
export interface CardWordmarkWriteOn {
  /** Image asset: one cover per frame stacked top to bottom (each the wordmark box's aspect), painted in the card background color over the strokes not yet written. */
  cover: string;
  /** Number of covers in `cover`. */
  frames: number;
  /** Cover frame rate (default: the project fps). */
  fps?: number;
  /** Per-cover horizontal offset as a fraction of the wordmark width (positive = right of rest), e.g. keeping the word centered as it writes. */
  slide?: number[];
}
export interface CardBeat extends BeatBase {
  type: 'card';
  text: string;
  /** Optional per-format headline copy override (e.g. 3-line stack in 9:16 vs 2-line lockup in 16:9); falls back to `text`. */
  headlinesByFormat?: Partial<Record<FormatId, string>>;
  /** Solid hex color (`#FFFFFF`) or CSS gradient (`linear-gradient(...)`). */
  background: string;
  color: string;
  fadeInFrames?: number;
  /** Multiplier on the 88 px base headline size at 1080w (default 1). */
  fontScale?: number;
  /** Per-format headline size overrides (9x16, 16x9, 4x5); falls back to `fontScale` then 1. */
  fontScales?: Partial<Record<FormatId, number>>;
  /** Text entrance preset: crisp zero-fade staccato word pop-on, floating word-by-word rise + fade (default), block fade, or instant. */
  reveal?: CardReveal;
  /** Beat-relative frame where the reveal begins (default 0), e.g. after a lens-warp `inTransition` settles so words never pop on mid-warp. */
  revealStartFrame?: Frame;
  /** Optional 1- or 2-avatar / mark lockup centered above the headline. */
  mark?: CardMark;
  /** Optional animated 2D Person-to-Muse connection lockup rendered above an intro orientation headline. */
  connection?: CardConnection;
  /** Optional closing video or image plate rendered behind the headline, in a compact bubble above, or inline inside the headline. */
  plate?: string;
  /** Layout style for `plate`: full-frame background ('full', default), compact pill above headline ('bubble'), or inline pill inside headline ('inline'). */
  plateStyle?: CardPlateStyle;
  /** Visual treatment for the bubble or inline plate pill: borderless (default), soft shadow, framed ring, or rounded card. */
  plateTreatment?: CardPlateTreatment;
  /** Aspect shape for the bubble or inline plate pill: pill (default), wide, or square. */
  plateAspect?: CardPlateAspect;
  /** Normalized crop/framing inside the bubble or inline pill. */
  plateCrop?: CardPlateCrop;
  /** Optional size multiplier for the bubble or inline pill (default 1). */
  plateSize?: number;
  /** Source frame offset at project fps when `plate` is a video (default 0). */
  plateTrimInFrame?: Frame;
  /** Optional second inline video or image plate rendered at the `{{plate2}}` token (e.g., Muses pill after "Muse Network"). */
  secondaryPlate?: string;
  /** When `plateStyle === 'inline'`, toggles inline `{{plate}}` / `{{plate2}}` pills on or off while preserving saved plate settings (default true). */
  showInlinePlates?: boolean;
  /** Normalized crop/framing inside the `{{plate2}}` inline pill. */
  secondaryPlateCrop?: CardPlateCrop;
  /** Optional size multiplier for the `{{plate2}}` inline pill (defaults to `plateSize` or 1). */
  secondaryPlateSize?: number;
  /** Source frame offset at project fps when `secondaryPlate` is a video (default 0). */
  secondaryPlateTrimInFrame?: Frame;
  /** Per-locale plate asset id override; other locales use `plate`. */
  localePlates?: Record<Locale, string>;
  /** Per-locale source frame trim offset; other locales use `plateTrimInFrame`. */
  localePlateTrims?: Record<Locale, Frame>;
  /** Per-format framing override for `plate` in `'full'` mode (falls back to card plate defaults). */
  plateLayout?: Partial<Record<FormatId, PlateFit>>;
  positions?: Partial<Record<FormatId, Point>>; // text center per format, frame px; omitted → frame center (or above plate in 'full' mode)
  /** Optional rising 3D/2D phone overlay layered with the card (e.g. top 1/3 Muse Network UI phone below the headline). */
  phone?: CardPhoneOverlay;
  /** Optional kinetic word-cycling configuration for an inline `{{cycle}}` token in the headline. */
  cycleWords?: CardCycleWords;
  /** Optional brand wordmark rendered inline at a `{{wordmark}}` token in the headline. */
  wordmark?: CardWordmark;
  /** Optional smooth exit fade-out & subtle recession so a rising phone can enter over the centered headline. */
  fadeOut?: CardFadeOut;
}
export type Beat = PhoneBeat | SceneBeat | CardBeat;

export interface DeviceOverlay {
  id: string;
  label?: string;
  enabled?: boolean; // default true
  startFrame: Frame; // timeline-absolute start frame (can overlap any beat — card, scene, or across beats)
  durationFrames: Frame; // non-negative integer
  device: PhoneDevice;
  entrance: PhoneMove;
  exit?: PhoneMove;
  punchIn?: PhonePunchIn;
  poses?: Phone3DKeyframePose[];
  poseInterpolation?: PoseInterpolation; // default 'eased'
  layout: Partial<Record<FormatId, PhoneRest>>;
  screen: ScreenState[];
  screenStartFrame: Frame; // overlay-local frame
  contactShadow?: boolean;
  /** Preferred visual lane index when multiple device overlays overlap on the timeline. */
  lane?: number;
  /** Explicit depth tie-breaker when two overlapping phones share instantaneous depth. */
  zOrder?: number;
  /** Shared identifier linking a choreographed dual-phone pair (e.g. Side-by-Side or Focus Swap). */
  pairId?: string;
  /** Participant id whose user perspective this phone renders (MuseChat / ConversationHistory). */
  owner?: string;
}

export interface LocaleOverrides {
  text: Record<string, string>; // lineId → text
  timing: Record<string, { inFrame: Frame; outFrame?: Frame }>; // lineId → retiming (base untouched)
  participants: Record<string, { displayName?: string; ownerLabel?: string }>;
  strings: Record<string, string>; // 'card:<beatId>', 'screen:<beatId>:<index>:title|body', 'thread:<beatId>:<index>:title'
}
export interface ReadingSpeed { latinCps: number; cjkCps: number; minSeconds: number; leadSeconds: number } // defaults 15, 6, 1.2, 0.4

export interface Project {
  schemaVersion: 1;
  id: string; name: string; notes?: string;
  archived?: boolean;
  revision: number; createdAt: string; updatedAt: string;
  fps: 24 | 25 | 30 | 60;
  formats: FormatId[]; // enabled formats; first = primary
  defaultLocale: Locale;
  locales: Record<Locale, LocaleOverrides>; // includes defaultLocale (empty overrides)
  readingSpeed: ReadingSpeed;
  participants: Participant[];
  assets: Asset[];
  conversations: Conversation[];
  beats: Beat[];
  deviceOverlays?: DeviceOverlay[];
}

// ---------- zod schemas ----------

const frame = z.number().int();
const nonNegFrame = z.number().int().min(0);
const formatIdSchema = z.enum(['9x16', '16x9', '4x5']);
/** A preset name, or a custom `cubic-bezier(x1, y1, x2, y2)` curve (x in 0..1, y in -1..2). */
export const EasingSchema = z.union([
  z.enum(EASING_PRESETS),
  z
    .string()
    .regex(CUBIC_BEZIER_PATTERN, { message: `Expected ${EASING_PRESETS.join(' | ')} or cubic-bezier(x1, y1, x2, y2)` })
    // a malformed string already failed the regex; this only adds the range message for well-formed ones
    .refine((s): s is CubicBezierEasing => !CUBIC_BEZIER_PATTERN.test(s) || isCubicBezierEasing(s), {
      message: `cubic-bezier x1 and x2 must be within 0..1, y1 and y2 within ${CUBIC_BEZIER_Y_RANGE.min}..${CUBIC_BEZIER_Y_RANGE.max}`,
    }),
]);

function perFormat<T extends z.ZodTypeAny>(schema: T) {
  return z.object({ '9x16': schema.optional(), '16x9': schema.optional(), '4x5': schema.optional() });
}

const rectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });
const pointSchema = z.object({ x: z.number(), y: z.number() });
const characterZoneSchema = rectSchema.extend({
  participant: z.string().optional(), // '' counts as unlabeled
  part: z.enum(['head', 'body', 'legs']).optional(),
});

const figmaSourceSchema = z.object({
  url: z.string(),
  fileKey: z.string(),
  nodeId: z.string(),
  nodeName: z.string().optional(),
  version: z.string().optional(),
  lastModified: z.string().optional(),
  scale: z.number().positive(),
});

const assetSourceSchema = z.object({
  type: z.enum(['file', 'figma', 'generated']),
  originalPath: z.string().optional(),
  sha256: z.string().optional(),
  figma: figmaSourceSchema.optional(),
  importedAt: z.string().optional(),
});

const deviceSpecSchema = z.object({
  screen: rectSchema.extend({ radius: z.number() }),
  glassPath: z.string().optional(),
  shadowPath: z.string().optional(),
});

const assetSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['image', 'video', 'audio', 'avatar', 'device', 'lottie']),
  path: z.string().min(1),
  proxyPath: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  fps: z.number().optional(),
  durationSec: z.number().optional(),
  frameCount: z.number().int().optional(),
  hasAudio: z.boolean().optional(),
  contentBox: rectSchema
    .refine((r) => r.width > 0 && r.height > 0, { message: 'contentBox needs a positive width and height' })
    .optional(),
  edgeColor: z.string().optional(),
  device: deviceSpecSchema.optional(),
  placeholder: z.boolean().optional(),
  label: z.string().optional(),
  source: assetSourceSchema.default({ type: 'file' }),
});

const anchorSchema = z.object({
  x: z.number(),
  y: z.number(),
  align: z.enum(['left', 'right', 'center']),
  maxWidth: z.number().positive(),
});

const participantSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['agent', 'user']),
  displayName: z.string(),
  ownerLabel: z.string(),
  isOwnMuse: z.boolean().optional(),
  avatar: z.string().optional(),
  ownerAvatar: z.string().optional(),
  color: z.object({ bubbleFill: z.string(), bubbleText: z.string(), label: z.string() }),
  sceneAnchors: perFormat(anchorSchema).default({}),
});

const lineEyebrowSchema = z.object({
  text: z.string().min(1),
  highlight: z.string().min(1).optional(),
  avatar: z.string().min(1).optional(),
  initial: z.string().min(1).max(2).optional(),
});

const lineSchema = z.object({
  id: z.string().min(1),
  speaker: z.string().min(1),
  text: z.string(),
  inFrame: frame,
  outFrame: frame.optional(),
  timestamp: z.string().optional(),
  typing: z.boolean().optional(),
  showAvatar: z.boolean().optional(),
  eyebrow: lineEyebrowSchema.optional(),
  positions: perFormat(pointSchema).optional(),
});

const conversationSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  variant: z.enum(['agent-agent', 'agent-user']),
  participants: z.array(z.string()).default([]),
  lines: z.array(lineSchema).default([]),
});

const screenStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image'), atFrame: nonNegFrame, asset: z.string(), fit: z.enum(['cover', 'contain', 'top']).optional() }),
  z.object({
    kind: z.literal('video'),
    atFrame: nonNegFrame,
    asset: z.string(),
    trimInFrame: nonNegFrame.optional(),
    playbackRate: z.number().positive().max(4).optional(),
  }),
  z.object({
    kind: z.literal('thread'),
    atFrame: nonNegFrame,
    conversation: z.string(),
    template: z.enum(THREAD_TEMPLATES).default('conversationHistory'),
    conversationStart: frame.optional(),
    title: z.string().optional(),
    typeSeconds: z.number().min(0).max(10).optional(),
    sendPauseSeconds: z.number().min(0).max(5).optional(),
    showKeyboard: z.boolean().optional(),
    typeVariation: z.number().min(0).max(1).optional(),
    typeSeed: z.number().int().optional(),
    showChatAvatars: z.boolean().optional(),
    showEyebrow: z.boolean().optional(),
    showEyebrowAvatar: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('space'),
    atFrame: nonNegFrame,
    template: z.literal('sharedSpace').default('sharedSpace'),
    space: z.enum(SPACE_IDS).optional(),
    buildStart: frame.optional(),
    animate: z.boolean().optional(),
    showHumanPhotos: z.boolean().optional(),
    showInvitations: z.boolean().optional(),
    flow: z
      .array(z.object({ id: z.enum(COLLABORATOR_STEP_IDS), atFrame: nonNegFrame, durationFrames: nonNegFrame.optional() }))
      .optional(),
    placeholderReason: z.string().optional(),
    crossfadeFrames: nonNegFrame.optional(),
  }),
  z.object({ kind: z.literal('placeholder'), atFrame: nonNegFrame, title: z.string(), body: z.string().optional() }),
]);

const phoneRestSchema = z.object({ cx: z.number(), cy: z.number(), height: z.number().positive() });
const phoneMoveSchema = z.object({
  direction: z.enum(['bottom', 'top', 'left', 'right', 'none']),
  startFrame: nonNegFrame,
  durationFrames: nonNegFrame,
  easing: EasingSchema,
});
const phonePunchInFramingSchema = z.object({
  scale: z.number().positive().optional(),
  focusX: z.number().min(0).max(1).optional(),
  focusY: z.number().min(0).max(1).optional(),
  yawDeg: z.number().min(-90).max(90).optional(),
  pitchDeg: z.number().min(-90).max(90).optional(),
  rollDeg: z.number().min(-45).max(45).optional(),
});
const phonePunchInSchema = z.object({
  startFrame: nonNegFrame,
  durationFrames: nonNegFrame,
  scale: z.number().positive(),
  focusY: z.number().min(0).max(1).optional(),
  focusX: z.number().min(0).max(1).optional(),
  yawDeg: z.number().min(-90).max(90).optional(),
  pitchDeg: z.number().min(-90).max(90).optional(),
  rollDeg: z.number().min(-45).max(45).optional(),
  formats: perFormat(phonePunchInFramingSchema).optional(),
  easing: EasingSchema.optional(),
  mode: z.enum(PHONE_PUNCH_IN_MODES).optional(),
  rampFrames: nonNegFrame.optional(),
  easeFrames: nonNegFrame.optional(),
});
const backgroundSchema = z.object({
  kind: z.enum(['transparent', 'color', 'image', 'video']),
  color: z.string().optional(),
  asset: z.string().optional(),
  fit: z.enum(['cover', 'contain']).optional(),
});
const plateFitSchema = z.object({
  mode: z.enum(['cover', 'contain']),
  scale: z.number().positive(),
  offsetX: z.number(),
  offsetY: z.number(),
  fill: z.string().optional(),
});

const beatTransitionSchema = z.object({
  kind: z.enum(TRANSITION_KINDS),
  direction: z.enum(TRANSITION_DIRECTIONS),
  durationFrames: nonNegFrame,
  zoom: z.number().min(0.1).max(10).optional(),
  warp: z.number().min(0).max(1).optional(),
  focusX: z.number().min(0).max(1).optional(),
  focusY: z.number().min(0).max(1).optional(),
  panY: z.number().min(-1).max(1).optional(),
});

// Shared by the phone, scene, and card beat schemas.
const beatBase = {
  id: z.string().min(1),
  label: z.string().optional(),
  durationFrames: nonNegFrame,
  enabled: z.boolean().default(true),
  inTransition: beatTransitionSchema.optional(),
  outTransition: beatTransitionSchema.optional(),
};

const phone3DFinishSchema = z.enum(PHONE_3D_FINISHES);
const phone3DKeyframePoseSchema = z.object({
  id: z.string().min(1),
  startFrame: nonNegFrame,
  durationFrames: nonNegFrame,
  easing: EasingSchema.default('easeInOutCubic'),
  layout: perFormat(phoneRestSchema).optional(),
  yawDeg: z.number().min(-180).max(180).optional(),
  pitchDeg: z.number().min(-90).max(90).optional(),
  rollDeg: z.number().min(-180).max(180).optional(),
  depth: z.number().min(-5).max(5).optional(),
  arcX: z.number().min(-3).max(3).optional(),
  arcY: z.number().min(-3).max(3).optional(),
  opacity: z.number().min(0).max(1).optional(),
});
const phone3DTurnSchema = z.object({
  yawStartDeg: z.number().optional(),
  yawEndDeg: z.number().optional(),
  pitchStartDeg: z.number().optional(),
  pitchEndDeg: z.number().optional(),
  rollStartDeg: z.number().optional(),
  rollEndDeg: z.number().optional(),
  holdFloatDeg: z.number().optional(),
});

const phoneDeviceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('placeholder') }),
  z.object({ kind: z.literal('asset'), asset: z.string() }),
  z.object({
    kind: z.literal('webgl3d'),
    finish: phone3DFinishSchema.optional(),
    modelAsset: z.string().optional(),
    screenMeshName: z.string().optional(),
    turn: phone3DTurnSchema.optional(),
  }),
]);

const phoneBeatSchema = z.object({
  ...beatBase,
  type: z.literal('phone'),
  device: phoneDeviceSchema.default({ kind: 'placeholder' }),
  entrance: phoneMoveSchema,
  exit: phoneMoveSchema.optional(),
  punchIn: phonePunchInSchema.optional(),
  poses: z.array(phone3DKeyframePoseSchema).optional(),
  poseInterpolation: z.enum(POSE_INTERPOLATIONS).optional(),
  layout: perFormat(phoneRestSchema).default({}),
  screen: z.array(screenStateSchema).default([]),
  screenStartFrame: frame.default(0),
  background: backgroundSchema.default({ kind: 'transparent' }),
  contactShadow: z.boolean().optional(),
  owner: z.string().min(1).optional(),
});

const sceneBeatSchema = z.object({
  ...beatBase,
  type: z.literal('scene'),
  plate: z.string().optional(),
  plateTrimInFrame: nonNegFrame.optional(),
  localePlates: z.record(z.string(), z.string()).optional(),
  localePlateTrims: z.record(z.string(), nonNegFrame).optional(),
  plateLayout: perFormat(plateFitSchema).default({}),
  conversation: z.string(),
  conversationStart: frame.optional(),
  speakerLabels: z.boolean().default(true),
  speakerAvatars: z.boolean().default(true),
  characterZones: z.array(characterZoneSchema).default([]),
});

const cardMarkSchema = z.object({
  assets: z.array(z.string().min(1)).max(2),
  size: z.number().min(24).max(320).optional(),
});

const cardConnectionNodeSchema = z.object({
  personAvatar: z.string().min(1),
  museAvatar: z.string().min(1),
  personName: z.string(),
  museLabel: z.string(),
  accentColor: z.string().optional(),
});

const cardConnectionSchema = z.object({
  left: cardConnectionNodeSchema,
  right: cardConnectionNodeSchema,
  connectFrame: nonNegFrame.optional(),
});

const cardPlateCropSchema = z.object({
  zoom: z.number().min(0.5).max(8).optional(),
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
});

const cardPhoneSchema = z.object({
  device: phoneDeviceSchema.default({ kind: 'webgl3d' }),
  entrance: phoneMoveSchema,
  exit: phoneMoveSchema.optional(),
  punchIn: phonePunchInSchema.optional(),
  layout: perFormat(phoneRestSchema).default({}),
  screen: z.array(screenStateSchema).default([]),
  screenStartFrame: frame.default(0),
  contactShadow: z.boolean().optional(),
});

const cardCycleWordsSchema = z.object({
  words: z.array(z.string().min(1)).min(1),
  startFrame: nonNegFrame.optional(),
  holdFrames: nonNegFrame.optional(),
  transitionFrames: nonNegFrame.optional(),
  easing: EasingSchema.optional(),
  direction: z.enum(CARD_CYCLE_DIRECTIONS).optional(),
  color: z.string().optional(),
});

const cardFadeOutSchema = z.object({
  startFrame: nonNegFrame,
  durationFrames: nonNegFrame,
  scaleTo: z.number().min(0.1).max(2).optional(),
});

const cardWordmarkSchema = z
  .object({
    asset: z.string().min(1),
    capTop: z.number().min(0).max(1).optional(),
    baseline: z.number().min(0).max(1).optional(),
    scale: z.number().min(0.5).max(2).optional(),
    offsetY: z.number().min(-0.5).max(0.5).optional(),
    writeOn: z
      .object({
        cover: z.string().min(1),
        frames: z.number().int().positive(),
        fps: z.number().positive().optional(),
        slide: z.array(z.number().min(-1).max(1)).optional(),
      })
      .optional(),
  })
  .refine((w) => (w.baseline ?? 1) > (w.capTop ?? 0), { message: 'wordmark baseline must sit below capTop' });

const cardBeatSchema = z.object({
  ...beatBase,
  type: z.literal('card'),
  text: z.string(),
  headlinesByFormat: perFormat(z.string()).optional(),
  background: z.string(),
  color: z.string(),
  fadeInFrames: nonNegFrame.optional(),
  fontScale: z.number().min(0.4).max(2.5).optional(),
  fontScales: perFormat(z.number().min(0.4).max(2.5)).optional(),
  reveal: z.enum(CARD_REVEALS).optional(),
  revealStartFrame: nonNegFrame.optional(),
  mark: cardMarkSchema.optional(),
  connection: cardConnectionSchema.optional(),
  plate: z.string().optional(),
  plateStyle: z.enum(CARD_PLATE_STYLES).optional(),
  plateTreatment: z.enum(CARD_PLATE_TREATMENTS).optional(),
  plateAspect: z.enum(CARD_PLATE_ASPECTS).optional(),
  plateCrop: cardPlateCropSchema.optional(),
  plateSize: z.number().min(0.4).max(2.5).optional(),
  plateTrimInFrame: nonNegFrame.optional(),
  showInlinePlates: z.boolean().optional(),
  secondaryPlate: z.string().optional(),
  secondaryPlateCrop: cardPlateCropSchema.optional(),
  secondaryPlateSize: z.number().min(0.4).max(2.5).optional(),
  secondaryPlateTrimInFrame: nonNegFrame.optional(),
  localePlates: z.record(z.string(), z.string()).optional(),
  localePlateTrims: z.record(z.string(), nonNegFrame).optional(),
  plateLayout: perFormat(plateFitSchema).optional(),
  positions: perFormat(pointSchema).optional(),
  phone: cardPhoneSchema.optional(),
  cycleWords: cardCycleWordsSchema.optional(),
  wordmark: cardWordmarkSchema.optional(),
  fadeOut: cardFadeOutSchema.optional(),
});

const beatSchema = z.discriminatedUnion('type', [phoneBeatSchema, sceneBeatSchema, cardBeatSchema]);

const deviceOverlaySchema = z.object({
  id: z.string().min(1),
  label: z.string().optional(),
  enabled: z.boolean().default(true),
  startFrame: nonNegFrame,
  durationFrames: nonNegFrame,
  device: phoneDeviceSchema.default({ kind: 'webgl3d' }),
  entrance: phoneMoveSchema,
  exit: phoneMoveSchema.optional(),
  punchIn: phonePunchInSchema.optional(),
  poses: z.array(phone3DKeyframePoseSchema).optional(),
  poseInterpolation: z.enum(POSE_INTERPOLATIONS).optional(),
  layout: perFormat(phoneRestSchema).default({}),
  screen: z.array(screenStateSchema).default([]),
  screenStartFrame: frame.default(0),
  contactShadow: z.boolean().optional(),
  lane: z.number().int().min(0).optional(),
  zOrder: z.number().int().optional(),
  pairId: z.string().min(1).optional(),
  owner: z.string().min(1).optional(),
});

const localeOverridesSchema = z.object({
  text: z.record(z.string(), z.string()).default({}),
  timing: z.record(z.string(), z.object({ inFrame: frame, outFrame: frame.optional() })).default({}),
  participants: z.record(z.string(), z.object({ displayName: z.string().optional(), ownerLabel: z.string().optional() })).default({}),
  strings: z.record(z.string(), z.string()).default({}),
});

const readingSpeedSchema = z.object({
  latinCps: z.number().positive(),
  cjkCps: z.number().positive(),
  minSeconds: z.number().min(0),
  leadSeconds: z.number().min(0),
});

const projectObjectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  id: z.string().min(1),
  name: z.string(),
  notes: z.string().optional(),
  archived: z.boolean().optional(),
  revision: z.number().int().min(0).default(0),
  createdAt: z.string().default(''),
  updatedAt: z.string().default(''),
  fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).default(24),
  formats: z.array(formatIdSchema).min(1).default(['9x16', '16x9', '4x5']),
  defaultLocale: z.string().min(1).default('en-US'),
  locales: z.record(z.string(), localeOverridesSchema.default({})).default({}),
  readingSpeed: readingSpeedSchema.default({ latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 }),
  participants: z.array(participantSchema).default([]),
  assets: z.array(assetSchema).default([]),
  conversations: z.array(conversationSchema).default([]),
  beats: z.array(beatSchema).default([]),
  deviceOverlays: z.array(deviceOverlaySchema).default([]),
});

// Compile-time guard: whatever the schema outputs must satisfy the contract interfaces.
type SchemaOutputMatchesProject = z.output<typeof projectObjectSchema> extends Project ? true : never;
const schemaOutputMatchesProject: SchemaOutputMatchesProject = true;
void schemaOutputMatchesProject;

const projectSchema = projectObjectSchema.transform((p): Project => {
  if (p.locales[p.defaultLocale]) return p;
  return { ...p, locales: { [p.defaultLocale]: { text: {}, timing: {}, participants: {}, strings: {} }, ...p.locales } };
});

export const ProjectSchema: z.ZodType<Project> = projectSchema as unknown as z.ZodType<Project>;

export function migrateProject(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion === undefined) return { ...obj, schemaVersion: SCHEMA_VERSION };
  return obj;
}

function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 12)
    .map((issue) => `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('; ');
}

export function parseProject(raw: unknown): Project {
  const result = safeParseProject(raw);
  if (!result.ok) throw new Error(`Invalid project: ${result.error}`);
  return result.project;
}

export function safeParseProject(raw: unknown): { ok: true; project: Project } | { ok: false; error: string } {
  const result = projectSchema.safeParse(migrateProject(raw));
  if (!result.success) return { ok: false, error: formatZodError(result.error) };
  return { ok: true, project: result.data };
}
