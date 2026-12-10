import { ActionButton, Picker, PickerItem } from '@react-spectrum/s2';
import { ArrowDownToLineIcon, ArrowLeftIcon, RotateCcwIcon, Trash2Icon } from 'lucide-react';
import { resolveTurn } from '../../compositions/device3d/specs';
import { getPhoneRest } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import type {
  DeviceOverlay,
  Easing,
  Phone3DKeyframePose,
  PhoneBeat,
  PhoneRest,
} from '../../engine/schema';
import { currentResolvedBeat, resolvedBeat, resolvedDeviceOverlay, seek, select, setPlaying } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { beatName } from '../../editor/model/beats';
import { getState, toast, useEditor, useProject } from '../../editor/store';
import { deletePoseById, deviceOverlayName, editDeviceOverlay, isSwapPose } from '../../editor/timeline/deviceOverlayOps';
import { DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';
import { EASING_OPTIONS } from './EntranceInspectorS2';

/**
 * Ensures the playhead sits on a frame where the pose parameter being scrubbed visibly reflects on the canvas 1:1.
 * - For `arc` (`arcX`/`arcY`), seeks to the mid-arc peak (`e = 0.5`, where `sin(π * e) = 1`) if not already mid-transition.
 * - For target properties (`layout`, `yaw`, `pitch`, `roll`, `depth`, `opacity`), seeks to the pose's active window.
 */
export function ensurePosePreviewFrame(
  beat: PhoneBeat,
  pose: Phone3DKeyframePose,
  mode: 'target' | 'arc' = 'target',
  clipStartOverride?: number,
): void {
  const s = getState();
  if (!s.project) return;
  const clipStart =
    clipStartOverride ??
    resolvedDeviceOverlay(s.project, beat.id)?.start ??
    resolvedBeat(s.project, beat.id)?.start;
  if (clipStart === undefined) return;

  const maxRel = Math.max(0, beat.durationFrames - 1);
  const rel = s.frame - clipStart;
  const start = Math.max(0, Math.min(maxRel, pose.startFrame));
  const end = Math.max(start, Math.min(maxRel, pose.startFrame + pose.durationFrames));

  if (mode === 'arc' && pose.durationFrames > 0) {
    if (rel <= start || rel >= end) {
      const mid = Math.max(start, Math.min(maxRel, pose.startFrame + Math.round(pose.durationFrames * 0.5)));
      setPlaying(false);
      seek(clipStart + mid);
    }
    return;
  }

  // Next pose start bounds the holding window of this pose.
  const laterStarts = (beat.poses ?? [])
    .filter((p) => p.id !== pose.id && p.startFrame > pose.startFrame)
    .map((p) => p.startFrame);
  const holdEnd = laterStarts.length > 0 ? Math.min(maxRel, Math.min(...laterStarts) - 1) : maxRel;
  const winMin = Math.min(holdEnd, end);

  if (rel < start || rel > holdEnd) {
    setPlaying(false);
    seek(clipStart + winMin);
  }
}

/**
 * Selection-driven WYSIWYG inspector for a single `Phone3DKeyframePose` on a `DeviceOverlay` or `PhoneBeat`.
 * Scrubbing any timing, layout, 3D angle, depth, orbital arc, or opacity dial reflects live on canvas 1:1.
 */
export function PoseInspectorS2({
  beat,
  overlay,
  pose,
  onBack,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  pose: Phone3DKeyframePose;
  onBack: () => void;
}) {
  const project = useProject();
  const fps = project.fps;
  const formatId = useEditor((s) => s.format);
  const format = getFormat(formatId);
  const formatLabel = formatId.replace('x', ':');
  const title = overlay ? deviceOverlayName(overlay) : beatName(beat);
  const swap = isSwapPose(pose);

  // Resolve effective displayed values (falling back to preceding pose or clip rest state).
  const baseRest = getPhoneRest(beat, format);
  const turn = resolveTurn(beat.device.kind === 'webgl3d' ? beat.device.turn : undefined);
  const priorPoses = (beat.poses ?? [])
    .filter((p) => p.id !== pose.id && p.startFrame <= pose.startFrame)
    .sort((a, b) => a.startFrame - b.startFrame);

  let inheritedRest: PhoneRest = { ...baseRest };
  let inheritedYaw = turn.yawEndDeg;
  let inheritedPitch = turn.pitchEndDeg;
  let inheritedRoll = turn.rollEndDeg;
  let inheritedDepth = 0;
  let inheritedOpacity = 1;
  for (const prev of priorPoses) {
    if (prev.layout?.[formatId]) inheritedRest = { ...prev.layout[formatId]! };
    if (prev.yawDeg !== undefined) inheritedYaw = prev.yawDeg;
    if (prev.pitchDeg !== undefined) inheritedPitch = prev.pitchDeg;
    if (prev.rollDeg !== undefined) inheritedRoll = prev.rollDeg;
    if (prev.depth !== undefined) inheritedDepth = prev.depth;
    if (prev.opacity !== undefined) inheritedOpacity = prev.opacity;
  }

  const currentRest = pose.layout?.[formatId] ?? inheritedRest;
  const hasLayoutOverride = !!pose.layout?.[formatId];
  const yawDeg = pose.yawDeg ?? inheritedYaw;
  const pitchDeg = pose.pitchDeg ?? inheritedPitch;
  const rollDeg = pose.rollDeg ?? inheritedRoll;
  const depth = pose.depth ?? inheritedDepth;
  const opacity = pose.opacity ?? inheritedOpacity;
  const arcX = pose.arcX ?? 0;
  const arcY = pose.arcY ?? 0;

  const editPose = (
    fn: (target: Phone3DKeyframePose) => void,
    key: string,
    previewMode: 'target' | 'arc' | 'none' = 'target',
  ) => {
    if (previewMode !== 'none') {
      ensurePosePreviewFrame(beat, pose, previewMode, overlay?.startFrame);
    }
    const mutate = (b: { poses?: Phone3DKeyframePose[] }) => {
      const target = b.poses?.find((p) => p.id === pose.id);
      if (target) fn(target);
    };
    if (overlay) {
      editDeviceOverlay(overlay.id, mutate, `pose:${pose.id}:${key}`);
    } else {
      editBeat<PhoneBeat>(beat.id, mutate, `pose:${pose.id}:${key}`);
    }
  };

  const setLayout = (patch: Partial<PhoneRest>, key: string) => {
    editPose((p) => {
      const next: PhoneRest = { ...currentRest, ...patch };
      p.layout = { ...(p.layout ?? {}), [formatId]: next };
    }, `layout:${formatId}:${key}`);
  };

  const setStartToPlayhead = () => {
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
    editPose((p) => {
      p.startFrame = at;
    }, 'start', 'none');
  };

  const handleDelete = () => {
    if (overlay) {
      deletePoseById(overlay.id, pose.id);
    } else {
      editBeat<PhoneBeat>(beat.id, (b) => {
        if (!b.poses) return;
        b.poses = b.poses.filter((p) => p.id !== pose.id);
        if (b.poses.length === 0) delete b.poses;
      });
      select({ beatId: beat.id, poseId: undefined, lineId: undefined, punchIn: undefined, entrance: undefined });
    }
  };

  return (
    <div className="s2-inspector" data-testid="pose-inspector">
      {/* Breadcrumb back header */}
      <div className="s2-sub-header">
        <button type="button" className="s2-back-btn" onClick={onBack} data-testid="inspector-back">
          <ArrowLeftIcon size={13} />
          <span className="s2-back-label">{title}</span>
        </button>
        <span className={`s2-pill ${swap ? 's2-pill-accent' : ''}`}>{swap ? 'Swap' : 'Pose'}</span>
      </div>

      <div className="s2-scroll">
        {/* Timing & Easing */}
        <div className="s2-focus-section" data-testid="pose-timing-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Timing</span>
            <ActionButton isQuiet size="XS" onPress={setStartToPlayhead} data-testid="pose-at-playhead">
              <span className="s2-btn-inner" style={{ gap: 3 }}>
                <ArrowDownToLineIcon size={11} /> At playhead
              </span>
            </ActionButton>
          </div>
          <DialGroup testId="pose-timing-dials">
            <div className="s2-dial-grid-2">
              <DialSecondsScrub
                label="Start"
                frames={pose.startFrame}
                fps={fps}
                maxFrames={Math.max(1, beat.durationFrames - 1)}
                testId="dial-pose-start"
                onChange={(startFrame) => editPose((p) => (p.startFrame = startFrame), 'start')}
              />
              <DialSecondsScrub
                label="Duration"
                frames={pose.durationFrames}
                fps={fps}
                minFrames={0}
                maxFrames={beat.durationFrames}
                testId="dial-pose-duration"
                onChange={(durationFrames) => editPose((p) => (p.durationFrames = durationFrames), 'duration')}
              />
            </div>
          </DialGroup>
          <div className="s2-row">
            <span className="s2-row-label">Easing</span>
            <div className="s2-row-control-full" style={{ maxWidth: 185 }}>
              <Picker
                aria-label="Pose easing"
                size="S"
                selectedKey={pose.easing}
                onSelectionChange={(k) => {
                  if (k === null) return;
                  editPose((p) => (p.easing = String(k) as Easing), 'easing', 'none');
                }}
                UNSAFE_style={{ width: '100%' }}
                data-testid="pose-easing"
              >
                {EASING_OPTIONS.map((opt) => (
                  <PickerItem key={opt.value} id={opt.value}>
                    {opt.label}
                  </PickerItem>
                ))}
              </Picker>
            </div>
          </div>
        </div>

        {/* Layout per format */}
        <div className="s2-focus-section" data-testid="pose-layout-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Layout · {formatLabel}</span>
            {hasLayoutOverride && (
              <ActionButton
                isQuiet
                size="XS"
                data-testid="pose-layout-reset"
                onPress={() =>
                  editPose((p) => {
                    if (!p.layout) return;
                    delete p.layout[formatId];
                    if (Object.keys(p.layout).length === 0) delete p.layout;
                  }, 'layout-reset')
                }
              >
                <span className="s2-btn-inner" style={{ gap: 3 }}>
                  <RotateCcwIcon size={11} /> Reset
                </span>
              </ActionButton>
            )}
          </div>
          <DialGroup testId="pose-layout-dials">
            <div className="s2-dial-grid-2">
              <DialScrub
                label="X"
                value={Math.round(currentRest.cx)}
                min={0}
                max={format.width}
                step={1}
                unit="px"
                testId="dial-pose-x"
                onChange={(cx) => setLayout({ cx: Math.round(cx) }, 'x')}
              />
              <DialScrub
                label="Y"
                value={Math.round(currentRest.cy)}
                min={0}
                max={Math.round(format.height * 1.5)}
                step={1}
                unit="px"
                testId="dial-pose-y"
                onChange={(cy) => setLayout({ cy: Math.round(cy) }, 'y')}
              />
            </div>
            <DialScrub
              label="Height"
              value={Math.round(currentRest.height)}
              min={260}
              max={2400}
              step={1}
              unit="px"
              testId="dial-pose-height"
              onChange={(height) => setLayout({ height: Math.max(100, Math.round(height)) }, 'height')}
            />
          </DialGroup>
        </div>

        {/* 3D Rotation */}
        <div className="s2-focus-section" data-testid="pose-rotation-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">3D Rotation</span>
          </div>
          <DialGroup testId="pose-rotation-dials">
            <DialScrub
              label="Yaw"
              value={Number(yawDeg.toFixed(1))}
              min={-90}
              max={90}
              step={0.5}
              unit="°"
              testId="dial-pose-yaw"
              onChange={(v) => editPose((p) => (p.yawDeg = Math.round(v * 2) / 2), 'yaw')}
            />
            <div className="s2-dial-grid-2">
              <DialScrub
                label="Pitch"
                value={Number(pitchDeg.toFixed(1))}
                min={-90}
                max={90}
                step={0.5}
                unit="°"
                testId="dial-pose-pitch"
                onChange={(v) => editPose((p) => (p.pitchDeg = Math.round(v * 2) / 2), 'pitch')}
              />
              <DialScrub
                label="Roll"
                value={Number(rollDeg.toFixed(1))}
                min={-45}
                max={45}
                step={0.5}
                unit="°"
                testId="dial-pose-roll"
                onChange={(v) => editPose((p) => (p.rollDeg = Math.round(v * 2) / 2), 'roll')}
              />
            </div>
          </DialGroup>
        </div>

        {/* Depth, Orbital Arc, and Opacity */}
        <div className="s2-focus-section" style={{ borderBottom: 0 }} data-testid="pose-depth-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Depth &amp; Arc</span>
          </div>
          <DialGroup testId="pose-depth-dials">
            <div className="s2-dial-grid-2">
              <DialScrub
                label="Depth"
                value={Number(depth.toFixed(2))}
                min={-2}
                max={1}
                step={0.05}
                testId="dial-pose-depth"
                onChange={(v) => editPose((p) => (p.depth = Math.round(v * 20) / 20), 'depth')}
              />
              <DialScrub
                label="Opacity"
                value={Math.round(opacity * 100)}
                min={0}
                max={100}
                step={1}
                unit="%"
                testId="dial-pose-opacity"
                onChange={(v) => editPose((p) => (p.opacity = Math.round(v) / 100), 'opacity')}
              />
            </div>
            <div className="s2-dial-grid-2">
              <DialScrub
                label="Arc X"
                value={Number(arcX.toFixed(2))}
                min={-1.5}
                max={1.5}
                step={0.05}
                unit="×"
                testId="dial-pose-arc-x"
                onChange={(v) => editPose((p) => (p.arcX = Math.round(v * 20) / 20), 'arcX', 'arc')}
              />
              <DialScrub
                label="Arc Y"
                value={Number(arcY.toFixed(2))}
                min={-1}
                max={1}
                step={0.05}
                unit="×"
                testId="dial-pose-arc-y"
                onChange={(v) => editPose((p) => (p.arcY = Math.round(v * 20) / 20), 'arcY', 'arc')}
              />
            </div>
          </DialGroup>
        </div>
      </div>

      {/* Footer: Delete pose */}
      <div className="s2-focus-footer">
        <ActionButton isQuiet size="S" data-testid="delete-pose" onPress={handleDelete}>
          <span className="s2-btn-inner" style={{ gap: 4, color: '#f87171' }}>
            <Trash2Icon size={12} /> Delete pose
          </span>
        </ActionButton>
      </div>
    </div>
  );
}
