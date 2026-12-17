import { layerVisibility, type LayerId, type LayerVisibility } from '../../src/engine/contracts';
import { BUBBLE_EXIT_FRAMES, BUBBLE_REVEAL_FRAMES, ROW_REVEAL_FRAMES, deviceAspect, getPhoneRest } from '../../src/engine/defaults';
import { clamp, resolveEasing } from '../../src/engine/easing';
import type { FormatSpec } from '../../src/engine/formats';
import type { Beat, CardBeat, CardReveal, Frame, Locale, Phone3DKeyframePose, PhoneBeat, PhoneMove, Project, SceneBeat, ScreenState } from '../../src/engine/schema';
import { deviceOverlayAsPhoneBeat, deviceOverlaysAt, resolveLines, type ResolvedBeat, type Timeline } from '../../src/engine/timeline';
import { cardCycleWindows, cardRevealFrames, cardRevealStartFrame } from '../../src/compositions/beats/CardBeat';
import { matchFrames, phonePunchIn, punchInHasEffect, punchInMode } from '../../src/compositions/device/motion';
import { evaluateKeyframePoses, type ResolvedKeyframeState } from '../../src/compositions/device3d/motion3d';
import { resolveTurn } from '../../src/compositions/device3d/specs';
import { lineVisibleFrom } from '../../src/compositions/layout/bubbleLayout';
import { spaceBuildEndFrame } from '../../src/compositions/space/animation';
import { DEFAULT_SPACE } from '../../src/compositions/space/spaces';
import { footerStartFrame, scrollFrames, typingStartFrame } from '../../src/compositions/thread/animation';
import { chatMotionSpans } from '../../src/compositions/thread/museChat/timeline';
import { effectiveTransitionDurations, opticalRadialRatio, sampleBeatTransition } from '../../src/compositions/transitions/lensWarp';

export interface MotionBlurSettings {
  enabled: boolean;
  /** Sub-frame samples per blurred frame; odd so one sample sits exactly on the frame. */
  samples: number;
  /** Shutter angle in degrees: 180 exposes half of each frame interval, like a 24 fps cinema camera. */
  shutterAngle: number;
}

export const DEFAULT_MOTION_BLUR: MotionBlurSettings = { enabled: true, samples: 7, shutterAngle: 180 };
export const MIN_SHUTTER_SAMPLES = 3;
export const MAX_SHUTTER_SAMPLES = 15;
/**
 * Neighbouring sub-frames stay at most this far apart on screen. A phone entrance moves up to ~200 px per frame, where
 * a fixed 7 samples would show as separate copies, so fast phone moves get extra samples (up to MAX_ADAPTIVE_SAMPLES).
 */
export const MAX_SUBFRAME_STEP_PX = 3;
export const MAX_ADAPTIVE_SAMPLES = 63;
/** Sub-frames stop this far short of a beat's (or screen state's) end, so they never sample the next shot. */
export const CUT_EPSILON = 1e-4;
/** Extra frames treated as moving on each side of every motion span, in case a component eases a frame early or late. */
const SPAN_MARGIN = 1;

/** Validates and fills a job's motion blur request (omitted → on, 7 samples, 180°). Throws user-facing errors. */
export function resolveMotionBlur(input?: { enabled?: boolean; samples?: number; shutterAngle?: number }): MotionBlurSettings {
  const samples = input?.samples ?? DEFAULT_MOTION_BLUR.samples;
  const shutterAngle = input?.shutterAngle ?? DEFAULT_MOTION_BLUR.shutterAngle;
  if (!Number.isInteger(samples) || samples < MIN_SHUTTER_SAMPLES || samples > MAX_SHUTTER_SAMPLES || samples % 2 === 0) {
    throw new Error(`Shutter samples must be an odd whole number from ${MIN_SHUTTER_SAMPLES} to ${MAX_SHUTTER_SAMPLES} (got ${samples}).`);
  }
  if (!Number.isFinite(shutterAngle) || shutterAngle < 0 || shutterAngle > 360) {
    throw new Error(`Shutter angle must be between 0 and 360 degrees (got ${shutterAngle}).`);
  }
  // A closed shutter can't blur.
  return { enabled: (input?.enabled ?? DEFAULT_MOTION_BLUR.enabled) && shutterAngle > 0, samples, shutterAngle };
}

