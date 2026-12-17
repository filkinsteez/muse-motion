import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { bubbleMetrics } from '../../compositions/bubbles/metrics';
import { deviceLayout, phoneScreenRect } from '../../compositions/device/geometry';
import { phonePunchIn } from '../../compositions/device/motion';
import { computePhone3DPose, evaluateAndSortDeviceOverlays, type Phone3DPose } from '../../compositions/device3d/motion3d';
import { PHONE_3D_ASPECT } from '../../compositions/device3d/specs';
import { defaultCardTextPos, getCardPlateFit, getPhoneRest, getPlateFit } from '../../engine/defaults';
import { safeRect, type FormatSpec } from '../../engine/formats';
import { normToRect, phoneRestRect, plateRect } from '../../engine/geometry';
import type { CardBeat, Phone3DKeyframePose, PhoneBeat, PhoneRest, Project, Rect, SceneBeat } from '../../engine/schema';
import { activeDeviceOverlays, getAsset, localizedString, resolveLines, resolveParticipant } from '../../engine/timeline';
import { FONT_STACK, langAttr } from '../../styles/text';
import {
  clearDeviceOverlayGroup,
  currentResolvedBeat,
  select,
  selectedDeviceOverlayIds,
  setSelectedLines,
  toggleDeviceOverlaySelection,
  toggleLineSelection,
  update,
} from '../actions';
import { findLine, getCardHeadline, isBaseLocale, moveLines, setCardHeadline, setStringOverride, setText, stringKeys } from '../model/edit';
import { setState, useEditor, useProject } from '../store';
import { C } from '../theme';
import { deviceOverlayName, ensurePosePreviewFrame } from '../timeline/deviceOverlayOps';
import { trackPointerDrag, type DragEnd } from '../ui/pointerDrag';
import { getView, setView, useView } from '../view';
import { InlineTextEditor } from './InlineTextEditor';
import { computeBoundingRect, computeGroupMoveUpdates, resolvedBubbleRect, resolveSelectedBubbleStarts } from './multiSelect';

let gestureSeq = 0;

/** Centers (and bubble/card edges, to the safe area) within this many frame px snap (hold ⌥ to place freely). */
const SNAP_PX = 18;
const GUIDE = '#FF2D87';
const HALO = 'rgba(0,0,0,0.3)';

/** What a drag snaps: the dragged thing's visual center, plus its box when its edges should snap to the safe area. */
type Snap = { cx: number; cy: number; rect?: Rect };
type Edges = { x: number | null; y: number | null };

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const sameRect = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

type Editing = { kind: 'card'; beatId: string } | { kind: 'line'; beatId: string; conversationId: string; lineId: string };

/**
 * The phone where it's seen at `beatFrame` (3D keyframe poses and punch-in zoom included): the area that grabs it,
 * and the visual center that snaps, so a posed, punched-in, or macro phone is grabbed and centered where it shows.
 */
export function phoneView(
  project: Project,
  beat: PhoneBeat,
  format: FormatSpec,
  beatFrame: number,
): { rect: Rect; center: { cx: number; cy: number }; pose?: Phone3DPose } {
  const rest = getPhoneRest(beat, format);
  const is3d = beat.device.kind === 'webgl3d';
  if (is3d && (beat.poses?.length ?? 0) > 0) {
    const restRect = phoneRestRect(rest, PHONE_3D_ASPECT);
    const pose = computePhone3DPose({
      beat,
      frame: beatFrame,
      fps: project.fps,
      bounds: restRect,
      format,
      restRect,
    });
    const effectiveRest = {
      cx: pose.cx + pose.punchOffsetX,
      cy: pose.cy + pose.punchOffsetY,
      height: pose.height * pose.punchScale,
    };
    const baseRect = phoneRestRect(effectiveRest, PHONE_3D_ASPECT);
    return {
      rect: {
        x: baseRect.x + pose.txPx,
        y: baseRect.y + pose.tyPx,
        width: baseRect.width,
        height: baseRect.height,
      },
      center: { cx: effectiveRest.cx + pose.txPx, cy: effectiveRest.cy + pose.tyPx },
      pose,
    };
  }
  const body = is3d ? phoneRestRect(rest, PHONE_3D_ASPECT) : deviceLayout(project, beat, format).body;
  const r = is3d ? body : phoneScreenRect(project, beat, format);
  const p = phonePunchIn(beat, beatFrame, body, format.id);
  const center = { cx: rest.cx + p.offsetX, cy: rest.cy + p.offsetY };
  if (p.scale === 1) return { rect: r, center };
  return {
    rect: {
      x: rest.cx + (r.x - rest.cx) * p.scale + p.offsetX,
      y: rest.cy + (r.y - rest.cy) * p.scale + p.offsetY,
      width: r.width * p.scale,
      height: r.height * p.scale,
    },
    center,
  };
}

/** Uniform centered height scaling from a bottom-right corner drag `(dx, dy)` in frame px. */
export function scaleHeightFromCornerDrag(
  startHeight: number,
  rectWidth: number,
  rectHeight: number,
  dx: number,
  dy: number,
): number {
  const hx = Math.max(1, rectWidth / 2);
  const hy = Math.max(1, rectHeight / 2);
  const scaleFactor = 1 + (dx * hx + dy * hy) / (hx * hx + hy * hy);
  return Math.round(clamp(startHeight * scaleFactor, 100, Math.max(3200, startHeight)));
}

/** Clamps the bottom-right resize handle into the visible frame so macro off-frame phones stay grabbable. */
function clampedCornerHandle(r: Rect, W: number, H: number, handleHalf: number, px: number): { x: number; y: number } {
  const pad = handleHalf + 2 * px;
  return {
    x: clamp(r.x + r.width, pad, W - pad),
    y: clamp(r.y + r.height, pad, H - pad),
  };
}

