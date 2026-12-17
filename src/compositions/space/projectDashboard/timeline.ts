import { EASINGS } from '../../../engine/easing.js';
import { revealT } from '../../thread/animation.js';
import { span } from '../familyHub/timeline.js';

// Q1 Launch Dashboard Space clock (seconds):
// Opens at 72% launch readiness; milestone 2 checks off live, sweeping the KPI donut ring
// cleanly up to 88%, updating shipped tasks to 14 / 16, and popping the "Updated by Muse" pill.
export const PROJECT_DASHBOARD_STEPS = {
  milestoneCheck: { start: 10 / 24, duration: 15 / 24 },
  ringBoost: { start: 16 / 24, duration: 24 / 24 },
  museBadge: { start: 28 / 24, duration: 14 / 24 },
  tilePop: { start: 36 / 24, duration: 16 / 24 },
} as const;

export type ProjectDashboardStep = keyof typeof PROJECT_DASHBOARD_STEPS;
export type ProjectDashboardState = 'before' | 'updated';
export type ProjectDashboardProgress = Record<ProjectDashboardStep, number>;

function stepFrames(step: ProjectDashboardStep, fps: number): { start: number; duration: number } {
  const s = PROJECT_DASHBOARD_STEPS[step];
  return { start: Math.round(s.start * fps), duration: Math.max(1, Math.round(s.duration * fps)) };
}

export function projectDashboardEndFrame(fps: number): number {
  return Math.max(
    ...(Object.keys(PROJECT_DASHBOARD_STEPS) as ProjectDashboardStep[]).map((k) => {
      const f = stepFrames(k, fps);
      return f.start + f.duration;
    }),
  );
}

export function projectDashboardProgress(frame: number, fps: number): ProjectDashboardProgress {
  const out = {} as ProjectDashboardProgress;
  for (const step of Object.keys(PROJECT_DASHBOARD_STEPS) as ProjectDashboardStep[]) {
    const f = stepFrames(step, fps);
    out[step] = revealT(frame, f.start, f.duration);
  }
  return out;
}

export function phase(t: number, from: number, to: number, ease: (x: number) => number = EASINGS.easeInOutCubic): number {
  return ease(span(t, from, to));
}

export const PROJECT_DASHBOARD_STATE_PROGRESS: Record<ProjectDashboardState, ProjectDashboardProgress> = {
  before: { milestoneCheck: 0, ringBoost: 0, museBadge: 0, tilePop: 0 },
  updated: { milestoneCheck: 1, ringBoost: 1, museBadge: 1, tilePop: 1 },
};
