import fs from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { writeFileAtomic } from '../server/projects.js';
import { emptyLocaleOverrides } from '../src/engine/defaults.js';
import { parseProject, type Project, type ScreenState } from '../src/engine/schema.js';
import { translation, VIDEO_LOCALES, type VideoLocale } from '../src/engine/videoCopy.js';
import { resolveProjectArgs } from './glob.js';
import { videoScripts } from './videoScripts.js';

const tokens = (text: string) => (text.match(/\{\{\w+\}\}/g) ?? []).sort().join(' ');

/** Fill known copy, retaining authored translations and timing. Report new source copy for translation. */
export function localizeProject(project: Project, locale: VideoLocale): string[] {
  if (project.defaultLocale === locale) return [];
  const target = project.locales[locale] ??= emptyLocaleOverrides();
  const issues: string[] = [];
  const knownTranslations = new Set(Object.keys(videoScripts).map(key => translation(key, locale, videoScripts)));

  function fill(record: Record<string, string>, key: string, source?: string) {
    if (!source?.trim()) return;
    const normalized = source.replace(/\s+/g, ' ').trim();
    const translated = translation(normalized, locale, videoScripts)
      ?? translation(normalized.replaceAll("'", '’'), locale, videoScripts)
      ?? translation(normalized, locale);
    const existing = record[key];
    // An edit can retain the same line id. A previous catalog answer for a different source
    // needs review, even though the override field is populated.
    if (existing && knownTranslations.has(existing) && translated !== existing && existing !== source) {
      issues.push(`${key}: review earlier translation for “${source}”`);
    } else if (!existing?.trim()) {
      if (translated !== undefined) record[key] = locale === 'en-GB' && translated === normalized ? source : translated;
      else if (!/\p{L}/u.test(source.replace(/\{\{\w+\}\}/g, '')) || ['Muse', 'Jollybot', 'Nomos', 'Sam'].includes(source)) record[key] = source;
      else issues.push(`${key}: ${source}`);
    }
    if (record[key] && tokens(source) !== tokens(record[key])) issues.push(`${key}: expected ${tokens(source)}`);
  }

  for (const { lines } of project.conversations) {
    for (const line of lines) {
      fill(target.text, line.id, line.text);
      fill(target.strings, `timestamp:${line.id}`, line.timestamp);
      if (line.eyebrow) {
        const key = `eyebrow:${line.id}`;
        fill(target.strings, key, line.eyebrow.text);
        const highlight = line.eyebrow.highlight;
        if (highlight) {
          fill(target.strings, key + ':highlight', highlight);
          const translated = target.strings[key + ':highlight'];
          if (translated && line.eyebrow.initial && /^(Mom|Dad)$/.test(highlight)) {
            target.strings[key + ':initial'] ??= translated.startsWith('お') ? translated[1] : translated[0];
          }
        }
      }
    }
  }

  for (const participant of project.participants) {
    const labels = target.participants[participant.id] ??= {};
    for (const field of ['displayName', 'ownerLabel'] as const) {
      fill(labels, field, participant[field]);
    }
  }

  function screens(id: string, states: ScreenState[] = []) {
    states.forEach((state, index) => {
      if (state.kind === 'thread') fill(target.strings, `thread:${id}:${index}:title`, state.title);
      if (state.kind === 'placeholder') {
        fill(target.strings, `screen:${id}:${index}:title`, state.title);
        fill(target.strings, `screen:${id}:${index}:body`, state.body);
      }
    });
  }

  for (const beat of project.beats) {
    if (beat.type === 'phone') screens(beat.id, beat.screen);
    if (beat.type !== 'card') continue;
    screens(beat.id, beat.phone?.screen);
    const key = `card:${beat.id}`;
    fill(target.strings, key, beat.text);
    beat.cycleWords?.words.forEach((word, index) => fill(target.strings, `${key}:cycle:${index}`, word));
    if (beat.connection) {
      for (const side of ['left', 'right'] as const) {
        fill(target.strings, `${key}:${side}:person`, beat.connection[side].personName);
        fill(target.strings, `${key}:${side}:muse`, beat.connection[side].museLabel);
      }
    }
  }
  for (const overlay of project.deviceOverlays ?? []) screens(overlay.id, overlay.screen);
  for (const [key, source] of Object.entries(project.locales[project.defaultLocale].strings)) {
    if (!key.startsWith('space:') || !source || /:(avatarMode|spaceImageAsset|member[A-Z]|\w+Time)$/.test(key)) continue;
    if (/:(connection\d+|\w+Name)$/.test(key) && !translation(source, locale, videoScripts) && !translation(source, locale)) continue;
    fill(target.strings, key, source);
  }
  return issues.map(issue => `${project.id} / ${locale} / ${issue}`);
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { write: { type: 'boolean' } } });
  if (!positionals.length) throw new Error('Usage: npm run localize -- <project files or directory> [--write]');
  const files = await resolveProjectArgs(positionals, process.cwd());
  const issues: string[] = [];
  const pending = [];
  for (const file of files) {
    const original = await fs.readFile(file, 'utf8');
    const raw = JSON.parse(original);
    const project = parseProject(raw);
    const before = JSON.stringify(project.locales);
    for (const locale of VIDEO_LOCALES) issues.push(...localizeProject(project, locale));
    if (before !== JSON.stringify(project.locales)) pending.push({ file, original, raw, locales: project.locales });
  }
  if (issues.length) throw new Error(issues.join('\n'));
  for (const { file, original, raw, locales } of pending) {
    if (!values.write) continue;
    if (original !== await fs.readFile(file, 'utf8')) throw new Error(`Project changed during localisation: ${file}`);
    raw.locales = locales;
    raw.revision = (raw.revision ?? 0) + 1;
    raw.updatedAt = new Date().toISOString();
    parseProject(raw);
    await writeFileAtomic(file, JSON.stringify(raw, null, 2) + '\n');
  }
  console.log(`${files.length} projects × ${VIDEO_LOCALES.length} languages checked. ${pending.length} projects ${values.write ? 'updated' : 'would change with --write'}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
