import { describe, expect, it } from 'vitest';
import { phonePunchIn } from '../../src/compositions/device/motion';
import { spaceBuildEndFrame } from '../../src/compositions/space/animation';
import { BUBBLE_REVEAL_FRAMES, createEmptyProject, getPhoneRest } from '../../src/engine/defaults';
import { getFormat } from '../../src/engine/formats';
import type { Beat, PhoneBeat, Project } from '../../src/engine/schema';
import { buildTimeline } from '../../src/engine/timeline';
import {
  CUT_EPSILON,
  DEFAULT_MOTION_BLUR,
  MAX_ADAPTIVE_SAMPLES,
  adaptiveSampleCount,
  motionSpans,
  movingFrames,
  phoneTravelPx,
  poseCuts,
  punchInCut,
  resolveMotionBlur,
  samplesForFrame,
  shutterBounds,
  shutterSamples,
  type MotionBlurSettings,
} from './motionBlur';

const ON: MotionBlurSettings = DEFAULT_MOTION_BLUR;

function project(extra: Partial<Record<string, unknown>> = {}): Project {
  const base = createEmptyProject('Motion blur test');
  const beats: Beat[] = [
    {
      // 0..48: rises in over frames 0-12, holds, then cuts to a second screen at beat frame 30.
      id: 'phone',
      type: 'phone',
      durationFrames: 48,
      enabled: true,
      device: { kind: 'placeholder' },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 12, easing: 'easeOutQuint' },
      layout: {},
      screen: [
        { kind: 'placeholder', atFrame: 0, title: 'one' },
        { kind: 'placeholder', atFrame: 30, title: 'two' },
      ],
      screenStartFrame: 12,
      background: { kind: 'color', color: '#fff' },
      ...extra,
    } as Beat,
    // 48..108: bubble cues at 10 and 40.
    { id: 'scene', type: 'scene', durationFrames: 60, enabled: true, plateLayout: {}, conversation: 'c', characterZones: [] },
    // 108..132: card fades in over 6 frames.
    { id: 'card', type: 'card', durationFrames: 24, enabled: true, text: 'End', background: '#fff', color: '#000', fadeInFrames: 6 },
  ];
  return {
    ...base,
    id: 'mb-test',
    participants: [
      { id: 'a', kind: 'agent', displayName: 'A', ownerLabel: 'A', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
      { id: 'b', kind: 'agent', displayName: 'B', ownerLabel: 'B', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
    ],
    conversations: [
      {
        id: 'c',
        variant: 'agent-agent',
        participants: ['a', 'b'],
        lines: [
          { id: 'l1', speaker: 'a', text: 'Hi', inFrame: 10 },
          { id: 'l2', speaker: 'b', text: 'Hey', inFrame: 40, outFrame: 54 },
        ],
      },
    ],
    beats,
  };
}

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const sorted = (set: Set<number>) => [...set].sort((a, b) => a - b);

describe('motion blur settings', () => {
  it('defaults to on, 7 samples, 180°', () => {
    expect(resolveMotionBlur()).toEqual({ enabled: true, samples: 7, shutterAngle: 180 });
    expect(resolveMotionBlur({ enabled: false })).toEqual({ enabled: false, samples: 7, shutterAngle: 180 });
    expect(resolveMotionBlur({ samples: 15, shutterAngle: 360 })).toEqual({ enabled: true, samples: 15, shutterAngle: 360 });
    expect(resolveMotionBlur({ shutterAngle: 0 }).enabled).toBe(false);
  });

  it('rejects even, tiny, huge, or fractional sample counts and out-of-range angles', () => {
    for (const samples of [2, 4, 1, 17, 7.5]) expect(() => resolveMotionBlur({ samples })).toThrow(/odd whole number from 3 to 15/);
    for (const shutterAngle of [-1, 361, Number.NaN]) expect(() => resolveMotionBlur({ shutterAngle })).toThrow(/between 0 and 360/);
  });
});

describe('shutter samples', () => {
  it('spreads N samples evenly over shutterAngle/360 of a frame, centered on the frame', () => {
    const samples = shutterSamples(100, { samples: 7, shutterAngle: 180 }, [0, 1000]);
    const times = samples.map((s) => s.time);
    expect(samples.every((s) => s.weight === 1)).toBe(true);
    expect(times).toHaveLength(7);
    expect(times[3]).toBe(100);
    const steps = times.slice(1).map((t, i) => t - times[i]!);
    // Times are rounded to 1e-6 frames.
    for (const step of steps) expect(step).toBeCloseTo(0.5 / 7, 5);
    expect(times[0]).toBeCloseTo(100 - (0.5 / 2) * (6 / 7), 5);
    expect(times[6]).toBeCloseTo(100 + (0.5 / 2) * (6 / 7), 5);
    expect(times.reduce((a, b) => a + b, 0) / 7).toBeCloseTo(100, 5);
    // 360° covers almost a full frame but never reaches a neighbor frame's center.
    const wide = shutterSamples(100, { samples: 15, shutterAngle: 360 }, [0, 1000]).map((s) => s.time);
    expect(Math.min(...wide)).toBeGreaterThan(99.5);
    expect(Math.max(...wide)).toBeLessThan(100.5);
  });

  it('clamps sub-frames into the shot and merges the clamped ones into a weighted sample', () => {
    const samples = shutterSamples(48, ON, [48, 108 - CUT_EPSILON]);
    expect(samples.reduce((sum, s) => sum + s.weight, 0)).toBe(7);
    expect(samples[0]).toEqual({ time: 48, weight: 4 });
    expect(samples.every((s) => s.time >= 48)).toBe(true);
    const last = shutterSamples(107, ON, [48, 108 - CUT_EPSILON]);
    expect(Math.max(...last.map((s) => s.time))).toBeLessThan(108);
  });
});

describe('motion windows', () => {
  const p = project();
  const timeline = buildTimeline(p);
  const all = range(0, timeline.durationFrames);

  it('finds the phone entrance only in the phone layer and holds everything else to one capture', () => {
    const spans = motionSpans(p, timeline, 'phone', 'en-US');
    expect(spans.map((s) => s.reason)).toEqual(['phone entrance']);
    const moving = movingFrames(timeline, spans, all, ON);
    // Entrance motion over frames 0-12, widened by half a shutter and one frame of margin.
    expect(sorted(moving)).toEqual(range(0, 14));
  });

  it('finds bubble reveals and exits in the bubbles layer, never crossing into the next beat', () => {
    const spans = motionSpans(p, timeline, 'bubbles', 'en-US');
    expect(spans).toEqual([
      { beatId: 'scene', reason: 'bubble reveal', from: 58, to: 58 + BUBBLE_REVEAL_FRAMES - 1 },
      { beatId: 'scene', reason: 'bubble reveal', from: 88, to: 88 + BUBBLE_REVEAL_FRAMES - 1 },
      { beatId: 'scene', reason: 'bubble exit', from: 96, to: 102 },
    ]);
    const moving = sorted(movingFrames(timeline, spans, all, ON));
    expect(moving).toEqual([...range(57, 69), ...range(87, 99), ...range(95, 104)].filter((f, i, a) => a.indexOf(f) === i).sort((a, b) => a - b));
    expect(moving.some((f) => f < 48 || f >= 108)).toBe(false);
  });

  it('adds the card fade in the combined layer, and nothing moves when blur is off', () => {
    const spans = motionSpans(p, timeline, 'combined', 'en-US');
    expect(spans.map((s) => s.reason)).toEqual(['phone entrance', 'bubble reveal', 'bubble reveal', 'bubble exit', 'card fade-in']);
    const moving = movingFrames(timeline, spans, all, ON);
    // Fade over 108-114, plus half a shutter and one frame of margin.
    expect([108, 115, 116].map((f) => moving.has(f))).toEqual([true, true, false]);
    expect(movingFrames(timeline, spans, all, { ...ON, enabled: false }).size).toBe(0);
    // Only frames that will actually be captured are considered.
    expect(sorted(movingFrames(timeline, spans, [5, 30, 60], ON))).toEqual([5, 60]);
  });

  it('picks up thread reveals, animated spaces, punch-ins, and the 3D hold float', () => {
    const thread = project({
      screen: [{ kind: 'thread', atFrame: 0, conversation: 'c', template: 'conversationHistory' }],
      device: { kind: 'webgl3d', turn: { holdFloatDeg: 1.5 } },
      punchIn: { startFrame: 30, durationFrames: 8, scale: 1.5 },
    });
    const tl = buildTimeline(thread);
    const reasons = new Set(motionSpans(thread, tl, 'phone', 'en-US').map((s) => s.reason));
    // The footer would start at 12 + 40 + 8 = 60, after this 48-frame beat has cut away, so it's clipped.
    expect(reasons).toEqual(new Set(['phone entrance', 'phone punch-in', 'phone hold float', 'thread row reveal', 'thread scroll']));
    // Thread clock starts at screenStartFrame 12: the first row reveals at 12 + 10.
    expect(motionSpans(thread, tl, 'phone', 'en-US').find((s) => s.reason === 'thread row reveal')?.from).toBe(22);
    const punch = motionSpans(thread, tl, 'phone', 'en-US').find((s) => s.reason === 'phone punch-in')!;
    expect([punch.from, punch.to]).toEqual([30, 38]);

    const space = project({ screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'family-hub' }] });
    expect(motionSpans(space, buildTimeline(space), 'phone', 'en-US').map((s) => s.reason)).toContain('space build');
    const ski = project({ durationFrames: 120, screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'ski-weekend' }] });
    const skiBuild = motionSpans(ski, buildTimeline(ski), 'phone', 'en-US').find((s) => s.reason === 'space build')!;
    expect(skiBuild.to - skiBuild.from).toBe(spaceBuildEndFrame('ski-weekend', 24));
    const still = project({ screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'family-hub', animate: false }] });
    expect(motionSpans(still, buildTimeline(still), 'phone', 'en-US').map((s) => s.reason)).toEqual(['phone entrance']);
  });

  it('treats Muse chat typing and message reveals as motion', () => {
    const chat = project({ durationFrames: 96, screen: [{ kind: 'thread', atFrame: 0, conversation: 'req', template: 'museChat', typeSeconds: 2 }] });
    chat.participants.push({ id: 'u', kind: 'user', displayName: 'U', ownerLabel: 'You', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} });
    chat.conversations.push({
      id: 'req',
      variant: 'agent-user',
      participants: ['u', 'a'],
      lines: [
        { id: 'r1', speaker: 'u', text: 'Check who can cover Thursday', inFrame: 0 },
        { id: 'r2', speaker: 'a', text: 'On it!', inFrame: 70 },
      ],
    });
    const tl = buildTimeline(chat);
    const chatSpans = (p: Project) => motionSpans(p, buildTimeline(p), 'phone', 'en-US').filter((s) => s.reason.startsWith('muse chat'));
    // Thread clock starts at screenStartFrame 12: typing 12-60 (typeSeconds 2), the sent bubble 66-74, the reply 82-90. The
    // keyboard is off by default, so there is no keyboard slide.
    expect(chatSpans(chat).map((s) => [s.reason, s.from, s.to])).toEqual([
      ['muse chat typing', 12, 60],
      ['muse chat message', 66, 74],
      ['muse chat message', 82, 90],
    ]);
    const moving = movingFrames(tl, motionSpans(chat, tl, 'phone', 'en-US'), Array.from({ length: 96 }, (_, f) => f), ON);
    // Half a shutter plus one frame of margin either side; the gaps between typing, the send and the reply stay still.
    expect([20, 63, 70, 78, 85, 92].map((f) => moving.has(f))).toEqual([true, false, true, false, true, false]);

    // The thread state's own typing time, send pause and keyboard drive the spans.
    const paced = project({
      durationFrames: 96,
      screen: [{ kind: 'thread', atFrame: 0, conversation: 'req', template: 'museChat', typeSeconds: 1, sendPauseSeconds: 0.5, showKeyboard: true }],
    });
    paced.participants = chat.participants;
    paced.conversations = chat.conversations;
    expect(chatSpans(paced).map((s) => [s.reason, s.from, s.to])).toEqual([
      ['muse chat typing', 12, 39],
      ['muse chat keyboard', 48, 58],
      ['muse chat message', 48, 56],
      ['muse chat message', 82, 90],
    ]);
  });
});

