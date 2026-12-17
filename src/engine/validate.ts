import type { BubbleBox, FontStatus, ValidationInput, Warning } from './contracts.js';
import { DEFAULT_READING_SPEED, deviceAspect, getPhoneRest, getPlateFit } from './defaults.js';
import { getFormat, safeRect, type FormatSpec } from './formats.js';
import { normToRect, phoneRestRect, plateRect } from './geometry.js';
import { isCJKLocale } from './locale.js';
import { minReadFrames, scriptStats } from './readingTime.js';
import type { Beat, CardBeat, CardPhoneOverlay, Conversation, Frame, Locale, Participant, PhoneBeat, Project, ReadingSpeed, Rect, SceneBeat, ScreenState } from './schema.js';
import {
  buildTimeline,
  deviceOverlayAsPhoneBeat,
  getAsset,
  getCardHeadline,
  localizedString,
  resolveCardPlate,
  resolveLines,
  resolveScenePlate,
  type ResolvedBeat,
  type ResolvedDeviceOverlay,
  type ResolvedLine,
  type Timeline,
} from './timeline.js';
import { spaceBuildEndFrame } from '../compositions/space/animation.js';
import { DEFAULT_SPACE, spaceStandInReason } from '../compositions/space/spaces.js';
import { FONT_FAMILIES } from '../styles/text.js';

export const MIN_PHONE_HOLD_SECONDS = 1.5;

const SEVERITY_ORDER: Record<Warning['severity'], number> = { error: 0, warning: 1, info: 2 };
const OVERLAP_TOLERANCE_PX = 1;
const EDGE_TOLERANCE_PX = 0.5;
const FPS_TOLERANCE = 0.01;
const SIDES = ['top', 'right', 'bottom', 'left'] as const;

type Overflow = Record<(typeof SIDES)[number], number>;

interface Ctx {
  project: Project;
  format: FormatSpec;
  locale: Locale;
  fps: number;
  speed: ReadingSpeed;
  timeline: Timeline;
  warnings: Map<string, Warning>;
}

/** Visibility window of a line's surface, beat-relative [from, to). */
interface LineWindow {
  from: Frame;
  to: Frame;
  /** Scene bubbles leave at outFrame; thread rows stay until the screen changes. */
  honorOut: boolean;
  surface: 'Bubble' | 'Thread row';
  idScope: string;
  hint: string;
}

export function validate(input: ValidationInput): Warning[] {
  const { project } = input;
  const ctx: Ctx = {
    project,
    format: getFormat(input.format),
    locale: input.locale,
    fps: project.fps > 0 ? project.fps : 24,
    speed: project.readingSpeed ?? DEFAULT_READING_SPEED,
    timeline: buildTimeline(project),
    warnings: new Map(),
  };

  guard(() => checkReferences(ctx));
  for (const resolved of ctx.timeline.beats) guard(() => checkBeat(ctx, resolved));
  for (const ro of ctx.timeline.deviceOverlays) guard(() => checkDeviceOverlay(ctx, ro));
  const { bubbleBoxes, fonts } = input;
  if (bubbleBoxes) guard(() => checkBubbles(ctx, bubbleBoxes));
  if (fonts) guard(() => checkFonts(ctx, fonts));
  guard(() => checkLocaleText(ctx));

  return [...ctx.warnings.values()].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.frame ?? Number.MAX_SAFE_INTEGER) - (b.frame ?? Number.MAX_SAFE_INTEGER) ||
      a.id.localeCompare(b.id),
  );
}

// ---------- beats ----------

function checkBeat(ctx: Ctx, resolved: ResolvedBeat): void {
  const { beat } = resolved;
  switch (beat.type) {
    case 'scene':
      return checkScene(ctx, resolved, beat);
    case 'phone':
      return checkPhone(ctx, resolved, beat);
    case 'card':
      return checkCard(ctx, resolved, beat);
    default: {
      const unhandled: never = beat;
      throw new Error(`Unknown beat type: ${String((unhandled as Beat).type)}`);
    }
  }
}

function checkScene(ctx: Ctx, resolved: ResolvedBeat, beat: SceneBeat): void {
  const lines = resolveLines(ctx.project, beat.conversation, ctx.locale, beat.conversationStart ?? 0, beat.durationFrames);
  const window: LineWindow = {
    from: 0,
    to: beat.durationFrames,
    honorOut: true,
    surface: 'Bubble',
    idScope: beat.id,
    hint: 'Cue it earlier, hold it longer, or shorten it.',
  };
  for (const line of lines) checkLineTiming(ctx, resolved, line, window);
}

/** Frame at which the phone reaches rest; the Phone module treats direction 'none' as at rest from frame 0. */
export function phoneSettleFrame(beat: PhoneBeat): Frame {
  return beat.entrance.direction === 'none' ? 0 : beat.entrance.startFrame + beat.entrance.durationFrames;
}

