import { describe, expect, it } from 'vitest';
import { DEFAULT_READING_SPEED, TYPING_LEAD_FRAMES } from './defaults';
import {
  alignmentScore,
  applyTimingEdits,
  bestPlateTrim,
  magnetSnap,
  snapLinesForBeat,
  snapLinesToReactions,
  timingEdits,
  type MotionData,
  type MotionEvent,
  type SnapLine,
  type SnapOptions,
} from './motion';
import { minReadFrames } from './readingTime';
import { parseProject, type Project, type SceneBeat } from './schema';
import { resolveLines } from './timeline';

function motion(events: Partial<MotionEvent>[], trimIn = 0, plateFrameCount = 241): MotionData {
  return {
    version: 1,
    fps: 24,
    plateFrameCount,
    trimIn,
    tracks: {},
    events: events.map((e) => ({ participant: 'a', plateFrame: 0, strength: 1, ...e })),
  };
}

const line = (id: string, speaker: string, inFrame: number, extra: Partial<SnapLine> = {}): SnapLine => ({ id, speaker, text: 'Hi.', inFrame, ...extra });
const OPTS: SnapOptions = { fps: 24, locale: 'en-US', readingSpeed: DEFAULT_READING_SPEED, beatDuration: 168 };
const SHORT_READ = minReadFrames('Hi.', 'en-US', 24, DEFAULT_READING_SPEED);

