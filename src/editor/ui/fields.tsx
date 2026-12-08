import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Checkbox } from '../../components/ui/checkbox';
import { Field, FieldLabel } from '../../components/ui/field';
import { Input } from '../../components/ui/input';
import { InputGroup, InputGroupAddon } from '../../components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
import { cn } from '../../lib/utils';
import { trackPointerDrag } from './pointerDrag';

const GROUP_CONTROL =
  'h-full flex-1 rounded-none border-0 bg-transparent px-2 shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent';
const OVERRIDE = 'border-warning/50';

interface AriaProps {
  'aria-label'?: string;
  'data-testid'?: string;
}

// ---------- text ----------

export function TextInput({
  value,
  onChange,
  override,
  className,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & { value: string; onChange: (v: string) => void; override?: boolean }) {
  return (
    <Input
      value={value}
      spellCheck={false}
      onChange={(e) => onChange(e.target.value)}
      className={cn(override && OVERRIDE, className)}
      {...rest}
    />
  );
}

/** Text field that only reports on blur/Enter; Escape cancels (ids, URLs, hex colors…). */
export function CommitInput({
  value,
  onCommit,
  validate,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string;
  onCommit: (v: string) => void;
  validate?: (v: string) => boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancel = useRef(false);
  const commit = (raw: string) => {
    setDraft(null);
    if (cancel.current) {
      cancel.current = false;
      return;
    }
    if (raw === value) return;
    if (validate && !validate(raw)) return;
    onCommit(raw);
  };
  return (
    <Input
      value={draft ?? value}
      spellCheck={false}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancel.current = true;
          e.currentTarget.blur();
        }
      }}
      {...rest}
    />
  );
}

const FIELD_SIZING = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

/** Multi-line text that grows with its content. */
export function TextArea({
  value,
  onChange,
  override,
  className,
  rows = 1,
  ...rest
}: Omit<ComponentProps<'textarea'>, 'value' | 'onChange'> & { value: string; onChange: (v: string) => void; override?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || FIELD_SIZING) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <Textarea
      ref={ref}
      rows={rows}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn('min-h-7 px-2 py-1 leading-snug', override && OVERRIDE, className)}
      {...rest}
    />
  );
}

// ---------- numbers ----------

function roundTo(v: number, precision: number): number {
  const m = 10 ** precision;
  return Math.round(v * m) / m;
}

export interface NumberInputProps extends AriaProps {
  value: number | undefined;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  placeholder?: string;
  suffix?: ReactNode;
  disabled?: boolean;
  size?: 'sm' | 'default';
  className?: string;
  style?: CSSProperties;
  title?: string;
  override?: boolean;
  /** custom text → number parsing (e.g. '2s' → frames); return null when invalid */
  parse?: (text: string) => number | null;
  format?: (v: number) => string;
}

/**
 * Numeric field: type and press Enter/blur to commit, ↑/↓ to nudge (⇧ ×10, ⌥ ×0.1),
 * or drag horizontally on the idle field to scrub.
 */
