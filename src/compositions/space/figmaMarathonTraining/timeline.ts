import { motionMockEndFrame, motionMockProgress, motionMockSettled, type MotionMockStep } from '../motionMockTimeline.js';

// Figma 173:5001 ("Marathon Training · Motion mock"): the lime race-day header builds line by line (f0..22), the
// three leaderboard cards cascade up (f16..36), then today's run pills land in rank order with Sara's and Ben's
// checks drawing themselves (f34..56).
export const FIGMA_MARATHON_STEPS = {
  navTitle: { start: 0 / 24, duration: 12 / 24 },
  countdown: { start: 3 / 24, duration: 12 / 24 },
  raceDate: { start: 6 / 24, duration: 12 / 24 },
  logRun: { start: 8 / 24, duration: 14 / 24 },
  leaderboardTitle: { start: 12 / 24, duration: 12 / 24 },
  rankedBy: { start: 14 / 24, duration: 12 / 24 },
  cardSara: { start: 16 / 24, duration: 14 / 24 },
  cardBen: { start: 19 / 24, duration: 14 / 24 },
  cardLauren: { start: 22 / 24, duration: 14 / 24 },
  pillSara: { start: 34 / 24, duration: 14 / 24 },
  pillBen: { start: 38 / 24, duration: 14 / 24 },
  pillLauren: { start: 42 / 24, duration: 14 / 24 },
} as const satisfies Record<string, MotionMockStep>;

export type FigmaMarathonStep = keyof typeof FIGMA_MARATHON_STEPS;
export type FigmaMarathonProgress = Record<FigmaMarathonStep, number>;

export function figmaMarathonTrainingEndFrame(fps: number): number {
  return motionMockEndFrame(FIGMA_MARATHON_STEPS, fps);
}

export function figmaMarathonTrainingProgress(frame: number, fps: number): FigmaMarathonProgress {
  return motionMockProgress(FIGMA_MARATHON_STEPS, frame, fps);
}

export const FIGMA_MARATHON_STATIC_PROGRESS: FigmaMarathonProgress = motionMockSettled(FIGMA_MARATHON_STEPS);
