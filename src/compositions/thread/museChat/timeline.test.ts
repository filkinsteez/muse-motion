import { describe, expect, it } from 'vitest';
import {
  caretBlink,
  chatMotionSpans,
  chatTimeline,
  composerExpansion,
  composerWrapStops,
  graphemes,
  keyboardProgress,
  keyPress,
  rowFrames,
  typedCount,
  typedText,
  typingPlan,
  visualLineCount,
  type ChatLine,
  type TypingPlan,
} from './timeline';

const user = (inFrame: number, typing = false): ChatLine => ({ inFrame, typing, kind: 'user' });
const agent = (inFrame: number, typing = false): ChatLine => ({ inFrame, typing, kind: 'agent' });

describe('chatTimeline', () => {
  it('types an opening user line from its inFrame for 2.8 s, pauses, sends it, then lands replies at their inFrame', () => {
    const tl = chatTimeline([user(0), agent(90)], 24);
    expect(tl.intro).toEqual({ lineIndex: 0, typeStart: 0, typeEnd: 67, send: 73 });
    expect(tl.rows).toEqual([
      { kind: 'user', appear: 73, start: 73 },
      { kind: 'agent', appear: 90, start: 90 },
    ]);
  });

  it('honours custom typing and send-pause times', () => {
    expect(chatTimeline([user(10)], 24, { typeSeconds: 2.5 }).intro).toEqual({ lineIndex: 0, typeStart: 10, typeEnd: 70, send: 76 });
    expect(chatTimeline([user(10)], 24, { sendPauseSeconds: 0.5 }).intro).toEqual({ lineIndex: 0, typeStart: 10, typeEnd: 77, send: 89 });
    expect(chatTimeline([user(10)], 24, { sendPauseSeconds: 0 }).intro).toEqual({ lineIndex: 0, typeStart: 10, typeEnd: 77, send: 77 });
  });

  it('sends the opening at its inFrame, untyped and without a pause, when typeSeconds is 0', () => {
    const tl = chatTimeline([user(5), agent(30)], 24, { typeSeconds: 0, sendPauseSeconds: 2 });
    expect(tl.intro).toEqual({ lineIndex: 0, typeStart: 5, typeEnd: 5, send: 5 });
    expect(tl.rows.map((r) => r.appear)).toEqual([5, 30]);
  });

  it('never lands a reply before the message above it, and starts typing bubbles after it', () => {
    const tl = chatTimeline([user(0), agent(10, true)], 24);
    expect(tl.rows[1]).toEqual({ kind: 'agent', appear: 73, start: 73 });
    const later = chatTimeline([user(0), agent(90, true)], 24);
    expect(later.rows[1]).toEqual({ kind: 'agent', appear: 90, start: 74 });
  });

  it('has no typed opening or keyboard when the Muse speaks first without a typed user reply', () => {
    const tl = chatTimeline([agent(5), user(30)], 24);
    expect(tl.intro).toBeNull();
    expect(tl.rows.map((r) => r.appear)).toEqual([5, 30]);
    expect(keyboardProgress(0, tl.intro, 24)).toBe(1);
  });

  it('types a proactive agent-first chat user reply when typing is true and delays following replies', () => {
    const tl = chatTimeline([agent(0), user(20, true), agent(80)], 24, { typeSeconds: 1.5, sendPauseSeconds: 0.25 });
    expect(tl.intro).toEqual({ lineIndex: 1, typeStart: 20, typeEnd: 56, send: 62 });
    expect(tl.rows).toEqual([
      { kind: 'agent', appear: 0, start: 0 },
      { kind: 'user', appear: 62, start: 62 },
      { kind: 'agent', appear: 80, start: 80 },
    ]);
    // Following agent line never lands before the sent user reply.
    const clamped = chatTimeline([agent(0), user(20, true), agent(80)], 24);
    expect(clamped.intro).toEqual({ lineIndex: 1, typeStart: 20, typeEnd: 87, send: 93 });
    expect(clamped.rows).toEqual([
      { kind: 'agent', appear: 0, start: 0 },
      { kind: 'user', appear: 93, start: 93 },
      { kind: 'agent', appear: 93, start: 93 },
    ]);
    // The sent user reply rises out from behind the composer, while agent lines settle normally.
    const sent = rowFrames(tl, [44, 66, 44], 44, 12, 62, 24)[1]!.riseY;
    const proactive = rowFrames(tl, [44, 66, 44], 44, 12, 0, 24)[0]!.riseY;
    expect(sent / proactive).toBeCloseTo(2.4, 9);
  });

  it('scales its timing with fps', () => {
    expect(chatTimeline([user(0)], 60).intro).toEqual({ lineIndex: 0, typeStart: 0, typeEnd: 168, send: 183 });
  });
});

