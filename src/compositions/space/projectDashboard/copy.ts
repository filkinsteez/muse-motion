import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

export const PROJECT_DASHBOARD_COPY = {
  title: 'Q1 Launch',
  trendBadge: '+24%',
  statusBadge: 'On track ✓',
  memberL: 'L',
  memberK: 'K',
  memberT: 'T',
  musesConnected: 'Muses connected',
  readinessEyebrow: 'Launch readiness',
  velocityEyebrow: '7d velocity',
  velocityDelta: '+16 pts this week',
  shippedLabel: 'Shipped',
  shippedBefore: '13/16',
  shippedAfter: '14/16',
  launchLabel: 'Launch',
  launchCountdown: '3d',
  launchMeta: 'Jan 18 · 0 open',
  targetLabel: 'Launch target',
  targetValue: 'Jan 18 · 3d left',
  blockersLabel: 'Blockers',
  blockersValue: '0 open',
  tile1Label: 'Design',
  tile1Value: 'Done ✓',
  tile2Label: 'QA pass',
  tile2Value: '98%',
  tile3Label: 'Docs',
  tile3Value: 'Live',
  milestonesSection: 'Milestones',
  updatedBadge: 'Updated by Muse',
  milestone1: 'Press kit & demo reels',
  milestone2: 'App Store assets approved',
  milestone3: 'Partner launch briefing',
  milestone3Tag: 'Today · 3pm',
  activitySection: 'Activity',
  activityText: 'Muse synced App Store sign-off',
  activityTime: 'Just now',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Muse',
} as const;

export type ProjectDashboardCopyKey = keyof typeof PROJECT_DASHBOARD_COPY;
export type ProjectDashboardCopy = Record<ProjectDashboardCopyKey, string>;

export function projectDashboardCopy(
  project: Project,
  locale: Locale,
  beatId: string | undefined,
): ProjectDashboardCopy {
  const out = {} as ProjectDashboardCopy;
  for (const key of Object.keys(PROJECT_DASHBOARD_COPY) as ProjectDashboardCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, PROJECT_DASHBOARD_COPY[key]);
  }
  return out;
}
