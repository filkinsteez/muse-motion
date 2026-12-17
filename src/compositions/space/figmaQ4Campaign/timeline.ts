import { motionMockEndFrame, motionMockProgress, motionMockSettled, type MotionMockStep } from '../motionMockTimeline.js';

// Figma 173:5071 ("Q4 Campaign Performance · Motion mock"): heading, range control and the dark revenue card build
// (f0..40) with the chart grid waiting empty, then the range thumb glides 7 days -> 30 days (f36..54) and the
// revenue line draws left to right with its gradient area following the pen (f44..74).
export const FIGMA_CAMPAIGN_STEPS = {
  navTitle: { start: 0 / 24, duration: 12 / 24 },
  rangeControl: { start: 4 / 24, duration: 14 / 24 },
  revenueCard: { start: 7 / 24, duration: 16 / 24 },
  revenueHeader: { start: 11 / 24, duration: 12 / 24 },
  chartAxes: { start: 14 / 24, duration: 14 / 24 },
  metricRoas: { start: 18 / 24, duration: 12 / 24 },
  metricAdSpend: { start: 20 / 24, duration: 12 / 24 },
  metricOrders: { start: 22 / 24, duration: 12 / 24 },
  metricCostPerOrder: { start: 24 / 24, duration: 12 / 24 },
  theRead: { start: 26 / 24, duration: 14 / 24 },
  rangeSlide: { start: 36 / 24, duration: 18 / 24 },
  chartDraw: { start: 44 / 24, duration: 30 / 24 },
} as const satisfies Record<string, MotionMockStep>;

export type FigmaCampaignStep = keyof typeof FIGMA_CAMPAIGN_STEPS;
export type FigmaCampaignProgress = Record<FigmaCampaignStep, number>;

export function figmaQ4CampaignEndFrame(fps: number): number {
  return motionMockEndFrame(FIGMA_CAMPAIGN_STEPS, fps);
}

export function figmaQ4CampaignProgress(frame: number, fps: number): FigmaCampaignProgress {
  return motionMockProgress(FIGMA_CAMPAIGN_STEPS, frame, fps);
}

export const FIGMA_CAMPAIGN_STATIC_PROGRESS: FigmaCampaignProgress = motionMockSettled(FIGMA_CAMPAIGN_STEPS);