describe('adaptive samples for fast phone moves', () => {
  const p = project();
  const timeline = buildTimeline(p);
  const format = getFormat('9x16');

  it('keeps neighbouring sub-frames within a few pixels while the phone flies in, and the base count once it slows', () => {
    // Rises from below the frame to rest, whose top edge is cy - height / 2.
    const phone = p.beats[0] as PhoneBeat;
    const rest = getPhoneRest(phone, format);
    expect(phoneTravelPx(p, phone, format, 0, 12)).toBeCloseTo(1920 - (rest.cy - rest.height / 2), 6);
    const counts = range(0, 16).map((f) => samplesForFrame(p, timeline, f, 'phone', format, ON, shutterBounds(timeline, f, 'phone')));
    expect(counts.every((n) => n % 2 === 1 && n >= 7 && n <= MAX_ADAPTIVE_SAMPLES)).toBe(true);
    expect(counts[1]).toBe(MAX_ADAPTIVE_SAMPLES);
    expect(counts[15]).toBe(7);
    // Easing out, the count only falls after frame 1 (frame 0's shutter is clamped to the beat start, so it travels less).
    expect(counts.slice(2).every((n, i) => n <= counts[i + 1]!)).toBe(true);
    expect(counts[0]).toBeLessThan(counts[1]!);
  });

  it('counts the punch-in zoom: edges travel with the scale change', () => {
    const zoom = project({ punchIn: { startFrame: 20, durationFrames: 18, scale: 1.48, focusY: 0.17, easing: 'easeInOutCubic' } });
    const phone = zoom.beats[0] as PhoneBeat;
    const rest = getPhoneRest(phone, format);
    // Over the whole zoom the far (bottom) edge moves 0.48 × 83% of the phone's height.
    expect(phoneTravelPx(zoom, phone, format, 20, 38)).toBeCloseTo(0.48 * 0.83 * rest.height, 6);
    const tl = buildTimeline(zoom);
    const mid = samplesForFrame(zoom, tl, 29, 'phone', format, ON, shutterBounds(tl, 29, 'phone'));
    expect(mid).toBeGreaterThan(7);
    expect(samplesForFrame(zoom, tl, 40, 'phone', format, ON, shutterBounds(tl, 40, 'phone'))).toBe(7);
  });

  it('uses the base count for layers that do not draw the phone and for slow motion', () => {
    expect(samplesForFrame(p, timeline, 2, 'bubbles', format, ON, [0, 48])).toBe(7);
    expect(samplesForFrame(p, timeline, 60, 'combined', format, ON, [48, 108])).toBe(7);
    expect(adaptiveSampleCount(7, 10)).toBe(7);
    expect(adaptiveSampleCount(7, 3 * 30)).toBe(31);
    expect(adaptiveSampleCount(7, 10_000)).toBe(MAX_ADAPTIVE_SAMPLES);
    expect(adaptiveSampleCount(15, 0)).toBe(15);
  });
});

