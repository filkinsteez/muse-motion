import { ChevronDownIcon, ChevronRightIcon, EllipsisIcon, ImageIcon, LinkIcon, MusicIcon, SmartphoneIcon, SparklesIcon, UploadIcon, UserIcon, VideoIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../../components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Spinner } from '../../components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/tooltip';
import type { Asset, Project } from '../../engine/schema';
import { cn } from '../../lib/utils';
import { update } from '../actions';
import { api, assetUrl, type FigmaStatusResponse } from '../api';
import {
  addScreenCutAtPlayhead,
  assignPhoneScreen,
  assignScenePlate,
  endAssetDrag,
  primaryUse,
  primaryUseLabel,
  setParticipantAvatar,
  startAssetDrag,
  useAssetDrag,
} from '../assetDrop';
import { openConnectionsModal, useConnectionsUi } from '../connectionsState';
import { dismissUpload, importFigmaLink, resyncFigma, uploadFiles, useUploads } from '../media';
import { assetUsages, newestFirst } from '../model/edit';
import { toast, useEditor, useProject } from '../store';
import { IconButton, PanelScroll } from '../ui/panel';

const KIND_ICON = { image: ImageIcon, video: VideoIcon, audio: MusicIcon, avatar: UserIcon, device: SmartphoneIcon, lottie: SparklesIcon } as const;
const GROUPS: { kind: Asset['kind']; title: string }[] = [
  { kind: 'video', title: 'Video' },
  { kind: 'image', title: 'Images' },
  { kind: 'lottie', title: 'Lottie' },
  { kind: 'avatar', title: 'Avatars' },
  { kind: 'device', title: 'Devices' },
  { kind: 'audio', title: 'Audio' },
];

const CHECKER_TILE: CSSProperties = {
  backgroundColor: '#161619',
  backgroundImage:
    'linear-gradient(45deg, rgba(255,255,255,0.035) 25%, transparent 25%), ' +
    'linear-gradient(-45deg, rgba(255,255,255,0.035) 25%, transparent 25%), ' +
    'linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.035) 75%), ' +
    'linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.035) 75%)',
  backgroundSize: '12px 12px',
  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
};

export function assetName(a: Asset): string {
  return a.label?.trim() || a.path.split('/').pop() || a.id;
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const COLLAPSED_KEY = 'muse.assetGroupsCollapsed';

function readCollapsed(): Asset['kind'][] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]');
    return Array.isArray(v) ? GROUPS.map((g) => g.kind).filter((k) => v.includes(k)) : [];
  } catch {
    return [];
  }
}

/** Which categories are folded, remembered across reloads; a category opens again when something new lands in it. */
function useCollapsedGroups(assets: Asset[]) {
  const projectKey = useEditor((s) => s.projectKey);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const save = (next: Asset['kind'][]) => {
    setCollapsed(next);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
  };
  const seen = useRef<{ key: string | null; ids: Set<string> } | null>(null);
  useEffect(() => {
    const prev = seen.current;
    seen.current = { key: projectKey, ids: new Set(assets.map((a) => a.id)) };
    if (!prev || prev.key !== projectKey) return;
    const added = new Set(assets.filter((a) => !prev.ids.has(a.id)).map((a) => a.kind));
    if (collapsed.some((k) => added.has(k))) save(collapsed.filter((k) => !added.has(k)));
  }, [assets, projectKey]);
  const toggleGroup = (kind: Asset['kind']) => save(collapsed.includes(kind) ? collapsed.filter((k) => k !== kind) : [...collapsed, kind]);
  return { collapsed, toggleGroup };
}

