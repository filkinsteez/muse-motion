import type { Locale, Project } from '../../../engine/schema';
import { spaceText } from '../strings';

// Every visible string in Figma 41:840, localizable via `space:<beatId>:<key>`.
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
} as const;

export type MuseNetworkCopyKey = keyof typeof MUSE_NETWORK_COPY;
export type MuseNetworkCopy = Record<MuseNetworkCopyKey, string>;

export function museNetworkCopy(project: Project, locale: Locale, beatId: string | undefined): MuseNetworkCopy {
  const out = {} as MuseNetworkCopy;
  for (const key of Object.keys(MUSE_NETWORK_COPY) as MuseNetworkCopyKey[]) {
    out[key] = spaceText(project, locale, beatId, key, MUSE_NETWORK_COPY[key]);
  }
  return out;
}
