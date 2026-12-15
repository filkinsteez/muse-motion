import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../engine/defaults';
import type { CardBeat, PhoneBeat, Project, SceneBeat } from '../../engine/schema';
import { buildTimeline, resolveLines } from '../../engine/timeline';
import { conversationDisplays, findDisplay, makeBeat, splitBeat } from './beats';
import { clearLineOverrides, copyBeatStrings, effectiveTiming, getCardHeadline, remapScreenStrings, setCardHeadline, setText, setTiming } from './edit';
import { buildEditLayout, fitPpf, rulerStep, seqToX, STUB_PX, xToSeq } from './editTime';

function fixture(): Project {
  const p = createEmptyProject('Test');
  p.participants = [
    { id: 'a', kind: 'agent', displayName: 'Jollybot', ownerLabel: 'Your Muse', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
    { id: 'b', kind: 'agent', displayName: 'Nomos', ownerLabel: "Dan's Muse", color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
  ];
  p.conversations = [
    {
      id: 'c1',
      variant: 'agent-agent',
      participants: ['a', 'b'],
      lines: [
        { id: 'l1', speaker: 'a', text: 'Hello', inFrame: 5 },
        { id: 'l2', speaker: 'b', text: 'Hi', inFrame: 55, outFrame: 100 },
      ],
    },
  ];
  p.locales['ja-JP'] = { text: {}, timing: {}, participants: {}, strings: {} };
  p.beats = [
    { id: 'p1', type: 'phone', durationFrames: 96, device: { kind: 'placeholder' }, entrance: { direction: 'bottom', startFrame: 0, durationFrames: 20, easing: 'easeOutQuint' }, layout: {}, screen: [{ kind: 'thread', atFrame: 0, conversation: 'c1', template: 'conversationHistory', conversationStart: 6 }], screenStartFrame: 24, background: { kind: 'transparent' } },
    { id: 's1', type: 'scene', durationFrames: 168, plateLayout: {}, conversation: 'c1', characterZones: [], enabled: false },
    { id: 'k1', type: 'card', durationFrames: 48, text: 'End', background: '#fff', color: '#111' },
  ];
  return p;
}

describe('locale-aware timing and text', () => {
  it('writes base timing in the default locale', () => {
    const p = fixture();
    setTiming(p, 'en-US', 'c1', 'l1', { inFrame: 10, outFrame: 40 });
    expect(p.conversations[0].lines[0]).toMatchObject({ inFrame: 10, outFrame: 40 });
    setTiming(p, 'en-US', 'c1', 'l1', { inFrame: 12 });
    expect(p.conversations[0].lines[0].outFrame).toBeUndefined();
  });

  it('writes locale overrides elsewhere and leaves base cues untouched', () => {
    const p = fixture();
    setTiming(p, 'ja-JP', 'c1', 'l2', { inFrame: 60, outFrame: 130 });
    setText(p, 'ja-JP', 'c1', 'l2', 'はい');
    expect(p.conversations[0].lines[1]).toMatchObject({ inFrame: 55, outFrame: 100, text: 'Hi' });
    expect(effectiveTiming(p, 'ja-JP', p.conversations[0].lines[1])).toEqual({ inFrame: 60, outFrame: 130, overridden: true });
    expect(resolveLines(p, 'c1', 'ja-JP', 0, 168)[1]).toMatchObject({ text: 'はい', inFrame: 60, outFrame: 130 });
    setText(p, 'ja-JP', 'c1', 'l2', '');
    expect(p.locales['ja-JP'].text.l2).toBeUndefined();
    clearLineOverrides(p, 'ja-JP', 'l2');
    expect(p.locales['ja-JP'].timing.l2).toBeUndefined();
  });

  it('keeps outFrame after inFrame', () => {
    const p = fixture();
    setTiming(p, 'en-US', 'c1', 'l2', { inFrame: 80, outFrame: 70 });
    expect(p.conversations[0].lines[1]).toMatchObject({ inFrame: 80, outFrame: 81 });
  });
});

describe('localized string keys', () => {
  it('re-indexes screen strings and copies beat strings', () => {
    const p = fixture();
    p.locales['ja-JP'].strings = { 'screen:p1:0:title': 'A', 'screen:p1:1:body': 'B', 'thread:p1:1:title': 'T', 'card:k1': 'C' };
    remapScreenStrings(p, 'p1', (i) => (i === 0 ? null : i - 1));
    expect(p.locales['ja-JP'].strings).toEqual({ 'screen:p1:0:body': 'B', 'thread:p1:0:title': 'T', 'card:k1': 'C' });
    copyBeatStrings(p, 'k1', 'k2');
    copyBeatStrings(p, 'p1', 'p2');
    expect(p.locales['ja-JP'].strings['card:k2']).toBe('C');
    expect(p.locales['ja-JP'].strings['thread:p2:0:title']).toBe('T');
    copyBeatStrings(p, 'p1', null);
    expect(Object.keys(p.locales['ja-JP'].strings).some((k) => k.includes(':p1:'))).toBe(false);
  });
});

describe('conversation displays', () => {
  it('finds scene and thread displays with their offsets', () => {
    const p = fixture();
    const d = conversationDisplays(p);
    expect(d.map((x) => [x.beat.id, x.kind, x.offset])).toEqual([
      ['p1', 'thread', 30],
      ['s1', 'scene', 0],
    ]);
    expect(findDisplay(p, 'c1', 's1')?.beat.id).toBe('s1');
    expect(findDisplay(p, 'c1')?.beat.id).toBe('p1');
  });

  it('creates beats with sensible defaults', () => {
    const p = fixture();
    const { beat, conversation } = makeBeat(p, 'scene');
    expect(beat.type).toBe('scene');
    expect(conversation?.participants).toEqual(['a', 'b']);
    const phone = makeBeat(p, 'phone').beat;
    expect(phone.type === 'phone' && phone.entrance.easing).toBe('easeOutQuint');
  });
});

describe('timeline geometry', () => {
  it('collapses disabled beats to stubs and skips them in sequence time', () => {
    const p = fixture();
    const tl = buildTimeline(p);
    const ppf = fitPpf(p, tl, 2 * 10 + STUB_PX + 144, 10);
    expect(ppf).toBe(1); // 144 enabled frames fill 144 px
    const layout = buildEditLayout(p, tl, { ppf, pad: 10 });
    expect(layout.beats.map((b) => [b.left, b.width])).toEqual([
      [10, 96],
      [106, STUB_PX],
      [106 + STUB_PX, 48],
    ]);
    expect(layout.width).toBe(10 + 96 + STUB_PX + 48 + 10);
    // the card starts at sequence frame 96, right after the stub
    expect(seqToX(layout, 96)).toBe(106 + STUB_PX);
    expect(seqToX(layout, 10)).toBe(20);
    expect(xToSeq(layout, 106 + STUB_PX + 6.5)).toBe(102);
    // inside the disabled stub → snaps to the next enabled beat
    expect(xToSeq(layout, 110)).toBe(96);
    expect(xToSeq(layout, 9999)).toBe(96 + 47);
    expect(xToSeq(layout, -50)).toBe(0);
  });

  it('chooses readable ruler steps', () => {
    expect(rulerStep(24, 1).major).toBe(120);
    expect(rulerStep(24, 3).major).toBe(24);
    expect(rulerStep(24, 40).major).toBe(2);
  });
});

describe('splitBeat (split at playhead)', () => {
  function splitFixture(): Project {
    const p = fixture();
    p.assets = [
      { id: 'plate', kind: 'video', path: 'assets/plate.mov', durationSec: 10, frameCount: 240, source: { type: 'file' } },
      { id: 'still', kind: 'image', path: 'assets/still.png', source: { type: 'file' } },
    ];
    p.locales['ja-JP'].strings = { 'screen:p1:1:title': 'スペース', 'thread:p1:0:title': '履歴', 'card:k1': '終わり' };
    const phone = p.beats[0] as PhoneBeat;
    phone.durationFrames = 120;
    phone.screenStartFrame = 24;
    phone.exit = { direction: 'bottom', startFrame: 106, durationFrames: 12, easing: 'easeInCubic' };
    phone.punchIn = { startFrame: 80, durationFrames: 0, scale: 1.5, focusY: 0.2 };
    phone.screen = [
      { kind: 'thread', atFrame: 0, conversation: 'c1', template: 'conversationHistory', title: 'History' },
      { kind: 'space', atFrame: 40, template: 'sharedSpace', space: 'family-hub', animate: true },
      { kind: 'image', atFrame: 90, asset: 'still', fit: 'top' },
    ];
    const scene = p.beats[1] as SceneBeat;
    scene.enabled = true;
    scene.plate = 'plate';
    scene.plateTrimInFrame = 24;
    scene.conversationStart = 6;
    (p.beats[2] as CardBeat).fadeInFrames = 8;
    return p;
  }

  it('cuts a phone so the second clip carries on: no entrance, same screen clock, active screen at 0', () => {
    const p = splitFixture();
    const second = splitBeat(p, 'p1', 60, 'p2') as PhoneBeat;
    const first = p.beats[0] as PhoneBeat;
    expect(p.beats.map((b) => b.id)).toEqual(['p1', 'p2', 's1', 'k1']);
    expect(first.durationFrames + second.durationFrames).toBe(120);
    expect(first).toMatchObject({ durationFrames: 60, screenStartFrame: 24 });
    expect(first.exit).toBeUndefined();
    expect(first.punchIn).toBeUndefined();
    expect(first.screen.map((s) => [s.kind, s.atFrame])).toEqual([
      ['thread', 0],
      ['space', 40],
    ]);
    expect(second).toMatchObject({ durationFrames: 60, screenStartFrame: -36, entrance: { direction: 'none', startFrame: 0, durationFrames: 0 } });
    expect(second.screen.map((s) => [s.kind, s.atFrame])).toEqual([
      ['space', 0],
      ['image', 30],
    ]);
    expect(second.punchIn).toEqual({ startFrame: 20, durationFrames: 0, scale: 1.5, focusY: 0.2 });
    expect(second.exit).toMatchObject({ startFrame: 46, durationFrames: 12 });
    // screen strings follow their state: the space is screen 1 of p1 and screen 0 of p2
    expect(p.locales['ja-JP'].strings).toMatchObject({ 'screen:p1:1:title': 'スペース', 'thread:p1:0:title': '履歴', 'screen:p2:0:title': 'スペース' });
    expect(Object.keys(p.locales['ja-JP'].strings ?? {})).not.toContain('thread:p2:0:title');
  });

  it('keeps a running zoom going into the second clip', () => {
    const p = splitFixture();
    (p.beats[0] as PhoneBeat).punchIn = { startFrame: 50, durationFrames: 18, scale: 1.5 };
    const second = splitBeat(p, 'p1', 60, 'p2') as PhoneBeat;
    expect((p.beats[0] as PhoneBeat).punchIn).toEqual({ startFrame: 50, durationFrames: 18, scale: 1.5 });
    expect(second.punchIn).toEqual({ startFrame: 0, durationFrames: 8, scale: 1.5 });
  });

  it('cuts a scene by advancing the plate and pulling the cues back', () => {
    const p = splitFixture();
    const second = splitBeat(p, 's1', 100, 's2') as SceneBeat;
    expect(p.beats[2]).toMatchObject({ id: 's2', durationFrames: 68, plate: 'plate', plateTrimInFrame: 124, conversationStart: -94 });
    expect(p.beats[1]).toMatchObject({ durationFrames: 100, plateTrimInFrame: 24, conversationStart: 6 });
    // the same line lands on the same absolute frame either side of the cut
    const tl = buildTimeline(p);
    const start2 = tl.beats.find((rb) => rb.beat.id === 's2')!.start;
    const start1 = tl.beats.find((rb) => rb.beat.id === 's1')!.start;
    const l2 = resolveLines(p, 'c1', 'en-US', second.conversationStart ?? 0, second.durationFrames).find((l) => l.id === 'l2')!;
    const l1 = resolveLines(p, 'c1', 'en-US', 6, 100).find((l) => l.id === 'l2')!;
    expect(start2 + l2.inFrame).toBe(start1 + l1.inFrame);
  });

  it('leaves an image plate untrimmed', () => {
    const p = splitFixture();
    (p.beats[1] as SceneBeat).plate = 'still';
    delete (p.beats[1] as SceneBeat).plateTrimInFrame;
    const second = splitBeat(p, 's1', 100, 's2') as SceneBeat;
    expect(second.plateTrimInFrame).toBeUndefined();
  });

  it('cuts a card without a second fade and copies its translation', () => {
    const p = splitFixture();
    const second = splitBeat(p, 'k1', 20, 'k2') as CardBeat;
    expect(p.beats.find((b) => b.id === 'k1')).toMatchObject({ durationFrames: 20, fadeInFrames: 8 });
    expect(second).toMatchObject({ durationFrames: 28, fadeInFrames: 0, text: 'End' });
    expect(p.locales['ja-JP'].strings?.['card:k2']).toBe('終わり');
  });

  it('refuses a cut on or outside the edges', () => {
    const p = splitFixture();
    expect(splitBeat(p, 'p1', 0)).toBeNull();
    expect(splitBeat(p, 'p1', 120)).toBeNull();
    expect(splitBeat(p, 'nope', 10)).toBeNull();
    expect(p.beats).toHaveLength(3);
  });
});

describe('card headline editing (getCardHeadline / setCardHeadline)', () => {
  function makeCard(overrides: Partial<CardBeat> = {}): CardBeat {
    return {
      id: 'intro-connect',
      type: 'card',
      durationFrames: 57,
      text: 'Connect your Muse with the people close to you.',
      headlinesByFormat: {
        '9x16': 'Connect your Muse\nwith the people\nclose to you.',
        '16x9': 'Connect your Muse with\nthe people close to you.',
        '4x5': 'Connect your Muse\nwith the people\nclose to you.',
      },
      background: '#FFFFFF',
      color: '#111112',
      ...overrides,
    };
  }

  it('reads per-format headlinesByFormat when present and falls back to beat.text', () => {
    const card = makeCard();
    expect(getCardHeadline(card, '16x9')).toBe('Connect your Muse with\nthe people close to you.');
    expect(getCardHeadline(card, '9x16')).toBe('Connect your Muse\nwith the people\nclose to you.');

    const plain = makeCard({ headlinesByFormat: undefined });
    expect(getCardHeadline(plain, '16x9')).toBe('Connect your Muse with the people close to you.');
  });

  it('updates beat.text and clears stale headlinesByFormat when wording changes', () => {
    const card = makeCard();
    setCardHeadline(card, '16x9', 'Your Muse. Their Muse.\nConnected.');

    expect(card.text).toBe('Your Muse. Their Muse.\nConnected.');
    expect(card.headlinesByFormat).toBeUndefined();
    expect(getCardHeadline(card, '16x9')).toBe('Your Muse. Their Muse.\nConnected.');
    expect(getCardHeadline(card, '9x16')).toBe('Your Muse. Their Muse.\nConnected.');
    expect(getCardHeadline(card, '4x5')).toBe('Your Muse. Their Muse.\nConnected.');
  });

  it('clears stale headlinesByFormat even when editing a format that had no override entry', () => {
    const card = makeCard({
      headlinesByFormat: { '9x16': 'Connect your Muse\nwith the people\nclose to you.' },
    });
    setCardHeadline(card, '16x9', 'Your Muse. Their Muse.\nConnected.');

    expect(card.text).toBe('Your Muse. Their Muse.\nConnected.');
    expect(card.headlinesByFormat).toBeUndefined();
    expect(getCardHeadline(card, '9x16')).toBe('Your Muse. Their Muse.\nConnected.');
  });

  it('preserves other formats when only line breaks change in the active format', () => {
    const card = makeCard();
    setCardHeadline(card, '16x9', 'Connect your Muse\nwith the people close to you.');

    expect(card.headlinesByFormat).toEqual({
      '9x16': 'Connect your Muse\nwith the people\nclose to you.',
      '16x9': 'Connect your Muse\nwith the people close to you.',
      '4x5': 'Connect your Muse\nwith the people\nclose to you.',
    });
    expect(card.text).toBe('Connect your Muse with the people close to you.');
  });

  it('drops the active format override when line breaks are reverted to match beat.text', () => {
    const card = makeCard({
      headlinesByFormat: { '16x9': 'Connect your Muse with\nthe people close to you.' },
    });
    setCardHeadline(card, '16x9', 'Connect your Muse with the people close to you.');

    expect(card.headlinesByFormat).toBeUndefined();
    expect(card.text).toBe('Connect your Muse with the people close to you.');
  });

  it('writes directly to beat.text when no headlinesByFormat exists', () => {
    const card = makeCard({ headlinesByFormat: undefined });
    setCardHeadline(card, '16x9', 'Connect your Muse\nwith the people close to you.');

    expect(card.text).toBe('Connect your Muse\nwith the people close to you.');
    expect(card.headlinesByFormat).toBeUndefined();
  });
});
