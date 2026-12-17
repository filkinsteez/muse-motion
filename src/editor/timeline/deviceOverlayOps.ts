import { evaluateAndSortDeviceOverlays, evaluateKeyframePoses } from '../../compositions/device3d/motion3d';
import { DEFAULT_FINISH, resolveTurn } from '../../compositions/device3d/specs';
import { DUAL_FOCUS_SWAP_LAYOUTS, DUAL_SIDE_BY_SIDE_LAYOUTS, newId } from '../../engine/defaults';
import { getFormat, type FormatSpec } from '../../engine/formats';
import type {
  DeviceOverlay,
  FormatId,
  Phone3DFinish,
  Phone3DKeyframePose,
  PhoneBeat,
  PhoneRest,
  Project,
  ScreenState,
} from '../../engine/schema';
import { activeDeviceOverlays, beatAt, deviceOverlayAsPhoneBeat } from '../../engine/timeline';
import { getTimeline, resolvedBeat, resolvedDeviceOverlay, seek, setPlaying, update } from '../actions';
import { copyBeatStrings } from '../model/edit';
import { getState, setState, toast } from '../store';

export function deviceOverlayName(overlay: DeviceOverlay): string {
  return overlay.label?.trim() || 'Device overlay';
}

/** True when a keyframe pose represents an animated swap / depth-recession choreography step. */
export function isSwapPose(pose: Phone3DKeyframePose): boolean {
  return pose.durationFrames > 0 && (Math.abs(pose.arcX ?? 0) > 0.01 || pose.depth !== undefined);
}

export function editDeviceOverlay(overlayId: string, fn: (overlay: DeviceOverlay) => void, key?: string): void {
  update(
    (d) => {
      const o = d.deviceOverlays?.find((x) => x.id === overlayId);
      if (o) fn(o);
    },
    { key: key ? `device-overlay:${overlayId}:${key}` : undefined },
  );
}

export interface PackedDeviceOverlay {
  overlay: DeviceOverlay;
  lane: number;
}

/**
 * Auto-packs overlapping `deviceOverlays` into compact lanes (`0, 1, 2, ...`).
 * When no two overlays overlap in time, collapses cleanly onto a single lane (`laneCount: 1`)
 * so the timeline never wastes vertical height on empty lanes.
 */
