import type { Asset, Participant, Project } from '../../../../engine/schema';
import { COLORS, MUSE_CHAT_ASSETS, MUSE_CHAT_FIGMA } from '../tokens';

// Dev-only copy of the Figma Page 1 chat (56:927 / 54:3475 / 56:1599), used to compare the harness against the
// Figma renders. Verbatim design copy, never exported to fixtures.

export const FIGMA_TYPED_PREFIX = "Check who can cover Thursday's";

const userColor = { bubbleFill: COLORS.userBubble, bubbleText: COLORS.textPrimary, label: COLORS.textPrimary };
const museColor = { bubbleFill: COLORS.agentBubble, bubbleText: COLORS.textPrimary, label: COLORS.textPrimary };

const MUSE_ASSET: Asset = {
  id: 'figma-muse-avatar',
  kind: 'avatar',
  path: MUSE_CHAT_ASSETS.museAvatar,
  width: 1440,
  height: 1440,
  label: 'Muse portrait (Figma)',
  source: {
    type: 'figma',
    figma: {
      url: `https://www.figma.com/design/${MUSE_CHAT_FIGMA.fileKey}/Muse-Network-Launch?node-id=56-1599`,
      fileKey: MUSE_CHAT_FIGMA.fileKey,
      nodeId: MUSE_CHAT_FIGMA.reply.nodeId,
      nodeName: 'MangoJolly_Idle_0826 (Jolly avatar)',
      scale: 1,
    },
  },
};

const PARTICIPANTS: Participant[] = [
  { id: 'you', kind: 'user', displayName: 'You', ownerLabel: 'You', color: userColor, sceneAnchors: {} },
  {
    id: 'muse',
    kind: 'agent',
    displayName: 'Muse',
    ownerLabel: 'Your Muse',
    isOwnMuse: true,
    avatar: MUSE_ASSET.id,
    color: museColor,
    sceneAnchors: {},
  },
];

// The reply lands well after the default typing, send and keyboard slide settle, so the "sent" state has a still
// window.
export const FIGMA_REPLY_FRAME = 72;

export function figmaChatProject(): Project {
  const now = '2026-12-05T00:00:00.000Z';
  return {
    schemaVersion: 1,
    id: 'dev-muse-chat-figma',
    name: 'Muse chat dev: Figma Page 1 copy',
    revision: 1,
    createdAt: now,
    updatedAt: now,
    fps: 24,
    formats: ['9x16'],
    defaultLocale: 'en-US',
    locales: { 'en-US': { text: {}, timing: {}, participants: {}, strings: {} } },
    readingSpeed: { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 },
    participants: PARTICIPANTS,
    assets: [MUSE_ASSET],
    conversations: [
      {
        id: 'figma-chat',
        title: 'Figma Page 1 chat',
        variant: 'agent-user',
        participants: ['you', 'muse'],
        lines: [
          {
            id: 'figma-chat-1',
            speaker: 'you',
            text: "Check who can cover Thursday's early school pickup and update our family hub.",
            inFrame: 0,
          },
          { id: 'figma-chat-2', speaker: 'muse', text: 'On it!', inFrame: FIGMA_REPLY_FRAME },
        ],
      },
    ],
    beats: [],
  };
}
