import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS, MotionMeter, detectEvents, groupIncidents, severityOf, type MotionEvent, type SeriesPoint } from './motion-qc';

/** Builds a series whose picture change tracks speed, as it does for one moving layer. */
function series(speeds: (number | null)[], opts: { diff?: number[]; residual?: number[]; start?: number } = {}): SeriesPoint[] {
  return speeds.map((motion, i) => ({
    frame: (opts.start ?? 0) + i,
    motion,
    diff: opts.diff?.[i] ?? (motion ?? 0) * 0.15,
    residual: opts.residual?.[i] ?? 0,
    changedFrac: 0.05,
    unexplainedFrac: 0,
  }));
}

const hold = (n: number) => new Array<number>(n).fill(0);
const steady = (n: number, v: number) => new Array<number>(n).fill(v);

/** Per-frame speeds of an eased move covering `distance` px in `frames` frames. */
function eased(distance: number, frames: number, ease: (t: number) => number): number[] {
  return Array.from({ length: frames }, (_, i) => distance * (ease((i + 1) / frames) - ease(i / frames)));
}
const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

const types = (events: MotionEvent[]) => events.map((e) => `${e.type}@${e.frame}`);

describe('detectEvents', () => {
  it('stays quiet on smooth ease-in-out moves between holds', () => {
    const speeds = [...hold(6), ...eased(600, 24, easeInOutCubic), ...hold(6), ...eased(240, 12, easeInOutCubic), ...hold(6)];
    const { events, holds } = detectEvents(series(speeds));
    expect(events).toEqual([]);
    expect(holds.length).toBe(3);
  });

  it('flags a single-frame speed spike as a pop, not also as hard start/stop or jerk', () => {
    const speeds = steady(20, 20);
    speeds[10] = 80;
    expect(types(detectEvents(series(speeds)).events)).toEqual(['pop@10']);
  });

  it('flags motion that leaves a hold at full speed (ease-out-only entrance) as a hard start', () => {
    const speeds = [...hold(6), ...eased(600, 24, easeOutCubic), ...hold(6)];
    const { events } = detectEvents(series(speeds));
    expect(types(events)).toEqual(['hard-start@6']);
    expect(events[0]!.atHold).toBe(true);
    expect(events[0]!.severity).toBe('major');
  });

  it('flags motion that slams into a hold as a hard stop', () => {
    const speeds = [...hold(6), ...eased(400, 16, easeInOutCubic).slice(0, 8), ...hold(6)];
    const { events } = detectEvents(series(speeds));
    expect(types(events)).toEqual(['hard-stop@13']);
    expect(events[0]!.atHold).toBe(true);
  });

  it('flags a repeated frame inside steady motion as stutter', () => {
    const speeds = steady(20, 20);
    speeds[10] = 0;
    expect(types(detectEvents(series(speeds)).events)).toEqual(['stutter@10']);
  });

  it('does not call a pause after an ease-out a stutter', () => {
    const speeds = [...steady(4, 20), 12, 6, 2, 0.2, 0.2, 2, 6, 12, ...steady(4, 20)];
    expect(detectEvents(series(speeds)).events.filter((e) => e.type === 'stutter')).toEqual([]);
  });

  it('flags alternating fast/slow frames as uneven cadence', () => {
    const speeds = [...steady(6, 20), 16, 24, 16, 24, 16, 24, ...steady(6, 20)];
    const { events } = detectEvents(series(speeds));
    expect(events.map((e) => e.type)).toEqual(['stutter']);
    expect(events[0]!.detail).toMatch(/uneven cadence/);
  });

  it('flags a one-frame velocity step mid-move as jerky', () => {
    expect(types(detectEvents(series([...steady(10, 20), ...steady(10, 45)])).events)).toEqual(['jerk@10']);
  });

  it('ignores speed changes the picture change does not back up (median switching between objects)', () => {
    const speeds = [...steady(10, 20), ...steady(10, 45)];
    expect(detectEvents(series(speeds, { diff: steady(20, 3) })).events).toEqual([]);
  });

  it('skips unknown-speed frames for speed checks but still catches the unmatched-change burst', () => {
    const speeds = [...steady(8, 4), null, null, ...steady(8, 4)];
    const residual = [...hold(8), 18, 15, ...hold(8)];
    const diff = [...steady(8, 0.6), 18, 15, ...steady(8, 0.6)];
    const { events } = detectEvents(series(speeds, { diff, residual }));
    expect(events.map((e) => e.type)).toEqual(['pop']);
    expect(events[0]!.range).toEqual([7, 10]);
  });

  it('lists full-frame cuts separately and does not flag them', () => {
    const points = series([...steady(10, 10), 10, ...steady(10, 10)]);
    points[10] = { ...points[10]!, diff: 60, residual: 50, changedFrac: 0.9, unexplainedFrac: 0.8 };
    const { events, cuts } = detectEvents(points);
    expect(cuts.map((c) => c.frame)).toEqual([10]);
    expect(events).toEqual([]);
  });

  it('scales speed thresholds with resolution', () => {
    const speeds = steady(20, 2);
    speeds[10] = 22;
    const diff = steady(20, 0.3);
    diff[10] = 1;
    expect(types(detectEvents(series(speeds, { diff })).events)).toEqual(['pop@10']);
    expect(detectEvents(series(speeds, { diff }), DEFAULT_THRESHOLDS, 2).events).toEqual([]);
  });

  it('reports frame numbers from the series, not array indexes', () => {
    const speeds = steady(20, 20);
    speeds[10] = 80;
    expect(types(detectEvents(series(speeds, { start: 300 })).events)).toEqual(['pop@310']);
  });
});