export function packDeviceOverlayLanes(overlays: readonly DeviceOverlay[]): {
  items: PackedDeviceOverlay[];
  laneCount: number;
} {
  if (overlays.length === 0) return { items: [], laneCount: 1 };

  const spans = overlays.map((overlay, index) => {
    const start = Math.max(0, Math.round(overlay.startFrame));
    const end = start + Math.max(1, Math.round(overlay.durationFrames));
    return { overlay, index, start, end };
  });

  // Check if any pair overlaps at all; if not, keep everything on lane 0 (single "Device" lane).
  let anyOverlap = false;
  for (let i = 0; i < spans.length && !anyOverlap; i++) {
    for (let j = i + 1; j < spans.length; j++) {
      if (spans[i]!.start < spans[j]!.end && spans[j]!.start < spans[i]!.end) {
        anyOverlap = true;
        break;
      }
    }
  }
  if (!anyOverlap) {
    return {
      items: overlays.map((overlay) => ({ overlay, lane: 0 })),
      laneCount: 1,
    };
  }

  const ordered = spans
    .slice()
    .sort((a, b) => a.start - b.start || (a.overlay.lane ?? Number.MAX_SAFE_INTEGER) - (b.overlay.lane ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);

  const laneIntervals: Array<Array<{ start: number; end: number }>> = [];
  const rawLaneByIndex = new Map<number, number>();

  const fits = (laneIdx: number, start: number, end: number): boolean => {
    const list = laneIntervals[laneIdx];
    if (!list) return true;
    return !list.some((iv) => iv.start < end && start < iv.end);
  };

  for (const item of ordered) {
    const pref = item.overlay.lane;
    let chosen = -1;
    if (pref !== undefined && pref >= 0 && pref <= laneIntervals.length && fits(pref, item.start, item.end)) {
      chosen = pref;
    } else {
      for (let l = 0; l < laneIntervals.length; l++) {
        if (fits(l, item.start, item.end)) {
          chosen = l;
          break;
        }
      }
      if (chosen < 0) chosen = laneIntervals.length;
    }
    while (laneIntervals.length <= chosen) laneIntervals.push([]);
    laneIntervals[chosen]!.push({ start: item.start, end: item.end });
    rawLaneByIndex.set(item.index, chosen);
  }

  // Compact any unused lane indices (e.g. after deleting lane 0).
  const usedLanes = Array.from(new Set(rawLaneByIndex.values())).sort((a, b) => a - b);
  const compactMap = new Map(usedLanes.map((raw, compacted) => [raw, compacted]));

  return {
    items: overlays.map((overlay, index) => ({
      overlay,
      lane: compactMap.get(rawLaneByIndex.get(index) ?? 0) ?? 0,
    })),
    laneCount: Math.max(1, usedLanes.length),
  };
}

/** Picks a high-contrast complementary studio finish so Phone A and Phone B read unmistakably distinct. */
export function pickContrastingFinish(finish: Phone3DFinish = DEFAULT_FINISH): Phone3DFinish {
  switch (finish) {
    case 'cobalt':
      return 'terracotta';
    case 'terracotta':
      return 'cobalt';
    case 'obsidian':
      return 'starlight-cream';
    case 'starlight-cream':
      return 'obsidian';
    case 'alpine-sage':
      return 'terracotta';
    case 'deep-plum':
      return 'starlight-cream';
    case 'natural-titanium':
      return 'cobalt';
    case 'silver':
      return 'obsidian';
    case 'black-titanium':
      return 'starlight-cream';
    case 'desert-titanium':
      return 'alpine-sage';
    default: {
      const unhandled: never = finish;
      throw new Error(`Unknown Phone3DFinish: ${String(unhandled)}`);
    }
  }
}

function cloneLayouts(source: Record<FormatId, PhoneRest>): Partial<Record<FormatId, PhoneRest>> {
  return {
    '16x9': { ...source['16x9'] },
    '9x16': { ...source['9x16'] },
    '4x5': { ...source['4x5'] },
  };
}

function pickDualOwnersAndScreens(project: Project): {
  ownerA?: string;
  ownerB?: string;
  screenA: ScreenState[];
  screenB: ScreenState[];
} {
  const users = project.participants.filter((p) => p.kind === 'user');
  const agents = project.participants.filter((p) => p.kind === 'agent');
  const ownerA = users[0]?.id ?? agents[0]?.id;
  const ownerB = users[1]?.id ?? agents.find((a) => a.id !== ownerA)?.id;

  const userChats = project.conversations.filter((c) => c.variant === 'agent-user');
  const spaceDefault = (): ScreenState[] => [
    { kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true },
  ];

  const screenA: ScreenState[] = userChats[0]
    ? [{ kind: 'thread', atFrame: 0, conversation: userChats[0].id, template: 'museChat' }]
    : spaceDefault();
  const screenB: ScreenState[] = userChats[1]
    ? [{ kind: 'thread', atFrame: 0, conversation: userChats[1].id, template: 'museChat' }]
    : userChats[0]
      ? [{ kind: 'thread', atFrame: 0, conversation: userChats[0].id, template: 'museChat' }]
      : spaceDefault();

  return { ownerA, ownerB, screenA, screenB };
}

function defaultSpanAtPlayhead(project: Project, frame: number): {
  startFrame: number;
  durationFrames: number;
  entranceFrames: number;
} {
  const fps = project.fps;
  const tl = getTimeline(project);
  const startFrame = Math.max(0, Math.round(frame));
  const activeBeat = beatAt(tl, startFrame);
  const remainingInBeat = activeBeat ? activeBeat.end - startFrame : 0;
  const durationFrames =
    remainingInBeat >= Math.round(fps * 1.5)
      ? Math.min(remainingInBeat, 6 * fps)
      : Math.max(Math.round(fps * 3), 72);
  const entranceFrames = Math.min(Math.round(fps), Math.max(1, Math.floor(durationFrames / 3)));
  return { startFrame, durationFrames, entranceFrames };
}

/** Drops a new rising 3D studio phone overlay onto the Device track starting at the current playhead. */
export function addDeviceOverlayAtPlayhead(): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const { startFrame, durationFrames, entranceFrames } = defaultSpanAtPlayhead(project, s.frame);

  const overlay: DeviceOverlay = {
    id: newId('device'),
    label: 'Device overlay',
    enabled: true,
    startFrame,
    durationFrames,
    device: {
      kind: 'webgl3d',
      finish: 'natural-titanium',
      turn: {
        yawStartDeg: 0,
        yawEndDeg: 0,
        pitchStartDeg: 18,
        pitchEndDeg: 4,
        rollStartDeg: 0,
        rollEndDeg: 0,
        holdFloatDeg: 1,
      },
    },
    entrance: {
      direction: 'bottom',
      startFrame: 0,
      durationFrames: entranceFrames,
      easing: 'easeOutQuint',
    },
    layout: {
      '16x9': { cx: 960, cy: 1025, height: 1600 },
      '9x16': { cx: 540, cy: 1460, height: 1480 },
      '4x5': { cx: 540, cy: 1080, height: 1320 },
    },
    screen: [
      {
        kind: 'space',
        atFrame: 0,
        template: 'sharedSpace',
        space: 'muse-network',
        animate: true,
      },
    ],
    screenStartFrame: entranceFrames,
    contactShadow: false,
  };

  setState({ playing: false });
  update(
    (d) => {
      d.deviceOverlays ??= [];
      d.deviceOverlays.push(overlay);
    },
    { select: { deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined } },
  );
  // Seek to the frame the phone lands so the newly dropped overlay is immediately visible on canvas.
  seek(startFrame + Math.min(entranceFrames, Math.max(0, durationFrames - 1)));
}

