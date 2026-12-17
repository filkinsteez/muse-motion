import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import { parseProject, type DeviceOverlay } from '../../engine/schema';
import {
  clampGroupTrim,
  clampRetimeFactor,
  edgeRetimeFactor,
  MAX_RETIME,
  MIN_RETIME,
  retimeAnchorForEdge,
  retimeClips,
  trimClip,
  trimClips,
  writeClipTiming,
} from './groupTiming';

/** A 6.5s end-card phone like the Shared Spaces showcase: In pill, a long Pose pill, a second screen cut. */
function phone(id: string, startFrame: number, extra: Record<string, unknown> = {}) {
  return {
    id,
    startFrame,
    durationFrames: 156,
    device: { kind: 'webgl3d', finish: 'cobalt' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
    poses: [{ id: 'pose', startFrame: 4, durationFrames: 150, easing: 'easeInOutCubic' }],
    layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
    screen: [
      { kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true },
      { kind: 'placeholder', atFrame: 60, title: 'Next' },
    ],
    screenStartFrame: 24,
    ...extra,
  };
}

function showcase(): DeviceOverlay[] {
  return parseProject({
    ...createEmptyProject('group-timing-test'),
    beats: [{ id: 'end-card', type: 'card', durationFrames: 800, text: 'End', background: '#FFFFFF', color: '#111112' }],
    deviceOverlays: [
      phone('left', 552),
      phone('center', 556, {
        punchIn: { startFrame: 40, durationFrames: 0, scale: 1.4, mode: 'match', rampFrames: 6, easeFrames: 10 },
        exit: { direction: 'bottom', startFrame: 140, durationFrames: 12, easing: 'easeInCubic' },
      }),
      phone('right', 560),
    ],
  }).deviceOverlays!;
}

const spans = (clips: readonly DeviceOverlay[]) => clips.map((c) => [c.startFrame, c.durationFrames]);

describe('group retime', () => {
  it('pulls every phone in proportionally around the group start: durations, stagger, pills and screen timing', () => {
    const { clips, factor } = retimeClips(showcase(), 0.8, 'start');
    expect(factor).toBe(0.8);
    // the stagger (0, 4, 8 frames) scales too; every clip lands on whole frames
    expect(spans(clips)).toEqual([
      [552, 125],
      [555, 125],
      [558, 125],
    ]);
    for (const c of clips) {
      expect(c.entrance).toMatchObject({ startFrame: 0, durationFrames: 19 });
      expect(c.poses![0]).toMatchObject({ startFrame: 3, durationFrames: 120 });
      expect(c.screen.map((s) => s.atFrame)).toEqual([0, 48]);
      expect(c.screenStartFrame).toBe(19);
    }
    const center = clips[1]!;
    expect(center.punchIn).toMatchObject({ startFrame: 32, durationFrames: 0, rampFrames: 5, easeFrames: 8 });
    expect(center.exit).toMatchObject({ startFrame: 112, durationFrames: 10 });
  });

  it('keeps every frame integer and every pill inside its clip, even when crushed to the minimum', () => {
    const { clips, factor } = retimeClips(showcase(), 0.01, 'start');
    expect(factor).toBe(MIN_RETIME);
    for (const c of clips) {
      const all = [c.startFrame, c.durationFrames, c.entrance.startFrame, c.entrance.durationFrames, c.screenStartFrame];
      expect(all.every(Number.isInteger)).toBe(true);
      for (const pill of [c.entrance, ...(c.poses ?? []), ...(c.exit ? [c.exit] : [])]) {
        expect(pill.startFrame).toBeGreaterThanOrEqual(0);
        expect(pill.durationFrames).toBeGreaterThanOrEqual(1);
        expect(pill.startFrame + pill.durationFrames).toBeLessThanOrEqual(c.durationFrames);
      }
    }
  });

  it('is a no-op at 100% and leaves the source clips untouched', () => {
    const base = showcase();
    const before = structuredClone(base);
    expect(retimeClips(base, 1, 'start').clips).toEqual(before);
    retimeClips(base, 0.5, 'end');
    expect(base).toEqual(before);
  });

  it('holds the group end still when retiming from the in edge, and never stretches before frame 0', () => {
    const { clips } = retimeClips(showcase(), 0.5, 'end');
    expect(Math.max(...clips.map((c) => c.startFrame + c.durationFrames))).toBe(716);
    expect(clips.map((c) => c.startFrame)).toEqual([634, 636, 638]);

    const early = [{ startFrame: 40, durationFrames: 120 }, { startFrame: 80, durationFrames: 120 }];
    expect(clampRetimeFactor(early, 3, 'end')).toBe(1.25);
    expect(clampRetimeFactor(early, 3, 'start')).toBe(3);
    expect(clampRetimeFactor(early, 9, 'start')).toBe(MAX_RETIME);
  });

  it('turns an edge drag into the factor that keeps the dragged edge under the cursor', () => {
    const clips = [
      { startFrame: 40, durationFrames: 120 },
      { startFrame: 60, durationFrames: 120 },
      { startFrame: 80, durationFrames: 120 },
    ];
    expect(edgeRetimeFactor(clips, clips[2]!, 'out', -20)).toBe(140 / 160);
    expect(edgeRetimeFactor(clips, clips[0]!, 'in', 16)).toBe(144 / 160);
    expect(retimeAnchorForEdge('out')).toBe('start');
    expect(retimeAnchorForEdge('in')).toBe('end');
  });
});

describe('group trim', () => {
  it('clamps a shared trim so no clip drops below one frame or starts before frame 0', () => {
    const clips = [
      { startFrame: 40, durationFrames: 120 },
      { startFrame: 10, durationFrames: 30 },
    ];
    expect(clampGroupTrim(clips, 'out', -50)).toBe(-29);
    expect(clampGroupTrim(clips, 'out', 25)).toBe(25);
    expect(clampGroupTrim(clips, 'in', -50)).toBe(-10);
    expect(clampGroupTrim(clips, 'in', 200)).toBe(29);
  });

  it('trims every clip by the same amount, pills riding along and clamped inside the new duration', () => {
    const { clips, df } = trimClips(showcase(), 'out', -40);
    expect(df).toBe(-40);
    expect(spans(clips)).toEqual([
      [552, 116],
      [556, 116],
      [560, 116],
    ]);
    for (const c of clips) {
      expect(c.entrance).toMatchObject({ startFrame: 0, durationFrames: 24 });
      expect(c.poses![0]).toMatchObject({ startFrame: 4, durationFrames: 112 });
      // screen cuts and the screen clock are content timing: a trim leaves them alone
      expect(c.screen.map((s) => s.atFrame)).toEqual([0, 60]);
    }
    // the exit keeps its distance from the clip's end
    expect(clips[1]!.exit).toMatchObject({ startFrame: 100, durationFrames: 12 });
  });

  it('a head trim moves the start and keeps pills on the clip clock', () => {
    const [left] = trimClips(showcase(), 'in', 12).clips;
    expect([left!.startFrame, left!.durationFrames]).toEqual([564, 144]);
    expect(left!.entrance).toMatchObject({ startFrame: 0, durationFrames: 24 });
    expect(left!.poses![0]).toMatchObject({ startFrame: 4, durationFrames: 140 });
  });

  it('never inverts a pill: trimmed to one frame, ranges keep one frame and points stay points', () => {
    const center = showcase()[1]!;
    const tiny = trimClip(center, 'out', -155);
    expect(tiny.durationFrames).toBe(1);
    expect(tiny.entrance).toMatchObject({ startFrame: 0, durationFrames: 1 });
    expect(tiny.poses![0]).toMatchObject({ startFrame: 0, durationFrames: 1 });
    expect(tiny.punchIn).toMatchObject({ startFrame: 0, durationFrames: 0 });
    expect(tiny.exit).toMatchObject({ startFrame: 0, durationFrames: 1 });
  });
});

describe('writeClipTiming', () => {
  it('copies only timing, so other edits to the clip survive', () => {
    const [base] = showcase();
    const target = structuredClone(base!);
    target.entrance.easing = 'linear';
    target.label = 'Renamed';
    writeClipTiming(target, retimeClips([base!], 0.5, 'start').clips[0]!);
    expect(target).toMatchObject({ label: 'Renamed', durationFrames: 78, entrance: { easing: 'linear', durationFrames: 12 } });
  });
});
