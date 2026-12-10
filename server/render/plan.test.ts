import { describe, expect, it } from 'vitest';
import type { RenderJobSpec } from '../../src/engine/contracts';
import { createEmptyProject } from '../../src/engine/defaults';
import type { Beat, Project } from '../../src/engine/schema';
import { buildTimeline } from '../../src/engine/timeline';
import { frameFileName, outputName, smpteTimecode, timestampDirName } from './paths';
import { collectAssetUses, manifestBeats, placeholderReport } from './manifest';
import { chunkFrames, planLayerFrames, resolveFrameRange, resolveJobSpec, type ResolvedOutputs } from './plan';

function project(): Project {
  const base = createEmptyProject('Plan test');
  const beats: Beat[] = [
    {
      id: 'p1',
      type: 'phone',
      durationFrames: 10,
      enabled: true,
      device: { kind: 'placeholder' },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 4, easing: 'easeOutQuint' },
      layout: {},
      screen: [],
      screenStartFrame: 4,
      background: { kind: 'transparent' },
    },
    { id: 's1', type: 'scene', durationFrames: 6, enabled: true, plateLayout: {}, conversation: 'c', characterZones: [] },
    { id: 'off', type: 'scene', durationFrames: 50, enabled: false, plateLayout: {}, conversation: 'c', characterZones: [] },
    { id: 'card', type: 'card', durationFrames: 4, enabled: true, text: 'End', background: '#fff', color: '#000' },
  ];
  return { ...base, id: 'plan-test', beats };
}

const spec = (overrides: Partial<RenderJobSpec> = {}): RenderJobSpec => ({
  projectPath: 'projects/x.muse.json',
  formats: ['9x16'],
  layers: ['phone', 'bubbles', 'combined'],
  locales: ['en-US'],
  outputs: { pngSequence: true, prores: true, mp4: true },
  ...overrides,
});

const outputs = (overrides: Partial<ResolvedOutputs> = {}): ResolvedOutputs => ({ pngSequence: true, prores: true, mp4: true, stills: [], ...overrides });

describe('resolveJobSpec', () => {
  it('fills defaults and dedupes', () => {
    const resolved = resolveJobSpec(spec({ formats: ['9x16', '9x16'], outputs: { pngSequence: true, prores: false, mp4: true, stills: [48, 0, 48] } }), project());
    expect(resolved.formats).toEqual(['9x16']);
    expect(resolved.concurrency).toBe(4);
    expect(resolved.includePlateAudio).toBe(false);
    expect(resolved.outputs).toEqual({ pngSequence: true, prores: false, mp4: true, stills: [0, 48] });
  });

  it('rejects unknown formats, layers, locales, and beats with readable messages', () => {
    const p = project();
    expect(() => resolveJobSpec(spec({ formats: ['1x1' as never] }), p)).toThrow(/Unknown format 1x1/);
    expect(() => resolveJobSpec(spec({ layers: ['glow' as never] }), p)).toThrow(/Unknown layer glow/);
    expect(() => resolveJobSpec(spec({ locales: ['ja-JP'] }), p)).toThrow(/Locale ja-JP is not in project "plan-test"/);
    expect(() => resolveJobSpec(spec({ beatIds: ['nope'] }), p)).toThrow(/Unknown beat id nope/);
    expect(() => resolveJobSpec(spec({ frameRange: [10, 5] }), p)).toThrow(/Invalid frame range/);
  });
});

describe('frame planning', () => {
  const p = project();
  const timeline = buildTimeline(p);

  it('skips disabled beats and clamps ranges to the timeline', () => {
    expect(timeline.durationFrames).toBe(20);
    expect(resolveFrameRange(timeline)).toEqual([0, 20]);
    expect(resolveFrameRange(timeline, [15, 999])).toEqual([15, 20]);
    expect(() => resolveFrameRange(timeline, [30, 40])).toThrow(/outside the 20-frame timeline/);
  });

  it('captures only frames where an overlay layer can draw', () => {
    const phone = planLayerFrames(timeline, 'phone', [0, 20], outputs());
    expect(phone.capture).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(phone.empty).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);

    const bubbles = planLayerFrames(timeline, 'bubbles', [0, 20], outputs());
    expect(bubbles.capture).toEqual([10, 11, 12, 13, 14, 15]);
    expect(bubbles.empty).toHaveLength(14);

    const combined = planLayerFrames(timeline, 'combined', [0, 20], outputs());
    expect(combined.capture).toHaveLength(20);
    expect(combined.empty).toEqual([]);
  });

  it('captures frames where a DeviceOverlay is active on the phone overlay layer', () => {
    const withOverlay = structuredClone(p);
    withOverlay.deviceOverlays = [
      {
        id: 'ov1',
        enabled: true,
        startFrame: 16,
        durationFrames: 4,
        device: { kind: 'webgl3d' },
        entrance: { direction: 'bottom', startFrame: 0, durationFrames: 2, easing: 'easeOutQuint' },
        layout: {},
        screen: [],
        screenStartFrame: 2,
      },
    ];
    const tl = buildTimeline(withOverlay);
    const phone = planLayerFrames(tl, 'phone', [0, 20], outputs());
    expect(phone.capture).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19]);
    expect(phone.empty).toEqual([10, 11, 12, 13, 14, 15]);
  });

  it('captures only stills when no sequence is requested', () => {
    const plan = planLayerFrames(timeline, 'combined', [0, 20], outputs({ mp4: false, stills: [3, 12, 40] }));
    expect(plan.sequence).toBe(false);
    expect(plan.capture).toEqual([3, 12]);
    expect(plan.stills).toEqual([3, 12]);
  });

  it('chunks frames for work stealing', () => {
    const frames = Array.from({ length: 100 }, (_, i) => i);
    const chunks = chunkFrames(frames, 4);
    expect(chunks.flat()).toEqual(frames);
    expect(chunks.length).toBeGreaterThanOrEqual(8);
    expect(chunkFrames([], 4)).toEqual([]);
  });
});

