import { describe, expect, it } from 'vitest';
import { parseProject, safeParseProject, type Anchor, type Project, type SceneBeat } from './schema';
import { labelCharacterZones, resolveCharacterZones, sceneSpeakers } from './zones';

const ZONES = [
  { x: 0.305, y: 0.268, width: 0.152, height: 0.212 },
  { x: 0.303, y: 0.44, width: 0.157, height: 0.135 },
  { x: 0.31, y: 0.575, width: 0.155, height: 0.17 },
  { x: 0.522, y: 0.298, width: 0.148, height: 0.182 },
  { x: 0.498, y: 0.43, width: 0.18, height: 0.145 },
  { x: 0.52, y: 0.575, width: 0.11, height: 0.16 },
];

function project(opts: { zones?: unknown[]; anchors?: Record<string, Record<string, Anchor>>; lines?: { speaker: string; inFrame: number }[] } = {}): Project {
  const color = { bubbleFill: '#eee', bubbleText: '#111', label: '#333' };
  return parseProject({
    schemaVersion: 1,
    id: 'p',
    name: 'p',
    participants: [
      { id: 'muse-a', kind: 'agent', displayName: 'A', ownerLabel: 'Your Muse', color, sceneAnchors: opts.anchors?.['muse-a'] ?? { '16x9': { x: 110, y: 220, align: 'left', maxWidth: 440 } } },
      { id: 'muse-b', kind: 'agent', displayName: 'B', ownerLabel: "Dan's Muse", color, sceneAnchors: opts.anchors?.['muse-b'] ?? { '16x9': { x: 1330, y: 340, align: 'left', maxWidth: 480 } } },
    ],
    assets: [{ id: 'plate', kind: 'video', path: 'assets/plates/x.mov', width: 3852, height: 2152, fps: 24, frameCount: 241 }],
    conversations: [
      {
        id: 'pickup',
        variant: 'agent-agent',
        participants: ['muse-a', 'muse-b'],
        lines: (opts.lines ?? [{ speaker: 'muse-a', inFrame: 5 }, { speaker: 'muse-b', inFrame: 55 }, { speaker: 'muse-a', inFrame: 103 }]).map((l, i) => ({
          id: `l${i + 1}`,
          text: 'Hello there.',
          ...l,
        })),
      },
    ],
    beats: [{ id: 'scene', type: 'scene', durationFrames: 168, plate: 'plate', plateTrimInFrame: 64, conversation: 'pickup', characterZones: opts.zones ?? ZONES }],
  });
}

const scene = (p: Project) => p.beats[0] as SceneBeat;
const summary = (p: Project) => resolveCharacterZones(p, scene(p)).map((z) => `${z.index}:${z.participant}/${z.part}/${z.assignedBy}`);

describe('characterZones schema', () => {
  it('still parses plain rects (backward compatible)', () => {
    const p = project();
    expect(scene(p).characterZones[0]).toEqual(ZONES[0]);
    expect(scene(p).characterZones[0]).not.toHaveProperty('participant');
  });

  it('keeps participant and part labels through a parse round trip', () => {
    const zones = ZONES.map((z, i) => ({ ...z, participant: i < 3 ? 'muse-a' : 'muse-b', part: (['head', 'body', 'legs'] as const)[i % 3] }));
    const p = project({ zones });
    const again = parseProject(JSON.parse(JSON.stringify(p)));
    expect(scene(again).characterZones).toEqual(zones);
  });

  it('rejects an unknown part with a readable path', () => {
    const raw = JSON.parse(JSON.stringify(project()));
    raw.beats[0].characterZones[0].part = 'torso';
    const result = safeParseProject(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('beats.0.characterZones.0.part');
  });
});

describe('resolveCharacterZones', () => {
  it('assigns the unlabeled fixture zones by 16x9 anchor, with parts by vertical order', () => {
    expect(summary(project())).toEqual([
      '0:muse-a/head/anchor',
      '1:muse-a/body/anchor',
      '2:muse-a/legs/anchor',
      '3:muse-b/head/anchor',
      '4:muse-b/body/anchor',
      '5:muse-b/legs/anchor',
    ]);
  });

  it('lets labels win and spreads a label to the rest of its cluster', () => {
    const zones = ZONES.map((z, i) => (i === 3 ? { ...z, participant: 'muse-b', part: 'head' } : z));
    expect(summary(project({ zones }))).toEqual([
      '0:muse-a/head/anchor',
      '1:muse-a/body/anchor',
      '2:muse-a/legs/anchor',
      '3:muse-b/head/label',
      '4:muse-b/body/cluster',
      '5:muse-b/legs/cluster',
    ]);
  });

  it('treats an empty participant string as unlabeled', () => {
    const zones = ZONES.map((z) => ({ ...z, participant: '' }));
    expect(summary(project({ zones }))[0]).toBe('0:muse-a/head/anchor');
  });

  it('falls back to bubble sides when there is no 16x9 anchor', () => {
    const p = project({ anchors: { 'muse-a': {}, 'muse-b': {} } });
    expect(summary(p).map((s) => s.split('/')[0] + '/' + s.split('/')[2])).toEqual([
      '0:muse-a/side',
      '1:muse-a/side',
      '2:muse-a/side',
      '3:muse-b/side',
      '4:muse-b/side',
      '5:muse-b/side',
    ]);
  });

  it('puts the first speaker on the left when anchors cannot tell the characters apart', () => {
    const same = { '16x9': { x: 900, y: 200, align: 'center' as const, maxWidth: 400 } };
    const p = project({ anchors: { 'muse-a': same, 'muse-b': same }, lines: [{ speaker: 'muse-b', inFrame: 0 }, { speaker: 'muse-a', inFrame: 40 }] });
    expect(sceneSpeakers(p, scene(p))).toEqual(['muse-b', 'muse-a']);
    expect(summary(p)[0]).toBe('0:muse-b/head/order');
    expect(summary(p)[3]).toBe('3:muse-a/head/order');
  });

  it('calls a lone zone "body" and keeps manual parts', () => {
    const p = project({ zones: [{ ...ZONES[0]!, part: 'head' }, ZONES[4]] });
    expect(summary(p)).toEqual(['0:muse-a/head/anchor', '1:muse-b/body/anchor']);
  });

  it('writes explicit labels without touching the rects', () => {
    const p = project();
    const labeled = labelCharacterZones(p, scene(p));
    expect(labeled.map((z) => [z.participant, z.part])).toEqual([
      ['muse-a', 'head'],
      ['muse-a', 'body'],
      ['muse-a', 'legs'],
      ['muse-b', 'head'],
      ['muse-b', 'body'],
      ['muse-b', 'legs'],
    ]);
    expect(labeled.map(({ x, y, width, height }) => ({ x, y, width, height }))).toEqual(ZONES);
  });
});
