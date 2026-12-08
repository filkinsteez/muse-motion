import { PauseIcon, PlayIcon, PlusIcon, ScissorsIcon, ZoomInIcon } from 'lucide-react';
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
import type { PhoneBeat, PhonePunchIn, Project, SceneBeat } from '../../engine/schema';
import { resolvePunchInForFormat } from '../../compositions/device/motion';
import { formatTimecode, getAsset, resolveLines, type ResolvedLine } from '../../engine/timeline';
import { cn } from '../../lib/utils';
import { MotionTracks, useMotionTracks } from '../../motion-ui';
import { seek, select, setPlaying, togglePlay, update, useTimeline } from '../actions';
import { useElementSize } from '../hooks';
import { beatConversationId, beatName, conversationDisplays, type ConversationDisplay } from '../model/beats';
import { effectiveTiming, findLine, setTiming } from '../model/edit';
import { buildEditLayout, fitPpf, rulerStep, seqToX, xToSeq, type EditBeat, type EditLayout } from '../model/editTime';
import { seekToLine } from '../navigation';
import { getState, setState, useEditor, useProject } from '../store';
import { BEAT_COLORS, C, SPEAKER_COLORS } from '../theme';
import { Input } from '../../components/ui/input';
import { parseFrames } from '../ui/fields';
import { IconButton, Tip } from '../ui/panel';
import { useView } from '../view';
import { applyDrop, draggedKind, droppedAsset, dropFile, endAssetDrag, isMediaDrag, useAssetDrag } from '../assetDrop';
import { planBeatDrop } from '../model/drop';
import { trackPointerDrag } from '../ui/pointerDrag';
import { addBeat, deleteBeatById, duplicateBeatById, moveBeat, setBeatEnabled, splitAtPlayhead, splitPoint } from './beatOps';

const PAD = 12;
const RULER_H = 22;
const BEAT_TOP = RULER_H + 4;
const BEAT_H = 40;
const MOTION_ROW = 13;
const MOTION_GAP = 2;
const LANE_H = 18;
const LANE_GAP = 3;
const PUNCH_H = 14;

let gestureSeq = 0;