/** Continuous timeline time [from, to] (absolute frames) during which something drawn in a layer moves. */
export interface MotionSpan {
  beatId: string;
  reason: string;
  from: number;
  to: number;
}

type Span = [from: number, to: number, reason: string];

function moveSpan(move: PhoneMove | undefined, reason: string): Span[] {
  if (!move || move.direction === 'none' || move.durationFrames <= 0) return [];
  return [[move.startFrame, move.startFrame + move.durationFrames, reason]];
}

/**
 * A zoom punch-in moves over [startFrame, startFrame + durationFrames]; a match one over its ramp into the cut at
 * startFrame and its ease after it (punchInCut keeps sub-frames on one side of that cut). Both then hold.
 */
function punchInSpans(beat: PhoneBeat): Span[] {
  const punch = beat.punchIn;
  if (!punch || !punchInHasEffect(punch)) return [];
  switch (punchInMode(punch)) {
    case 'cut':
      return [];
    case 'zoom':
      return [[punch.startFrame, punch.startFrame + punch.durationFrames, 'phone punch-in']];
    case 'match': {
      const { ramp, ease } = matchFrames(punch);
      // Cap long super-ease back-half tails so we 7-sample the fast ramp + arrival while keeping slow creep frames crisp & fast.
      const blurEase = Math.min(ease, Math.max(16, Math.round(ramp * 2.2)));
      return ramp > 0 ? [[punch.startFrame - ramp, punch.startFrame + blurEase, 'phone match punch-in']] : [];
    }
  }
}

/** Beat-relative frame where a cut or match punch-in hard-cuts to a closer framing, when that's inside the beat. */
export function punchInCut(beat: PhoneBeat): Frame | null {
  const punch = beat.punchIn;
  if (!punch || !punchInHasEffect(punch) || punchInMode(punch) === 'zoom') return null;
  return punch.startFrame > 0 && punch.startFrame < beat.durationFrames ? punch.startFrame : null;
}

/** Beat-relative frames where the phone screen hard-cuts to another state (every distinct atFrame inside the beat). */
export function screenCuts(states: readonly ScreenState[], beatDuration: Frame): number[] {
  return [...new Set(states.map((s) => s.atFrame))].filter((f) => f > 0 && f < beatDuration).sort((a, b) => a - b);
}

/** Beat-relative frames where a 3D keyframe pose hard-cuts (`durationFrames <= 0`) inside the beat. */
export function poseCuts(poses: readonly Phone3DKeyframePose[] | undefined, beatDuration: Frame): number[] {
  if (!poses || poses.length === 0) return [];
  return [...new Set(poses.filter((p) => p.durationFrames <= 0).map((p) => p.startFrame))]
    .filter((f) => f > 0 && f < beatDuration)
    .sort((a, b) => a - b);
}

function poseSpans(beat: PhoneBeat): Span[] {
  const spans: Span[] = [];
  for (const pose of beat.poses ?? []) {
    if (pose.durationFrames > 0) {
      spans.push([pose.startFrame, pose.startFrame + pose.durationFrames, 'phone pose']);
    }
  }
  return spans;
}

function stateWindow(states: readonly ScreenState[], index: number, beatDuration: Frame): [number, number] | undefined {
  const state = states[index];
  if (!state) return undefined;
  // Mirrors activeScreenIndex: the latest atFrame wins and ties go to the later entry.
  if (states.some((other, j) => j > index && other.atFrame === state.atFrame)) return undefined;
  const later = states.filter((other) => other.atFrame > state.atFrame).map((other) => other.atFrame);
  const end = Math.min(beatDuration, ...later);
  const start = Math.max(0, state.atFrame);
  return start < end ? [start, end] : undefined;
}

