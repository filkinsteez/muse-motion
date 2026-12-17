import { createContext, useContext } from 'react';
import { screenText } from '../../engine/videoCopy';
import type { Locale, Project } from '../../engine/schema';
import { localizedString } from '../../engine/timeline';
import { STRING_DEFAULTS, type SpaceStringKey } from './tokens';

// Nested Figma labels render inside a screen-specific provider, including simultaneous phones.
export const SpaceLocale = createContext('en-US');

export function useSpaceCopy() {
  const locale = useContext(SpaceLocale);
  return (source: string) => screenText(locale, source);
}

export function spaceStringKey(beatId: string, key: string): string {
  return `space:${beatId}:${key}`;
}

export function spaceText(project: Project, locale: Locale, beatId: string | undefined, key: string, fallback: string): string {
  if (!beatId) return screenText(locale, fallback);
  const id = spaceStringKey(beatId, key);
  const base = localizedString(project, project.defaultLocale, id, fallback);
  return localizedString(project, locale, id, screenText(locale, base));
}

export function spaceString(project: Project, locale: Locale, beatId: string | undefined, key: SpaceStringKey): string {
  return spaceText(project, locale, beatId, key, STRING_DEFAULTS[key]);
}
