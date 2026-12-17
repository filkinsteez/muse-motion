import { LayersIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent } from 'react';
import { cn } from '../../lib/utils';
import { applyDrop, draggedKind, droppedAsset, dropFile, endAssetDrag, isMediaDrag, useAssetDrag } from '../assetDrop';
import { planStageDrop, type DropKind, type DropPlan } from '../model/drop';
import { Composition } from '../../compositions/Composition';
import type { LayerVisibility } from '../../engine/contracts';
import { FrameContext, type FrameContextValue } from '../../engine/FrameContext';
import { getFormat } from '../../engine/formats';
import type { Project } from '../../engine/schema';
import { PlatformOverlay } from '../../overlays/platform/PlatformOverlay';
import { Button } from '../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { clearDeviceOverlayGroup, useTimeline } from '../actions';
import { assetUrl } from '../api';
import { useElementSize } from '../hooks';
import { getState, setState, useEditor, useProject } from '../store';
import { ErrorBoundary } from '../ui/panel';
import { setView, useView, type PlatformChoice } from '../view';
import { StageOverlays } from './Overlays';

const PAD = 12;
const ALL_LAYERS: LayerVisibility = { background: true, phone: true, bubbles: true };

const CHECKER: CSSProperties = {
  backgroundColor: '#1d1f24',
  backgroundImage:
    'linear-gradient(45deg, #26292f 25%, transparent 25%), linear-gradient(-45deg, #26292f 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #26292f 75%), linear-gradient(-45deg, transparent 75%, #26292f 75%)',
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0',
};

/** While "Align plate" is previewing, the stage plays the proposed plate start. */
function usePreviewProject(): Project {
  const project = useProject();
  const trim = useView((s) => s.trimPreview);
  return useMemo(() => {
    if (!trim) return project;
    return {
      ...project,
      beats: project.beats.map((b) => (b.id === trim.beatId && b.type === 'scene' ? { ...b, plateTrimInFrame: trim.trim } : b)),
    };
  }, [project, trim]);
}

export function Stage() {
  const project = usePreviewProject();
  const timeline = useTimeline();
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const formatId = useEditor((s) => s.format);
  const locale = useEditor((s) => s.locale);
  const platform = useView((s) => s.platformUi);
  const showSafe = useEditor((s) => s.overlays.safeArea);
  const format = getFormat(formatId);

  const viewportRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(viewportRef);
  const scale = Math.max(0.02, Math.min((size.width - PAD * 2) / format.width, (size.height - PAD * 2) / format.height));

  const ctx = useMemo<FrameContextValue>(
    () => ({
      project,
      timeline,
      frame,
      fps: project.fps,
      format,
      locale,
      mode: 'preview',
      playing,
      layers: ALL_LAYERS,
      assetUrl,
      showPlaceholderLabels: false,
    }),
    [project, timeline, frame, format, locale, playing],
  );

  const w = Math.round(format.width * scale);
  const h = Math.round(format.height * scale);
  const platformShown = formatId === '9x16' && platform !== 'none' ? platform : null;
  const progress = timeline.durationFrames > 1 ? frame / (timeline.durationFrames - 1) : 0;

  // ---------- dropping bin assets and Finder files ----------
  const stageRef = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState<{ plan: DropPlan; side: 'left' | 'right' } | null>(null);
  const draggingAsset = useAssetDrag((s) => s.dragging);
  useEffect(() => {
    if (!draggingAsset) setDrop((d) => (d ? null : d));
  }, [draggingAsset]);
  const sideOf = (clientX: number): 'left' | 'right' => {
    const box = stageRef.current?.getBoundingClientRect();
    return box && clientX > box.left + box.width / 2 ? 'right' : 'left';
  };
  const planFor = (kind: DropKind, side: 'left' | 'right') => {
    const s = getState();
    return s.project ? planStageDrop(s.project, s.frame, kind, side) : null;
  };
  const stageDropHandlers = {
    onDragOver: (e: ReactDragEvent<HTMLDivElement>) => {
      if (!isMediaDrag(e.dataTransfer)) return;
      e.preventDefault();
      const side = sideOf(e.clientX);
      const plan = planFor(draggedKind(e.dataTransfer), side);
      if (!plan) return;
      e.dataTransfer.dropEffect = plan.action === 'none' ? 'none' : 'copy';
      setDrop((d) => (d && d.side === side && d.plan.label === plan.label && d.plan.action === plan.action ? d : { plan, side }));
    },
    onDragLeave: (e: ReactDragEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
    },
    onDrop: (e: ReactDragEvent<HTMLDivElement>) => {
      if (!isMediaDrag(e.dataTransfer)) return;
      e.preventDefault();
      setDrop(null);
      const side = sideOf(e.clientX);
      const asset = droppedAsset(e.dataTransfer);
      endAssetDrag();
      if (asset) {
        const plan = planFor(asset.kind, side);
        if (plan) applyDrop(plan, asset);
        return;
      }
      const file = e.dataTransfer.files[0];
      if (file) void dropFile(file, (kind) => planFor(kind, side) ?? { action: 'none', label: '' });
    },
  };

  return (
    <div
      ref={viewportRef}
      data-testid="stage-viewport"
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
      onPointerDown={(e) => {
        const onEmpty = e.target === e.currentTarget || e.target === stageRef.current;
        if (onEmpty && e.button === 0 && !e.shiftKey) clearDeviceOverlayGroup();
      }}
      {...stageDropHandlers}
    >
      {size.width > 0 && (
        <div
          ref={stageRef}
          data-testid="stage"
          className="relative m-auto shrink-0 shadow-[0_0_0_1px_#2a2e36,0_12px_40px_rgba(0,0,0,0.45)] select-none"
          style={{ ...CHECKER, width: w, height: h }}
        >
          <ErrorBoundary label="Preview" resetKey={`${project.id}:${formatId}:${locale}`}>
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: format.width,
                height: format.height,
                transform: `scale(${w / format.width})`,
                transformOrigin: '0 0',
                pointerEvents: 'none',
                overflow: 'hidden',
              }}
            >
              <FrameContext.Provider value={ctx}>
                <Composition />
              </FrameContext.Provider>
            </div>
          </ErrorBoundary>
          {platformShown && <PlatformOverlay platform={platformShown} showSafeZone={showSafe} progress={progress} />}
          {!platformShown && formatId === '9x16' && <GhostPlatform platform={platform === 'none' ? 'reels' : platform} progress={progress} />}
          <StageOverlays scale={w / format.width} format={format} hideSafeArea={!!platformShown} />
          {drop && <DropOverlay plan={drop.plan} side={drop.side} />}
        </div>
      )}
      <GuidesMenu />
    </div>
  );
}