function clip(spans: Span[], window: [number, number]): Span[] {
  return spans
    .map(([from, to, reason]): Span => [Math.max(from, window[0]), Math.min(to, window[1]), reason])
    .filter(([from, to]) => to >= from);
}

/**
 * Thread motion on the beat clock. History sheet: typing dots, row/body reveals, scroll segments, and the footer.
 * Muse chat: typing in the composer (paced by the state's typeSeconds / sendPauseSeconds), the keyboard slide when
 * the state shows the keyboard, then each message reveal.
 */
function threadSpans(project: Project, beat: PhoneBeat, state: Extract<ScreenState, { kind: 'thread' }>, locale: Locale, fps: number): Span[] {
  const zero = beat.screenStartFrame + (state.conversationStart ?? 0);
  const lines = resolveLines(project, state.conversation, locale, 0, Number.MAX_SAFE_INTEGER);
  if (state.template === 'museChat') {
    const chat = lines.map((l) => ({ inFrame: l.inFrame, typing: l.typing, kind: l.speaker.kind }));
    const timing = { typeSeconds: state.typeSeconds, sendPauseSeconds: state.sendPauseSeconds, keyboard: state.showKeyboard ?? false };
    return chatMotionSpans(chat, fps, timing).map(([from, to, reason]): Span => [zero + from, zero + to, reason]);
  }
  const scroll = scrollFrames(fps);
  const spans: Span[] = [];
  for (const line of lines) {
    const rowStart = typingStartFrame(line) ?? line.inFrame;
    spans.push([zero + rowStart, zero + line.inFrame + ROW_REVEAL_FRAMES - 1, 'thread row reveal']);
    spans.push([zero + rowStart, zero + rowStart + scroll - 1, 'thread scroll']);
    spans.push([zero + line.inFrame, zero + line.inFrame + scroll - 1, 'thread scroll']);
  }
  if (lines.length) {
    const footer = zero + footerStartFrame(lines);
    spans.push([footer, footer + Math.max(ROW_REVEAL_FRAMES, scroll) - 1, 'thread footer']);
  }
  return spans;
}

function phoneSpans(project: Project, beat: PhoneBeat, locale: Locale, fps: number): Span[] {
  const spans: Span[] = [
    ...moveSpan(beat.entrance, 'phone entrance'),
    ...moveSpan(beat.exit, 'phone exit'),
    ...punchInSpans(beat),
    ...poseSpans(beat),
  ];
  // The 3D phone's asymptotic hold drift only moves fast enough for motion blur during its initial ~15-frame glide
  // after settle (angular velocity drops below ~0.12°/frame on the slow tail, so skipping tail 7-sampling keeps renders crisp & fast).
  if (beat.device.kind === 'webgl3d' && (beat.device.turn?.holdFloatDeg ?? 0) > 0) {
    const settle = beat.entrance.direction === 'none' ? 0 : beat.entrance.startFrame + beat.entrance.durationFrames;
    const holdEnd = beat.exit && beat.exit.direction !== 'none' ? beat.exit.startFrame : beat.durationFrames;
    const blurCap = Math.max(1, Math.round(fps * 0.65));
    spans.push([settle, Math.min(Math.max(settle, holdEnd), settle + blurCap), 'phone hold float']);
  }
  beat.screen.forEach((state, index) => {
    const window = stateWindow(beat.screen, index, beat.durationFrames);
    if (!window) return;
    switch (state.kind) {
      case 'thread':
        spans.push(...clip(threadSpans(project, beat, state, locale, fps), window));
        break;
      case 'space': {
        if (state.animate === false) break;
        const zero = beat.screenStartFrame + (state.buildStart ?? 0);
        const buildEnd = spaceBuildEndFrame(state.space ?? DEFAULT_SPACE, fps, { flow: state.flow });
        spans.push(...clip([[zero, zero + buildEnd, 'space build']], window));
        break;
      }
      // Recordings are footage: every sub-frame of a frame shows the same source frame, so they never need samples.
      case 'video':
      case 'image':
      case 'placeholder':
        break;
      default: {
        const unhandled: never = state;
        throw new Error(`Unknown screen state: ${JSON.stringify(unhandled)}`);
      }
    }
  });
  return spans;
}

