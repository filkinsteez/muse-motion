import { CARD_INLINE_WORDMARK_TOKEN } from '../../compositions/beats/CardBeat';
import { DEFAULT_CARD_PLATE_TEXT_POS } from '../../engine/defaults';
import type { Asset, Beat, CardBeat, PhoneBeat, Project, SceneBeat, ScreenState } from '../../engine/schema';
import { beatAt, buildTimeline } from '../../engine/timeline';
import { isModelAsset, sortScreenStates } from './edit';

/** What dropping an asset (or a not-yet-uploaded file) would do. `kind: null` = a file whose type isn't known yet. */
export type DropPlan =
  | { action: 'plate'; beatId: string; label: string; jump: boolean }
  | { action: 'card-plate'; beatId: string; label: string; jump: boolean }
  | { action: 'screen'; beatId: string; label: string; jump: boolean }
  | { action: 'device'; beatId: string; label: string; jump: boolean }
  | { action: 'avatar'; participantId: string; label: string }
  | { action: 'wordmark'; beatId: string; label: string; jump: boolean }
  | { action: 'none'; label: string };

export type DropKind = Asset['kind'] | null;

/** First enabled beat of a type in project order, else the first of that type. */
export function primaryBeat<T extends Beat['type']>(project: Project, type: T): Extract<Beat, { type: T }> | undefined {
  const all = project.beats.filter((b): b is Extract<Beat, { type: T }> => b.type === type);
  return all.find((b) => b.enabled !== false) ?? all[0];
}

function beatUnder(project: Project, frame: number): Beat | undefined {
  const tl = buildTimeline(project);
  return (beatAt(tl, frame) ?? tl.beats[tl.beats.length - 1])?.beat;
}

function cardHasWordmarkToken(card: CardBeat): boolean {
  return [card.text, ...Object.values(card.headlinesByFormat ?? {})].some((t) => t?.includes(CARD_INLINE_WORDMARK_TOKEN));
}

const plate = (b: SceneBeat, label: string, jump: boolean): DropPlan => ({ action: 'plate', beatId: b.id, label, jump });
const cardPlate = (b: CardBeat, label: string, jump: boolean): DropPlan => ({ action: 'card-plate', beatId: b.id, label, jump });
const screen = (b: PhoneBeat, jump: boolean): DropPlan => ({ action: 'screen', beatId: b.id, label: 'Drop to set phone screen', jump });

/**
 * Dropping on the stage acts on the beat under the playhead (scenes take plates, phones take screens/devices,
 * cards take a closing video or background plate); when the playhead beat can't take the asset, it falls back
 * to the project's main scene or phone beat so a drop never silently does nothing. Avatars go to the left or right
 * speaker depending on which half of the frame they're dropped on.
 */
export function planStageDrop(project: Project, frame: number, kind: DropKind, side: 'left' | 'right'): DropPlan {
  const beat = beatUnder(project, frame);
  const scene = primaryBeat(project, 'scene');
  const phone = primaryBeat(project, 'phone');
  switch (kind) {
    case 'video':
    case null:
      if (beat?.type === 'scene') return plate(beat, 'Drop to replace scene plate', false);
      if (beat?.type === 'phone') return screen(beat, false);
      if (beat?.type === 'card') return cardPlate(beat, 'Drop to set closing video', false);
      if (scene) return plate(scene, 'Drop to replace scene plate', true);
      if (phone) return screen(phone, true);
      return { action: 'none', label: 'Add a scene or phone beat first' };
    case 'image':
      if (beat?.type === 'phone') return screen(beat, false);
      if (beat?.type === 'scene') return plate(beat, 'Drop to use as scene background', false);
      if (beat?.type === 'card') return cardPlate(beat, 'Drop to set card background', false);
      if (phone) return screen(phone, true);
      if (scene) return plate(scene, 'Drop to use as scene background', true);
      return { action: 'none', label: 'Add a scene or phone beat first' };
    case 'avatar': {
      const agents = project.participants.filter((p) => p.kind === 'agent');
      const target = side === 'left' ? agents[0] : (agents[1] ?? agents[0]);
      if (!target) return { action: 'none', label: 'No speaker to give an avatar' };
      return { action: 'avatar', participantId: target.id, label: `Drop to set ${target.ownerLabel || target.displayName} avatar` };
    }
    case 'lottie': {
      const cards = project.beats.filter((b): b is CardBeat => b.type === 'card' && cardHasWordmarkToken(b));
      const target = beat?.type === 'card' && cards.includes(beat) ? beat : cards[0];
      if (!target) return { action: 'none', label: 'Add {{wordmark}} to a card headline first' };
      return { action: 'wordmark', beatId: target.id, label: 'Drop to set card wordmark', jump: target !== beat };
    }
    case 'device': {
      const target = beat?.type === 'phone' ? beat : phone;
      if (!target) return { action: 'none', label: 'Add a phone beat first' };
      return { action: 'device', beatId: target.id, label: 'Drop to use as phone frame', jump: target !== beat };
    }
    default:
      return { action: 'none', label: "Audio can't go on the stage" };
  }
}

