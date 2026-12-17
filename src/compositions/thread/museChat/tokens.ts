import type { CSSProperties } from 'react';

// Figma file TKGDKdTAx6urxoYiBvgiIV, Page 1: the user-to-Muse chat flow (393x852 logical px each).
export const MUSE_CHAT_FIGMA = {
  fileKey: 'TKGDKdTAx6urxoYiBvgiIV',
  typing: { nodeId: '56:927', nodeName: 'Family hub · Typing request' },
  sent: { nodeId: '54:3475', nodeName: 'Family hub · Chat request' },
  reply: { nodeId: '56:1599', nodeName: 'Family hub · Jolly reply' },
} as const;

export const SCREEN = { width: 393, height: 852 } as const;

export const COLORS = {
  background: '#f8faf9',
  textPrimary: '#111112',
  textSecondary: 'rgba(0, 4, 9, 0.59)',
  divider: 'rgba(0, 0, 0, 0.1)',
  surface: '#ffffff',
  userBubble: '#e9eaeb',
  agentBubble: '#e9eaeb',
  sendFill: '#cbe5ff',
  tabSelected: '#eeeff0',
  cursor: '#0064d4',
  homeIndicator: '#111112',
  keyPress: 'rgba(255, 255, 255, 0.6)',
} as const;

export const FONT_VARIATION = '"DRKM" 0';
// The bubble text styles in Figma enable the `frac` feature.
export const BUBBLE_FONT_FEATURES = '"frac" 1';

export const TYPE = {
  body: { fontSize: 17, lineHeight: '22px', fontWeight: 400 },
  name: { fontSize: 15, lineHeight: '20px', fontWeight: 600 },
  eyebrow: { fontSize: 13, lineHeight: '18px', fontWeight: 400 },
} satisfies Record<string, CSSProperties>;

export const LINE_HEIGHT = 22;
export const EYEBROW_LINE_HEIGHT = 18;

// Figma strokes on the buttons, composer and tab bar sit inside the box and take no layout space, so they are
// drawn as inset rings.
export const RING = `inset 0 0 0 1px ${COLORS.divider}`;

export const HEADER = {
  top: 60,
  paddingX: 20,
  button: 46,
  buttonPadding: 13,
  iconSize: 20,
  trailingWidth: 90,
  trailingGap: 24,
  avatar: 44,
  avatarShadow: '0px 2px 8px 0px rgba(0, 0, 0, 0.08), 0px 2px 16px 0px rgba(0, 0, 0, 0.04)',
  // The name pill overlaps the avatar by 6px and pads its text by 8px.
  nameTop: 60 + 44 - 6 + 8,
  // Chromium centres the name half a pixel right of Figma's glyph position; corrected at paint time.
  nameShiftX: -0.5,
} as const;

// The message slot runs from under the header to the composer; Figma clips it at its top edge.
export const SLOT = { top: 144, paddingBottom: 10, gap: 12, paddingX: 16 } as const;

export const COMPOSER = {
  marginX: 16,
  marginY: 10,
  radius: 24,
  padding: 6,
  gap: 6,
  button: 32,
  buttonPadding: 6,
  iconSize: 20,
  height: 44,
  maxLines: 5,
} as const;

// Bottom edge of the composer block (container plus its 10px margins): on the keyboard, or on the tab bar.
export const COMPOSER_BOTTOM = { keyboard: 515, rest: 764 } as const;

export const BUBBLE = { maxWidth: 280, maxWidthWithAvatar: 252, paddingX: 16, paddingY: 12, radius: 22 } as const;

// The agent bubble is 44px for one line (Figma caps it there), so its text padding is 11px, not 12px.
export const AGENT_ROW = { gap: 8, avatar: 28, paddingY: 11, maxWidth: 325 } as const;

// Figma 145:2314 eyebrow above an agent bubble: 16px circular human avatar + 13/18 secondary text (Medium person name).
export const EYEBROW = { avatar: 16, gap: 6, paddingX: 12, paddingBottom: 4 } as const;

export const TYPING_BUBBLE = { dotSize: 6, dotGap: 4 } as const;

export const TAB_BAR = { top: 764, marginX: 24, padding: 4, tabWidth: 67.4, tabHeight: 54, iconSize: 24 } as const;

export const KEYBOARD = { top: 515, height: 337 } as const;

// x is 129.5 in Figma; Chromium snaps a fractional `left`, so it is placed at 129 and shifted at paint time.
export const HOME_INDICATOR = { x: 129, shiftX: 0.5, y: 836, width: 134, height: 5, radius: 3 } as const;

// Figma 56:1504: 2x19, centred on the 22px text line, 1.5px after the last glyph.
export const CURSOR = { width: 2, height: 19, radius: 1, gap: 1.5 } as const;

export const DEFAULT_HEADER_NAME = 'Muse';

// System placeholder copy, by primary language; anything else falls back to English.
export const COMPOSER_PLACEHOLDER: Record<string, string> = {
  en: 'Message',
  ja: 'メッセージ',
  de: 'Nachricht',
  fr: 'Message',
  es: 'Mensaje',
  pt: 'Mensagem',
};

const asset = (name: string) => `assets/figma/muse-chat/${name}`;

export const MUSE_CHAT_ASSETS = {
  // Vector groups cut from the Figma SVG export of 56:927 (text and SF Symbols outlined by Figma).
  keyboard: asset('keyboard.svg'),
  statusBar: asset('status-bar.svg'),
  // The Muse portrait Figma uses for the header and reply avatars.
  museAvatar: asset('muse-avatar.png'),
  // Native 160x160 Apple Color Emoji 👍 artwork for smooth GPU-filtered sub-pixel scaling inside Phone3D.
  thumbsUpIos: asset('emoji-thumbs-up-ios.png'),
  menu: asset('icons/menu.svg'),
  phone: asset('icons/phone.svg'),
  gift: asset('icons/gift.svg'),
  plus: asset('icons/plus.svg'),
  microphone: asset('icons/microphone.svg'),
  arrowUp: asset('icons/arrow-up.svg'),
  tabs: [
    asset('icons/tab-chat.svg'),
    asset('icons/tab-newspaper.svg'),
    asset('icons/tab-lightbulb.svg'),
    asset('icons/tab-square-check.svg'),
    asset('icons/tab-grid-shapes.svg'),
  ],
} as const;

// Crops for avatar images that are not head-and-shoulders portraits: the image is scaled by `zoom` around the
// focal point (fractions of the image), which lands in the centre of the circle.
export interface AvatarCrop {
  zoom: number;
  x: number;
  y: number;
}
export const AVATAR_CROPS: Record<string, AvatarCrop> = {
  'assets/avatars/plush-sunglasses.png': { zoom: 2.1, x: 0.5, y: 0.32 },
};

// typeSeconds, sendPauseSeconds and typeVariation are the defaults for the thread state's own `typeSeconds` /
// `sendPauseSeconds` / `typeVariation`. 2.8 s types a ~75-character line at about a character per frame at 24 fps.
export const MOTION = {
  typeSeconds: 2.8,
  sendPauseSeconds: 0.25,
  typeVariation: 0.55,
  keyboardSeconds: 10 / 24,
  keyboardEasing: 'easeOutCubic',
  composerSeconds: 6 / 24,
  composerEasing: 'easeOutCubic',
  rowSeconds: 8 / 24,
  rowEasing: 'easeOutCubic',
  rowRisePx: 10,
  sendRisePx: 24,
  rowStartScale: 0.94,
  blinkPeriodSeconds: 1,
  keyPressSeconds: 3 / 24,
} as const;