describe('typing', () => {
  it('reveals graphemes from the typing start to its end, monotonically', () => {
    const plan = typingPlan('Check who can cover', 'en-US', 10, 22);
    expect(plan.graphemes).toHaveLength(19);
    expect(plan.appear[0]).toBe(10);
    expect(plan.appear.at(-1)).toBeCloseTo(32, 9);
    plan.appear.forEach((t, i) => i > 0 && expect(t).toBeGreaterThan(plan.appear[i - 1]!));
    expect(typedText(plan, 9.99)).toBe('');
    expect(typedText(plan, 10)).toBe('C');
    expect(typedText(plan, 32)).toBe('Check who can cover');
  });

  it('is deterministic and continuous in fractional frames', () => {
    const a = typingPlan('Check who can cover Thursday', 'en-US', 0, 22);
    const b = typingPlan('Check who can cover Thursday', 'en-US', 0, 22);
    expect(a).toEqual(b);
    let last = 0;
    for (let f = 0; f <= 22; f += 0.25) {
      const n = typedCount(a, f);
      expect(n).toBeGreaterThanOrEqual(last);
      last = n;
    }
  });

  const FULL = "Check who can cover Thursday's early school pickup and update our family hub.";
  const gaps = (plan: TypingPlan) => plan.appear.slice(1).map((t, i) => t - plan.appear[i]!);
  // Most graphemes that land between one whole frame and the next.
  const mostPerFrame = (plan: TypingPlan) => {
    let most = 0;
    for (let f = Math.floor(plan.appear[0]!); f <= Math.ceil(plan.appear.at(-1)!); f++) {
      most = Math.max(most, typedCount(plan, f) - typedCount(plan, f - 1));
    }
    return most;
  };

  it('types at a dead-even pace with no variation', () => {
    const plan = typingPlan(FULL, 'en-US', 7, 68, { variation: 0 });
    expect(plan.graphemes).toHaveLength(77);
    gaps(plan).forEach((g) => expect(g).toBeCloseTo(68 / 76, 9));
  });

  it('types character by character with a human rhythm that grows with the variation', () => {
    expect(typingPlan(FULL, 'en-US', 7, 68)).toEqual(typingPlan(FULL, 'en-US', 7, 68, { variation: 0.55, seed: 0 }));
    for (const variation of [0.55, 1]) {
      const plan = typingPlan(FULL, 'en-US', 7, 68, { variation });
      expect(plan.appear[0]).toBe(7);
      expect(plan.appear.at(-1)).toBe(7 + 68);
      const gap = gaps(plan);
      gap.forEach((g) => expect(g).toBeGreaterThan(0));
      expect(Math.max(...gap) / Math.min(...gap)).toBeGreaterThan(variation === 1 ? 3 : 2);
      // gap[k - 1] is the time before grapheme k.
      const before = (at: string) => gap[FULL.indexOf(at) - 1]!;
      const letters = plan.graphemes.flatMap((g, k) => (k > 0 && /\p{Ll}/u.test(g) && /\p{Ll}/u.test(plan.graphemes[k - 1]!) ? [gap[k - 1]!] : []));
      const spaces = plan.graphemes.flatMap((g, k) => (g === ' ' ? [gap[k - 1]!] : []));
      // Letters ripple quicker than the space bar's breath; the "oo" in "school" is the quickest tap of all.
      expect(Math.max(...letters)).toBeLessThanOrEqual(Math.min(...spaces));
      expect(before('ol pickup')).toBe(Math.min(...gap));
      // Shift, the apostrophe and the full stop take a beat.
      for (const at of ['Thursday', "'s", '.']) expect(before(at)).toBeGreaterThan(Math.max(...letters));
      // Two short clause pauses, before "Thursday's" and "and", are the longest gaps, and nothing stalls.
      const longest = [...gap].sort((a, b) => b - a).slice(0, 2);
      expect(longest.sort((a, b) => a - b)).toEqual([before('Thursday'), before('and ')].sort((a, b) => a - b));
      expect(Math.max(...gap) / (68 / 76)).toBeLessThan(3);
    }
  });

  it('never lands a whole word at once: at most two characters a frame at the default rhythm, three when it swings most', () => {
    for (const duration of [68, 59]) {
      for (let seed = 0; seed < 10; seed++) {
        expect(mostPerFrame(typingPlan(FULL, 'en-US', 0, duration, { seed }))).toBeLessThanOrEqual(2);
        expect(mostPerFrame(typingPlan(FULL, 'en-US', 0, duration, { variation: 1, seed }))).toBeLessThanOrEqual(3);
      }
    }
  });

  it('picks a different rhythm for each seed, still ending on time', () => {
    const a = typingPlan(FULL, 'en-US', 0, 68, { seed: 1 });
    const b = typingPlan(FULL, 'en-US', 0, 68, { seed: 2 });
    expect(a.appear).not.toEqual(b.appear);
    expect(typingPlan(FULL, 'en-US', 0, 68, { seed: 1 })).toEqual(a);
    expect([a.appear.at(-1), b.appear.at(-1)]).toEqual([68, 68]);
  });

  it('types German and Japanese with the same human pacing, ending exactly on time', () => {
    for (const [locale, text] of [
      ['de-DE', 'Finde heraus, wer am Donnerstag die frühe Abholung übernehmen kann, und aktualisiere unseren Familien-Hub.'],
      ['ja-JP', '木曜の早めのお迎え、誰が行けるか確認して、ファミリーハブも更新しておいて。'],
    ] as const) {
      const plan = typingPlan(text, locale, 0, 48);
      const gap = plan.appear.slice(1).map((t, i) => t - plan.appear[i]!);
      gap.forEach((g) => expect(g).toBeGreaterThan(0));
      expect(Math.max(...gap) / Math.min(...gap)).toBeGreaterThan(2);
      expect(plan.appear.at(-1)).toBe(48);
      expect(plan.graphemes.join('')).toBe(text);
    }
  });

  it('types whole graphemes for Japanese and emoji', () => {
    expect(graphemes('了解！👍🏽', 'ja-JP')).toEqual(['了', '解', '！', '👍🏽']);
    const plan = typingPlan('了解！👍🏽', 'ja-JP', 0, 9);
    expect(typedText(plan, 9)).toBe('了解！👍🏽');
  });

  it('lights the newest key and lets it fade', () => {
    const plan = typingPlan('ab', 'en-US', 0, 10);
    expect(keyPress(plan, 0, 24)).toEqual({ grapheme: 'a', strength: 1 });
    expect(keyPress(plan, 10, 24)?.grapheme).toBe('b');
    expect(keyPress(plan, 14, 24)).toBeNull();
  });

  it('blinks the idle caret and holds it on at the anchor', () => {
    expect(caretBlink(30, 30, 24)).toBe(1);
    expect(caretBlink(30 - 24, 30, 24)).toBe(1);
    expect(caretBlink(30 - 18, 30, 24)).toBe(1);
    expect(caretBlink(30 - 12, 30, 24)).toBe(0);
    expect(caretBlink(30 - 6, 30, 24)).toBe(0);
    for (let f = -24; f < 0; f += 0.5) expect(caretBlink(f, 0, 24)).toBeGreaterThanOrEqual(0);
  });
});