function resolvePoseStartRest(
  beat: PhoneBeat,
  targetPose: Phone3DKeyframePose,
  format: FormatSpec,
  pose?: Phone3DPose,
): PhoneRest {
  const explicit = targetPose.layout?.[format.id];
  if (explicit) return { ...explicit };
  if (pose && pose.activePoseId === targetPose.id) {
    return { cx: Math.round(pose.cx), cy: Math.round(pose.cy), height: Math.round(pose.height) };
  }
  let inherited = { ...getPhoneRest(beat, format) };
  const prior = (beat.poses ?? [])
    .filter((p) => p.id !== targetPose.id && p.startFrame <= targetPose.startFrame)
    .sort((a, b) => a.startFrame - b.startFrame);
  for (const prev of prior) {
    if (prev.layout?.[format.id]) inherited = { ...prev.layout[format.id]! };
  }
  return inherited;
}

/**
 * Editor-only layer above the composition (never inside it). End-card text, bubbles, the phone, the plate and
 * character zones are dragged here; card text and bubbles open an inline editor on double-click. While dragging,
 * centers snap to the frame's center lines (pink guides) and the safe area shows as a ghost.
 */
export function StageOverlays({ scale, format, hideSafeArea }: { scale: number; format: FormatSpec; hideSafeArea?: boolean }) {
  const project = useProject();
  const frame = useEditor((s) => s.frame);
  const overlays = useEditor((s) => s.overlays);
  const boxes = useEditor((s) => s.bubbleBoxes);
  const selection = useEditor((s) => s.selection);
  const selectedLineIds = useEditor((s) => s.selectedLineIds);
  const locale = useEditor((s) => s.locale);
  const stageDrag = useView((s) => s.stageDrag);
  const [dragRects, setDragRects] = useState<Record<string, Rect> | null>(null);
  const [cardRect, setCardRect] = useState<Rect | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const resolved = currentResolvedBeat(project, frame);
  const beat = resolved?.beat;
  const W = format.width;
  const H = format.height;
  const px = 1 / scale;
  const stroke = 1.5 * px;
  const dash = `${6 * px} ${4 * px}`;

  // The card text is laid out by the composition; measure it so it can be grabbed and edited.
  useLayoutEffect(() => {
    const host = svgRef.current?.parentElement;
    const el = beat?.type === 'card' ? host?.querySelector(`[data-muse-card-text="${CSS.escape(beat.id)}"]`) : null;
    if (!host || !el) {
      if (cardRect) setCardRect(null);
      return;
    }
    const hb = host.getBoundingClientRect();
    const eb = el.getBoundingClientRect();
    const r = { x: (eb.left - hb.left) / scale, y: (eb.top - hb.top) / scale, width: eb.width / scale, height: eb.height / scale };
    if (!cardRect || !sameRect(cardRect, r)) setCardRect(r);
  });

  const safe = safeRect(format.id);
  const edgesRef = useRef<Edges | null>(null);
  const [edges, setEdges] = useState<Edges | null>(null);
  const showEdges = (next: Edges | null) => {
    const cur = edgesRef.current;
    if (cur === next || (cur && next && cur.x === next.x && cur.y === next.y)) return;
    edgesRef.current = next;
    setEdges(next);
  };

  /**
   * Pointer drag in frame px. With `snap`, the dragged thing's center snaps to the frame's center lines and, when it
   * passes its box, its edges snap to the safe area, whichever is nearest; ⌥ places freely and ⇧ locks to one axis.
   */
  const beginDrag = (
    e: ReactPointerEvent<SVGElement>,
    snap: Snap | null,
    onMove: (dx: number, dy: number) => void,
    onEnd?: (info: { moved: boolean; how: DragEnd }) => void,
  ) => {
    if (e.button !== 0 || e.detail > 1) return;
    e.stopPropagation();
    e.preventDefault();
    setState({ playing: false });
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    // the nearest offset that lands on a guide, with the edge it snapped to (null = the center line)
    const nearest = (options: [number, number | null][]) => options.filter(([d]) => Math.abs(d) <= SNAP_PX).sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))[0];
    trackPointerDrag(e.currentTarget, e.pointerId, {
      onMove: (ev) => {
        let dx = (ev.clientX - sx) / scale;
        let dy = (ev.clientY - sy) / scale;
        if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
        moved = true;
        let held: 'x' | 'y' | null = null;
        if (ev.shiftKey) {
          held = Math.abs(dx) > Math.abs(dy) ? 'y' : 'x';
          if (held === 'y') dy = 0;
          else dx = 0;
        }
        let snapX = false;
        let snapY = false;
        const next: Edges = { x: null, y: null };
        if (snap && !ev.altKey) {
          const r = snap.rect;
          const bx =
            held === 'x'
              ? undefined
              : nearest([
                  [W / 2 - (snap.cx + dx), null],
                  ...(r ? ([[safe.x - (r.x + dx), safe.x], [safe.x + safe.width - (r.x + r.width + dx), safe.x + safe.width]] as [number, number][]) : []),
                ]);
          if (bx) {
            dx += bx[0];
            if (bx[1] === null) snapX = true;
            else next.x = bx[1];
          }
          const by =
            held === 'y'
              ? undefined
              : nearest([
                  [H / 2 - (snap.cy + dy), null],
                  ...(r ? ([[safe.y - (r.y + dy), safe.y], [safe.y + safe.height - (r.y + r.height + dy), safe.y + safe.height]] as [number, number][]) : []),
                ]);
          if (by) {
            dy += by[0];
            if (by[1] === null) snapY = true;
            else next.y = by[1];
          }
        }
        const current = getView().stageDrag;
        if (!current || current.snapX !== snapX || current.snapY !== snapY) setView({ stageDrag: { snapX, snapY } });
        showEdges(next.x === null && next.y === null ? null : next);
        onMove(Math.round(dx), Math.round(dy));
      },
      onEnd: (how) => {
        setView({ stageDrag: null });
        showEdges(null);
        onEnd?.({ moved, how });
      },
    });
  };

  const items: ReactNode[] = [];
  let chip: { rect: Rect; text: string } | null = null;

  // ---------- safe area (always drawn while dragging, as a ghost) ----------
  const guideSafe = overlays.safeArea && !hideSafeArea;
  if (guideSafe || stageDrag) {
    const s = safeRect(format.id);
    items.push(
      <g key="safe" opacity={guideSafe ? 1 : 0.55}>
        <title>Safe area</title>
        <rect x={s.x} y={s.y} width={s.width} height={s.height} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth={stroke * 2} />
        <rect x={s.x} y={s.y} width={s.width} height={s.height} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth={stroke} strokeDasharray={dash} />
      </g>,
    );
  }

  // ---------- plate (scene): drag to reframe ----------
  if (beat?.type === 'scene' && !editing) {
    const plate = getAsset(project, beat.plate);
    if (plate?.width && plate.height) {
      const fit = getPlateFit(beat, format);
      const pr = plateRect({ width: plate.width, height: plate.height }, fit, format);
      items.push(
        <rect
          key="plate"
          data-testid="overlay-plate"
          x={pr.x}
          y={pr.y}
          width={pr.width}
          height={pr.height}
          fill="transparent"
          aria-label={`Plate: drag to reframe in ${format.id.replace('x', ':')}`}
          style={{ pointerEvents: 'all', cursor: 'grab' }}
          onPointerDown={(e) => {
            const key = `plate:${beat.id}:${++gestureSeq}`;
            beginDrag(
              e,
              { cx: pr.x + pr.width / 2, cy: pr.y + pr.height / 2 },
              (dx, dy) =>
                update(
                  (d) => {
                    const b = d.beats.find((x): x is SceneBeat => x.id === beat.id && x.type === 'scene');
                    if (b) b.plateLayout[format.id] = { ...fit, offsetX: Math.round(fit.offsetX + dx), offsetY: Math.round(fit.offsetY + dy) };
                  },
                  { key, select: { beatId: beat.id } },
                ),
              ({ moved, how }) => {
                if (moved || how !== 'up' || e.shiftKey) return;
                if (selectedLineIds.length > 0) {
                  select({ beatId: beat.id, conversationId: beat.conversation, lineId: undefined, punchIn: undefined, entrance: undefined });
                } else {
                  clearDeviceOverlayGroup();
                }
              },
            );
          }}
        />,
      );
    }
  }

  // ---------- character zones ----------
  if (overlays.characterZones && beat?.type === 'scene') {
    const plate = getAsset(project, beat.plate);
    if (plate?.width && plate.height) {
      const pr = plateRect({ width: plate.width, height: plate.height }, getPlateFit(beat, format), format);
      beat.characterZones.forEach((z, i) => {
        const r = normToRect(z, pr);
        const dragZone = (e: ReactPointerEvent<SVGElement>, mode: 'move' | 'resize') => {
          const key = `zone:${beat.id}:${i}:${++gestureSeq}`;
          const orig = { ...z };
          beginDrag(e, mode === 'move' ? { cx: r.x + r.width / 2, cy: r.y + r.height / 2 } : null, (dx, dy) => {
            update(
              (d) => {
                const b = d.beats.find((x): x is SceneBeat => x.id === beat.id && x.type === 'scene');
                const zone = b?.characterZones[i];
                if (!zone) return;
                if (mode === 'move') {
                  zone.x = round4(clamp(orig.x + dx / pr.width, 0, 1 - orig.width));
                  zone.y = round4(clamp(orig.y + dy / pr.height, 0, 1 - orig.height));
                } else {
                  zone.width = round4(clamp(orig.width + dx / pr.width, 0.01, 1 - orig.x));
                  zone.height = round4(clamp(orig.height + dy / pr.height, 0.01, 1 - orig.y));
                }
              },
              { key, select: { beatId: beat.id } },
            );
          });
        };
        items.push(
          <g key={`zone-${i}`} data-testid={`overlay-zone-${i}`} aria-label={`Character zone ${i + 1}: drag to move, corner to resize`}>
            <rect
              x={r.x}
              y={r.y}
              width={r.width}
              height={r.height}
              fill="rgba(255,181,71,0.10)"
              stroke={C.zone}
              strokeWidth={stroke}
              strokeDasharray={dash}
              style={{ pointerEvents: 'all', cursor: 'move' }}
              onPointerDown={(e) => dragZone(e, 'move')}
            />
            <rect
              x={r.x + r.width - 7 * px}
              y={r.y + r.height - 7 * px}
              width={14 * px}
              height={14 * px}
              fill={C.zone}
              style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
              onPointerDown={(e) => dragZone(e, 'resize')}
            />
          </g>,
        );
      });
    }
  }

  // ---------- phone: pose-aware hitbox, drag to move, subtle outline + corner handle to scale ----------
  if (beat?.type === 'phone' && !editing) {
    const beatFrame = frame - (resolved?.start ?? 0);
    let seen: ReturnType<typeof phoneView> | null = null;
    try {
      seen = phoneView(project, beat, format, beatFrame);
    } catch {
      seen = null;
    }
    if (seen) {
      const { rect: r, center, pose } = seen;
      const visibleOnStage = r.x + r.width > 0 && r.x < W && r.y + r.height > 0 && r.y < H;
      const isSelected = selection.beatId === beat.id && !selection.deviceOverlayId;
      const selectedPose =
        isSelected && selection.poseId ? beat.poses?.find((p) => p.id === selection.poseId) : undefined;
      const rawActivePose = pose?.activePoseId ? beat.poses?.find((p) => p.id === pose.activePoseId) : undefined;
      const activePose =
        rawActivePose &&
        (rawActivePose.durationFrames <= 0 ? beatFrame >= rawActivePose.startFrame : beatFrame > rawActivePose.startFrame)
          ? rawActivePose
          : undefined;
      const targetPose = selectedPose ?? activePose;
      const keepPoseSelection = !!targetPose && isSelected && selection.poseId === targetPose.id;

      const commitLayout = (next: PhoneRest, key: string) => {
        if (targetPose) {
          update(
            (d) => {
              const b = d.beats.find((x): x is PhoneBeat => x.id === beat.id && x.type === 'phone');
              const p = b?.poses?.find((x) => x.id === targetPose.id);
              if (!p) return;
              p.layout = { ...(p.layout ?? {}), [format.id]: next };
            },
            {
              key,
              select: {
                beatId: beat.id,
                ...(keepPoseSelection ? { poseId: targetPose.id } : {}),
              },
            },
          );
        } else {
          update(
            (d) => {
              const b = d.beats.find((x): x is PhoneBeat => x.id === beat.id && x.type === 'phone');
              if (b) b.layout[format.id] = next;
            },
            { key, select: { beatId: beat.id } },
          );
        }
      };

      const handleSize = 12 * px;
      const handleHalf = handleSize / 2;
      const handle = clampedCornerHandle(r, W, H, handleHalf, px);

      items.push(
        <g key="phone">
          <rect
            data-testid="overlay-phone"
            data-target-pose={targetPose?.id}
            x={r.x}
            y={r.y}
            width={r.width}
            height={r.height}
            fill="transparent"
            stroke={isSelected && visibleOnStage ? C.accent : 'none'}
            strokeOpacity={stageDrag ? 0.9 : 0.45}
            strokeWidth={stroke}
            aria-label={`Phone: drag to move in ${format.id.replace('x', ':')}`}
            style={{ pointerEvents: 'all', cursor: 'move' }}
            onPointerDown={(e) => {
              const key = `phone:${beat.id}:${targetPose?.id ?? 'rest'}:${++gestureSeq}`;
              const startRest = targetPose
                ? resolvePoseStartRest(beat, targetPose, format, pose)
                : { ...getPhoneRest(beat, format) };
              const snapCenter =
                targetPose && pose?.activePoseId !== targetPose.id ? { cx: startRest.cx, cy: startRest.cy } : center;
              let ensuredPreview = false;
              beginDrag(
                e,
                snapCenter,
                (dx, dy) => {
                  if (targetPose && !ensuredPreview) {
                    ensuredPreview = true;
                    ensurePosePreviewFrame(beat, targetPose, 'target', resolved?.start);
                  }
                  commitLayout(
                    { cx: Math.round(startRest.cx + dx), cy: Math.round(startRest.cy + dy), height: startRest.height },
                    key,
                  );
                },
                ({ moved, how }) => {
                  if (!moved && how === 'up' && !isSelected) {
                    select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
                  }
                },
              );
            }}
          />
          {isSelected && visibleOnStage && (
            <rect
              data-testid="overlay-phone-resize"
              data-target-pose={targetPose?.id}
              x={handle.x - handleHalf}
              y={handle.y - handleHalf}
              width={handleSize}
              height={handleSize}
              rx={2.5 * px}
              fill="#ffffff"
              stroke={C.accent}
              strokeWidth={stroke}
              aria-label={`Phone corner: drag to scale height in ${format.id.replace('x', ':')}`}
              style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
              onPointerDown={(e) => {
                const key = `phone-resize:${beat.id}:${targetPose?.id ?? 'rest'}:${++gestureSeq}`;
                const startRest = targetPose
                  ? resolvePoseStartRest(beat, targetPose, format, pose)
                  : { ...getPhoneRest(beat, format) };
                let ensuredPreview = false;
                beginDrag(e, null, (dx, dy) => {
                  if (targetPose && !ensuredPreview) {
                    ensuredPreview = true;
                    ensurePosePreviewFrame(beat, targetPose, 'target', resolved?.start);
                  }
                  commitLayout(
                    {
                      cx: startRest.cx,
                      cy: startRest.cy,
                      height: scaleHeightFromCornerDrag(startRest.height, r.width, r.height, dx, dy),
                    },
                    key,
                  );
                });
              }}
            />
          )}
        </g>,
      );
    }
  }

  // ---------- closing video plate (card): drag to reframe behind card text (full mode only) ----------
  if (beat?.type === 'card' && beat.plate && (beat.plateStyle ?? 'full') === 'full' && !editing) {
    const plate = getAsset(project, beat.plate);
    if (plate?.width && plate.height) {
      const fit = getCardPlateFit(beat, format);
      const pr = plateRect({ width: plate.width, height: plate.height }, fit, format);
      items.push(
        <rect
          key="card-plate"
          data-testid="overlay-card-plate"
          x={pr.x}
          y={pr.y}
          width={pr.width}
          height={pr.height}
          fill="transparent"
          aria-label={`Closing plate: drag to reframe in ${format.id.replace('x', ':')}`}
          style={{ pointerEvents: 'all', cursor: 'grab' }}
          onPointerDown={(e) => {
            const key = `card-plate:${beat.id}:${++gestureSeq}`;
            beginDrag(e, { cx: pr.x + pr.width / 2, cy: pr.y + pr.height / 2 }, (dx, dy) =>
              update(
                (d) => {
                  const b = d.beats.find((x): x is CardBeat => x.id === beat.id && x.type === 'card');
                  if (b) {
                    b.plateLayout = {
                      ...(b.plateLayout ?? {}),
                      [format.id]: { ...fit, offsetX: Math.round(fit.offsetX + dx), offsetY: Math.round(fit.offsetY + dy) },
                    };
                  }
                },
                { key, select: { beatId: beat.id } },
              ),
            );
          }}
        />,
      );
    }
  }

  // ---------- end card text: drag to move, double-click to edit ----------
  if (beat?.type === 'card' && cardRect && !editing) {
    const r = cardRect;
    items.push(
      <rect
        key="card"
        data-testid="overlay-card-text"
        x={r.x}
        y={r.y}
        width={r.width}
        height={r.height}
        fill="transparent"
        stroke={stageDrag ? C.accent : 'none'}
        strokeWidth={stroke}
        aria-label="End card text: drag to move, double-click to edit"
        style={{ pointerEvents: 'all', cursor: 'move' }}
        onPointerDown={(e) => {
          select({ beatId: beat.id });
          const key = `card-pos:${beat.id}:${++gestureSeq}`;
          const defaultCenter = defaultCardTextPos(beat, format);
          const center = beat.positions?.[format.id] ?? defaultCenter;
          beginDrag(e, { cx: r.x + r.width / 2, cy: r.y + r.height / 2, rect: r }, (dx, dy) =>
            update(
              (d) => {
                const b = d.beats.find((x): x is CardBeat => x.id === beat.id && x.type === 'card');
                if (!b) return;
                const x = Math.round(center.x + dx);
                const y = Math.round(center.y + dy);
                const positions = { ...(b.positions ?? {}) };
                // back on the default is clean: drop the override
                if (Math.abs(x - defaultCenter.x) < 1 && Math.abs(y - defaultCenter.y) < 1) delete positions[format.id];
                else positions[format.id] = { x, y };
                if (Object.keys(positions).length) b.positions = positions;
                else delete b.positions;
              },
              { key },
            ),
          );
        }}
        onDoubleClick={() => setEditing({ kind: 'card', beatId: beat.id })}
      />,
    );
  }

  // ---------- bubbles: box only while selected or dragged ----------
  if (beat?.type === 'scene') {
    const conversationId = beat.conversation;
    const beatBoxes = boxes.filter((b) => b.beatId === beat.id);
    const activeSelectedIds =
      selection.conversationId === conversationId
        ? selectedLineIds.length > 0
          ? selectedLineIds
          : selection.lineId
            ? [selection.lineId]
            : []
        : [];
    const selectedSet = new Set(activeSelectedIds);
    const isMulti = activeSelectedIds.length > 1;
    const selectedVisualRects: Rect[] = [];

    for (const box of beatBoxes) {
      const live = frame >= box.visibleFrom && frame < box.visibleTo;
      const isSelected = selectedSet.has(box.lineId);
      if ((!live && !isSelected) || (editing?.kind === 'line' && editing.lineId === box.lineId)) continue;
      const line = findLine(project, conversationId, box.lineId);
      const baseRect = resolvedBubbleRect(line, format.id, box.rect);
      const r = dragRects?.[box.lineId] ?? baseRect;
      if (isSelected) selectedVisualRects.push(r);
      if (!isMulti && (isSelected || dragRects?.[box.lineId])) {
        const pinned = !!line?.positions?.[format.id];
        chip = { rect: r, text: `${resolveParticipant(project, box.speaker, locale).displayName}${pinned ? ' · pinned' : ''}` };
      }
      items.push(
        <rect
          key={`bubble-${box.lineId}`}
          data-testid={`overlay-bubble-${box.lineId}`}
          data-selected={isSelected ? 'true' : undefined}
          x={r.x}
          y={r.y}
          width={r.width}
          height={r.height}
          rx={4 * px}
          fill={isSelected && isMulti ? 'rgba(122,162,255,0.08)' : 'transparent'}
          stroke={isSelected ? C.accent : 'none'}
          strokeWidth={stroke * 1.4}
          strokeDasharray={live ? undefined : dash}
          aria-label={`Bubble: drag to pin in ${format.id.replace('x', ':')}, Shift-click to multi-select, double-click to edit`}
          style={{ pointerEvents: live ? 'all' : 'none', cursor: 'move' }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            if (e.shiftKey) {
              e.stopPropagation();
              e.preventDefault();
              setState({ playing: false });
              toggleLineSelection(beat.id, box.lineId, conversationId);
              return;
            }
            if (e.detail > 1) return;

            const keepGroup = isSelected && activeSelectedIds.length > 1;
            const dragIds = keepGroup ? activeSelectedIds : [box.lineId];
            if (!keepGroup) {
              select({ beatId: beat.id, conversationId, lineId: box.lineId, punchIn: undefined, entrance: undefined });
            } else if (selection.beatId !== beat.id) {
              setSelectedLines(beat.id, dragIds, conversationId);
            }

            const starts = resolveSelectedBubbleStarts(project, beat.id, conversationId, format.id, dragIds, beatBoxes);
            const snapRect =
              computeBoundingRect(starts.map((s) => s.rect).filter((rect): rect is Rect => rect !== undefined)) ?? baseRect;
            const key = `pos:${dragIds.join(',')}:${++gestureSeq}`;

            beginDrag(
              e,
              { cx: snapRect.x + snapRect.width / 2, cy: snapRect.y + snapRect.height / 2, rect: snapRect },
              (dx, dy) => {
                const nextRects: Record<string, Rect> = {};
                for (const s of starts) {
                  if (s.rect) nextRects[s.lineId] = { ...s.rect, x: Math.round(s.x + dx), y: Math.round(s.y + dy) };
                }
                setDragRects(nextRects);
                const updates = computeGroupMoveUpdates(starts, dx, dy);
                update((d) => moveLines(d, conversationId, format.id, updates), { key });
              },
              ({ moved, how }) => {
                setDragRects(null);
                if (keepGroup && !moved && how === 'up') {
                  select({ beatId: beat.id, conversationId, lineId: box.lineId, punchIn: undefined, entrance: undefined });
                }
              },
            );
          }}
          onDoubleClick={() => {
            select({ beatId: beat.id, conversationId, lineId: box.lineId, punchIn: undefined, entrance: undefined });
            setEditing({ kind: 'line', beatId: beat.id, conversationId, lineId: box.lineId });
          }}
        />,
      );
    }

    if (isMulti && selectedVisualRects.length > 0) {
      const bounds = computeBoundingRect(selectedVisualRects);
      if (bounds) {
        const pad = 6 * px;
        items.push(
          <rect
            key="group-bounds"
            data-testid="overlay-group-bounds"
            x={bounds.x - pad}
            y={bounds.y - pad}
            width={bounds.width + pad * 2}
            height={bounds.height + pad * 2}
            rx={6 * px}
            fill="none"
            stroke={C.accent}
            strokeOpacity={0.55}
            strokeWidth={stroke}
            strokeDasharray={dash}
            style={{ pointerEvents: 'none' }}
          />,
        );
        chip = { rect: { ...bounds, x: bounds.x - pad, y: bounds.y - pad }, text: `${activeSelectedIds.length} bubbles` };
      }
    }
  }

  // ---------- device overlays: depth-sorted by instantaneous zIndex so clicks always grab the front phone ----------
  if (!editing) {
    const activeOverlays = activeDeviceOverlays(project, frame);
    const sortedOverlays = evaluateAndSortDeviceOverlays({
      overlays: activeOverlays.map((overlay, index) => ({ overlay, index })),
      frame,
      fps: project.fps,
      format,
      baseZIndex: 20,
    });
    const overlayGroup = selection.deviceOverlayIds;
    const selectedOverlays = new Set(selectedDeviceOverlayIds(selection));
    // What a group drag moves: each selected phone on screen, from where it rests now (its active pose or base layout).
    const groupTargets: { overlayId: string; poseId?: string; startRest: PhoneRest; rect: Rect }[] = [];
    const beginGroupDrag = (e: ReactPointerEvent<SVGElement>, overlayId: string) => {
      const targets = groupTargets.slice();
      const bounds = computeBoundingRect(targets.map((t) => t.rect));
      const key = `device-overlay-group:${++gestureSeq}`;
      beginDrag(
        e,
        bounds ? { cx: bounds.x + bounds.width / 2, cy: bounds.y + bounds.height / 2 } : null,
        (dx, dy) =>
          update(
            (d) => {
              for (const t of targets) {
                const o = d.deviceOverlays?.find((x) => x.id === t.overlayId);
                if (!o) continue;
                const next = { cx: Math.round(t.startRest.cx + dx), cy: Math.round(t.startRest.cy + dy), height: t.startRest.height };
                const p = t.poseId ? o.poses?.find((x) => x.id === t.poseId) : undefined;
                if (p) p.layout = { ...(p.layout ?? {}), [format.id]: next };
                else if (!t.poseId) o.layout[format.id] = next;
              }
            },
            { key },
          ),
        ({ moved, how }) => {
          if (!moved && how === 'up') {
            select({ deviceOverlayId: overlayId, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
          }
        },
      );
    };
    for (const item of sortedOverlays) {
      const { overlay, phoneBeat, pose, zIndex } = item;
      const is3d = phoneBeat.device.kind === 'webgl3d';
      const aspect = is3d
        ? PHONE_3D_ASPECT
        : (() => {
            const body = deviceLayout(project, phoneBeat, format).body;
            return body.width / Math.max(1, body.height);
          })();
      const effectiveRest = {
        cx: pose.cx + pose.punchOffsetX,
        cy: pose.cy + pose.punchOffsetY,
        height: pose.height * pose.punchScale,
      };
      const baseRect = phoneRestRect(effectiveRest, aspect);
      const r: Rect = {
        x: baseRect.x + pose.txPx,
        y: baseRect.y + pose.tyPx,
        width: baseRect.width,
        height: baseRect.height,
      };
      const center = { cx: effectiveRest.cx + pose.txPx, cy: effectiveRest.cy + pose.tyPx };
      // Skip hit box while completely off-screen during entrance/exit so underlying card/scene stays interactive.
      if (r.x + r.width <= 0 || r.x >= W || r.y + r.height <= 0 || r.y >= H) continue;
      const isSelected = selectedOverlays.has(overlay.id);
      const soloSelected = isSelected && !overlayGroup;
      const selectedPose =
        soloSelected && selection.poseId ? overlay.poses?.find((p) => p.id === selection.poseId) : undefined;
      const rawActivePose = pose.activePoseId ? overlay.poses?.find((p) => p.id === pose.activePoseId) : undefined;
      const activePose =
        rawActivePose &&
        (rawActivePose.durationFrames <= 0
          ? item.localFrame >= rawActivePose.startFrame
          : item.localFrame > rawActivePose.startFrame)
          ? rawActivePose
          : undefined;
      const targetPose = selectedPose ?? activePose;
      const keepPoseSelection = !!targetPose && soloSelected && selection.poseId === targetPose.id;
      const restStart = (): PhoneRest =>
        targetPose ? resolvePoseStartRest(phoneBeat, targetPose, format, pose) : { ...getPhoneRest(phoneBeat, format) };
      if (overlayGroup && isSelected) groupTargets.push({ overlayId: overlay.id, poseId: targetPose?.id, startRest: restStart(), rect: r });

      const commitOverlayLayout = (next: PhoneRest, key: string) => {
        if (targetPose) {
          update(
            (d) => {
              const o = d.deviceOverlays?.find((x) => x.id === overlay.id);
              const p = o?.poses?.find((x) => x.id === targetPose.id);
              if (!p) return;
              p.layout = { ...(p.layout ?? {}), [format.id]: next };
            },
            {
              key,
              select: {
                deviceOverlayId: overlay.id,
                ...(keepPoseSelection ? { poseId: targetPose.id } : {}),
              },
            },
          );
        } else {
          update(
            (d) => {
              const o = d.deviceOverlays?.find((x) => x.id === overlay.id);
              if (o) o.layout[format.id] = next;
            },
            { key, select: { deviceOverlayId: overlay.id } },
          );
        }
      };

      const handleSize = 12 * px;
      const handleHalf = handleSize / 2;
      const handle = clampedCornerHandle(r, W, H, handleHalf, px);

      items.push(
        <g key={`device-overlay-${overlay.id}`}>
          <rect
            data-testid={`overlay-device-${overlay.id}`}
            data-z-index={zIndex}
            data-target-pose={targetPose?.id}
            x={r.x}
            y={r.y}
            width={r.width}
            height={r.height}
            fill="transparent"
            stroke={isSelected ? C.accent : 'none'}
            strokeOpacity={stageDrag ? 0.9 : 0.45}
            strokeWidth={stroke}
            data-selected={isSelected || undefined}
            aria-label={`${deviceOverlayName(overlay)}: drag to move in ${format.id.replace('x', ':')}, Shift-click to multi-select`}
            style={{ pointerEvents: 'all', cursor: 'move' }}
            onPointerDown={(e) => {
              if (e.button === 0 && e.shiftKey) {
                e.stopPropagation();
                e.preventDefault();
                setState({ playing: false });
                toggleDeviceOverlaySelection(overlay.id);
                return;
              }
              if (overlayGroup && isSelected) {
                beginGroupDrag(e, overlay.id);
                return;
              }
              const key = `device-overlay:${overlay.id}:${targetPose?.id ?? 'rest'}:${++gestureSeq}`;
              select({
                deviceOverlayId: overlay.id,
                lineId: undefined,
                punchIn: undefined,
                entrance: undefined,
                poseId: keepPoseSelection && targetPose ? targetPose.id : undefined,
              });
              const startRest = restStart();
              const snapCenter =
                targetPose && pose.activePoseId !== targetPose.id ? { cx: startRest.cx, cy: startRest.cy } : center;
              let ensuredPreview = false;
              beginDrag(e, snapCenter, (dx, dy) => {
                if (targetPose && !ensuredPreview) {
                  ensuredPreview = true;
                  ensurePosePreviewFrame(phoneBeat, targetPose, 'target', overlay.startFrame);
                }
                commitOverlayLayout(
                  { cx: Math.round(startRest.cx + dx), cy: Math.round(startRest.cy + dy), height: startRest.height },
                  key,
                );
              });
            }}
          />
          {soloSelected && (
            <rect
              data-testid={`overlay-device-${overlay.id}-resize`}
              data-target-pose={targetPose?.id}
              x={handle.x - handleHalf}
              y={handle.y - handleHalf}
              width={handleSize}
              height={handleSize}
              rx={2.5 * px}
              fill="#ffffff"
              stroke={C.accent}
              strokeWidth={stroke}
              aria-label={`${deviceOverlayName(overlay)} corner: drag to scale height in ${format.id.replace('x', ':')}`}
              style={{ pointerEvents: 'all', cursor: 'nwse-resize' }}
              onPointerDown={(e) => {
                const key = `device-overlay-resize:${overlay.id}:${targetPose?.id ?? 'rest'}:${++gestureSeq}`;
                const startRest = restStart();
                let ensuredPreview = false;
                beginDrag(e, null, (dx, dy) => {
                  if (targetPose && !ensuredPreview) {
                    ensuredPreview = true;
                    ensurePosePreviewFrame(phoneBeat, targetPose, 'target', overlay.startFrame);
                  }
                  commitOverlayLayout(
                    {
                      cx: startRest.cx,
                      cy: startRest.cy,
                      height: scaleHeightFromCornerDrag(startRest.height, r.width, r.height, dx, dy),
                    },
                    key,
                  );
                });
              }}
            />
          )}
        </g>,
      );
    }

    const groupBounds = overlayGroup ? computeBoundingRect(groupTargets.map((t) => t.rect)) : null;
    if (overlayGroup && groupBounds) {
      const pad = 6 * px;
      const box = { x: groupBounds.x - pad, y: groupBounds.y - pad, width: groupBounds.width + pad * 2, height: groupBounds.height + pad * 2 };
      items.push(
        <rect
          key="device-group-bounds"
          data-testid="overlay-device-group-bounds"
          {...box}
          rx={6 * px}
          fill="none"
          stroke={C.accent}
          strokeOpacity={0.55}
          strokeWidth={stroke}
          strokeDasharray={dash}
          style={{ pointerEvents: 'none' }}
        />,
      );
      chip = { rect: box, text: `${overlayGroup.length} phones` };
    }
  }

  // ---------- guides while dragging: center ticks, pink center lines when snapped, safe-area edges ----------
  const guides: ReactNode[] = [];
  if (stageDrag) {
    const tick = 16 * px;
    const guideLine = (key: string, x1: number, y1: number, x2: number, y2: number, testId: string, dashed = false) => (
      <g key={key}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={HALO} strokeWidth={4 * px} />
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={GUIDE} strokeWidth={2 * px} strokeDasharray={dashed ? dash : undefined} data-testid={testId} />
      </g>
    );
    guides.push(
      <g key="ticks" stroke={GUIDE} strokeWidth={2 * px} opacity={0.8} data-testid="center-ticks">
        <line x1={W / 2} y1={0} x2={W / 2} y2={tick} />
        <line x1={W / 2} y1={H - tick} x2={W / 2} y2={H} />
        <line x1={0} y1={H / 2} x2={tick} y2={H / 2} />
        <line x1={W - tick} y1={H / 2} x2={W} y2={H / 2} />
      </g>,
    );
    if (stageDrag.snapX) guides.push(guideLine('snap-x', W / 2, 0, W / 2, H, 'snap-guide-x'));
    if (stageDrag.snapY) guides.push(guideLine('snap-y', 0, H / 2, W, H / 2, 'snap-guide-y'));
    if (stageDrag.snapX && stageDrag.snapY) guides.push(<circle key="snap-center" cx={W / 2} cy={H / 2} r={6 * px} fill="none" stroke={GUIDE} strokeWidth={2 * px} />);
    if (edges?.x != null) guides.push(guideLine('edge-x', edges.x, 0, edges.x, H, 'snap-edge-x', true));
    if (edges?.y != null) guides.push(guideLine('edge-y', 0, edges.y, W, edges.y, 'snap-edge-y', true));
  }

  return (
    <>
      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}
        data-testid="stage-overlays"
      >
        {items}
      </svg>
      {guides.length > 0 && (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none', zIndex: 40 }}
          data-testid="snap-guides"
        >
          {guides}
        </svg>
      )}
      {chip && !editing && (
        <div
          data-testid="overlay-selection-chip"
          className="pointer-events-none absolute rounded-sm bg-selection px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-background tabular-nums"
          style={{ left: Math.max(4, chip.rect.x * scale), top: Math.max(4, chip.rect.y * scale - 18) }}
        >
          {chip.text}
        </div>
      )}
      {editing && <StageTextEditor editing={editing} scale={scale} format={format} cardRect={cardRect} onDone={() => setEditing(null)} />}
    </>
  );
}

