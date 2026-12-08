import { CrosshairIcon, EllipsisIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Label } from '../../components/ui/label';
import { Slider } from '../../components/ui/slider';
import type { Asset, Beat, FormatId, Project } from '../../engine/schema';
import { update } from '../actions';
import { isBaseLocale, setStringOverride, stringOverride } from '../model/edit';
import { useEditor, useProject } from '../store';
import { NumberInput, SelectField, TextArea, TextInput } from '../ui/fields';
import { IconButton } from '../ui/panel';

const NONE = '__none__';

export function editBeat<T extends Beat>(beatId: string, fn: (beat: T) => void, key?: string): void {
  update(
    (d) => {
      const b = d.beats.find((x) => x.id === beatId);
      if (b) fn(b as T);
    },
    { key: key ? `beat:${beatId}:${key}` : undefined },
  );
}

export function assetLabel(a: Asset): string {
  return a.label?.trim() || a.path.split('/').pop() || a.id;
}

export function AssetPicker({
  value,
  kinds,
  onChange,
  noneLabel,
  ...aria
}: {
  value: string | undefined;
  kinds: Asset['kind'][];
  onChange: (id: string | undefined) => void;
  noneLabel?: string;
  'aria-label'?: string;
  'data-testid'?: string;
}) {
  const project = useProject();
  const assets = project.assets.filter((a) => kinds.includes(a.kind));
  const missing = value && !project.assets.some((a) => a.id === value) ? value : undefined;
  const labels = assets.map(assetLabel);
  const options = [
    ...(noneLabel !== undefined ? [{ value: NONE, label: noneLabel }] : []),
    ...(missing ? [{ value: missing, label: `Missing: ${missing}` }] : []),
    ...assets.map((a, i) => ({
      value: a.id,
      label: labels.indexOf(labels[i]) !== labels.lastIndexOf(labels[i]) ? `${labels[i]} · ${a.kind}` : labels[i],
    })),
  ];
  return (
    <SelectField
      value={value || (noneLabel !== undefined ? NONE : '')}
      placeholder={assets.length ? 'Choose…' : 'No assets'}
      options={options}
      onChange={(v) => onChange(v === NONE ? undefined : v)}
      {...aria}
    />
  );
}

export function ConversationPicker({
  value,
  onChange,
  ...aria
}: {
  value: string | undefined;
  onChange: (id: string) => void;
  'aria-label'?: string;
}) {
  const project = useProject();
  const missing = value && !project.conversations.some((c) => c.id === value) ? value : undefined;
  return (
    <SelectField
      value={value ?? ''}
      placeholder="Choose…"
      options={[
        ...(missing ? [{ value: missing, label: `Missing: ${missing}` }] : []),
        ...project.conversations.map((c) => ({ value: c.id, label: c.title || c.id })),
      ]}
      onChange={onChange}
      {...aria}
    />
  );
}

/** ⋯ button that opens a menu of row actions. */
export function ActionsMenu({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label} className="text-muted-foreground">
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Text that has a base value plus per-locale string overrides
 * ('card:<beatId>', 'screen:<beatId>:<i>:title' …). In the base locale it edits the
 * base value; otherwise it edits the override and shows the base as reference.
 */
export function LocalizedText({
  base,
  stringKey,
  onBaseChange,
  multiline,
  placeholder,
  editKey,
  'aria-label': ariaLabel,
}: {
  base: string;
  stringKey: string;
  onBaseChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  editKey: string;
  'aria-label'?: string;
}) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  if (isBaseLocale(project, locale)) {
    return multiline ? (
      <TextArea value={base} onChange={onBaseChange} placeholder={placeholder} rows={2} aria-label={ariaLabel} />
    ) : (
      <TextInput value={base} onChange={onBaseChange} placeholder={placeholder} aria-label={ariaLabel} />
    );
  }
  const override = stringOverride(project, locale, stringKey) ?? '';
  return (
    <OverrideField
      base={base}
      value={override}
      multiline={multiline}
      placeholder={base || placeholder}
      aria-label={ariaLabel}
      onChange={(v) => update((d) => setStringOverride(d, locale, stringKey, v), { key: `str:${locale}:${editKey}` })}
    />
  );
}