/** Dropping on a timeline beat block: scenes take a plate, cards take a closing video/background, phones take a screen (or a phone frame). */
export function planBeatDrop(beat: Beat, kind: DropKind): DropPlan {
  if (beat.type === 'scene' && (kind === 'video' || kind === 'image' || kind === null)) return plate(beat, 'Replace plate', false);
  if (beat.type === 'card' && (kind === 'video' || kind === 'image' || kind === null)) {
    return cardPlate(beat, kind === 'image' ? 'Set background' : 'Drop to set closing video', false);
  }
  if (beat.type === 'phone' && (kind === 'video' || kind === 'image' || kind === null)) return { action: 'screen', beatId: beat.id, label: 'Set screen', jump: false };
  if (beat.type === 'phone' && kind === 'device') return { action: 'device', beatId: beat.id, label: 'Use as phone frame', jump: false };
  return { action: 'none', label: '' };
}

/** Whether a plan can take this asset (a file's kind is only known after it uploads). */
export function planAccepts(plan: DropPlan, asset: Asset): boolean {
  switch (plan.action) {
    case 'plate':
    case 'card-plate':
    case 'screen':
      return asset.kind === 'video' || asset.kind === 'image';
    case 'device':
      return asset.kind === 'device';
    case 'avatar':
      return asset.kind === 'avatar' || asset.kind === 'image';
    case 'wordmark':
      return asset.kind === 'lottie' || asset.kind === 'image';
    default:
      return false;
  }
}

// ---------- edits (on a draft project) ----------

/** Plate length in project frames, if known. */
function plateFrames(project: Project, asset: Asset): number | undefined {
  if (asset.durationSec) return Math.floor(asset.durationSec * project.fps);
  return asset.frameCount;
}

/**
 * Sets a scene beat's plate. For a video, an existing trim that still fits is kept; otherwise it starts 1 s in when
 * the clip is long enough (skipping a generated clip's settle-in), else at its first frame.
 */
export function setPlate(project: Project, beatId: string, asset: Asset): boolean {
  const b = project.beats.find((x): x is SceneBeat => x.id === beatId && x.type === 'scene');
  if (!b) return false;
  b.plate = asset.id;
  if (asset.kind !== 'video') {
    delete b.plateTrimInFrame;
    return true;
  }
  const frames = plateFrames(project, asset);
  const lead = project.fps;
  const fits = b.plateTrimInFrame !== undefined && (frames === undefined || b.plateTrimInFrame + b.durationFrames <= frames);
  if (!fits) b.plateTrimInFrame = frames !== undefined && frames >= b.durationFrames + lead ? lead : 0;
  return true;
}

/**
 * Sets a card beat's closing video or background image plate. Auto-clears any static circular `mark`,
 * shifts the 9:16 headline cleanly above the characters in full-frame mode (preserving inline/bubble centering),
 * and (for video) starts 1 s in (24 f @ 24 fps) when the clip is long enough to cover the card duration after the
 * handle, else at 0.
 */