/** The inline editor for the card text or a bubble, writing the base text or the current language's text. */
function StageTextEditor({ editing, scale, format, cardRect, onDone }: { editing: Editing; scale: number; format: FormatSpec; cardRect: Rect | null; onDone: () => void }) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const boxes = useEditor((s) => s.bubbleBoxes);
  const base = isBaseLocale(project, locale);

  if (editing.kind === 'card') {
    const beat = project.beats.find((b): b is CardBeat => b.id === editing.beatId && b.type === 'card');
    if (!beat || !cardRect) return null;
    const fontSize = Math.round(88 * (beat.fontScales?.[format.id] ?? beat.fontScale ?? 1) * Math.sqrt(format.width / 1080));
    const width = Math.max(cardRect.width, fontSize * 6);
    const rect = { x: cardRect.x + cardRect.width / 2 - width / 2, y: cardRect.y, width, height: cardRect.height };
    const key = stringKeys.card(beat.id);
    const baseText = getCardHeadline(beat, format.id);
    return (
      <InlineTextEditor
        rect={rect}
        scale={scale}
        lang={langAttr(locale)}
        initial={localizedString(project, locale, key, baseText)}
        type={{ fontFamily: FONT_STACK, fontSize, lineHeight: 1.12, fontWeight: 600, letterSpacing: '-0.015em', textAlign: 'center', color: beat.color, background: beat.background }}
        onCommit={(text) => {
          update((d) => {
            if (!base) return setStringOverride(d, locale, key, text);
            const b = d.beats.find((x): x is CardBeat => x.id === beat.id && x.type === 'card');
            if (b) setCardHeadline(b, format.id, text);
          });
          onDone();
        }}
        onCancel={onDone}
      />
    );
  }

  const box = boxes.find((b) => b.beatId === editing.beatId && b.lineId === editing.lineId);
  const scene = project.beats.find((b): b is SceneBeat => b.id === editing.beatId && b.type === 'scene');
  const line = scene ? resolveLines(project, editing.conversationId, locale, scene.conversationStart ?? 0, scene.durationFrames).find((l) => l.id === editing.lineId) : undefined;
  if (!box || !line) return null;
  const m = bubbleMetrics(format.id);
  const labelHeight = scene?.speakerLabels !== false ? m.labelLineHeight + m.labelGap : 0;
  const rect = { x: box.rect.x, y: box.rect.y + labelHeight, width: box.rect.width, height: Math.max(m.lineHeight + 2 * m.padY, box.rect.height - labelHeight) };
  return (
    <InlineTextEditor
      rect={rect}
      scale={scale}
      lang={langAttr(locale)}
      initial={line.text}
      type={{
        fontFamily: FONT_STACK,
        fontSize: m.fontSize,
        lineHeight: `${m.lineHeight * scale}px`,
        fontWeight: 400,
        letterSpacing: '-0.005em',
        textAlign: 'left',
        color: line.speaker.color.bubbleText,
        background: line.speaker.color.bubbleFill,
        padding: [m.padY, m.padX],
        radius: Math.min(rect.height / 2, m.radiusCap),
      }}
      onCommit={(text) => {
        update((d) => setText(d, locale, editing.conversationId, editing.lineId, text));
        onDone();
      }}
      onCancel={onDone}
    />
  );
}