/**
 * 1-click Side-by-Side pair preset:
 * - If a single overlay is already active at the playhead, reframes it as Phone A (left, -10° yaw) and
 *   adds Phone B on Lane 1 with an auto-contrasting studio anodized finish, opposing +10° yaw, and calibrated
 *   16x9 / 9x16 / 4x5 side-by-side layouts.
 * - Otherwise drops both Phone A (Cobalt, Lane 0) and Phone B (Terracotta, Lane 1) together at the playhead.
 */
export function addSideBySidePairAtPlayhead(): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const activeHere = activeDeviceOverlays(project, s.frame);
  const existing = activeHere.length === 1 ? activeHere[0] : undefined;
  const span = existing
    ? {
        startFrame: existing.startFrame,
        durationFrames: existing.durationFrames,
        entranceFrames:
          existing.entrance.direction === 'none'
            ? 0
            : Math.min(existing.entrance.durationFrames, Math.max(1, Math.floor(existing.durationFrames / 3))),
      }
    : defaultSpanAtPlayhead(project, s.frame);

  const pairId = existing?.pairId ?? newId('pair');
  const finishA: Phone3DFinish =
    existing?.device.kind === 'webgl3d' ? (existing.device.finish ?? 'cobalt') : 'cobalt';
  const finishB = pickContrastingFinish(finishA);
  const { ownerA, ownerB, screenA, screenB } = pickDualOwnersAndScreens(project);

  const phoneBId = newId('device');
  const phoneB: DeviceOverlay = {
    id: phoneBId,
    label: 'Phone B',
    enabled: true,
    startFrame: span.startFrame,
    durationFrames: span.durationFrames,
    lane: 1,
    zOrder: 1,
    pairId,
    owner: ownerB && ownerB !== (existing?.owner ?? ownerA) ? ownerB : undefined,
    device: {
      kind: 'webgl3d',
      finish: finishB,
      turn: {
        yawStartDeg: 28,
        yawEndDeg: 10,
        pitchStartDeg: 16,
        pitchEndDeg: 4,
        rollStartDeg: 4,
        rollEndDeg: 0,
        holdFloatDeg: 0.8,
      },
    },
    entrance: {
      direction: 'bottom',
      startFrame: Math.min(4, Math.max(0, span.durationFrames - 1)),
      durationFrames: Math.max(12, span.entranceFrames || Math.round(project.fps * 0.85)),
      easing: 'easeOutQuint',
    },
    layout: cloneLayouts(DUAL_SIDE_BY_SIDE_LAYOUTS.right),
    screen: screenB,
    screenStartFrame: Math.max(12, span.entranceFrames || Math.round(project.fps * 0.85)) + 4,
    contactShadow: false,
  };

  setState({ playing: false });
  update(
    (d) => {
      d.deviceOverlays ??= [];
      if (existing) {
        const a = d.deviceOverlays.find((x) => x.id === existing.id);
        if (a) {
          a.lane = 0;
          a.zOrder = 0;
          a.pairId = pairId;
          a.layout = cloneLayouts(DUAL_SIDE_BY_SIDE_LAYOUTS.left);
          if (a.device.kind === 'webgl3d') {
            a.device.turn = {
              ...(a.device.turn ?? {}),
              yawStartDeg: -28,
              yawEndDeg: -10,
              pitchStartDeg: 16,
              pitchEndDeg: 4,
              rollStartDeg: -4,
              rollEndDeg: 0,
              holdFloatDeg: a.device.turn?.holdFloatDeg ?? 0.8,
            };
          }
          if (!a.owner && ownerA) a.owner = ownerA;
        }
      } else {
        const phoneA: DeviceOverlay = {
          id: newId('device'),
          label: 'Phone A',
          enabled: true,
          startFrame: span.startFrame,
          durationFrames: span.durationFrames,
          lane: 0,
          zOrder: 0,
          pairId,
          owner: ownerA,
          device: {
            kind: 'webgl3d',
            finish: finishA,
            turn: {
              yawStartDeg: -28,
              yawEndDeg: -10,
              pitchStartDeg: 16,
              pitchEndDeg: 4,
              rollStartDeg: -4,
              rollEndDeg: 0,
              holdFloatDeg: 0.8,
            },
          },
          entrance: {
            direction: 'bottom',
            startFrame: 0,
            durationFrames: span.entranceFrames,
            easing: 'easeOutQuint',
          },
          layout: cloneLayouts(DUAL_SIDE_BY_SIDE_LAYOUTS.left),
          screen: screenA,
          screenStartFrame: span.entranceFrames,
          contactShadow: false,
        };
        d.deviceOverlays.push(phoneA);
      }
      d.deviceOverlays.push(phoneB);
    },
    { select: { deviceOverlayId: phoneBId, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined } },
  );

  const settleTarget = span.startFrame + Math.min(Math.max(span.entranceFrames + 4, 24), Math.max(0, span.durationFrames - 1));
  seek(settleTarget);
}

