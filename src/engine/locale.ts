import { screenSample } from './videoCopy.js';
import type { Locale, Project } from './schema.js';
import { emptyLocaleOverrides } from './defaults.js';

const CJK_LANGUAGES = new Set(['ja', 'zh', 'ko', 'yue', 'cmn', 'lzh', 'wuu', 'hak', 'nan', 'gan', 'hsn']);
const CJK_SCRIPTS = new Set(['hani', 'hans', 'hant', 'hira', 'kana', 'hrkt', 'jpan', 'hang', 'kore', 'bopo']);

function subtags(locale: Locale): string[] {
  return locale.trim().replace(/_/g, '-').toLowerCase().split('-').filter(Boolean);
}

/** Lower-case primary language subtag: 'ja-JP' → 'ja'. */
export function primaryLanguage(locale: Locale): string {
  return subtags(locale)[0] ?? '';
}

/** Default locale first, then the project's other locales in file order. */
export function listLocales(project: Project): Locale[] {
  const out: Locale[] = [];
  for (const locale of [project.defaultLocale, ...Object.keys(project.locales ?? {})]) {
    if (locale && !out.includes(locale)) out.push(locale);
  }
  return out;
}

export function withLocale(project: Project, locale: Locale): Project {
  if (project.locales?.[locale]) return project;
  return { ...project, locales: { ...project.locales, [locale]: emptyLocaleOverrides() } };
}

export function isCJKLocale(locale: Locale): boolean {
  const [language, ...rest] = subtags(locale);
  if (!language) return false;
  if (CJK_LANGUAGES.has(language)) return true;
  return rest.some((tag) => tag.length === 4 && CJK_SCRIPTS.has(tag));
}

/** Human-readable locale name for pickers, e.g. 'ja-JP' → 'Japanese (Japan)'. */
export function localeLabel(locale: Locale, displayLocale: Locale = 'en'): string {
  try {
    return new Intl.DisplayNames([displayLocale], { type: 'language' }).of(locale) ?? locale;
  } catch {
    return locale;
  }
}

/**
 * Every distinct character the project can render in `locale` (lines, labels, card and screen
 * strings). Pass it to `loadFonts({ text })` so unicode-range font subsets (Noto Sans JP ships
 * ~120 of them) load up front instead of on first paint.
 */
export function localeSampleText(project: Project, locale: Locale): string {
  const overrides = project.locales?.[locale];
  const parts: string[] = [screenSample(locale)];
  for (const conversation of project.conversations) {
    for (const line of conversation.lines) parts.push(overrides?.text[line.id] ?? line.text);
  }
  for (const participant of project.participants) {
    const o = overrides?.participants[participant.id];
    parts.push(o?.displayName ?? participant.displayName, o?.ownerLabel ?? participant.ownerLabel);
  }
  for (const beat of project.beats) {
    if (beat.type === 'card') {
      parts.push(beat.text);
      if (beat.headlinesByFormat) {
        for (const headline of Object.values(beat.headlinesByFormat)) {
          if (headline) parts.push(headline);
        }
      }
    }
    if (beat.type === 'phone') {
      for (const state of beat.screen) {
        if (state.kind === 'placeholder') parts.push(state.title, state.body ?? '');
        if (state.kind === 'thread') parts.push(state.title ?? '');
        if (state.kind === 'space' && state.placeholderReason) parts.push(state.placeholderReason);
      }
    }
  }
  if (overrides) parts.push(...Object.values(overrides.strings));
  return Array.from(new Set(Array.from(parts.join('')))).join('');
}
