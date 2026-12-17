import type { Asset, Beat, CardBeat, DeviceOverlay, FormatId, Frame, LineEyebrow, Locale, Participant, PhoneBeat, Point, Project, SceneBeat } from './schema';

/** Absolute [start, end) span of one beat; `index` is the beat's position in project.beats. */
export interface ResolvedBeat { beat: Beat; index: number; start: Frame; end: Frame }
/** Absolute [start, end) span of one device overlay; `index` is the overlay's position in project.deviceOverlays. */
export interface ResolvedDeviceOverlay { overlay: DeviceOverlay; index: number; start: Frame; end: Frame }
export interface Timeline { fps: number; durationFrames: Frame; beats: ResolvedBeat[]; deviceOverlays: ResolvedDeviceOverlay[] }

export function buildTimeline(project: Project, opts?: { beatIds?: string[] }): Timeline {
  const ids = opts?.beatIds ? new Set(opts.beatIds) : undefined;
  const beats: ResolvedBeat[] = [];
  let start = 0;
  project.beats.forEach((beat, index) => {
    const included = ids ? ids.has(beat.id) : beat.enabled !== false;
    if (!included) return;
    const end = start + Math.max(0, Math.round(beat.durationFrames));
    beats.push({ beat, index, start, end });
    start = end;
  });

  const deviceOverlays: ResolvedDeviceOverlay[] = [];
  let durationFrames = start;
  if (!ids) {
    (project.deviceOverlays ?? []).forEach((overlay, index) => {
      if (overlay.enabled === false) return;
      const ovStart = Math.max(0, Math.round(overlay.startFrame));
      const ovEnd = ovStart + Math.max(0, Math.round(overlay.durationFrames));
      deviceOverlays.push({ overlay, index, start: ovStart, end: ovEnd });
      if (ovEnd > durationFrames) durationFrames = ovEnd;
    });
  }

  return { fps: project.fps, durationFrames, beats, deviceOverlays };
}

export function beatAt(tl: Timeline, frame: Frame): ResolvedBeat | undefined {
  return tl.beats.find((b) => frame >= b.start && frame < b.end);
}

/** Enabled device overlays active at global `frame` (half-open [start, end) span). */
export function activeDeviceOverlays(project: Project, frame: Frame): DeviceOverlay[] {
  return (project.deviceOverlays ?? []).filter((overlay) => {
    if (overlay.enabled === false) return false;
    const start = Math.max(0, Math.round(overlay.startFrame));
    const end = start + Math.max(0, Math.round(overlay.durationFrames));
    return frame >= start && frame < end;
  });
}

/** Resolved device overlays active at global `frame` on `tl`. */
export function deviceOverlaysAt(tl: Timeline, frame: Frame): ResolvedDeviceOverlay[] {
  return (tl.deviceOverlays ?? []).filter((o) => frame >= o.start && frame < o.end);
}

/** Views a DeviceOverlay as a transparent-background PhoneBeat so all device/screen utilities can reuse it directly. */
export function deviceOverlayAsPhoneBeat(overlay: DeviceOverlay): PhoneBeat {
  return {
    id: overlay.id,
    label: overlay.label,
    durationFrames: overlay.durationFrames,
    enabled: overlay.enabled,
    type: 'phone',
    device: overlay.device,
    entrance: overlay.entrance,
    exit: overlay.exit,
    punchIn: overlay.punchIn,
    poses: overlay.poses,
    poseInterpolation: overlay.poseInterpolation,
    layout: overlay.layout,
    screen: overlay.screen,
    screenStartFrame: overlay.screenStartFrame,
    background: { kind: 'transparent' },
    contactShadow: overlay.contactShadow,
    owner: overlay.owner,
  };
}

export interface ResolvedLine {
  id: string; index: number; speaker: Participant; // speaker with locale overrides applied
  text: string; // locale text, falls back to base
  inFrame: Frame; outFrame: Frame; // offset applied; locale timing applied; outFrame defaults to beatDuration
  timestamp?: string; typing: boolean; showAvatar?: boolean; eyebrow?: LineEyebrow; positions?: Partial<Record<FormatId, Point>>;
}

function nonEmpty(value: string | undefined): value is string {
  return value !== undefined && value !== '';
}

