import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults';
import { isCJKLocale, listLocales, localeLabel, localeSampleText, primaryLanguage, withLocale } from './locale';
import type { Project } from './schema';

function project(): Project {
  const p = createEmptyProject('Locale test');
  return {
    ...p,
    locales: {
      'ja-JP': { text: { l1: 'はい、ダンが行けます。' }, timing: {}, participants: { a: { ownerLabel: 'あなたのMuse' } }, strings: { 'card:end': 'Museと一緒に。' } },
      'en-US': { text: {}, timing: {}, participants: {}, strings: {} },
      'de-DE': { text: {}, timing: {}, participants: {}, strings: {} },
    },
    participants: [
      { id: 'a', kind: 'agent', displayName: 'Jollybot', ownerLabel: 'Your Muse', color: { bubbleFill: '#eee', bubbleText: '#111', label: '#555' }, sceneAnchors: {} },
    ],
    conversations: [{ id: 'c', variant: 'agent-agent', participants: ['a'], lines: [{ id: 'l1', speaker: 'a', text: 'Yes, Dan can do it.', inFrame: 0 }] }],
    beats: [{ id: 'end', type: 'card', durationFrames: 48, text: 'Get more done together, with Muse.', background: '#fff', color: '#111' }],
  };
}

describe('listLocales', () => {
  it('puts the default locale first, then file order, without duplicates', () => {
    expect(listLocales(project())).toEqual(['en-US', 'ja-JP', 'de-DE']);
  });

  it('includes the default locale even when it has no overrides entry', () => {
    expect(listLocales({ ...project(), locales: {} })).toEqual(['en-US']);
  });
});

describe('withLocale', () => {
  it('adds empty overrides without mutating the input', () => {
    const base = project();
    const next = withLocale(base, 'fr-FR');
    expect(next.locales['fr-FR']).toEqual({ text: {}, timing: {}, participants: {}, strings: {} });
    expect(base.locales['fr-FR']).toBeUndefined();
    expect(next.locales['ja-JP']).toBe(base.locales['ja-JP']);
  });

  it('returns the same project when the locale exists', () => {
    const base = project();
    expect(withLocale(base, 'ja-JP')).toBe(base);
  });
});

describe('isCJKLocale', () => {
  it.each(['ja-JP', 'ja', 'zh-Hant-TW', 'zh_CN', 'ko-KR', 'yue-HK', 'und-Jpan', 'JA-jp'])('%s is CJK', (locale) => {
    expect(isCJKLocale(locale)).toBe(true);
  });

  it.each(['en-US', 'de-DE', 'fr', 'sr-Latn-RS', '', 'jam'])('%s is not CJK', (locale) => {
    expect(isCJKLocale(locale)).toBe(false);
  });
});

describe('helpers', () => {
  it('extracts the primary language', () => {
    expect(primaryLanguage('ja-JP')).toBe('ja');
    expect(primaryLanguage('ZH_hant')).toBe('zh');
  });

  it('labels locales for pickers', () => {
    expect(localeLabel('ja-JP')).toBe('Japanese (Japan)');
    expect(localeLabel('de-DE', 'de')).toBe('Deutsch (Deutschland)');
  });

  it('collects the distinct characters a locale renders', () => {
    const sample = localeSampleText(project(), 'ja-JP');
    for (const ch of ['行', 'あ', 'な', '一', 'J']) expect(sample).toContain(ch);
    expect(sample).not.toContain('Yes');
    expect(new Set(Array.from(sample)).size).toBe(Array.from(sample).length);
  });
});