describe('snapLinesToReactions', () => {
  it('moves a cue so the bubble pops `lead` frames before the onset', () => {
    const r = snapLinesToReactions([line('l1', 'a', 50)], motion([{ plateFrame: 60, strength: 0.8 }]), OPTS);
    expect(r.lines[0]).toMatchObject({ from: 50, to: 57, delta: 7, status: 'snapped', residual: 0, confidence: 0.8 });
    expect(r.lines[0]!.onset).toMatchObject({ plateFrame: 60, beatFrame: 60, strength: 0.8 });
    expect(r.score).toEqual({ before: 0, after: 0.8 });
    expect(r.changed).toBe(true);
  });

  it('converts plate frames to beat frames through the trim', () => {
    const r = snapLinesToReactions([line('l1', 'b', 55)], motion([{ participant: 'b', plateFrame: 120 }], 64), OPTS);
    expect(r.lines[0]).toMatchObject({ to: 53, delta: -2, status: 'snapped' });
    expect(r.lines[0]!.onset!.beatFrame).toBe(56);
  });

  it('honors a custom lead and an explicit trim', () => {
    const r = snapLinesToReactions([line('l1', 'a', 50)], motion([{ plateFrame: 70 }], 0), { ...OPTS, lead: 0, trimIn: 12 });
    expect(r.lines[0]!.to).toBe(58);
    expect(r.trimIn).toBe(12);
  });

  it("ignores other speakers' reactions, weak onsets, and anything outside the window", () => {
    const m = motion([
      { participant: 'b', plateFrame: 52 },
      { plateFrame: 53, strength: 0.1 },
      { plateFrame: 50 + 3 + 19 },
    ]);
    const r = snapLinesToReactions([line('l1', 'a', 50)], m, OPTS);
    expect(r.lines[0]).toMatchObject({ to: 50, delta: 0, status: 'no-reaction', candidates: 0, confidence: 0 });
    expect(r.changed).toBe(false);
  });

  it('reaches exactly ±window frames', () => {
    const early = snapLinesToReactions([line('l1', 'a', 50)], motion([{ plateFrame: 50 + 3 - 18 }]), OPTS);
    const late = snapLinesToReactions([line('l1', 'a', 50)], motion([{ plateFrame: 50 + 3 + 18 }]), OPTS);
    expect(early.lines[0]!.delta).toBe(-18);
    expect(late.lines[0]!.delta).toBe(18);
    const narrow = snapLinesToReactions([line('l1', 'a', 50)], motion([{ plateFrame: 63 }]), { ...OPTS, window: 6 });
    expect(narrow.lines[0]!.status).toBe('no-reaction');
  });

  it('prefers a strong reaction over a nearer weak one, and lowers confidence for the rival', () => {
    const r = snapLinesToReactions([line('l1', 'a', 50)], motion([{ plateFrame: 63, strength: 0.9 }, { plateFrame: 55, strength: 0.5 }]), OPTS);
    expect(r.lines[0]).toMatchObject({ to: 60, status: 'snapped', candidates: 2 });
    expect(r.lines[0]!.confidence).toBeCloseTo(0.9 * (1 - 0.5 * (0.5 / 0.9)), 3);
  });

  it('leaves a cue alone when the match is worth less than moving it', () => {
    const m = motion([{ plateFrame: 55, strength: 0.4 }]);
    expect(snapLinesToReactions([line('l1', 'a', 50)], m, OPTS).lines[0]!.to).toBe(52);
    expect(snapLinesToReactions([line('l1', 'a', 50)], m, { ...OPTS, moveThreshold: 0.5 }).lines[0]).toMatchObject({ to: 50, status: 'aligned', residual: -2 });
    const far = motion([{ plateFrame: 50 + 3 - 16, strength: 0.3 }]);
    expect(snapLinesToReactions([line('l1', 'a', 50)], far, OPTS).lines[0]!.delta).toBe(0);
  });

  it('marks a cue that already lands on a reaction as aligned', () => {
    const r = snapLinesToReactions([line('l1', 'a', 57)], motion([{ plateFrame: 60 }]), OPTS);
    expect(r.lines[0]).toMatchObject({ delta: 0, status: 'aligned', residual: 0, confidence: 1 });
    expect(r.score.before).toBe(1);
  });

  it('never reorders cues', () => {
    const m = motion([{ participant: 'a', plateFrame: 55 }, { participant: 'b', plateFrame: 47 }]);
    const r = snapLinesToReactions([line('l1', 'a', 40), line('l2', 'b', 50)], m, OPTS);
    const [a, b] = r.lines;
    expect(b!.to - a!.to).toBeGreaterThanOrEqual(10);
  });

  it('keeps the minimum gap and pushes a neighbor out of the way when that pays off', () => {
    const m = motion([{ participant: 'b', plateFrame: 28 }]);
    const r = snapLinesToReactions([line('l1', 'a', 20), line('l2', 'b', 40)], m, { ...OPTS, readSpacing: 'off' });
    expect(r.lines[1]).toMatchObject({ to: 25, status: 'snapped' });
    expect(r.lines[0]).toMatchObject({ to: 13, status: 'pushed' });
  });

  it("keeps the previous cue's read time before the next one pops (readSpacing preserve)", () => {
    const m = motion([{ participant: 'b', plateFrame: 28 }]);
    const r = snapLinesToReactions([line('l1', 'a', 20), line('l2', 'b', 40)], m, OPTS);
    expect(r.lines[1]!.to).toBe(25);
    expect(r.lines[1]!.to - r.lines[0]!.to).toBeGreaterThanOrEqual(Math.min(20, SHORT_READ));
    expect(r.lines[0]!.to).toBe(5);
  });

  it('never shortens a gap that was already below the minimum', () => {
    const m = motion([{ participant: 'a', plateFrame: 30 }]);
    const r = snapLinesToReactions([line('l1', 'a', 20), line('l2', 'b', 25)], m, OPTS);
    expect(r.lines[1]!.to - r.lines[0]!.to).toBeGreaterThanOrEqual(5);
  });

  it('keeps the read time before the beat ends', () => {
    const text = "Done. Dan's on pickup.";
    const read = minReadFrames(text, 'en-US', 24, DEFAULT_READING_SPEED);
    const r = snapLinesToReactions([line('l3', 'a', 168 - read, { text })], motion([{ plateFrame: 168 - read + 10 }]), OPTS);
    expect(r.lines[0]).toMatchObject({ delta: 0, status: 'kept' });
  });

  it('moves an explicit out point with the in point', () => {
    const r = snapLinesToReactions([line('l1', 'a', 50, { outFrame: 90 })], motion([{ plateFrame: 60 }]), OPTS);
    expect(r.lines[0]).toMatchObject({ to: 57, outFrom: 90, outTo: 97 });
  });

  it('times typing cues so the typing bubble pops on the reaction', () => {
    const r = snapLinesToReactions([line('l1', 'a', 70, { typing: true })], motion([{ plateFrame: 60 }]), OPTS);
    expect(r.lines[0]!.to).toBe(60 - 3 + TYPING_LEAD_FRAMES);
  });

  it('never moves a locked cue, and its neighbors still keep their distance from it', () => {
    const m = motion([{ plateFrame: 60 }, { participant: 'b', plateFrame: 63 }]);
    const r = snapLinesToReactions([line('l1', 'a', 50, { locked: true }), line('l2', 'b', 70)], m, { ...OPTS, readSpacing: 'off' });
    expect(r.lines[0]).toMatchObject({ delta: 0, status: 'kept', note: 'locked (follows the base timing)' });
    expect(r.lines[1]).toMatchObject({ to: 62, status: 'partial', residual: 2 });
  });

  it('returns snaps in input order even when cues are listed out of time order', () => {
    const m = motion([{ participant: 'b', plateFrame: 25 }]);
    const r = snapLinesToReactions([line('late', 'a', 100), line('early', 'b', 20)], m, OPTS);
    expect(r.lines.map((s) => s.lineId)).toEqual(['late', 'early']);
    expect(r.lines[1]!.to).toBe(22);
  });
});

