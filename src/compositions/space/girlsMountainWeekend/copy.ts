import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

export const GIRLS_COPY = {
  title: 'Girls’ Mountain Weekend',
  yearBadge: '2027 · Oct 9–11',
  memberA: 'M',
  memberB: 'A',
  memberC: 'S',
  sharedWith: 'Shared with Ally & Sam',
  musesConnected: 'Muses connected',
  friendsCount: '3 friends',
  stayLabel: 'STAY',
  stayValue: '3 Nights',
  baseLabel: 'BASE',
  baseValue: 'Big Bear',
  datesLabel: 'DATES',
  datesValue: 'Oct 9–11',
  cabinSection: 'Cabin',
  cabinBooked: 'Booked ✓',
  cabinName: 'Pinecrest A-Frame',
  cabinMeta: '3 nights · Big Bear Lake',
  cabinBy: 'Booked by Ally · #PAF-481',
  grocerySection: 'Grocery list',
  groceryCount: '3 items',
  grocery1: 'Coffee, oat milk & pastries',
  grocery2: 'Trail mix & picnic sandwiches',
  grocery3: 'S’mores kit & sparkling cider',
  hikesSection: 'Hikes nearby',
  hikesAddedBadge: 'Added by Muse',
  hike1Name: 'Eagle Ridge Loop',
  hike1Meta: '3.4 mi · Easy · 10 min away',
  hike1Tag: 'Scenic',
  hike2Name: 'Cascade Falls Trail',
  hike2Meta: '4.8 mi · Moderate · Waterfall',
  hike2Tag: 'Popular',
  hike3Name: 'Pine Lake Overlook',
  hike3Meta: '2.1 mi · Easy · Golden hour',
  hike3Tag: 'Sunset',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Muse',
} as const;

export type GirlsCopyKey = keyof typeof GIRLS_COPY;
export type GirlsCopy = Record<GirlsCopyKey, string>;

export function girlsCopy(project: Project, locale: Locale, beatId: string | undefined): GirlsCopy {
  const out = {} as GirlsCopy;
  for (const key of Object.keys(GIRLS_COPY) as GirlsCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, GIRLS_COPY[key]);
  }
  return out;
}