/**
 * 1-click Focus Swap (A → B) preset:
 * Phone A starts as front hero (`depth: 0, opacity: 1.0`) while Phone B starts scaled down & faded behind
 * (`depth: -1, opacity: 0.55`, NO Gaussian blur). Mid-clip, both phones execute a synchronized smooth orbital
 * cross-arc swap (`arcX: -0.55` vs `+0.55`), bringing Phone B cleanly to front hero `1.0` while shrinking and
 * fading Phone A into the back!
 */
export function addFocusSwapPairAtPlayhead(): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const fps = project.fps;
  const activeHere = activeDeviceOverlays(project, s.frame);
  const existing = activeHere.length === 1 ? activeHere[0] : undefined;
  const baseSpan = existing
    ? {
        startFrame: existing.startFrame,
        durationFrames: Math.max(existing.durationFrames, Math.round(fps * 3.5)),
        entranceFrames:
          existing.entrance.direction === 'none'
            ? 0
            : Math.min(existing.entrance.durationFrames, Math.max(1, Math.floor(existing.durationFrames / 3))),
      }
    : defaultSpanAtPlayhead(project, s.frame);

  const durationFrames = Math.max(baseSpan.durationFrames, Math.round(fps * 4));
  const entranceFrames = Math.min(Math.round(fps * 0.9), Math.max(12, baseSpan.entranceFrames || Math.round(fps * 0.85)));
  const swapDur = Math.min(24, Math.max(14, Math.round(fps * 0.9)));
  const swapStart = Math.max(entranceFrames + 6, Math.min(durationFrames - swapDur - 6, Math.round(durationFrames * 0.45)));

  const pairId = existing?.pairId ?? newId('pair');
  const finishA: Phone3DFinish =
    existing?.device.kind === 'webgl3d' ? (existing.device.finish ?? 'cobalt') : 'cobalt';
  const finishB = pickContrastingFinish(finishA);
  const { ownerA, ownerB, screenA, screenB } = pickDualOwnersAndScreens(project);

  const poseASwap: Phone3DKeyframePose = {
    id: newId('pose'),
    startFrame: swapStart,
    durationFrames: swapDur,
    easing: 'easeInOutCubic',
    layout: cloneLayouts(DUAL_FOCUS_SWAP_LAYOUTS.backLeft),
    yawDeg: -14,
    pitchDeg: 5,
    rollDeg: -2,
    depth: -1,
    arcX: -0.55,
    arcY: 0.03,
    opacity: 0.55,
  };

  const poseBBackInit: Phone3DKeyframePose = {
    id: newId('pose'),
    startFrame: 0,
    durationFrames: 0,
    easing: 'easeInOutCubic',
    depth: -1,
    opacity: 0.55,
  };

  const poseBSwapFront: Phone3DKeyframePose = {
    id: newId('pose'),
    startFrame: swapStart,
    durationFrames: swapDur,
    easing: 'easeInOutCubic',
    layout: cloneLayouts(DUAL_FOCUS_SWAP_LAYOUTS.front),
    yawDeg: 5,
    pitchDeg: 3,
    rollDeg: 0,
    depth: 0,
    arcX: 0.55,
    arcY: -0.03,
    opacity: 1,
  };

  const phoneBId = newId('device');
  const phoneB: DeviceOverlay = {
    id: phoneBId,
    label: 'Phone B',
    enabled: true,
    startFrame: baseSpan.startFrame,
    durationFrames,
    lane: 1,
    zOrder: 1,
    pairId,
    owner: ownerB && ownerB !== (existing?.owner ?? ownerA) ? ownerB : undefined,
    device: {
      kind: 'webgl3d',
      finish: finishB,
      turn: {
        yawStartDeg: 30,
        yawEndDeg: 14,
        pitchStartDeg: 16,
        pitchEndDeg: 5,
        rollStartDeg: 4,
        rollEndDeg: 2,
        holdFloatDeg: 0.6,
      },
    },
    entrance: {
      direction: 'bottom',
      startFrame: Math.min(4, Math.max(0, durationFrames - 1)),
      durationFrames: entranceFrames,
      easing: 'easeOutQuint',
    },
    poses: [poseBBackInit, poseBSwapFront],
    layout: cloneLayouts(DUAL_FOCUS_SWAP_LAYOUTS.backRight),
    screen: screenB,
    screenStartFrame: entranceFrames + 4,
    contactShadow: false,
  };

  setState({ playing: false });
  update(
    (d) => {
      d.deviceOverlays ??= [];
      if (existing) {
        const a = d.deviceOverlays.find((x) => x.id === existing.id);
        if (a) {
          a.durationFrames = durationFrames;
          a.lane = 0;
          a.zOrder = 0;
          a.pairId = pairId;
          a.layout = cloneLayouts(DUAL_FOCUS_SWAP_LAYOUTS.front);
          a.poses = [poseASwap];
          if (a.device.kind === 'webgl3d') {
            a.device.turn = {
              ...(a.device.turn ?? {}),
              yawStartDeg: -26,
              yawEndDeg: -5,
              pitchStartDeg: 16,
              pitchEndDeg: 3,
              rollStartDeg: -3,
              rollEndDeg: 0,
              holdFloatDeg: a.device.turn?.holdFloatDeg ?? 0.6,
            };
          }
          if (!a.owner && ownerA) a.owner = ownerA;
        }
      } else {
        const phoneA: DeviceOverlay = {
          id: newId('device'),
          label: 'Phone A',
          enabled: true,
          startFrame: baseSpan.startFrame,
          durationFrames,
          lane: 0,
          zOrder: 0,
          pairId,
          owner: ownerA,
          device: {
            kind: 'webgl3d',
            finish: finishA,
            turn: {
              yawStartDeg: -26,
              yawEndDeg: -5,
              pitchStartDeg: 16,
              pitchEndDeg: 3,
              rollStartDeg: -3,
              rollEndDeg: 0,
              holdFloatDeg: 0.6,
            },
          },
          entrance: {
            direction: 'bottom',
            startFrame: 0,
            durationFrames: entranceFrames,
            easing: 'easeOutQuint',
          },
          poses: [poseASwap],
          layout: cloneLayouts(DUAL_FOCUS_SWAP_LAYOUTS.front),
          screen: screenA,
          screenStartFrame: entranceFrames,
          contactShadow: false,
        };
        d.deviceOverlays.push(phoneA);
      }
      d.deviceOverlays.push(phoneB);
    },
    { select: { deviceOverlayId: phoneBId, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined } },
  );

  // Seek to the settled pre-swap frame so both the front hero and the faded/scaled back phone read immediately.
  seek(baseSpan.startFrame + Math.min(entranceFrames + 4, Math.max(0, swapStart - 1)));
}

