import type { CSSProperties } from 'react';

// Figma file TKGDKdTAx6urxoYiBvgiIV, frame 41:840 "Just tracking" (Muse Network home, 393x852 logical px).
export const MUSE_NETWORK_FIGMA = {
  url: 'https://www.figma.com/design/TKGDKdTAx6urxoYiBvgiIV/Muse-Network-Launch?node-id=41-840',
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  nodeId: '41:840',
  nodeName: 'Just tracking',
} as const;

export const MN_SCREEN = {
  width: 393,
  height: 852,
  borderRadius: '55px 55px 52px 55px',
} as const;

export const MN_COLORS = {
  background: '#fcfcfc',
  textPrimary: '#111112',
  textBlack: '#000000',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  textTertiary: 'rgba(0, 7, 17, 0.37)',
  textInverted: '#ffffff',
  divider: 'rgba(0, 0, 0, 0.1)',
  mediaStroke: 'rgba(0, 0, 0, 0.06)',
  fillSecondaryElevated: '#eeeff0',
  fillPrimaryInverted: '#28292b',
  avatarBg: '#f7f7f7',
  surfaceSecondary: '#f3f4f5',
  buttonBg: '#ffffff',
  tabBarBg: 'rgba(255, 255, 255, 0.76)',
  tabBarShadow: '0px 8px 16px rgba(0, 0, 0, 0.12)',
  headerAvatarShadow: '0px 2px 8px 0px rgba(0, 0, 0, 0.08), 0px 2px 16px 0px rgba(0, 0, 0, 0.04)',
  museAvatarShadow: '-4px 0px 8px 0px rgba(0, 0, 0, 0.2)',
} as const;

const font = (fontSize: number, lineHeight: number, fontWeight: number): CSSProperties => ({
  fontSize,
  lineHeight: `${lineHeight}px`,
  fontWeight,
});

export const MN_TYPE = {
  header: font(24, 28, 500),
  earlyAccess: font(11, 13, 600),
  caption1: font(12, 16, 400),
  sectionTitle: { ...font(16, 18, 600), letterSpacing: '-0.3px' },
  botName: font(15, 20, 600),
  rowName: font(17, 22, 500),
  rowNameEmphasized: font(17, 22, 600),
  rowTime: font(17, 22, 400),
  rowBody: font(15, 20, 400),
  buttonLabel: font(15, 20, 500),
  attachmentTitle: font(15, 20, 500),
  attachmentMeta: font(13, 18, 400),
  monogram: { ...font(18, 18, 600), letterSpacing: '-0.02em' },
} as const satisfies Record<string, CSSProperties>;

export interface MonogramTone {
  readonly bg: string;
  readonly text: string;
}

export const MN_MONOGRAM_TONES = {
  lavender: { bg: '#E8DCFF', text: '#4E27A6' },
  mint: { bg: '#CFF5E4', text: '#116B4B' },
  berry: { bg: '#F2DCE7', text: '#8C2C5C' },
  sand: { bg: '#FFEBC0', text: '#734D00' },
  sky: { bg: '#DCEBFF', text: '#1E4B8F' },
  peach: { bg: '#FFE3D3', text: '#8F3A14' },
  sage: { bg: '#DCEEE0', text: '#1F4A2A' },
  slate: { bg: '#E6EAF0', text: '#354357' },
} as const satisfies Record<string, MonogramTone>;

export const MN_NAMED_MONOGRAM_TONES: Readonly<Record<string, MonogramTone>> = {
  dan: MN_MONOGRAM_TONES.lavender,
  maya: MN_MONOGRAM_TONES.mint,
  you: MN_MONOGRAM_TONES.mint,
  ally: MN_MONOGRAM_TONES.berry,
  sam: MN_MONOGRAM_TONES.sand,
  mom: MN_MONOGRAM_TONES.peach,
  paul: MN_MONOGRAM_TONES.sky,
  ed: MN_MONOGRAM_TONES.sky,
};

