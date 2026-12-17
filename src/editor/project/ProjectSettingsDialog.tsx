import { VIDEO_LOCALES } from '../../engine/videoCopy';
import { PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { DEFAULT_READING_SPEED } from '../../engine/defaults';
import { listLocales } from '../../engine/locale';
import type { Project, ReadingSpeed } from '../../engine/schema';
import { setLocale, update } from '../actions';
import { ensureLocale } from '../model/edit';
import { languageName } from '../model/language';
import { getState, setState, toast, useProject } from '../store';
import { CheckboxField, NumberInput, Segmented, TextArea, TextInput } from '../ui/fields';
import { FieldRow, IconButton, More } from '../ui/panel';

const COMMON = [...VIDEO_LOCALES, 'es-ES', 'fr-FR', 'it-IT', 'ko-KR', 'zh-CN', 'zh-TW', 'nl-NL'];

function edit(fn: (p: Project) => void, key?: string) {
  update(fn, { key: key ? `project:${key}` : undefined });
}

function canonical(input: string): string | null {
  try {
    return Intl.getCanonicalLocales(input.trim().replace(/_/g, '-'))[0] ?? null;
  } catch {
    return null;
  }
}

export function ProjectSettingsDialog() {
  const project = useProject();
  const [code, setCode] = useState('');
  const locales = listLocales(project);
  const close = () => setState({ modal: null });

  const addLanguage = (raw: string) => {
    const tag = canonical(raw);
    if (!tag) {
      toast(`"${raw}" isn't a language code (try ja-JP).`, 'error');
      return;
    }
    if (!project.locales[tag]) update((d) => void ensureLocale(d, tag));
    setLocale(tag);
    setCode('');
  };
  const removeLanguage = (tag: string) => {
    const o = project.locales[tag];
    const n = o ? Object.keys(o.text).length + Object.keys(o.timing).length : 0;
    if (n > 0 && !window.confirm(`Remove ${languageName(tag, locales)} and its ${n} translated or retimed line${n === 1 ? '' : 's'}?`)) return;
    update((d) => void delete d.locales[tag]);
    if (getState().locale === tag) setLocale(project.defaultLocale);
  };
  const speed = project.readingSpeed;
  const setSpeed = (patch: Partial<ReadingSpeed>) => edit((p) => (p.readingSpeed = { ...p.readingSpeed, ...patch }), 'speed');

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-[420px]" data-testid="settings-dialog">
        <DialogHeader>
          <DialogTitle>Project settings</DialogTitle>
        </DialogHeader>
        <div className="-mx-4 flex max-h-[70vh] flex-col gap-3 overflow-y-auto px-4">
          <FieldRow label="Name">
            <TextInput aria-label="Project name" value={project.name} onChange={(v) => edit((p) => (p.name = v), 'name')} />
          </FieldRow>
          <FieldRow label="Project menu">
            <CheckboxField
              label="Keep in Archive"
              checked={!!project.archived}
              onChange={(archived) => edit((p) => {
                if (archived) p.archived = true;
                else delete p.archived;
              })}
            />
          </FieldRow>
          <FieldRow label="Languages" align="start">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {locales.map((tag) => (
                <div key={tag} className="flex h-7 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{languageName(tag, locales)}</span>
                  <span className="text-[11px] text-muted-foreground">{tag === project.defaultLocale ? 'original' : tag}</span>
                  {tag !== project.defaultLocale && (
                    <IconButton label={`Remove ${languageName(tag, locales)}`} size="icon-xs" onClick={() => removeLanguage(tag)}>
                      <XIcon />
                    </IconButton>
                  )}
                </div>
              ))}
              <div className="flex items-center gap-1">
                <TextInput
                  aria-label="Add a language"
                  data-testid="new-locale"
                  value={code}
                  list="muse-languages"
                  placeholder="Add a language, e.g. ja-JP"
                  onChange={setCode}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && code.trim()) addLanguage(code);
                  }}
                />
                <datalist id="muse-languages">
                  {COMMON.filter((l) => !project.locales[l]).map((l) => (
                    <option key={l} value={l}>
                      {languageName(l)}
                    </option>
                  ))}
                </datalist>
                <IconButton label="Add language" disabled={!code.trim()} onClick={() => addLanguage(code)} data-testid="add-locale">
                  <PlusIcon />
                </IconButton>
              </div>
            </div>
          </FieldRow>
          <More label="Advanced" storageKey="settings">
            <FieldRow label="Frame rate">
              <Segmented
                size="sm"
                aria-label="Frame rate"
                value={String(project.fps) as '24' | '25' | '30' | '60'}
                options={['24', '25', '30', '60'].map((v) => ({ value: v as '24' | '25' | '30' | '60', label: v }))}
                onChange={(v) => edit((p) => (p.fps = Number(v) as Project['fps']))}
              />
            </FieldRow>
            <FieldRow label="Reading speed" title="Characters per second, used by Auto-time">
              <NumberInput aria-label="Latin characters per second" size="sm" value={speed.latinCps} min={1} max={60} step={0.5} precision={1} suffix="cps" onChange={(latinCps) => setSpeed({ latinCps })} />
              <NumberInput aria-label="CJK characters per second" size="sm" value={speed.cjkCps} min={1} max={30} step={0.5} precision={1} suffix="CJK" onChange={(cjkCps) => setSpeed({ cjkCps })} />
            </FieldRow>
            <FieldRow label="Min · lead">
              <NumberInput aria-label="Minimum seconds" size="sm" value={speed.minSeconds} min={0} max={10} step={0.1} precision={2} suffix="s" onChange={(minSeconds) => setSpeed({ minSeconds })} />
              <NumberInput aria-label="Lead seconds" size="sm" value={speed.leadSeconds} min={0} max={5} step={0.1} precision={2} suffix="s" onChange={(leadSeconds) => setSpeed({ leadSeconds })} />
              <Button size="xs" variant="ghost" onClick={() => edit((p) => (p.readingSpeed = { ...DEFAULT_READING_SPEED }))}>
                Reset
              </Button>
            </FieldRow>
            <FieldRow label="Notes" align="start">
              <TextArea
                aria-label="Notes"
                rows={2}
                value={project.notes ?? ''}
                onChange={(v) =>
                  edit((p) => {
                    if (v) p.notes = v;
                    else delete p.notes;
                  }, 'notes')
                }
              />
            </FieldRow>
          </More>
        </div>
      </DialogContent>
    </Dialog>
  );
}
