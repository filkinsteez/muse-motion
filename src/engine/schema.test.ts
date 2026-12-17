import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults';
import { migrateProject, parseProject, safeParseProject, type PhoneBeat } from './schema';

const fixture = JSON.parse(readFileSync(new URL('../../projects/parents-school-pickup.muse.json', import.meta.url), 'utf8'));

describe('schema', () => {
  it('parses the fixture', () => {
    const project = parseProject(fixture);
    expect(project.id).toBe('parents-school-pickup');
    expect(project.fps).toBe(24);
    expect(project.formats).toEqual(['9x16', '16x9', '4x5']);
    expect(project.beats.map((b) => b.id)).toEqual(['intro-connect', 'request-phone', 'agents-scene', 'payoff-phone', 'end-card', 'muse-endcard']);
    const plate = project.assets.find((a) => a.id === 'plate-hamster-dog');
    expect(plate).toMatchObject({ kind: 'video', width: 3852, height: 2152, fps: 24, frameCount: 241, hasAudio: true });
  });

  it('parses all deliverable projects present on disk cleanly', () => {
    const projectsDir = new URL('../../projects/', import.meta.url);
    const ids = readdirSync(projectsDir)
      .filter((name) => name.endsWith('.muse.json'))
      .map((name) => name.slice(0, -'.muse.json'.length))
      .sort();
    expect(ids).toContain('parents-school-pickup');
    for (const id of ids) {
      const raw = JSON.parse(readFileSync(new URL(`../../projects/${id}.muse.json`, import.meta.url), 'utf8'));
      const project = parseProject(raw);
      expect(project.id).toBe(id);
      expect(project.fps).toBe(24);
      expect(project.beats.length).toBeGreaterThan(0);
    }
  });

  it('fills defaults when loading a partial file', () => {
    const project = parseProject({
      id: 'partial',
      name: 'Partial',
      locales: { 'ja-JP': {} },
      beats: [
        { id: 's', type: 'scene', durationFrames: 24, conversation: 'c' },
        { id: 'p', type: 'phone', durationFrames: 24, entrance: { direction: 'bottom', startFrame: 0, durationFrames: 12, easing: 'easeOutQuint' } },
        { id: 'off', type: 'card', durationFrames: 24, enabled: false, text: 'Off', background: '#FFFFFF', color: '#111112' },
      ],
    });
    expect(project.schemaVersion).toBe(1);
    expect(project.defaultLocale).toBe('en-US');
    expect(project.locales['en-US']).toEqual({ text: {}, timing: {}, participants: {}, strings: {} });
    expect(project.locales['ja-JP']).toEqual({ text: {}, timing: {}, participants: {}, strings: {} });
    expect(project.readingSpeed).toEqual({ latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 });
    const [scene, phone, off] = project.beats;
    expect(scene).toMatchObject({ enabled: true, speakerLabels: true, speakerAvatars: true, plateLayout: {}, characterZones: [] });
    expect(phone).toMatchObject({ enabled: true, device: { kind: 'placeholder' }, screen: [], background: { kind: 'transparent' } });
    expect(off).toMatchObject({ enabled: false });
  });

  it('round-trips an empty project', () => {
    const empty = createEmptyProject('My Demo Project');
    expect(empty.id).toBe('my-demo-project');
    expect(parseProject(JSON.parse(JSON.stringify(empty)))).toEqual(empty);
  });

  it('rejects invalid input with readable paths', () => {
    const bad = structuredClone(fixture);
    bad.beats[0].durationFrames = 12.5;
    bad.fps = 23.976;
    const result = safeParseProject(bad);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('fps');
      expect(result.error).toContain('beats.0.durationFrames');
    }
    expect(() => parseProject(bad)).toThrow(/Invalid project/);
    expect(() => parseProject('nope')).toThrow();
  });

  it('round-trips custom cubic-bezier easings on every easing field and rejects malformed or out-of-range curves', () => {
    const curve = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
    const spaced = 'cubic-bezier(.2,-0.5, 0.8 ,1.5)';
    const raw = {
      id: 'curves',
      name: 'Curves',
      beats: [
        {
          id: 'p',
          type: 'phone',
          durationFrames: 96,
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 18, easing: curve },
          exit: { direction: 'bottom', startFrame: 80, durationFrames: 12, easing: 'easeInCubic' },
          punchIn: { startFrame: 40, durationFrames: 20, scale: 1.4, easing: spaced },
          poses: [{ id: 'pose', startFrame: 24, durationFrames: 24, easing: 'cubic-bezier(0, 0, 1, 1)' }],
        },
        {
          id: 'c',
          type: 'card',
          durationFrames: 48,
          text: 'Hi',
          background: '#FFFFFF',
          color: '#111112',
          cycleWords: { words: ['a', 'b'], easing: curve },
        },
      ],
    };
    const project = parseProject(raw);
    const phone = project.beats[0] as PhoneBeat;
    expect(phone.entrance.easing).toBe(curve);
    expect(phone.exit?.easing).toBe('easeInCubic');
    expect(phone.punchIn?.easing).toBe(spaced);
    expect(phone.poses?.[0]?.easing).toBe('cubic-bezier(0, 0, 1, 1)');
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project);

    const withEntrance = (easing: unknown) => {
      const bad = structuredClone(raw);
      bad.beats[0]!.entrance!.easing = easing as string;
      return safeParseProject(bad);
    };
    for (const easing of ['cubic-bezier(1.2, 0, 0.5, 1)', 'cubic-bezier(0.5, 2.5, 0.5, 1)', 'cubic-bezier(0.5, 0, 0.5)', 'easeOutBack', 3]) {
      const result = withEntrance(easing);
      expect(result.ok, String(easing)).toBe(false);
      if (!result.ok) expect(result.error).toContain('beats.0.entrance.easing');
    }
    const outOfRange = withEntrance('cubic-bezier(1.2, 0, 0.5, 1)');
    if (!outOfRange.ok) expect(outOfRange.error).toMatch(/x1 and x2 must be within 0\.\.1/);
  });

  it('parses a match punch-in and rejects bad punch-in settings', () => {
    const punchIn = { startFrame: 31, durationFrames: 0, scale: 1.8, focusY: 0.989, mode: 'match', rampFrames: 6, easeFrames: 10 };
    const entrance = { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' };
    const withPunch = (p: object) => ({ id: 'm', name: 'M', beats: [{ id: 'p', type: 'phone', durationFrames: 48, entrance, punchIn: p }] });
    expect(parseProject(withPunch(punchIn)).beats[0]).toMatchObject({ punchIn });
    for (const bad of [{ mode: 'smash' }, { rampFrames: -1 }, { easeFrames: 2.5 }]) {
      expect(safeParseProject(withPunch({ ...punchIn, ...bad })).ok).toBe(false);
    }
  });

  it('parses a card beat with optional closing video plate, trim, and plateLayout', () => {
    const card = {
      id: 'end-card',
      type: 'card',
      durationFrames: 72,
      text: 'Get more done together, with Muse.',
      background: '#FFFFFF',
      color: '#111112',
      plate: 'closing-clip',
      plateTrimInFrame: 24,
      plateLayout: {
        '9x16': { mode: 'contain', scale: 1.5, offsetX: 0, offsetY: 240, fill: '#FFFFFF' },
        '16x9': { mode: 'cover', scale: 1, offsetX: 0, offsetY: 0 },
      },
    };
    const parsed = parseProject({ id: 'card-plate', name: 'Card Plate', beats: [card] });
    expect(parsed.beats[0]).toMatchObject(card);
    // Reject negative trim or invalid mode
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...card, plateTrimInFrame: -1 }] }).ok).toBe(false);
    expect(
      safeParseProject({
        id: 'bad',
        name: 'Bad',
        beats: [{ ...card, plateLayout: { '9x16': { mode: 'stretch', scale: 1, offsetX: 0, offsetY: 0 } } }],
      }).ok,
    ).toBe(false);
  });

  it('parses card plateStyle (bubble / inline), plateCrop, plateSize, headlinesByFormat, and gradient backgrounds', () => {
    const inlineCard = {
      id: 'end-card',
      type: 'card',
      durationFrames: 84,
      text: 'Get more done together, with Muse.',
      headlinesByFormat: {
        '9x16': 'Get more\ndone {{plate}} together,\nwith Muse.',
        '16x9': 'Get more done {{plate}} together,\nwith Muse.',
      },
      background: 'linear-gradient(180deg, #FFFFFF 0%, #FFFFFF 68%, #EEF5FF 100%)',
      color: '#111112',
      plate: 'closing-clip',
      plateStyle: 'inline',
      plateCrop: { zoom: 1.65, x: 0.49, y: 0.48 },
      plateSize: 1.05,
      plateTrimInFrame: 22,
    };
    const parsed = parseProject({ id: 'card-inline', name: 'Card Inline', beats: [inlineCard] });
    expect(parsed.beats[0]).toMatchObject(inlineCard);
    expect(safeParseProject({ id: 'ok', name: 'OK', beats: [{ ...inlineCard, plateCrop: { zoom: 8, x: 0.5, y: 0.44 } }] }).ok).toBe(true);
    expect(
      parseProject({
        id: 'card-locale-plate',
        name: 'Card Locale Plate',
        beats: [{ ...inlineCard, localePlates: { 'ja-JP': 'closing-clip-ja' }, localePlateTrims: { 'ja-JP': 14 } }],
      }).beats[0],
    ).toMatchObject({ localePlates: { 'ja-JP': 'closing-clip-ja' }, localePlateTrims: { 'ja-JP': 14 } });
    expect(
      safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, localePlateTrims: { 'ja-JP': -1 } }] }).ok,
    ).toBe(false);
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateStyle: 'floating' }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateCrop: { zoom: 10 } }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateSize: 0.1 }] }).ok).toBe(false);

    for (const plateTreatment of ['borderless', 'soft', 'framed', 'card'] as const) {
      for (const plateAspect of ['pill', 'wide', 'square'] as const) {
        expect(
          parseProject({ id: 'ok', name: 'OK', beats: [{ ...inlineCard, plateTreatment, plateAspect }] }).beats[0],
        ).toMatchObject({ plateTreatment, plateAspect });
      }
    }
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateTreatment: 'neon' }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateAspect: 'tall' }] }).ok).toBe(false);
  });

  it('parses CardBeat.phone overlay with webgl3d + muse-network space and rejects invalid phone fields', () => {
    const compositeCard = {
      id: 'end-card',
      type: 'card',
      durationFrames: 90,
      text: 'Bring your people {{plate}} and plans together, with Muse Network.',
      background: '#FFFFFF',
      color: '#111112',
      plate: 'closing-clip',
      plateStyle: 'inline',
      positions: { '16x9': { x: 960, y: 225 } },
      phone: {
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'bottom', startFrame: 6, durationFrames: 22, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1180, height: 1520 } },
        screen: [{ kind: 'space', atFrame: 0, space: 'muse-network', animate: true }],
        screenStartFrame: 28,
      },
    };
    const parsed = parseProject({ id: 'card-phone', name: 'Card Phone', beats: [compositeCard] });
    expect(parsed.beats[0]).toMatchObject({
      phone: {
        device: { kind: 'webgl3d', finish: 'natural-titanium' },
        entrance: { direction: 'bottom', startFrame: 6, durationFrames: 22, easing: 'easeOutQuint' },
        layout: { '16x9': { cx: 960, cy: 1180, height: 1520 } },
        screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
        screenStartFrame: 28,
      },
    });

    // Defaults device to webgl3d and screenStartFrame to 0 when omitted
    const minimal = parseProject({
      id: 'card-phone-min',
      name: 'Min',
      beats: [
        {
          ...compositeCard,
          phone: { entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' } },
        },
      ],
    });
    const minBeat = minimal.beats[0];
    expect(minBeat?.type === 'card' ? minBeat.phone : undefined).toMatchObject({
      device: { kind: 'webgl3d' },
      layout: {},
      screen: [],
      screenStartFrame: 0,
    });

    // Rejects invalid entrance direction or unknown space id
    expect(
      safeParseProject({
        id: 'bad',
        name: 'Bad',
        beats: [{ ...compositeCard, phone: { ...compositeCard.phone, entrance: { direction: 'diagonal', startFrame: 0, durationFrames: 10, easing: 'linear' } } }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseProject({
        id: 'bad',
        name: 'Bad',
        beats: [{ ...compositeCard, phone: { ...compositeCard.phone, screen: [{ kind: 'space', atFrame: 0, space: 'unknown-space' }] } }],
      }).ok,
    ).toBe(false);
  });

  it('parses top-level deviceOverlays, defaults to [] when omitted, and rejects invalid entries', () => {
    const without = parseProject({ id: 'no-ov', name: 'No Overlays', beats: [] });
    expect(without.deviceOverlays).toEqual([]);

    const withOverlay = parseProject({
      id: 'with-ov',
      name: 'With Overlays',
      beats: [
        { id: 'end-card', type: 'card', durationFrames: 144, text: 'Muse', background: '#FFFFFF', color: '#111112' },
      ],
      deviceOverlays: [
        {
          id: 'muse-network-phone',
          label: 'Muse Network UI (phone)',
          startFrame: 44,
          durationFrames: 100,
          device: { kind: 'webgl3d', finish: 'natural-titanium' },
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
          layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
          screen: [{ kind: 'space', atFrame: 0, space: 'muse-network', animate: true }],
          screenStartFrame: 24,
        },
      ],
    });
    expect(withOverlay.deviceOverlays).toHaveLength(1);
    expect(withOverlay.deviceOverlays?.[0]).toMatchObject({
      id: 'muse-network-phone',
      enabled: true,
      startFrame: 44,
      durationFrames: 100,
      device: { kind: 'webgl3d', finish: 'natural-titanium' },
      screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
      screenStartFrame: 24,
    });

    // Rejects negative startFrame, negative durationFrames, bad entrance direction, or unknown space id
    const baseOv = {
      id: 'ov1',
      startFrame: 10,
      durationFrames: 48,
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 12, easing: 'easeOutQuint' },
    };
    expect(safeParseProject({ id: 'b', name: 'B', deviceOverlays: [{ ...baseOv, startFrame: -1 }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'b', name: 'B', deviceOverlays: [{ ...baseOv, durationFrames: -5 }] }).ok).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, entrance: { direction: 'diagonal', startFrame: 0, durationFrames: 12, easing: 'linear' } }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, screen: [{ kind: 'space', atFrame: 0, space: 'unknown-space' }] }],
      }).ok,
    ).toBe(false);
  });

  it('parses top-level deviceOverlays, defaults to [] when omitted, and rejects invalid entries', () => {
    const without = parseProject({ id: 'no-ov', name: 'No Overlays', beats: [] });
    expect(without.deviceOverlays).toEqual([]);

    const withOverlay = parseProject({
      id: 'with-ov',
      name: 'With Overlays',
      beats: [
        { id: 'end-card', type: 'card', durationFrames: 144, text: 'Muse', background: '#FFFFFF', color: '#111112' },
      ],
      deviceOverlays: [
        {
          id: 'muse-network-phone',
          label: 'Muse Network UI (phone)',
          startFrame: 44,
          durationFrames: 100,
          device: { kind: 'webgl3d', finish: 'natural-titanium' },
          entrance: { direction: 'bottom', startFrame: 0, durationFrames: 24, easing: 'easeOutQuint' },
          layout: { '16x9': { cx: 960, cy: 1025, height: 1600 } },
          screen: [{ kind: 'space', atFrame: 0, space: 'muse-network', animate: true }],
          screenStartFrame: 24,
        },
      ],
    });
    expect(withOverlay.deviceOverlays).toHaveLength(1);
    expect(withOverlay.deviceOverlays?.[0]).toMatchObject({
      id: 'muse-network-phone',
      enabled: true,
      startFrame: 44,
      durationFrames: 100,
      device: { kind: 'webgl3d', finish: 'natural-titanium' },
      screen: [{ kind: 'space', atFrame: 0, template: 'sharedSpace', space: 'muse-network', animate: true }],
      screenStartFrame: 24,
    });

    // Rejects negative startFrame, negative durationFrames, bad entrance direction, or unknown space id
    const baseOv = {
      id: 'ov1',
      startFrame: 10,
      durationFrames: 48,
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 12, easing: 'easeOutQuint' },
    };
    expect(safeParseProject({ id: 'b', name: 'B', deviceOverlays: [{ ...baseOv, startFrame: -1 }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'b', name: 'B', deviceOverlays: [{ ...baseOv, durationFrames: -5 }] }).ok).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, entrance: { direction: 'diagonal', startFrame: 0, durationFrames: 12, easing: 'linear' } }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, screen: [{ kind: 'space', atFrame: 0, space: 'unknown-space' }] }],
      }).ok,
    ).toBe(false);
  });

  it('parses inTransition and outTransition on phone, scene, and card beats and rejects invalid settings', () => {
    const diveOut = { kind: 'lens-warp', direction: 'in', durationFrames: 8, zoom: 2.4, warp: 0.75, focusX: 0.5, focusY: 0.45 };
    const diveIn = { kind: 'lens-warp', direction: 'in', durationFrames: 10, zoom: 0.72, warp: 0.65 };
    const pullOut = { kind: 'velocity', direction: 'out', durationFrames: 8, zoom: 0.68 };
    const pullIn = { kind: 'lens-warp', direction: 'out', durationFrames: 10, zoom: 1.85, warp: 0.6 };

    const parsed = parseProject({
      id: 'transitions',
      name: 'Transitions',
      beats: [
        {
          id: 'p',
          type: 'phone',
          durationFrames: 48,
          entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
          outTransition: diveOut,
        },
        {
          id: 's',
          type: 'scene',
          durationFrames: 60,
          conversation: 'c',
          inTransition: diveIn,
          outTransition: pullOut,
        },
        {
          id: 'c',
          type: 'card',
          durationFrames: 36,
          text: 'Muse',
          background: '#FFFFFF',
          color: '#111112',
          inTransition: pullIn,
        },
      ],
    });
    expect(parsed.beats[0]).toMatchObject({ outTransition: diveOut });
    expect(parsed.beats[1]).toMatchObject({ inTransition: diveIn, outTransition: pullOut });
    expect(parsed.beats[2]).toMatchObject({ inTransition: pullIn });

    const withOut = (tr: object) => ({
      id: 'bad-tr',
      name: 'Bad',
      beats: [{ id: 'c', type: 'card', durationFrames: 36, text: 'X', background: '#fff', color: '#000', outTransition: tr }],
    });
    for (const bad of [
      { ...diveOut, kind: 'swirl' },
      { ...diveOut, direction: 'sideways' },
      { ...diveOut, durationFrames: -2 },
      { ...diveOut, durationFrames: 3.5 },
      { ...diveOut, zoom: 0 },
      { ...diveOut, warp: 1.5 },
      { ...diveOut, focusX: -0.1 },
      { ...diveOut, focusY: 1.2 },
    ]) {
      expect(safeParseProject(withOut(bad)).ok).toBe(false);
    }
  });

  it('parses all 10 studio 3D finishes, Phone3DKeyframePose, and dual-phone metadata on DeviceOverlay and PhoneBeat', () => {
    const allFinishes = [
      'natural-titanium',
      'black-titanium',
      'silver',
      'desert-titanium',
      'obsidian',
      'cobalt',
      'terracotta',
      'alpine-sage',
      'deep-plum',
      'starlight-cream',
    ] as const;

    const overlays = allFinishes.map((finish, idx) => ({
      id: `phone-${idx}`,
      label: `Phone ${idx}`,
      startFrame: idx * 10,
      durationFrames: 96,
      lane: idx % 2,
      zOrder: idx,
      pairId: 'pair-1',
      owner: idx % 2 === 0 ? 'sara' : 'ed',
      device: { kind: 'webgl3d' as const, finish },
      entrance: { direction: 'bottom' as const, startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' as const },
      poses: [
        {
          id: `pose-${idx}`,
          startFrame: 40,
          durationFrames: 24,
          easing: 'easeInOutCubic' as const,
          layout: { '16x9': { cx: 960, cy: 540, height: 880 } },
          yawDeg: -10,
          pitchDeg: 4,
          rollDeg: -2,
          depth: -1,
          arcX: -0.55,
          arcY: 0.04,
          opacity: 0.55,
        },
      ],
      layout: { '16x9': { cx: 650, cy: 540, height: 840 } },
      screen: [],
      screenStartFrame: 20,
    }));

    const parsed = parseProject({
      id: 'dual-phone-schema',
      name: 'Dual Phone Schema',
      beats: [
        {
          id: 'p1',
          type: 'phone',
          durationFrames: 96,
          owner: 'sara',
          device: { kind: 'webgl3d', finish: 'cobalt' },
          entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
          poses: [{ id: 'p-pose', startFrame: 12, durationFrames: 24, easing: 'easeOutCubic', depth: -0.5, opacity: 0.7 }],
        },
      ],
      deviceOverlays: overlays,
    });
    expect(parsed.deviceOverlays).toHaveLength(10);
    expect(parsed.deviceOverlays?.[5]).toMatchObject({
      device: { kind: 'webgl3d', finish: 'cobalt' },
      lane: 1,
      zOrder: 5,
      pairId: 'pair-1',
      owner: 'ed',
    });
    expect(parsed.deviceOverlays?.[5]?.poses?.[0]).toMatchObject({
      id: 'pose-5',
      depth: -1,
      arcX: -0.55,
      opacity: 0.55,
    });
    expect(parsed.beats[0]).toMatchObject({ owner: 'sara' });

    // Rejects unknown finishes and invalid pose bounds
    const baseOv = overlays[0]!;
    expect(safeParseProject({ id: 'b', name: 'B', deviceOverlays: [{ ...baseOv, device: { kind: 'webgl3d', finish: 'neon-pink' } }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'b', name: 'B', deviceOverlays: [{ ...baseOv, lane: -1 }] }).ok).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, poses: [{ ...baseOv.poses[0]!, opacity: 1.5 }] }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, poses: [{ ...baseOv.poses[0]!, opacity: -0.1 }] }],
      }).ok,
    ).toBe(false);
    expect(
      safeParseProject({
        id: 'b',
        name: 'B',
        deviceOverlays: [{ ...baseOv, poses: [{ ...baseOv.poses[0]!, id: '' }] }],
      }).ok,
    ).toBe(false);
  });

  it('migrateProject stamps a missing schemaVersion and leaves others alone', () => {
    expect(migrateProject({ id: 'x' })).toEqual({ id: 'x', schemaVersion: 1 });
    expect(migrateProject({ schemaVersion: 1, id: 'x' })).toEqual({ schemaVersion: 1, id: 'x' });
    expect(migrateProject(null)).toBe(null);
  });

  it('parses non-destructive visibility toggles (showChatAvatars, showEyebrow, showEyebrowAvatar, eyebrow.initial, showHumanPhotos, showInlinePlates)', () => {
    const parsed = parseProject({
      id: 'toggles',
      name: 'Toggles',
      conversations: [
        {
          id: 'chat',
          variant: 'agent-user',
          participants: ['you', 'muse'],
          lines: [
            {
              id: 'l1',
              speaker: 'muse',
              text: 'Dan confirmed!',
              inFrame: 0,
              eyebrow: { text: 'School pick-up', highlight: 'School', avatar: 'av-dan', initial: 'D' },
            },
          ],
        },
      ],
      beats: [
        {
          id: 'p1',
          type: 'phone',
          durationFrames: 48,
          entrance: { direction: 'none', startFrame: 0, durationFrames: 0, easing: 'linear' },
          screen: [
            {
              kind: 'thread',
              atFrame: 0,
              conversation: 'chat',
              template: 'museChat',
              showChatAvatars: false,
              showEyebrow: true,
              showEyebrowAvatar: false,
            },
            {
              kind: 'space',
              atFrame: 24,
              space: 'girls-mountain-weekend',
              showHumanPhotos: false,
            },
          ],
        },
        {
          id: 'c1',
          type: 'card',
          durationFrames: 48,
          text: 'Bring your people {{plate}} together.',
          background: '#FFFFFF',
          color: '#111112',
          plate: 'closing-clip',
          plateStyle: 'inline',
          showInlinePlates: false,
        },
      ],
    });
    expect(parsed.conversations[0]?.lines[0]?.eyebrow).toEqual({
      text: 'School pick-up',
      highlight: 'School',
      avatar: 'av-dan',
      initial: 'D',
    });
    expect(parsed.beats[0]).toMatchObject({
      screen: [
        { kind: 'thread', showChatAvatars: false, showEyebrow: true, showEyebrowAvatar: false },
        { kind: 'space', space: 'girls-mountain-weekend', showHumanPhotos: false },
      ],
    });
    expect(parsed.beats[1]).toMatchObject({ plateStyle: 'inline', showInlinePlates: false });
  });
});