/** Last readable frame (exclusive): the exit start, else the beat end. */
export function phoneHoldEndFrame(beat: PhoneBeat): Frame {
  const exitStart = beat.exit && beat.exit.direction !== 'none' ? beat.exit.startFrame : beat.durationFrames;
  return Math.max(0, Math.min(exitStart, beat.durationFrames));
}

function cardPhoneAsPhoneBeat(beat: CardBeat, phone: CardPhoneOverlay): PhoneBeat {
  return {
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
  };
}

function checkPhone(ctx: Ctx, resolved: ResolvedBeat, beat: PhoneBeat): void {
  checkPhoneSurface(ctx, resolved, beat, { allowBottomOverflow: false });
}

function checkDeviceOverlay(ctx: Ctx, ro: ResolvedDeviceOverlay): void {
  const phoneBeat = deviceOverlayAsPhoneBeat(ro.overlay);
  const resolved: ResolvedBeat = { beat: phoneBeat, index: ro.index, start: ro.start, end: ro.end };
  checkPhoneSurface(ctx, resolved, phoneBeat, { allowBottomOverflow: true });
}

function checkPhoneSurface(
  ctx: Ctx,
  resolved: ResolvedBeat,
  beat: PhoneBeat,
  opts: { allowBottomOverflow: boolean },
): void {
  const { project, format } = ctx;
  const { start } = resolved;
  const name = beatName(resolved.beat);
  const settle = phoneSettleFrame(beat);
  const holdEnd = phoneHoldEndFrame(beat);
  const exits = holdEnd < beat.durationFrames;

  if (beat.device.kind === 'placeholder') {
    add(ctx, {
      id: `placeholder:${beat.id}:device`,
      severity: 'info',
      code: 'placeholder',
      beatId: beat.id,
      frame: start,
      message: `${name} uses the placeholder device; swap in an approved device asset for launch renders.`,
    });
  }

  beat.screen.forEach((state, index) => {
    if (state.kind === 'placeholder') {
      const title = localizedString(project, ctx.locale, `screen:${beat.id}:${index}:title`, state.title);
      add(ctx, {
        id: `placeholder:${beat.id}:screen:${index}`,
        severity: 'info',
        code: 'placeholder',
        beatId: beat.id,
        frame: start + state.atFrame,
        message: `Screen ${index + 1} of ${name} is a labeled placeholder (${snippet(title, 72)}); it needs an approved capture.`,
      });
    }
    if (state.kind === 'thread') {
      const conversation = findConversation(project, state.conversation);
      // museChat is the approved user-chat design; only the history sheet stands in for one.
      if (conversation?.variant === 'agent-user' && state.template === 'conversationHistory') {
        add(ctx, {
          id: `placeholder:${beat.id}:screen:${index}:agent-user`,
          severity: 'info',
          code: 'placeholder',
          beatId: beat.id,
          frame: start + state.atFrame,
          message: `Screen ${index + 1} of ${name} shows the agent-user conversation “${conversation.title ?? conversation.id}” in the Conversation History template, a placeholder until an approved user-chat design exists.`,
        });
      }
    }
    if (state.kind === 'space') {
      const space = state.space ?? DEFAULT_SPACE;
      const standIn = spaceStandInReason(state);
      if (standIn) {
        add(ctx, {
          id: `placeholder:${beat.id}:screen:${index}`,
          severity: 'info',
          code: 'placeholder',
          beatId: beat.id,
          frame: start + state.atFrame,
          message: `Screen ${index + 1} of ${name} is a labeled shared space stand-in (${snippet(standIn, 72)}); it needs an approved capture.`,
        });
      }
      if (state.animate !== false) {
        const window = stateWindow(beat.screen, index, beat.durationFrames);
        if (window) {
          const to = Math.min(window.to, holdEnd);
          const buildDone =
            beat.screenStartFrame +
            (state.buildStart ?? 0) +
            spaceBuildEndFrame(space, ctx.fps, { showInvitations: state.showInvitations, flow: state.flow });
          if (buildDone > to) {
            add(ctx, {
              id: `phone-hold-short:${beat.id}:screen:${index}:space-build`,
              severity: 'warning',
              code: 'phone-hold-short',
              beatId: beat.id,
              frame: start + Math.max(0, Math.min(to, beat.durationFrames - 1)),
              message: `${name}: shared space build finishes at ${seconds(ctx, buildDone)}, after ${to < beat.durationFrames ? 'the screen leaves' : 'the beat ends'} at ${seconds(ctx, to)}. Lengthen the beat or start the build earlier.`,
            });
          }
        }
      }
    }
    if (state.atFrame > 0 && state.atFrame < settle && stateWindow(beat.screen, index, beat.durationFrames)) {
      add(ctx, {
        id: `phone-action-before-settle:${beat.id}:screen:${index}`,
        severity: 'warning',
        code: 'phone-action-before-settle',
        beatId: beat.id,
        frame: start + state.atFrame,
        message: `${name}: screen ${index + 1} cuts in at ${seconds(ctx, start + state.atFrame)}, before the phone settles at ${seconds(ctx, start + settle)}. Move the cut to frame ${settle} or later.`,
      });
    }
  });

  const clocked = beat.screen.some((state) => state.kind === 'video' || state.kind === 'thread' || (state.kind === 'space' && state.animate !== false));
  // A phone that doesn't come in (e.g. the back half of a split clip) is already on screen, so its clock may run early.
  if (clocked && beat.entrance.direction !== 'none' && beat.screenStartFrame < settle) {
    add(ctx, {
      id: `phone-action-before-settle:${beat.id}`,
      severity: 'warning',
      code: 'phone-action-before-settle',
      beatId: beat.id,
      frame: start + beat.screenStartFrame,
      message: `${name}: screen playback starts at ${seconds(ctx, start + beat.screenStartFrame)}, before the phone settles at ${seconds(ctx, start + settle)}. Set the screen start to frame ${settle} or later.`,
    });
  }

  const minHold = Math.round(MIN_PHONE_HOLD_SECONDS * ctx.fps);
  const hold = holdEnd - settle;
  if (hold < minHold) {
    add(ctx, {
      id: `phone-hold-short:${beat.id}`,
      severity: 'warning',
      code: 'phone-hold-short',
      beatId: beat.id,
      frame: start + Math.min(settle, holdEnd),
      message: `${name} holds still for ${duration(ctx, Math.max(0, hold))} before the ${exits ? 'exit' : 'cut'}; give it at least ${MIN_PHONE_HOLD_SECONDS} s after it settles.`,
    });
  }

  if (beat.owner && !project.participants.some((p) => p.id === beat.owner)) {
    add(ctx, {
      id: `missing-asset:${beat.id}:owner`,
      severity: 'error',
      code: 'missing-asset',
      beatId: beat.id,
      frame: start,
      message: `${name} sets phone owner “${beat.owner}”, who isn't a participant.`,
    });
  }

  const aspect = deviceAspect(project, beat);
  const rest = phoneRestRect(getPhoneRest(beat, format), aspect);
  const rawOff = overflow(rest, frameRect(format));
  const completelyBelow = opts.allowBottomOverflow && rest.y >= format.height - EDGE_TOLERANCE_PX;
  const off = rawOff
    ? opts.allowBottomOverflow && !completelyBelow
      ? filterOverflow({ ...rawOff, bottom: 0 })
      : rawOff
    : undefined;
  if (off) {
    add(ctx, {
      id: `phone-offframe:${beat.id}:${format.id}`,
      severity: 'error',
      code: 'phone-offframe',
      beatId: beat.id,
      format: format.id,
      frame: start + Math.min(settle, Math.max(0, beat.durationFrames - 1)),
      message: `The phone in ${name} extends past the ${describeOverflow(off, 'edge')} at rest (${format.id}).`,
    });
  }

  for (const pose of beat.poses ?? []) {
    const poseLayout = pose.layout?.[format.id];
    if (!poseLayout) continue;
    const poseRect = phoneRestRect(poseLayout, aspect);
    const poseRawOff = overflow(poseRect, frameRect(format));
    const poseCompletelyBelow = opts.allowBottomOverflow && poseRect.y >= format.height - EDGE_TOLERANCE_PX;
    const poseOff = poseRawOff
      ? opts.allowBottomOverflow && !poseCompletelyBelow
        ? filterOverflow({ ...poseRawOff, bottom: 0 })
        : poseRawOff
      : undefined;
    if (poseOff) {
      add(ctx, {
        id: `phone-offframe:${beat.id}:pose:${pose.id}:${format.id}`,
        severity: 'error',
        code: 'phone-offframe',
        beatId: beat.id,
        format: format.id,
        frame: start + Math.min(pose.startFrame + pose.durationFrames, Math.max(0, beat.durationFrames - 1)),
        message: `Pose “${pose.id}” in ${name} extends past the ${describeOverflow(poseOff, 'edge')} (${format.id}).`,
      });
    }
  }

  beat.screen.forEach((state, index) => {
    if (state.kind !== 'thread') return;
    const window = stateWindow(beat.screen, index, beat.durationFrames);
    if (!window) return;
    const to = Math.min(window.to, holdEnd);
    if (to <= window.from) return;
    const offset = beat.screenStartFrame + (state.conversationStart ?? 0);
    const lines = resolveLines(project, state.conversation, ctx.locale, offset, beat.durationFrames);
    const lineWindow: LineWindow = {
      from: window.from,
      to,
      honorOut: false,
      surface: 'Thread row',
      idScope: `${beat.id}:screen:${index}`,
      hint: 'Lengthen the beat, cue it earlier, or shorten it.',
    };
    for (const line of lines) checkLineTiming(ctx, resolved, line, lineWindow);
  });
}

