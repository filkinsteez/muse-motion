import { describe, expect, it } from 'vitest';
import { createEmptyProject, DEFAULT_CARD_PLATE_TEXT_POS } from '../../engine/defaults';
import type { Asset, CardBeat, PhoneBeat, Project, SceneBeat } from '../../engine/schema';
import { addScreenCut, planAccepts, planBeatDrop, planStageDrop, setAvatar, setCardPlate, setDevice, setPlate, setScreen } from './drop';
import { assetUsages, newestFirst, remapAssetReferences } from './edit';

const asset = (id: string, kind: Asset['kind'], extra: Partial<Asset> = {}): Asset => ({ id, kind, path: `assets/${id}`, source: { type: 'file' }, ...extra });

const video10s = asset('clip', 'video', { durationSec: 10, frameCount: 240 });
const video5s = asset('short', 'video', { durationSec: 5, frameCount: 120 });
const still = asset('still', 'image');
const face = asset('face', 'avatar');
const frame2d = asset('frame.png', 'device');
const model = asset('phone.glb', 'device');

/** Card 0–47, phone 48–143, scene 144–311 (timeline frames). */
function fixture(): Project {
  const p = createEmptyProject('Test');
  p.participants = [
    { id: 'u', kind: 'user', displayName: 'Maya', ownerLabel: 'You', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
    { id: 'a', kind: 'agent', displayName: 'Jollybot', ownerLabel: 'Your Muse', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
    { id: 'b', kind: 'agent', displayName: 'Nomos', ownerLabel: "Dan's Muse", color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
  ];
  p.assets = [video10s, video5s, still, face, frame2d, model];
  p.locales['ja-JP'] = { text: {}, timing: {}, participants: {}, strings: { 'screen:p1:1:title': '旧' } };
  p.beats = [
    { id: 'k1', type: 'card', durationFrames: 48, text: 'Hi', background: '#fff', color: '#111' },
    {
      id: 'p1',
      type: 'phone',
      durationFrames: 96,
      device: { kind: 'placeholder' },
      entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' },
      layout: {},
      screen: [
        { kind: 'image', atFrame: 0, asset: 'old-a', fit: 'top' },
        { kind: 'placeholder', atFrame: 40, title: 'Later' },
      ],
      screenStartFrame: 24,
      background: { kind: 'transparent' },
    },
    { id: 's1', type: 'scene', durationFrames: 168, plate: 'old-plate', plateTrimInFrame: 30, plateLayout: {}, conversation: 'c1', characterZones: [] },
  ];
  return p;
}

const card = (p: Project) => p.beats.find((b): b is CardBeat => b.id === 'k1')!;
const phone = (p: Project) => p.beats.find((b): b is PhoneBeat => b.id === 'p1')!;
const scene = (p: Project) => p.beats.find((b): b is SceneBeat => b.id === 's1')!;

describe('planStageDrop', () => {
  it('acts on the beat under the playhead', () => {
    const p = fixture();
    expect(planStageDrop(p, 200, 'video', 'left')).toEqual({ action: 'plate', beatId: 's1', label: 'Drop to replace scene plate', jump: false });
    expect(planStageDrop(p, 60, 'video', 'left')).toMatchObject({ action: 'screen', beatId: 'p1', label: 'Drop to set phone screen' });
    expect(planStageDrop(p, 60, 'image', 'left')).toMatchObject({ action: 'screen', beatId: 'p1' });
    expect(planStageDrop(p, 200, 'image', 'left')).toMatchObject({ action: 'plate', beatId: 's1', label: 'Drop to use as scene background' });
  });

  it('sets the closing video or background when on a card beat, and falls back for devices', () => {
    const p = fixture();
    expect(planStageDrop(p, 10, 'video', 'left')).toEqual({ action: 'card-plate', beatId: 'k1', label: 'Drop to set closing video', jump: false });
    expect(planStageDrop(p, 10, null, 'left')).toEqual({ action: 'card-plate', beatId: 'k1', label: 'Drop to set closing video', jump: false });
    expect(planStageDrop(p, 10, 'image', 'left')).toEqual({ action: 'card-plate', beatId: 'k1', label: 'Drop to set card background', jump: false });
    expect(planStageDrop(p, 10, 'device', 'left')).toMatchObject({ action: 'device', beatId: 'p1', jump: true });
  });

  it('gives avatars to the left or right speaker', () => {
    const p = fixture();
    expect(planStageDrop(p, 200, 'avatar', 'left')).toEqual({ action: 'avatar', participantId: 'a', label: 'Drop to set Your Muse avatar' });
    expect(planStageDrop(p, 200, 'avatar', 'right')).toEqual({ action: 'avatar', participantId: 'b', label: "Drop to set Dan's Muse avatar" });
  });

  it('refuses what the stage cannot use', () => {
    const p = fixture();
    expect(planStageDrop(p, 200, 'audio', 'left').action).toBe('none');
    p.beats = [];
    expect(planStageDrop(p, 10, 'video', 'left')).toEqual({ action: 'none', label: 'Add a scene or phone beat first' });
  });
});

describe('planStageDrop for a Lottie', () => {
  it('fills the Wordmark slot of the card under the playhead, else the first card with a {{wordmark}} token', () => {
    const p = fixture();
    const lottie = asset('mark.json', 'lottie', { fps: 60, frameCount: 90 });
    expect(planStageDrop(p, 10, 'lottie', 'left')).toEqual({ action: 'none', label: 'Add {{wordmark}} to a card headline first' });
    card(p).text = 'Introducing {{wordmark}} shared spaces';
    expect(planStageDrop(p, 10, 'lottie', 'left')).toEqual({ action: 'wordmark', beatId: 'k1', label: 'Drop to set card wordmark', jump: false });
    const plan = planStageDrop(p, 200, 'lottie', 'left');
    expect(plan).toMatchObject({ action: 'wordmark', beatId: 'k1', jump: true });
    expect(planAccepts(plan, lottie)).toBe(true);
    expect(planAccepts(plan, video10s)).toBe(false);
  });
});

describe('planBeatDrop', () => {
  it('scene beats take a plate, cards take a closing video/background, phone beats a screen or a device', () => {
    const p = fixture();
    expect(planBeatDrop(scene(p), 'video')).toMatchObject({ action: 'plate', label: 'Replace plate' });
    expect(planBeatDrop(card(p), 'video')).toEqual({ action: 'card-plate', beatId: 'k1', label: 'Drop to set closing video', jump: false });
    expect(planBeatDrop(card(p), null)).toEqual({ action: 'card-plate', beatId: 'k1', label: 'Drop to set closing video', jump: false });
    expect(planBeatDrop(card(p), 'image')).toEqual({ action: 'card-plate', beatId: 'k1', label: 'Set background', jump: false });
    expect(planBeatDrop(card(p), 'device').action).toBe('none');
    expect(planBeatDrop(card(p), 'avatar').action).toBe('none');
    expect(planBeatDrop(phone(p), 'image')).toMatchObject({ action: 'screen', label: 'Set screen' });
    expect(planBeatDrop(phone(p), 'device')).toMatchObject({ action: 'device' });
    expect(planBeatDrop(scene(p), 'avatar').action).toBe('none');
    expect(planAccepts(planBeatDrop(card(p), 'video'), video10s)).toBe(true);
    expect(planAccepts(planBeatDrop(card(p), 'video'), still)).toBe(true);
    expect(planAccepts(planBeatDrop(card(p), 'video'), frame2d)).toBe(false);
  });
});

describe('drop edits', () => {
  it('keeps a plate trim that still fits, else starts 1 s in when the clip is long enough, else at 0', () => {
    const p = fixture();
    setPlate(p, 's1', video10s);
    expect(scene(p)).toMatchObject({ plate: 'clip', plateTrimInFrame: 30 });
    scene(p).plateTrimInFrame = 100;
    setPlate(p, 's1', video10s);
    expect(scene(p).plateTrimInFrame).toBe(24);
    setPlate(p, 's1', video5s);
    expect(scene(p).plateTrimInFrame).toBe(0);
    setPlate(p, 's1', still);
    expect(scene(p).plate).toBe('still');
    expect(scene(p).plateTrimInFrame).toBeUndefined();
  });

  it('sets a card closing video, clears mark, trims 24f when long enough, and shifts 9:16 headline above characters', () => {
    const p = fixture();
    card(p).mark = { assets: ['face'] };
    card(p).positions = { '9x16': { x: 540, y: 928 } };
    setCardPlate(p, 'k1', video10s);
    expect(card(p)).toMatchObject({
      plate: 'clip',
      plateTrimInFrame: 24,
      positions: { '9x16': DEFAULT_CARD_PLATE_TEXT_POS['9x16'] },
    });
    expect(card(p).mark).toBeUndefined();

    // Short video (< durationFrames + 24) starts at 0
    const tiny = asset('tiny', 'video', { durationSec: 2, frameCount: 48 });
    card(p).plateTrimInFrame = undefined;
    setCardPlate(p, 'k1', tiny);
    expect(card(p).plateTrimInFrame).toBe(0);

    // Still image removes plateTrimInFrame
    setCardPlate(p, 'k1', still);
    expect(card(p).plate).toBe('still');
    expect(card(p).plateTrimInFrame).toBeUndefined();

    // Inline card keeps frame-centered positioning (doesn't force full-plate 9:16 top offset) and restores inline when {{plate}} is present
    const p2 = fixture();
    card(p2).text = 'Bring your people {{plate}} and plans together.';
    setCardPlate(p2, 'k1', video5s);
    expect(card(p2).plateStyle).toBe('inline');
    expect(card(p2).positions).toBeUndefined();
  });

  it('replaces the screen showing at the playhead and drops its strings', () => {
    const p = fixture();
    setScreen(p, 'p1', video10s, 50);
    expect(phone(p).screen[1]).toEqual({ kind: 'video', atFrame: 40, asset: 'clip', trimInFrame: 0 });
    expect(p.locales['ja-JP'].strings).toEqual({});
    setScreen(p, 'p1', still, 0);
    expect(phone(p).screen[0]).toEqual({ kind: 'image', atFrame: 0, asset: 'still', fit: 'top' });
  });

  it('adds a first screen when none shows yet', () => {
    const p = fixture();
    phone(p).screen = [];
    setScreen(p, 'p1', still, 30);
    expect(phone(p).screen).toEqual([{ kind: 'image', atFrame: 0, asset: 'still', fit: 'top' }]);
  });

  it('adds a screen cut at the playhead in order', () => {
    const p = fixture();
    addScreenCut(p, 'p1', still, 20);
    expect(phone(p).screen.map((s) => s.atFrame)).toEqual([0, 20, 40]);
    addScreenCut(p, 'p1', video5s, 20);
    expect(phone(p).screen).toHaveLength(3);
    expect(phone(p).screen[1]).toMatchObject({ kind: 'video', asset: 'short' });
  });

  it('uses a 2D frame as the device and a .glb as the 3D model', () => {
    const p = fixture();
    setDevice(p, 'p1', frame2d);
    expect(phone(p).device).toEqual({ kind: 'asset', asset: 'frame.png' });
    phone(p).device = { kind: 'webgl3d', finish: 'silver' };
    setDevice(p, 'p1', model);
    expect(phone(p).device).toEqual({ kind: 'webgl3d', finish: 'silver', modelAsset: 'phone.glb' });
  });

  it('sets an avatar', () => {
    const p = fixture();
    setAvatar(p, 'b', face);
    expect(p.participants[2].avatar).toBe('face');
  });
});

describe('asset helpers', () => {
  it('counts and remaps a 3D model and a CardBeat plate as uses', () => {
    const p = fixture();
    phone(p).device = { kind: 'webgl3d', modelAsset: 'phone.glb' };
    card(p).plate = 'clip';
    expect(assetUsages(p, 'phone.glb')).toEqual(['p1 3D model']);
    expect(assetUsages(p, 'clip')).toEqual(['k1 plate']);
    remapAssetReferences(p, 'phone.glb', 'phone2.glb');
    remapAssetReferences(p, 'clip', 'clip2');
    expect(phone(p).device).toEqual({ kind: 'webgl3d', modelAsset: 'phone2.glb' });
    expect(card(p).plate).toBe('clip2');
  });

  it('lists newest imports first, later-added first on ties, undated last', () => {
    const at = (id: string, importedAt?: string) => asset(id, 'image', { source: { type: 'file', importedAt } });
    const list = [at('undated-1'), at('old', '2026-12-04T10:00:00Z'), at('batch-1', '2026-12-05T10:00:00Z'), at('batch-2', '2026-12-05T10:00:00Z'), at('undated-2'), at('new', '2026-12-05T12:00:00Z')];
    expect(newestFirst(list).map((a) => a.id)).toEqual(['new', 'batch-2', 'batch-1', 'old', 'undated-2', 'undated-1']);
  });
});