export const MN_MONOGRAM_FALLBACK_TONES: readonly MonogramTone[] = [
  MN_MONOGRAM_TONES.lavender,
  MN_MONOGRAM_TONES.mint,
  MN_MONOGRAM_TONES.berry,
  MN_MONOGRAM_TONES.sand,
  MN_MONOGRAM_TONES.sky,
  MN_MONOGRAM_TONES.peach,
  MN_MONOGRAM_TONES.sage,
  MN_MONOGRAM_TONES.slate,
];

export const MN_MONOGRAM = {
  ringWidth: 2,
  ringColor: '#ffffff',
  outerShadow: '0 0 0 1px rgba(0, 0, 0, 0.06)',
} as const;

export const MN_SPACE_ICON_TONES = {
  icon: { bg: '#E8F1FF', stroke: '#1E4B8F' },
  calendar: { bg: '#E7F5EC', stroke: '#1D6B43' },
  home: { bg: '#EFE8FF', stroke: '#4E27A6' },
  mountain: { bg: '#E3F0E5', stroke: '#265432' },
} as const;

export const MN_NAV = {
  paddingTop: 60,
  paddingX: 20,
  paddingBottom: 10,
  sideColWidth: 76,
  columnGap: 10,
  // Figma Leading/Trailing buttons: p-[13px] + 1px inside stroke around 20px icon = 46px outer diameter.
  buttonSize: 46,
  buttonPadding: 12,
  buttonBorderWidth: 1,
  iconSize: 20,
  avatarSize: 44,
  avatarOverlapBottom: -6,
  statusRadius: 16,
  statusPaddingX: 12,
  statusPaddingY: 8,
} as const;

export const MN_BODY = {
  top: 154,
  paddingX: 16,
} as const;

export const MN_CONNECTIONS = {
  padding: 16,
  gap: 12,
  connectSize: 60,
  connectIconSize: 20,
  connectPadRight: 10,
  itemWidth: 80,
  itemHeight: 82,
  groupHeight: 60,
  bubbleSize: 44,
  bubbleBox: 47.667,
  userLeft: 2,
  userTop: 0,
  userTiltDeg: -5,
  museLeft: 30,
  museTop: 12,
  museTiltDeg: 5,
  museBorderWidth: 1.364,
  labelTop: 66,
} as const;

export const MN_ACTIVITY = {
  headerPaddingTop: 16,
  headerPaddingLeft: 16,
  rowPadding: 16,
  rowGap: 12,
  avatarSize: 44,
  ellipsisSize: 16,
  buttonGap: 10,
  buttonPadding: 8,
  buttonRadius: 20,
  attachmentPadding: 8,
  attachmentGap: 12,
  attachmentRadius: 12,
  attachmentThumbSize: 40,
  attachmentThumbRadius: 8,
  attachmentIconRadius: 10,
} as const;

export const MN_TAB_BAR = {
  bottom: 24,
  left: 20,
  width: 354,
  padding: 4,
  tabHeight: 54,
  iconSize: 24,
  activeIconSize: 32,
} as const;

const asset = (name: string) => `assets/figma/muse-network/${name}`;

export const MN_ASSETS = {
  museJolly: asset('muse-jolly.png'),
  userNicole: asset('user-nicole.png'),
  museNicole: asset('muse-nicole.png'),
  userKatie: asset('user-katie.jpg'),
  museKatie: asset('muse-katie.png'),
  userJosh: asset('user-josh.png'),
  userSusan: asset('user-susan.jpg'),
  userSara: asset('user-sara.jpg'),
  spaceGarden: asset('space-garden.png'),
  iconPdf: asset('icon-pdf.png'),
  jollyActivity: asset('jolly-activity.png'),
  navMenu: asset('icons/nav-menu.svg'),
  navShare: asset('icons/nav-share.svg'),
  plus: asset('icons/plus.svg'),
  ellipsis: asset('icons/ellipsis.svg'),
  tabChat: asset('icons/tab-chat.svg'),
  tabNewspaper: asset('icons/tab-newspaper.svg'),
  tabLightbulb: asset('icons/tab-lightbulb.svg'),
  tabSquareCheck: asset('icons/tab-square-check.svg'),
  tabNetwork: asset('icons/tab-network.svg'),
} as const;