export function setCardPlate(project: Project, beatId: string, asset: Asset): boolean {
  const b = project.beats.find((x): x is CardBeat => x.id === beatId && x.type === 'card');
  if (!b) return false;
  const hadPlate = !!b.plate;
  b.plate = asset.id;
  delete b.mark;
  const hasInlineToken =
    b.text.includes('{{plate}}') ||
    Object.values(b.headlinesByFormat ?? {}).some((h) => Boolean(h?.includes('{{plate}}')));
  if (!hadPlate && !b.plateStyle && hasInlineToken) {
    b.plateStyle = 'inline';
  }
  const effectiveStyle = b.plateStyle ?? 'full';
  if (effectiveStyle === 'full' && (!hadPlate || !b.positions?.['9x16'] || b.positions['9x16'].y > 760)) {
    b.positions = { ...(b.positions ?? {}), '9x16': { ...DEFAULT_CARD_PLATE_TEXT_POS['9x16'] } };
  }
  if (asset.kind !== 'video') {
    delete b.plateTrimInFrame;
    return true;
  }
  const frames = plateFrames(project, asset);
  const lead = project.fps;
  const fits = b.plateTrimInFrame !== undefined && (frames === undefined || b.plateTrimInFrame + b.durationFrames <= frames);
  if (!fits) b.plateTrimInFrame = frames !== undefined && frames >= b.durationFrames + lead ? lead : 0;
  return true;
}

function screenStateFor(asset: Asset, atFrame: number): ScreenState {
  return asset.kind === 'video' ? { kind: 'video', atFrame, asset: asset.id, trimInFrame: 0 } : { kind: 'image', atFrame, asset: asset.id, fit: 'top' };
}

/** Drops localized strings that belonged to a screen state that's being replaced by media. */
function dropScreenStrings(project: Project, beatId: string, index: number): void {
  for (const o of Object.values(project.locales)) {
    if (!o.strings) continue;
    delete o.strings[`screen:${beatId}:${index}:title`];
    delete o.strings[`screen:${beatId}:${index}:body`];
    delete o.strings[`thread:${beatId}:${index}:title`];
  }
}

/** Replaces the screen showing at `beatFrame` (or adds one at 0 when there's none) with the image or video. */
export function setScreen(project: Project, beatId: string, asset: Asset, beatFrame: number): boolean {
  const b = project.beats.find((x): x is PhoneBeat => x.id === beatId && x.type === 'phone');
  if (!b) return false;
  let index = -1;
  b.screen.forEach((s, i) => {
    if (s.atFrame <= beatFrame) index = i;
  });
  if (index < 0) {
    b.screen.push(screenStateFor(asset, 0));
    sortScreenStates(project, beatId);
    return true;
  }
  dropScreenStrings(project, beatId, index);
  b.screen[index] = screenStateFor(asset, b.screen[index].atFrame);
  return true;
}

/** Adds a screen that cuts in at `beatFrame` (replacing one that already cuts in exactly there). */
export function addScreenCut(project: Project, beatId: string, asset: Asset, beatFrame: number): boolean {
  const b = project.beats.find((x): x is PhoneBeat => x.id === beatId && x.type === 'phone');
  if (!b) return false;
  const at = Math.max(0, Math.min(b.durationFrames - 1, Math.round(beatFrame)));
  const same = b.screen.findIndex((s) => s.atFrame === at);
  if (same >= 0) {
    dropScreenStrings(project, beatId, same);
    b.screen[same] = screenStateFor(asset, at);
  } else {
    b.screen.push(screenStateFor(asset, at));
    sortScreenStates(project, beatId);
  }
  return true;
}

/** A 2D frame replaces the device; a .glb becomes the 3D phone's model (keeping its finish and turn). */
export function setDevice(project: Project, beatId: string, asset: Asset): boolean {
  const b = project.beats.find((x): x is PhoneBeat => x.id === beatId && x.type === 'phone');
  if (!b) return false;
  if (isModelAsset(asset)) b.device = { ...(b.device.kind === 'webgl3d' ? b.device : { kind: 'webgl3d', finish: 'natural-titanium' }), modelAsset: asset.id };
  else b.device = { kind: 'asset', asset: asset.id };
  return true;
}

export function setAvatar(project: Project, participantId: string, asset: Asset): boolean {
  const p = project.participants.find((x) => x.id === participantId);
  if (!p) return false;
  p.avatar = asset.id;
  return true;
}