function sceneSpans(project: Project, beat: SceneBeat, locale: Locale): Span[] {
  const spans: Span[] = [];
  for (const line of resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames)) {
    // From the first typing dot (or the pop-in) until the text has fully risen in.
    spans.push([lineVisibleFrom(line), line.inFrame + BUBBLE_REVEAL_FRAMES - 1, 'bubble reveal']);
    if (line.outFrame < beat.durationFrames) spans.push([line.outFrame - BUBBLE_EXIT_FRAMES, line.outFrame, 'bubble exit']);
  }
  return spans;
}

function cardSpans(beat: CardBeat, fps: number): Span[] {
  const spans: Span[] = [];
  const reveal: CardReveal = beat.reveal ?? 'words';
  const dur = cardRevealFrames(beat, fps);
  const revealStart = cardRevealStartFrame(beat);
  switch (reveal) {
    case 'words':
    case 'fade':
      if (dur > 0) spans.push([revealStart, revealStart + dur, 'card fade-in']);
      break;
    case 'staccato':
    case 'none':
      // Hard-cut staccato pop-ins and instant reveals must stay razor-sharp (never shutter-averaged into a fade).
      break;
    default: {
      const unhandled: never = reveal;
      throw new Error(`Unhandled CardReveal: ${String(unhandled)}`);
    }
  }
  for (const w of cardCycleWindows(beat, fps)) {
    if (w.to > w.from && w.from < beat.durationFrames) {
      spans.push([w.from, w.to, 'card cycle']);
    }
  }
  if (beat.fadeOut && beat.fadeOut.durationFrames > 0 && beat.fadeOut.startFrame < beat.durationFrames) {
    spans.push([beat.fadeOut.startFrame, beat.fadeOut.startFrame + beat.fadeOut.durationFrames, 'card fade-out']);
  }
  return spans;
}

