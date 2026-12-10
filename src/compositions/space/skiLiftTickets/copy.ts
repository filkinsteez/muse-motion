import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

// Every visible string in the Ski weekend · Lift tickets payoff, localizable as `space:<beatId>:<key>`.
export const SKI_LIFT_COPY = {
  // Phase 1: human-in-the-loop lift ticket booking confirmation
  confirmTitle: '3-Day Lift Passes',
  confirmSubtitle: 'Paul skis Fri–Sun',
  dates: 'Jan 15–17',
  dayChip1: 'Fri 15',
  dayChip2: 'Sat 16',
  dayChip3: 'Sun 17',
  travelers: 'You & Paul',
  passSummary: '2 × 3-day lift passes',
  price: '$349 each',
  ctaConfirm: 'Confirm & book',
  ctaBooked: 'Booked ✓',
  bookedNote: 'Added to Ski weekend space',
  policyNote: 'Instant pass delivery · Free cancellation',
  // Phase 2: Ski weekend Shared Space
  title: 'Ski weekend',
  sharedWith: 'Shared with Paul',
  musesConnected: 'Muses connected',
  memberA: 'M',
  memberB: 'P',
  cabinSummaryTitle: 'Pine Hollow Cabin',
  cabinSummaryMeta: 'Fri–Sun · Confirmed',
  itineraryTitle: 'Itinerary',
  day1: 'Fri',
  day2: 'Sat',
  day3: 'Sun',
  day1Plan: 'Arrive 2 PM\nAfternoon runs',
  day2Plan: 'Full-day ski\nAll-mtn pass',
  day3Plan: 'Morning runs\nDrive home',
  passBadge: 'Lift pass',
  liftTitle: 'Lift passes',
  liftPass: '3-Day Lift Passes',
  liftSub: 'You & Paul · Confirmed',
  liftPrice: '$349 each',
  liftBooked: 'Booked ✓',
  packingTitle: 'Packing list',
  item1: 'Goggles',
  item2: 'Ski gloves',
  item3: 'Helmet',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Jollybot',
} as const;

export type SkiLiftCopyKey = keyof typeof SKI_LIFT_COPY;
export type SkiLiftCopy = Record<SkiLiftCopyKey, string>;

export function skiLiftCopy(project: Project, locale: Locale, beatId: string | undefined): SkiLiftCopy {
  const out = {} as SkiLiftCopy;
  for (const key of Object.keys(SKI_LIFT_COPY) as SkiLiftCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, SKI_LIFT_COPY[key]);
  }
  return out;
}