export function resolveLines(project: Project, conversationId: string, locale: Locale, offset: Frame, beatDuration: Frame): ResolvedLine[] {
  const conversation = project.conversations.find((c) => c.id === conversationId);
  if (!conversation) return [];
  const overrides = project.locales[locale];
  return conversation.lines.map((line, index) => {
    const retime = overrides?.timing[line.id];
    const inFrame = (retime ? retime.inFrame : line.inFrame) + offset;
    const out = retime ? retime.outFrame : line.outFrame;
    const localized = overrides?.text[line.id];
    const eyebrowText = line.eyebrow ? overrides?.strings[`eyebrow:${line.id}`] : undefined;
    const eyebrow = line.eyebrow
      ? nonEmpty(eyebrowText)
        ? {
            ...line.eyebrow,
            text: eyebrowText,
            highlight: overrides?.strings['eyebrow:' + line.id + ':highlight'] ?? line.eyebrow.highlight,
            initial: overrides?.strings['eyebrow:' + line.id + ':initial'] ?? line.eyebrow.initial,
          }
        : line.eyebrow
      : undefined;
    return {
      id: line.id,
      index,
      speaker: resolveParticipant(project, line.speaker, locale),
      text: nonEmpty(localized) ? localized : line.text,
      inFrame,
      outFrame: out === undefined ? beatDuration : out + offset,
      timestamp: overrides?.strings['timestamp:' + line.id] ?? line.timestamp,
      typing: line.typing ?? false,
      showAvatar: line.showAvatar,
      eyebrow,
      positions: line.positions,
    };
  });
}

/** Participant with locale overrides; unknown ids resolve to a neutral stand-in instead of throwing. */
export function resolveParticipant(project: Project, id: string, locale: Locale): Participant {
  const base: Participant = project.participants.find((p) => p.id === id) ?? {
    id,
    kind: 'agent',
    displayName: id,
    ownerLabel: '',
    color: { bubbleFill: '#EEEFF1', bubbleText: '#1C1C1E', label: '#5B5F66' },
    sceneAnchors: {},
  };
  const override = project.locales[locale]?.participants[id];
  if (!override) return base;
  return {
    ...base,
    displayName: nonEmpty(override.displayName) ? override.displayName : base.displayName,
    ownerLabel: nonEmpty(override.ownerLabel) ? override.ownerLabel : base.ownerLabel,
  };
}

export function localizedString(project: Project, locale: Locale, key: string, fallback: string): string {
  const value = project.locales[locale]?.strings[key];
  return nonEmpty(value) ? value : fallback;
}

export function getAsset(project: Project, id: string | undefined): Asset | undefined {
  if (!id) return undefined;
  return project.assets.find((a) => a.id === id);
}

/** The plate a scene shows in `locale` and its trim: the locale's overrides, else the beat's own. */
export function resolveScenePlate(beat: SceneBeat, locale: Locale): { assetId: string | undefined; trimInFrame: Frame } {
  return {
    assetId: beat.localePlates?.[locale] ?? beat.plate,
    trimInFrame: beat.localePlateTrims?.[locale] ?? beat.plateTrimInFrame ?? 0,
  };
}

/** The plate a card shows in `locale` and its trim: the locale's overrides, else the beat's own. */
export function resolveCardPlate(beat: CardBeat, locale: Locale): { assetId: string | undefined; trimInFrame: Frame } {
  return {
    assetId: beat.localePlates?.[locale] ?? beat.plate,
    trimInFrame: beat.localePlateTrims?.[locale] ?? beat.plateTrimInFrame ?? 0,
  };
}

/** Optional second inline plate (`{{plate2}}`) and its trim on a CardBeat. */
export function resolveCardSecondaryPlate(beat: CardBeat): { assetId: string | undefined; trimInFrame: Frame } {
  return {
    assetId: beat.secondaryPlate,
    trimInFrame: beat.secondaryPlateTrimInFrame ?? 0,
  };
}

/** Base-locale headline actually rendered for `formatId` (per-format override when present, else `beat.text`). */
export function getCardHeadline(beat: Pick<CardBeat, 'text' | 'headlinesByFormat'>, formatId: FormatId): string {
  return beat.headlinesByFormat?.[formatId] ?? beat.text;
}

/** Headline copy that is nothing but the `{{wordmark}}` token. */
export function isLoneWordmarkText(text: string): boolean {
  return text.trim() === '{{wordmark}}';
}

/** A card whose only content is its wordmark in every format (e.g. the closing animated Muse wordmark reveal). */
export function isWordmarkRevealCard(beat: CardBeat): boolean {
  if (!beat.wordmark || !isLoneWordmarkText(beat.text)) return false;
  return Object.values(beat.headlinesByFormat ?? {}).every((text) => text === undefined || isLoneWordmarkText(text));
}

export function secondsToFrames(seconds: number, fps: number): Frame {
  return Math.round(seconds * fps);
}

export function framesToSeconds(frames: Frame, fps: number): number {
  return frames / fps;
}

/** 'MM:SS:FF'; negative frames get a leading '-'. */
export function formatTimecode(frame: Frame, fps: number): string {
  const sign = frame < 0 ? '-' : '';
  const f = Math.floor(Math.abs(frame));
  const rate = Math.max(1, Math.round(fps));
  const totalSeconds = Math.floor(f / rate);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${sign}${pad(Math.floor(totalSeconds / 60))}:${pad(totalSeconds % 60)}:${pad(f % rate)}`;
}
