import type { Asset, Participant, Project } from '../../../engine/schema';
import type { ResolvedLine } from '../../../engine/timeline';
import { FIGMA_SOURCE } from '../tokens';

// Dev-only copy of the Figma 0:106 content, used to compare the harness against the Figma screenshot.
// It is verbatim design copy (not fixture or product copy) and is never exported.

const color = { bubbleFill: '#f3f4f5', bubbleText: '#111112', label: '#111112' };

// The frame's literal title (typo included), so pixel diffs against the Figma render stay valid.
export const FIGMA_TITLE = 'Conversion history';

const figmaSource = (nodeName: string): Asset['source'] => ({
  type: 'figma',
  figma: { url: FIGMA_SOURCE.url, fileKey: FIGMA_SOURCE.fileKey, nodeId: FIGMA_SOURCE.nodeId, nodeName, scale: 1 },
});

export const FIGMA_DEV_ASSETS: Asset[] = [
  {
    id: 'avatar-jollybot',
    kind: 'avatar',
    path: 'assets/figma/avatars/jollybot.png',
    width: 1600,
    height: 1600,
    label: 'Jollybot avatar',
    source: figmaSource('black_cat_figure 2 (0:113)'),
  },
  {
    id: 'avatar-nomos',
    kind: 'avatar',
    path: 'assets/figma/avatars/nomos.png',
    width: 1600,
    height: 1600,
    label: 'Nomos avatar',
    source: figmaSource('black_cat_figure 2 (0:121)'),
  },
];

export const FIGMA_DEV_PARTICIPANTS: Participant[] = [
  {
    id: 'jollybot',
    kind: 'agent',
    displayName: 'Jollybot',
    ownerLabel: 'Your Muse',
    isOwnMuse: true,
    avatar: 'avatar-jollybot',
    color,
    sceneAnchors: {},
  },
  {
    id: 'nomos',
    kind: 'agent',
    displayName: 'Nomos',
    ownerLabel: 'Nicole’s Muse',
    avatar: 'avatar-nomos',
    color,
    sceneAnchors: {},
  },
];

const FIRST_MESSAGE = [
  "Morning. Two things from Alex's side this week that touch you both:",
  '',
  '1. Sensei, Dec 4–7 — the trip moved off the November dates, and the tee times I requested (Sat 8:00am, Sun 12:30pm) need re-confirming for the new dates. Before I re-email the concierge: does Saturday morning / Sunday afternoon golf still work on your end, or should I ask for different windows?',
  "2. Wed Oct 14 — Alex is at Pebble through the awards luncheon (ends ~1pm), and your Old Post Office dinner is that evening in Burlingame. What time's the reservation? I want to check whether he can realistically drive back in time, or if we should talk timing.",
  '',
  "Also flagging: the new Model Y is due sometime Oct/Nov — no firm date yet, I'll pass it along when there is one.",
].join('\n');

export const FIGMA_DEV_LINES = [
  { id: 'figma-1', speaker: 'jollybot', timestamp: '8:38am', inFrame: 0, text: FIRST_MESSAGE },
  {
    id: 'figma-2',
    speaker: 'nomos',
    timestamp: '8:40am',
    inFrame: 24,
    text: "Those times work ok for golf. I'll let Nikki know she can book her spa treatments around those same times. ",
  },
  {
    id: 'figma-3',
    speaker: 'jollybot',
    timestamp: '9:32am',
    inFrame: 48,
    text: "Perfect — I'll re-email the concierge to re-confirm Sat Dec 5, 8:00am and Sun Dec 6, 12:30pm. Good to know on the spa timing — so you're both occupied Saturday morning and Sunday midday. I'll note that in the trip plan.",
  },
];

export function figmaDevProject(opts: { typing?: boolean } = {}): Project {
  const now = '2026-12-04T00:00:00.000Z';
  return {
    schemaVersion: 1,
    id: 'dev-thread-figma',
    name: 'Thread dev: Figma 0:106 copy',
    revision: 1,
    createdAt: now,
    updatedAt: now,
    fps: 24,
    formats: ['9x16'],
    defaultLocale: 'en-US',
    locales: { 'en-US': { text: {}, timing: {}, participants: {}, strings: {} } },
    readingSpeed: { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 },
    participants: FIGMA_DEV_PARTICIPANTS,
    assets: FIGMA_DEV_ASSETS,
    conversations: [
      {
        id: 'figma',
        title: 'Figma 0:106',
        variant: 'agent-agent',
        participants: FIGMA_DEV_PARTICIPANTS.map((p) => p.id),
        lines: FIGMA_DEV_LINES.map((line) => ({ ...line, typing: opts.typing || undefined })),
      },
    ],
    beats: [],
  };
}

export function figmaDevLines(opts: { typing?: boolean } = {}): ResolvedLine[] {
  return FIGMA_DEV_LINES.map((line, index) => ({
    id: line.id,
    index,
    speaker: FIGMA_DEV_PARTICIPANTS.find((p) => p.id === line.speaker)!,
    text: line.text,
    inFrame: line.inFrame,
    outFrame: 100000,
    timestamp: line.timestamp,
    typing: Boolean(opts.typing),
  }));
}
