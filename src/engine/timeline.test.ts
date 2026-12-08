import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layerVisibility } from './contracts';
import { hash01, interpolate, progress } from './easing';
import { parseProject, type SceneBeat } from './schema';
import {
  beatAt,
  buildTimeline,
  formatTimecode,
  framesToSeconds,
  localizedString,
  resolveLines,
  resolveParticipant,
  resolveScenePlate,
  secondsToFrames,
} from './timeline';

const project = parseProject(
  JSON.parse(readFileSync(new URL('../../projects/parents-school-pickup.muse.json', import.meta.url), 'utf8')),
);

const withDisabledBeat = (() => {
  const clone = structuredClone(project);
  clone.beats.splice(3, 0, {
    id: 'thread-phone',
    type: 'phone',
    durationFrames: 168,
    enabled: false,
    device: { kind: 'placeholder' },
    entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
    layout: {},
    screen: [{ kind: 'thread', atFrame: 0, conversation: 'pickup', template: 'conversationHistory' }],
    screenStartFrame: 24,
    background: { kind: 'transparent' },
    contactShadow: false,
  });
  return clone;
})();

describe('timeline', () => {
  it('lays enabled beats end to end and skips disabled ones', () => {
    const tl = buildTimeline(project);
    expect(tl.fps).toBe(24);
    expect(tl.durationFrames).toBe(131 + 168 + 68 + 72);
    expect(tl.beats.map((b) => [b.beat.id, b.index, b.start, b.end])).toEqual([
      ['request-phone', 0, 0, 131],
      ['agents-scene', 1, 131, 299],
      ['payoff-phone', 2, 299, 367],
      ['end-card', 3, 367, 439],
    ]);

    const skipped = buildTimeline(withDisabledBeat);
    expect(skipped.durationFrames).toBe(131 + 168 + 68 + 72);
    expect(skipped.beats.map((b) => [b.beat.id, b.index, b.start, b.end])).toEqual([
      ['request-phone', 0, 0, 131],
      ['agents-scene', 1, 131, 299],
      ['payoff-phone', 2, 299, 367],
      ['end-card', 4, 367, 439],
    ]);
  });

  it('beatIds renders exactly those beats in project order, ignoring enabled', () => {
    const tl = buildTimeline(withDisabledBeat, { beatIds: ['thread-phone', 'request-phone'] });
    expect(tl.beats.map((b) => [b.beat.id, b.start, b.end])).toEqual([
      ['request-phone', 0, 131],
      ['thread-phone', 131, 299],
    ]);
  });

  it('beatAt uses half-open spans', () => {
    const tl = buildTimeline(project);
    expect(beatAt(tl, 0)?.beat.id).toBe('request-phone');
    expect(beatAt(tl, 130)?.beat.id).toBe('request-phone');
    expect(beatAt(tl, 131)?.beat.id).toBe('agents-scene');
    expect(beatAt(tl, 438)?.beat.id).toBe('end-card');
    expect(beatAt(tl, 439)).toBeUndefined();
    expect(beatAt(tl, -1)).toBeUndefined();
  });

  it('resolveLines applies offset, defaults outFrame to the beat duration, and applies locale overrides', () => {
    const base = resolveLines(project, 'pickup', 'en-US', 10, 168);
    expect(base.map((l) => [l.id, l.inFrame, l.outFrame, l.speaker.id])).toEqual([
      ['pickup-1', 15, 168, 'muse-a'],
      ['pickup-2', 65, 168, 'muse-b'],
      ['pickup-3', 113, 168, 'muse-a'],
    ]);

    const ja = structuredClone(project);
    ja.locales['ja-JP'] = {
      text: { 'pickup-2': 'はい、ダンが行けます。' },
      timing: { 'pickup-2': { inFrame: 60, outFrame: 150 } },
      participants: { 'muse-b': { ownerLabel: 'ダンのMuse' } },
      strings: { 'card:end-card': 'Muse と一緒に、もっと。' },
    };
    const [, second] = resolveLines(ja, 'pickup', 'ja-JP', 0, 168);
    expect(second).toMatchObject({ text: 'はい、ダンが行けます。', inFrame: 60, outFrame: 150 });
    expect(second.speaker).toMatchObject({ displayName: 'Nomos', ownerLabel: 'ダンのMuse' });
    expect(localizedString(ja, 'ja-JP', 'card:end-card', 'fallback')).toBe('Muse と一緒に、もっと。');
    expect(localizedString(ja, 'ja-JP', 'card:missing', 'fallback')).toBe('fallback');
    expect(resolveLines(project, 'nope', 'en-US', 0, 10)).toEqual([]);
    expect(resolveParticipant(project, 'ghost', 'en-US').displayName).toBe('ghost');
  });

  it('resolveScenePlate picks the locale plate and trim, else the beat plate', () => {
    const scene: SceneBeat = {
      id: 'scene',
      type: 'scene',
      durationFrames: 168,
      plate: 'plate-en',
      plateTrimInFrame: 26,
      localePlates: { 'ja-JP': 'plate-ja' },
      localePlateTrims: { 'ja-JP': 12 },
      plateLayout: {},
      conversation: 'pickup',
      characterZones: [],
    };
    expect(resolveScenePlate(scene, 'en-US')).toEqual({ assetId: 'plate-en', trimInFrame: 26 });
    expect(resolveScenePlate(scene, 'de-DE')).toEqual({ assetId: 'plate-en', trimInFrame: 26 });
    expect(resolveScenePlate(scene, 'ja-JP')).toEqual({ assetId: 'plate-ja', trimInFrame: 12 });
    expect(resolveScenePlate({ ...scene, localePlateTrims: undefined }, 'ja-JP')).toEqual({ assetId: 'plate-ja', trimInFrame: 26 });
    expect(resolveScenePlate({ ...scene, plate: undefined, plateTrimInFrame: undefined, localePlates: undefined }, 'en-US')).toEqual({ assetId: undefined, trimInFrame: 0 });

    const withJa = structuredClone(project);
    const parsedScene = withJa.beats.find((b) => b.type === 'scene') as SceneBeat;
    parsedScene.localePlates = { 'ja-JP': 'plate-ja' };
    parsedScene.localePlateTrims = { 'ja-JP': 12 };
    const reparsed = parseProject(JSON.parse(JSON.stringify(withJa))).beats.find((b) => b.id === parsedScene.id) as SceneBeat;
    expect(resolveScenePlate(reparsed, 'ja-JP')).toEqual({ assetId: 'plate-ja', trimInFrame: 12 });
    expect(resolveScenePlate(reparsed, 'en-US').assetId).toBe(parsedScene.plate);
    expect(() => parseProject({ ...withJa, beats: [{ ...parsedScene, localePlateTrims: { 'ja-JP': -1 } }] })).toThrow();
  });

  it('converts frames and timecodes', () => {
    expect(secondsToFrames(1.2, 24)).toBe(29);
    expect(framesToSeconds(48, 24)).toBe(2);
    expect(formatTimecode(0, 24)).toBe('00:00:00');
    expect(formatTimecode(130, 24)).toBe('00:05:10');
    expect(formatTimecode(24 * 61 + 3, 24)).toBe('01:01:03');
  });
});

