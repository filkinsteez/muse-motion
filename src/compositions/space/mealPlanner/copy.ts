import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

export const MEAL_PLANNER_COPY = {
  title: 'Weekly Meal Planner',
  weekBadge: 'Dec 15 · Family',
  memberS: 'S',
  memberE: 'E',
  memberM: 'M',
  musesConnected: 'Muses connected',
  tonightEyebrow: 'Tonight',
  tonightReady: '25 min ✓',
  tonightTitle: 'Lemon Herb Salmon',
  tonightMeta: 'Roasted asparagus & wild rice',
  tonightBy: 'Planned by Muse · Serves 4',
  weekSection: 'Up next',
  weekCount: 'This week',
  day1Label: 'TUE',
  day1Title: 'Street Tacos',
  day1Meta: 'Avocado & fresh lime',
  day2Label: 'WED',
  day2Title: 'Primavera',
  day2Meta: 'Basil, peas & parmesan',
  day3Label: 'THU',
  day3Title: 'Sheet-Pan Chicken',
  day3Meta: 'Honey garlic & baby carrots',
  grocerySection: 'Grocery prep',
  groceryAddedBadge: 'Added by Muse',
  grocery1: 'Wild salmon fillets (4)',
  grocery2: 'Fresh dill, lemons & asparagus',
  grocery3: 'Corn tortillas & ripe avocados',
  menu: 'Navigation and menu access',
  more: 'More options and menu access',
  avatar: 'Muse',
} as const;

export type MealPlannerCopyKey = keyof typeof MEAL_PLANNER_COPY;
export type MealPlannerCopy = Record<MealPlannerCopyKey, string>;

export function mealPlannerCopy(project: Project, locale: Locale, beatId: string | undefined): MealPlannerCopy {
  const out = {} as MealPlannerCopy;
  for (const key of Object.keys(MEAL_PLANNER_COPY) as MealPlannerCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, MEAL_PLANNER_COPY[key]);
  }
  return out;
}