function checkCard(ctx: Ctx, resolved: ResolvedBeat, beat: CardBeat): void {
  if (beat.phone) {
    checkPhoneSurface(ctx, resolved, cardPhoneAsPhoneBeat(beat, beat.phone), { allowBottomOverflow: true });
  }
  const rawText = localizedString(ctx.project, ctx.locale, `card:${beat.id}`, getCardHeadline(beat, ctx.format.id));
  const text = rawText
    .replace(/\{\{(?:plate2?|cycle|wordmark)\}\}/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return;
  const fadeIn = Math.max(0, beat.revealStartFrame ?? 0) + Math.max(0, beat.fadeInFrames ?? 0);
  const visible = Math.max(0, beat.durationFrames - fadeIn);
  const need = minReadFrames(text, ctx.locale, ctx.fps, ctx.speed);
  if (visible >= need) return;
  add(ctx, {
    id: `line-too-brief:${beat.id}:card:${ctx.locale}`,
    severity: 'info',
    code: 'line-too-brief',
    beatId: beat.id,
    locale: ctx.locale,
    frame: resolved.start + Math.min(fadeIn, Math.max(0, beat.durationFrames - 1)),
    message: `Card ${snippet(text)} is fully visible for ${duration(ctx, visible)}; it needs ${duration(ctx, need)} to read on mute (${ctx.locale}). Lengthen the card or shorten the text.`,
  });
}

function checkLineTiming(ctx: Ctx, resolved: ResolvedBeat, line: ResolvedLine, window: LineWindow): void {
  const { beat, start } = resolved;
  const who = line.speaker.displayName || line.speaker.id;
  const label = `${window.surface} ${snippet(line.text)} (${who})`;
  const base = { beatId: beat.id, lineId: line.id, locale: ctx.locale };
  const scope = `${window.idScope}:${line.id}:${ctx.locale}`;
  const appear = Math.max(line.inFrame, window.from);
  const end = window.honorOut ? Math.min(line.outFrame, window.to) : window.to;

  if (line.inFrame >= window.to || end <= appear) {
    let why = `it leaves at ${seconds(ctx, line.outFrame)}, before ${beatName(beat)} starts`;
    if (line.inFrame >= window.to) {
      const until = window.surface === 'Bubble' ? 'the beat ends' : 'the thread leaves the screen';
      why = `it's cued at ${seconds(ctx, line.inFrame)} into ${beatName(beat)}, but ${until} at ${seconds(ctx, window.to)}`;
    } else if (line.outFrame <= line.inFrame) {
      why = `its out point (${seconds(ctx, line.outFrame)}) isn't after its in point (${seconds(ctx, line.inFrame)})`;
    }
    add(ctx, {
      ...base,
      id: `line-out-of-beat:${scope}`,
      severity: 'error',
      code: 'line-out-of-beat',
      frame: start + Math.max(0, Math.min(line.inFrame, beat.durationFrames - 1)),
      message: `${label} never appears: ${why}.`,
    });
    return;
  }

  if (window.honorOut && line.inFrame < window.from) {
    add(ctx, {
      ...base,
      id: `line-out-of-beat:${scope}:in`,
      severity: 'warning',
      code: 'line-out-of-beat',
      frame: start + window.from,
      message: `${label} is cued ${seconds(ctx, window.from - line.inFrame)} before ${beatName(beat)} starts, so it pops on at the cut.`,
    });
  }
  if (window.honorOut && line.outFrame > window.to) {
    add(ctx, {
      ...base,
      id: `line-out-of-beat:${scope}:out`,
      severity: 'warning',
      code: 'line-out-of-beat',
      frame: start + appear,
      message: `${label} is set to leave ${seconds(ctx, line.outFrame - window.to)} after ${beatName(beat)} ends, so the cut truncates it.`,
    });
  }

  const visible = end - appear;
  const need = minReadFrames(line.text, ctx.locale, ctx.fps, ctx.speed);
  if (visible < need) {
    add(ctx, {
      ...base,
      id: `line-too-brief:${scope}`,
      severity: 'warning',
      code: 'line-too-brief',
      frame: start + appear,
      message: `${label} is on screen for ${duration(ctx, visible)} from ${seconds(ctx, start + appear)}; it needs ${duration(ctx, need)} to read on mute (${ctx.locale}). ${window.hint}`,
    });
  }
}

// ---------- assets and references ----------

interface AssetRef { beat: Beat; frame: Frame; assetId: string; role: string }

function checkReferences(ctx: Ctx): void {
  const { project } = ctx;
  for (const ref of collectAssetRefs(ctx)) {
    const asset = getAsset(project, ref.assetId);
    if (!asset) {
      add(ctx, {
        id: `missing-asset:${ref.beat.id}:${ref.assetId}`,
        severity: 'error',
        code: 'missing-asset',
        beatId: ref.beat.id,
        frame: ref.frame,
        message: `${beatName(ref.beat)} uses ${ref.role} “${ref.assetId}”, which isn't in the project's assets.`,
      });
      continue;
    }
    const assetName = `“${asset.label ?? asset.id}”`;
    if (asset.placeholder) {
      add(ctx, {
        id: `placeholder:asset:${asset.id}`,
        severity: 'info',
        code: 'placeholder',
        beatId: ref.beat.id,
        frame: ref.frame,
        message: `${assetName} (${ref.role} in ${beatName(ref.beat)}) is a placeholder asset, not approved.`,
      });
    }
    if (asset.kind === 'video' && asset.fps && Math.abs(asset.fps - ctx.fps) > FPS_TOLERANCE) {
      add(ctx, {
        id: `fps-mismatch:${asset.id}`,
        severity: 'warning',
        code: 'fps-mismatch',
        beatId: ref.beat.id,
        frame: ref.frame,
        message: `${assetName} is ${formatFps(asset.fps)} fps but the project is ${ctx.fps} fps, so frames will be duplicated or dropped.`,
      });
    }
  }

  for (const { beat, conversationId, where, frame } of conversationRefs(ctx)) {
    const conversation = findConversation(project, conversationId);
    if (!conversation) {
      add(ctx, {
        id: `missing-asset:${beat.id}:${where}:conversation`,
        severity: 'error',
        code: 'missing-asset',
        beatId: beat.id,
        frame,
        message: `${beatName(beat)} shows conversation “${conversationId}”, which doesn't exist.`,
      });
      continue;
    }
    for (const line of conversation.lines) {
      if (project.participants.some((p) => p.id === line.speaker)) continue;
      add(ctx, {
        id: `missing-asset:${conversation.id}:${line.id}:speaker`,
        severity: 'error',
        code: 'missing-asset',
        beatId: beat.id,
        lineId: line.id,
        frame,
        message: `${snippet(line.text)} in conversation “${conversation.id}” has speaker “${line.speaker}”, who isn't a participant.`,
      });
    }
  }
}

function collectPhoneOverlayAssetRefs(
  project: Project,
  beat: Beat,
  start: Frame,
  overlay: Pick<PhoneBeat, 'device' | 'screen'>,
  refs: AssetRef[],
): void {
  if (overlay.device.kind === 'asset') refs.push({ beat, frame: start, assetId: overlay.device.asset, role: 'device' });
  if (overlay.device.kind === 'webgl3d' && overlay.device.modelAsset) {
    refs.push({ beat, frame: start, assetId: overlay.device.modelAsset, role: '3D device model' });
  }
  overlay.screen.forEach((state, index) => {
    const frame = start + state.atFrame;
    if (state.kind === 'image' || state.kind === 'video') refs.push({ beat, frame, assetId: state.asset, role: `screen ${index + 1}` });
    if (state.kind === 'thread') {
      for (const participant of conversationParticipants(project, state.conversation)) {
        if (participant.avatar) refs.push({ beat, frame, assetId: participant.avatar, role: `the avatar for ${participant.displayName}` });
      }
    }
  });
}

function collectAssetRefs(ctx: Ctx): AssetRef[] {
  const refs: AssetRef[] = [];
  for (const { beat, start } of ctx.timeline.beats) {
    switch (beat.type) {
      case 'scene': {
        const { assetId } = resolveScenePlate(beat, ctx.locale);
        if (assetId) refs.push({ beat, frame: start, assetId, role: beat.localePlates?.[ctx.locale] ? `${ctx.locale} plate` : 'plate' });
        for (const participant of conversationParticipants(ctx.project, beat.conversation)) {
          if (participant.ownerAvatar) {
            refs.push({ beat, frame: start, assetId: participant.ownerAvatar, role: `the owner avatar for ${participant.displayName}` });
          }
        }
        break;
      }
      case 'phone':
        if ((beat.background.kind === 'image' || beat.background.kind === 'video') && beat.background.asset) {
          refs.push({ beat, frame: start, assetId: beat.background.asset, role: 'background' });
        }
        collectPhoneOverlayAssetRefs(ctx.project, beat, start, beat, refs);
        break;
      case 'card': {
        const inlinePlatesHidden = beat.plateStyle === 'inline' && beat.showInlinePlates === false;
        if (!inlinePlatesHidden) {
          const { assetId } = resolveCardPlate(beat, ctx.locale);
          if (assetId) refs.push({ beat, frame: start, assetId, role: beat.localePlates?.[ctx.locale] ? `${ctx.locale} plate` : 'plate' });
          if (beat.secondaryPlate) {
            refs.push({ beat, frame: start, assetId: beat.secondaryPlate, role: 'secondary inline plate' });
          }
        }
        if (beat.wordmark) refs.push({ beat, frame: start, assetId: beat.wordmark.asset, role: 'inline wordmark' });
        if (beat.connection) {
          refs.push({ beat, frame: start, assetId: beat.connection.left.personAvatar, role: 'left connection person avatar' });
          refs.push({ beat, frame: start, assetId: beat.connection.left.museAvatar, role: 'left connection Muse avatar' });
          refs.push({ beat, frame: start, assetId: beat.connection.right.personAvatar, role: 'right connection person avatar' });
          refs.push({ beat, frame: start, assetId: beat.connection.right.museAvatar, role: 'right connection Muse avatar' });
        }
        if (beat.phone) collectPhoneOverlayAssetRefs(ctx.project, beat, start, beat.phone, refs);
        break;
      }
      default: {
        const unhandled: never = beat;
        throw new Error(`Unknown beat type: ${String((unhandled as Beat).type)}`);
      }
    }
  }
  for (const ro of ctx.timeline.deviceOverlays) {
    const asBeat = deviceOverlayAsPhoneBeat(ro.overlay);
    collectPhoneOverlayAssetRefs(ctx.project, asBeat, ro.start, ro.overlay, refs);
  }
  return refs;
}

interface ConversationRef { beat: Beat; conversationId: string; where: string; frame: Frame }

function conversationRefs(ctx: Ctx): ConversationRef[] {
  const refs: ConversationRef[] = [];
  for (const { beat, start } of ctx.timeline.beats) {
    if (beat.type === 'scene') refs.push({ beat, conversationId: beat.conversation, where: 'scene', frame: start });
    if (beat.type === 'phone') {
      beat.screen.forEach((state, index) => {
        if (state.kind === 'thread') refs.push({ beat, conversationId: state.conversation, where: `screen:${index}`, frame: start + state.atFrame });
      });
    }
    if (beat.type === 'card' && beat.phone) {
      beat.phone.screen.forEach((state, index) => {
        if (state.kind === 'thread') refs.push({ beat, conversationId: state.conversation, where: `screen:${index}`, frame: start + state.atFrame });
      });
    }
  }
  for (const ro of ctx.timeline.deviceOverlays) {
    const asBeat = deviceOverlayAsPhoneBeat(ro.overlay);
    ro.overlay.screen.forEach((state, index) => {
      if (state.kind === 'thread') refs.push({ beat: asBeat, conversationId: state.conversation, where: `screen:${index}`, frame: ro.start + state.atFrame });
    });
  }
  return refs;
}

// ---------- bubbles ----------

function checkBubbles(ctx: Ctx, boxes: readonly BubbleBox[]): void {
  const beats = new Map(ctx.timeline.beats.map((resolved) => [resolved.beat.id, resolved]));
  const live = boxes.filter((box) => beats.has(box.beatId) && box.visibleTo > box.visibleFrom);
  const frame = frameRect(ctx.format);
  const safe = safeRect(ctx.format.id);
  const labels = new Map<string, Map<string, string>>();
  const zones = new Map<string, Rect[]>();
  const labelOf = (box: BubbleBox) => {
    let byLine = labels.get(box.beatId);
    if (!byLine) {
      byLine = bubbleLabels(ctx, beats.get(box.beatId)?.beat);
      labels.set(box.beatId, byLine);
    }
    return byLine.get(box.lineId) ?? `Bubble “${box.lineId}”`;
  };
  const zonesOf = (beatId: string) => {
    let rects = zones.get(beatId);
    if (!rects) {
      rects = characterZoneRects(ctx, beats.get(beatId)?.beat);
      zones.set(beatId, rects);
    }
    return rects;
  };

  for (const box of live) {
    const base = { beatId: box.beatId, lineId: box.lineId, format: ctx.format.id, locale: ctx.locale, frame: box.visibleFrom };
    const scope = `${box.beatId}:${box.lineId}:${ctx.format.id}:${ctx.locale}`;
    const at = `at ${seconds(ctx, box.visibleFrom)} (${ctx.format.id})`;
    const off = overflow(box.rect, frame);
    if (off) {
      add(ctx, { ...base, id: `bubble-offframe:${scope}`, severity: 'error', code: 'bubble-offframe', message: `${labelOf(box)} extends past the ${describeOverflow(off, 'edge')} ${at}.` });
    } else {
      const unsafe = overflow(box.rect, safe);
      if (unsafe) {
        add(ctx, {
          ...base,
          id: `bubble-unsafe:${scope}`,
          severity: 'warning',
          code: 'bubble-unsafe',
          message: `${labelOf(box)} crosses the ${describeOverflow(unsafe, 'safe margin')} ${at}; platform UI may cover it.`,
        });
      }
    }
    if (zonesOf(box.beatId).some((zone) => overlaps(box.rect, zone))) {
      add(ctx, { ...base, id: `bubble-covers-character:${scope}`, severity: 'warning', code: 'bubble-covers-character', message: `${labelOf(box)} covers a marked character area ${at}.` });
    }
  }

  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      if (a.beatId !== b.beatId || a.lineId === b.lineId) continue;
      const from = Math.max(a.visibleFrom, b.visibleFrom);
      if (from >= Math.min(a.visibleTo, b.visibleTo) || !overlaps(a.rect, b.rect)) continue;
      const [first, second] = a.lineId < b.lineId ? [a, b] : [b, a];
      const later = b.visibleFrom > a.visibleFrom ? b : a;
      add(ctx, {
        id: `bubble-overlap:${a.beatId}:${first.lineId}:${second.lineId}:${ctx.format.id}:${ctx.locale}`,
        severity: 'warning',
        code: 'bubble-overlap',
        beatId: a.beatId,
        lineId: later.lineId,
        format: ctx.format.id,
        locale: ctx.locale,
        frame: from,
        message: `${labelOf(first)} and ${labelOf(second).replace(/^Bubble /, 'bubble ')} overlap from ${seconds(ctx, from)} (${ctx.format.id}).`,
      });
    }
  }
}

