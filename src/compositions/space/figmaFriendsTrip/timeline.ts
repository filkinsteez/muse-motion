import { resolveEasing } from '../../../engine/easing.js';
import type { Easing } from '../../../engine/schema.js';
import { revealT } from '../../thread/animation.js';

// Figma 161:1410 -> 161:4633 ("Girls' Mountain Weekend"):
// Staggered motion-design entrance (f0..32) followed by optional "3 invitations sent" banner slide-up +
// staggered collaborator avatar pops (f44..64). Stored in seconds so timing holds at any fps.
export const FIGMA_FRIENDS_STEPS = {
  navTitle: { start: 0 / 24, duration: 10 / 24 },
  cabinCard: { start: 5 / 24, duration: 13 / 24 },
  sectionTitle: { start: 10 / 24, duration: 8 / 24 },
  day1: { start: 12 / 24, duration: 10 / 24 },
  day2: { start: 15 / 24, duration: 10 / 24 },
  day3: { start: 18 / 24, duration: 10 / 24 },
  packingList: { start: 22 / 24, duration: 10 / 24 },
  invitationsBanner: { start: 44 / 24, duration: 16 / 24 },
  avatar1: { start: 48 / 24, duration: 10 / 24 },
  avatar2: { start: 51 / 24, duration: 10 / 24 },
  avatar3: { start: 54 / 24, duration: 10 / 24 },
} as const;

export type FigmaFriendsStep = keyof typeof FIGMA_FRIENDS_STEPS;
export type FigmaFriendsProgress = Record<FigmaFriendsStep, number>;

const BUILD_ONLY_STEPS: readonly FigmaFriendsStep[] = [
  'navTitle',
  'cabinCard',
  'sectionTitle',
  'day1',
  'day2',
  'day3',
  'packingList',
];

const STEP_EASING: Record<FigmaFriendsStep, Easing> = {
  navTitle: 'easeOutCubic',
  cabinCard: 'easeOutQuint',
  sectionTitle: 'easeOutCubic',
  day1: 'easeOutCubic',
  day2: 'easeOutCubic',
  day3: 'easeOutCubic',
  packingList: 'easeOutCubic',
  invitationsBanner: 'easeOutQuint',
  avatar1: 'linear',
  avatar2: 'linear',
  avatar3: 'linear',
};

function stepFrames(step: FigmaFriendsStep, fps: number): { start: number; duration: number } {
  const s = FIGMA_FRIENDS_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function figmaFriendsTripEndFrame(fps: number, showInvitations = true): number {
  const keys = showInvitations ? (Object.keys(FIGMA_FRIENDS_STEPS) as FigmaFriendsStep[]) : BUILD_ONLY_STEPS;
  return Math.max(
    ...keys.map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function figmaFriendsTripProgress(frame: number, fps: number, showInvitations = true): FigmaFriendsProgress {
  const out = {} as FigmaFriendsProgress;
  for (const step of Object.keys(FIGMA_FRIENDS_STEPS) as FigmaFriendsStep[]) {
    if (!showInvitations && !BUILD_ONLY_STEPS.includes(step)) {
      out[step] = 0;
      continue;
    }
    const f = stepFrames(step, fps);
    out[step] = resolveEasing(STEP_EASING[step])(revealT(frame, f.start, f.duration));
  }
  return out;
}

export function figmaFriendsStaticProgress(showInvitations = true): FigmaFriendsProgress {
  return {
    navTitle: 1,
    cabinCard: 1,
    sectionTitle: 1,
    day1: 1,
    day2: 1,
    day3: 1,
    packingList: 1,
    invitationsBanner: showInvitations ? 1 : 0,
    avatar1: showInvitations ? 1 : 0,
    avatar2: showInvitations ? 1 : 0,
    avatar3: showInvitations ? 1 : 0,
  };
}
