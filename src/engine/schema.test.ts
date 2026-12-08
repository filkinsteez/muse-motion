import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults';
import { migrateProject, parseProject, safeParseProject } from './schema';

const fixture = JSON.parse(readFileSync(new URL('../../projects/parents-school-pickup.muse.json', import.meta.url), 'utf8'));

describe('schema', () => {
  it('parses the fixture', () => {
    const project = parseProject(fixture);
    expect(project.id).toBe('parents-school-pickup');
    expect(project.fps).toBe(24);
    expect(project.formats).toEqual(['9x16', '16x9', '4x5']);
    expect(project.beats.map((b) => b.id)).toEqual(['request-phone', 'agents-scene', 'payoff-phone', 'end-card']);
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
    expect(scene).toMatchObject({ enabled: true, speakerLabels: true, plateLayout: {}, characterZones: [] });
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
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateStyle: 'floating' }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateCrop: { zoom: 10 } }] }).ok).toBe(false);
    expect(safeParseProject({ id: 'bad', name: 'Bad', beats: [{ ...inlineCard, plateSize: 0.1 }] }).ok).toBe(false);
  });

  it('migrateProject stamps a missing schemaVersion and leaves others alone', () => {
    expect(migrateProject({ id: 'x' })).toEqual({ id: 'x', schemaVersion: 1 });
    expect(migrateProject({ schemaVersion: 1, id: 'x' })).toEqual({ schemaVersion: 1, id: 'x' });
    expect(migrateProject(null)).toBe(null);
  });
});
