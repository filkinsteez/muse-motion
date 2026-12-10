import { ActionButton, SegmentedControl, SegmentedControlItem } from '@react-spectrum/s2';
import { ArrowDownToLineIcon, ArrowLeftIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { punchInMode, resolvePunchInForFormat } from '../../compositions/device/motion';
import type { DeviceOverlay, PhoneBeat, PhonePunchIn, PhonePunchInFraming, PhonePunchInMode } from '../../engine/schema';
import { currentResolvedBeat, resolvedBeat, resolvedDeviceOverlay, seek, select, setPlaying } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { beatName } from '../../editor/model/beats';
import { getState, toast, useEditor, useProject } from '../../editor/store';
import { deviceOverlayName, editDeviceOverlay } from '../../editor/timeline/deviceOverlayOps';
import { DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';

const ZOOM_FRAMES = 18;
const DEFAULT_RAMP_FRAMES = 6;
const DEFAULT_EASE_FRAMES = 10;

export function resolvePunchInMode(p: PhonePunchIn): PhonePunchInMode {
  return p.mode ?? (p.durationFrames === 0 ? 'cut' : 'zoom');
}

/**
 * Ensures the playhead sits inside the punch-in close-up window when scrubbing Close-up angle
 * (yaw/pitch/roll) so the tilt change is immediately visible at full strength. Leaves the playhead
 * untouched if it is already parked inside the close-up window.
 */
export function ensurePunchInTiltPreviewFrame(beat: PhoneBeat, clipStartOverride?: number): void {
  const punchIn = beat.punchIn;
  if (!punchIn) return;
  const s = getState();
  if (!s.project) return;
  const clipStart =
    clipStartOverride ??
    resolvedBeat(s.project, beat.id)?.start ??
    resolvedDeviceOverlay(s.project, beat.id)?.start;
  if (clipStart === undefined) return;

  const maxRel = Math.max(0, beat.durationFrames - 1);
  const rel = s.frame - clipStart;
  const minActive = Math.min(
    maxRel,
    punchIn.startFrame + (punchInMode(punchIn) === 'zoom' && punchIn.startFrame < maxRel ? 1 : 0),
  );
  const maxActive =
    beat.exit && beat.exit.direction !== 'none'
      ? Math.max(minActive, Math.min(maxRel, beat.exit.startFrame - 1))
      : maxRel;

  if (rel < minActive || rel > maxActive) {
    const offset = Math.min(18, Math.max(6, Math.round((punchIn.easeFrames ?? 12) * 0.35)));
    const target = Math.max(minActive, Math.min(maxActive, punchIn.startFrame + offset));
    setPlaying(false);
    seek(clipStart + target);
  }
}

/**
 * Focused inspector when a Cut / Match / Zoom punch-in marker is selected on the timeline.
 * Framing (Zoom, Focus X, Focus Y) and Close-up angle (Yaw, Pitch, Roll) write per-format overrides into `punchIn.formats[formatId]`.
 */
export function PunchInInspectorS2({
  beat,
  overlay,
  onBack,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  onBack: () => void;
}) {
  const fps = useProject().fps;
  const formatId = useEditor((s) => s.format);
  const punchIn = beat.punchIn;
  if (!punchIn) return null;

  const mode = resolvePunchInMode(punchIn);
  const framing = resolvePunchInForFormat(punchIn, formatId);
  const formatLabel = formatId.replace('x', ':');
  const formatOv = punchIn.formats?.[formatId];
  const hasFramingOverride =
    formatOv?.scale !== undefined || formatOv?.focusX !== undefined || formatOv?.focusY !== undefined;
  const hasTilt = framing.yawDeg !== 0 || framing.pitchDeg !== 0 || framing.rollDeg !== 0;
  const is3d = beat.device.kind === 'webgl3d';
  const title = overlay ? deviceOverlayName(overlay) : beatName(beat);

  const edit = (fn: (b: PhoneBeat) => void, key?: string) => {
    if (overlay) {
      editDeviceOverlay(overlay.id, (o) => fn(o as unknown as PhoneBeat), key);
    } else {
      editBeat<PhoneBeat>(beat.id, fn, key);
    }
  };
  const setPunch = (patch: Partial<PhonePunchIn>, key: string) =>
    edit((b) => {
      if (b.punchIn) Object.assign(b.punchIn, patch);
    }, `punch-in:${key}`);

  const setFormatFraming = (patch: Partial<PhonePunchInFraming>, key: string) => {
    if (patch.yawDeg !== undefined || patch.pitchDeg !== undefined || patch.rollDeg !== undefined) {
      ensurePunchInTiltPreviewFrame(beat, overlay?.startFrame);
    }
    edit((b) => {
      if (!b.punchIn) return;
      b.punchIn.formats = {
        ...(b.punchIn.formats ?? {}),
        [formatId]: { ...(b.punchIn.formats?.[formatId] ?? {}), ...patch },
      };
    }, `punch-in:${formatId}:${key}`);
  };

  const resetFormatFraming = () =>
    edit((b) => {
      const ov = b.punchIn?.formats?.[formatId];
      if (!b.punchIn || !ov) return;
      delete ov.scale;
      delete ov.focusX;
      delete ov.focusY;
      if (Object.keys(ov).length === 0) delete b.punchIn.formats![formatId];
      if (b.punchIn.formats && Object.keys(b.punchIn.formats).length === 0) delete b.punchIn.formats;
    });

  const resetFormatTilt = () =>
    edit((b) => {
      if (!b.punchIn) return;
      const baseHasTilt =
        (b.punchIn.yawDeg ?? 0) !== 0 || (b.punchIn.pitchDeg ?? 0) !== 0 || (b.punchIn.rollDeg ?? 0) !== 0;
      if (baseHasTilt) {
        b.punchIn.formats = {
          ...(b.punchIn.formats ?? {}),
          [formatId]: { ...(b.punchIn.formats?.[formatId] ?? {}), yawDeg: 0, pitchDeg: 0, rollDeg: 0 },
        };
      } else {
        const ov = b.punchIn.formats?.[formatId];
        if (!ov) return;
        delete ov.yawDeg;
        delete ov.pitchDeg;
        delete ov.rollDeg;
        if (Object.keys(ov).length === 0) delete b.punchIn.formats![formatId];
        if (b.punchIn.formats && Object.keys(b.punchIn.formats).length === 0) delete b.punchIn.formats;
      }
    });

  const setMode = (next: PhonePunchInMode) => {
    edit((b) => {
      if (!b.punchIn) return;
      b.punchIn.mode = next;
      if (next === 'cut') {
        b.punchIn.durationFrames = 0;
      } else if (next === 'match') {
        b.punchIn.durationFrames = 0;
        b.punchIn.rampFrames = b.punchIn.rampFrames ?? DEFAULT_RAMP_FRAMES;
        b.punchIn.easeFrames = b.punchIn.easeFrames ?? DEFAULT_EASE_FRAMES;
      } else {
        b.punchIn.durationFrames = Math.max(1, Math.min(b.punchIn.durationFrames || ZOOM_FRAMES, b.durationFrames - b.punchIn.startFrame));
      }
    });
  };

  const setToPlayhead = () => {
    const s = getState();
    let clipStart: number | undefined;
    if (overlay) {
      const inside = s.frame >= overlay.startFrame && s.frame < overlay.startFrame + overlay.durationFrames;
      clipStart = inside ? overlay.startFrame : undefined;
    } else {
      const rb = s.project ? currentResolvedBeat(s.project, s.frame) : undefined;
      clipStart = rb?.beat.id === beat.id ? rb.start : undefined;
    }
    if (clipStart === undefined) {
      toast(overlay ? 'Move the playhead into this device overlay first' : 'Move the playhead into this beat first');
      return;
    }
    const at = Math.max(0, Math.min(beat.durationFrames - 1, s.frame - clipStart));
    const patch: Partial<PhonePunchIn> = { startFrame: at };
    if (mode === 'zoom') patch.durationFrames = Math.max(1, Math.min(punchIn.durationFrames, beat.durationFrames - at));
    setPunch(patch, 'start');
  };

  const badgeLabel = mode === 'match' ? 'Match' : mode === 'zoom' ? 'Zoom' : 'Cut';
  const removeLabel = mode === 'match' ? 'Remove match' : mode === 'zoom' ? 'Remove zoom' : 'Remove cut';

  return (
    <div className="s2-inspector" data-testid="punch-in-inspector">
      {/* Breadcrumb back header */}
      <div className="s2-sub-header">
        <button type="button" className="s2-back-btn" onClick={onBack} data-testid="inspector-back">
          <ArrowLeftIcon size={13} />
          <span className="s2-back-label">{title}</span>
        </button>
        <span className={`s2-pill ${mode === 'match' ? 's2-pill-accent' : ''}`}>{badgeLabel}</span>
      </div>

      <div className="s2-scroll">
        {/* Style: Cut | Match | Zoom + Timing */}
        <div className="s2-focus-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Punch in</span>
            <ActionButton isQuiet size="XS" onPress={setToPlayhead} data-testid="punch-in-at-playhead">
              <span className="s2-btn-inner" style={{ gap: 3 }}>
                <ArrowDownToLineIcon size={11} /> At playhead
              </span>
            </ActionButton>
          </div>
          <SegmentedControl
            aria-label="Punch in style"
            isJustified
            UNSAFE_className="s2-seg-compact"
            UNSAFE_style={{ width: '100%' }}
            selectedKey={mode}
            onSelectionChange={(k) => setMode(String(k) as PhonePunchInMode)}
            data-testid="punch-in-mode"
          >
            <SegmentedControlItem id="cut">Cut</SegmentedControlItem>
            <SegmentedControlItem id="match">Match</SegmentedControlItem>
            <SegmentedControlItem id="zoom">Zoom</SegmentedControlItem>
          </SegmentedControl>

          <DialGroup testId="punch-in-timing-dials">
            <DialSecondsScrub
              label="Start"
              frames={punchIn.startFrame}
              fps={fps}
              maxFrames={Math.max(1, beat.durationFrames - 1)}
              testId="dial-punch-start"
              onChange={(startFrame) => setPunch({ startFrame }, 'start')}
            />
            {mode === 'zoom' && (
              <DialSecondsScrub
                label="Duration"
                frames={punchIn.durationFrames}
                fps={fps}
                minFrames={1}
                maxFrames={beat.durationFrames}
                testId="dial-punch-duration"
                onChange={(durationFrames) => setPunch({ durationFrames }, 'duration')}
              />
            )}
            {mode === 'match' && (
              <>
                <div className="s2-dial-grid-2">
                  <DialSecondsScrub
                    label="Ramp"
                    frames={punchIn.rampFrames ?? DEFAULT_RAMP_FRAMES}
                    fps={fps}
                    minFrames={1}
                    maxFrames={Math.max(2, Math.min(36, punchIn.startFrame || beat.durationFrames - 1))}
                    testId="dial-punch-ramp"
                    onChange={(rampFrames) => setPunch({ rampFrames }, 'ramp')}
                  />
                  <DialSecondsScrub
                    label="Ease"
                    frames={punchIn.easeFrames ?? DEFAULT_EASE_FRAMES}
                    fps={fps}
                    minFrames={1}
                    maxFrames={Math.max(2, beat.durationFrames - punchIn.startFrame)}
                    testId="dial-punch-ease"
                    onChange={(easeFrames) => setPunch({ easeFrames }, 'ease')}
                  />
                </div>
                {(punchIn.easeFrames ?? DEFAULT_EASE_FRAMES) !== Math.max(1, beat.durationFrames - punchIn.startFrame) && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <ActionButton
                      isQuiet
                      size="XS"
                      data-testid="punch-in-ease-to-end"
                      onPress={() => setPunch({ easeFrames: Math.max(1, beat.durationFrames - punchIn.startFrame) }, 'ease')}
                    >
                      Ease to end
                    </ActionButton>
                  </div>
                )}
              </>
            )}
          </DialGroup>
        </div>

        {/* Per-format Framing */}
        <div className="s2-focus-section" data-testid="punch-in-framing">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Framing · {formatLabel}</span>
            {hasFramingOverride && (
              <ActionButton isQuiet size="XS" onPress={resetFormatFraming} data-testid="punch-in-framing-reset">
                <span className="s2-btn-inner" style={{ gap: 3 }}>
                  <RotateCcwIcon size={11} /> Reset
                </span>
              </ActionButton>
            )}
          </div>

          <DialGroup testId="punch-in-dials">
            <DialScrub
              label="Zoom"
              value={Math.round(framing.scale * 100)}
              min={100}
              max={250}
              step={1}
              unit="%"
              testId="dial-punch-zoom"
              onChange={(v) => setFormatFraming({ scale: Math.round(v) / 100 }, 'zoom')}
            />
            <div className="s2-dial-grid-2">
              <DialScrub
                label="Focus X"
                value={Math.round(framing.focusX * 100)}
                min={0}
                max={100}
                step={1}
                unit="%"
                testId="dial-punch-focus-x"
                onChange={(v) => setFormatFraming({ focusX: Math.round(v) / 100 }, 'focus-x')}
              />
              <DialScrub
                label="Focus Y"
                value={Math.round(framing.focusY * 100)}
                min={0}
                max={100}
                step={1}
                unit="%"
                testId="dial-punch-focus-y"
                onChange={(v) => setFormatFraming({ focusY: Math.round(v) / 100 }, 'focus-y')}
              />
            </div>
          </DialGroup>
        </div>

        {/* Per-format 3D Close-up angle (when 3D Studio Phone) */}
        {is3d && (
          <div className="s2-focus-section" style={{ borderBottom: 0 }} data-testid="punch-in-tilt">
            <div className="s2-subhead">
              <span className="s2-subhead-label">Close-up angle · {formatLabel}</span>
              {hasTilt && (
                <ActionButton isQuiet size="XS" onPress={resetFormatTilt} data-testid="punch-in-tilt-reset">
                  <span className="s2-btn-inner" style={{ gap: 3 }}>
                    <RotateCcwIcon size={11} /> Reset
                  </span>
                </ActionButton>
              )}
            </div>

            <DialGroup testId="punch-in-tilt-dials">
              <DialScrub
                label="Yaw"
                value={Number(framing.yawDeg.toFixed(1))}
                min={-90}
                max={90}
                step={0.5}
                unit="°"
                testId="dial-punch-yaw"
                onChange={(v) => setFormatFraming({ yawDeg: Math.round(v * 2) / 2 }, 'yaw')}
              />
              <div className="s2-dial-grid-2">
                <DialScrub
                  label="Pitch"
                  value={Number(framing.pitchDeg.toFixed(1))}
                  min={-90}
                  max={90}
                  step={0.5}
                  unit="°"
                  testId="dial-punch-pitch"
                  onChange={(v) => setFormatFraming({ pitchDeg: Math.round(v * 2) / 2 }, 'pitch')}
                />
                <DialScrub
                  label="Roll"
                  value={Number(framing.rollDeg.toFixed(1))}
                  min={-45}
                  max={45}
                  step={0.5}
                  unit="°"
                  testId="dial-punch-roll"
                  onChange={(v) => setFormatFraming({ rollDeg: Math.round(v * 2) / 2 }, 'roll')}
                />
              </div>
            </DialGroup>
          </div>
        )}
      </div>

      {/* Footer: Remove cut / match / zoom */}
      <div className="s2-focus-footer">
        <ActionButton
          isQuiet
          size="S"
          data-testid="remove-punch-in"
          onPress={() => {
            edit((b) => void delete b.punchIn);
            select(
              overlay
                ? { deviceOverlayId: overlay.id, lineId: undefined, punchIn: undefined, entrance: undefined }
                : { beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined },
            );
          }}
        >
          <span className="s2-btn-inner" style={{ gap: 4, color: '#f87171' }}>
            <Trash2Icon size={12} /> {removeLabel}
          </span>
        </ActionButton>
      </div>
    </div>
  );
}
