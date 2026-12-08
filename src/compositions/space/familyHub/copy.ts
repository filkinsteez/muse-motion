import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

// Every visible string in the Figma frames, localizable as `space:<beatId>:<key>`.
export const FAMILY_HUB_COPY = {
  title: 'Family hub',
  memberA: 'M',
  memberB: 'D',
  sharedWith: 'Shared with Dan',
  musesConnected: 'Muses connected',
  pickupLabel: 'Early pickup',
  pickupTime: '1:30 PM',
  pickupDay: 'Thu',
  pickupDate: '10',
  unassignedMark: '?',
  needsSomeone: 'Needs someone',
  assigned: 'Dan’s picking up',
  weekTitle: 'This week',
  weekRange: 'Dec 7–13',
  weekday1: 'Mon',
  weekday2: 'Tue',
  weekday3: 'Wed',
  weekday4: 'Thu',
  weekday5: 'Fri',
  weekday6: 'Sat',
  weekday7: 'Sun',
  weekdate1: '7',
  weekdate2: '8',
  weekdate3: '9',
  weekdate4: '10',
  weekdate5: '11',
  weekdate6: '12',
  weekdate7: '13',
  todosTitle: 'To-dos',
  todo1: 'Cover Thursday pickup',
  todo2: 'Book dentist',
  todo3: 'Groceries for Saturday',
  activityTitle: 'Activity',
  activityBefore: 'Maya added early pickup',
  activityAfter: 'Both Muses sorted pickup',
  reactionCount: '1',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Jollybot',
} as const;

export type FamilyHubCopyKey = keyof typeof FAMILY_HUB_COPY;
export type FamilyHubCopy = Record<FamilyHubCopyKey, string>;

export function familyHubCopy(project: Project, locale: Locale, beatId: string | undefined): FamilyHubCopy {
  const out = {} as FamilyHubCopy;
  for (const key of Object.keys(FAMILY_HUB_COPY) as FamilyHubCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, FAMILY_HUB_COPY[key]);
  }
  return out;
}
