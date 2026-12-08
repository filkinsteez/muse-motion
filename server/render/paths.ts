import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FormatId, Frame, Locale } from '../../src/engine/schema';
import type { LayerId } from '../../src/engine/contracts';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function pad6(n: number): string {
  return String(n).padStart(6, '0');
}

/** Keeps file names portable: anything outside [A-Za-z0-9._-] becomes '-'. */
export function safeNamePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-');
}

/** `<projectId>_<layer>_<format>_<fps>fps_<locale>`, the folder and file stem for one output. */
export function outputName(projectId: string, layer: LayerId, format: FormatId, fps: number, locale: Locale): string {
  return [safeNamePart(projectId), layer, format, `${fps}fps`, safeNamePart(locale)].join('_');
}

export function frameFileName(name: string, frame: Frame, ext: 'png' | 'jpg'): string {
  return `${name}_${pad6(frame)}.${ext}`;
}

/** ffmpeg image2 pattern matching frameFileName. */
export function framePattern(name: string, ext: 'png' | 'jpg'): string {
  return `${name}_%06d.${ext}`;
}

/** Local time as YYYYMMDD-HHMMSS. */
export function timestampDirName(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function resolveRepoPath(p: string, repoRoot = REPO_ROOT): string {
  return path.isAbsolute(p) ? path.normalize(p) : path.resolve(repoRoot, p);
}

/** Repo-relative POSIX path when inside the repo, otherwise the absolute path. */
export function repoRelative(absPath: string, repoRoot = REPO_ROOT): string {
  const rel = path.relative(repoRoot, absPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return absPath;
  return rel.split(path.sep).join('/');
}

/** URL path under the Vite root for a file inside the repo. */
export function repoUrlPath(absPath: string, repoRoot = REPO_ROOT): string {
  const rel = repoRelative(absPath, repoRoot);
  if (path.isAbsolute(rel)) throw new Error(`${absPath} is outside the repo and can't be served to the render page`);
  return '/' + rel.split('/').map(encodeURIComponent).join('/');
}

/** Non-drop-frame SMPTE timecode HH:MM:SS:FF. */
export function smpteTimecode(frame: Frame, fps: number): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const ff = frame % fps;
  const totalSeconds = Math.floor(frame / fps);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  return `${p(hh)}:${p(mm)}:${p(ss)}:${p(ff)}`;
}
