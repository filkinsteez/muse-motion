import { describe, expect, it } from 'vitest';
import { autoTime, countGraphemes, detectScript, minReadFrames, readingCps, scriptStats } from './readingTime';
import type { ReadingSpeed } from './schema';

const speed: ReadingSpeed = { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 };

describe('countGraphemes', () => {
  it('counts user-perceived characters', () => {
    expect(countGraphemes('hello')).toBe(5);
    expect(countGraphemes('こんにちは', 'ja-JP')).toBe(5);
    expect(countGraphemes('👨‍👩‍👧')).toBe(1);
    expect(countGraphemes('e\u0301')).toBe(1);
    expect(countGraphemes('🇯🇵')).toBe(1);
  });

  it('collapses whitespace and ignores invisible break hints', () => {
    expect(countGraphemes('  hello \n  world  ')).toBe(11);
    expect(countGraphemes('お迎え\u200bです')).toBe(5);
    expect(countGraphemes('Familien\u00adkalender')).toBe(16);
    expect(countGraphemes('')).toBe(0);
    expect(countGraphemes('   ')).toBe(0);
  });

  it('survives an invalid locale tag', () => {
    expect(countGraphemes('abc', 'not a locale')).toBe(3);
  });
});

describe('detectScript', () => {
  it('classifies by Unicode range', () => {
    expect(detectScript("Can Dan cover Thursday's 1:30 pickup?")).toBe('latin');
    expect(detectScript('はい、ダンが行けます。')).toBe('cjk');
    expect(detectScript('漢字')).toBe('cjk');
    expect(detectScript('カタカナー')).toBe('cjk');
    expect(detectScript('한국어')).toBe('cjk');
    expect(detectScript('Привет')).toBe('latin');
  });

  it('treats digits and punctuation as neutral', () => {
    expect(detectScript('木曜1:30のお迎え')).toBe('cjk');
    expect(detectScript('1:30')).toBe('latin');
    expect(detectScript('')).toBe('latin');
  });

  it('reports mixed when both appear', () => {
    expect(detectScript('ダンのMuse')).toBe('mixed');
    expect(scriptStats('ダンのMuse')).toEqual({ cjk: 3, latin: 4 });
  });
});

describe('minReadFrames', () => {
  it('uses lead + graphemes / cps for Latin text', () => {
    // 37 graphemes: 0.4 + 37 / 15 = 2.867 s → 68.8 frames
    expect(minReadFrames("Can Dan cover Thursday's 1:30 pickup?", 'en-US', 24, speed)).toBe(69);
  });

  it('uses the CJK speed for Japanese', () => {
    // 11 graphemes: 0.4 + 11 / 6 = 2.233 s → 53.6 frames
    expect(minReadFrames('はい、ダンが行けます。', 'ja-JP', 24, speed)).toBe(54);
  });

  it('weights mixed text by letter share', () => {
    const text = '了解です。ダンのMuseに確認しますね。'; // 20 graphemes, 14 CJK + 4 Latin letters
    const frames = minReadFrames(text, 'ja-JP', 24, speed);
    expect(frames).toBe(79);
    expect(frames).toBeGreaterThan(Math.round(24 * (0.4 + 20 / 15)));
    expect(frames).toBeLessThan(Math.round(24 * (0.4 + 20 / 6)));
  });

  it('never goes below minSeconds', () => {
    expect(minReadFrames('Hi', 'en-US', 24, speed)).toBe(29);
    expect(minReadFrames('', 'en-US', 24, speed)).toBe(29);
  });

  it('scales with fps', () => {
    expect(minReadFrames("Can Dan cover Thursday's 1:30 pickup?", 'en-US', 30, speed)).toBe(86);
  });

  it('follows the locale for text without letters', () => {
    expect(readingCps('…!?', 'ja-JP', speed)).toBe(6);
    expect(readingCps('…!?', 'en-US', speed)).toBe(15);
  });

  it('guards against zero speeds', () => {
    expect(Number.isFinite(minReadFrames('hello', 'en-US', 24, { ...speed, latinCps: 0 }))).toBe(true);
  });
});

describe('autoTime', () => {
  const lines = (...texts: string[]) => texts.map((text, i) => ({ speaker: i % 2 ? 'b' : 'a', text }));

  it('spaces cues by min read time plus a half-second gap and holds to the beat end', () => {
    const cues = autoTime(lines('Hi', 'Hi', 'Hi'), { fps: 24, locale: 'en-US', speed });
    expect(cues).toEqual([{ inFrame: 0 }, { inFrame: 41 }, { inFrame: 82 }]);
    expect(cues.every((cue) => cue.outFrame === undefined)).toBe(true);
  });

  it('honors startFrame and gapFrames', () => {
    const cues = autoTime(lines('Hi', 'Hi'), { fps: 24, locale: 'en-US', speed, startFrame: 5, gapFrames: 6 });
    expect(cues.map((c) => c.inFrame)).toEqual([5, 40]);
  });

  it('gives every line its min read time before the next starts', () => {
    const texts = ["Can Dan cover Thursday's 1:30 pickup?", 'Yes, Dan can do it.', "Done. Dan's on pickup."];
    const cues = autoTime(lines(...texts), { fps: 24, locale: 'en-US', speed, startFrame: 5 });
    for (let i = 0; i < texts.length - 1; i++) {
      expect(cues[i + 1].inFrame - cues[i].inFrame).toBeGreaterThanOrEqual(minReadFrames(texts[i], 'en-US', 24, speed));
    }
  });

  it('compresses gaps first when the beat is short', () => {
    // reads 29 + 29 + 29 = 87; 95 frames leave 8 for two gaps
    const cues = autoTime(lines('Hi', 'Hi', 'Hi'), { fps: 24, locale: 'en-US', speed, beatDuration: 95 });
    expect(cues.map((c) => c.inFrame)).toEqual([0, 33, 66]);
    expect(cues[2].inFrame + minReadFrames('Hi', 'en-US', 24, speed)).toBeLessThanOrEqual(95);
  });

  it('never cuts below the min read time, even if the script overruns the beat', () => {
    const cues = autoTime(lines('Hi', 'Hi', 'Hi'), { fps: 24, locale: 'en-US', speed, beatDuration: 60 });
    expect(cues.map((c) => c.inFrame)).toEqual([0, 29, 58]);
  });

  it('spaces Japanese wider than English', () => {
    const en = autoTime(lines('Yes, Dan can do it.', 'Done.'), { fps: 24, locale: 'en-US', speed });
    const ja = autoTime(lines('はい、ダンが行けます。', '完了。'), { fps: 24, locale: 'ja-JP', speed });
    expect(ja[1].inFrame).toBeGreaterThan(en[1].inFrame);
  });

  it('handles empty and single-line scripts', () => {
    expect(autoTime([], { fps: 24, locale: 'en-US', speed })).toEqual([]);
    expect(autoTime(lines('Hi'), { fps: 24, locale: 'en-US', speed, startFrame: 3, beatDuration: 10 })).toEqual([{ inFrame: 3 }]);
  });
});