export function AssetsPanel() {
  const project = useProject();
  const uploads = useUploads((s) => s.uploads);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { collapsed, toggleGroup } = useCollapsedGroups(project.assets);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) void uploadFiles(e.dataTransfer.files).catch(() => undefined);
  };

  return (
    <div
      data-testid="assets-panel"
      className={cn('flex h-full min-h-0 flex-col bg-sidebar select-none', dragOver && 'outline-2 -outline-offset-4 outline-selection outline-dashed')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      <div className="flex flex-col gap-1.5 border-b p-2.5">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="group/drop flex flex-col items-center justify-center gap-0.5 rounded-md border border-dashed border-input bg-card/50 px-2.5 py-2.5 text-center leading-tight text-muted-foreground transition-colors hover:border-selection/60 hover:text-foreground"
          data-testid="asset-drop-zone"
        >
          <span className="flex items-center gap-1.5 text-[11px] font-medium">
            <UploadIcon className="size-3.5 shrink-0" />
            Drop media
          </span>
          <span className="text-[10px] text-muted-foreground/70 group-hover/drop:text-muted-foreground">or browse</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*,video/*,audio/*,.mov,.mp4,.m4v"
          className="hidden"
          data-testid="asset-file-input"
          onChange={(e) => {
            if (e.target.files?.length) void uploadFiles(e.target.files).catch(() => undefined);
            e.target.value = '';
          }}
        />
        <FigmaLinkInput />
        {uploads.map((u) => (
          <div key={u.id} className="flex flex-col gap-1 rounded-md bg-muted/50 px-2 py-1.5">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              <span className={cn('text-[11px]', u.status === 'error' ? 'text-destructive' : 'text-muted-foreground')}>
                {u.status === 'uploading' ? `${Math.round(u.progress * 100)}%` : u.status === 'processing' ? 'Processing…' : 'Failed'}
              </span>
              <IconButton label={u.status === 'error' ? 'Dismiss' : 'Cancel'} size="icon-xs" onClick={() => dismissUpload(u.id)}>
                <XIcon />
              </IconButton>
            </div>
            {u.status === 'error' ? (
              <div className="text-[11px] text-destructive">{u.error}</div>
            ) : (
              <div className="h-0.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-selection transition-[width]" style={{ width: `${Math.round(u.progress * 100)}%` }} />
              </div>
            )}
          </div>
        ))}
      </div>
      <PanelScroll>
        {project.assets.length === 0 && (
          <div className="px-3 py-8 text-center text-muted-foreground">Drop a plate video or phone screens here, or paste a Figma link.</div>
        )}
        <div className="flex flex-col gap-2 p-2.5">
          {GROUPS.map((g) => {
            const list = newestFirst(project.assets.filter((a) => a.kind === g.kind));
            if (list.length === 0) return null;
            const open = !collapsed.includes(g.kind);
            const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
            return (
              <section key={g.kind} className="flex flex-col gap-1.5" data-testid={`asset-group-${g.kind}`} data-collapsed={!open || undefined}>
                <button
                  type="button"
                  aria-expanded={open}
                  data-testid={`asset-group-toggle-${g.kind}`}
                  onClick={() => toggleGroup(g.kind)}
                  className="-mx-1 flex items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground"
                >
                  <Chevron className="size-3.5 shrink-0" />
                  <span className="flex-1 text-left">{g.title}</span>
                  <span className="tabular-nums opacity-65">{list.length}</span>
                </button>
                {open && (
                  <div className="grid grid-cols-2 gap-2">
                    {list.map((a) => (
                      <AssetTile key={a.id} asset={a} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </PanelScroll>
    </div>
  );
}

function FigmaLinkInput() {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<FigmaStatusResponse | null>(null);
  const connectionsRevision = useConnectionsUi((s) => s.revision);

  useEffect(() => {
    let active = true;
    void api
      .figmaStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [connectionsRevision]);

  const disconnected = status !== null && !status.connected;

  const run = async () => {
    if (disconnected) {
      openConnectionsModal('figma');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const asset = await importFigmaLink(url);
      setUrl('');
      toast(`Imported ${assetName(asset)}`, 'success');
    } catch (e) {
      setError((e as Error).message);
      void api
        .figmaStatus()
        .then(setStatus)
        .catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <LinkIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (error) setError(null);
          }}
          placeholder="Paste a Figma link"
          className="pl-7"
          aria-label="Figma link"
          data-testid="figma-url"
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && url.trim()) void run();
          }}
        />
        {busy && <Spinner className="absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" />}
      </div>
      {disconnected && !error && (
        <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
          <span>Figma not connected</span>
          <button
            type="button"
            data-testid="assets-connect-figma"
            onClick={() => openConnectionsModal('figma')}
            className="font-medium text-foreground underline decoration-muted-foreground/50 underline-offset-2 transition-colors hover:text-selection hover:decoration-selection"
          >
            Connect Figma
          </button>
        </div>
      )}
      {error && (
        <div className="flex flex-col gap-1 text-[11px] leading-snug text-destructive">
          <span>{error}</span>
          {disconnected && (
            <button
              type="button"
              onClick={() => openConnectionsModal('figma')}
              className="w-fit font-medium text-foreground underline underline-offset-2 hover:text-selection"
            >
              Connect Figma
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function TileThumb({ asset }: { asset: Asset }) {
  const [failed, setFailed] = useState(false);
  const Icon = KIND_ICON[asset.kind];
  if (!failed && (asset.kind === 'image' || asset.kind === 'avatar' || asset.kind === 'device')) {
    return (
      <img
        src={assetUrl(asset.path)}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className="absolute inset-0 size-full object-contain"
      />
    );
  }
  if (!failed && asset.kind === 'video') {
    return (
      <video
        src={assetUrl(asset.proxyPath ?? asset.path)}
        crossOrigin="anonymous"
        muted
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.currentTime = Math.min(1, (v.duration || 2) / 2);
        }}
        onError={() => setFailed(true)}
        className="absolute inset-0 size-full object-contain"
      />
    );
  }
  return <Icon className="size-5 text-muted-foreground/70" />;
}

type MenuSpec = { label: string; onSelect: () => void; disabled?: boolean; destructive?: boolean } | 'separator';

/** What a tile's right-click and ••• menus offer, by asset kind. */
function tileActions(project: Project, asset: Asset, inUse: boolean, onResync: () => void, syncing: boolean): MenuSpec[] {
  const edit = (fn: (a: Asset) => void) =>
    update((d) => {
      const a = d.assets.find((x) => x.id === asset.id);
      if (a) fn(a);
    });
  const items: MenuSpec[] = [];
  if (asset.kind === 'video') {
    items.push({ label: 'Use as scene plate', onSelect: () => assignScenePlate(asset) }, { label: 'Use as phone screen', onSelect: () => assignPhoneScreen(asset) });
  } else if (asset.kind === 'image') {
    items.push({ label: 'Use as phone screen', onSelect: () => assignPhoneScreen(asset) }, { label: 'Add screen cut at playhead', onSelect: () => addScreenCutAtPlayhead(asset) });
  } else if (asset.kind === 'avatar') {
    for (const p of project.participants) items.push({ label: `Set as ${p.displayName} avatar`, onSelect: () => setParticipantAvatar(asset, p.id) });
  }
  if (asset.source.figma) items.push({ label: syncing ? 'Re-syncing…' : 'Re-sync from Figma', onSelect: onResync, disabled: syncing });
  if (items.length) items.push('separator');
  items.push(
    {
      label: 'Rename…',
      onSelect: () => {
        const name = window.prompt('Name', assetName(asset));
        if (name !== null) edit((a) => (name.trim() ? (a.label = name.trim()) : delete a.label));
      },
    },
    { label: 'Show in Finder', onSelect: () => void api.reveal(asset.path).catch((e: Error) => toast(`Couldn't show it in Finder: ${e.message}`, 'error')) },
    ...(asset.placeholder ? [{ label: 'Mark as approved', onSelect: () => edit((a) => void delete a.placeholder) }] : []),
    'separator',
    {
      label: inUse ? 'Remove from project (in use)' : 'Remove from project',
      destructive: true,
      disabled: inUse,
      onSelect: () => update((d) => void (d.assets = d.assets.filter((x) => x.id !== asset.id))),
    },
  );
  return items;
}

function AssetTile({ asset }: { asset: Asset }) {
  const project = useProject();
  const [syncing, setSyncing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const selected = useAssetDrag((s) => s.selected === asset.id);
  const uses = assetUsages(project, asset.id);
  const inUse = uses.length > 0;
  const figma = asset.source.figma;
  const isVideo = asset.kind === 'video';
  const useLabel = primaryUseLabel(project, asset);
  const meta = [
    asset.width && asset.height ? `${asset.width}×${asset.height}` : null,
    asset.fps ? `${Math.round(asset.fps * 100) / 100} fps` : null,
    asset.durationSec ? `${asset.durationSec.toFixed(1)}s` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleResync = () => {
    if (!figma || syncing) return;
    setSyncing(true);
    void resyncFigma(asset).finally(() => setSyncing(false));
  };
  const actions = tileActions(project, asset, inUse, handleResync, syncing);

  return (
    <ContextMenu>
      <Tooltip>
        <ContextMenuTrigger asChild>
          <TooltipTrigger asChild>
            <div
              className={cn('group flex min-w-0 cursor-grab flex-col gap-1 active:cursor-grabbing', dragging && 'opacity-60')}
              data-testid={`asset-${asset.id}`}
              data-selected={selected || undefined}
              draggable
              onDragStart={(e) => {
                startAssetDrag(e, asset);
                setDragging(true);
              }}
              onDragEnd={() => {
                endAssetDrag();
                setDragging(false);
              }}
              onClick={() => useAssetDrag.setState({ selected: asset.id })}
              onDoubleClick={() => primaryUse(asset)}
            >
              <div
                style={CHECKER_TILE}
                className={cn(
                  'relative grid w-full place-items-center overflow-hidden rounded-md border transition-colors',
                  isVideo ? 'aspect-video' : 'aspect-square',
                  selected
                    ? 'border-selection ring-2 ring-selection/60'
                    : inUse
                      ? 'border-selection/50 ring-1 ring-selection/25 group-hover:border-selection/80'
                      : 'border-border/70 group-hover:border-muted-foreground/45',
                )}
              >
                <TileThumb asset={asset} />

                {useLabel && (
                  <button
                    type="button"
                    className="absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-full bg-selection px-2.5 py-0.5 text-[11px] font-semibold text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                    data-testid={`asset-use-${asset.id}`}
                    title={isVideo ? 'Use as the scene plate' : 'Use as the phone screen'}
                    onClick={(e) => {
                      e.stopPropagation();
                      primaryUse(asset);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    {useLabel}
                  </button>
                )}

                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Asset actions"
                      className="absolute top-1 left-1 grid size-5 place-items-center rounded bg-background/80 text-foreground/90 opacity-0 backdrop-blur-[2px] transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      <EllipsisIcon className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="min-w-48">
                    {actions.map((it, i) =>
                      it === 'separator' ? (
                        <DropdownMenuSeparator key={i} />
                      ) : (
                        <DropdownMenuItem key={i} variant={it.destructive ? 'destructive' : undefined} disabled={it.disabled} onSelect={it.onSelect}>
                          {it.label}
                        </DropdownMenuItem>
                      ),
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>

                {figma && (
                  <span className="pointer-events-none absolute top-1 right-1 flex items-center gap-0.5 rounded bg-background/80 px-1 py-px text-[9px] leading-tight font-medium text-foreground/90 backdrop-blur-[2px]">
                    {syncing ? <Spinner className="size-2.5" /> : 'Figma'}
                  </span>
                )}

                {isVideo && asset.durationSec !== undefined && (
                  <span className="pointer-events-none absolute right-1 bottom-1 rounded bg-background/80 px-1 py-px text-[9px] leading-tight font-medium text-foreground/90 tabular-nums backdrop-blur-[2px]">
                    {formatDuration(asset.durationSec)}
                  </span>
                )}
              </div>

              <div className="flex min-w-0 items-center gap-1 px-0.5">
                {inUse && <span className="size-1.5 shrink-0 rounded-full bg-selection" aria-hidden />}
                <span className="min-w-0 flex-1 truncate text-[11px] leading-tight text-foreground/85 group-hover:text-foreground">
                  {assetName(asset)}
                </span>
              </div>
            </div>
          </TooltipTrigger>
        </ContextMenuTrigger>

        <TooltipContent side="right" className="max-w-[260px] py-1.5">
          <div className="flex flex-col gap-0.5 text-left">
            <div className="font-medium break-words">{assetName(asset)}</div>
            {meta && <div className="text-[10px] opacity-80">{meta}</div>}
            <div className="text-[10px] opacity-80">{inUse ? `Used in: ${uses.join(', ')}` : 'Unused'}</div>
            <div className="truncate font-mono text-[10px] opacity-65">{asset.path}</div>
          </div>
        </TooltipContent>
      </Tooltip>

      <ContextMenuContent className="min-w-48">
        {actions.map((it, i) =>
          it === 'separator' ? (
            <ContextMenuSeparator key={i} />
          ) : (
            <ContextMenuItem key={i} variant={it.destructive ? 'destructive' : undefined} disabled={it.disabled} onSelect={it.onSelect}>
              {it.label}
            </ContextMenuItem>
          ),
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
