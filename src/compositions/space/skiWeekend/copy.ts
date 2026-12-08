import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

// Every visible string in the Figma frames, localizable as `space:<beatId>:<key>`. Each itinerary plan is split
// on "\n" into the card's lines (Figma sets them 5px apart), so a translation can use as many as fit.
export const SKI_COPY = {
  title: 'Ski weekend',
  dates: 'Jan 15–17',
  memberA: 'J',
  memberB: 'P',
  sharedWith: 'Shared with Priya',
  musesConnected: 'Muses connected',
  lodgingTitle: 'Lodging',
  optionsCount: '3 options',
  option1Name: 'Pine Hollow',
  option1Type: 'Cabin',
  option1Price: '$824',
  option2Name: 'Summit',
  option2Type: 'Lodge',
  option2Price: '$892',
  option3Name: 'Cedar Pass',
  option3Type: 'Chalet',
  option3Price: '$960',
  nightTotals: '2-night totals',
  booked: 'Booked ✓',
  countdown: 'In 41 days',
  bookedName: 'Pine Hollow Cabin',
  bookedTotal: '2 nights · $824 total',
  bookedEach: '$412 each',
  location: 'Truckee, CA',
  confirmation: 'Confirmation PHC-7K42',
  itineraryTitle: 'Itinerary',
  day1: 'Fri',
  day2: 'Sat',
  day3: 'Sun',
  dayEmpty: '—',
  day1Plan: 'Drive up 3 PM',
  day2Plan: 'Lesson 9 AM\nAprès 4 PM',
  day3Plan: 'Brunch,\ndrive home',
  liftTitle: 'Lift passes',
  liftPass: '2-day pass',
  liftPrice: '$239 each',
  packingTitle: 'Packing list',
  item1: 'Goggles',
  item2: 'Ski gloves',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Jollybot',
} as const;

export type SkiCopyKey = keyof typeof SKI_COPY;
export type SkiCopy = Record<SkiCopyKey, string>;

export function skiCopy(project: Project, locale: Locale, beatId: string | undefined): SkiCopy {
  const out = {} as SkiCopy;
  for (const key of Object.keys(SKI_COPY) as SkiCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, SKI_COPY[key]);
  }
  return out;
}