function bubbleLabels(ctx: Ctx, beat: Beat | undefined): Map<string, string> {
  const labels = new Map<string, string>();
  if (beat?.type !== 'scene') return labels;
  for (const line of resolveLines(ctx.project, beat.conversation, ctx.locale, 0, beat.durationFrames)) {
    labels.set(line.id, `Bubble ${snippet(line.text)} (${line.speaker.displayName || line.speaker.id})`);
  }
  return labels;
}

/** Character zones (normalized plate coordinates) mapped to frame px through the plate's fit in this format. */
function characterZoneRects(ctx: Ctx, beat: Beat | undefined): Rect[] {
  if (beat?.type !== 'scene' || beat.characterZones.length === 0) return [];
  const plate = getAsset(ctx.project, resolveScenePlate(beat, ctx.locale).assetId);
  if (!plate?.width || !plate.height) return [];
  const displayed = plateRect({ width: plate.width, height: plate.height }, getPlateFit(beat, ctx.format), ctx.format);
  return beat.characterZones.map((zone) => normToRect(zone, displayed));
}

// ---------- fonts and locales ----------

function checkFonts(ctx: Ctx, fonts: readonly FontStatus[]): void {
  const loaded = (family: string) => fonts.find((f) => f.family === family)?.loaded;
  if (loaded(FONT_FAMILIES.optimistic) === false) {
    const fallback = loaded(FONT_FAMILIES.inter) === false ? 'the system UI font' : 'Inter';
    add(ctx, {
      id: 'font-fallback:optimistic',
      severity: 'info',
      code: 'font-fallback',
      message: `Optimistic AI VF didn't load, so text renders in ${fallback}. Put OptimisticAIVF.ttf in assets/fonts/optimistic/ for launch renders.`,
    });
  }
  if (loaded(FONT_FAMILIES.notoSansJp) === false && usesCJK(ctx)) {
    add(ctx, {
      id: `font-fallback:noto-sans-jp:${ctx.locale}`,
      severity: 'warning',
      code: 'font-fallback',
      locale: ctx.locale,
      message: `Noto Sans JP didn't load, so ${ctx.locale} CJK glyphs fall back to a system font that differs between machines.`,
    });
  }
}

