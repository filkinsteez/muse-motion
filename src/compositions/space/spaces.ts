export const SPACE_IDS = [
  'field-notebook',
  'family-hub',
  'invoices',
  'ski-weekend',
  'ski-lift-tickets',
  'muse-network',
  'girls-mountain-weekend',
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
