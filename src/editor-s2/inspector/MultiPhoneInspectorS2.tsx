import { ActionButton, ColorSwatch, ColorSwatchPicker, SegmentedControl, SegmentedControlItem } from '@react-spectrum/s2';
import { SmartphoneIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_FINISH, finishSwatchHex } from '../../compositions/device3d/specs';
import type { DeviceOverlay, PhoneMove, Project } from '../../engine/schema';
import { clearDeviceOverlayGroup, select, toggleDeviceOverlaySelection } from '../../editor/actions';
import { getState, useEditor, useProject } from '../../editor/store';
import {
  deleteDeviceOverlaysByIds,
  editDeviceOverlays,
  ensureGroupEntrancePreviewFrame,
  ensureGroupPreviewFrame,
  overlaysByIds,
  retimeDeviceOverlays,
} from '../../editor/timeline/deviceOverlayGroupOps';
import { deviceOverlayName } from '../../editor/timeline/deviceOverlayOps';
import { DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';
import { EasingField } from '../components/EasingPicker';
import { DIRECTIONS, FINISHES } from './PhoneClipS2';

/** A segmented-control key and a swatch color that match no option, so a mixed group shows nothing selected. */
const MIXED_KEY = '__mixed__';
const MIXED_SWATCH = '#00000000';

/** The first value (the primary phone's when it has one) and whether any other value differs from it. */
function sharedValue<T>(values: readonly T[]): { value: T; mixed: boolean } | null {
  if (values.length === 0) return null;
  const value = values[0]!;
  return { value, mixed: values.some((v) => v !== value) };
}

function isDirection(key: string): key is PhoneMove['direction'] {
  return DIRECTIONS.some((d) => d.value === key);
}

let retimeSeq = 0;

/** One Timing-dial gesture: the phones as they were when it began, and the project its last edit produced. */
interface RetimeSession {
  base: DeviceOverlay[];
  groupKey: string;
  key: string;
  applied: Project | null;
}

/**
 * Focused Spectrum 2 inspector when 2+ phones (Device track clips) are selected: only what makes sense to edit
 * together. Values that differ read "Mixed"; every edit applies to all selected phones as one undo step.
 */
export function MultiPhoneInspectorS2({ overlays }: { overlays: DeviceOverlay[] }) {
  const project = useProject();
  const primaryId = useEditor((s) => s.selection.deviceOverlayId);
  const fps = project.fps;
  const ids = overlays.map((o) => o.id);
  const groupKey = [...ids].sort().join(',');
  const primary = overlays.find((o) => o.id === primaryId) ?? overlays[0]!;
  const primaryFirst = [primary, ...overlays.filter((o) => o !== primary)];

  const groupStart = Math.min(...overlays.map((o) => o.startFrame));
  const groupEnd = Math.max(...overlays.map((o) => o.startFrame + o.durationFrames));
  const shortest = Math.min(...overlays.map((o) => o.durationFrames));

  const finish = sharedValue(primaryFirst.flatMap((o) => (o.device.kind === 'webgl3d' ? [o.device.finish ?? DEFAULT_FINISH] : [])));
  const finishOption = finish ? (FINISHES.find((f) => f.id === finish.value) ?? FINISHES[0]!) : null;

  const direction = sharedValue(primaryFirst.map((o) => o.entrance.direction))!;
  const moving = primaryFirst.filter((o) => o.entrance.direction !== 'none');
  const entranceStart = sharedValue(moving.map((o) => o.entrance.startFrame));
  const entranceDuration = sharedValue(moving.map((o) => o.entrance.durationFrames));
  const easing = sharedValue(moving.map((o) => o.entrance.easing));

  // The Timing dial reads 100% for the group's current timing. A scrub retimes the snapshot taken when it began and ends
  // when the pointer is released, the selection changes, or the project changes from anywhere else (undo, other edits).
  const [retimePct, setRetimePct] = useState(100);
  const retimeSession = useRef<RetimeSession | null>(null);
  useEffect(() => {
    const session = retimeSession.current;
    if (!session || (session.applied === project && session.groupKey === groupKey)) return;
    retimeSession.current = null;
    setRetimePct(100);
  }, [project, groupKey]);
  useEffect(() => {
    let timer = 0;
    const onRelease = () => {
      if (!retimeSession.current) return;
      window.clearTimeout(timer);
      // after the dial's own pointerup handler, which may still commit a click-to-value
      timer = window.setTimeout(() => {
        retimeSession.current = null;
        setRetimePct(100);
      });
    };
    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('pointercancel', onRelease, true);
    return () => {
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onRelease, true);
      window.clearTimeout(timer);
    };
  }, []);

  const retime = (pct: number) => {
    const p = getState().project;
    if (!p) return;
    let session = retimeSession.current;
    if (!session || session.groupKey !== groupKey) {
      session = {
        base: overlaysByIds(p, ids).map((o) => structuredClone(o)),
        groupKey,
        key: `device-overlays:${groupKey}:retime:${++retimeSeq}`,
        applied: p,
      };
      retimeSession.current = session;
    }
    const applied = retimeDeviceOverlays(session.base, pct / 100, 'start', { key: session.key });
    session.applied = getState().project;
    setRetimePct(Math.round(applied * 100));
    ensureGroupPreviewFrame(ids, primary.id);
  };

  const editEntrance = (patch: Partial<PhoneMove>, key: string) => {
    editDeviceOverlays(
      ids,
      (o) => {
        o.entrance = { ...o.entrance, ...patch };
      },
      key,
    );
    ensureGroupEntrancePreviewFrame(ids, primary.id);
  };

  return (
    <div className="s2-inspector" data-testid="multi-phone-inspector" data-inspector-kind="multi-device-overlay">
      <div className="s2-beat-header" data-testid="multi-phone-header">
        <div
          className="s2-beat-icon"
          aria-hidden
          style={{ background: 'rgba(47, 142, 168, 0.16)', borderColor: 'rgba(47, 142, 168, 0.35)', color: '#9ee6ff' }}
        >
          <SmartphoneIcon size={13} />
        </div>
        <span className="s2-multi-title s2-tabular" data-testid="multi-phone-count">
          {overlays.length} phones selected
        </span>
        <button
          type="button"
          className="s2-icon-btn"
          aria-label={`Delete ${overlays.length} phones`}
          title={`Delete ${overlays.length} phones`}
          data-testid="multi-phone-delete"
          onClick={() => deleteDeviceOverlaysByIds(ids)}
        >
          <Trash2Icon size={13} />
        </button>
      </div>

      <div className="s2-scroll">
        <div className="s2-focus-section" data-testid="multi-phone-timing">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Timing</span>
          </div>
          <DialGroup testId="multi-phone-timing-dials">
            <DialScrub
              label="Timing"
              value={retimePct}
              min={25}
              max={200}
              step={1}
              unit="%"
              testId="dial-multi-phone-retime"
              onChange={retime}
            />
          </DialGroup>
          <div className="s2-multi-hint" data-testid="multi-phone-span">
            f{groupStart}–f{groupEnd} · drag to move · drag edges to trim, ⌥ to retime
          </div>
        </div>

        {finish && finishOption && (
          <div className="s2-focus-section" data-testid="multi-phone-finish-section">
            <div className="s2-subhead">
              <span className="s2-subhead-label">Finish</span>
              <span className="s2-finish-name" data-testid="multi-phone-finish-label" style={{ maxWidth: 168, textAlign: 'right' }}>
                {finish.mixed ? 'Mixed' : finishOption.label}
              </span>
            </div>
            <div style={{ height: 54, display: 'flex', alignItems: 'center' }}>
              <ColorSwatchPicker
                aria-label="Phone finish"
                size="S"
                rounding="full"
                density="compact"
                value={finish.mixed ? MIXED_SWATCH : finishOption.hex}
                UNSAFE_style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 24px)', gap: 6, width: 144 }}
                onChange={(color) => {
                  const hex = color.toString('hex').toLowerCase();
                  const match = FINISHES.find((f) => f.hex.toLowerCase() === hex);
                  if (!match) return;
                  editDeviceOverlays(ids, (o) => {
                    if (o.device.kind === 'webgl3d') o.device.finish = match.id;
                  });
                  ensureGroupPreviewFrame(ids, primary.id);
                }}
              >
                {FINISHES.map((f) => (
                  <ColorSwatch key={f.id} color={f.hex} aria-label={f.label} />
                ))}
              </ColorSwatchPicker>
            </div>
          </div>
        )}

        <div className="s2-focus-section" data-testid="multi-phone-entrance">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Entrance</span>
            {direction.mixed && <span className="s2-mixed-note">Mixed</span>}
          </div>
          <SegmentedControl
            aria-label="Entrance direction"
            isJustified
            UNSAFE_className="s2-seg-compact"
            UNSAFE_style={{ width: '100%' }}
            selectedKey={direction.mixed ? MIXED_KEY : direction.value}
            onSelectionChange={(k) => {
              const next = String(k);
              if (isDirection(next)) editEntrance({ direction: next }, 'entrance');
            }}
            data-testid="multi-phone-entrance-direction"
          >
            {DIRECTIONS.map((d) => (
              <SegmentedControlItem key={d.value} id={d.value}>
                {d.label}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          {entranceStart && entranceDuration && easing && (
            <>
              <DialGroup testId="multi-phone-entrance-dials">
                <div className="s2-dial-grid-2">
                  <DialSecondsScrub
                    label="Start"
                    frames={entranceStart.value}
                    fps={fps}
                    maxFrames={shortest}
                    mixed={entranceStart.mixed}
                    testId="dial-multi-phone-entrance-start"
                    onChange={(startFrame) => editEntrance({ startFrame }, 'entrance-start')}
                  />
                  <DialSecondsScrub
                    label="Duration"
                    frames={entranceDuration.value}
                    fps={fps}
                    minFrames={1}
                    maxFrames={shortest}
                    mixed={entranceDuration.mixed}
                    testId="dial-multi-phone-entrance-duration"
                    onChange={(durationFrames) => editEntrance({ durationFrames }, 'entrance-dur')}
                  />
                </div>
              </DialGroup>
              <EasingField
                ariaLabel="Entrance easing"
                value={easing.value}
                mixed={easing.mixed}
                onChange={(next) => editEntrance({ easing: next }, 'entrance-easing')}
                testId="multi-phone-entrance-easing"
              />
            </>
          )}
        </div>

        <div className="s2-focus-section" data-testid="multi-phone-list-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Selected</span>
            <ActionButton isQuiet size="XS" onPress={() => clearDeviceOverlayGroup()} data-testid="multi-phone-clear">
              Clear
            </ActionButton>
          </div>
          <div className="s2-multi-list" data-testid="multi-phone-list">
            {overlays.map((o) => {
              const name = deviceOverlayName(o);
              return (
                <div key={o.id} className="s2-multi-row" data-testid={`multi-phone-item-${o.id}`}>
                  <button
                    type="button"
                    className="s2-multi-row-main"
                    onClick={() => {
                      select({ deviceOverlayId: o.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
                      ensureGroupPreviewFrame([o.id], o.id);
                    }}
                  >
                    <span
                      className="s2-multi-swatch"
                      aria-hidden
                      style={{ background: o.device.kind === 'webgl3d' ? finishSwatchHex(o.device.finish) : '#71717a' }}
                    />
                    <span className="s2-multi-row-text">
                      <span className="s2-multi-speaker">{name}</span>
                    </span>
                    <span className="s2-multi-coords">
                      f{o.startFrame}–f{o.startFrame + o.durationFrames}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="s2-icon-btn"
                    aria-label={`Remove ${name} from selection`}
                    data-testid={`multi-phone-remove-${o.id}`}
                    onClick={() => toggleDeviceOverlaySelection(o.id)}
                  >
                    <XIcon size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