function usesCJK(ctx: Ctx): boolean {
  if (isCJKLocale(ctx.locale)) return true;
  for (const { conversationId } of conversationRefs(ctx)) {
    for (const line of resolveLines(ctx.project, conversationId, ctx.locale, 0, 0)) {
      if (scriptStats(line.text).cjk > 0) return true;
    }
  }
  return false;
}

function checkLocaleText(ctx: Ctx): void {
  const { project, locale } = ctx;
  if (locale === project.defaultLocale) return;
  const overrides = project.locales[locale];
  const seenLines = new Set<string>();
  const seenParticipants = new Set<string>();

  for (const { beat, conversationId, frame } of conversationRefs(ctx)) {
    const conversation = findConversation(project, conversationId);
    if (!conversation) continue;
    for (const line of conversation.lines) {
      if (seenLines.has(line.id)) continue;
      seenLines.add(line.id);
      if (filled(overrides?.text[line.id]) || !line.text.trim()) continue;
      add(ctx, {
        id: `locale-missing-text:${line.id}:${locale}`,
        severity: 'warning',
        code: 'locale-missing-text',
        beatId: beat.id,
        lineId: line.id,
        locale,
        frame,
        message: `${snippet(line.text)} has no ${locale} text, so it renders in ${project.defaultLocale}.`,
      });
    }
    for (const participant of conversationParticipants(project, conversation.id)) {
      if (seenParticipants.has(participant.id)) continue;
      seenParticipants.add(participant.id);
      if (!participant.ownerLabel.trim() || filled(overrides?.participants[participant.id]?.ownerLabel)) continue;
      add(ctx, {
        id: `locale-missing-text:participant:${participant.id}:${locale}`,
        severity: 'info',
        code: 'locale-missing-text',
        beatId: beat.id,
        locale,
        frame,
        message: `${participant.displayName}'s owner label “${participant.ownerLabel}” has no ${locale} translation.`,
      });
    }
  }

  for (const { beat, start } of ctx.timeline.beats) {
    if (beat.type !== 'card') continue;
    const baseHeadline = getCardHeadline(beat, ctx.format.id);
    if (!baseHeadline.replaceAll('{{wordmark}}', '').trim() || filled(overrides?.strings[`card:${beat.id}`])) continue;
    add(ctx, {
      id: `locale-missing-text:card:${beat.id}:${locale}`,
      severity: 'warning',
      code: 'locale-missing-text',
      beatId: beat.id,
      locale,
      frame: start,
      message: `Card ${snippet(baseHeadline)} in ${beatName(beat)} has no ${locale} text, so it renders in ${project.defaultLocale}.`,
    });
  }
}

