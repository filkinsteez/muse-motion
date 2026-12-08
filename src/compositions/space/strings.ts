import type { Locale, Project } from '../../engine/schema';
import { localizedString } from '../../engine/timeline';
import { STRING_DEFAULTS, type SpaceStringKey } from './tokens';

export function spaceStringKey(beatId: string, key: string): string {
  return `space:${beatId}:${key}`;
}

export function spaceText(project: Project, locale: Locale, beatId: string | undefined, key: string, fallback: string): string {
  return beatId ? localizedString(project, locale, spaceStringKey(beatId, key), fallback) : fallback;
}

export function spaceString(project: Project, locale: Locale, beatId: string | undefined, key: SpaceStringKey): string {
  return spaceText(project, locale, beatId, key, STRING_DEFAULTS[key]);
}
