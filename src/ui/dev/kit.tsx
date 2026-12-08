// UI kit for the editor migration (src/ui/MIGRATION.md): the shadcn/ui components in src/components/ui, styled by
// src/ui/editor.css, laid out like the editor around a stage that mounts the real composition in preview mode.
//   /dev/ui-kit.html[?project=/projects/<file>.muse.json&format=9x16&frame=80]
import '../editor.css';
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  CopyIcon,
  DownloadIcon,
  FolderOpenIcon,
  HistoryIcon,
  ImageIcon,
  KeyboardIcon,
  PauseIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  Redo2Icon,
  SearchIcon,
  Settings2Icon,
  SkipBackIcon,
  SkipForwardIcon,
  TrashIcon,
  Undo2Icon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { useDefaultLayout } from 'react-resizable-panels';
import { toast } from 'sonner';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ButtonGroup } from '../../components/ui/button-group';
import { Checkbox } from '../../components/ui/checkbox';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '../../components/ui/command';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from '../../components/ui/context-menu';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '../../components/ui/empty';
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '../../components/ui/field';
import { Input } from '../../components/ui/input';
import { Kbd } from '../../components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../../components/ui/resizable';
import { ScrollArea } from '../../components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import { Separator } from '../../components/ui/separator';
import { Slider } from '../../components/ui/slider';
import { Toaster } from '../../components/ui/sonner';
import { Spinner } from '../../components/ui/spinner';
import { Switch } from '../../components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { Textarea } from '../../components/ui/textarea';
import { Toggle } from '../../components/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../components/ui/tooltip';
import { Composition } from '../../compositions/Composition';
import { layerVisibility } from '../../engine/contracts';
import { FORMAT_IDS, getFormat } from '../../engine/formats';
import { defaultAssetUrl, FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { parseProject, type FormatId, type Project } from '../../engine/schema';
import { buildTimeline, formatTimecode } from '../../engine/timeline';
import { loadFonts } from '../../styles/fonts';

const params = new URLSearchParams(window.location.search);
const PROJECT_URL = params.get('project') ?? '/projects/parents-school-pickup.muse.json';
const CHECKER = 'repeating-conic-gradient(#26292f 0% 25%, #1d1f24 0% 50%) 0 0 / 20px 20px';

function IconTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** How the editor should mount the composition: a scaled, absolutely positioned box; no style resets needed. */
function Stage({ value }: { value: FrameContextValue }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => entry && setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { width, height } = value.format;
  const scale = Math.max(0.02, Math.min((size.width - 40) / width, (size.height - 40) / height));
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div ref={viewport} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          {size.width > 0 && (
            <div className="relative shrink-0 shadow-2xl ring-1 ring-border" style={{ width: width * scale, height: height * scale, background: CHECKER }}>
              <div style={{ position: 'absolute', left: 0, top: 0, width, height, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none' }}>
                <FrameContext.Provider value={value}>
                  <Composition />
                </FrameContext.Provider>
              </div>
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuItem>
          <PinIcon /> Pin bubble here
        </ContextMenuItem>
        <ContextMenuItem>
          <CopyIcon /> Copy frame as PNG <ContextMenuShortcut>⇧⌘C</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive">
          <TrashIcon /> Reset layout
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function TopBar({ format, onFormat, onCommand }: { format: FormatId; onFormat: (f: FormatId) => void; onCommand: () => void }) {
  return (
    <header className="flex h-10 shrink-0 items-center gap-2 border-b px-2">
      <Select defaultValue="parents-school-pickup">
        <SelectTrigger size="sm" className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="parents-school-pickup">Parents: school pickup</SelectItem>
          <SelectItem value="new">New project…</SelectItem>
        </SelectContent>
      </Select>
      <ButtonGroup>
        <IconTip label="Undo (⌘Z)">
          <Button variant="outline" size="icon-sm" aria-label="Undo">
            <Undo2Icon />
          </Button>
        </IconTip>
        <IconTip label="Redo (⇧⌘Z)">
          <Button variant="outline" size="icon-sm" aria-label="Redo">
            <Redo2Icon />
          </Button>
        </IconTip>
      </ButtonGroup>
      <div className="flex flex-1 justify-center">
        <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={format} onValueChange={(v) => v && onFormat(v as FormatId)}>
          {FORMAT_IDS.map((id) => (
            <ToggleGroupItem key={id} value={id}>
              {id}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onCommand}>
        <SearchIcon /> Search <Kbd>⌘K</Kbd>
      </Button>
      <Dialog>
        <DialogTrigger asChild>
          <Button size="sm">
            <DownloadIcon data-icon="inline-start" /> Export
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Export</DialogTitle>
            <DialogDescription>Renders run headless from frame 0 and write a manifest next to the files.</DialogDescription>
          </DialogHeader>
          <FieldSet>
            <FieldLegend variant="label">Layers</FieldLegend>
            <FieldGroup className="gap-2">
              {['Phone overlay (ProRes 4444)', 'Bubbles overlay (ProRes 4444)', 'Combined MP4'].map((label, i) => (
                <Field key={label} orientation="horizontal">
                  <Checkbox id={`layer-${i}`} defaultChecked={i === 2} />
                  <FieldLabel htmlFor={`layer-${i}`} className="font-normal">
                    {label}
                  </FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button onClick={() => toast('Export queued', { description: '9x16 · combined · en-US' })}>Queue export</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Project menu">
            <Settings2Icon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel>Project</DropdownMenuLabel>
          <DropdownMenuItem>
            <FolderOpenIcon /> Open… <DropdownMenuShortcut>⌘O</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <HistoryIcon /> Versions
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem>
            <KeyboardIcon /> Shortcuts <DropdownMenuShortcut>?</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

function LeftPanel({ project }: { project: Project }) {
  const names = Object.fromEntries(project.participants.map((p) => [p.id, p.displayName]));
  return (
    <Tabs defaultValue="dialogue" className="h-full gap-0">
      <TabsList variant="line" className="w-full justify-start border-b px-2">
        <TabsTrigger value="dialogue" className="flex-none">
          Dialogue
        </TabsTrigger>
        <TabsTrigger value="assets" className="flex-none">
          Assets
        </TabsTrigger>
        <TabsTrigger value="warnings" className="flex-none">
          Warnings <Badge variant="warning">2</Badge>
        </TabsTrigger>
      </TabsList>
      <TabsContent value="dialogue" className="min-h-0">
        <ScrollArea className="h-full">
          <div className="flex flex-col gap-3 p-3">
            {project.conversations.map((conversation) => (
              <section key={conversation.id} className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {conversation.title ?? conversation.id} <Badge variant="outline">{conversation.variant}</Badge>
                </div>
                {conversation.lines.map((line) => (
                  <div key={line.id} className="flex flex-col gap-1.5 rounded-lg border bg-card p-2">
                    <div className="flex items-center gap-2">
                      <Badge variant={line.speaker === 'you' ? 'secondary' : 'selection'}>{names[line.speaker] ?? line.speaker}</Badge>
                      <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{line.inFrame}f</span>
                    </div>
                    <Textarea defaultValue={line.text} className="min-h-12" />
                  </div>
                ))}
              </section>
            ))}
          </div>
        </ScrollArea>
      </TabsContent>
      <TabsContent value="assets" className="p-3">
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ImageIcon />
            </EmptyMedia>
            <EmptyTitle>No uploads yet</EmptyTitle>
            <EmptyDescription>Drop plates, screen recordings, or Figma links here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline">
              <PlusIcon /> Add asset
            </Button>
          </EmptyContent>
        </Empty>
      </TabsContent>
      <TabsContent value="warnings" className="flex flex-col gap-2 p-3">
        <div className="flex items-center gap-2">
          <Badge variant="warning">placeholder</Badge> Payoff screen is a stand-in.
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="destructive">untranslated</Badge> 3 lines missing ja-JP.
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="info">Figma v12</Badge> Avatars synced.
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="success">token set</Badge> Figma access.
        </div>
      </TabsContent>
    </Tabs>
  );
}

function Inspector() {
  const [scale, setScale] = useState([1.6]);
  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-4 p-3">
        <div className="flex items-center gap-2">
          <span className="font-medium">Scene beat</span>
          <Badge variant="secondary">agents-scene</Badge>
        </div>
        <FieldGroup className="gap-2.5">
          <Field orientation="horizontal">
            <FieldLabel className="w-24 flex-none! text-muted-foreground">Duration</FieldLabel>
            <Input defaultValue="168" className="font-mono tabular-nums" />
          </Field>
          <Field orientation="horizontal">
            <FieldLabel className="w-24 flex-none! text-muted-foreground">Plate fit</FieldLabel>
            <Select defaultValue="contain">
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="contain">Contain</SelectItem>
                <SelectItem value="cover">Cover</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field orientation="horizontal">
            <FieldLabel className="w-24 flex-none! text-muted-foreground">Scale</FieldLabel>
            <Slider value={scale} onValueChange={setScale} min={0.5} max={3} step={0.05} />
            <span className="w-10 text-right font-mono text-[11px] tabular-nums">{scale[0]?.toFixed(2)}</span>
          </Field>
          <Field orientation="horizontal">
            <FieldLabel className="w-24 flex-none! text-muted-foreground">Bubble align</FieldLabel>
            <ToggleGroup type="single" variant="outline" size="sm" spacing={0} defaultValue="left">
              <ToggleGroupItem value="left" aria-label="Left">
                <AlignLeftIcon />
              </ToggleGroupItem>
              <ToggleGroupItem value="center" aria-label="Center">
                <AlignCenterIcon />
              </ToggleGroupItem>
              <ToggleGroupItem value="right" aria-label="Right">
                <AlignRightIcon />
              </ToggleGroupItem>
            </ToggleGroup>
            <Toggle size="sm" variant="outline" aria-label="Pin position">
              <PinIcon />
            </Toggle>
          </Field>
          <Field orientation="horizontal">
            <FieldLabel className="w-24 flex-none! text-muted-foreground">Fill</FieldLabel>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="justify-start font-mono">
                  <span className="size-3 rounded-sm bg-white ring-1 ring-border" /> #ffffff
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-56">
                <Input defaultValue="#ffffff" className="font-mono" />
              </PopoverContent>
            </Popover>
          </Field>
        </FieldGroup>
        <Separator />
        <FieldGroup className="gap-2.5">
          <Field orientation="horizontal">
            <Switch id="labels" defaultChecked />
            <FieldLabel htmlFor="labels" className="font-normal">
              Speaker labels
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="enabled" defaultChecked />
            <FieldLabel htmlFor="enabled" className="font-normal">
              Beat enabled
            </FieldLabel>
          </Field>
        </FieldGroup>
        <Separator />
        <div className="flex items-center gap-2 text-muted-foreground">
          <Spinner /> Measuring bubbles…
        </div>
      </div>
    </ScrollArea>
  );
}

function Kit({ project }: { project: Project }) {
  const [format, setFormat] = useState<FormatId>((params.get('format') as FormatId | null) ?? '9x16');
  const [frame, setFrame] = useState(Number(params.get('frame') ?? '80'));
  const [playing, setPlaying] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const timeline = useMemo(() => buildTimeline(project), [project]);
  const value = useMemo<FrameContextValue>(
    () => ({
      project,
      timeline,
      frame,
      fps: project.fps,
      format: getFormat(format),
      locale: project.defaultLocale,
      mode: 'preview',
      playing: false,
      layers: layerVisibility('combined'),
      assetUrl: defaultAssetUrl,
      showPlaceholderLabels: true,
    }),
    [project, timeline, frame, format],
  );
  const main = useDefaultLayout({ id: 'ui-kit-main', storage: localStorage });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    toast.success('Project saved', { description: 'parents-school-pickup · autosave' });
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <TooltipProvider delayDuration={300}>
      <div className="fixed inset-0 flex flex-col">
        <TopBar format={format} onFormat={setFormat} onCommand={() => setCommandOpen(true)} />
        <ResizablePanelGroup id="ui-kit-main" orientation="horizontal" defaultLayout={main.defaultLayout} onLayoutChanged={main.onLayoutChanged} className="min-h-0 flex-1">
          <ResizablePanel id="left" defaultSize={300} minSize={240} maxSize={560}>
            <LeftPanel project={project} />
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel id="center" minSize={320}>
            <ResizablePanelGroup orientation="vertical">
              <ResizablePanel id="stage" minSize={200} className="flex flex-col">
                <Stage value={value} />
                <div className="flex h-10 shrink-0 items-center gap-2 border-t px-2">
                  <ButtonGroup>
                    <Button variant="ghost" size="icon-sm" aria-label="Back one second" onClick={() => setFrame((f) => Math.max(0, f - project.fps))}>
                      <SkipBackIcon />
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((p) => !p)}>
                      {playing ? <PauseIcon /> : <PlayIcon />}
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="Forward one second" onClick={() => setFrame((f) => Math.min(timeline.durationFrames - 1, f + project.fps))}>
                      <SkipForwardIcon />
                    </Button>
                  </ButtonGroup>
                  <Slider value={[frame]} min={0} max={timeline.durationFrames - 1} step={1} onValueChange={([f]) => f !== undefined && setFrame(f)} className="flex-1" />
                  <span className="w-20 text-right font-mono text-[11px] text-muted-foreground tabular-nums">{formatTimecode(frame, project.fps)}</span>
                </div>
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel id="timeline" defaultSize={150} minSize={100}>
                <div className="flex h-full gap-1 p-2">
                  {timeline.beats.map((rb) => (
                    <button
                      key={rb.beat.id}
                      type="button"
                      onClick={() => setFrame(rb.start)}
                      className="flex h-12 min-w-0 items-center rounded-md border bg-secondary px-2 text-left text-[11px] hover:bg-accent data-[active=true]:border-selection data-[active=true]:bg-selection/15"
                      data-active={frame >= rb.start && frame < rb.end}
                      style={{ flexGrow: rb.end - rb.start }}
                    >
                      <span className="truncate">{rb.beat.label ?? rb.beat.id}</span>
                    </button>
                  ))}
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel id="right" defaultSize={320} minSize={280} maxSize={640}>
            <Inspector />
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
        <CommandInput placeholder="Jump to a beat or run a command…" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Beats">
            {timeline.beats.map((rb) => (
              <CommandItem
                key={rb.beat.id}
                onSelect={() => {
                  setFrame(rb.start);
                  setCommandOpen(false);
                }}
              >
                {rb.beat.label ?? rb.beat.id}
                <CommandShortcut>{formatTimecode(rb.start, project.fps)}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
      <Toaster position="bottom-center" />
    </TooltipProvider>
  );
}

async function main(): Promise<void> {
  const [project] = await Promise.all([
    fetch(PROJECT_URL, { cache: 'no-store' })
      .then((r) => r.json())
      .then(parseProject),
    loadFonts(),
  ]);
  const container = document.getElementById('root');
  if (!container) throw new Error('ui-kit.html is missing #root');
  createRoot(container).render(<Kit project={project} />);
}

void main();
