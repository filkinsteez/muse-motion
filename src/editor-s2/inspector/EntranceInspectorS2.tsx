import { ActionButton, SegmentedControl, SegmentedControlItem } from '@react-spectrum/s2';
import { ArrowLeftIcon, ArrowRightIcon, RotateCcwIcon } from 'lucide-react';
import { punchInMode } from '../../compositions/device/motion';
import { DEFAULT_TURN, resolveTurn } from '../../compositions/device3d/specs';
import type { DeviceOverlay, FormatId, Phone3DTurn, PhoneBeat, PhoneMove, PhonePunchIn } from '../../engine/schema';
import { resolvedBeat, resolvedDeviceOverlay, seek, select, setPlaying } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { beatName } from '../../editor/model/beats';
import { getState, useProject } from '../../editor/store';
import { deviceOverlayName, editDeviceOverlay } from '../../editor/timeline/deviceOverlayOps';
import { DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';
import { EasingField } from '../components/EasingPicker';
import { entranceOffTimeline, useFallbackTiming, withEntranceDirection } from './timelineTiming';

const DIRECTIONS: { value: PhoneMove['direction']; label: string }[] = [
  { value: 'bottom', label: 'Bottom' },
  { value: 'top', label: 'Top' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'none', label: 'None' },
];

function hasExplicitPunchTilt(punchIn: PhonePunchIn, formatId: FormatId): boolean {
  const ov = punchIn.formats?.[formatId];
  return (
    ov?.yawDeg !== undefined ||
    ov?.pitchDeg !== undefined ||
    ov?.rollDeg !== undefined ||
    punchIn.yawDeg !== undefined ||
    punchIn.pitchDeg !== undefined ||
    punchIn.rollDeg !== undefined
  );
}

/**
 * Ensures the playhead sits on a frame where the 3D turn parameter being scrubbed actually controls
 * the visible phone pose. Leaves the playhead untouched when it is already inside that active window.
 */
export function ensureTurnPreviewFrame(beat: PhoneBeat, key: keyof Phone3DTurn, clipStartOverride?: number): void {
  const s = getState();
  if (!s.project) return;
  const clipStart =
    clipStartOverride ??
    resolvedBeat(s.project, beat.id)?.start ??
    resolvedDeviceOverlay(s.project, beat.id)?.start;
  if (clipStart === undefined) return;

  const maxRel = Math.max(0, beat.durationFrames - 1);
  const rel = s.frame - clipStart;

  if (key === 'yawStartDeg' || key === 'pitchStartDeg' || key === 'rollStartDeg') {
    if (beat.entrance.direction === 'none') return;
    const winStart = Math.min(maxRel, beat.entrance.startFrame + 2);
    const winEnd = Math.min(
      maxRel,
      Math.max(winStart, beat.entrance.startFrame + Math.round(beat.entrance.durationFrames * 0.7)),
    );
    if (rel < winStart || rel > winEnd) {
      const target = Math.max(
        0,
        Math.min(maxRel, beat.entrance.startFrame + Math.max(2, Math.round(beat.entrance.durationFrames * 0.3))),
      );
      setPlaying(false);
      seek(clipStart + target);
    }
    return;
  }

  if (key === 'yawEndDeg' || key === 'pitchEndDeg' || key === 'rollEndDeg') {
    const settle = beat.entrance.direction === 'none' ? 0 : beat.entrance.startFrame + beat.entrance.durationFrames;
    const punchIn = beat.punchIn;
    const ramp = punchIn && punchInMode(punchIn) === 'match' ? (punchIn.rampFrames ?? 6) : 0;
    const punchTilted = !!punchIn && hasExplicitPunchTilt(punchIn, s.format);

    const rawWidePreview = punchIn
      ? Math.min(Math.max(settle, 0), Math.max(0, punchIn.startFrame - ramp - 1))
      : settle;
    const exitLimit =
      beat.exit && beat.exit.direction !== 'none' ? Math.max(0, Math.min(maxRel, beat.exit.startFrame - 1)) : maxRel;
    const wideMax = punchTilted
      ? Math.min(exitLimit, Math.max(0, Math.min(maxRel, punchIn.startFrame - ramp - 1)))
      : exitLimit;
    const widePreview = Math.max(0, Math.min(wideMax, rawWidePreview));
    const wideMin = Math.min(Math.max(0, Math.min(maxRel, settle)), widePreview);

    if (rel < wideMin || rel > wideMax) {
      setPlaying(false);
      seek(clipStart + widePreview);
    }
  }
}

/** Seeks halfway into the entrance unless the playhead is already mid-entrance, so reshaping its easing shows on canvas. */
export function ensureEntrancePreviewFrame(beat: PhoneBeat, clipStartOverride?: number): void {
  const s = getState();
  if (!s.project || beat.entrance.direction === 'none' || beat.entrance.durationFrames <= 0) return;
  const clipStart =
    clipStartOverride ??
    resolvedBeat(s.project, beat.id)?.start ??
    resolvedDeviceOverlay(s.project, beat.id)?.start;
  if (clipStart === undefined) return;

  const maxRel = Math.max(0, beat.durationFrames - 1);
  const from = Math.min(maxRel, beat.entrance.startFrame);
  const to = Math.min(maxRel, beat.entrance.startFrame + beat.entrance.durationFrames);
  const rel = s.frame - clipStart;
  if (rel > from && rel < to) return;
  setPlaying(false);
  seek(clipStart + from + Math.round((to - from) / 2));
}

/**
 * Focused inspector when a Phone beat's or Device overlay's `In` entrance pill is selected on the timeline.
 * Shows Direction, Easing, 3D Wide/Rest angle + Start angle + Drift (when 3D device), and Screen starts. Start and
 * length are set by dragging and trimming the In pill; only an entrance the timeline can't show gets Start/Duration dials.
 */
export function EntranceInspectorS2({
  beat,
  overlay,
  onBack,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  onBack: () => void;
}) {
  const fps = useProject().fps;
  const edit = (fn: (b: PhoneBeat) => void, key?: string) => {
    if (overlay) {
      editDeviceOverlay(overlay.id, (o) => fn(o as unknown as PhoneBeat), key);
    } else {
      editBeat<PhoneBeat>(beat.id, fn, key);
    }
  };
  const { entrance, device } = beat;
  const settle = entrance.startFrame + entrance.durationFrames;
  const title = overlay ? deviceOverlayName(overlay) : beatName(beat);
  const fallbackTiming = useFallbackTiming(`${beat.id}:entrance`, entranceOffTimeline(entrance, beat.durationFrames));

  const turn = device.kind === 'webgl3d' ? resolveTurn(device.turn) : null;
  const setTurn = (key: keyof Phone3DTurn, value: number) => {
    ensureTurnPreviewFrame(beat, key, overlay?.startFrame);
    edit((b) => {
      if (b.device.kind !== 'webgl3d') return;
      const next: Phone3DTurn = { ...b.device.turn, [key]: value };
      if (value === DEFAULT_TURN[key]) delete next[key];
      if (Object.keys(next).length) b.device.turn = next;
      else delete b.device.turn;
    }, `turn:${key}`);
  };

  return (
    <div className="s2-inspector" data-testid="entrance-inspector">
      {/* Breadcrumb back header */}
      <div className="s2-sub-header">
        <button type="button" className="s2-back-btn" onClick={onBack} data-testid="inspector-back">
          <ArrowLeftIcon size={13} />
          <span className="s2-back-label">{title}</span>
        </button>
        <span className="s2-pill">In</span>
      </div>

      <div className="s2-scroll">
        {/* Direction & Easing */}
        <div className="s2-focus-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">From</span>
          </div>
          <SegmentedControl
            aria-label="Entrance direction"
            isJustified
            UNSAFE_className="s2-seg-compact"
            UNSAFE_style={{ width: '100%' }}
            selectedKey={entrance.direction}
            onSelectionChange={(k) =>
              edit((b) => {
                b.entrance = withEntranceDirection(b.entrance, String(k) as PhoneMove['direction'], b.durationFrames, fps);
              }, 'entrance')
            }
            data-testid="entrance-direction"
          >
            {DIRECTIONS.map((d) => (
              <SegmentedControlItem key={d.value} id={d.value}>
                {d.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>

          {entrance.direction !== 'none' && (
            <>
              {fallbackTiming && (
                <DialGroup testId="entrance-timing-dials">
                  <div className="s2-dial-grid-2">
                    <DialSecondsScrub
                      label="Start"
                      frames={entrance.startFrame}
                      fps={fps}
                      maxFrames={beat.durationFrames}
                      testId="dial-entrance-start"
                      onChange={(startFrame) => edit((b) => (b.entrance = { ...b.entrance, startFrame }), 'entrance-start')}
                    />
                    <DialSecondsScrub
                      label="Duration"
                      frames={entrance.durationFrames}
                      fps={fps}
                      minFrames={1}
                      maxFrames={beat.durationFrames}
                      testId="dial-entrance-duration"
                      onChange={(durationFrames) => edit((b) => (b.entrance = { ...b.entrance, durationFrames }), 'entrance-dur')}
                    />
                  </div>
                </DialGroup>
              )}
              <EasingField
                ariaLabel="Entrance easing"
                value={entrance.easing}
                onChange={(easing, source) => {
                  if (source === 'curve') ensureEntrancePreviewFrame(beat, overlay?.startFrame);
                  edit((b) => {
                    b.entrance = { ...b.entrance, easing };
                  }, 'entrance-easing');
                }}
                testId="entrance-easing"
              />
            </>
          )}
        </div>

        {/* 3D Rotation: Wide/Rest angle (on-screen) + Start angle (entrance) + Drift */}
        {device.kind === 'webgl3d' && turn && (
          <div className="s2-focus-section" data-testid="entrance-3d-turn">
            <div className="s2-subhead" style={{ flexWrap: 'wrap', rowGap: 2 }}>
              <span className="s2-subhead-label">{beat.punchIn ? 'Wide angle (before cut)' : 'Rest angle'}</span>
              {(beat.punchIn || device.turn) && (
                <div className="s2-subhead-actions" style={{ marginLeft: 'auto' }}>
                  {beat.punchIn && (
                    <ActionButton
                      isQuiet
                      size="XS"
                      onPress={() =>
                        select(
                          overlay
                            ? { deviceOverlayId: overlay.id, lineId: undefined, punchIn: true, entrance: undefined }
                            : { beatId: beat.id, lineId: undefined, punchIn: true, entrance: undefined },
                        )
                      }
                      data-testid="entrance-closeup-angle-link"
                    >
                      <span className="s2-btn-inner" style={{ gap: 3 }}>
                        Close-up angle <ArrowRightIcon size={11} />
                      </span>
                    </ActionButton>
                  )}
                  {device.turn && (
                    <ActionButton
                      isQuiet
                      size="XS"
                      onPress={() =>
                        edit((b) => {
                          if (b.device.kind === 'webgl3d') delete b.device.turn;
                        })
                      }
                      data-testid="entrance-turn-reset"
                    >
                      <span className="s2-btn-inner" style={{ gap: 3 }}>
                        <RotateCcwIcon size={11} /> Reset
                      </span>
                    </ActionButton>
                  )}
                </div>
              )}
            </div>

            <DialGroup>
              <DialScrub
                label="Yaw"
                value={Number(turn.yawEndDeg.toFixed(1))}
                min={-90}
                max={90}
                step={0.5}
                unit="°"
                testId="dial-entrance-yaw"
                onChange={(v) => setTurn('yawEndDeg', Math.round(v * 2) / 2)}
              />
              <div className="s2-dial-grid-2">
                <DialScrub
                  label="Pitch"
                  value={Number(turn.pitchEndDeg.toFixed(1))}
                  min={-90}
                  max={90}
                  step={0.5}
                  unit="°"
                  testId="dial-entrance-pitch"
                  onChange={(v) => setTurn('pitchEndDeg', Math.round(v * 2) / 2)}
                />
                <DialScrub
                  label="Roll"
                  value={Number(turn.rollEndDeg.toFixed(1))}
                  min={-45}
                  max={45}
                  step={0.5}
                  unit="°"
                  testId="dial-entrance-roll"
                  onChange={(v) => setTurn('rollEndDeg', Math.round(v * 2) / 2)}
                />
              </div>
              <DialScrub
                label="Drift"
                value={Number(turn.holdFloatDeg.toFixed(1))}
                min={0}
                max={5}
                step={0.1}
                unit="°"
                testId="dial-entrance-drift"
                onChange={(v) => setTurn('holdFloatDeg', Math.round(v * 10) / 10)}
              />
            </DialGroup>

            {entrance.direction !== 'none' && (
              <>
                <div className="s2-subhead" style={{ marginTop: 4 }}>
                  <span className="s2-subhead-label">Start angle</span>
                </div>
                <DialGroup>
                  <DialScrub
                    label="Start Yaw"
                    value={Math.round(turn.yawStartDeg)}
                    min={-90}
                    max={90}
                    step={1}
                    unit="°"
                    testId="dial-entrance-start-yaw"
                    onChange={(v) => setTurn('yawStartDeg', Math.round(v))}
                  />
                  <div className="s2-dial-grid-2">
                    <DialScrub
                      label="Start Pitch"
                      value={Math.round(turn.pitchStartDeg)}
                      min={-90}
                      max={90}
                      step={1}
                      unit="°"
                      testId="dial-entrance-start-pitch"
                      onChange={(v) => setTurn('pitchStartDeg', Math.round(v))}
                    />
                    <DialScrub
                      label="Start Roll"
                      value={Math.round(turn.rollStartDeg)}
                      min={-45}
                      max={45}
                      step={1}
                      unit="°"
                      testId="dial-entrance-start-roll"
                      onChange={(v) => setTurn('rollStartDeg', Math.round(v))}
                    />
                  </div>
                </DialGroup>
              </>
            )}
          </div>
        )}

        {/* Screen starts */}
        <div className="s2-focus-section" style={{ borderBottom: 0 }}>
          <div className="s2-subhead">
            <span className="s2-subhead-label">Screen clock</span>
            {beat.screenStartFrame !== settle && (
              <ActionButton isQuiet size="XS" onPress={() => edit((b) => (b.screenStartFrame = settle))} data-testid="entrance-when-lands">
                When it lands
              </ActionButton>
            )}
          </div>
          <DialGroup>
            <DialSecondsScrub
              label="Screen starts"
              frames={beat.screenStartFrame}
              fps={fps}
              maxFrames={beat.durationFrames}
              testId="dial-entrance-screen-start"
              onChange={(v) => edit((b) => (b.screenStartFrame = v), 'screenStart')}
            />
          </DialGroup>
        </div>
      </div>
    </div>
  );
}
