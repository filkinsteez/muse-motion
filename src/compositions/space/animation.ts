import { EASINGS } from '../../engine/easing.js';
import { revealT } from '../thread/animation.js';
import { familyHubEndFrame } from './familyHub/timeline.js';
import { figmaDecemberInvoicesEndFrame } from './figmaDecemberInvoices/timeline.js';
import { figmaFamilyGroceryEndFrame } from './figmaFamilyGrocery/timeline.js';
import { figmaFriendsTripEndFrame } from './figmaFriendsTrip/timeline.js';
import { figmaMarathonTrainingEndFrame } from './figmaMarathonTraining/timeline.js';
import { figmaQ4CampaignEndFrame } from './figmaQ4Campaign/timeline.js';
import { figmaSaturdayShoppingEndFrame } from './figmaSaturdayShopping/timeline.js';
import { figmaSkiTripCollaboratorsEndFrame } from './figmaSkiTripCollaborators/timeline.js';
import { girlsMountainWeekendEndFrame } from './girlsMountainWeekend/timeline.js';
import { invoicesEndFrame } from './invoices/timeline.js';
import { mealPlannerEndFrame } from './mealPlanner/timeline.js';
import { museNetworkEndFrame } from './museNetwork/timeline.js';
import { projectDashboardEndFrame } from './projectDashboard/timeline.js';
import { skiLiftTicketsEndFrame } from './skiLiftTickets/timeline.js';
import { skiWeekendEndFrame } from './skiWeekend/timeline.js';
import type { SpaceFlowCue } from '../../engine/schema.js';
import type { SpaceId } from './spaces.js';
import { BUILD, BUILD_ORDER } from './tokens.js';

export interface BuildStep {
  id: string;
  start: number;
  duration: number;
}

const seconds = (s: number, fps: number) => Math.max(1, Math.round(s * fps));

// Frame offsets (space clock) for each region in BUILD_ORDER; the last region waits an extra pause.
export function buildSchedule(fps: number, order: readonly string[] = BUILD_ORDER): BuildStep[] {
  const duration = seconds(BUILD.revealSeconds, fps);
  const stagger = seconds(BUILD.staggerSeconds, fps);
  const pause = seconds(BUILD.lastItemPauseSeconds, fps);
  return order.map((id, i) => ({
    id,
    start: i * stagger + (i === order.length - 1 && order.length > 1 ? pause : 0),
    duration,
  }));
}

export function buildEndFrame(fps: number, order: readonly string[] = BUILD_ORDER): number {
  return Math.max(0, ...buildSchedule(fps, order).map((s) => s.start + s.duration));
}

// Space-clock frame at which a space's payoff animation has fully landed.
export function spaceBuildEndFrame(
  space: SpaceId,
  fps: number,
  options?: { showInvitations?: boolean; flow?: readonly SpaceFlowCue[] },
): number {
  switch (space) {
    case 'figma-ski-trip-collaborators':
      return figmaSkiTripCollaboratorsEndFrame(fps, options?.flow);
    case 'figma-family-grocery':
      return figmaFamilyGroceryEndFrame(fps);
    case 'figma-marathon-training':
      return figmaMarathonTrainingEndFrame(fps);
    case 'figma-q4-campaign':
      return figmaQ4CampaignEndFrame(fps);
    case 'figma-december-invoices':
      return figmaDecemberInvoicesEndFrame(fps);
    case 'figma-saturday-shopping':
      return figmaSaturdayShoppingEndFrame(fps);
    case 'figma-friends-trip':
      return figmaFriendsTripEndFrame(fps, options?.showInvitations !== false);
    case 'project-dashboard':
      return projectDashboardEndFrame(fps);
    case 'meal-planner':
      return mealPlannerEndFrame(fps);
    case 'girls-mountain-weekend':
      return girlsMountainWeekendEndFrame(fps);
    case 'muse-network':
      return museNetworkEndFrame(fps);
    case 'family-hub':
      return familyHubEndFrame(fps);
    case 'invoices':
      return invoicesEndFrame(fps);
    case 'ski-weekend':
      return skiWeekendEndFrame(fps);
    case 'ski-lift-tickets':
      return skiLiftTicketsEndFrame(fps);
    case 'field-notebook':
      return buildEndFrame(fps);
    default: {
      const unhandled: never = space;
      throw new Error(`Unhandled SpaceId: ${String(unhandled)}`);
    }
  }
}

export interface RegionReveal {
  visible: boolean;
  opacity: number;
  shiftY: number;
}

const ease = EASINGS[BUILD.easing];

export function regionReveal(frame: number, step: BuildStep | undefined): RegionReveal {
  if (!step) return { visible: true, opacity: 1, shiftY: 0 };
  if (frame < step.start) return { visible: false, opacity: 0, shiftY: BUILD.shiftPx };
  const e = ease(revealT(frame, step.start, step.duration));
  return { visible: true, opacity: e, shiftY: BUILD.shiftPx * (1 - e) };
}