describe('groupIncidents', () => {
  it('groups events a couple of frames apart and keeps the worst as the headline', () => {
    const event = (frame: number, score: number): MotionEvent => ({
      type: 'jerk',
      frame,
      range: [frame - 1, frame + 1],
      score,
      severity: severityOf(score),
      detail: '',
      atHold: false,
    });
    const incidents = groupIncidents([event(10, 1.2), event(13, 3.4), event(40, 1.0)]);
    expect(incidents.map((i) => [i.id, i.range, i.frame, i.severity])).toEqual([
      [1, [9, 14], 13, 'major'],
      [2, [39, 41], 40, 'minor'],
    ]);
  });

  it('splits a chain of events rather than letting one incident outgrow a contact sheet', () => {
    const event = (frame: number): MotionEvent => ({ type: 'pop', frame, range: [frame - 1, frame + 1], score: 2, severity: 'moderate', detail: '', atHold: false });
    expect(groupIncidents([event(10), event(14), event(18), event(22)]).map((i) => i.range)).toEqual([
      [9, 15],
      [17, 23],
    ]);
  });
});

describe('MotionMeter', () => {
  const W = 480;
  const H = 270;
  /** Non-repeating value noise on a 6 px lattice, bilinear between lattice points, so sub-pixel pans are exact. */
  const lattice = (i: number, j: number) => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const noise = (u: number, v: number) => {
    const i = Math.floor(u / 6);
    const j = Math.floor(v / 6);
    const tx = u / 6 - i;
    const ty = v / 6 - j;
    const top = lattice(i, j) * (1 - tx) + lattice(i + 1, j) * tx;
    const bottom = lattice(i, j + 1) * (1 - tx) + lattice(i + 1, j + 1) * tx;
    return top * (1 - ty) + bottom * ty;
  };
  /** The texture panned horizontally by `offset` analysis px. */
  const frame = (offset: number) => {
    const data = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = Math.round(40 + 170 * noise(x - offset + 100, y));
    return data;
  };

  it.each([
    [0.4, 1.6],
    [6, 24],
  ])('measures a %s px/frame pan at analysis size as %s source px/frame', (step, expected) => {
    const meter = new MotionMeter(W, H, 1920);
    meter.push(0, frame(0));
    meter.push(1, frame(step));
    const sample = meter.push(2, frame(2 * step));
    expect(sample.motion).not.toBeNull();
    expect(sample.motion!).toBeGreaterThan(expected * 0.85);
    expect(sample.motion!).toBeLessThan(expected * 1.15);
    // Only content entering at the frame edge is left unexplained.
    expect(sample.residual).toBeLessThan(sample.diff * 0.15);
  });

  it('reports a still picture as zero motion and the first frame as unknown', () => {
    const meter = new MotionMeter(W, H, 1920);
    expect(meter.push(0, frame(3)).motion).toBeNull();
    const still = meter.push(1, frame(3));
    expect(still.motion).toBe(0);
    expect(still.diff).toBe(0);
    expect(still.changeBox).toBeNull();
  });
});