describe('naming', () => {
  it('labels outputs with project, layer, format, fps, and locale', () => {
    expect(outputName('parents-school-pickup', 'phone', '9x16', 24, 'en-US')).toBe('parents-school-pickup_phone_9x16_24fps_en-US');
    expect(frameFileName('x_phone_9x16_24fps_en-US', 7, 'png')).toBe('x_phone_9x16_24fps_en-US_000007.png');
  });

  it('formats SMPTE timecode and timestamp folders', () => {
    expect(smpteTimecode(0, 24)).toBe('00:00:00:00');
    expect(smpteTimecode(408, 24)).toBe('00:00:17:00');
    expect(smpteTimecode(24 * 3661 + 5, 24)).toBe('01:01:01:05');
    expect(timestampDirName(new Date(2026, 11, 4, 9, 5, 7))).toBe('20261204-090507');
  });
});

describe('manifest: space screen', () => {
  it('flags kind: space stand-ins (placeholderReason or the default Field Notebook) as placeholder content', () => {
    const p = project();
    const phone = p.beats[0]!;
    if (phone.type !== 'phone') throw new Error('expected phone');
    phone.device = { kind: 'asset', asset: 'dev' };
    p.assets.push({ id: 'dev', kind: 'device', path: 'assets/devices/dev.png', source: { type: 'file' } });
    phone.screen = [{ kind: 'space', atFrame: 0, template: 'sharedSpace', placeholderReason: 'Field Notebook stand-in' }];
    const tl = buildTimeline(p);
    const uses = collectAssetUses(p, tl);
    const files = new Map([['dev', { exists: true }]]);
    const flagged = placeholderReport(p, tl, uses, files, 'phone');
    expect(flagged.any).toBe(true);
    expect(flagged.screens).toEqual([{ beatId: 'p1', screenIndex: 0, title: 'PLACEHOLDER — Field Notebook stand-in' }]);
    const beats = manifestBeats(p, tl, 'phone', 'en-US', [0, tl.durationFrames]);
    expect(beats[0]?.screens?.[0]).toMatchObject({ kind: 'space', title: 'Shared space (Field Notebook stand-in)' });

    phone.screen = [{ kind: 'space', atFrame: 0, template: 'sharedSpace' }];
    expect(placeholderReport(p, tl, uses, files, 'phone').screens).toEqual([
      { beatId: 'p1', screenIndex: 0, title: 'PLACEHOLDER — Field Notebook stand-in' },
    ]);

    phone.screen = [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'family-hub' }];
    const approved = placeholderReport(p, tl, uses, files, 'phone');
    expect(approved.any).toBe(false);
    expect(approved.screens).toEqual([]);
    expect(manifestBeats(p, tl, 'phone', 'en-US', [0, tl.durationFrames])[0]?.screens?.[0]).toMatchObject({ title: 'Shared space (Family hub)' });
  });
});

describe('manifest: agent-user threads', () => {
  it('flags them in the history sheet stand-in but not in the approved museChat template', () => {
    const p = project();
    p.conversations.push({ id: 'req', variant: 'agent-user', participants: [], lines: [] });
    const phone = p.beats[0]!;
    if (phone.type !== 'phone') throw new Error('expected phone');
    phone.screen = [{ kind: 'thread', atFrame: 0, conversation: 'req', template: 'conversationHistory' }];
    const tl = buildTimeline(p);
    const uses = collectAssetUses(p, tl);
    expect(placeholderReport(p, tl, uses, new Map(), 'phone').agentUserThreads.map((t) => t.conversation)).toEqual(['req']);
    phone.screen = [{ kind: 'thread', atFrame: 0, conversation: 'req', template: 'museChat' }];
    expect(placeholderReport(p, tl, uses, new Map(), 'phone').agentUserThreads).toEqual([]);
  });
});

describe('manifest: card plate', () => {
  it('records CardBeat.plate in collectAssetUses and manifestBeats for combined layer', () => {
    const p = project();
    p.assets.push({ id: 'closing-clip', kind: 'video', path: 'assets/plates/closing.mov', source: { type: 'file' } });
    const card = p.beats.find((b) => b.type === 'card');
    if (!card || card.type !== 'card') throw new Error('expected card');
    card.plate = 'closing-clip';
    card.plateTrimInFrame = 24;

    const tl = buildTimeline(p);
    const uses = collectAssetUses(p, tl);
    expect(uses).toContainEqual({ assetId: 'closing-clip', beatId: 'card', role: 'plate', layers: ['combined'] });

    const beats = manifestBeats(p, tl, 'combined', 'en-US', [0, tl.durationFrames]);
    const cardEntry = beats.find((b) => b.id === 'card');
    expect(cardEntry).toMatchObject({ plate: 'closing-clip', plateTrimInFrame: 24 });
  });
});