// ---------- helpers ----------

function add(ctx: Ctx, warning: Warning): void {
  if (!ctx.warnings.has(warning.id)) ctx.warnings.set(warning.id, warning);
}

// One malformed beat or asset must not hide every other warning.
function guard(check: () => void): void {
  try {
    check();
  } catch {
    // skip this check
  }
}

function findConversation(project: Project, id: string): Conversation | undefined {
  return project.conversations.find((c) => c.id === id);
}

function conversationParticipants(project: Project, conversationId: string): Participant[] {
  const conversation = findConversation(project, conversationId);
  if (!conversation) return [];
  const ids = new Set([...conversation.participants, ...conversation.lines.map((line) => line.speaker)]);
  return project.participants.filter((p) => ids.has(p.id));
}

/** Window in which screen state `index` is active, mirroring the Phone module: latest atFrame wins, ties go to the later entry. */
function stateWindow(states: readonly ScreenState[], index: number, beatDuration: Frame): { from: Frame; to: Frame } | undefined {
  const state = states[index];
  if (!state) return undefined;
  let to = beatDuration;
  for (let j = 0; j < states.length; j++) {
    const other = states[j];
    if (j === index || !other) continue;
    if (other.atFrame === state.atFrame && j > index) return undefined;
    if (other.atFrame > state.atFrame) to = Math.min(to, other.atFrame);
  }
  const from = Math.max(0, state.atFrame);
  return from < to ? { from, to } : undefined;
}

