import { PauseIcon, PlayIcon, PlusIcon, ScissorsIcon, SmartphoneIcon, ZoomInIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject, type WheelEvent } from 'react';
import { Button } from '../../components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '../../components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import type { BeatTransition, DeviceOverlay, Phone3DKeyframePose, PhoneBeat, PhonePunchIn, Project } from '../../engine/schema';
import { resolvePunchInForFormat } from '../../compositions/device/motion';
import { finishSwatchHex } from '../../compositions/device3d/specs';
import { resolveTransitionZoomMagnitude, type TransitionPhase } from '../../compositions/transitions/lensWarp';
import { formatTimecode, resolveLines, type ResolvedLine } from '../../engine/timeline';
import { cn } from '../../lib/utils';
import { seek, select, setPlaying, toggleLineSelection, togglePlay, update, useTimeline } from '../actions';
import { useElementSize } from '../hooks';
import { beatConversationId, beatName, conversationDisplays, type ConversationDisplay } from '../model/beats';
import { effectiveTiming, findLine, setTiming } from '../model/edit';
import { buildEditLayout, fitPpf, rulerStep, seqToX, xToSeq, type EditBeat, type EditLayout } from '../model/editTime';
import { findMuseChatThread, museChatCueVisual, resolveMuseChatTiming, type ResolvedMuseChatTiming } from '../model/museChatCue';
import {
  hasActiveBeatTransition,
  isTransitionActive,
  transitionPillDurations,
  transitionPillLabel,
  transitionPreviewBeatFrame,
} from '../model/transitions';
import { seekToLine } from '../navigation';
import { getState, setState, useEditor, useProject } from '../store';
import { BEAT_COLORS, C, DEVICE_OVERLAY_COLORS, SPEAKER_COLORS } from '../theme';
import { Input } from '../../components/ui/input';
import { parseFrames } from '../ui/fields';
import { IconButton, Tip } from '../ui/panel';
import { setView } from '../view';
import { applyDrop, draggedKind, droppedAsset, dropFile, endAssetDrag, isMediaDrag, useAssetDrag } from '../assetDrop';
import { planBeatDrop } from '../model/drop';
import { trackPointerDrag } from '../ui/pointerDrag';
import { addBeat, deleteBeatById, duplicateBeatById, moveBeat, setBeatEnabled, splitAtPlayhead, splitPoint } from './beatOps';
import {
  addDeviceOverlayAtPlayhead,
  addFocusSwapPairAtPlayhead,
  addSideBySidePairAtPlayhead,
  deleteBeatPoseById,
  deleteDeviceOverlayById,
  deletePoseById,
  deviceOverlayName,
  duplicateDeviceOverlayById,
  isSwapPose,
  packDeviceOverlayLanes,
  setDeviceOverlayEnabled,
} from './deviceOverlayOps';

const PAD = 12;
const RULER_H = 22;
const DEVICE_H = 34;
const BEAT_H = 40;
const LANE_H = 18;
const LANE_GAP = 3;
const PUNCH_H = 14;
const TRACK_HEADER_W = 86;

let gestureSeq = 0;
let transitionFocusSeq = 0;

