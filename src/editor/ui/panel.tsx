import { ChevronRightIcon } from 'lucide-react';
import { Component, useState, type ComponentProps, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../components/ui/collapsible';
import { Field, FieldLabel } from '../../components/ui/field';
import { Kbd } from '../../components/ui/kbd';
import { ScrollArea } from '../../components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';

/** Open/closed state remembered in localStorage under `muse.section.<key>`. */
export function usePersistedOpen(key: string | undefined, fallback: boolean): [boolean, (open: boolean) => void] {
  const storageKey = key ? `muse.section.${key}` : undefined;
  const [open, setOpenState] = useState(() => {
    if (!storageKey) return fallback;
    const v = localStorage.getItem(storageKey);
    return v === null ? fallback : v === '1';
  });
  const setOpen = (next: boolean) => {
    if (storageKey) localStorage.setItem(storageKey, next ? '1' : '0');
    setOpenState(next);
  };
  return [open, setOpen];
}

const DISCLOSURE =
  'group/disclosure flex items-center gap-1.5 text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground';

function Chevron() {
  return <ChevronRightIcon className="size-3 shrink-0 transition-transform group-data-[state=open]/disclosure:rotate-90" />;
}

/** Collapsible inspector section with a compact uppercase header. */
export function Section({
  title,
  children,
  actions,
  defaultOpen = true,
  storageKey,
  className,
  'data-testid': testId,
}: {
  title: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  storageKey?: string;
  className?: string;
  'data-testid'?: string;
}) {
  const [open, setOpen] = usePersistedOpen(storageKey, defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('border-b', className)} data-testid={testId}>
      <div className="flex h-8 items-center gap-1 pr-2">
        <CollapsibleTrigger
          className={cn(DISCLOSURE, 'h-full min-w-0 flex-1 px-3 text-[11px] font-semibold tracking-wide uppercase')}
        >
          <Chevron />
          <span className="truncate">{title}</span>
        </CollapsibleTrigger>
        {actions}
      </div>
      <CollapsibleContent className="flex flex-col gap-2 px-3 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Closed-by-default disclosure for occasional settings. */
export function More({
  children,
  storageKey,
  label = 'More',
  className,
}: {
  children: ReactNode;
  storageKey?: string;
  label?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = usePersistedOpen(storageKey ? `more.${storageKey}` : undefined, false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('flex flex-col gap-2', className)}>
      <CollapsibleTrigger className={cn(DISCLOSURE, 'h-6 w-fit text-[11px]')}>
        <Chevron />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Label + control row for inspectors. */
export function FieldRow({
  label,
  children,
  align = 'center',
  title,
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  align?: 'center' | 'start';
  title?: string;
  className?: string;
}) {
  return (
    <Field orientation="horizontal" className={cn('min-h-7', align === 'start' && 'items-start', className)} title={title}>
      <FieldLabel className={cn('w-[84px] flex-none! truncate font-normal text-muted-foreground', align === 'start' && 'pt-1.5')}>
        {label}
      </FieldLabel>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">{children}</div>
    </Field>
  );
}

/** Icon-only button with a tooltip (and optional shortcut). */
export function IconButton({
  label,
  shortcut,
  variant = 'ghost',
  size = 'icon-sm',
  side,
  ...props
}: ComponentProps<typeof Button> & { label: string; shortcut?: string; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant={variant} size={size} aria-label={label} {...props} />
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/** Wraps any trigger element in a tooltip. */
export function Tip({ label, shortcut, side, children }: { label: ReactNode; shortcut?: string; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Vertical scroll body for a flex-column panel. Radix wraps the content in a `display: table` div, which lets long
 * rows widen the panel instead of truncating; `block` keeps them at the panel width.
 */
export function PanelScroll({ children, className }: { children: ReactNode; className?: string }) {
  return <ScrollArea className={cn('min-h-0 flex-1 [&_[data-slot=scroll-area-viewport]>div]:block!', className)}>{children}</ScrollArea>;
}

/** Quiet one-line placeholder for empty panels. */
export function PanelEmpty({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('px-3 py-8 text-center text-muted-foreground', className)}>{children}</div>;
}

interface BoundaryProps {
  children: ReactNode;
  label: string;
  resetKey?: unknown;
  compact?: boolean;
}

/** Keeps a crashing module from taking down the editor. */
export class ErrorBoundary extends Component<BoundaryProps, { error: Error | null; key: unknown }> {
  state: { error: Error | null; key: unknown } = { error: null, key: undefined };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: { error: Error | null; key: unknown }) {
    if (props.resetKey !== state.key) return { error: null, key: props.resetKey };
    return null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[editor] ${this.props.label} crashed`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div
        role="alert"
        className={cn(
          'flex max-w-[560px] flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive',
          !this.props.compact && 'm-3',
        )}
      >
        <div className="font-medium">{this.props.label} failed to render</div>
        <div className="font-mono text-[11px] whitespace-pre-wrap opacity-90">{error.message}</div>
        <Button size="sm" variant="outline" className="w-fit" onClick={() => this.setState({ error: null })}>
          Retry
        </Button>
      </div>
    );
  }
}