export function Timeline() {
  const project = useProject();
  const timeline = useTimeline();
  const locale = useEditor((s) => s.locale);
  const selection = useEditor((s) => s.selection);
  const zoom = useEditor((s) => s.timelineZoom);

  const scrollRef = useRef<HTMLDivElement>(null);
  const { width: viewW } = useElementSize(scrollRef);
  const [frozenPpf, setFrozenPpf] = useState<number | null>(null);
  const fit = fitPpf(project, timeline, viewW, PAD);
  const ppf = frozenPpf ?? fit * zoom;
  const layout = useMemo(() => buildEditLayout(project, timeline, { ppf, pad: PAD }), [project, timeline, ppf]);

  const motionBeats = layout.beats.filter((eb) => eb.resolved && eb.beat.type === 'scene' && getAsset(project, eb.beat.plate)?.kind === 'video');
  const motionH = motionBeats.length ? 2 * (MOTION_ROW + MOTION_GAP) : 0;
  // Scenes draw character motion and phones draw their entrance and punch in on the same row under the beats.
  const phoneBeats = layout.beats.filter((eb): eb is EditBeat & { beat: PhoneBeat } => !!eb.resolved && eb.beat.type === 'phone');
  const rowH =
    motionH ||
    (phoneBeats.some((eb) => eb.beat.punchIn || (eb.beat.entrance.direction !== 'none' && eb.beat.entrance.durationFrames > 0))
      ? PUNCH_H + 4
      : 0);
  const lanesTop = BEAT_TOP + BEAT_H + 6 + (rowH ? rowH + 4 : 0);

  const displays = useMemo(() => conversationDisplays(project), [project]);
  const cues = useMemo(
    () =>
      displays
        .filter((d) => layout.beats.find((b) => b.beat.id === d.beat.id)?.resolved)
        .map((d) => ({ display: d, lines: resolveLines(project, d.conversationId, locale, d.offset, d.beat.durationFrames) })),
    [displays, project, locale, layout],
  );
  const laneCount = Math.max(1, ...cues.map((c) => c.lines.length));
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
    const beatId = getState().selection.beatId;
    if (!beatId) return;
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      deleteBeatById(beatId);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateBeatById(beatId);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar" data-testid="timeline">
      <TransportBar zoomed={zoom !== 1} />
      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-auto outline-none"
        tabIndex={0}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
      >
        {viewW > 0 && (
          <div
            style={{ position: 'relative', width: layout.width, height: contentH, minHeight: '100%', minWidth: '100%' }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) select({ lineId: undefined, punchIn: undefined, entrance: undefined });
            }}
          >
            <Ruler layout={layout} fps={project.fps} />
            {layout.beats.map((eb) => (
              <BeatBlock
                key={eb.beat.id}
                eb={eb}
                layout={layout}
                selected={eb.beat.id === selection.beatId}
                onReorder={setReorder}
                onFreeze={setFrozenPpf}
              />
            ))}
            {motionBeats.map((eb) => (
              <MotionLane key={eb.beat.id} eb={eb as EditBeat & { beat: SceneBeat }} ppf={layout.ppf} top={BEAT_TOP + BEAT_H + 6} />
            ))}
            {rowH > 0 &&
              phoneBeats.map((eb) => (
                <PhoneTrack
                  key={eb.beat.id}
                  eb={eb}
                  ppf={layout.ppf}
                  top={BEAT_TOP + BEAT_H + 6 + Math.max(0, (rowH - PUNCH_H) / 2)}
                  selected={eb.beat.id === selection.beatId}
                  entranceSelected={eb.beat.id === selection.beatId && !!selection.entrance}
                  punchInSelected={eb.beat.id === selection.beatId && !!selection.punchIn}
                />
              ))}
            {cues.map(({ display, lines }) => {
              const eb = layout.beats.find((b) => b.beat.id === display.beat.id);
              if (!eb) return null;
              return lines.map((line) => (
                <CueBar
                  key={`${display.beat.id}:${display.stateIndex ?? 's'}:${line.id}`}
                  project={project}
                  display={display}
                  eb={eb}
                  line={line}
                  ppf={layout.ppf}
                  top={lanesTop + line.index * (LANE_H + LANE_GAP)}
                  locale={locale}
                  selected={line.id === selection.lineId && display.conversationId === selection.conversationId}
                />
              ));
            })}
            {reorder && (
              <div
                className="pointer-events-none absolute z-[6] w-[3px] rounded-sm bg-selection"
                style={{ left: reorder.x - 1, top: BEAT_TOP - 4, height: BEAT_H + 8 }}
              />
            )}
            <Playhead layout={layout} scrollRef={scrollRef} />
          </div>
        )}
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

// ---------- beats ----------