/**
 * Contextual "Swap focus here" action when 2+ enabled DeviceOverlays overlap at the current playhead.
 * Adds synchronized orbital cross-arc swap poses at the playhead flipping front ↔ back cleanly.
 */
export function swapFocusAtPlayhead(selectedOverlayId?: string): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const active = activeDeviceOverlays(project, s.frame);
  if (active.length < 2) {
    toast('Overlap at least 2 device clips at the playhead to swap focus');
    return;
  }

  const format = getFormat(s.format);
  const evaluated = evaluateAndSortDeviceOverlays({
    overlays: active.map((overlay, index) => ({ overlay, index })),
    frame: s.frame,
    fps: project.fps,
    format,
  });

  // Highest zIndex is front; pick a partner to swap with (prefer selectedOverlayId or same pairId).
  const frontItem = evaluated[evaluated.length - 1]!;
  const candidates = evaluated.slice(0, -1).reverse();
  const backItem =
    (selectedOverlayId && selectedOverlayId !== frontItem.overlay.id
      ? candidates.find((c) => c.overlay.id === selectedOverlayId)
      : undefined) ??
    (frontItem.overlay.pairId
      ? candidates.find((c) => c.overlay.pairId === frontItem.overlay.pairId)
      : undefined) ??
    candidates[0]!;

  const swapDur = Math.min(24, Math.max(12, Math.round(project.fps * 0.85)));
  const frontLocalStart = Math.max(0, Math.min(frontItem.overlay.durationFrames - 1, s.frame - frontItem.overlay.startFrame));
  const backLocalStart = Math.max(0, Math.min(backItem.overlay.durationFrames - 1, s.frame - backItem.overlay.startFrame));
  const frontSwapDur = Math.max(1, Math.min(swapDur, Math.max(1, frontItem.overlay.durationFrames - frontLocalStart)));
  const backSwapDur = Math.max(1, Math.min(swapDur, Math.max(1, backItem.overlay.durationFrames - backLocalStart)));

  // Determine which side the outgoing front phone should recess toward (opposite of where back phone currently sits).
  const goLeft = backItem.pose.cx >= frontItem.pose.cx;
  const backTargetLayouts = cloneLayouts(goLeft ? DUAL_FOCUS_SWAP_LAYOUTS.backLeft : DUAL_FOCUS_SWAP_LAYOUTS.backRight);
  const frontTargetLayouts = cloneLayouts(DUAL_FOCUS_SWAP_LAYOUTS.front);

  const frontPoseId = newId('pose');
  const backPoseId = newId('pose');

  const frontPose: Phone3DKeyframePose = {
    id: frontPoseId,
    startFrame: frontLocalStart,
    durationFrames: frontSwapDur,
    easing: 'easeInOutCubic',
    layout: backTargetLayouts,
    yawDeg: goLeft ? -14 : 14,
    pitchDeg: 5,
    rollDeg: goLeft ? -2 : 2,
    depth: -1,
    arcX: goLeft ? -0.55 : 0.55,
    arcY: 0.03,
    opacity: 0.55,
  };

  const backPose: Phone3DKeyframePose = {
    id: backPoseId,
    startFrame: backLocalStart,
    durationFrames: backSwapDur,
    easing: 'easeInOutCubic',
    layout: frontTargetLayouts,
    yawDeg: goLeft ? 5 : -5,
    pitchDeg: 3,
    rollDeg: 0,
    depth: 0,
    arcX: goLeft ? 0.55 : -0.55,
    arcY: -0.03,
    opacity: 1,
  };

  setState({ playing: false });
  update(
    (d) => {
      const f = d.deviceOverlays?.find((x) => x.id === frontItem.overlay.id);
      const b = d.deviceOverlays?.find((x) => x.id === backItem.overlay.id);
      if (f) {
        f.poses = [...(f.poses ?? []), frontPose].sort((x, y) => x.startFrame - y.startFrame);
      }
      if (b) {
        b.poses = [...(b.poses ?? []), backPose].sort((x, y) => x.startFrame - y.startFrame);
      }
    },
    { select: { deviceOverlayId: backItem.overlay.id, poseId: backPoseId, lineId: undefined, punchIn: undefined, entrance: undefined } },
  );

  // Seek to mid-arc peak so the orbital cross-arc swap is immediately visible on canvas.
  seek(s.frame + Math.round(Math.min(frontSwapDur, backSwapDur) * 0.5));
}