describe('alignmentScore', () => {
  it('scores each cue by onset strength and closeness', () => {
    const m = motion([{ plateFrame: 60, strength: 0.6 }, { participant: 'b', plateFrame: 100 }]);
    const r = alignmentScore([line('l1', 'a', 57), line('l2', 'b', 98)], m);
    expect(r.lines[0]).toBeCloseTo(0.6);
    expect(r.lines[1]).toBeCloseTo(1 - 1 / 3);
    expect(r.score).toBeCloseTo((0.6 + 2 / 3) / 2);
  });
});

describe('bestPlateTrim', () => {
  const lines = [line('p1', 'a', 5), line('p2', 'b', 55), line('p3', 'a', 103)];

  it('finds the trim that lands every speaker on their cues, with alternatives', () => {
    const m = motion(
      [
        { participant: 'a', plateFrame: 5 + 3 + 30 },
        { participant: 'b', plateFrame: 55 + 3 + 30 },
        { participant: 'a', plateFrame: 103 + 3 + 30 },
        { participant: 'b', plateFrame: 120 },
      ],
      64,
    );
    const r = bestPlateTrim(lines, m, { beatDuration: 168 });
    expect(r.range).toEqual([0, 73]);
    expect(r.best).toMatchObject({ trim: 30, score: 1 });
    expect(r.best.lines.map((l) => l.residual)).toEqual([0, 0, 0]);
    expect(r.current.trim).toBe(64);
    expect(r.current.score).toBeLessThan(0.5);
    expect(r.alternatives[0]).toMatchObject({ trim: 62 });
    expect(r.alternatives[0]!.score).toBeCloseTo(1 / 3, 3);
    expect(r.curve).toHaveLength(74);
  });

  it('breaks ties toward the current trim and keeps it when nothing is better', () => {
    const tie = motion([{ participant: 'b', plateFrame: 55 + 3 + 10 }, { participant: 'b', plateFrame: 55 + 3 + 50 }], 45);
    expect(bestPlateTrim(lines, tie, { beatDuration: 168 }).best.trim).toBe(50);
    const none = motion([], 64);
    const r = bestPlateTrim(lines, none, { beatDuration: 168 });
    expect(r.best.trim).toBe(64);
    expect(r.alternatives).toEqual([]);
  });

  it('respects an explicit range and line weights', () => {
    const m = motion([{ participant: 'a', plateFrame: 5 + 3 + 10 }, { participant: 'b', plateFrame: 55 + 3 + 40 }], 0);
    expect(bestPlateTrim(lines, m, { beatDuration: 168, range: [20, 60] }).best.trim).toBe(40);
    const weighted = [line('p1', 'a', 5, { weight: 3 }), line('p2', 'b', 55)];
    expect(bestPlateTrim(weighted, m, { beatDuration: 168 }).best.trim).toBe(10);
  });
});

describe('magnetSnap', () => {
  it('snaps a dragged cue to a nearby reaction only', () => {
    const m = motion([{ plateFrame: 80 }], 20);
    expect(magnetSnap(55, 'a', m)).toMatchObject({ inFrame: 57 });
    expect(magnetSnap(50, 'a', m)).toEqual({ inFrame: 50 });
    expect(magnetSnap(55, 'b', m)).toEqual({ inFrame: 55 });
  });
});

function fixture(): Project {
  const color = { bubbleFill: '#eee', bubbleText: '#111', label: '#333' };
  return parseProject({
    schemaVersion: 1,
    id: 'p',
    name: 'p',
    defaultLocale: 'en-US',
    locales: {
      'en-US': {},
      'ja-JP': { text: { l1: 'こんにちは。', l2: '' }, timing: { l3: { inFrame: 110 } } },
      'de-DE': { text: { l1: 'Hallo.' } },
    },
    participants: [
      { id: 'a', kind: 'agent', displayName: 'A', ownerLabel: 'A', color },
      { id: 'b', kind: 'agent', displayName: 'B', ownerLabel: 'B', color },
    ],
    conversations: [
      {
        id: 'c',
        variant: 'agent-agent',
        participants: ['a', 'b'],
        lines: [
          { id: 'l1', speaker: 'a', text: 'Hello.', inFrame: 5 },
          { id: 'l2', speaker: 'b', text: 'Yes.', inFrame: 55, outFrame: 100 },
          { id: 'l3', speaker: 'a', text: 'Done.', inFrame: 103 },
        ],
      },
    ],
    beats: [{ id: 's', type: 'scene', durationFrames: 168, conversation: 'c', conversationStart: 2, plateTrimInFrame: 64 }],
  });
}