export function NumberInput({
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  precision = 0,
  placeholder,
  suffix,
  disabled,
  size = 'default',
  className,
  style,
  title,
  override,
  parse,
  format,
  ...aria
}: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const cancel = useRef(false);
  const fmt = (v: number) => (format ? format(v) : String(roundTo(v, precision)));
  const shown = draft ?? (value === undefined || Number.isNaN(value) ? '' : fmt(value));
  const clampRound = (v: number) => Math.min(max, Math.max(min, roundTo(v, precision)));

  const commit = (raw: string) => {
    setDraft(null);
    if (cancel.current) {
      cancel.current = false;
      return;
    }
    const trimmed = raw.trim();
    if (trimmed === '') return;
    const parsed = parse ? parse(trimmed) : Number(trimmed);
    if (parsed === null || !Number.isFinite(parsed)) return;
    const next = clampRound(parsed);
    if (next !== value) onChange(next);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    else if (e.key === 'Escape') {
      cancel.current = true;
      e.currentTarget.blur();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      const base = draft !== null ? ((parse ? parse(draft) : Number(draft)) ?? value ?? 0) : (value ?? 0);
      const next = clampRound((Number.isFinite(base) ? base : 0) + step * mult * (e.key === 'ArrowUp' ? 1 : -1));
      onChange(next);
      setDraft(fmt(next));
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLInputElement>) => {
    if (focused || disabled || e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    const startX = e.clientX;
    const startValue = value ?? 0;
    let moved = false;
    trackPointerDrag(el, e.pointerId, {
      onMove: (ev) => {
        const dx = ev.clientX - startX;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const mult = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
        const next = clampRound(startValue + Math.round(dx / 3) * step * mult);
        if (next !== value) onChange(next);
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        el.focus();
        el.select();
      },
    });
  };

  return (
    <InputGroup
      data-disabled={disabled || undefined}
      className={cn(size === 'sm' && 'h-6', override && OVERRIDE, className)}
      style={style}
    >
      <Input
        data-slot="input-group-control"
        className={cn(GROUP_CONTROL, 'tabular-nums', !focused && !disabled && 'cursor-ew-resize')}
        value={shown}
        placeholder={placeholder}
        disabled={disabled}
        title={title}
        inputMode="decimal"
        spellCheck={false}
        onPointerDown={onPointerDown}
        onFocus={(e) => {
          setFocused(true);
          setDraft(shown);
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          setFocused(false);
          commit(e.target.value);
        }}
        onKeyDown={onKeyDown}
        {...aria}
      />
      {suffix !== undefined && (
        <InputGroupAddon align="inline-end" className="pointer-events-none py-0 text-[10px] font-normal tabular-nums">
          {suffix}
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

/** Parses '36', '1.5s', '00:01:12' (MM:SS:FF) into frames. */
export function parseFrames(text: string, fps: number): number | null {
  const t = text.trim().toLowerCase();
  const tc = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(t);
  if (tc) return (Number(tc[1]) * 60 + Number(tc[2])) * fps + Number(tc[3]);
  const sec = /^(-?\d*\.?\d+)\s*s(ec)?$/.exec(t);
  if (sec) return Math.round(Number(sec[1]) * fps);
  const f = /^(-?\d*\.?\d+)\s*f?$/.exec(t);
  if (f) return Math.round(Number(f[1]));
  return null;
}

export function secondsLabel(frames: number, fps: number): string {
  return `${(frames / fps).toFixed(2)}s`;
}

/** Like parseFrames, but a bare number means seconds ('2.5' → 2.5 s); '55f' and MM:SS:FF still work. */
export function parseSeconds(text: string, fps: number): number | null {
  const t = text.trim().toLowerCase();
  const bare = /^(-?\d*\.?\d+)$/.exec(t);
  if (bare) return Math.round(Number(bare[1]) * fps);
  return parseFrames(t, fps);
}

/** A time stored in frames, shown and typed in seconds (frames are accepted as '55f'). */
export function SecondsInput({
  frames,
  fps,
  min = 0,
  ...rest
}: Omit<NumberInputProps, 'value' | 'parse' | 'suffix' | 'precision' | 'step' | 'format'> & { frames: number | undefined; fps: number }) {
  return (
    <NumberInput
      value={frames}
      min={min}
      step={1}
      format={(f) => (f / fps).toFixed(2)}
      parse={(t) => parseSeconds(t, fps)}
      suffix="s"
      title="Seconds, or frames as 55f"
      {...rest}
    />
  );
}

/** Frame field with a live seconds readout; accepts frames, '2s' or MM:SS:FF. */
export function FramesInput({
  frames,
  fps,
  min = 0,
  ...rest
}: Omit<NumberInputProps, 'value' | 'parse' | 'suffix' | 'precision' | 'step' | 'format'> & { frames: number | undefined; fps: number }) {
  return (
    <NumberInput
      value={frames}
      min={min}
      parse={(t) => parseFrames(t, fps)}
      suffix={frames === undefined ? 'f' : secondsLabel(frames, fps)}
      {...rest}
    />
  );
}

// ---------- color ----------

const HEX = /^#[0-9a-fA-F]{6}$/;

export function normalizeHex(v: string): string | null {
  let t = v.trim();
  if (!t.startsWith('#')) t = `#${t}`;
  if (/^#[0-9a-fA-F]{3}$/.test(t)) t = `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`;
  return HEX.test(t) ? t.toLowerCase() : null;
}

/** Hex field with a native color picker swatch. */
export function ColorInput({
  value,
  onChange,
  allowEmpty,
  placeholder,
  className,
  ...aria
}: AriaProps & {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  allowEmpty?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const safe = value && HEX.test(value) ? value : '#000000';
  return (
    <InputGroup className={className}>
      <InputGroupAddon align="inline-start" className="py-0 pr-0">
        <input
          type="color"
          value={safe}
          onChange={(e) => onChange(e.target.value)}
          aria-label={aria['aria-label']}
          className="size-4 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 ring-1 ring-foreground/15 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
        />
      </InputGroupAddon>
      <CommitInput
        data-slot="input-group-control"
        className={cn(GROUP_CONTROL, 'font-mono text-[11px]')}
        value={value ?? ''}
        placeholder={placeholder ?? '#rrggbb'}
        validate={(v) => (allowEmpty && v.trim() === '') || normalizeHex(v) !== null}
        onCommit={(v) => onChange(v.trim() === '' ? undefined : (normalizeHex(v) ?? undefined))}
        data-testid={aria['data-testid']}
      />
    </InputGroup>
  );
}

// ---------- choice ----------

export interface Option<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

/** Single-choice button row. Clicking the active item again keeps it selected. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'default',
  className,
  ...aria
}: AriaProps & {
  value: T;
  options: (Option<T> & { 'aria-label'?: string })[];
  onChange: (v: T) => void;
  size?: 'sm' | 'default';
  className?: string;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size={size}
      spacing={0}
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      className={className}
      {...aria}
    >
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} disabled={o.disabled} title={o.title} aria-label={o['aria-label']}>
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Radix select from an options list. Item values can't be ''; map "none" to a sentinel. */
export function SelectField<T extends string>({
  value,
  options,
  onChange,
  placeholder,
  size = 'default',
  disabled,
  className,
  title,
  ...aria
}: AriaProps & {
  value: T | '' | undefined;
  options: Option<T>[];
  onChange: (v: T) => void;
  placeholder?: string;
  size?: 'sm' | 'default';
  disabled?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <Select value={value ?? ''} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <SelectTrigger size={size} className={cn('w-full min-w-0', className)} title={title} {...aria}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function CheckboxField({
  checked,
  onChange,
  label,
  disabled,
  title,
  className,
  ...aria
}: AriaProps & {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" className={cn('w-auto gap-2', className)} title={title} data-disabled={disabled || undefined}>
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} {...aria} />
      {label !== undefined && (
        <FieldLabel htmlFor={id} className="font-normal">
          {label}
        </FieldLabel>
      )}
    </Field>
  );
}

export function SwitchField({
  checked,
  onChange,
  label,
  disabled,
  title,
  className,
  ...aria
}: AriaProps & {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" className={cn('w-auto gap-2', className)} title={title} data-disabled={disabled || undefined}>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} {...aria} />
      {label !== undefined && (
        <FieldLabel htmlFor={id} className="font-normal">
          {label}
        </FieldLabel>
      )}
    </Field>
  );
}