export function Timeline() {
  const project = useProject();
  const timeline = useTimeline();
  const locale = useEditor((s) => s.locale);
  const selection = useEditor((s) => s.selection);
  const selectedLineIds = useEditor((s) => s.selectedLineIds);
  const zoom = useEditor((s) => s.timelineZoom);

  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const { width: viewW } = useElementSize(scrollRef);
  const [frozenPpf, setFrozenPpf] = useState<number | null>(null);
  const fit = fitPpf(project, timeline, viewW, PAD);
  const ppf = frozenPpf ?? fit * zoom;
  const layout = useMemo(() => buildEditLayout(project, timeline, { ppf, pad: PAD }), [project, timeline, ppf]);

  const deviceOverlays = project.deviceOverlays ?? [];
  const packedDevices = useMemo(() => packDeviceOverlayLanes(deviceOverlays), [deviceOverlays]);
  const deviceLaneCount = packedDevices.laneCount;
  const laneMetrics = useMemo(() => {
    const lanes: {
      lane: number;
      top: number;
      clipTop: number;
      subPillTop: number;
      hasSubPills: boolean;
      height: number;
    }[] = [];
    let y = RULER_H;
    for (let lane = 0; lane < deviceLaneCount; lane++) {
      const laneOverlays = packedDevices.items
        .filter((item) => item.lane === lane && item.overlay.enabled !== false)
        .map((item) => item.overlay);
      const hasSubPills = laneOverlays.some(
        (o) =>
          o.punchIn ||
          (o.entrance.direction !== 'none' && o.entrance.durationFrames > 0) ||
          (o.poses && o.poses.length > 0),
      );
      const subRowH = hasSubPills ? PUNCH_H + 4 : 0;
      const height = DEVICE_H + 10 + (subRowH ? subRowH + 2 : 0);
      const clipTop = y + 5;
      const subPillTop = clipTop + DEVICE_H + 3 + Math.max(0, (subRowH - PUNCH_H) / 2);
      lanes.push({ lane, top: y, clipTop, subPillTop, hasSubPills, height });
      y += height;
    }
    return { lanes, totalHeight: y - RULER_H, bottom: y };
  }, [deviceLaneCount, packedDevices]);
  const deviceTrackBottom = laneMetrics.bottom;

  // Phone entrance/punch-in/pose pills and beat edge transition pills share one compact sub-pill rail under the beats.
  const beatTop = deviceTrackBottom + 5;
  const phoneBeats = layout.beats.filter((eb): eb is EditBeat & { beat: PhoneBeat } => !!eb.resolved && eb.beat.type === 'phone');
  const transitionBeats = layout.beats.filter((eb) => !!eb.resolved && hasActiveBeatTransition(eb.beat));
  const hasSubPills =
    phoneBeats.some(
      (eb) =>
        eb.beat.punchIn ||
        (eb.beat.entrance.direction !== 'none' && eb.beat.entrance.durationFrames > 0) ||
        (eb.beat.poses && eb.beat.poses.length > 0),
    ) || transitionBeats.length > 0;
  const rowH = hasSubPills ? PUNCH_H + 4 : 0;
  const subPillTop = beatTop + BEAT_H + 5 + Math.max(0, (rowH - PUNCH_H) / 2);
  const beatsTrackH = BEAT_H + 10 + (rowH ? rowH + 4 : 0);
  const beatsTrackBottom = deviceTrackBottom + beatsTrackH;
  const lanesTop = beatsTrackBottom + 5;

  const displays = useMemo(() => conversationDisplays(project), [project]);
  const cues = useMemo(
    () =>
      displays
        .filter((d) => layout.beats.find((b) => b.beat.id === d.beat.id)?.resolved)
        .map((d) => {
          const lines = resolveLines(project, d.conversationId, locale, d.offset, d.beat.durationFrames);
          const thread = findMuseChatThread(d.beat, d.conversationId, d.stateIndex);
          const museChat =
            d.beat.type === 'phone' && thread
              ? resolveMuseChatTiming(project, d.beat, thread.state, locale)
              : null;
          return { display: d, lines, museChat };
        }),
    [displays, project, locale, layout],
  );
  const laneCount = Math.max(1, ...cues.map((c) => c.lines.length));
  const cuesTrackH = laneCount * (LANE_H + LANE_GAP) + 13;
  const contentH = lanesTop + laneCount * (LANE_H + LANE_GAP) + 8;

  const [reorder, setReorder] = useState<{ x: number } | null>(null);

  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frame = xToSeq(layout, e.clientX - rect.left + el.scrollLeft) ?? 0;
    const next = Math.max(1, Math.min(40, zoom * Math.exp(-e.deltaY * 0.01)));
    setState({ timelineZoom: next });
    requestAnimationFrame(() => {
      const nextLayout = buildEditLayout(project, timeline, { ppf: fit * next, pad: PAD });
      el.scrollLeft = seqToX(nextLayout, frame) - (e.clientX - rect.left);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const sel = getState().selection;
    if (sel.deviceOverlayId) {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        if (sel.poseId) deletePoseById(sel.deviceOverlayId, sel.poseId);
        else deleteDeviceOverlayById(sel.deviceOverlayId);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicateDeviceOverlayById(sel.deviceOverlayId);
      }
      return;
    }
    const beatId = sel.beatId;
    if (!beatId) return;
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      if (sel.poseId) deleteBeatPoseById(beatId, sel.poseId);
      else deleteBeatById(beatId);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateBeatById(beatId);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar" data-testid="timeline">
      <TransportBar zoomed={zoom !== 1} />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Fixed left NLE track headers (vertically synced with timeline body) */}
        <div
          ref={headerRef}
          className="shrink-0 overflow-hidden border-r border-border bg-sidebar select-none"
          style={{ width: TRACK_HEADER_W }}
          data-testid="timeline-track-headers"
        >
          <div style={{ height: contentH, minHeight: '100%' }}>
            <div className="sticky top-0 z-[4] border-b border-border bg-sidebar" style={{ height: RULER_H }} />
            {laneMetrics.lanes.map((laneInfo) => (
              <div
                key={`dev-hdr-${laneInfo.lane}`}
                className="flex flex-col justify-center gap-1 border-b border-white/[0.06] px-2"
                style={{ height: laneInfo.height }}
                data-testid={laneInfo.lane === 0 ? 'device-track-header' : `device-track-header-${laneInfo.lane}`}
              >
                <div className="flex items-center gap-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                  <SmartphoneIcon className="size-2.5 shrink-0 opacity-75" />
                  <span>{deviceLaneCount === 1 ? 'Device' : `Device ${laneInfo.lane + 1}`}</span>
                </div>
                {laneInfo.lane === 0 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        data-testid="add-device-overlay"
                        title="Add 3D device overlay or dual-phone preset at playhead"
                        className="inline-flex h-[18px] w-fit cursor-pointer items-center gap-0.5 rounded border border-[#2f8ea8]/55 bg-[#163847]/75 px-1.5 text-[10px] font-medium whitespace-nowrap text-[#c8f0ff] transition-colors hover:border-[#2f8ea8] hover:bg-[#1b4658] hover:text-white"
                      >
                        <PlusIcon className="size-2.5 shrink-0" />
                        <span>Device</span>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem data-testid="add-device-single" onSelect={() => addDeviceOverlayAtPlayhead()}>
                        Single phone
                      </DropdownMenuItem>
                      <DropdownMenuItem data-testid="add-device-side-by-side" onSelect={() => addSideBySidePairAtPlayhead()}>
                        Side-by-Side pair
                      </DropdownMenuItem>
                      <DropdownMenuItem data-testid="add-device-focus-swap" onSelect={() => addFocusSwapPairAtPlayhead()}>
                        Focus Swap (A → B)
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            ))}
            <div
              className="flex items-start border-b border-white/[0.06] px-2 pt-2.5"
              style={{ height: beatsTrackH }}
            >
              <span className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Beats</span>
            </div>
            <div className="flex items-start px-2 pt-2" style={{ height: cuesTrackH }}>
              <span className="text-[10px] font-semibold tracking-wide text-muted-foreground/70 uppercase">Cues</span>
            </div>
          </div>
        </div>

        {/* Horizontally & vertically scrollable timeline tracks */}
        <div
          ref={scrollRef}
          className="relative min-h-0 flex-1 overflow-auto outline-none"
          tabIndex={0}
          onWheel={onWheel}
          onKeyDown={onKeyDown}
          onScroll={(e) => {
            if (headerRef.current) headerRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
        >
          {viewW > 0 && (
            <div
              style={{ position: 'relative', width: layout.width, height: contentH, minHeight: '100%', minWidth: '100%' }}
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) select({ lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
              }}
            >
              <Ruler layout={layout} fps={project.fps} />

              {/* Track lane hairlines */}
              {laneMetrics.lanes.map((laneInfo) => (
                <div
                  key={`dev-lane-${laneInfo.lane}`}
                  aria-hidden
                  className="pointer-events-none absolute right-0 left-0 border-b border-white/[0.06]"
                  style={{ top: laneInfo.top, height: laneInfo.height }}
                  data-testid={laneInfo.lane === 0 ? 'device-track-lane' : `device-track-lane-${laneInfo.lane}`}
                />
              ))}
              <div
                aria-hidden
                className="pointer-events-none absolute right-0 left-0 border-b border-white/[0.06]"
                style={{ top: deviceTrackBottom, height: beatsTrackH }}
              />

              {/* Device overlay clips (auto-packed into lanes when overlapping) */}
              {packedDevices.items.map(({ overlay, lane }) => {
                const laneInfo = laneMetrics.lanes[lane] ?? laneMetrics.lanes[0]!;
                return (
                  <DeviceOverlayBlock
                    key={overlay.id}
                    overlay={overlay}
                    layout={layout}
                    top={laneInfo.clipTop}
                    selected={overlay.id === selection.deviceOverlayId}
                    onFreeze={setFrozenPpf}
                  />
                );
              })}
              {packedDevices.items.map(({ overlay, lane }) => {
                if (overlay.enabled === false) return null;
                const laneInfo = laneMetrics.lanes[lane] ?? laneMetrics.lanes[0]!;
                if (!laneInfo.hasSubPills) return null;
                return (
                  <DeviceOverlaySubTrack
                    key={`ov-sub:${overlay.id}`}
                    overlay={overlay}
                    layout={layout}
                    top={laneInfo.subPillTop}
                    selected={overlay.id === selection.deviceOverlayId}
                    entranceSelected={overlay.id === selection.deviceOverlayId && !!selection.entrance}
                    punchInSelected={overlay.id === selection.deviceOverlayId && !!selection.punchIn}
                    selectedPoseId={overlay.id === selection.deviceOverlayId ? selection.poseId : undefined}
                  />
                );
              })}

              {/* Base Beats */}
              {layout.beats.map((eb) => (
                <BeatBlock
                  key={eb.beat.id}
                  eb={eb}
                  layout={layout}
                  top={beatTop}
                  selected={eb.beat.id === selection.beatId}
                  onReorder={setReorder}
                  onFreeze={setFrozenPpf}
                />
              ))}
              {rowH > 0 &&
                phoneBeats.map((eb) => (
                  <PhoneTrack
                    key={eb.beat.id}
                    eb={eb}
                    ppf={layout.ppf}
                    top={subPillTop}
                    selected={eb.beat.id === selection.beatId}
                    entranceSelected={eb.beat.id === selection.beatId && !!selection.entrance}
                    punchInSelected={eb.beat.id === selection.beatId && !!selection.punchIn}
                    selectedPoseId={eb.beat.id === selection.beatId ? selection.poseId : undefined}
                  />
                ))}
              {rowH > 0 &&
                transitionBeats.map((eb) => (
                  <TransitionTrack
                    key={`tr:${eb.beat.id}`}
                    eb={eb}
                    ppf={layout.ppf}
                    fps={project.fps}
                    top={subPillTop}
                    selected={eb.beat.id === selection.beatId}
                  />
                ))}
              {cues.map(({ display, lines, museChat }) => {
                const eb = layout.beats.find((b) => b.beat.id === display.beat.id);
                if (!eb) return null;
                return lines.map((line) => (
                  <CueBar
                    key={`${display.beat.id}:${display.stateIndex ?? 's'}:${line.id}`}
                    project={project}
                    display={display}
                    eb={eb}
                    line={line}
                    museChat={museChat}
                    ppf={layout.ppf}
                    top={lanesTop + line.index * (LANE_H + LANE_GAP)}
                    locale={locale}
                    selected={
                      display.conversationId === selection.conversationId &&
                      (selectedLineIds.length > 0 ? selectedLineIds.includes(line.id) : line.id === selection.lineId)
                    }
                  />
                ));
              })}
              {reorder && (
                <div
                  className="pointer-events-none absolute z-[6] w-[3px] rounded-sm bg-selection"
                  style={{ left: reorder.x - 1, top: beatTop - 4, height: BEAT_H + 8 }}
                />
              )}
              <Playhead layout={layout} scrollRef={scrollRef} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- transport ----------

function TransportBar({ zoomed }: { zoomed: boolean }) {
  const project = useProject();
  const timeline = useTimeline();
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const [editing, setEditing] = useState(false);
  const fps = project.fps;

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2" data-testid="transport">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" data-testid="add-beat">
            <PlusIcon data-icon="inline-start" />
            Beat
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => addBeat('phone')}>Phone</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => addBeat('scene')}>Scene</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => addBeat('card')}>Card</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton label="Split at playhead" shortcut="⌘K" disabled={!splitPoint(project, frame)} onClick={() => splitAtPlayhead()} data-testid="split-at-playhead">
        <ScissorsIcon />
      </IconButton>
      <div className="flex-1" />
      <IconButton label={playing ? 'Pause' : 'Play'} shortcut="Space" variant="default" size="icon" onClick={togglePlay} data-testid="play">
        {playing ? <PauseIcon /> : <PlayIcon />}
      </IconButton>
      <div className="ml-2 flex items-center gap-1 font-mono text-[13px] tabular-nums" data-testid="timecode">
        {editing ? (
          <TimecodeInput frame={frame} fps={fps} max={Math.max(0, timeline.durationFrames - 1)} onDone={() => setEditing(false)} />
        ) : (
          <Tip label="Click to type a time, e.g. 4.5s or 108">
            <button type="button" className="rounded px-1 hover:bg-muted" onClick={() => setEditing(true)}>
              {formatTimecode(frame, fps)}
            </button>
          </Tip>
        )}
        <span className="text-muted-foreground">/ {formatTimecode(timeline.durationFrames, fps)}</span>
      </div>
      <div className="flex flex-1 justify-end">
        {zoomed && (
          <Tip label="Fit the timeline · ⌘-scroll to zoom">
            <Button variant="ghost" size="sm" onClick={() => setState({ timelineZoom: 1 })}>
              Fit
            </Button>
          </Tip>
        )}
      </div>
    </div>
  );
}

function TimecodeInput({ frame, fps, max, onDone }: { frame: number; fps: number; max: number; onDone: () => void }) {
  const [text, setText] = useState(formatTimecode(frame, fps));
  const commit = () => {
    const f = parseFrames(text.trim().replace(/\s*f$/i, ''), fps);
    if (f !== null) {
      setPlaying(false);
      seek(Math.max(0, Math.min(max, f)));
    }
    onDone();
  };
  return (
    <Input
      autoFocus
      aria-label="Go to"
      data-testid="frame-input"
      className="h-6 w-[92px] px-1.5 font-mono text-[13px]"
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') onDone();
      }}
    />
  );
}