describe('locales', () => {
  it('builds cues from resolveLines: locale timing, conversationStart, explicit out points, blank lines skipped', () => {
    const p = fixture();
    const beat = p.beats[0] as SceneBeat;
    expect(snapLinesForBeat(p, beat, 'en-US')).toEqual([
      { id: 'l1', speaker: 'a', text: 'Hello.', inFrame: 7, typing: false },
      { id: 'l2', speaker: 'b', text: 'Yes.', inFrame: 57, outFrame: 102, typing: false },
      { id: 'l3', speaker: 'a', text: 'Done.', inFrame: 105, typing: false },
    ]);
    const ja = snapLinesForBeat(p, beat, 'ja-JP');
    expect(ja.map((l) => [l.id, l.inFrame, l.text])).toEqual([
      ['l1', 7, 'こんにちは。'],
      ['l2', 57, 'Yes.'],
      ['l3', 112, 'Done.'],
    ]);
    const resolved = resolveLines(p, 'c', 'ja-JP', 2, 168);
    expect(ja.map((l) => l.inFrame)).toEqual(resolved.map((l) => l.inFrame));
    expect(ja.every((l) => !l.locked)).toBe(true);
  });

  it("locks a locale's cues that follow the base timing when asked", () => {
    const p = fixture();
    const beat = p.beats[0] as SceneBeat;
    expect(snapLinesForBeat(p, beat, 'ja-JP', { lockBaseTiming: true }).map((l) => [l.id, Boolean(l.locked)])).toEqual([
      ['l1', true],
      ['l2', true],
      ['l3', false],
    ]);
    expect(snapLinesForBeat(p, beat, 'en-US', { lockBaseTiming: true }).some((l) => l.locked)).toBe(false);
  });

  it('writes base timing for the default locale and overrides for the others', () => {
    const p = fixture();
    const beat = p.beats[0] as SceneBeat;
    const snaps = [
      { lineId: 'l1', to: 4, delta: -3 },
      { lineId: 'l2', to: 60, outTo: 105, delta: 3 },
      { lineId: 'l3', to: 105, delta: 0 },
    ];
    const base = timingEdits(p, beat, 'en-US', snaps);
    expect(base).toEqual([
      { conversationId: 'c', lineId: 'l1', inFrame: 2 },
      { conversationId: 'c', lineId: 'l2', inFrame: 58, outFrame: 103 },
    ]);
    const after = applyTimingEdits(p, base);
    expect(after.conversations[0]!.lines.map((l) => [l.inFrame, l.outFrame])).toEqual([
      [2, undefined],
      [58, 103],
      [103, undefined],
    ]);
    expect(p.conversations[0]!.lines[0]!.inFrame).toBe(5);

    const de = timingEdits(p, beat, 'de-DE', snaps);
    expect(de[1]).toEqual({ conversationId: 'c', lineId: 'l2', locale: 'de-DE', inFrame: 58, outFrame: 103 });
    const deProject = applyTimingEdits(p, de);
    expect(deProject.locales['de-DE']!.timing).toEqual({ l1: { inFrame: 2 }, l2: { inFrame: 58, outFrame: 103 } });
    expect(deProject.conversations[0]!.lines[1]!.inFrame).toBe(55);
  });

  it('snaps a locale against its own timing and edits only its override', () => {
    const p = fixture();
    const beat = p.beats[0] as SceneBeat;
    const m = motion([{ participant: 'a', plateFrame: 64 + 112 - 6 + 3 }], 64);
    const lines = snapLinesForBeat(p, beat, 'ja-JP');
    const r = snapLinesToReactions(lines, m, { ...OPTS, locale: 'ja-JP' });
    const l3 = r.lines.find((s) => s.lineId === 'l3')!;
    expect(l3).toMatchObject({ from: 112, to: 106, status: 'snapped' });
    const next = applyTimingEdits(p, timingEdits(p, beat, 'ja-JP', r.lines));
    expect(next.locales['ja-JP']!.timing.l3).toEqual({ inFrame: 104 });
    expect(next.conversations[0]!.lines[2]!.inFrame).toBe(103);
  });
});
