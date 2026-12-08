import type { CSSProperties } from 'react';
import type { Locale } from '../engine/schema.js';
import { isCJKLocale, primaryLanguage } from '../engine/locale.js';

export const OPTIMISTIC_FONT_URL = '/assets/fonts/optimistic/OptimisticAIVF.ttf';

export const FONT_FAMILIES = {
  optimistic: 'Optimistic AI VF',
  inter: 'Inter Variable',
  notoSansJp: 'Noto Sans JP Variable',
} as const;

export const FONT_STACK = `"${FONT_FAMILIES.optimistic}", "${FONT_FAMILIES.inter}", "${FONT_FAMILIES.notoSansJp}", system-ui, sans-serif`;

/** Canonical BCP-47 tag for the `lang` attribute. Chromium only applies `word-break: auto-phrase` when it is set. */
export function langAttr(locale: Locale): string {
  const tag = locale.trim().replace(/_/g, '-');
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? tag;
  } catch {
    return tag;
  }
}

/**
 * Line-breaking rules per locale. Japanese and Chinese wrap at phrase boundaries (`auto-phrase`, Chromium ≥ 119)
 * with strict kinsoku; Korean breaks at spaces (`keep-all`). Everything else may break inside overlong words.
 */
export function localeTextStyle(locale: Locale): CSSProperties {
  if (!isCJKLocale(locale)) return { overflowWrap: 'break-word' };
  const wordBreak: CSSProperties['wordBreak'] = primaryLanguage(locale) === 'ko' ? 'keep-all' : 'auto-phrase';
  return { wordBreak, lineBreak: 'strict', overflowWrap: 'break-word' };
}
