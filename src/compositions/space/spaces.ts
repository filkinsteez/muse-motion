export const SPACE_IDS = [
  'field-notebook',
  'family-hub',
  'invoices',
  'ski-weekend',
  'ski-lift-tickets',
  'muse-network',
  'girls-mountain-weekend',
  'meal-planner',
  'project-dashboard',
  'figma-friends-trip',
  'figma-saturday-shopping',
  'figma-december-invoices',
  'figma-family-grocery',
  'figma-marathon-training',
  'figma-q4-campaign',
  'figma-ski-trip-collaborators',
] as const;
export type SpaceId = (typeof SPACE_IDS)[number];

// The original stand-in stays the default so existing `kind: 'space'` screen states render unchanged.
export const DEFAULT_SPACE: SpaceId = 'field-notebook';

export interface SpaceInfo {
  label: string;
  story: string;
  figmaNodes: string[];
  approved: boolean; // false for a capture standing in for a design the story doesn't have yet
}

export const SPACES: Record<SpaceId, SpaceInfo> = {
  'field-notebook': { label: 'Field Notebook stand-in', story: 'none (plant logger capture)', figmaNodes: ['8:702'], approved: false },
  'family-hub': { label: 'Family hub', story: 'parents / school pickup', figmaNodes: ['39:2320', '39:2346', '39:2372'], approved: true },
  invoices: { label: 'December invoices', story: 'work partners (SMB)', figmaNodes: ['39:2476', '39:2501'], approved: true },
  'ski-weekend': { label: 'Ski weekend', story: 'close friends (ski trip)', figmaNodes: ['39:2398', '39:2424', '39:2450'], approved: true },
  'ski-lift-tickets': {
    label: 'Ski weekend · Lift tickets',
    story: 'close friends (ski lift tickets)',
    figmaNodes: ['39:2398', '39:2424', '39:2450'],
    approved: true,
  },
  'muse-network': {
    label: 'Muse Network',
    story: 'end card / Muse Network home',
    figmaNodes: ['41:840'],
    approved: true,
  },
  'girls-mountain-weekend': {
    label: 'Girls’ Mountain Weekend 2027',
    story: 'friends / shared spaces (cabin, groceries, hikes)',
    figmaNodes: [],
    approved: true,
  },
  'meal-planner': {
    label: 'Weekly Meal Planner',
    story: 'family / shared spaces (weekly dinners & grocery list)',
    figmaNodes: [],
    approved: true,
  },
  'project-dashboard': {
    label: 'Q1 Launch Dashboard',
    story: 'team / shared spaces (KPI readiness & milestones)',
    figmaNodes: [],
    approved: true,
  },
  'figma-friends-trip': {
    label: 'Girls’ Mountain Weekend (Figma 161:1410)',
    story: 'friends / shared spaces (Pine Hollow Cabin + 3 invitations sent)',
    figmaNodes: ['161:1410', '161:4633'],
    approved: true,
  },
  'figma-saturday-shopping': {
    label: 'Saturday shopping (Figma 161:1601)',
    story: 'family / shared spaces (Maya & Dan shared shopping list)',
    figmaNodes: ['161:1601', '161:1622'],
    approved: true,
  },
  'figma-december-invoices': {
    label: 'December invoices (Figma 161:3916)',
    story: 'small business / shared spaces (64% collections + 2 reminders sent)',
    figmaNodes: ['161:3916', '161:3937'],
    approved: true,
  },
  'figma-family-grocery': {
    label: 'Family Grocery List (Figma 173:4915)',
    story: 'family / shared spaces (Mom, Dad, Maya & Leo shared grocery list)',
    figmaNodes: ['173:4915'],
    approved: true,
  },
  'figma-marathon-training': {
    label: 'Marathon Training (Figma 173:5001)',
    story: 'friends / shared spaces (race countdown + mileage leaderboard)',
    figmaNodes: ['173:5001'],
    approved: true,
  },
  'figma-q4-campaign': {
    label: 'Q4 Campaign Performance (Figma 173:5071)',
    story: 'small business / shared spaces (Juniper Lane 30-day revenue report)',
    figmaNodes: ['173:5071'],
    approved: true,
  },
  'figma-ski-trip-collaborators': {
    label: 'Weekend Ski Trip · Invite collaborators (Figma 170:1800)',
    story: 'shared spaces product flow (••• → invite → check Jay → 2 Collaborators → Can edit)',
    figmaNodes: ['170:1800', '59:13608', '92:2091', '59:15123', '59:15227', '59:24102', '59:24870', '59:25083', '59:25515', '59:25760'],
    approved: true,
  },
};

// Why a shared space screen counts as placeholder content (its explicit reason, else the stand-in's label), or
// null when it shows an approved design. The on-screen label, the validator and the render manifest all use this.
export function spaceStandInReason(state: { space?: SpaceId; placeholderReason?: string }): string | null {
  if (state.placeholderReason) return state.placeholderReason;
  const info = SPACES[state.space ?? DEFAULT_SPACE];
  return info.approved ? null : info.label;
}

export function isSpaceId(value: unknown): value is SpaceId {
  return typeof value === 'string' && (SPACE_IDS as readonly string[]).includes(value);
}
