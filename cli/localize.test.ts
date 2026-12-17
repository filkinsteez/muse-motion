import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../src/engine/schema';
import { resolveLines } from '../src/engine/timeline';
import { VIDEO_LOCALES, screenText } from '../src/engine/videoCopy';
import { localizeProject } from './localize';

function pickup() {
  return parseProject(JSON.parse(readFileSync(new URL('../projects/parents-school-pickup.muse.json', import.meta.url), 'utf8')));
}

describe('video localisation', () => {
  it.each(VIDEO_LOCALES)('fills a legacy project in %s and keeps edits on a second pass', locale => {
    const project = pickup();
    delete project.locales[locale];
    const original = structuredClone(project);
    expect(localizeProject(project, locale)).toEqual([]);
    const target = project.locales[locale];
    expect(target.strings['card:end-card']).toContain('{{plate2}}');
    const line = resolveLines(project, 'payoff', locale, 0, 100).find(line => line.id === 'payoff-1')!;
    expect(line.eyebrow?.text).toContain(line.eyebrow?.highlight);
    target.text['request-1'] = 'Edited';
    target.timing['request-1'] = { inFrame: 17 };
    const edited = structuredClone(project);
    expect(localizeProject(project, locale)).toEqual([]);
    expect(project).toEqual(edited);
    delete project.locales[locale];
    expect(project).toEqual(original);
  });

  it('flags a changed script and missing animation tokens', () => {
    const project = pickup();
    delete project.locales['pt-BR'];
    localizeProject(project, 'pt-BR');
    project.conversations[0].lines[0].text = 'New dialogue';
    project.locales['pt-BR'].strings['card:end-card'] = 'Muse';
    expect(localizeProject(project, 'pt-BR')).toEqual([
      expect.stringContaining('New dialogue'),
      expect.stringContaining('card:end-card'),
    ]);
  });

  it('formats regional UI while preserving proper names and other locales', () => {
    expect(screenText('en-GB', 'Mom')).toBe('Mum');
    expect(screenText('de-DE', '$6,420')).toBe('6.420 $');
    expect(screenText('ja-JP', '18m')).toBe('18分前');
    expect(screenText('es-419', 'Invite collaborators')).toBe('Invitar colaboradores');
    expect(screenText('pt-BR', 'Family Grocery List')).toBe('Compras da família');
    expect(screenText('ja-JP', 'Muse Network')).toBe('Muse Network');
    expect(screenText('nl-NL', 'Back')).toBe('Back');
  });
});
