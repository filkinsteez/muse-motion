import { describe, expect, it } from 'vitest';
import { FONT_STACK, langAttr, localeTextStyle } from './text';

describe('FONT_STACK', () => {
  it('matches the contract and the fontsource family names', () => {
    expect(FONT_STACK).toBe('"Optimistic AI VF", "Inter Variable", "Noto Sans JP Variable", system-ui, sans-serif');
  });
});

describe('langAttr', () => {
  it('canonicalizes BCP-47 tags', () => {
    expect(langAttr('ja-JP')).toBe('ja-JP');
    expect(langAttr('ja-jp')).toBe('ja-JP');
    expect(langAttr('en_us')).toBe('en-US');
    expect(langAttr('zh-hant-tw')).toBe('zh-Hant-TW');
  });

  it('passes invalid tags through instead of throwing', () => {
    expect(langAttr('not a locale')).toBe('not a locale');
  });
});

describe('localeTextStyle', () => {
  it('wraps Japanese and Chinese at phrase boundaries with strict kinsoku', () => {
    expect(localeTextStyle('ja-JP')).toEqual({ wordBreak: 'auto-phrase', lineBreak: 'strict', overflowWrap: 'break-word' });
    expect(localeTextStyle('zh-Hans-CN').wordBreak).toBe('auto-phrase');
  });

  it('keeps Korean words whole', () => {
    expect(localeTextStyle('ko-KR')).toEqual({ wordBreak: 'keep-all', lineBreak: 'strict', overflowWrap: 'break-word' });
  });

  it('lets other locales break overlong words', () => {
    expect(localeTextStyle('de-DE')).toEqual({ overflowWrap: 'break-word' });
    expect(localeTextStyle('en-US')).toEqual({ overflowWrap: 'break-word' });
  });
});
