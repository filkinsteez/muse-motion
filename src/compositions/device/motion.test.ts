import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../engine/formats';
import type { PhoneBeat, PhoneMove, PhonePunchIn } from '../../engine/schema';
import { matchFrames, offscreenOffset, phoneMotion, phonePunchIn, punchInMode, resolvePunchInForFormat, type PhonePunchInState } from './motion';

const format = FORMATS['9x16'];
const bounds = { x: 150, y: 100, width: 780, height: 1600 };

function makeBeat(partial: Partial<PhoneBeat> = {}): PhoneBeat {
  return {
    id: 'phone',
    type: 'phone',
    durationFrames: 96,
    device: { kind: 'placeholder' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
    layout: {},
    screen: [],
    screenStartFrame: 24,
    background: { kind: 'transparent' },
    ...partial,
  };
}

function entrance(partial: Partial<PhoneMove>): PhoneMove {
  return { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint', ...partial };
}

describe('offscreenOffset', () => {
  it('clears the frame on every side', () => {
    const bottom = offscreenOffset('bottom', bounds, format);
    expect(bounds.y + bottom.y).toBeGreaterThanOrEqual(format.height);
    const top = offscreenOffset('top', bounds, format);
    expect(bounds.y + bounds.height + top.y).toBeLessThanOrEqual(0);
    const left = offscreenOffset('left', bounds, format);
    expect(bounds.x + bounds.width + left.x).toBeLessThanOrEqual(0);
    const right = offscreenOffset('right', bounds, format);
    expect(bounds.x + right.x).toBeGreaterThanOrEqual(format.width);
    expect(offscreenOffset('none', bounds, format)).toEqual({ x: 0, y: 0 });
  });
});

describe('phoneMotion', () => {
  it('starts fully off-screen and settles exactly at rest', () => {
    const beat = makeBeat();
    const first = phoneMotion(beat, 0, bounds, format);
    expect(bounds.y + first.y).toBeGreaterThanOrEqual(format.height);
    expect(first.arrival).toBe(0);
    expect(phoneMotion(beat, 20, bounds, format)).toEqual({ x: 0, y: 0, arrival: 1, departure: 0 });
    expect(phoneMotion(beat, 95, bounds, format)).toEqual({ x: 0, y: 0, arrival: 1, departure: 0 });
  });

  it('moves smoothly without rounding jitter, decelerates, and never overshoots', () => {
    const beat = makeBeat();
    let previous = Infinity;
    let previousStep = Infinity;
    for (let f = 0; f <= 30; f++) {
      const { x, y } = phoneMotion(beat, f, bounds, format);
      expect(x).toBe(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(previous);
      if (previous !== Infinity) {
        const step = previous - y;
        expect(step).toBeLessThanOrEqual(previousStep + 1e-6);
        previousStep = step;
      }
      previous = y;
    }

    // Sub-frame fractional samples vary smoothly for motion blur
    const a = phoneMotion(beat, 4.0, bounds, format).y;
    const b = phoneMotion(beat, 4.25, bounds, format).y;
    const c = phoneMotion(beat, 4.5, bounds, format).y;
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
  });

  it('waits off-screen until the entrance starts', () => {
    const beat = makeBeat({ entrance: entrance({ startFrame: 10 }) });
    expect(phoneMotion(beat, 5, bounds, format).y).toBe(phoneMotion(beat, 10, bounds, format).y);
    expect(bounds.y + phoneMotion(beat, 5, bounds, format).y).toBeGreaterThanOrEqual(format.height);
    expect(phoneMotion(beat, 30, bounds, format).y).toBe(0);
  });

  it('enters from the requested side', () => {
    const top = phoneMotion(makeBeat({ entrance: entrance({ direction: 'top' }) }), 0, bounds, format);
    expect(bounds.y + bounds.height + top.y).toBeLessThanOrEqual(0);
    const left = phoneMotion(makeBeat({ entrance: entrance({ direction: 'left' }) }), 0, bounds, format);
    expect(bounds.x + bounds.width + left.x).toBeLessThanOrEqual(0);
    expect(left.y).toBe(0);
    const right = phoneMotion(makeBeat({ entrance: entrance({ direction: 'right' }) }), 0, bounds, format);
    expect(bounds.x + right.x).toBeGreaterThanOrEqual(format.width);
  });

  it("appears at rest for direction 'none'", () => {
    const beat = makeBeat({ entrance: entrance({ direction: 'none' }) });
    for (const f of [0, 5, 20, 90]) expect(phoneMotion(beat, f, bounds, format)).toMatchObject({ x: 0, y: 0, arrival: 1 });
  });

  it('cuts in when the entrance has no duration', () => {
    const beat = makeBeat({ entrance: entrance({ startFrame: 8, durationFrames: 0 }) });
    expect(bounds.y + phoneMotion(beat, 7, bounds, format).y).toBeGreaterThanOrEqual(format.height);
    expect(phoneMotion(beat, 8, bounds, format).y).toBe(0);
  });

  it('plays the exit as the entrance in reverse', () => {
    const beat = makeBeat({ exit: { direction: 'bottom', startFrame: 70, durationFrames: 20, easing: 'easeOutQuint' } });
    expect(phoneMotion(beat, 70, bounds, format).y).toBe(0);
    expect(bounds.y + phoneMotion(beat, 90, bounds, format).y).toBeGreaterThanOrEqual(format.height);
    for (let k = 0; k <= 20; k++) {
      expect(phoneMotion(beat, 70 + k, bounds, format).y).toBeCloseTo(phoneMotion(beat, 20 - k, bounds, format).y, 9);
    }
  });

  it('ignores an exit with direction none', () => {
    const beat = makeBeat({ exit: { direction: 'none', startFrame: 70, durationFrames: 20, easing: 'easeOutQuint' } });
    expect(phoneMotion(beat, 90, bounds, format)).toMatchObject({ x: 0, y: 0, departure: 0 });
  });
});

describe('phonePunchIn', () => {
  const restRect = { x: 215, y: 280, width: 650, height: 1360 };

  it('returns identity when punchIn is absent or before startFrame', () => {
    expect(phonePunchIn(makeBeat(), 50, restRect)).toEqual({ scale: 1, offsetX: 0, offsetY: 0, progress: 0 });
    const beat = makeBeat({ punchIn: { startFrame: 60, durationFrames: 18, scale: 1.48, focusY: 0.23 } });
    expect(phonePunchIn(beat, 60, restRect)).toEqual({ scale: 1, offsetX: 0, offsetY: 0, progress: 0 });
  });

  it('pins the focus point in viewport coordinates and interpolates continuously on fractional frames', () => {
    const beat = makeBeat({ punchIn: { startFrame: 60, durationFrames: 18, scale: 1.48, focusY: 0.23, focusX: 0.5 } });
    const restFocusY = restRect.y + 0.23 * restRect.height;

    const mid1 = phonePunchIn(beat, 69, restRect);
    const mid2 = phonePunchIn(beat, 69.25, restRect);
    const end = phonePunchIn(beat, 78, restRect);

    expect(mid1.progress).toBeCloseTo(0.5, 6);
    expect(mid2.scale).toBeGreaterThan(mid1.scale);
    expect(end.scale).toBeCloseTo(1.48, 8);
    expect(end.progress).toBe(1);

    // Verify focus point stays pinned at restFocusY at both mid and end
    for (const s of [mid1, mid2, end]) {
      const newCy = restRect.y + restRect.height / 2 + s.offsetY;
      const newH = restRect.height * s.scale;
      const newFocusY = newCy - newH / 2 + 0.23 * newH;
      expect(newFocusY).toBeCloseTo(restFocusY, 8);
    }
  });
});

describe('punchInMode', () => {
  it('defaults to cut without a duration and zoom with one; a zoom with no duration is a cut', () => {
    expect(punchInMode({ startFrame: 10, durationFrames: 0, scale: 1.5 })).toBe('cut');
    expect(punchInMode({ startFrame: 10, durationFrames: 18, scale: 1.5 })).toBe('zoom');
    expect(punchInMode({ startFrame: 10, durationFrames: 18, scale: 1.5, mode: 'cut' })).toBe('cut');
    expect(punchInMode({ startFrame: 10, durationFrames: 0, scale: 1.5, mode: 'zoom' })).toBe('cut');
    expect(punchInMode({ startFrame: 10, durationFrames: 0, scale: 1.5, mode: 'match' })).toBe('match');
  });

  it('jumps at startFrame for an explicit cut, even with a duration set', () => {
    const beat = makeBeat({ punchIn: { startFrame: 40, durationFrames: 18, scale: 1.5, mode: 'cut' } });
    expect(phonePunchIn(beat, 39.99, { x: 0, y: 0, width: 600, height: 1300 }).scale).toBe(1);
    expect(phonePunchIn(beat, 40, { x: 0, y: 0, width: 600, height: 1300 }).scale).toBe(1.5);
  });
});

describe('match punch-in', () => {
  const restRect = { x: 215, y: 280, width: 650, height: 1360 };
  // Ramps over 34-40, cuts at 40, eases over 40-50 into 1.8× on the bottom of the phone.
  const punchIn: PhonePunchIn = { startFrame: 40, durationFrames: 0, scale: 1.8, focusY: 0.989, focusX: 0.5, mode: 'match' };
  const at = (frame: number, p: PhonePunchIn = punchIn) => phonePunchIn(makeBeat({ punchIn: p }), frame, restRect);
  const ln = (frame: number, p?: PhonePunchIn) => Math.log(at(frame, p).scale);
  // d ln(scale)/df just before and just after `frame`.
  const h = 1e-6;
  const speedInto = (frame: number, p?: PhonePunchIn) => (ln(frame - h, p) - ln(frame - 2 * h, p)) / h;
  const speedOutOf = (frame: number, p?: PhonePunchIn) => (ln(frame + h, p) - ln(frame, p)) / h;
  const steps = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ln(from + i + 1) - ln(from + i));
  const rest = { scale: 1, offsetX: 0, offsetY: 0, progress: 0 };

  it('holds at rest until the ramp, then pushes the wide shot in around its center, speeding up into the cut', () => {
    expect(matchFrames(punchIn)).toEqual({ ramp: 6, ease: 10 });
    expect(at(20)).toEqual(rest);
    expect(at(34)).toEqual(rest);
    const ramp = steps(34, 39);
    expect(ramp.every((s, i) => s > 0 && (i === 0 || s > ramp[i - 1]!))).toBe(true);
    for (const f of [35, 37, 39, 39.75, 40 - 1e-9]) {
      expect(at(f).scale).toBeGreaterThan(1);
      expect(at(f).offsetX).toBe(0);
      expect(at(f).offsetY).toBe(0);
    }
    expect(at(40 - 1e-9).scale).toBeCloseTo(1.8 ** 0.2, 6);
  });

  it("velocity-cuts at startFrame: jumps over half the zoom onto the focus, already moving at the ramp's speed", () => {
    const before = at(40 - 1e-9);
    const after = at(40);
    expect(after.scale).toBeCloseTo(1.8 ** 0.76, 9);
    expect((Math.log(after.scale) - Math.log(before.scale)) / Math.log(1.8)).toBeGreaterThan(0.5);
    expect(after.scale).toBeLessThan(1.8);
    expect(after.offsetY).toBeCloseTo((0.5 - 0.989) * restRect.height * (after.scale - 1), 9);
    const speed = (3 * 0.2 * Math.log(1.8)) / 6;
    expect(speedInto(40)).toBeCloseTo(speed, 5);
    expect(speedOutOf(40)).toBeCloseTo(speed, 5);
  });

  it('eases out to a stop exactly on scale at startFrame + easeFrames, then holds', () => {
    const ease = steps(40, 50);
    expect(ease.every((s, i) => s > 0 && (i === 0 || s < ease[i - 1]!))).toBe(true);
    expect(speedInto(50)).toBeCloseTo(0, 5);
    expect(at(50).scale).toBe(1.8);
    expect(at(50).progress).toBe(1);
    expect(at(70)).toEqual(at(50));
  });

  it('keeps the focus point pinned from the cut on, through the ease and the hold', () => {
    // Where (focusX 0.5, focusY 0.989) on the phone lands on screen.
    const focus = (s: PhonePunchInState) => ({
      x: restRect.x + restRect.width / 2 + s.offsetX,
      y: restRect.y + restRect.height / 2 + s.offsetY + (0.989 - 0.5) * restRect.height * s.scale,
    });
    for (const f of [40, 41.5, 44.25, 50, 60]) {
      expect(focus(at(f)).x).toBeCloseTo(restRect.x + 0.5 * restRect.width, 8);
      expect(focus(at(f)).y).toBeCloseTo(restRect.y + 0.989 * restRect.height, 8);
    }
  });

  it('follows rampFrames and easeFrames, shortens a ramp that would start before the beat, and keeps the speeds matched', () => {
    const long: PhonePunchIn = { ...punchIn, rampFrames: 12, easeFrames: 6 };
    expect(at(28, long).scale).toBe(1);
    expect(at(29, long).scale).toBeGreaterThan(1);
    expect(speedOutOf(40, long)).toBeCloseTo(speedInto(40, long), 5);
    expect(at(46, long).scale).toBe(1.8);

    const early: PhonePunchIn = { ...punchIn, startFrame: 3 };
    expect(matchFrames(early)).toEqual({ ramp: 3, ease: 10 });
    expect(at(0, early).scale).toBe(1);
    expect(speedOutOf(3, early)).toBeCloseTo(speedInto(3, early), 5);
    expect(at(13, early).scale).toBe(1.8);
  });

  it('is a plain cut without a ramp, and ramps then cuts straight to scale without an ease', () => {
    const noRamp: PhonePunchIn = { ...punchIn, rampFrames: 0 };
    expect(at(40 - 1e-9, noRamp).scale).toBe(1);
    expect(at(40, noRamp).scale).toBe(1.8);
    const noEase: PhonePunchIn = { ...punchIn, easeFrames: 0 };
    expect(at(39, noEase).scale).toBeGreaterThan(1);
    expect(at(40, noEase).scale).toBe(1.8);
  });

  it('pulls out the same way when scale is below 1', () => {
    const out: PhonePunchIn = { ...punchIn, scale: 0.7 };
    expect(at(39, out).scale).toBeLessThan(1);
    expect(at(40, out).scale).toBeLessThan(at(40 - 1e-9, out).scale);
    expect(at(40, out).scale).toBeGreaterThan(0.7);
    expect(speedOutOf(40, out)).toBeCloseTo(speedInto(40, out), 5);
    expect(at(50, out).scale).toBe(0.7);
  });

  it('resolves per-format framing overrides independently for 16x9 vs 9x16', () => {
    const perFmt: PhonePunchIn = {
      startFrame: 40,
      durationFrames: 0,
      scale: 1.8,
      focusX: 0.5,
      focusY: 0.98,
      yawDeg: 11,
      pitchDeg: 7,
      rollDeg: -2.5,
      mode: 'match',
      formats: {
        '16x9': { scale: 1.45, focusX: 0.48, focusY: 0.65, yawDeg: -14, pitchDeg: 5, rollDeg: 2 },
      },
    };
    expect(resolvePunchInForFormat(perFmt, '9x16')).toEqual({
      scale: 1.8,
      focusX: 0.5,
      focusY: 0.98,
      yawDeg: 11,
      pitchDeg: 7,
      rollDeg: -2.5,
    });
    expect(resolvePunchInForFormat(perFmt, '16x9')).toEqual({
      scale: 1.45,
      focusX: 0.48,
      focusY: 0.65,
      yawDeg: -14,
      pitchDeg: 5,
      rollDeg: 2,
    });

    const beat = makeBeat({ punchIn: perFmt });
    const p9 = phonePunchIn(beat, 50, restRect, '9x16');
    const p16 = phonePunchIn(beat, 50, restRect, '16x9');
    expect(p9.scale).toBeCloseTo(1.8, 6);
    expect(p16.scale).toBeCloseTo(1.45, 6);
    expect(p9.offsetY).toBeCloseTo((0.5 - 0.98) * restRect.height * 0.8, 6);
    expect(p16.offsetY).toBeCloseTo((0.5 - 0.65) * restRect.height * 0.45, 6);
  });

  it('keeps long full-clip match ease alive across the final 2 seconds while preserving exact C1 velocity match at cut', () => {
    const fullClip: PhonePunchIn = {
      startFrame: 35,
      durationFrames: 0,
      scale: 1.8,
      focusX: 0.5,
      focusY: 0.989,
      mode: 'match',
      rampFrames: 16,
      easeFrames: 96,
    };
    const beat = makeBeat({ durationFrames: 131, punchIn: fullClip });
    const sAt = (f: number) => phonePunchIn(beat, f, restRect).scale;
    const lnBeat = (f: number) => Math.log(sAt(f));

    expect((lnBeat(35 + h) - lnBeat(35)) / h).toBeCloseTo((lnBeat(35 - h) - lnBeat(35 - 2 * h)) / h, 5);

    // Strictly monotonic across every single post-cut frame (f35..f130)
    for (let f = 35; f < 130; f++) {
      expect(sAt(f + 1)).toBeGreaterThan(sAt(f));
    }

    // Last 48 frames (2s, f83..f130) and last 24 frames (1s, f107..f130) sustain perceptible studio cruise
    const deltaLast48Pct = (sAt(130) / sAt(83) - 1) * 100;
    const deltaLast24Pct = (sAt(130) / sAt(107) - 1) * 100;
    expect(deltaLast48Pct).toBeGreaterThan(2.0);
    expect(deltaLast24Pct).toBeGreaterThan(1.0);
    expect(sAt(131)).toBe(1.8);
  });

  it('keeps full-clip ease-out zoom push-ins smoothly alive through the final 48 frames across 68f, 96f, and 120f clips', () => {
    for (const durationFrames of [68, 96, 120]) {
      const beat = makeBeat({
        durationFrames,
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'easeOutQuint' },
        punchIn: {
          mode: 'zoom',
          startFrame: 0,
          durationFrames,
          scale: 1.045,
          focusX: 0.5,
          focusY: 0.35,
          easing: 'easeOutCubic',
        },
      });
      const sAt = (f: number) => phonePunchIn(beat, f, restRect).scale;
      let prevStep = Infinity;
      for (let f = 0; f < durationFrames - 1; f++) {
        const step = sAt(f + 1) - sAt(f);
        expect(step).toBeGreaterThan(0);
        expect(step).toBeLessThanOrEqual(prevStep + 1e-12);
        prevStep = step;
      }
      const fStart48 = durationFrames - 48;
      const fStart24 = durationFrames - 24;
      const last48Pct = (sAt(durationFrames - 1) / sAt(fStart48) - 1) * 100;
      const last24Pct = (sAt(durationFrames - 1) / sAt(fStart24) - 1) * 100;
      expect(last48Pct).toBeGreaterThan(1.2);
      expect(last24Pct).toBeGreaterThan(0.55);
      // Final-frame step remains at least 40% of initial step (never dead-stops)
      const firstStep = sAt(1) - sAt(0);
      const finalStep = sAt(durationFrames - 1) - sAt(durationFrames - 2);
      expect(finalStep / firstStep).toBeGreaterThan(0.4);
    }
  });
});