function BeatBlock({
  eb,
  layout,
  selected,
  onReorder,
  onFreeze,
}: {
  eb: EditBeat;
  layout: EditLayout;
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
        select({ beatId: beat.id, ...(conv ? { conversationId: conv } : {}), lineId: undefined, punchIn: undefined, entrance: undefined });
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
            top: BEAT_TOP,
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

// ---------- motion ----------

function MotionLane({ eb, ppf, top }: { eb: EditBeat & { beat: SceneBeat }; ppf: number; top: number }) {
  const project = useProject();
  const projectKey = useEditor((s) => s.projectKey);
  const locale = useEditor((s) => s.locale);
  const snap = useView((s) => (s.snapPreview?.beatId === eb.beat.id ? s.snapPreview : null));
  const trim = useView((s) => (s.trimPreview?.beatId === eb.beat.id ? s.trimPreview.trim : null));
  const beat = eb.beat;
  const motion = useMotionTracks(projectKey ?? undefined, beat.id, { key: project.revision });
  const rb = eb.resolved;
  if (!motion.data || !rb) return null;
  const ids = motion.data.participants ?? Object.keys(motion.data.tracks);
  const lines = resolveLines(project, beat.conversation, locale, beat.conversationStart ?? 0, beat.durationFrames);
  return (
    <div className="absolute" style={{ left: eb.left, top }} title="Character motion: ▼ marks a reaction" data-testid={`motion-${beat.id}`}>
      <MotionTracks
        motion={motion.data}
        beatDuration={beat.durationFrames}
        pxPerFrame={ppf}
        trimIn={trim ?? beat.plateTrimInFrame ?? 0}
        rowHeight={MOTION_ROW}
        rowGap={MOTION_GAP}
        participants={ids.map((id) => {
          const index = Math.max(0, project.participants.findIndex((p) => p.id === id));
          return { id, color: SPEAKER_COLORS[index % SPEAKER_COLORS.length], label: project.participants[index]?.displayName };
        })}
        cues={lines.map((l) => ({ lineId: l.id, speaker: l.speaker.id, inFrame: l.inFrame, typing: l.typing }))}
        proposals={snap?.cues}
        onOnsetClick={(_, beatFrame) => {
          setPlaying(false);
          seek(rb.start + Math.max(0, Math.min(beat.durationFrames - 1, beatFrame)));
        }}
      />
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

// ---------- phone: entrance and punch in ----------

function PhoneTrack({
  eb,
  ppf,
  top,
  selected,
  entranceSelected,
  punchInSelected,
}: {
  eb: EditBeat & { beat: PhoneBeat };
  ppf: number;
  top: number;
  selected: boolean;
  entranceSelected: boolean;
  punchInSelected: boolean;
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
  ppf,
  top,
  locale,
  selected,
}: {
  project: Project;
  display: ConversationDisplay;
  eb: EditBeat;
  line: ResolvedLine;
  ppf: number;
  top: number;
  locale: string;
  selected: boolean;
}) {
  const dur = eb.beat.durationFrames;
  const start = Math.max(0, Math.min(dur, line.inFrame));
  const end = Math.max(start, Math.min(dur, line.outFrame));
  const outside = line.inFrame >= dur;
  const left = eb.left + (outside ? dur : start) * ppf;
  const width = outside ? 6 : Math.max(6, (end - start) * ppf);
  const speakerIndex = Math.max(0, project.participants.findIndex((p) => p.id === line.speaker.id));
  const color = SPEAKER_COLORS[speakerIndex % SPEAKER_COLORS.length];
  const base = findLine(project, display.conversationId, line.id);
  const overridden = base ? effectiveTiming(project, locale, base).overridden : false;

  const begin = (e: ReactPointerEvent<HTMLDivElement>, mode: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const s = getState();
    const p = s.project;
    const raw = p ? findLine(p, display.conversationId, line.id) : undefined;
    if (!p || !raw) return;
    setPlaying(false);
    select({ beatId: eb.beat.id, conversationId: display.conversationId, lineId: line.id, punchIn: undefined, entrance: undefined });
    const t0 = effectiveTiming(p, s.locale, raw);
    const maxRel = dur - display.offset;
    const len = t0.outFrame !== undefined ? t0.outFrame - t0.inFrame : undefined;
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
        let outFrame = t0.outFrame !== undefined ? t0.outFrame + shift : undefined;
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

  return (
    <div
      data-testid={`cue-${line.id}`}
      title={`${line.speaker.displayName}: ${line.text}`}
      onPointerDown={(e) => begin(e, 'move')}
      className={cn('absolute cursor-grab truncate rounded px-1.5 text-[10.5px] text-[#eef1f6] select-none hover:brightness-125', selected ? 'z-[3]' : 'z-[2]')}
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
      {overridden && <span className="mr-1 text-warning">●</span>}
      <span className="font-semibold">{line.speaker.displayName}</span>
      <span className="opacity-80"> {line.text}</span>
      {!outside && (
        <>
          <div className="absolute top-0 bottom-0 -left-px z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'in')} />
          <div className="absolute top-0 right-0 bottom-0 z-[2] w-1.5 cursor-ew-resize hover:bg-white/35" onPointerDown={(e) => begin(e, 'out')} />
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