// ---------- ruler ----------

function Ruler({ layout, fps }: { layout: EditLayout; fps: number }) {
  const { major, minor } = rulerStep(fps, layout.ppf);
  const ticks: { x: number; major: boolean; label?: string }[] = [];
  for (const eb of layout.beats) {
    const rb = eb.resolved;
    if (!rb) continue;
    for (let f = Math.ceil(rb.start / minor) * minor; f < rb.end; f += minor) {
      const isMajor = f % major === 0;
      ticks.push({ x: eb.left + (f - rb.start) * layout.ppf, major: isMajor, label: isMajor ? (f % fps === 0 ? `${f / fps}s` : `${f}f`) : undefined });
    }
  }
  if (layout.durationFrames > layout.beatsEndFrame) {
    for (let f = Math.ceil(layout.beatsEndFrame / minor) * minor; f < layout.durationFrames; f += minor) {
      const isMajor = f % major === 0;
      ticks.push({
        x: layout.beatsEndX + (f - layout.beatsEndFrame) * layout.ppf,
        major: isMajor,
        label: isMajor ? (f % fps === 0 ? `${f / fps}s` : `${f}f`) : undefined,
      });
    }
  }

  const scrubAt = (clientX: number, el: HTMLElement) => {
    const f = xToSeq(layout, clientX - el.getBoundingClientRect().left);
    if (f !== null) seek(f);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setPlaying(false);
    const el = e.currentTarget;
    scrubAt(e.clientX, el);
    trackPointerDrag(el, e.pointerId, { onMove: (ev) => scrubAt(ev.clientX, el) });
  };

  return (
    <div
      data-testid="ruler"
      onPointerDown={onPointerDown}
      className="sticky top-0 z-[4] cursor-ew-resize border-b bg-sidebar select-none"
      style={{ height: RULER_H, width: layout.width }}
    >
      {ticks.map((t, i) => (
        <div key={i} className="absolute bottom-0 w-px" style={{ left: t.x, height: t.major ? 8 : 4, background: t.major ? '#4a505b' : '#30353e' }}>
          {t.label && <span className="absolute bottom-[7px] left-[3px] font-mono text-[10px] whitespace-nowrap text-muted-foreground/70">{t.label}</span>}
        </div>
      ))}
    </div>
  );
}

// ---------- device overlays ----------

function DeviceOverlayBlock({
  overlay,
  layout,
  top,
  selected,
  onFreeze,
}: {
  overlay: DeviceOverlay;
  layout: EditLayout;
  top: number;
  selected: boolean;
  onFreeze: (ppf: number | null) => void;
}) {
  const fps = useEditor((s) => s.project?.fps ?? 24);
  const enabled = overlay.enabled !== false;
  const start = Math.max(0, Math.round(overlay.startFrame));
  const dur = Math.max(1, Math.round(overlay.durationFrames));
  const left = seqToX(layout, start);
  const right = seqToX(layout, start + dur);
  const width = Math.max(10, right - left);
  const colors = DEVICE_OVERLAY_COLORS;
  const swatchHex = overlay.device.kind === 'webgl3d' ? finishSwatchHex(overlay.device.finish) : null;

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget;
    const ppf = layout.ppf;
    const startX = e.clientX;
    const start0 = start;
    const dur0 = dur;
    const end0 = start0 + dur0;
    const key = `device-overlay-${mode}:${overlay.id}:${++gestureSeq}`;
    let moved = false;
    onFreeze(ppf);

    trackPointerDrag(el, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - startX) < 3) return;
        moved = true;
        setPlaying(false);
        const df = Math.round((ev.clientX - startX) / ppf);
        let nextStart = start0;
        let nextDur = dur0;
        if (mode === 'move') {
          nextStart = Math.max(0, start0 + df);
        } else if (mode === 'in') {
          nextStart = Math.max(0, Math.min(end0 - 1, start0 + df));
          nextDur = end0 - nextStart;
        } else {
          nextDur = Math.max(1, dur0 + df);
        }

        update(
          (d) => {
            const o = d.deviceOverlays?.find((x) => x.id === overlay.id);
            if (!o) return;
            o.startFrame = nextStart;
            o.durationFrames = nextDur;
          },
          { key, select: { deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined } },
        );

        // Keep canvas WYSIWYG: if playhead is outside the dragged clip's span, seek cleanly to a visible frame.
        const curFrame = getState().frame;
        if (curFrame < nextStart || curFrame >= nextStart + nextDur) {
          const settle =
            overlay.entrance.direction === 'none'
              ? 0
              : Math.min(nextDur - 1, overlay.entrance.startFrame + overlay.entrance.durationFrames);
          const target = mode === 'out' ? nextStart + nextDur - 1 : nextStart + settle;
          seek(Math.max(nextStart, Math.min(nextStart + nextDur - 1, target)));
        }
      },
      onEnd: (how, ev) => {
        onFreeze(null);
        if (moved || how !== 'up' || !ev) return;
        select({ deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
        if (mode === 'move') {
          const rel = Math.floor((ev.clientX - el.getBoundingClientRect().left) / ppf);
          setPlaying(false);
          seek(start0 + Math.max(0, Math.min(dur0 - 1, rel)));
        }
      },
    });
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-testid={`device-overlay-${overlay.id}`}
          data-selected={selected || undefined}
          onPointerDown={(e) => begin(e, 'move')}
          title={`${deviceOverlayName(overlay)}${enabled ? ` · ${(dur / fps).toFixed(1)}s (f${start}–f${start + dur})` : ' · off'}`}
          className="absolute cursor-grab overflow-hidden rounded-md select-none hover:brightness-110"
          style={{
            left,
            top,
            width: Math.max(10, width - 1),
            height: DEVICE_H,
            background: enabled
              ? colors.fill
              : `repeating-linear-gradient(135deg, ${colors.fill} 0 5px, rgba(0,0,0,0.35) 5px 10px)`,
            border: `1px solid ${selected ? C.accent : colors.border}`,
            boxShadow: selected ? `0 0 0 2px ${C.accentSoft}` : undefined,
            opacity: enabled ? 1 : 0.55,
            color: colors.text,
            zIndex: selected ? 3 : 2,
          }}
        >
          <div className="flex items-center gap-1.5 px-1.5 pt-0.5">
            {swatchHex && (
              <span
                aria-hidden
                data-testid={`device-swatch-${overlay.id}`}
                className="size-2 shrink-0 rounded-full ring-1 ring-white/35"
                style={{ background: swatchHex }}
              />
            )}
            <span className="truncate text-[10.5px] leading-[14px] font-semibold">{deviceOverlayName(overlay)}</span>
          </div>
          <div className="px-1.5 font-mono text-[9.5px] leading-[12px] tabular-nums opacity-75">
            {(dur / fps).toFixed(1)}s
          </div>
          {enabled &&
            overlay.screen
              .filter((s) => s.atFrame > 0 && s.atFrame < dur)
              .map((s, i) => (
                <div
                  key={i}
                  className="absolute bottom-0 h-2.5 w-0.5 bg-white/70"
                  style={{ left: s.atFrame * layout.ppf }}
                  title={`Screen ${i + 2} cuts in`}
                />
              ))}
          <div
            data-testid={`device-overlay-${overlay.id}-in`}
            className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
            onPointerDown={(e) => begin(e, 'in')}
            title="Drag left edge to adjust start frame"
          />
          <div
            data-testid={`device-overlay-${overlay.id}-out`}
            className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
            onPointerDown={(e) => begin(e, 'out')}
            title="Drag right edge to change duration"
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => setDeviceOverlayEnabled(overlay.id, !enabled)}>
          {enabled ? 'Disable' : 'Enable'}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => duplicateDeviceOverlayById(overlay.id)}>
          Duplicate
          <ContextMenuShortcut>⌘D</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={() => deleteDeviceOverlayById(overlay.id)}>
          Delete
          <ContextMenuShortcut>⌫</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function DeviceOverlaySubTrack({
  overlay,
  layout,
  top,
  selected,
  entranceSelected,
  punchInSelected,
  selectedPoseId,
}: {
  overlay: DeviceOverlay;
  layout: EditLayout;
  top: number;
  selected: boolean;
  entranceSelected: boolean;
  punchInSelected: boolean;
  selectedPoseId?: string;
}) {
  const dur = Math.max(1, overlay.durationFrames);
  const { entrance } = overlay;
  const inStart = Math.min(dur, entrance.startFrame);
  const inLen = Math.min(dur - inStart, entrance.durationFrames);
  const leftBase = seqToX(layout, Math.max(0, Math.round(overlay.startFrame)));
  return (
    <>
      {entrance.direction !== 'none' && inLen > 0 && (
        <DeviceOverlayEntranceBar
          overlay={overlay}
          leftBase={leftBase}
          ppf={layout.ppf}
          top={top}
          selected={selected}
          active={entranceSelected}
        />
      )}
      {overlay.punchIn && (
        <DeviceOverlayPunchInBar
          overlay={overlay}
          punchIn={overlay.punchIn}
          leftBase={leftBase}
          ppf={layout.ppf}
          top={top}
          selected={selected}
          active={punchInSelected}
        />
      )}
      {(overlay.poses ?? []).map((pose) => (
        <PoseBar
          key={pose.id}
          target={{ kind: 'overlay', overlay, leftBase }}
          pose={pose}
          ppf={layout.ppf}
          top={top}
          selected={selected}
          active={selectedPoseId === pose.id}
        />
      ))}
    </>
  );
}

