import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layerVisibility } from './contracts';
import { hash01, interpolate, progress } from './easing';
import { parseProject, type CardBeat, type SceneBeat } from './schema';
import {
  activeDeviceOverlays,
  beatAt,
  buildTimeline,
  deviceOverlayAsPhoneBeat,
  deviceOverlaysAt,
  formatTimecode,
  framesToSeconds,
  localizedString,
  resolveCardPlate,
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
  clone.beats.splice(4, 0, {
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
  const [d0, d1, d2, d3, d4, d5] = project.beats.map((b) => b.durationFrames) as [number, number, number, number, number, number];
  const tagline = d0 + d1 + d2 + d3 + d4;
  const total = tagline + d5;

  it('lays enabled beats end to end and skips disabled ones', () => {
    const tl = buildTimeline(project);
    expect(tl.fps).toBe(24);
    expect(tl.durationFrames).toBe(total);
    expect(tl.beats.map((b) => [b.beat.id, b.index, b.start, b.end])).toEqual([
      ['intro-connect', 0, 0, d0],
      ['request-phone', 1, d0, d0 + d1],
      ['agents-scene', 2, d0 + d1, d0 + d1 + d2],
      ['payoff-phone', 3, d0 + d1 + d2, d0 + d1 + d2 + d3],
      ['end-card', 4, d0 + d1 + d2 + d3, tagline],
      ['muse-endcard', 5, tagline, total],
    ]);

    const skipped = buildTimeline(withDisabledBeat);
    expect(skipped.durationFrames).toBe(total);
    expect(skipped.beats.map((b) => [b.beat.id, b.index, b.start, b.end])).toEqual([
      ['intro-connect', 0, 0, d0],
      ['request-phone', 1, d0, d0 + d1],
      ['agents-scene', 2, d0 + d1, d0 + d1 + d2],
      ['payoff-phone', 3, d0 + d1 + d2, d0 + d1 + d2 + d3],
      ['end-card', 5, d0 + d1 + d2 + d3, tagline],
      ['muse-endcard', 6, tagline, total],
    ]);
  });

  it('beatIds renders exactly those beats in project order, ignoring enabled', () => {
    const tl = buildTimeline(withDisabledBeat, { beatIds: ['thread-phone', 'request-phone'] });
    expect(tl.beats.map((b) => [b.beat.id, b.start, b.end])).toEqual([
      ['request-phone', 0, d1],
      ['thread-phone', d1, d1 + 168],
    ]);
  });

  it('beatAt uses half-open spans', () => {
    const tl = buildTimeline(project);
    expect(beatAt(tl, 0)?.beat.id).toBe('intro-connect');
    expect(beatAt(tl, d0 - 1)?.beat.id).toBe('intro-connect');
    expect(beatAt(tl, d0)?.beat.id).toBe('request-phone');
    expect(beatAt(tl, d0 + d1)?.beat.id).toBe('agents-scene');
    expect(beatAt(tl, tagline - 1)?.beat.id).toBe('end-card');
    expect(beatAt(tl, total - 1)?.beat.id).toBe('muse-endcard');
    expect(beatAt(tl, total)).toBeUndefined();
    expect(beatAt(tl, -1)).toBeUndefined();
  });

  it('resolveLines applies offset, defaults outFrame to the beat duration, and applies locale overrides', () => {
    const base = resolveLines(project, 'pickup', 'en-US', 10, 183);
    expect(base.map((l) => [l.id, l.inFrame, l.outFrame, l.speaker.id])).toEqual([
      ['pickup-1', 15, 183, 'muse-a'],
      ['pickup-2', 61, 183, 'muse-b'],
      ['pickup-3', 86, 183, 'muse-b'],
      ['pickup-4', 115, 183, 'muse-a'],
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

  it('resolveCardPlate picks the locale plate and trim, else the beat plate', () => {
    const card: CardBeat = {
      id: 'end-card',
      type: 'card',
      durationFrames: 72,
      text: 'Bring your people and plans together, with Muse Network.',
      background: '#FFFFFF',
      color: '#111112',
      plate: 'plate-en',
      plateTrimInFrame: 20,
      localePlates: { 'ja-JP': 'plate-ja' },
      localePlateTrims: { 'ja-JP': 8 },
    };
    expect(resolveCardPlate(card, 'en-US')).toEqual({ assetId: 'plate-en', trimInFrame: 20 });
    expect(resolveCardPlate(card, 'de-DE')).toEqual({ assetId: 'plate-en', trimInFrame: 20 });
    expect(resolveCardPlate(card, 'ja-JP')).toEqual({ assetId: 'plate-ja', trimInFrame: 8 });
    expect(resolveCardPlate({ ...card, localePlateTrims: undefined }, 'ja-JP')).toEqual({ assetId: 'plate-ja', trimInFrame: 20 });
    expect(resolveCardPlate({ ...card, plate: undefined, plateTrimInFrame: undefined, localePlates: undefined }, 'en-US')).toEqual({ assetId: undefined, trimInFrame: 0 });
  });

  it('converts frames and timecodes', () => {
    expect(secondsToFrames(1.2, 24)).toBe(29);
    expect(framesToSeconds(48, 24)).toBe(2);
    expect(formatTimecode(0, 24)).toBe('00:00:00');
    expect(formatTimecode(130, 24)).toBe('00:05:10');
    expect(formatTimecode(24 * 61 + 3, 24)).toBe('01:01:03');
  });

  it('resolves enabled deviceOverlays, skips disabled ones, and extends timeline duration past the last beat', () => {
    const withOverlays = structuredClone(project);
    const beatsEnd = buildTimeline(project).durationFrames;
    withOverlays.deviceOverlays = [
      {
        id: 'ov-active',
        label: 'Muse Network UI',
        enabled: true,
        startFrame: beatsEnd - 40,
        durationFrames: 80, // runs 40 frames past the last beat
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 24,
      },
      {
        id: 'ov-disabled',
        enabled: false,
        startFrame: 0,
        durationFrames: 1000,
        device: { kind: 'placeholder' },
        entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
        layout: {},
        screen: [],
        screenStartFrame: 0,
      },
    ];

    const tl = buildTimeline(withOverlays);
    expect(tl.durationFrames).toBe(beatsEnd + 40);
    expect(tl.deviceOverlays.map((o) => [o.overlay.id, o.index, o.start, o.end])).toEqual([
      ['ov-active', 0, beatsEnd - 40, beatsEnd + 40],
    ]);
    expect(activeDeviceOverlays(withOverlays, beatsEnd - 41)).toEqual([]);
    expect(activeDeviceOverlays(withOverlays, beatsEnd - 40).map((o) => o.id)).toEqual(['ov-active']);
    expect(activeDeviceOverlays(withOverlays, beatsEnd + 39).map((o) => o.id)).toEqual(['ov-active']);
    expect(activeDeviceOverlays(withOverlays, beatsEnd + 40)).toEqual([]);
    expect(deviceOverlaysAt(tl, beatsEnd + 10).map((o) => o.overlay.id)).toEqual(['ov-active']);

    const asBeat = deviceOverlayAsPhoneBeat(withOverlays.deviceOverlays[0]!);
    expect(asBeat).toMatchObject({ id: 'ov-active', type: 'phone', durationFrames: 80, background: { kind: 'transparent' } });

    const ownedOverlay = {
      ...withOverlays.deviceOverlays[0]!,
      owner: 'you',
      poses: [{ id: 'swap-1', startFrame: 24, durationFrames: 20, easing: 'easeInOutCubic' as const, depth: -1, opacity: 0.55 }],
    };
    const ownedBeat = deviceOverlayAsPhoneBeat(ownedOverlay);
    expect(ownedBeat.owner).toBe('you');
    expect(ownedBeat.poses).toHaveLength(1);
    expect(ownedBeat.poses?.[0]?.depth).toBe(-1);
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