function cardPhoneAsBeat(beat: CardBeat): PhoneBeat | undefined {
  const phone = beat.phone;
  if (!phone) return undefined;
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

function transitionSpans(beat: Beat): Span[] {
  const { inDur, outDur } = effectiveTransitionDurations(beat, beat.durationFrames);
  const spans: Span[] = [];
  if (inDur > 0) spans.push([0, inDur, 'beat transition in']);
  if (outDur > 0) spans.push([beat.durationFrames - outDur, beat.durationFrames, 'beat transition out']);
  return spans;
}

function beatVisibleInLayer(beat: Beat, draws: LayerVisibility): boolean {
  switch (beat.type) {
    case 'phone':
      return draws.phone || draws.background;
    case 'scene':
      return draws.bubbles || draws.background;
    case 'card':
      return draws.background || (draws.phone && Boolean(beat.phone));
    default: {
      const unhandled: never = beat;
      throw new Error(`Unknown beat type: ${JSON.stringify(unhandled)}`);
    }
  }
}

/** Every span of motion the layer draws, per beat, on the absolute timeline. Plates and recordings are footage and excluded. */
export function motionSpans(project: Project, timeline: Timeline, layer: LayerId, locale: Locale): MotionSpan[] {
  const draws = layerVisibility(layer);
  const spans: MotionSpan[] = [];
  for (const rb of timeline.beats) {
    const { beat } = rb;
    let local: Span[] = [];
    switch (beat.type) {
      case 'phone':
        if (draws.phone) local = phoneSpans(project, beat, locale, timeline.fps);
        break;
      case 'scene':
        if (draws.bubbles) local = sceneSpans(project, beat, locale);
        break;
      case 'card': {
        const cardLocal: Span[] = [];
        if (draws.background) cardLocal.push(...cardSpans(beat, timeline.fps));
        const phoneBeat = draws.phone ? cardPhoneAsBeat(beat) : undefined;
        if (phoneBeat) cardLocal.push(...phoneSpans(project, phoneBeat, locale, timeline.fps));
        local = cardLocal;
        break;
      }
      default: {
        const unhandled: never = beat;
        throw new Error(`Unknown beat type: ${JSON.stringify(unhandled)}`);
      }
    }
    if (beatVisibleInLayer(beat, draws)) {
      local = [...local, ...transitionSpans(beat)];
    }
    for (const [from, to, reason] of local) {
      const clipped = clip([[from, to, reason]], [0, beat.durationFrames]);
      for (const [a, b] of clipped) spans.push({ beatId: beat.id, reason, from: rb.start + a, to: rb.start + b });
    }
  }
  if (draws.phone) {
    for (const ro of timeline.deviceOverlays ?? []) {
      const phoneBeat = deviceOverlayAsPhoneBeat(ro.overlay);
      const local = phoneSpans(project, phoneBeat, locale, timeline.fps);
      for (const [from, to, reason] of local) {
        const clipped = clip([[from, to, reason]], [0, phoneBeat.durationFrames]);
        for (const [a, b] of clipped) spans.push({ beatId: ro.overlay.id, reason, from: ro.start + a, to: ro.start + b });
      }
    }
  }
  return spans;
}

function beatOf(timeline: Timeline, frame: Frame): ResolvedBeat | undefined {
  return timeline.beats.find((rb) => frame >= rb.start && frame < rb.end);
}

function spanRange(timeline: Timeline, id: string): { start: Frame; end: Frame } | undefined {
  const rb = timeline.beats.find((b) => b.beat.id === id);
  if (rb) return rb;
  return (timeline.deviceOverlays ?? []).find((o) => o.overlay.id === id);
}

/**
 * Integer frames whose shutter interval touches a motion span (plus SPAN_MARGIN), limited to `frames` and to the
 * span's own beat or device overlay, since motion can't carry across a cut. Every other frame is captured once.
 */
export function movingFrames(timeline: Timeline, spans: readonly MotionSpan[], frames: readonly Frame[], settings: MotionBlurSettings): Set<Frame> {
  const moving = new Set<Frame>();
  if (!settings.enabled) return moving;
  const wanted = new Set(frames);
  const half = settings.shutterAngle / 360 / 2;
  for (const span of spans) {
    const range = spanRange(timeline, span.beatId);
    if (!range) continue;
    const first = Math.max(range.start, Math.ceil(span.from - half - SPAN_MARGIN));
    const last = Math.min(range.end - 1, Math.floor(span.to + half + SPAN_MARGIN));
    for (let f = first; f <= last; f++) if (wanted.has(f)) moving.add(f);
  }
  return moving;
}

/**
 * Where a frame's sub-frames may sample: its beat, and within a phone beat or device overlay its mount/unmount edges,
 * its screen state, and its side of a cut or match punch-in, minus CUT_EPSILON at the end. Hard cuts stay clean.
 */
export function shutterBounds(timeline: Timeline, frame: Frame, layer: LayerId): [number, number] {
  const rb = beatOf(timeline, frame);
  const drawsPhone = layerVisibility(layer).phone;
  const activeOverlays = drawsPhone ? deviceOverlaysAt(timeline, frame) : [];
  if (!rb && activeOverlays.length === 0) return [frame, frame];

  let min = rb ? rb.start : Math.max(...activeOverlays.map((o) => o.start));
  let max = (rb ? rb.end : Math.min(...activeOverlays.map((o) => o.end))) - CUT_EPSILON;

  const clampPhoneCuts = (phoneBeat: PhoneBeat, clipStart: Frame) => {
    const local = frame - clipStart;
    const punchCut = punchInCut(phoneBeat);
    const cuts = [
      ...screenCuts(phoneBeat.screen, phoneBeat.durationFrames),
      ...poseCuts(phoneBeat.poses, phoneBeat.durationFrames),
      ...(punchCut === null ? [] : [punchCut]),
    ].sort((a, b) => a - b);
    const before = cuts.filter((c) => c <= local);
    const after = cuts.filter((c) => c > local);
    if (before.length) min = Math.max(min, clipStart + before[before.length - 1]!);
    if (after.length) max = Math.min(max, clipStart + after[0]! - CUT_EPSILON);
  };

  if (rb && drawsPhone) {
    const phoneBeat = rb.beat.type === 'phone' ? rb.beat : rb.beat.type === 'card' ? cardPhoneAsBeat(rb.beat) : undefined;
    if (phoneBeat) clampPhoneCuts(phoneBeat, rb.start);
  }

  if (drawsPhone) {
    for (const ro of timeline.deviceOverlays ?? []) {
      if (ro.end <= ro.start) continue;
      if (ro.start <= frame) min = Math.max(min, ro.start);
      else max = Math.min(max, ro.start - CUT_EPSILON);

      if (ro.end <= frame) min = Math.max(min, ro.end);
      else max = Math.min(max, ro.end - CUT_EPSILON);

      if (frame >= ro.start && frame < ro.end) {
        clampPhoneCuts(deviceOverlayAsPhoneBeat(ro.overlay), ro.start);
      }
    }
  }

  return min <= max ? [min, max] : [frame, frame];
}

/** On-screen distance (px) a phone move covers between off-screen and rest, from the beat's rest layout. */
function moveDistancePx(project: Project, beat: PhoneBeat, move: PhoneMove, format: FormatSpec): number {
  const rest = getPhoneRest(beat, format);
  const halfHeight = rest.height / 2;
  const halfWidth = (rest.height * deviceAspect(project, beat)) / 2;
  switch (move.direction) {
    case 'bottom':
      return format.height - (rest.cy - halfHeight);
    case 'top':
      return rest.cy + halfHeight;
    case 'left':
      return rest.cx + halfWidth;
    case 'right':
      return format.width - (rest.cx - halfWidth);
    case 'none':
      return 0;
    default: {
      const unhandled: never = move.direction;
      throw new Error(`Unknown phone move direction: ${String(unhandled)}`);
    }
  }
}

/** Eased 0..1 progress of a move at beat time t; exits play the curve backwards, as the phone does. */
function moveProgress(move: PhoneMove, t: number, exit: boolean): number {
  const linear = move.durationFrames <= 0 ? (t >= move.startFrame ? 1 : 0) : clamp((t - move.startFrame) / move.durationFrames, 0, 1);
  const ease = resolveEasing(move.easing);
  return exit ? 1 - ease(1 - linear) : ease(linear);
}

/**
 * Edge travel (px) of the punch-in zoom between beat times t0 and t1: how far the farthest-moving phone edge goes.
 * A cut's jump isn't travel; only the zoom on either side of it counts.
 */
function punchInTravelPx(project: Project, beat: PhoneBeat, format: FormatSpec, t0: number, t1: number): number {
  if (!beat.punchIn || !punchInHasEffect(beat.punchIn, format.id)) return 0;
  const height = getPhoneRest(beat, format).height;
  const rest = { x: 0, y: 0, width: height * deviceAspect(project, beat), height };
  // Left, right, top, and bottom edges relative to the resting center.
  const edges = (t: number) => {
    const p = phonePunchIn(beat, t, rest, format.id);
    const halfWidth = (rest.width * p.scale) / 2;
    const halfHeight = (rest.height * p.scale) / 2;
    return [p.offsetX - halfWidth, p.offsetX + halfWidth, p.offsetY - halfHeight, p.offsetY + halfHeight];
  };
  const moved = (a: number, b: number) => {
    const from = edges(a);
    return Math.max(...edges(b).map((edge, i) => Math.abs(edge - from[i]!)));
  };
  const cut = punchInCut(beat);
  return cut !== null && t0 < cut && cut <= t1 ? moved(t0, cut - CUT_EPSILON) + moved(cut, t1) : moved(t0, t1);
}

function poseStepTravelPx(s0: ResolvedKeyframeState, s1: ResolvedKeyframeState, aspect: number): number {
  const hw0 = (s0.height * aspect) / 2;
  const hh0 = s0.height / 2;
  const hw1 = (s1.height * aspect) / 2;
  const hh1 = s1.height / 2;
  const dx = Math.max(Math.abs(s1.cx - hw1 - (s0.cx - hw0)), Math.abs(s1.cx + hw1 - (s0.cx + hw0)));
  const dy = Math.max(Math.abs(s1.cy - hh1 - (s0.cy - hh0)), Math.abs(s1.cy + hh1 - (s0.cy + hh0)));
  const translationAndScale = Math.hypot(dx, dy);
  const avgHw = (hw0 + hw1) / 2;
  const avgHh = (hh0 + hh1) / 2;
  const degToRad = Math.PI / 180;
  const rotation =
    avgHw * Math.abs(s1.yawDeg - s0.yawDeg) * degToRad +
    avgHh * Math.abs(s1.pitchDeg - s0.pitchDeg) * degToRad +
    Math.hypot(avgHw, avgHh) * Math.abs(s1.rollDeg - s0.rollDeg) * degToRad;
  return translationAndScale + rotation;
}

/**
 * Edge travel (px) from `Phone3DKeyframePose` translation, resize, orbital bow (`arcX`/`arcY`), and 3D rotation
 * across `[t0, t1]`. Instant hard-cut poses (`durationFrames <= 0`) are excluded as jump discontinuities.
 */
function poseTravelPx(project: Project, beat: PhoneBeat, format: FormatSpec, t0: number, t1: number): number {
  if (!beat.poses || beat.poses.length === 0 || t1 <= t0) return 0;
  const turn = resolveTurn(beat.device.kind === 'webgl3d' ? beat.device.turn : undefined);
  const aspect = deviceAspect(project, beat);
  const evalAt = (frame: number) =>
    evaluateKeyframePoses({
      beat,
      frame,
      format,
      wideYaw: turn.yawEndDeg,
      widePitch: turn.pitchEndDeg,
      wideRoll: turn.rollEndDeg,
    });

  const cuts = poseCuts(beat.poses, beat.durationFrames).filter((c) => t0 < c && c <= t1);
  const segments: [number, number][] = [];
  let cursor = t0;
  for (const cut of cuts) {
    const pre = cut - CUT_EPSILON;
    if (pre > cursor) segments.push([cursor, pre]);
    cursor = cut;
  }
  if (t1 > cursor) segments.push([cursor, t1]);

  let total = 0;
  for (const [a, b] of segments) {
    const steps = Math.min(64, Math.max(2, Math.ceil((b - a) * 2)));
    let prev = evalAt(a);
    for (let i = 1; i <= steps; i++) {
      const next = evalAt(a + ((b - a) * i) / steps);
      total += poseStepTravelPx(prev, next, aspect);
      prev = next;
    }
  }
  return total;
}

/** How far (px) the phone's edges travel on screen between beat times t0 and t1: entrance, exit, punch-in, and 3D poses. */
export function phoneTravelPx(project: Project, beat: PhoneBeat, format: FormatSpec, t0: number, t1: number): number {
  const moves: [PhoneMove | undefined, boolean][] = [
    [beat.entrance, false],
    [beat.exit, true],
  ];
  let travel = punchInTravelPx(project, beat, format, t0, t1) + poseTravelPx(project, beat, format, t0, t1);
  for (const [move, exit] of moves) {
    if (!move || move.direction === 'none') continue;
    travel += moveDistancePx(project, beat, move, format) * Math.abs(moveProgress(move, t1, exit) - moveProgress(move, t0, exit));
  }
  return travel;
}

/** Representative pixel excursion (px) of a beat's active transition across [t0, t1], capturing both zoom and radial warp. */
function transitionTravelPx(beat: Beat, format: FormatSpec, t0: number, t1: number): number {
  const s0 = sampleBeatTransition(beat, t0, beat.durationFrames);
  const s1 = sampleBeatTransition(beat, t1, beat.durationFrames);
  if (!s0.active && !s1.active) return 0;
  const rSample = 0.85;
  const radiusPx = rSample * 0.5 * Math.hypot(format.width, format.height);
  const sc0 = s0.active ? s0.scale : 1;
  const sc1 = s1.active ? s1.scale : 1;
  const eff0 = s0.active ? s0.scale / opticalRadialRatio(rSample, s0.fovRad, s0.direction) : 1;
  const eff1 = s1.active ? s1.scale / opticalRadialRatio(rSample, s1.fovRad, s1.direction) : 1;
  const panPx = Math.abs((s1.active ? s1.offsetY : 0) - (s0.active ? s0.offsetY : 0)) * format.height;
  return radiusPx * Math.max(Math.abs(sc1 - sc0), Math.abs(eff1 - eff0)) + panPx;
}

/** The base count, raised (odd, at most MAX_ADAPTIVE_SAMPLES) until samples are no more than MAX_SUBFRAME_STEP_PX apart. */
export function adaptiveSampleCount(base: number, travelPx: number): number {
  const needed = Math.min(MAX_ADAPTIVE_SAMPLES, Math.ceil(travelPx / MAX_SUBFRAME_STEP_PX));
  const n = Math.max(base, needed);
  return n % 2 === 0 ? n + 1 : n;
}

/** Sub-frames for `frame`: adaptive while the phone flies in/out, zooms, or a beat executes a fast warp/velocity transition. */
export function samplesForFrame(
  project: Project,
  timeline: Timeline,
  frame: Frame,
  layer: LayerId,
  format: FormatSpec,
  settings: MotionBlurSettings,
  bounds: [number, number],
): number {
  const draws = layerVisibility(layer);
  const half = settings.shutterAngle / 360 / 2;
  const clampedStart = Math.max(bounds[0], frame - half);
  const clampedEnd = Math.min(bounds[1], frame + half);
  let maxTravel = 0;

  const rb = beatOf(timeline, frame);
  if (rb) {
    if (draws.phone) {
      const phoneBeat = rb.beat.type === 'phone' ? rb.beat : rb.beat.type === 'card' ? cardPhoneAsBeat(rb.beat) : undefined;
      if (phoneBeat) {
        maxTravel = Math.max(maxTravel, phoneTravelPx(project, phoneBeat, format, clampedStart - rb.start, clampedEnd - rb.start));
      }
    }
    if (beatVisibleInLayer(rb.beat, draws)) {
      maxTravel = Math.max(maxTravel, transitionTravelPx(rb.beat, format, clampedStart - rb.start, clampedEnd - rb.start));
    }
  }

  if (draws.phone) {
    for (const ro of deviceOverlaysAt(timeline, frame)) {
      const ovPhone = deviceOverlayAsPhoneBeat(ro.overlay);
      maxTravel = Math.max(maxTravel, phoneTravelPx(project, ovPhone, format, clampedStart - ro.start, clampedEnd - ro.start));
    }
  }

  return maxTravel > 0 ? adaptiveSampleCount(settings.samples, maxTravel) : settings.samples;
}

export interface ShutterSample {
  /** Timeline time (fractional frames) to render. */
  time: number;
  /** How many of the N samples landed on this time after clamping. */
  weight: number;
}

/**
 * N sub-frames spread evenly across a shutter of shutterAngle/360 frames centered on `frame`
 * (frame + ((i + 0.5) / N - 0.5) · shutter), clamped to `bounds`; samples clamped onto the same time merge into one
 * weighted sample.
 */
export function shutterSamples(frame: Frame, settings: Pick<MotionBlurSettings, 'samples' | 'shutterAngle'>, bounds: [number, number]): ShutterSample[] {
  const shutter = settings.shutterAngle / 360;
  const samples: ShutterSample[] = [];
  for (let i = 0; i < settings.samples; i++) {
    const raw = frame + ((i + 0.5) / settings.samples - 0.5) * shutter;
    const time = Math.round(Math.min(bounds[1], Math.max(bounds[0], raw)) * 1e6) / 1e6;
    const same = samples.find((s) => s.time === time);
    if (same) same.weight++;
    else samples.push({ time, weight: 1 });
  }
  return samples;
}