type PoseBarTarget =
  | { kind: 'overlay'; overlay: DeviceOverlay; leftBase: number }
  | { kind: 'beat'; eb: EditBeat & { beat: PhoneBeat } };

function PoseBar({
  target,
  pose,
  ppf,
  top,
  selected,
  active,
}: {
  target: PoseBarTarget;
  pose: Phone3DKeyframePose;
  ppf: number;
  top: number;
  selected: boolean;
  active: boolean;
}) {
  let ownerId: string;
  let dur: number;
  let leftBase: number;
  let clipStart: number | undefined;
  let selectPatch: {
    deviceOverlayId?: string;
    beatId?: string;
    poseId: string;
    lineId: undefined;
    punchIn: undefined;
    entrance: undefined;
  };
  switch (target.kind) {
    case 'overlay':
      ownerId = target.overlay.id;
      dur = Math.max(1, target.overlay.durationFrames);
      leftBase = target.leftBase;
      clipStart = target.overlay.startFrame;
      selectPatch = {
        deviceOverlayId: target.overlay.id,
        poseId: pose.id,
        lineId: undefined,
        punchIn: undefined,
        entrance: undefined,
      };
      break;
    case 'beat':
      ownerId = target.eb.beat.id;
      dur = Math.max(1, target.eb.beat.durationFrames);
      leftBase = target.eb.left;
      clipStart = target.eb.resolved?.start;
      selectPatch = {
        beatId: target.eb.beat.id,
        poseId: pose.id,
        lineId: undefined,
        punchIn: undefined,
        entrance: undefined,
      };
      break;
    default: {
      const unhandled: never = target;
      throw new Error(`Unknown pose bar target: ${String(unhandled)}`);
    }
  }

  const findPoseInProject = (p: Project | null): Phone3DKeyframePose | undefined => {
    if (!p) return undefined;
    switch (target.kind) {
      case 'overlay':
        return p.deviceOverlays?.find((o) => o.id === target.overlay.id)?.poses?.find((x) => x.id === pose.id);
      case 'beat':
        return p.beats
          .find((b): b is PhoneBeat => b.id === target.eb.beat.id && b.type === 'phone')
          ?.poses?.find((x) => x.id === pose.id);
      default: {
        const unhandled: never = target;
        throw new Error(`Unknown pose bar target: ${String(unhandled)}`);
      }
    }
  };

  const start = Math.max(0, Math.min(dur - 1, pose.startFrame));
  const isPoint = pose.durationFrames <= 0;
  const len = isPoint ? 0 : Math.max(1, Math.min(dur - start, pose.durationFrames));
  const width = isPoint ? 0 : Math.max(18, len * ppf);
  const swap = isSwapPose(pose);
  const label = swap ? 'Swap' : 'Pose';
  const customName = pose.id && !/^pose-[a-z0-9]{8}$/.test(pose.id) ? ` “${pose.id}”` : '';

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const p0 = findPoseInProject(getState().project);
    if (!p0) return;
    setPlaying(false);
    select(selectPatch);
    const end0 = p0.startFrame + p0.durationFrames;
    const key = `pose:${ownerId}:${pose.id}:${++gestureSeq}`;
    const sx = e.clientX;
    let moved = false;

    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        moved = true;
        const df = Math.round((ev.clientX - sx) / ppf);
        let startFrame = p0.startFrame;
        let durationFrames = p0.durationFrames;
        if (mode === 'move') {
          startFrame = Math.max(0, Math.min(dur - Math.max(1, p0.durationFrames), p0.startFrame + df));
        } else if (mode === 'in') {
          startFrame = Math.max(0, Math.min(end0 - 1, p0.startFrame + df));
          durationFrames = Math.max(0, end0 - startFrame);
        } else {
          durationFrames = Math.max(1, Math.min(dur - p0.startFrame, p0.durationFrames + df));
        }
        update(
          (d) => {
            const live = findPoseInProject(d);
            if (!live) return;
            live.startFrame = startFrame;
            live.durationFrames = durationFrames;
          },
          { key, select: selectPatch },
        );
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        select(selectPatch);
        if (clipStart !== undefined) {
          const targetRel =
            target.kind === 'overlay' && swap
              ? Math.min(dur - 1, p0.startFrame + Math.round(p0.durationFrames * 0.5))
              : Math.min(dur - 1, p0.startFrame + p0.durationFrames);
          seek(clipStart + targetRel);
        }
      },
    });
  };

  const border = active
    ? '1px solid rgba(255,255,255,0.95)'
    : selected
      ? '1px solid rgba(139,213,255,0.72)'
      : '1px solid rgba(139,213,255,0.34)';
  const bg = active
    ? 'rgba(56,189,248,0.34)'
    : swap
      ? 'linear-gradient(90deg, rgba(56,189,248,0.20), rgba(122,162,255,0.22))'
      : 'rgba(139,213,255,0.14)';

  if (isPoint) {
    return (
      <div
        data-testid={`pose-${ownerId}-${pose.id}`}
        data-selected={active || undefined}
        title={`${label}${customName} at f${pose.startFrame}: click to inspect, drag to move`}
        onPointerDown={(e) => begin(e, 'move')}
        className={cn(
          'absolute flex cursor-grab items-center select-none hover:brightness-125',
          active || selected ? 'z-[3]' : 'z-[2]',
        )}
        style={{ left: leftBase + start * ppf - 1, top, height: PUNCH_H }}
      >
        <span className="h-full w-0.5 rounded-full bg-[#38bdf8]" />
        <span
          className="ml-0.5 rounded-sm px-1 text-[9px] leading-[12px] font-medium whitespace-nowrap text-[#e0f2fe]"
          style={{ background: bg, border }}
        >
          {label}
        </span>
      </div>
    );
  }

  return (
    <div
      data-testid={`pose-${ownerId}-${pose.id}`}
      data-selected={active || undefined}
      title={`${label}${customName} (f${pose.startFrame}–f${pose.startFrame + pose.durationFrames}): click to edit, drag to move or resize`}
      onPointerDown={(e) => begin(e, 'move')}
      className={cn(
        'absolute flex cursor-grab items-center justify-center overflow-hidden rounded-sm px-1 text-[9px] font-medium whitespace-nowrap text-[#e0f2fe] select-none hover:brightness-125',
        active || selected ? 'z-[3]' : 'z-[2]',
      )}
      style={{ left: leftBase + start * ppf, top, width, height: PUNCH_H, background: bg, border }}
    >
      {width >= 26 ? label : null}
      <div
        className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
        onPointerDown={(e) => begin(e, 'in')}
        data-testid={`pose-${ownerId}-${pose.id}-in`}
      />
      <div
        className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
        onPointerDown={(e) => begin(e, 'out')}
        data-testid={`pose-${ownerId}-${pose.id}-out`}
      />
    </div>
  );
}

function DeviceOverlayEntranceBar({
  overlay,
  leftBase,
  ppf,
  top,
  selected,
  active,
}: {
  overlay: DeviceOverlay;
  leftBase: number;
  ppf: number;
  top: number;
  selected: boolean;
  active: boolean;
}) {
  const dur = Math.max(1, overlay.durationFrames);
  const { entrance } = overlay;
  const start = Math.max(0, Math.min(dur - 1, entrance.startFrame));
  const len = Math.max(1, Math.min(dur - start, entrance.durationFrames));
  const width = Math.max(10, len * ppf);

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const t0 = getState().project?.deviceOverlays?.find((o) => o.id === overlay.id)?.entrance;
    if (!t0) return;
    setPlaying(false);
    select({ deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: true });
    const end0 = t0.startFrame + t0.durationFrames;
    const key = `entrance:${overlay.id}:${++gestureSeq}`;
    const sx = e.clientX;
    let moved = false;
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        moved = true;
        const df = Math.round((ev.clientX - sx) / ppf);
        let startFrame = t0.startFrame;
        let durationFrames = t0.durationFrames;
        if (mode === 'move') startFrame = Math.max(0, Math.min(dur - Math.max(1, t0.durationFrames), t0.startFrame + df));
        else if (mode === 'in') {
          startFrame = Math.max(0, Math.min(end0 - 1, t0.startFrame + df));
          durationFrames = end0 - startFrame;
        } else durationFrames = Math.max(1, Math.min(dur - t0.startFrame, t0.durationFrames + df));
        update(
          (d) => {
            const o = d.deviceOverlays?.find((x) => x.id === overlay.id);
            if (!o) return;
            o.entrance.startFrame = startFrame;
            o.entrance.durationFrames = durationFrames;
          },
          { key, select: { deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: true } },
        );
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        select({ deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: true });
        seek(overlay.startFrame + Math.min(dur - 1, t0.startFrame + Math.max(2, Math.round(t0.durationFrames * 0.35))));
      },
    });
  };

  const border = active ? '1px solid rgba(255,255,255,0.95)' : selected ? '1px solid rgba(255,255,255,0.28)' : '1px solid rgba(255,255,255,0.12)';
  const background = active
    ? 'rgba(122,162,255,0.28)'
    : 'linear-gradient(90deg, rgba(255,255,255,0.03), rgba(255,255,255,0.14))';

  return (
    <div
      data-testid={`entrance-${overlay.id}`}
      data-selected={active || undefined}
      title="Device entrance: click to edit, drag to move, drag edges to resize"
      onPointerDown={(e) => begin(e, 'move')}
      className={cn(
        'absolute flex cursor-grab items-center overflow-hidden rounded-sm pl-1 text-[9px] font-medium select-none hover:brightness-125',
        active ? 'z-[3] text-white' : 'z-[2] text-white/65',
      )}
      style={{ left: leftBase + start * ppf, top, width, height: PUNCH_H, background, border }}
    >
      {width >= 16 ? 'In' : null}
      <div
        className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
        onPointerDown={(e) => begin(e, 'in')}
        data-testid={`entrance-${overlay.id}-in`}
      />
      <div
        className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
        onPointerDown={(e) => begin(e, 'out')}
        data-testid={`entrance-${overlay.id}-out`}
      />
    </div>
  );
}