describe('keyboard and rows', () => {
  it('slides the keyboard away after the send, easing out', () => {
    const { intro } = chatTimeline([user(0)], 24);
    expect(keyboardProgress(71, intro, 24)).toBe(0);
    expect(keyboardProgress(74, intro, 24)).toBeGreaterThan(0.3);
    expect(keyboardProgress(83, intro, 24)).toBe(1);
  });

  it('pushes earlier rows up by the new row height plus the gap', () => {
    const tl = chatTimeline([user(0), agent(90)], 24);
    const heights = [90, 44];
    const before = rowFrames(tl, heights, 44, 12, 89, 24);
    expect(before[0]).toMatchObject({ visible: true, offset: 0, opacity: 1, scale: 1 });
    expect(before[1]!.visible).toBe(false);
    const settled = rowFrames(tl, heights, 44, 12, 110, 24);
    expect(settled[0]!.offset).toBe(44 + 12);
    expect(settled[1]).toMatchObject({ visible: true, offset: 0, riseY: 0 });
    const mid = rowFrames(tl, heights, 44, 12, 92.5, 24)[0]!.offset;
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(56);
  });

  it('grows a typing bubble into the reply text', () => {
    const tl = chatTimeline([user(0), agent(100, true)], 24);
    const typing = rowFrames(tl, [90, 66], 44, 12, 90, 24)[1]!;
    expect(typing).toMatchObject({ visible: true, typing: true, height: 44 });
    expect(rowFrames(tl, [90, 66], 44, 12, 120, 24)[1]).toMatchObject({ typing: false, height: 66 });
  });

  it('supports per-row typing heights so typing rows with eyebrows reserve full eyebrow + bubble height', () => {
    const tl = chatTimeline([user(0), agent(100, true), agent(140, true)], 24);
    // Row 1 has an eyebrow (44 + 22 = 66px during typing, 66px 1-line reply); row 2 has no eyebrow (44px during typing, 66px 2-line reply).
    const heights = [90, 66, 66];
    const typingHeights = [44, 66, 44];
    // Frame 94: row 1 typing bubble fully grown in (start = 84, duration = 8 -> settled by 92, appear = 100).
    const duringEyebrowTyping = rowFrames(tl, heights, typingHeights, 12, 94, 24);
    expect(duringEyebrowTyping[1]).toMatchObject({ visible: true, typing: true, height: 66, offset: 0 });
    expect(duringEyebrowTyping[0]!.offset).toBe(66 + 12);
    // Frame 100..112: 1-line reply with eyebrow stays at 66px with zero height jump on reveal.
    expect(rowFrames(tl, heights, typingHeights, 12, 100, 24)[1]).toMatchObject({ typing: false, height: 66 });
    expect(rowFrames(tl, heights, typingHeights, 12, 112, 24)[1]).toMatchObject({ typing: false, height: 66 });
    // Frame 134: row 2 (no eyebrow) typing bubble reserves 44px, then eases to 66px after frame 140.
    const duringPlainTyping = rowFrames(tl, heights, typingHeights, 12, 134, 24);
    expect(duringPlainTyping[2]).toMatchObject({ visible: true, typing: true, height: 44, offset: 0 });
    expect(duringPlainTyping[1]!.offset).toBe(44 + 12);
    expect(rowFrames(tl, heights, typingHeights, 12, 155, 24)[2]).toMatchObject({ typing: false, height: 66 });
  });

  it('sends the opening bubble up from further below than replies settle', () => {
    const tl = chatTimeline([user(0), agent(90)], 24);
    const sent = rowFrames(tl, [90, 44], 44, 12, 73, 24)[0]!.riseY;
    const reply = rowFrames(tl, [90, 44], 44, 12, 90, 24)[1]!.riseY;
    expect(sent / reply).toBeCloseTo(2.4, 9);
  });

  it('reports the typing and message windows for motion blur, following the timing and keyboard options', () => {
    expect(chatMotionSpans([user(0), agent(90)], 24)).toEqual([
      [0, 67, 'muse chat typing'],
      [73, 81, 'muse chat message'],
      [90, 98, 'muse chat message'],
    ]);
    expect(chatMotionSpans([user(0), agent(90)], 24, { keyboard: true })).toEqual([
      [0, 70, 'muse chat typing'],
      [73, 83, 'muse chat keyboard'],
      [73, 81, 'muse chat message'],
      [90, 98, 'muse chat message'],
    ]);
    expect(chatMotionSpans([user(0), agent(90)], 24, { typeSeconds: 2.5, sendPauseSeconds: 0.5 })).toEqual([
      [0, 60, 'muse chat typing'],
      [72, 80, 'muse chat message'],
      [90, 98, 'muse chat message'],
    ]);
    expect(chatMotionSpans([user(0), agent(70)], 24, { typeSeconds: 0 })).toEqual([
      [0, 8, 'muse chat message'],
      [70, 78, 'muse chat message'],
    ]);
  });

  it('eases multi-line composer expansion smoothly and hands off to the sent row with zero downward dip', () => {
    const prompt = 'Ask Paul when he wants to ski, and book the passes.';
    const breakAt = prompt.indexOf('book');
    expect(visualLineCount(prompt.slice(0, breakAt), [breakAt])).toBe(1);
    expect(visualLineCount(prompt.slice(0, breakAt + 1), [breakAt])).toBe(2);
    expect(visualLineCount('Line 1\nLine 2', [])).toBe(2);

    const tl = chatTimeline([agent(0), user(32, true), agent(98)], 24, { typeSeconds: 1.5, sendPauseSeconds: 0.25 });
    const intro = tl.intro!;
    const plan = typingPlan(prompt, 'en-US', intro.typeStart, intro.typeEnd - intro.typeStart, { variation: 1, seed: 0 });
    const stops = composerWrapStops(plan, intro, [breakAt], 22, 5);
    expect(stops).toHaveLength(1);
    const wrapFrame = stops[0]!.frame;
    expect(stops[0]!.delta).toBe(22);

    // Before wrap: 0 extra height.
    expect(composerExpansion(wrapFrame - 1, intro, stops, 24)).toEqual({ growExtra: 0, pillExtra: 0 });

    // During the 6-frame easeOutCubic ramp: growExtra === pillExtra and monotonically rises 0 -> 22.
    let prev = 0;
    for (let f = wrapFrame; f <= wrapFrame + 5; f++) {
      const exp = composerExpansion(f, intro, stops, 24);
      expect(exp.growExtra).toBeCloseTo(exp.pillExtra, 9);
      expect(exp.growExtra).toBeGreaterThan(prev);
      prev = exp.growExtra;
    }
    expect(composerExpansion(wrapFrame + 5, intro, stops, 24)).toEqual({ growExtra: 22, pillExtra: 22 });

    // On send: pill clears cleanly to 0 across all 180° shutter sub-frames, while row 0 (above the composer)
    // moves monotonically UP (offset never dips) and the sent user row starts at offset 0 with full sendRisePx rise.
    const heights = [88, 68, 44];
    expect(composerExpansion(intro.send - 0.2143, intro, stops, 24).pillExtra).toBe(0);
    expect(composerExpansion(intro.send, intro, stops, 24).pillExtra).toBe(0);
    expect(composerExpansion(intro.send - 1 + 0.2143, intro, stops, 24).pillExtra).toBe(22);
    let prevOffset0 = 22;
    for (let f = intro.send; f <= intro.send + 10; f++) {
      const exp = composerExpansion(f, intro, stops, 24);
      const rf = rowFrames(tl, heights, 44, 12, f, 24, exp.growExtra);
      expect(rf[1]!.offset).toBe(0);
      expect(rf[0]!.offset).toBeGreaterThanOrEqual(prevOffset0 - 1e-9);
      prevOffset0 = rf[0]!.offset;
    }
    expect(prevOffset0).toBeCloseTo(68 + 12, 9);
  });
});
