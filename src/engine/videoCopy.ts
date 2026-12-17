import { screenCopy } from './screenCopy.js';

export const VIDEO_LOCALES = ['en-GB', 'pt-BR', 'ja-JP', 'es-419', 'de-DE'] as const;
export type VideoLocale = (typeof VIDEO_LOCALES)[number];
export type Translation = [ptBR: string, jaJP: string, es419: string, deDE: string, enGB?: string];
export type Catalog = Record<string, Translation>;

// UK English shares the source wording unless a regional adaptation is supplied.
export function translation(source: string, locale: string, catalog: Catalog = screenCopy): string | undefined {
  const row = Object.hasOwn(catalog, source) ? catalog[source] : undefined;
  if (!row) return undefined;
  switch (locale) {
    case 'en-GB': return row[4] ?? source;
    case 'pt-BR': return row[0];
    case 'ja-JP': return row[1];
    case 'es-419': return row[2];
    case 'de-DE': return row[3];
  }
}

export function screenText(locale: string, source: string): string {
  const copy = translation(source, locale);
  if (copy !== undefined) return copy;
  if (!VIDEO_LOCALES.some(tag => tag === locale)) return source;

  const elapsed = /^(\d+)([mhd])$/.exec(source);
  if (elapsed) {
    const units: Catalog = {
      m: [' min', '分前', ' min', ' Min.', 'm'],
      h: [' h', '時間前', ' h', ' Std.', 'h'],
      d: [' d', '日前', ' d', ' Tg.', 'd'],
    };
    return elapsed[1] + translation(elapsed[2], locale, units);
  }

  // Keep the currency of the source transaction, even when separators change.
  if (/^\$[\d,]+(?:\.\d+)?$/.test(source)) {
    const digits = source.includes('.') ? 2 : 0;
    const amount = Number(source.slice(1).replaceAll(',', ''));
    const number = amount.toLocaleString(locale, { minimumFractionDigits: digits });
    return locale === 'de-DE' ? number + ' $' : '$' + number;
  }
  if (/^\d+\.\d+[%x]$/.test(source)) {
    return locale === 'pt-BR' || locale === 'de-DE' ? source.replace('.', ',') : source;
  }
  return source;
}

export function screenSample(locale: string): string {
  if (locale !== 'ja-JP') return '';
  return Object.values(screenCopy).map(row => row[1]).join('') + 'メッセージ分時間日前';
}