function DeviceOverlayPunchInBar({
  overlay,
  punchIn,
  leftBase,
  ppf,
  top,
  selected,
  active,
}: {
  overlay: DeviceOverlay;
  punchIn: PhonePunchIn;
  leftBase: number;
  ppf: number;
  top: number;
  selected: boolean;
  active: boolean;
}) {
  const formatId = useEditor((s) => s.format);
  const dur = Math.max(1, overlay.durationFrames);
  const punchMode = punchIn.mode ?? (punchIn.durationFrames === 0 ? 'cut' : 'zoom');
  const isPointCut = punchMode === 'cut' || punchMode === 'match';
  const start = Math.max(0, Math.min(dur - 1, punchIn.startFrame));
  const len = Math.max(1, Math.min(dur - start, punchIn.durationFrames));
  const width = Math.max(10, len * ppf);
  const zoom = `${Math.round(resolvePunchInForFormat(punchIn, formatId).scale * 100)}%`;

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const t0 = getState().project?.deviceOverlays?.find((o) => o.id === overlay.id)?.punchIn;
    if (!t0) return;
    setPlaying(false);
    select({ deviceOverlayId: overlay.id, lineId: undefined, punchIn: true, entrance: undefined });
    const end0 = t0.startFrame + t0.durationFrames;
    const key = `punch-in:${overlay.id}:${++gestureSeq}`;
    const sx = e.clientX;
    let moved = false;
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        moved = true;
        const df = Math.round((ev.clientX - sx) / ppf);
        let startFrame = t0.startFrame;
        let durationFrames = t0.durationFrames;
        if (mode === 'move') startFrame = Math.max(0, Math.min(dur - Math.max(1, t0.durationFrames), t0.startFrame + df));
        else if (mode === 'in') {
          startFrame = Math.max(0, Math.min(end0 - 1, t0.startFrame + df));
          durationFrames = end0 - startFrame;
        } else durationFrames = Math.max(1, Math.min(dur - t0.startFrame, t0.durationFrames + df));
        update(
          (d) => {
            const o = d.deviceOverlays?.find((x) => x.id === overlay.id);
            if (!o?.punchIn) return;
            o.punchIn.startFrame = startFrame;
            o.punchIn.durationFrames = durationFrames;
          },
          { key, select: { deviceOverlayId: overlay.id, lineId: undefined, punchIn: true, entrance: undefined } },
        );
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        select({ deviceOverlayId: overlay.id, lineId: undefined, punchIn: true, entrance: undefined });
        seek(overlay.startFrame + t0.startFrame);
      },
    });
  };

  const border = `1px solid ${active ? 'rgba(255,255,255,0.95)' : selected ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.28)'}`;
  const bg = active ? 'rgba(122,162,255,0.28)' : punchMode === 'match' ? 'rgba(122,162,255,0.14)' : 'rgba(255,255,255,0.08)';

  if (isPointCut) {
    const isMatch = punchMode === 'match';
    const rampPx = isMatch ? Math.min(start, punchIn.rampFrames ?? 6) * ppf : 0;
    const easePx = isMatch ? Math.min(dur - start, punchIn.easeFrames ?? 10) * ppf : 0;
    return (
      <>
        {isMatch && active && rampPx + easePx > 2 && (
          <div
            className="pointer-events-none absolute z-[2] rounded-sm"
            style={{
              left: leftBase + start * ppf - rampPx,
              top: top + 2,
              width: rampPx + easePx,
              height: PUNCH_H - 4,
              background: 'linear-gradient(90deg, rgba(122,162,255,0.08), rgba(122,162,255,0.38) 40%, rgba(122,162,255,0.08))',
            }}
          />
        )}
        <div
          data-testid={`punch-in-${overlay.id}`}
          data-mode={punchMode}
          data-selected={active || undefined}
          title={isMatch ? `Match-velocity cut to ${zoom}: drag to move the cut` : `Cuts to ${zoom} here: drag to move the cut`}
          onPointerDown={(e) => begin(e, 'move')}
          className={cn('absolute flex cursor-grab items-center select-none hover:brightness-125', active || selected ? 'z-[3]' : 'z-[2]')}
          style={{ left: leftBase + start * ppf - 1, top, height: PUNCH_H }}
        >
          <span className={cn('h-full w-0.5 rounded-full', isMatch ? 'bg-[#7aa2ff]' : 'bg-white/80')} />
          <span
            className="ml-0.5 rounded-sm px-1 text-[9.5px] leading-[12px] font-medium whitespace-nowrap text-[#e4e7ee]"
            style={{ background: bg, border }}
          >
            {isMatch ? `Match · ${zoom}` : `Cut · ${zoom}`}
          </span>
        </div>
      </>
    );
  }

  return (
    <div
      data-testid={`punch-in-${overlay.id}`}
      data-mode="zoom"
      data-selected={active || undefined}
      title={`Zooms to ${zoom}: drag to move, drag an end to change when it starts or how long it takes`}
      onPointerDown={(e) => begin(e, 'move')}
      className={cn(
        'absolute flex cursor-grab items-center justify-center overflow-hidden rounded-sm px-1 text-[9.5px] font-medium whitespace-nowrap text-[#e4e7ee] select-none hover:brightness-125',
        active || selected ? 'z-[3]' : 'z-[2]',
      )}
      style={{ left: leftBase + start * ppf, top, width, height: PUNCH_H, background: bg, border }}
    >
      {width >= 84 ? `Zoom · ${zoom}` : width >= 40 ? zoom : <ZoomInIcon className="size-2.5 shrink-0" aria-label={`Zoom ${zoom}`} />}
      <div className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'in')} data-testid={`punch-in-${overlay.id}-in`} />
      <div className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'out')} data-testid={`punch-in-${overlay.id}-out`} />
    </div>
  );
}

// ---------- beats ----------