describe('hard cuts', () => {
  const p = project();
  const timeline = buildTimeline(p);

  it('keeps sub-frames inside the beat', () => {
    expect(shutterBounds(timeline, 48, 'combined')).toEqual([48, 108 - CUT_EPSILON]);
    expect(shutterBounds(timeline, 107, 'bubbles')).toEqual([48, 108 - CUT_EPSILON]);
    expect(shutterBounds(timeline, 131, 'combined')).toEqual([108, 132 - CUT_EPSILON]);
  });

  it('keeps sub-frames on one side of a screen-state cut inside a phone beat', () => {
    expect(shutterBounds(timeline, 29, 'phone')).toEqual([0, 30 - CUT_EPSILON]);
    expect(shutterBounds(timeline, 30, 'phone')).toEqual([30, 48 - CUT_EPSILON]);
    const atCut = shutterSamples(30, ON, shutterBounds(timeline, 30, 'combined'));
    expect(Math.min(...atCut.map((s) => s.time))).toBe(30);
    const beforeCut = shutterSamples(29, { samples: 7, shutterAngle: 360 }, shutterBounds(timeline, 29, 'phone'));
    expect(Math.max(...beforeCut.map((s) => s.time))).toBeLessThan(30);
  });

  it('treats a cut-style punch-in as a hard cut: no zoom motion, and no sub-frame crosses it', () => {
    const cut = project({ punchIn: { startFrame: 20, durationFrames: 0, scale: 1.48, focusY: 0.17 } });
    const tl = buildTimeline(cut);
    const phone = cut.beats[0] as PhoneBeat;
    expect(punchInCut(phone)).toBe(20);
    expect(motionSpans(cut, tl, 'phone', 'en-US').some((s) => s.reason === 'phone punch-in')).toBe(false);
    expect(phoneTravelPx(cut, phone, getFormat('9x16'), 19, 21)).toBe(0);
    expect(shutterBounds(tl, 19, 'phone')).toEqual([0, 20 - CUT_EPSILON]);
    expect(shutterBounds(tl, 20, 'combined')).toEqual([20, 30 - CUT_EPSILON]);
    // the bubbles layer doesn't draw the phone, so the phone's cut doesn't bound it
    expect(shutterBounds(tl, 20, 'bubbles')).toEqual([0, 48 - CUT_EPSILON]);
    const wide = shutterSamples(19, { samples: 7, shutterAngle: 360 }, shutterBounds(tl, 19, 'phone'));
    const zoomed = shutterSamples(20, { samples: 7, shutterAngle: 360 }, shutterBounds(tl, 20, 'phone'));
    expect(Math.max(...wide.map((s) => s.time))).toBeLessThan(20);
    expect(Math.min(...zoomed.map((s) => s.time))).toBe(20);
  });

  it('ignores a cut-style punch-in at the very start or that does not zoom', () => {
    expect(punchInCut(project({ punchIn: { startFrame: 0, durationFrames: 0, scale: 1.48 } }).beats[0] as PhoneBeat)).toBeNull();
    expect(punchInCut(project({ punchIn: { startFrame: 20, durationFrames: 0, scale: 1 } }).beats[0] as PhoneBeat)).toBeNull();
    expect(punchInCut(project({ punchIn: { startFrame: 20, durationFrames: 18, scale: 1.48 } }).beats[0] as PhoneBeat)).toBeNull();
  });
});