function buildSeededPoseAtLocalFrame(
  beat: PhoneBeat,
  localStart: number,
  durationFrames: number,
  format: FormatSpec,
): Phone3DKeyframePose {
  const turn = resolveTurn(beat.device.kind === 'webgl3d' ? beat.device.turn : undefined);
  const evaluated = evaluateKeyframePoses({
    beat,
    frame: localStart,
    format,
    wideYaw: turn.yawEndDeg,
    widePitch: turn.pitchEndDeg,
    wideRoll: turn.rollEndDeg,
  });
  return {
    id: newId('pose'),
    startFrame: localStart,
    durationFrames,
    easing: 'easeInOutCubic',
    layout: {
      [format.id]: {
        cx: Math.round(evaluated.cx),
        cy: Math.round(evaluated.cy),
        height: Math.max(100, Math.round(evaluated.height)),
      },
    },
    yawDeg: Math.round(evaluated.yawDeg * 2) / 2 + 0,
    pitchDeg: Math.round(evaluated.pitchDeg * 2) / 2 + 0,
    rollDeg: Math.round(evaluated.rollDeg * 2) / 2 + 0,
    ...(Math.abs(evaluated.depth) > 1e-4 ? { depth: Math.round(evaluated.depth * 20) / 20 + 0 } : {}),
    ...(Math.abs(evaluated.opacity - 1) > 1e-4 ? { opacity: Math.round(evaluated.opacity * 100) / 100 } : {}),
  };
}

/**
 * Ensures the playhead sits on a frame where the pose parameter being scrubbed visibly reflects on the canvas 1:1.
 * - For `transition` (`arcX`/`arcY`, easing curve), seeks to mid-transition (the arc's peak, where `sin(π * e) = 1`
 *   at `e = 0.5`) if not already inside the transition.
 * - For target properties (`layout`, `yaw`, `pitch`, `roll`, `depth`, `opacity`), seeks to the pose's active window.
 */