function BeatBlock({
  eb,
  layout,
  top,
  selected,
  onReorder,
  onFreeze,
}: {
  eb: EditBeat;
  layout: EditLayout;
  top: number;
  selected: boolean;
  onReorder: (r: { x: number } | null) => void;
  onFreeze: (ppf: number | null) => void;
}) {
  const { beat } = eb;
  const enabled = !!eb.resolved;
  const colors = BEAT_COLORS[beat.type];
  const [dropLabel, setDropLabel] = useState<string | null>(null);
  const draggingAsset = useAssetDrag((s) => s.dragging);
  useEffect(() => {
    if (!draggingAsset) setDropLabel(null);
  }, [draggingAsset]);
  const fps = useEditor((s) => s.project?.fps ?? 24);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const container = el.parentElement;
    if (!container) return;
    const startX = e.clientX;
    let dragging = false;
    let insertAt = eb.index;
    trackPointerDrag(el, e.pointerId, {
      onMove: (ev) => {
        if (!dragging && Math.abs(ev.clientX - startX) < 6) return;
        dragging = true;
        const cx = ev.clientX - container.getBoundingClientRect().left;
        const hit = layout.beats.find((b) => cx < b.left + b.width / 2);
        insertAt = hit ? hit.index : layout.beats.length;
        const last = layout.beats[layout.beats.length - 1];
        onReorder({ x: hit ? hit.left : last.left + last.width });
      },
      onEnd: (how, ev) => {
        onReorder(null);
        if (how !== 'up' || !ev) return;
        if (dragging) {
          moveBeat(beat.id, insertAt > eb.index ? insertAt - 1 : insertAt);
          return;
        }
        const conv = beatConversationId(beat);
        select({ beatId: beat.id, ...(conv ? { conversationId: conv } : {}), lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
        if (eb.resolved) {
          const rel = Math.floor((ev.clientX - el.getBoundingClientRect().left) / layout.ppf);
          setPlaying(false);
          seek(eb.resolved.start + Math.max(0, Math.min(beat.durationFrames - 1, rel)));
        }
      },
    });
  };

  const onEdgeDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const d0 = beat.durationFrames;
    const ppf = layout.ppf;
    const key = `duration:${beat.id}:${++gestureSeq}`;
    onFreeze(ppf);
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        const next = Math.max(1, d0 + Math.round((ev.clientX - startX) / ppf));
        update(
          (d) => {
            const b = d.beats.find((x) => x.id === beat.id);
            if (b) b.durationFrames = next;
          },
          { key, select: { beatId: beat.id } },
        );
      },
      onEnd: () => onFreeze(null),
    });
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-testid={`beat-${beat.id}`}
          data-drop={dropLabel ?? undefined}
          onPointerDown={onPointerDown}
          onDragOver={(e) => {
            if (!isMediaDrag(e.dataTransfer)) return;
            const plan = planBeatDrop(beat, draggedKind(e.dataTransfer));
            if (plan.action === 'none') return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            if (dropLabel !== plan.label) setDropLabel(plan.label);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropLabel(null);
          }}
          onDrop={(e) => {
            if (!isMediaDrag(e.dataTransfer)) return;
            e.preventDefault();
            e.stopPropagation();
            setDropLabel(null);
            const asset = droppedAsset(e.dataTransfer);
            endAssetDrag();
            if (asset) applyDrop(planBeatDrop(beat, asset.kind), asset);
            else if (e.dataTransfer.files[0]) void dropFile(e.dataTransfer.files[0], (kind) => planBeatDrop(beat, kind));
          }}
          title={`${beatName(beat)}${enabled ? ` · ${(beat.durationFrames / fps).toFixed(1)}s` : ' · off'}`}
          className="absolute cursor-pointer overflow-hidden rounded-md select-none hover:brightness-110"
          style={{
            left: eb.left,
            top,
            width: Math.max(2, eb.width - 1),
            height: BEAT_H,
            background: enabled ? colors.fill : `repeating-linear-gradient(135deg, ${colors.fill} 0 5px, rgba(0,0,0,0.3) 5px 10px)`,
            border: `1px solid ${selected ? C.accent : colors.border}`,
            boxShadow: selected ? `0 0 0 2px ${C.accentSoft}` : undefined,
            opacity: enabled ? 1 : 0.55,
            color: colors.text,
            zIndex: selected ? 2 : 1,
          }}
        >
          {dropLabel && (
            <div className="pointer-events-none absolute inset-0 z-[3] flex items-center justify-center rounded-md bg-selection/30 ring-2 ring-selection ring-inset">
              <span className="truncate rounded bg-selection px-1.5 py-px text-[10px] font-semibold text-background">{dropLabel}</span>
            </div>
          )}
          {enabled && (
            <>
              <div className="truncate px-1.5 pt-1 text-[11px] font-semibold">{beatName(beat)}</div>
              <div className="px-1.5 font-mono text-[10px] opacity-70">{(beat.durationFrames / fps).toFixed(1)}s</div>
              {beat.type === 'phone' &&
                beat.screen
                  .filter((s) => s.atFrame > 0)
                  .map((s, i) => (
                    <div key={i} className="absolute bottom-0 h-3 w-0.5 bg-white/70" style={{ left: s.atFrame * layout.ppf }} title={`Screen ${i + 2} cuts in`} />
                  ))}
              <div
                className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
                onPointerDown={onEdgeDown}
                title="Drag to change the duration"
              />
            </>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <SplitMenuItem beatId={beat.id} />
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => setBeatEnabled(beat.id, !enabled)}>{enabled ? 'Disable' : 'Enable'}</ContextMenuItem>
        <ContextMenuItem onSelect={() => duplicateBeatById(beat.id)}>
          Duplicate
          <ContextMenuShortcut>⌘D</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" onSelect={() => deleteBeatById(beat.id)}>
          Delete
          <ContextMenuShortcut>⌫</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

// ---------- beat edge transitions ----------

function TransitionTrack({
  eb,
  ppf,
  fps,
  top,
  selected,
}: {
  eb: EditBeat;
  ppf: number;
  fps: number;
  top: number;
  selected: boolean;
}) {
  const { beat } = eb;
  const { inFrames, outFrames } = transitionPillDurations(beat);
  return (
    <>
      {isTransitionActive(beat.inTransition) && inFrames > 0 && (
        <TransitionPill
          eb={eb}
          phase="in"
          transition={beat.inTransition}
          frames={inFrames}
          ppf={ppf}
          fps={fps}
          top={top}
          selected={selected}
        />
      )}
      {isTransitionActive(beat.outTransition) && outFrames > 0 && (
        <TransitionPill
          eb={eb}
          phase="out"
          transition={beat.outTransition}
          frames={outFrames}
          ppf={ppf}
          fps={fps}
          top={top}
          selected={selected}
        />
      )}
    </>
  );
}

function TransitionPill({
  eb,
  phase,
  transition,
  frames,
  ppf,
  fps,
  top,
  selected,
}: {
  eb: EditBeat;
  phase: TransitionPhase;
  transition: BeatTransition;
  frames: number;
  ppf: number;
  fps: number;
  top: number;
  selected: boolean;
}) {
  if (transition.kind === 'none') return null;

  const { beat } = eb;
  const maxWidth = Math.max(2, eb.width - 1);
  const width = Math.max(10, Math.min(maxWidth, frames * ppf));
  let left: number;
  switch (phase) {
    case 'in':
      left = eb.left;
      break;
    case 'out':
      left = eb.left + Math.max(0, maxWidth - width);
      break;
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }

  const label = transitionPillLabel(transition.kind, phase, width);
  const zoomMag = resolveTransitionZoomMagnitude(transition, phase).toFixed(2);
  const durSec = (transition.durationFrames / fps).toFixed(2);
  let kindName: string;
  switch (transition.kind) {
    case 'lens-warp':
      kindName = 'Lens warp';
      break;
    case 'velocity':
      kindName = 'Velocity';
      break;
    default: {
      const unhandled: never = transition.kind;
      throw new Error(`Unknown transition kind: ${String(unhandled)}`);
    }
  }
  const dirName = transition.direction === 'in' ? 'Dive in' : 'Pull out';
  const title = `${kindName} ${phase} · ${dirName} · ${durSec}s · ${zoomMag}× (click to preview)`;

  const isWarp = transition.kind === 'lens-warp';
  const background = isWarp
    ? phase === 'in'
      ? 'linear-gradient(90deg, rgba(167,139,250,0.34), rgba(122,162,255,0.14))'
      : 'linear-gradient(90deg, rgba(122,162,255,0.14), rgba(167,139,250,0.34))'
    : phase === 'in'
      ? 'linear-gradient(90deg, rgba(122,162,255,0.28), rgba(122,162,255,0.09))'
      : 'linear-gradient(90deg, rgba(122,162,255,0.09), rgba(122,162,255,0.28))';
  const border = isWarp
    ? `1px solid ${selected ? 'rgba(196,181,253,0.85)' : 'rgba(167,139,250,0.45)'}`
    : `1px solid ${selected ? 'rgba(147,180,255,0.85)' : 'rgba(122,162,255,0.42)'}`;

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    const conv = beatConversationId(beat);
    select({
      beatId: beat.id,
      ...(conv ? { conversationId: conv } : {}),
      lineId: undefined,
      punchIn: undefined,
      entrance: undefined,
      poseId: undefined,
    });
    setView({ transitionFocus: { beatId: beat.id, seq: ++transitionFocusSeq } });
    if (eb.resolved) {
      const beatDur = eb.resolved.end - eb.resolved.start;
      const target = transitionPreviewBeatFrame(beatDur, phase, frames);
      seek(eb.resolved.start + target);
    }
  };

  return (
    <div
      data-testid={`transition-${phase}-${beat.id}`}
      data-kind={transition.kind}
      data-direction={transition.direction}
      title={title}
      onPointerDown={onPointerDown}
      className={cn(
        'absolute flex cursor-pointer items-center justify-center overflow-hidden rounded-sm px-1 text-[9px] leading-[12px] font-medium whitespace-nowrap select-none hover:brightness-125',
        selected ? 'z-[3] text-[#f5f3ff]' : 'z-[2] text-[#e4e7ee]',
      )}
      style={{ left, top, width, height: PUNCH_H, background, border }}
    >
      {label}
    </div>
  );
}

function SplitMenuItem({ beatId }: { beatId: string }) {
  const inside = useEditor((s) => (s.project ? splitPoint(s.project, s.frame)?.beatId === beatId : false));
  return (
    <ContextMenuItem disabled={!inside} onSelect={() => splitAtPlayhead(beatId)} data-testid="split-beat">
      <ScissorsIcon />
      Split at playhead
      <ContextMenuShortcut>⌘K</ContextMenuShortcut>
    </ContextMenuItem>
  );
}

// ---------- phone: entrance, punch in, and poses ----------

function PhoneTrack({
  eb,
  ppf,
  top,
  selected,
  entranceSelected,
  punchInSelected,
  selectedPoseId,
}: {
  eb: EditBeat & { beat: PhoneBeat };
  ppf: number;
  top: number;
  selected: boolean;
  entranceSelected: boolean;
  punchInSelected: boolean;
  selectedPoseId?: string;
}) {
  const { beat } = eb;
  const dur = beat.durationFrames;
  const { entrance } = beat;
  const inStart = Math.min(dur, entrance.startFrame);
  const inLen = Math.min(dur - inStart, entrance.durationFrames);
  return (
    <>
      {entrance.direction !== 'none' && inLen > 0 && (
        <EntranceBar eb={eb} ppf={ppf} top={top} selected={selected} active={entranceSelected} />
      )}
      {beat.punchIn && <PunchInBar eb={eb} punchIn={beat.punchIn} ppf={ppf} top={top} selected={selected} active={punchInSelected} />}
      {(beat.poses ?? []).map((pose) => (
        <PoseBar
          key={pose.id}
          target={{ kind: 'beat', eb }}
          pose={pose}
          ppf={ppf}
          top={top}
          selected={selected}
          active={selectedPoseId === pose.id}
        />
      ))}
    </>
  );
}

