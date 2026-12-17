import { clamp, resolveEasing } from '../../../engine/easing.js';
import type { Easing } from '../../../engine/schema.js';
import { revealT } from '../../thread/animation.js';

// Payoff on the space clock: the hub opens in its Before state, then each Figma change lands in turn:
// the pickup gets Dan (Before → After card), the to-do checks off, the activity updates, and the heart
// reaction fills (After → Reaction). Steps are 14-16 frames at 24 fps and overlap in story order so the
// changes flow into each other; the heart waits for the activity row to settle. Seconds, so the timing holds
// at any fps.
export const FAMILY_HUB_STEPS = {
  assign: { start: 6 / 24, duration: 16 / 24 },
  todo: { start: 18 / 24, duration: 14 / 24 },
  activity: { start: 28 / 24, duration: 14 / 24 },
  reaction: { start: 42 / 24, duration: 14 / 24 },
} as const;

export type FamilyHubStep = keyof typeof FAMILY_HUB_STEPS;
export type FamilyHubState = 'before' | 'after' | 'reaction';

export interface FamilyHubProgress {
  assign: number;
  todo: number;
  activity: number;
  reaction: number;
}

const STEP_EASING: Easing = 'easeInOutCubic';

function stepFrames(step: FamilyHubStep, fps: number): { start: number; duration: number } {
  const s = FAMILY_HUB_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function familyHubEndFrame(fps: number): number {
  return Math.max(...(Object.keys(FAMILY_HUB_STEPS) as FamilyHubStep[]).map((k) => {
    const f = stepFrames(k, fps);
    return f.start + f.duration;
  }));
}

export function familyHubProgress(frame: number, fps: number): FamilyHubProgress {
  const at = (step: FamilyHubStep) => {
    const f = stepFrames(step, fps);
    return resolveEasing(STEP_EASING)(revealT(frame, f.start, f.duration));
  };
  return { assign: at('assign'), todo: at('todo'), activity: at('activity'), reaction: at('reaction') };
}

export const STATE_PROGRESS: Record<FamilyHubState, FamilyHubProgress> = {
  before: { assign: 0, todo: 0, activity: 0, reaction: 0 },
  after: { assign: 1, todo: 1, activity: 1, reaction: 0 },
  reaction: { assign: 1, todo: 1, activity: 1, reaction: 1 },
};

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Sub-range of a step: 0 before `from`, 1 after `to`, linear in between.
export const span = (t: number, from: number, to: number) => clamp((t - from) / (to - from), 0, 1);

function parseColor(color: string): [number, number, number, number] {
  if (color.startsWith('#')) {
    const n = parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`Unsupported colour ${color}`);
  const [r, g, b, a = '1'] = m[1].split(',').map((s) => s.trim());
  return [Number(r), Number(g), Number(b), Number(a)];
}

// Straight (non-premultiplied) RGBA interpolation; exact at t = 0 and t = 1.
export function mixColor(from: string, to: string, t: number): string {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const a = parseColor(from);
  const b = parseColor(to);
  const c = a.map((v, i) => lerp(v, b[i], t));
  return `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${Number(c[3].toFixed(3))})`;
}