/** Dashed target over the stage while media is dragged in, naming exactly what the drop will do. */
function DropOverlay({ plan, side }: { plan: DropPlan; side: 'left' | 'right' }) {
  const ok = plan.action !== 'none';
  const half = plan.action === 'avatar';
  return (
    <div className="pointer-events-none absolute inset-0 z-30" data-testid="stage-drop-overlay" data-action={plan.action}>
      <div
        className={cn(
          'absolute top-0 bottom-0 flex items-center justify-center border-2 border-dashed',
          ok ? 'border-selection bg-selection/15' : 'border-muted-foreground/60 bg-background/40',
          half ? (side === 'left' ? 'left-0 w-1/2' : 'right-0 w-1/2') : 'inset-x-0',
        )}
      >
        <span className={cn('mx-3 rounded-md px-3 py-1.5 text-center text-[13px] font-medium shadow-lg', ok ? 'bg-selection text-background' : 'bg-background/90 text-muted-foreground')}>
          {plan.label}
        </span>
      </div>
    </div>
  );
}

/** While anything is dragged on a 9:16 stage, the platform's buttons and caption zone fade in as a ghost. */
function GhostPlatform({ platform, progress }: { platform: Exclude<PlatformChoice, 'none'>; progress: number }) {
  const dragging = useView((s) => s.stageDrag !== null);
  return (
    <div className="pointer-events-none absolute inset-0 transition-opacity duration-150" style={{ opacity: dragging ? 1 : 0 }} data-testid="ghost-platform">
      {dragging && <PlatformOverlay platform={platform} opacity={0.3} progress={progress} />}
    </div>
  );
}

function GuidesMenu() {
  const overlays = useEditor((s) => s.overlays);
  const formatId = useEditor((s) => s.format);
  const platform = useView((s) => s.platformUi);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="absolute top-2 right-2 text-muted-foreground" data-testid="guides">
          <LayersIcon data-icon="inline-start" />
          Guides
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuCheckboxItem
          checked={overlays.safeArea}
          onCheckedChange={(v) => setState({ overlays: { ...overlays, safeArea: v === true } })}
        >
          Safe area
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={overlays.characterZones}
          onCheckedChange={(v) => setState({ overlays: { ...overlays, characterZones: v === true } })}
        >
          Character zones
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Platform UI{formatId === '9x16' ? '' : ' (9:16 only)'}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={platform} onValueChange={(v) => setView({ platformUi: v as PlatformChoice })}>
          <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="reels" disabled={formatId !== '9x16'}>
            Reels
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="tiktok" disabled={formatId !== '9x16'}>
            TikTok
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