export function ensurePosePreviewFrame(
  beat: PhoneBeat,
  pose: Phone3DKeyframePose,
  mode: 'target' | 'transition' = 'target',
  clipStartOverride?: number,
): void {
  const s = getState();
  if (!s.project) return;
  const clipStart =
    clipStartOverride ??
    resolvedDeviceOverlay(s.project, beat.id)?.start ??
    resolvedBeat(s.project, beat.id)?.start;
  if (clipStart === undefined) return;

  const maxRel = Math.max(0, beat.durationFrames - 1);
  const rel = s.frame - clipStart;
  const start = Math.max(0, Math.min(maxRel, pose.startFrame));
  const end = Math.max(start, Math.min(maxRel, pose.startFrame + pose.durationFrames));

  if (mode === 'transition' && pose.durationFrames > 0) {
    if (rel <= start || rel >= end) {
      const mid = Math.max(start, Math.min(maxRel, pose.startFrame + Math.round(pose.durationFrames * 0.5)));
      setPlaying(false);
      seek(clipStart + mid);
    }
    return;
  }

  // Next pose start bounds the holding window of this pose.
  const laterStarts = (beat.poses ?? [])
    .filter((p) => p.id !== pose.id && p.startFrame > pose.startFrame)
    .map((p) => p.startFrame);
  const holdEnd = laterStarts.length > 0 ? Math.min(maxRel, Math.min(...laterStarts) - 1) : maxRel;
  const winMin = Math.min(holdEnd, end);
  // At rel === start with durationFrames > 0, e = 0 (zero target weight), so seek to the settled target.
  const activeMin = pose.durationFrames > 0 ? Math.min(holdEnd, start + 1) : start;

  if (rel < activeMin || rel > holdEnd) {
    setPlaying(false);
    seek(clipStart + winMin);
  }
}

/**
 * Ensures the playhead sits on a frame where the clip's base `layout[formatId]` visibly affects the canvas 1:1.
 * Leaves the playhead untouched whenever it is already inside the clip and before a pose completely overrides that format.
 */
export function ensurePhoneBaseLayoutPreviewFrame(
  beat: PhoneBeat,
  formatId: FormatId,
  clipStartOverride?: number,
): void {
  const s = getState();
  if (!s.project) return;
  const clipStart =
    clipStartOverride ??
    resolvedDeviceOverlay(s.project, beat.id)?.start ??
    resolvedBeat(s.project, beat.id)?.start;
  if (clipStart === undefined) return;

  const maxRel = Math.max(0, beat.durationFrames - 1);
  const rel = s.frame - clipStart;
  const settle =
    beat.entrance.direction === 'none'
      ? 0
      : Math.min(maxRel, beat.entrance.startFrame + beat.entrance.durationFrames);

  const firstLayoutPose = (beat.poses ?? [])
    .filter((p) => !!p.layout?.[formatId])
    .sort((a, b) => a.startFrame - b.startFrame)[0];

  if (firstLayoutPose) {
    if (firstLayoutPose.startFrame === 0 && firstLayoutPose.durationFrames <= 0) return;
    const overrideAt = Math.min(maxRel, firstLayoutPose.startFrame + firstLayoutPose.durationFrames);
    const activeMax =
      firstLayoutPose.durationFrames > 0
        ? Math.max(0, overrideAt - 1)
        : Math.max(0, firstLayoutPose.startFrame - 1);
    if (rel < 0 || rel > activeMax) {
      const target = firstLayoutPose.startFrame > 0 ? Math.min(settle, firstLayoutPose.startFrame - 1) : 0;
      setPlaying(false);
      seek(clipStart + Math.max(0, Math.min(maxRel, target)));
    }
    return;
  }

  if (rel < 0 || rel > maxRel) {
    setPlaying(false);
    seek(clipStart + settle);
  }
}

export function addPoseAtPlayhead(overlayId: string): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const overlay = project.deviceOverlays?.find((o) => o.id === overlayId);
  if (!overlay) return;
  const maxRel = Math.max(0, overlay.durationFrames - 1);
  const inside = s.frame >= overlay.startFrame && s.frame < overlay.startFrame + overlay.durationFrames;
  const localStart = inside
    ? Math.max(0, Math.min(maxRel, s.frame - overlay.startFrame))
    : Math.min(maxRel, Math.round(overlay.durationFrames * 0.45));
  const dur = Math.min(20, Math.max(1, overlay.durationFrames - localStart));
  const pose = buildSeededPoseAtLocalFrame(deviceOverlayAsPhoneBeat(overlay), localStart, dur, getFormat(s.format));
  setState({ playing: false });
  update(
    (d) => {
      const o = d.deviceOverlays?.find((x) => x.id === overlayId);
      if (!o) return;
      o.poses = [...(o.poses ?? []), pose].sort((a, b) => a.startFrame - b.startFrame);
    },
    { select: { deviceOverlayId: overlayId, poseId: pose.id, lineId: undefined, punchIn: undefined, entrance: undefined } },
  );
  seek(overlay.startFrame + Math.min(maxRel, localStart + dur));
}

