import { motionMockEndFrame, motionMockProgress, motionMockSettled, type MotionMockStep } from '../motionMockTimeline.js';

// Figma 173:4915 ("Family Grocery List · Motion mock"): staggered ease-in-out build (f0..42) with the family chips
// cascading in and the cart bar filling to 3 / 19, then each item's owner badge settles in turn (f40..66).
export const FIGMA_GROCERY_STEPS = {
  navTitle: { start: 0 / 24, duration: 12 / 24 },
  addButton: { start: 3 / 24, duration: 12 / 24 },
  familyCard: { start: 6 / 24, duration: 14 / 24 },
  chipMom: { start: 9 / 24, duration: 12 / 24 },
  chipDad: { start: 11 / 24, duration: 12 / 24 },
  chipMaya: { start: 13 / 24, duration: 12 / 24 },
  chipLeo: { start: 15 / 24, duration: 12 / 24 },
  cartFill: { start: 14 / 24, duration: 22 / 24 },
  produceHeading: { start: 12 / 24, duration: 12 / 24 },
  produceCard: { start: 14 / 24, duration: 14 / 24 },
  avocados: { start: 16 / 24, duration: 12 / 24 },
  lemons: { start: 19 / 24, duration: 12 / 24 },
  cherryTomatoes: { start: 22 / 24, duration: 12 / 24 },
  bakeryHeading: { start: 22 / 24, duration: 12 / 24 },
  bakeryCard: { start: 24 / 24, duration: 14 / 24 },
  sourdough: { start: 26 / 24, duration: 12 / 24 },
  bagels: { start: 29 / 24, duration: 12 / 24 },
  dairyHeading: { start: 30 / 24, duration: 12 / 24 },
  ownerAvocados: { start: 40 / 24, duration: 14 / 24 },
  ownerLemons: { start: 43 / 24, duration: 14 / 24 },
  ownerCherryTomatoes: { start: 46 / 24, duration: 14 / 24 },
  ownerSourdough: { start: 49 / 24, duration: 14 / 24 },
  ownerBagels: { start: 52 / 24, duration: 14 / 24 },
} as const satisfies Record<string, MotionMockStep>;

export type FigmaGroceryStep = keyof typeof FIGMA_GROCERY_STEPS;
export type FigmaGroceryProgress = Record<FigmaGroceryStep, number>;

export function figmaFamilyGroceryEndFrame(fps: number): number {
  return motionMockEndFrame(FIGMA_GROCERY_STEPS, fps);
}

export function figmaFamilyGroceryProgress(frame: number, fps: number): FigmaGroceryProgress {
  return motionMockProgress(FIGMA_GROCERY_STEPS, frame, fps);
}

export const FIGMA_GROCERY_STATIC_PROGRESS: FigmaGroceryProgress = motionMockSettled(FIGMA_GROCERY_STEPS);