describe('match punch-in', () => {
  // Ramps over 14-20, cuts at 20, eases over 20-28 (all before the screen cut at 30).
  const match = project({ punchIn: { startFrame: 20, durationFrames: 0, scale: 1.8, focusY: 0.989, mode: 'match', rampFrames: 6, easeFrames: 8 } });
  const tl = buildTimeline(match);
  const phone = match.beats[0] as PhoneBeat;
  const format = getFormat('9x16');

  it('marks the ramp and the ease as motion, with a hard cut at startFrame', () => {
    expect(motionSpans(match, tl, 'phone', 'en-US').filter((s) => s.reason === 'phone match punch-in')).toEqual([
      { beatId: 'phone', reason: 'phone match punch-in', from: 14, to: 28 },
    ]);
    const moving = movingFrames(tl, motionSpans(match, tl, 'phone', 'en-US'), range(0, 48), ON);
    for (const f of range(14, 29)) expect(moving.has(f)).toBe(true);
    expect(punchInCut(phone)).toBe(20);
    expect(shutterBounds(tl, 19, 'phone')).toEqual([0, 20 - CUT_EPSILON]);
    expect(shutterBounds(tl, 20, 'combined')).toEqual([20, 30 - CUT_EPSILON]);
  });

  it('never lets a sub-frame cross the cut', () => {
    for (const shutterAngle of [180, 360]) {
      const settings = { ...ON, shutterAngle };
      for (const f of range(14, 29)) {
        const bounds = shutterBounds(tl, f, 'combined');
        const times = shutterSamples(f, { samples: samplesForFrame(match, tl, f, 'combined', format, settings, bounds), shutterAngle }, bounds).map((s) => s.time);
        if (f < 20) expect(Math.max(...times)).toBeLessThan(20);
        else expect(Math.min(...times)).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it('adds sub-frames for the zoom on each side of the cut, without counting the jump as travel', () => {
    const travel = (t0: number, t1: number) => phoneTravelPx(match, phone, format, t0, t1);
    const scale = (t: number) => phonePunchIn(phone, t, { x: 0, y: 0, width: 1, height: 1 }).scale;
    const height = getPhoneRest(phone, format).height;
    // The wide shot zooms around its center; after the cut the top edge is farthest from the focus at 0.989.
    expect(travel(18, 19)).toBeCloseTo((height / 2) * (scale(19) - scale(18)), 6);
    expect(travel(21, 22)).toBeCloseTo(0.989 * height * (scale(22) - scale(21)), 6);
    expect(travel(19.5, 20.5)).toBeCloseTo(travel(19.5, 20 - CUT_EPSILON) + travel(20, 20.5), 6);
    expect(travel(20 - 1e-3, 20 + 1e-3)).toBeLessThan(1);
    const count = (f: number) => samplesForFrame(match, tl, f, 'phone', format, ON, shutterBounds(tl, f, 'phone'));
    expect(count(20)).toBeGreaterThan(7);
    expect(count(29)).toBe(7);
  });

  it('is just a hard cut without a ramp', () => {
    const plain = project({ punchIn: { startFrame: 20, durationFrames: 0, scale: 1.8, mode: 'match', rampFrames: 0 } });
    expect(punchInCut(plain.beats[0] as PhoneBeat)).toBe(20);
    expect(motionSpans(plain, buildTimeline(plain), 'phone', 'en-US').some((s) => s.reason.includes('punch-in'))).toBe(false);
  });
});

describe('beat transitions', () => {
  it('adds 180° motion-blur spans for inTransition and outTransition on phone, scene, and card beats', () => {
    const p = project({
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 2.3, warp: 0.75 },
    });
    p.beats[1] = {
      ...p.beats[1]!,
      inTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 0.72, warp: 0.65 },
      outTransition: { kind: 'velocity', direction: 'out', durationFrames: 8, zoom: 0.68 },
    };
    p.beats[2] = {
      ...p.beats[2]!,
      inTransition: { kind: 'lens-warp', direction: 'out', durationFrames: 6, zoom: 1.85, warp: 0.6 },
    };
    const tl = buildTimeline(p);
    const all = range(0, tl.durationFrames);

    const combined = motionSpans(p, tl, 'combined', 'en-US').filter((s) => s.reason.startsWith('beat transition'));
    expect(combined).toEqual([
      { beatId: 'phone', reason: 'beat transition out', from: 40, to: 48 },
      { beatId: 'scene', reason: 'beat transition in', from: 48, to: 58 },
      { beatId: 'scene', reason: 'beat transition out', from: 100, to: 108 },
      { beatId: 'card', reason: 'beat transition in', from: 108, to: 114 },
    ]);

    // Every transition frame on combined layer is marked moving for 7-sample 180° blur.
    const moving = movingFrames(tl, combined, all, ON);
    for (const f of [...range(40, 48), ...range(48, 58), ...range(100, 108), ...range(108, 114)]) {
      expect(moving.has(f)).toBe(true);
    }

    // Layer isolation: phone layer only blurs phone transitions, bubbles layer only blurs scene transitions.
    expect(motionSpans(p, tl, 'phone', 'en-US').filter((s) => s.reason.startsWith('beat transition'))).toEqual([
      { beatId: 'phone', reason: 'beat transition out', from: 40, to: 48 },
    ]);
    expect(motionSpans(p, tl, 'bubbles', 'en-US').filter((s) => s.reason.startsWith('beat transition'))).toEqual([
      { beatId: 'scene', reason: 'beat transition in', from: 48, to: 58 },
      { beatId: 'scene', reason: 'beat transition out', from: 100, to: 108 },
    ]);

    // kind: 'none' or durationFrames: 0 adds no transition motion spans.
    const noOp = project({
      inTransition: { kind: 'none', direction: 'in', durationFrames: 8 },
      outTransition: { kind: 'lens-warp', direction: 'in', durationFrames: 0 },
    });
    expect(motionSpans(noOp, buildTimeline(noOp), 'combined', 'en-US').some((s) => s.reason.startsWith('beat transition'))).toBe(false);
  });

  it('includes CardBeat.phone entrance, hold float, space build, and adaptive sub-frame sampling', () => {
    const p = project();
    p.beats[2] = {
      id: 'card',
      type: 'card',
      durationFrames: 90,
      enabled: true,
      text: 'End',
      background: '#fff',
      color: '#000',
      fadeInFrames: 16,
      phone: {
        device: { kind: 'webgl3d', finish: 'natural-titanium', turn: { holdFloatDeg: 1 } },
        entrance: { direction: 'bottom', startFrame: 6, durationFrames: 22, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1180, height: 1520 } },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 28,
        contactShadow: false,
      },
    };
    const tl = buildTimeline(p);
    const cardStart = tl.beats[2]!.start;
    const fmt16x9 = getFormat('16x9');

    const phoneLayerSpans = motionSpans(p, tl, 'phone', 'en-US').filter((s) => s.beatId === 'card');
    expect(phoneLayerSpans.map((s) => s.reason)).toEqual(['phone entrance', 'phone hold float', 'space build']);
    expect(phoneLayerSpans[0]).toEqual({ beatId: 'card', reason: 'phone entrance', from: cardStart + 6, to: cardStart + 28 });

    const combinedSpans = motionSpans(p, tl, 'combined', 'en-US').filter((s) => s.beatId === 'card');
    expect(combinedSpans.map((s) => s.reason)).toEqual(['card fade-in', 'phone entrance', 'phone hold float', 'space build']);

    // Bubbles layer stays unaffected by composite CardBeat.phone.
    expect(motionSpans(p, tl, 'bubbles', 'en-US').filter((s) => s.beatId === 'card')).toEqual([]);

    // Fast entrance frames get adaptive sub-frame samples on combined/phone layers, then return to base after settle.
    const rising = samplesForFrame(p, tl, cardStart + 8, 'combined', fmt16x9, ON, shutterBounds(tl, cardStart + 8, 'combined'));
    const settled = samplesForFrame(p, tl, cardStart + 40, 'combined', fmt16x9, ON, shutterBounds(tl, cardStart + 40, 'combined'));
    expect(rising).toBeGreaterThan(ON.samples);
    expect(settled).toBe(ON.samples);
  });

  it('gives top-level deviceOverlays full 180° motion blur, clean mount/unmount shutter bounds, and adaptive sub-frame sampling', () => {
    const p = project();
    p.beats[2] = {
      id: 'card',
      type: 'card',
      durationFrames: 144,
      enabled: true,
      text: 'End',
      background: '#fff',
      color: '#000',
      fadeInFrames: 16,
    };
    const cardStart = 48 + 60; // 108
    const ovStart = cardStart + 44; // 152
    p.deviceOverlays = [
      {
        id: 'muse-network-phone',
        label: 'Muse Network UI (phone)',
        enabled: true,
        startFrame: ovStart,
        durationFrames: 100,
        device: { kind: 'webgl3d', finish: 'natural-titanium', turn: { holdFloatDeg: 1 } },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 24,
        contactShadow: false,
      },
    ];
    const tl = buildTimeline(p);
    const fmt16x9 = getFormat('16x9');
    const all = range(0, tl.durationFrames);

    const ovSpansPhone = motionSpans(p, tl, 'phone', 'en-US').filter((s) => s.beatId === 'muse-network-phone');
    expect(ovSpansPhone.map((s) => s.reason)).toEqual(['phone entrance', 'phone hold float', 'space build']);
    expect(ovSpansPhone[0]).toEqual({ beatId: 'muse-network-phone', reason: 'phone entrance', from: ovStart, to: ovStart + 24 });

    // Moving frames include the overlay's entrance frames and never leak before ovStart.
    const movingPhone = movingFrames(tl, ovSpansPhone, all, ON);
    expect(movingPhone.has(ovStart - 1)).toBe(false);
    expect(movingPhone.has(ovStart)).toBe(true);
    expect(movingPhone.has(ovStart + 6)).toBe(true);

    // Bubbles layer ignores deviceOverlays completely.
    expect(motionSpans(p, tl, 'bubbles', 'en-US').filter((s) => s.beatId === 'muse-network-phone')).toEqual([]);

    // Shutter bounds never cross the overlay's mount cut at ovStart.
    expect(shutterBounds(tl, ovStart - 1, 'combined')[1]).toBeCloseTo(ovStart - CUT_EPSILON, 4);
    expect(shutterBounds(tl, ovStart, 'combined')[0]).toBe(ovStart);

    // Fast entrance frames get adaptive sub-frame samples, then drop back to base after settle.
    const rising = samplesForFrame(p, tl, ovStart + 2, 'combined', fmt16x9, ON, shutterBounds(tl, ovStart + 2, 'combined'));
    const settled = samplesForFrame(p, tl, ovStart + 40, 'combined', fmt16x9, ON, shutterBounds(tl, ovStart + 40, 'combined'));
    expect(rising).toBeGreaterThan(ON.samples);
    expect(settled).toBe(ON.samples);
  });
});

describe('3D keyframe poses (dual-phone orbital focus swaps)', () => {
  const fmt16x9 = getFormat('16x9');

  it('adds motion spans, orbital arc travel, and adaptive sub-frame samples for animated Dual-Phone poses', () => {
    const p = project();
    p.beats = [
      { id: 'bg', type: 'card', durationFrames: 120, enabled: true, text: '', background: '#fff', color: '#000', fadeInFrames: 0 },
    ];
    p.deviceOverlays = [
      {
        id: 'phone-a',
        label: 'Phone A',
        enabled: true,
        startFrame: 0,
        durationFrames: 120,
        lane: 0,
        zOrder: 0,
        device: { kind: 'webgl3d', finish: 'cobalt' },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
        poses: [
          {
            id: 'swap-a',
            startFrame: 40,
            durationFrames: 16,
            easing: 'easeInOutCubic',
            layout: { '16x9': { cx: 560, cy: 560, height: 670 } },
            yawDeg: -16,
            depth: -1,
            arcX: -0.65,
            opacity: 0.55,
          },
        ],
        screen: [],
        screenStartFrame: 0,
      },
      {
        id: 'phone-b',
        label: 'Phone B',
        enabled: true,
        startFrame: 0,
        durationFrames: 120,
        lane: 1,
        zOrder: 1,
        device: { kind: 'webgl3d', finish: 'terracotta' },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: { '16x9': { cx: 1360, cy: 560, height: 670 } },
        poses: [
          { id: 'init-b', startFrame: 0, durationFrames: 0, easing: 'easeInOutCubic', depth: -1, opacity: 0.55 },
          {
            id: 'swap-b',
            startFrame: 40,
            durationFrames: 16,
            easing: 'easeInOutCubic',
            layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
            yawDeg: 6,
            depth: 0,
            arcX: 0.65,
            opacity: 1,
          },
        ],
        screen: [],
        screenStartFrame: 0,
      },
    ];

    const tl = buildTimeline(p);
    const spans = motionSpans(p, tl, 'phone', 'en-US');
    expect(spans).toEqual([
      { beatId: 'phone-a', reason: 'phone pose', from: 40, to: 56 },
      { beatId: 'phone-b', reason: 'phone pose', from: 40, to: 56 },
    ]);

    const moving = movingFrames(tl, spans, range(0, 120), ON);
    expect(moving.has(30)).toBe(false);
    expect(moving.has(40)).toBe(true);
    expect(moving.has(48)).toBe(true);
    expect(moving.has(56)).toBe(true);
    expect(moving.has(70)).toBe(false);

    // Mid-swap orbital travel raises sub-frame count above base 7; settled frames drop back to 7.
    const midSwapSamples = samplesForFrame(p, tl, 48, 'combined', fmt16x9, ON, shutterBounds(tl, 48, 'combined'));
    const settledSamples = samplesForFrame(p, tl, 70, 'combined', fmt16x9, ON, shutterBounds(tl, 70, 'combined'));
    expect(midSwapSamples).toBeGreaterThan(ON.samples);
    expect(settledSamples).toBe(ON.samples);

    // Pure orbital arcX bow (same start/end cx) still registers real pixel travel rather than cancelling out.
    const pureArc = project({
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: 540, height: 800 } },
      poses: [{ id: 'arc', startFrame: 10, durationFrames: 20, easing: 'linear', arcX: 0.5 }],
    });
    const arcPhone = pureArc.beats[0] as PhoneBeat;
    expect(phoneTravelPx(pureArc, arcPhone, fmt16x9, 10, 30)).toBeGreaterThan(300);
  });

  it('clamps shutterBounds and ignores travel across hard-cut poses (durationFrames === 0)', () => {
    const hardCut = project({
      entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
      layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
      poses: [
        { id: 'init', startFrame: 0, durationFrames: 0, easing: 'linear', depth: -1 },
        {
          id: 'snap',
          startFrame: 20,
          durationFrames: 0,
          easing: 'linear',
          layout: { '16x9': { cx: 600, cy: 540, height: 680 } },
          yawDeg: -14,
          depth: 0,
        },
      ],
    });
    const tl = buildTimeline(hardCut);
    const phone = hardCut.beats[0] as PhoneBeat;

    // Only interior hard cuts (0 < startFrame < durationFrames) trigger shutter bounds; startFrame: 0 is ignored.
    expect(poseCuts(phone.poses, phone.durationFrames)).toEqual([20]);
    expect(motionSpans(hardCut, tl, 'phone', 'en-US').some((s) => s.reason === 'phone pose')).toBe(false);
    expect(phoneTravelPx(hardCut, phone, fmt16x9, 19.5, 20.5)).toBe(0);
    expect(shutterBounds(tl, 19, 'phone')).toEqual([0, 20 - CUT_EPSILON]);
    expect(shutterBounds(tl, 20, 'combined')).toEqual([20, 30 - CUT_EPSILON]);
    // Bubbles layer does not draw the phone, so phone pose cuts do not clamp it.
    expect(shutterBounds(tl, 20, 'bubbles')).toEqual([0, 48 - CUT_EPSILON]);

    const beforeCut = shutterSamples(19, { samples: 7, shutterAngle: 360 }, shutterBounds(tl, 19, 'phone'));
    const atCut = shutterSamples(20, { samples: 7, shutterAngle: 360 }, shutterBounds(tl, 20, 'phone'));
    expect(Math.max(...beforeCut.map((s) => s.time))).toBeLessThan(20);
    expect(Math.min(...atCut.map((s) => s.time))).toBe(20);
  });

  it('skips card fade-in motion blur for reveal: staccato while preserving fadeOut and cycle blur spans', () => {
    const p = project();
    const card = p.beats[2]!;
    if (card.type !== 'card') throw new Error('Expected card beat');
    card.reveal = 'staccato';
    card.fadeInFrames = 14;
    card.fadeOut = { startFrame: 16, durationFrames: 6 };
    const tl = buildTimeline(p);
    const cardReasons = motionSpans(p, tl, 'combined', 'en-US')
      .filter((s) => s.beatId === 'card')
      .map((s) => s.reason);
    expect(cardReasons).toEqual(['card fade-out']);
  });
});