export function addBeatPoseAtPlayhead(beatId: string): void {
  const s = getState();
  const project = s.project;
  if (!project) return;
  const beat = project.beats.find((b): b is PhoneBeat => b.id === beatId && b.type === 'phone');
  if (!beat) return;
  const rb = resolvedBeat(project, beatId);
  const maxRel = Math.max(0, beat.durationFrames - 1);
  const inside = rb !== undefined && s.frame >= rb.start && s.frame < rb.end;
  const localStart = inside
    ? Math.max(0, Math.min(maxRel, s.frame - rb.start))
    : Math.min(maxRel, Math.round(beat.durationFrames * 0.45));
  const dur = Math.min(20, Math.max(1, beat.durationFrames - localStart));
  const pose = buildSeededPoseAtLocalFrame(beat, localStart, dur, getFormat(s.format));
  setState({ playing: false });
  update(
    (d) => {
      const b = d.beats.find((x): x is PhoneBeat => x.id === beatId && x.type === 'phone');
      if (!b) return;
      b.poses = [...(b.poses ?? []), pose].sort((a, bPose) => a.startFrame - bPose.startFrame);
    },
    { select: { beatId, poseId: pose.id, lineId: undefined, punchIn: undefined, entrance: undefined } },
  );
  if (rb) {
    seek(rb.start + Math.min(maxRel, localStart + dur));
  }
}

export function deletePoseById(overlayId: string, poseId: string): void {
  update(
    (d) => {
      const o = d.deviceOverlays?.find((x) => x.id === overlayId);
      if (!o?.poses) return;
      o.poses = o.poses.filter((p) => p.id !== poseId);
      if (o.poses.length === 0) delete o.poses;
    },
    { select: { deviceOverlayId: overlayId, poseId: undefined, lineId: undefined, punchIn: undefined, entrance: undefined } },
  );
}

export function deleteBeatPoseById(beatId: string, poseId: string): void {
  update(
    (d) => {
      const b = d.beats.find((x): x is PhoneBeat => x.id === beatId && x.type === 'phone');
      if (!b?.poses) return;
      b.poses = b.poses.filter((p) => p.id !== poseId);
      if (b.poses.length === 0) delete b.poses;
    },
    { select: { beatId, poseId: undefined, lineId: undefined, punchIn: undefined, entrance: undefined } },
  );
}

export function duplicateDeviceOverlayById(overlayId: string): void {
  const project = getState().project;
  if (!project) return;
  const list = project.deviceOverlays ?? [];
  const index = list.findIndex((o) => o.id === overlayId);
  if (index < 0) return;
  const orig = list[index]!;
  const copyId = newId('device');
  const copy: DeviceOverlay = structuredClone(orig);
  copy.id = copyId;
  copy.label = `${deviceOverlayName(orig)} copy`;
  copy.startFrame = orig.startFrame + Math.min(orig.durationFrames, project.fps);
  update(
    (d) => {
      d.deviceOverlays ??= [];
      copyBeatStrings(d, orig.id, copyId);
      d.deviceOverlays.splice(index + 1, 0, copy);
    },
    { select: { deviceOverlayId: copyId, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined } },
  );
  setState({ playing: false });
  seek(copy.startFrame + Math.min(copy.entrance.durationFrames, Math.max(0, copy.durationFrames - 1)));
}

export function deleteDeviceOverlayById(overlayId: string): void {
  const project = getState().project;
  if (!project) return;
  const list = project.deviceOverlays ?? [];
  const index = list.findIndex((o) => o.id === overlayId);
  if (index < 0) return;
  const name = deviceOverlayName(list[index]!);
  const neighbor = list[index + 1] ?? list[index - 1];
  const fallbackBeat = project.beats.find((b) => b.enabled !== false) ?? project.beats[0];
  update(
    (d) => {
      if (!d.deviceOverlays) return;
      d.deviceOverlays.splice(index, 1);
      copyBeatStrings(d, overlayId, null);
    },
    {
      select: neighbor
        ? { deviceOverlayId: neighbor.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined }
        : {
            beatId: fallbackBeat?.id,
            deviceOverlayId: undefined,
            lineId: undefined,
            punchIn: undefined,
            entrance: undefined,
            poseId: undefined,
          },
    },
  );
  toast(`Deleted “${name}”. ⌘Z to undo.`, 'info');
}

export function setDeviceOverlayEnabled(overlayId: string, enabled: boolean): void {
  editDeviceOverlay(overlayId, (o) => {
    o.enabled = enabled;
  });
}