function EntranceBar({
  eb,
  ppf,
  top,
  selected,
  active,
}: {
  eb: EditBeat & { beat: PhoneBeat };
  ppf: number;
  top: number;
  selected: boolean;
  active: boolean;
}) {
  const { beat } = eb;
  const dur = beat.durationFrames;
  const { entrance } = beat;
  const start = Math.max(0, Math.min(dur - 1, entrance.startFrame));
  const len = Math.max(1, Math.min(dur - start, entrance.durationFrames));
  const width = Math.max(10, len * ppf);

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const t0 = getState().project?.beats.find((b): b is PhoneBeat => b.id === beat.id && b.type === 'phone')?.entrance;
    if (!t0) return;
    setPlaying(false);
    select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: true });
    const end0 = t0.startFrame + t0.durationFrames;
    const key = `entrance:${beat.id}:${++gestureSeq}`;
    const sx = e.clientX;
    let moved = false;
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        moved = true;
        const df = Math.round((ev.clientX - sx) / ppf);
        let startFrame = t0.startFrame;
        let durationFrames = t0.durationFrames;
        if (mode === 'move') startFrame = Math.max(0, Math.min(dur - Math.max(1, t0.durationFrames), t0.startFrame + df));
        else if (mode === 'in') {
          startFrame = Math.max(0, Math.min(end0 - 1, t0.startFrame + df));
          durationFrames = end0 - startFrame;
        } else durationFrames = Math.max(1, Math.min(dur - t0.startFrame, t0.durationFrames + df));
        update(
          (d) => {
            const b = d.beats.find((x): x is PhoneBeat => x.id === beat.id && x.type === 'phone');
            if (!b) return;
            b.entrance.startFrame = startFrame;
            b.entrance.durationFrames = durationFrames;
          },
          { key, select: { beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: true } },
        );
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: true });
        if (eb.resolved) seek(eb.resolved.start + t0.startFrame);
      },
    });
  };

  const border = active ? '1px solid rgba(255,255,255,0.95)' : selected ? '1px solid rgba(255,255,255,0.28)' : '1px solid rgba(255,255,255,0.12)';
  const background = active
    ? 'rgba(122,162,255,0.28)'
    : 'linear-gradient(90deg, rgba(255,255,255,0.03), rgba(255,255,255,0.14))';

  return (
    <div
      data-testid={`entrance-${beat.id}`}
      data-selected={active || undefined}
      title="Phone entrance: click to edit, drag to move, drag edges to resize"
      onPointerDown={(e) => begin(e, 'move')}
      className={cn(
        'absolute flex cursor-grab items-center overflow-hidden rounded-sm pl-1 text-[9px] font-medium select-none hover:brightness-125',
        active ? 'z-[3] text-white' : 'z-[2] text-white/65',
      )}
      style={{ left: eb.left + start * ppf, top, width, height: PUNCH_H, background, border }}
    >
      {width >= 16 ? 'In' : null}
      <div
        className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
        onPointerDown={(e) => begin(e, 'in')}
        data-testid={`entrance-${beat.id}-in`}
      />
      <div
        className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35"
        onPointerDown={(e) => begin(e, 'out')}
        data-testid={`entrance-${beat.id}-out`}
      />
    </div>
  );
}

function PunchInBar({
  eb,
  punchIn,
  ppf,
  top,
  selected,
  active,
}: {
  eb: EditBeat & { beat: PhoneBeat };
  punchIn: PhonePunchIn;
  ppf: number;
  top: number;
  selected: boolean;
  active: boolean;
}) {
  const formatId = useEditor((s) => s.format);
  const { beat } = eb;
  const dur = beat.durationFrames;
  const punchMode = punchIn.mode ?? (punchIn.durationFrames === 0 ? 'cut' : 'zoom');
  const isPointCut = punchMode === 'cut' || punchMode === 'match';
  const start = Math.max(0, Math.min(dur - 1, punchIn.startFrame));
  const len = Math.max(1, Math.min(dur - start, punchIn.durationFrames));
  const width = Math.max(10, len * ppf);
  const zoom = `${Math.round(resolvePunchInForFormat(punchIn, formatId).scale * 100)}%`;

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const t0 = getState().project?.beats.find((b): b is PhoneBeat => b.id === beat.id && b.type === 'phone')?.punchIn;
    if (!t0) return;
    setPlaying(false);
    select({ beatId: beat.id, lineId: undefined, punchIn: true, entrance: undefined });
    const end0 = t0.startFrame + t0.durationFrames;
    const key = `punch-in:${beat.id}:${++gestureSeq}`;
    const sx = e.clientX;
    let moved = false;
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        moved = true;
        const df = Math.round((ev.clientX - sx) / ppf);
        let startFrame = t0.startFrame;
        let durationFrames = t0.durationFrames;
        if (mode === 'move') startFrame = Math.max(0, Math.min(dur - Math.max(1, t0.durationFrames), t0.startFrame + df));
        else if (mode === 'in') {
          startFrame = Math.max(0, Math.min(end0 - 1, t0.startFrame + df));
          durationFrames = end0 - startFrame;
        } else durationFrames = Math.max(1, Math.min(dur - t0.startFrame, t0.durationFrames + df));
        update(
          (d) => {
            const b = d.beats.find((x): x is PhoneBeat => x.id === beat.id && x.type === 'phone');
            if (!b?.punchIn) return;
            b.punchIn.startFrame = startFrame;
            b.punchIn.durationFrames = durationFrames;
          },
          { key, select: { beatId: beat.id, lineId: undefined, punchIn: true, entrance: undefined } },
        );
      },
      onEnd: (how) => {
        if (moved || how !== 'up') return;
        select({ beatId: beat.id, lineId: undefined, punchIn: true, entrance: undefined });
        if (eb.resolved) seek(eb.resolved.start + t0.startFrame);
      },
    });
  };

  const border = `1px solid ${active ? 'rgba(255,255,255,0.95)' : selected ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.28)'}`;
  const bg = active ? 'rgba(122,162,255,0.28)' : punchMode === 'match' ? 'rgba(122,162,255,0.14)' : 'rgba(255,255,255,0.08)';

  if (isPointCut) {
    const isMatch = punchMode === 'match';
    const rampPx = isMatch ? Math.min(start, punchIn.rampFrames ?? 6) * ppf : 0;
    const easePx = isMatch ? Math.min(dur - start, punchIn.easeFrames ?? 10) * ppf : 0;
    return (
      <>
        {isMatch && active && rampPx + easePx > 2 && (
          <div
            className="pointer-events-none absolute z-[2] rounded-sm"
            style={{
              left: eb.left + start * ppf - rampPx,
              top: top + 2,
              width: rampPx + easePx,
              height: PUNCH_H - 4,
              background: 'linear-gradient(90deg, rgba(122,162,255,0.08), rgba(122,162,255,0.38) 40%, rgba(122,162,255,0.08))',
            }}
          />
        )}
        <div
          data-testid={`punch-in-${beat.id}`}
          data-mode={punchMode}
          data-selected={active || undefined}
          title={isMatch ? `Match-velocity cut to ${zoom}: drag to move the cut` : `Cuts to ${zoom} here: drag to move the cut`}
          onPointerDown={(e) => begin(e, 'move')}
          className={cn('absolute flex cursor-grab items-center select-none hover:brightness-125', active || selected ? 'z-[3]' : 'z-[2]')}
          style={{ left: eb.left + start * ppf - 1, top, height: PUNCH_H }}
        >
          <span className={cn('h-full w-0.5 rounded-full', isMatch ? 'bg-[#7aa2ff]' : 'bg-white/80')} />
          <span
            className="ml-0.5 rounded-sm px-1 text-[9.5px] leading-[12px] font-medium whitespace-nowrap text-[#e4e7ee]"
            style={{ background: bg, border }}
          >
            {isMatch ? `Match · ${zoom}` : `Cut · ${zoom}`}
          </span>
        </div>
      </>
    );
  }

  return (
    <div
      data-testid={`punch-in-${beat.id}`}
      data-mode="zoom"
      data-selected={active || undefined}
      title={`Zooms to ${zoom}: drag to move, drag an end to change when it starts or how long it takes`}
      onPointerDown={(e) => begin(e, 'move')}
      className={cn(
        'absolute flex cursor-grab items-center justify-center overflow-hidden rounded-sm px-1 text-[9.5px] font-medium whitespace-nowrap text-[#e4e7ee] select-none hover:brightness-125',
        active || selected ? 'z-[3]' : 'z-[2]',
      )}
      style={{ left: eb.left + start * ppf, top, width, height: PUNCH_H, background: bg, border }}
    >
      {width >= 84 ? `Zoom · ${zoom}` : width >= 40 ? zoom : <ZoomInIcon className="size-2.5 shrink-0" aria-label={`Zoom ${zoom}`} />}
      <div className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'in')} data-testid={`punch-in-${beat.id}-in`} />
      <div className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'out')} data-testid={`punch-in-${beat.id}-out`} />
    </div>
  );
}

