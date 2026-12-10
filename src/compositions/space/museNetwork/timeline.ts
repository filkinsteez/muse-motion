import { revealT } from '../../thread/animation.js';

// Staggered 2D entrance choreography on the space clock: the base Muse Network chrome, title, "+ Connect",
// and human avatars are visible immediately (so the rising phone is never blank), then each paired Muse plush
// pops into its tilted nest in sequence and the newest Activity request row glides cleanly into place.
// Expressed in seconds so timing stays identical at any project fps.
export const MUSE_NETWORK_STEPS = {
  pair1: { start: 2 / 24, duration: 12 / 24 },
  pair2: { start: 6 / 24, duration: 12 / 24 },
  pair3: { start: 10 / 24, duration: 12 / 24 },
  activity: { start: 14 / 24, duration: 14 / 24 },
} as const;

export type MuseNetworkStep = keyof typeof MUSE_NETWORK_STEPS;
export type MuseNetworkState = 'initial' | 'connected';
export type MuseNetworkProgress = Record<MuseNetworkStep, number>;
export const MUSE_NETWORK_STATES: readonly MuseNetworkState[] = ['initial', 'connected'];

function stepFrames(step: MuseNetworkStep, fps: number): { start: number; duration: number } {
  const s = MUSE_NETWORK_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function museNetworkEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(MUSE_NETWORK_STEPS) as MuseNetworkStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function museNetworkProgress(frame: number, fps: number): MuseNetworkProgress {
  const out = {} as MuseNetworkProgress;
  for (const step of Object.keys(MUSE_NETWORK_STEPS) as MuseNetworkStep[]) {
    const f = stepFrames(step, fps);
    out[step] = revealT(frame, f.start, f.duration);
  }
  return out;
}

export const MUSE_NETWORK_STATE_PROGRESS: Record<MuseNetworkState, MuseNetworkProgress> = {
  initial: { pair1: 0, pair2: 0, pair3: 0, activity: 0 },
  connected: { pair1: 1, pair2: 1, pair3: 1, activity: 1 },
};

export function isMuseNetworkState(value: unknown): value is MuseNetworkState {
  return typeof value === 'string' && (MUSE_NETWORK_STATES as readonly string[]).includes(value);
}