function frameRect(format: FormatSpec): Rect {
  return { x: 0, y: 0, width: format.width, height: format.height };
}

function overlaps(a: Rect, b: Rect): boolean {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > OVERLAP_TOLERANCE_PX && height > OVERLAP_TOLERANCE_PX;
}

function filterOverflow(sides: Overflow): Overflow | undefined {
  return SIDES.some((side) => sides[side] > EDGE_TOLERANCE_PX) ? sides : undefined;
}

function overflow(inner: Rect, outer: Rect): Overflow | undefined {
  const sides: Overflow = {
    top: outer.y - inner.y,
    right: inner.x + inner.width - (outer.x + outer.width),
    bottom: inner.y + inner.height - (outer.y + outer.height),
    left: outer.x - inner.x,
  };
  return filterOverflow(sides);
}

function describeOverflow(sides: Overflow, noun: string): string {
  return SIDES.filter((side) => sides[side] > EDGE_TOLERANCE_PX)
    .map((side) => `${side} ${noun} by ${Math.round(sides[side])} px`)
    .join(' and ');
}

function filled(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== '';
}

function beatName(beat: Beat): string {
  return `“${beat.label?.trim() || beat.id}”`;
}

function snippet(text: string, max = 36): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim());
  return `“${chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('')}”`;
}

function seconds(ctx: Ctx, frames: Frame): string {
  return `${(frames / ctx.fps).toFixed(1)} s`;
}

function duration(ctx: Ctx, frames: Frame): string {
  return `${seconds(ctx, frames)} (${frames} f)`;
}

function formatFps(fps: number): string {
  return Number.isInteger(fps) ? String(fps) : fps.toFixed(3).replace(/0+$/, '');
}