/** Override editor for the preview locale: the base text as a reference line, the override field, and a clear button. */
export function OverrideField({
  base,
  value,
  onChange,
  multiline,
  placeholder,
  'aria-label': ariaLabel,
}: {
  base: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  'aria-label'?: string;
}) {
  const locale = useEditor((s) => s.locale);
  const overridden = value !== '';
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <BaseReference text={base} />
      <div className="flex min-w-0 items-start gap-1">
        {multiline ? (
          <TextArea value={value} onChange={onChange} placeholder={placeholder} rows={2} override={overridden} lang={locale} aria-label={ariaLabel} />
        ) : (
          <TextInput value={value} onChange={onChange} placeholder={placeholder} override={overridden} lang={locale} aria-label={ariaLabel} />
        )}
        {overridden && (
          <IconButton label={`Clear ${locale} override`} className="mt-0.5" onClick={() => onChange('')}>
            <XIcon />
          </IconButton>
        )}
      </div>
    </div>
  );
}

/** The base-locale text on one muted line; the full text is in the tooltip. */
export function BaseReference({ text }: { text: string }) {
  const baseLocale = useProject().defaultLocale;
  return (
    <div className="truncate text-[11px] text-muted-foreground" title={text}>
      {baseLocale} · {text || '—'}
    </div>
  );
}

export function participantName(project: Project, id: string): string {
  return project.participants.find((p) => p.id === id)?.displayName ?? id;
}

/** A small label above a compact field, with an optional action on the right. */
export function GridField({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-0.5 text-[10px] text-muted-foreground">
      <span className="flex h-4 items-center justify-between gap-1">
        <span className="truncate">{label}</span>
        {action}
      </span>
      {children}
    </label>
  );
}

/** X / Y / Scale (%) for the current format, with Center and Reset; phones and scene plates share it. */
export function FramingControls({
  noun,
  formatId,
  x,
  y,
  scale,
  scaleRange: [min, max],
  xRange,
  yRange,
  onChange,
  onCenter,
  onReset,
  extra,
  testId,
}: {
  noun: string;
  formatId: FormatId;
  x: number;
  y: number;
  scale: number;
  scaleRange: [number, number];
  xRange: [number, number];
  yRange: [number, number];
  onChange: (field: 'x' | 'y' | 'scale', value: number) => void;
  onCenter?: () => void;
  onReset?: () => void;
  extra?: ReactNode;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <div className="flex h-6 items-center gap-1">
        <Label className="flex-1 text-muted-foreground">Framing · {formatId.replace('x', ':')}</Label>
        {extra}
        {onCenter && (
          <IconButton label="Center in frame" size="icon-xs" onClick={onCenter} data-testid={`${testId}-center`}>
            <CrosshairIcon />
          </IconButton>
        )}
        {onReset && (
          <IconButton label="Reset framing" size="icon-xs" onClick={onReset}>
            <RotateCcwIcon />
          </IconButton>
        )}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <GridField label="X">
          <NumberInput aria-label={`${noun} X`} size="sm" value={x} min={xRange[0]} max={xRange[1]} onChange={(v) => onChange('x', v)} />
        </GridField>
        <GridField label="Y">
          <NumberInput aria-label={`${noun} Y`} size="sm" value={y} min={yRange[0]} max={yRange[1]} onChange={(v) => onChange('y', v)} />
        </GridField>
        <GridField label="Scale">
          <NumberInput aria-label={`${noun} scale`} size="sm" value={scale} min={min} max={max} suffix="%" onChange={(v) => onChange('scale', v)} />
        </GridField>
      </div>
      <Slider aria-label={`${noun} scale slider`} className="py-1" min={min} max={max} step={1} value={[Math.min(max, Math.max(min, scale))]} onValueChange={([v]) => onChange('scale', v)} />
    </div>
  );
}
