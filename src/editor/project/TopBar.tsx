import { CircleAlertIcon, DownloadIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { Spinner } from '../../components/ui/spinner';
import { FORMAT_IDS } from '../../engine/formats';
import { listLocales } from '../../engine/locale';
import type { FormatId } from '../../engine/schema';
import { setFormat, setLocale } from '../actions';
import { languageName } from '../model/language';
import { ExportPanel, useRendering } from '../panels/ExportPanel';
import { useEditor, useProject } from '../store';
import { Segmented, SelectField } from '../ui/fields';
import { Tip } from '../ui/panel';
import { setView, useView } from '../view';
import { ProjectMenu } from './ProjectPicker';

/**
 * Autosave state. Silence means saved: nothing shows while saved or about to save, "Saving…" only when a save
 * takes a moment, and "Not saved" when it fails. The screen-reader status keeps the state queryable.
 */
function SaveIndicator() {
  const status = useEditor((s) => s.saveStatus);
  const error = useEditor((s) => s.saveError);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (status !== 'saving') {
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 300);
    return () => window.clearTimeout(t);
  }, [status]);

  if (status === 'error') {
    return (
      <Tip label={error ?? 'Save failed'}>
        <span className="flex h-6 items-center gap-1 px-1 text-destructive" role="status" data-testid="save-status" data-status={status}>
          <CircleAlertIcon className="size-3.5" />
          Not saved
        </span>
      </Tip>
    );
  }
  if (status === 'saving' && slow) {
    return (
      <span className="flex h-6 items-center gap-1.5 px-1 text-muted-foreground" role="status" data-testid="save-status" data-status={status}>
        <Spinner className="size-3" />
        Saving…
      </span>
    );
  }
  return (
    <span className="sr-only" role="status" data-testid="save-status" data-status={status}>
      {status === 'saved' ? 'Saved' : ''}
    </span>
  );
}

function ExportButton() {
  const open = useView((s) => s.exportOpen);
  const rendering = useRendering();
  return (
    <Popover open={open} onOpenChange={(exportOpen) => setView({ exportOpen })}>
      <PopoverTrigger asChild>
        <Button size="sm" data-testid="open-export">
          {rendering ? <Spinner data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
          Export
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[calc(100vh-56px)] w-[340px] flex-col gap-0 overflow-hidden p-0">
        <ExportPanel />
      </PopoverContent>
    </Popover>
  );
}

function FormatAndLanguage() {
  const project = useProject();
  const format = useEditor((s) => s.format);
  const locale = useEditor((s) => s.locale);
  const locales = listLocales(project);
  return (
    <div className="flex items-center gap-2">
      <Segmented<FormatId>
        aria-label="Format"
        size="sm"
        value={format}
        onChange={setFormat}
        options={FORMAT_IDS.map((id) => ({ value: id, label: id.replace('x', ':') }))}
      />
      {locales.length > 1 && (
        <SelectField
          aria-label="Language"
          data-testid="language"
          size="sm"
          className="w-[120px]"
          value={locale}
          onChange={setLocale}
          options={locales.map((l) => ({ value: l, label: languageName(l, locales) }))}
        />
      )}
    </div>
  );
}

export function TopBar() {
  return (
    <header className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-2">
      <div className="flex min-w-0 items-center gap-1.5">
        <ProjectMenu />
        <SaveIndicator />
      </div>
      <FormatAndLanguage />
      <div className="flex items-center justify-end gap-1.5">
        <ExportButton />
      </div>
    </header>
  );
}