describe('easing and layers', () => {
  it('progress and interpolate clamp by default', () => {
    expect(progress(-5, 0, 20)).toBe(0);
    expect(progress(10, 0, 20)).toBe(0.5);
    expect(progress(25, 0, 20, 'easeOutQuint')).toBe(1);
    expect(interpolate(5, [0, 10], [100, 200])).toBe(150);
    expect(interpolate(20, [0, 10], [100, 200])).toBe(200);
    expect(interpolate(20, [0, 10], [100, 200], { clamp: false })).toBe(300);
  });

  it('hash01 is deterministic and in [0, 1)', () => {
    expect(hash01('a')).toBe(hash01('a'));
    expect(hash01('a')).not.toBe(hash01('b'));
    for (const seed of ['', 'x', 'pickup-1', 'a much longer seed string']) {
      expect(hash01(seed)).toBeGreaterThanOrEqual(0);
      expect(hash01(seed)).toBeLessThan(1);
    }
  });

  it('layerVisibility', () => {
    expect(layerVisibility('phone')).toEqual({ background: false, phone: true, bubbles: false });
    expect(layerVisibility('bubbles')).toEqual({ background: false, phone: false, bubbles: true });
    expect(layerVisibility('combined')).toEqual({ background: true, phone: true, bubbles: true });
  });
});
