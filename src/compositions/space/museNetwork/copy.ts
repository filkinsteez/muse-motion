import { screenText } from '../../../engine/videoCopy';
import type { Locale, Project } from '../../../engine/schema';
import { spaceStringKey } from '../strings';

export type MuseNetworkAvatarMode = 'photo' | 'monogram';

// Every visible string and optional display override in Figma 41:840, configurable via `space:<beatId>:<key>`.
export const MUSE_NETWORK_COPY = {
  botName: 'Jolly',
  title: 'Muse Network',
  badge: 'EARLY ACCESS',
  connect: 'Connect',
  connection1: 'Nicole Cornell',
  connection2: 'Katie Douglas',
  connection3: 'Coach Josh',
  activityTitle: 'Activity',
  requestName: 'Susan Davis',
  requestTime: '23m',
  requestBody: 'Sent you a connection request.',
  accept: 'Accept',
  ignore: 'Ignore',
  spaceName: 'Sara Murray',
  spaceTime: '4h',
  spaceBody: 'Shared a space with you and 3 others.',
  spaceCardTitle: 'Garden Command Center',
  spaceCardKind: 'Space',
  spaceImageAsset: '',
  fileName: 'Coach Josh',
  fileTime: '3d',
  fileBody: 'Shared a file with you.',
  fileCardTitle: 'trackman_Oct_25.pdf',
  fileCardKind: 'PDF',
  connectedName: 'Coach Josh',
  connectedTime: '5d',
  connectedBody: 'You are connected on Muse.',
  jollyName: 'Jolly',
  jollyTime: '1d',
  jollyBody:
    "You can talk to me now, not just type. On the Chat tab, tap the phone and I'll answer out loud — same me, same memory, just faster when your hands are busy.",
  menu: 'Navigation and menu access',
  share: 'Share and distribute content',
  more: 'More options and menu access',
  avatarMode: 'photo',
} as const;

export type MuseNetworkCopyKey = keyof typeof MUSE_NETWORK_COPY;
export type MuseNetworkCopy = Omit<Record<MuseNetworkCopyKey, string>, 'avatarMode'> & {
  avatarMode: MuseNetworkAvatarMode;
};

// Keys that may be explicitly set to "" to hide optional pairs/rows/metadata rather than falling back to Figma copy.
const ALLOW_EMPTY_KEYS: ReadonlySet<MuseNetworkCopyKey> = new Set([
  'badge',
  'connection1',
  'connection2',
  'connection3',
  'requestName',
  'requestTime',
  'spaceName',
  'spaceTime',
  'spaceCardTitle',
  'spaceCardKind',
  'spaceImageAsset',
  'fileName',
  'fileTime',
  'fileCardTitle',
  'fileCardKind',
  'connectedName',
  'connectedTime',
  'jollyName',
  'jollyTime',
]);

function rawSpaceOverride(
  project: Project,
  locale: Locale,
  beatId: string | undefined,
  key: MuseNetworkCopyKey,
): string | undefined {
  if (!beatId) return undefined;
  const fullKey = spaceStringKey(beatId, key);
  const localized = project.locales[locale]?.strings[fullKey];
  if (localized !== undefined) return localized;
  if (locale !== project.defaultLocale) {
    return project.locales[project.defaultLocale]?.strings[fullKey];
  }
  return undefined;
}

function parseAvatarMode(raw: string | undefined): MuseNetworkAvatarMode {
  return raw?.trim().toLowerCase() === 'monogram' ? 'monogram' : 'photo';
}

export function museNetworkCopy(project: Project, locale: Locale, beatId: string | undefined): MuseNetworkCopy {
  const out = {} as Record<MuseNetworkCopyKey, string>;
  for (const key of Object.keys(MUSE_NETWORK_COPY) as MuseNetworkCopyKey[]) {
    if (key === 'avatarMode') continue;
    const raw = rawSpaceOverride(project, locale, beatId, key);
    if (raw !== undefined && (raw !== '' || ALLOW_EMPTY_KEYS.has(key))) {
      const explicit = beatId && project.locales[locale]?.strings[spaceStringKey(beatId, key)] !== undefined;
      out[key] = explicit || key === 'spaceImageAsset' ? raw : screenText(locale, raw);
    } else {
      out[key] = screenText(locale, MUSE_NETWORK_COPY[key]);
    }
  }
  return {
    ...out,
    avatarMode: parseAvatarMode(rawSpaceOverride(project, locale, beatId, 'avatarMode')),
  };
}