// ---------- cues ----------

function CueBar({
  project,
  display,
  eb,
  line,
  museChat,
  ppf,
  top,
  locale,
  selected,
}: {
  project: Project;
  display: ConversationDisplay;
  eb: EditBeat;
  line: ResolvedLine;
  museChat: ResolvedMuseChatTiming | null;
  ppf: number;
  top: number;
  locale: string;
  selected: boolean;
}) {
  const dur = eb.beat.durationFrames;
  const isMuseChat = !!museChat && eb.beat.type === 'phone';
  const visual =
    museChat && eb.beat.type === 'phone'
      ? museChatCueVisual(eb.beat, museChat.timeline, line.index, museChat.offset, line.inFrame)
      : null;
  const rawStart = visual ? visual.startFrame : line.inFrame;
  const rawEnd = visual ? visual.endFrame : line.outFrame;
  const start = Math.max(0, Math.min(dur, rawStart));
  const end = Math.max(start, Math.min(dur, rawEnd));
  const outside = rawStart >= dur;
  const left = eb.left + (outside ? dur : start) * ppf;
  const width = outside ? 6 : Math.max(6, (end - start) * ppf);
  const speakerIndex = Math.max(0, project.participants.findIndex((p) => p.id === line.speaker.id));
  const color = SPEAKER_COLORS[speakerIndex % SPEAKER_COLORS.length];
  const base = findLine(project, display.conversationId, line.id);
  const overridden = base ? effectiveTiming(project, locale, base).overridden : false;

  const hasTypingSegment = !outside && visual?.typingEndFrame !== undefined && visual?.sendFrame !== undefined;
  const typingEndClamped = hasTypingSegment ? Math.max(start, Math.min(end, visual.typingEndFrame!)) : start;
  const sendClamped = hasTypingSegment ? Math.max(typingEndClamped, Math.min(end, visual.sendFrame!)) : start;
  const typingPx = hasTypingSegment ? (typingEndClamped - start) * ppf : 0;
  const sendPx = hasTypingSegment ? (sendClamped - start) * ppf : 0;
  const pausePx = Math.max(0, sendPx - typingPx);
  const showSendDivider = hasTypingSegment && visual.sendFrame! > start && visual.sendFrame! < dur;

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const s = getState();
    const p = s.project;
    const raw = p ? findLine(p, display.conversationId, line.id) : undefined;
    if (!p || !raw) return;
    setPlaying(false);
    if (mode === 'move' && e.shiftKey) {
      toggleLineSelection(eb.beat.id, line.id, display.conversationId);
      return;
    }
    select({ beatId: eb.beat.id, conversationId: display.conversationId, lineId: line.id, punchIn: undefined, entrance: undefined });
    const t0 = effectiveTiming(p, s.locale, raw);
    const maxRel = dur - display.offset;
    const len = !isMuseChat && t0.outFrame !== undefined ? t0.outFrame - t0.inFrame : undefined;
    const beat0 = p.beats.find((b) => b.id === eb.beat.id);
    const beatOffset0 = beat0?.type === 'phone' ? beat0.screenStartFrame : beat0?.type === 'scene' ? (beat0.conversationStart ?? 0) : 0;
    const canPullOffset = s.locale === p.defaultLocale && (beat0?.type === 'phone' || beat0?.type === 'scene') && beatOffset0 > 0;
    const conv0 = p.conversations.find((c) => c.id === display.conversationId);
    const otherLines0 = conv0
      ? conv0.lines.filter((l) => l.id !== line.id).map((l) => ({ id: l.id, inFrame: l.inFrame, outFrame: l.outFrame }))
      : [];
    const key = `cue:${line.id}:${++gestureSeq}`;
    const sx = e.clientX;
    let moved = false;
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        moved = true;
        const df = Math.round((ev.clientX - sx) / ppf);
        const rawIn = t0.inFrame + df;
        const shift = canPullOffset && (mode === 'move' || mode === 'in') && rawIn < 0 ? Math.min(beatOffset0, -rawIn) : 0;
        const relMax = maxRel + shift;
        let inFrame = t0.inFrame + shift;
        let outFrame = !isMuseChat && t0.outFrame !== undefined ? t0.outFrame + shift : undefined;
        if (mode === 'move') {
          inFrame = Math.max(0, Math.min(rawIn + shift, relMax - (len ?? 1)));
          if (len !== undefined) outFrame = inFrame + len;
        } else if (mode === 'in') {
          inFrame = Math.max(0, Math.min(rawIn + shift, (outFrame ?? relMax) - 1));
        } else {
          outFrame = Math.max(inFrame + 1, Math.min((t0.outFrame ?? maxRel) + df, maxRel));
        }
        update(
          (d) => {
            if (canPullOffset) {
              const b = d.beats.find((x) => x.id === eb.beat.id);
              if (b?.type === 'phone') b.screenStartFrame = beatOffset0 - shift;
              else if (b?.type === 'scene') b.conversationStart = beatOffset0 - shift;
              const conv = d.conversations.find((c) => c.id === display.conversationId);
              if (conv) {
                for (const orig of otherLines0) {
                  const target = conv.lines.find((l) => l.id === orig.id);
                  if (!target) continue;
                  target.inFrame = orig.inFrame + shift;
                  if (orig.outFrame !== undefined) target.outFrame = orig.outFrame + shift;
                }
              }
            }
            setTiming(d, getState().locale, display.conversationId, line.id, { inFrame, outFrame });
          },
          { key },
        );
      },
      onEnd: (how) => {
        if (!moved && how === 'up') seekToLine(display.conversationId, line.id, true);
      },
    });
  };

  const title =
    hasTypingSegment && visual?.typingEndFrame !== undefined && visual?.sendFrame !== undefined
      ? `${line.speaker.displayName}: ${line.text} · types ${(visual.startFrame / project.fps).toFixed(2)}s–${(visual.typingEndFrame / project.fps).toFixed(2)}s · sends ${(visual.sendFrame / project.fps).toFixed(2)}s`
      : `${line.speaker.displayName}: ${line.text}`;

  return (
    <div
      data-testid={`cue-${line.id}`}
      data-selected={selected || undefined}
      data-typed-cue={hasTypingSegment || undefined}
      data-send-frame={hasTypingSegment ? visual.sendFrame : undefined}
      title={title}
      onPointerDown={(e) => begin(e, 'move')}
      className={cn(
        'absolute cursor-grab overflow-hidden truncate rounded px-1.5 text-[10.5px] text-[#eef1f6] select-none hover:brightness-125',
        selected ? 'z-[3]' : 'z-[2]',
      )}
      style={{
        left,
        top,
        width,
        height: LANE_H,
        lineHeight: `${LANE_H - 2}px`,
        background: outside ? C.errorSoft : `${color}2e`,
        border: `1px solid ${selected ? '#ffffff' : outside ? C.error : `${color}99`}`,
        boxShadow: selected ? `0 0 0 2px ${C.accentLine}` : undefined,
      }}
    >
      {hasTypingSegment && (
        <>
          {typingPx > 0 && (
            <div
              aria-hidden
              className="pointer-events-none absolute top-0 bottom-0 left-0"
              style={{
                width: typingPx,
                background: 'repeating-linear-gradient(135deg, rgba(255,255,255,0.16) 0 3px, rgba(255,255,255,0.04) 3px 6px)',
              }}
            />
          )}
          {pausePx > 0.5 && (
            <div
              aria-hidden
              className="pointer-events-none absolute top-0 bottom-0"
              style={{
                left: typingPx,
                width: pausePx,
                background: 'rgba(255,255,255,0.1)',
              }}
            />
          )}
          {showSendDivider && (
            <div
              aria-hidden
              className="pointer-events-none absolute top-0 bottom-0 w-[1.5px]"
              style={{
                left: Math.max(0, sendPx - 0.75),
                background: 'rgba(255,255,255,0.72)',
              }}
            />
          )}
        </>
      )}
      <span className="relative z-[1]">
        {overridden && <span className="mr-1 text-warning">●</span>}
        <span className="font-semibold">{line.speaker.displayName}</span>
        <span className="opacity-80"> {line.text}</span>
      </span>
      {!outside && (
        <>
          <div className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'in')} />
          {!isMuseChat && (
            <div className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'out')} />
          )}
        </>
      )}
    </div>
  );
}

// ---------- playhead ----------

function Playhead({ layout, scrollRef }: { layout: EditLayout; scrollRef: RefObject<HTMLDivElement | null> }) {
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const x = seqToX(layout, frame);
  const w = Math.max(1, layout.ppf);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !playing) return;
    if (x < el.scrollLeft + 20 || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = Math.max(0, x - 40);
  }, [x, playing, scrollRef]);

  return (
    <div className="pointer-events-none absolute top-0 bottom-0 z-[5]" style={{ left: x, width: w }} data-testid="playhead">
      {w > 2 && <div className="absolute inset-0" style={{ background: 'rgba(255,84,104,0.12)' }} />}
      <div className="absolute top-0 bottom-0 left-0 w-px" style={{ background: C.playhead }} />
      <div
        className="sticky top-0 -ml-[5px] h-2.5 w-[11px]"
        style={{ background: C.playhead, clipPath: 'polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)' }}
      />
    </div>
  );
}
