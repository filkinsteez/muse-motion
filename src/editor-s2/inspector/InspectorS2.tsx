import { ActionButton, Tab, TabList, TabPanel, Tabs } from '@react-spectrum/s2';
import { MessagesSquareIcon, SmartphoneIcon, Trash2Icon, TypeIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Beat, DeviceOverlay } from '../../engine/schema';
import { deviceOverlayAsPhoneBeat } from '../../engine/timeline';
import { resolvedBeat, select } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { BEAT_TYPE_LABEL, beatConversationId } from '../../editor/model/beats';
import { findConversation } from '../../editor/model/edit';
import { useEditor, useProject } from '../../editor/store';
import { setBeatEnabled } from '../../editor/timeline/beatOps';
import {
  deleteDeviceOverlayById,
  editDeviceOverlay,
  setDeviceOverlayEnabled,
} from '../../editor/timeline/deviceOverlayOps';
import { overlaysByIds } from '../../editor/timeline/deviceOverlayGroupOps';
import { ErrorBoundary } from '../../editor/ui/panel';
import { InlineSecondsField } from '../components/DialScrub';
import { CardClipS2 } from './CardClipS2';
import { EntranceInspectorS2 } from './EntranceInspectorS2';
import { MessageInspectorS2 } from './MessageInspectorS2';
import { MultiMessageInspectorS2 } from './MultiMessageInspectorS2';
import { MultiPhoneInspectorS2 } from './MultiPhoneInspectorS2';
import { PhoneClipS2 } from './PhoneClipS2';
import { PoseInspectorS2 } from './PoseInspectorS2';
import { PunchInInspectorS2 } from './PunchInInspectorS2';
import { SceneClipS2 } from './SceneClipS2';
import { ScriptTabS2 } from './ScriptTabS2';

const TYPE_ICON = {
  phone: SmartphoneIcon,
  scene: MessagesSquareIcon,
  card: TypeIcon,
} as const;

export function InspectorS2() {
  const project = useProject();
  const selection = useEditor((s) => s.selection);
  const selectedLineIds = useEditor((s) => s.selectedLineIds);
  const deviceOverlay = selection.deviceOverlayId
    ? (project.deviceOverlays ?? []).find((o) => o.id === selection.deviceOverlayId)
    : undefined;
  const beat = !deviceOverlay ? project.beats.find((b) => b.id === selection.beatId) : undefined;
  const [tab, setTab] = useState<'clip' | 'script'>('clip');
  // True only when the user explicitly opened the full Script list ("Script" tab or "All lines")
  // so editing inside ScriptTabS2 doesn't bounce them into the single-message view.
  const [browsingAllLines, setBrowsingAllLines] = useState(false);
  const internalScriptFocusRef = useRef(false);

  const overlayThreadConvId = deviceOverlay?.screen.find((s) => s.kind === 'thread')?.conversation;
  const conversationId = deviceOverlay ? overlayThreadConvId : beatConversationId(beat);
  const conversation = conversationId ? findConversation(project, conversationId) : undefined;
  const hasScript = conversationId !== undefined;
  const lineCount = conversation?.lines.length ?? 0;

  // Whenever an external click selects a cue (timeline / stage), entrance pill, or punch-in marker, exit Script-list browsing
  useEffect(() => {
    if (internalScriptFocusRef.current) {
      internalScriptFocusRef.current = false;
      return;
    }
    if (selection.lineId || selectedLineIds.length > 0 || selection.punchIn || selection.entrance || selection.poseId) {
      setBrowsingAllLines(false);
    }
  }, [
    selection.beatId,
    selection.deviceOverlayId,
    selection.conversationId,
    selection.lineId,
    selectedLineIds,
    selection.punchIn,
    selection.entrance,
    selection.poseId,
  ]);

  // Reset to Clip tab when switching to a clip with no dialogue
  useEffect(() => {
    if (!hasScript && tab !== 'clip') {
      setTab('clip');
      setBrowsingAllLines(false);
    }
  }, [hasScript, tab]);

  // 0. Multi-phone Inspector (2+ Device track clips shift-selected together)
  const groupOverlays = selection.deviceOverlayIds ? overlaysByIds(project, selection.deviceOverlayIds) : [];
  if (groupOverlays.length > 1) {
    return (
      <ErrorBoundary label="Multi-phone inspector" resetKey="multi-phone">
        <MultiPhoneInspectorS2 overlays={groupOverlays} />
      </ErrorBoundary>
    );
  }

  // 1. Device Overlay Inspector (when a clip on the separate Device track is selected)
  if (deviceOverlay) {
    const asPhone = deviceOverlayAsPhoneBeat(deviceOverlay);

    if (selection.poseId) {
      const selectedPose = deviceOverlay.poses?.find((p) => p.id === selection.poseId);
      if (selectedPose) {
        return (
          <ErrorBoundary label="Device pose inspector" resetKey={`${deviceOverlay.id}:pose:${selectedPose.id}`}>
            <PoseInspectorS2
              beat={asPhone}
              overlay={deviceOverlay}
              pose={selectedPose}
              onBack={() => {
                setBrowsingAllLines(false);
                setTab('clip');
                select({
                  deviceOverlayId: deviceOverlay.id,
                  lineId: undefined,
                  punchIn: undefined,
                  entrance: undefined,
                  poseId: undefined,
                });
              }}
            />
          </ErrorBoundary>
        );
      }
    }

    if (selection.entrance) {
      return (
        <ErrorBoundary label="Device entrance inspector" resetKey={`${deviceOverlay.id}:entrance`}>
          <EntranceInspectorS2
            beat={asPhone}
            overlay={deviceOverlay}
            onBack={() => {
              setBrowsingAllLines(false);
              setTab('clip');
              select({
                deviceOverlayId: deviceOverlay.id,
                lineId: undefined,
                punchIn: undefined,
                entrance: undefined,
                poseId: undefined,
              });
            }}
          />
        </ErrorBoundary>
      );
    }

    if (selection.punchIn && deviceOverlay.punchIn) {
      return (
        <ErrorBoundary label="Device punch-in inspector" resetKey={`${deviceOverlay.id}:punchIn`}>
          <PunchInInspectorS2
            beat={asPhone}
            overlay={deviceOverlay}
            onBack={() => {
              setBrowsingAllLines(false);
              setTab('clip');
              select({
                deviceOverlayId: deviceOverlay.id,
                lineId: undefined,
                punchIn: undefined,
                entrance: undefined,
                poseId: undefined,
              });
            }}
          />
        </ErrorBoundary>
      );
    }

    return (
      <div className="s2-inspector" data-testid="inspector" data-inspector-kind="device-overlay">
        <DeviceOverlayHeaderS2 overlay={deviceOverlay} />
        <ErrorBoundary label="Device overlay inspector" resetKey={deviceOverlay.id}>
          {hasScript ? (
            <Tabs
              aria-label="Device overlay inspector sections"
              density="compact"
              selectedKey={tab}
              onSelectionChange={(k) => {
                const next = String(k) as 'clip' | 'script';
                setTab(next);
                setBrowsingAllLines(next === 'script');
                if (next === 'clip') {
                  select({ deviceOverlayId: deviceOverlay.id, lineId: undefined, punchIn: undefined, entrance: undefined });
                }
              }}
              UNSAFE_className="s2-inspector-tabs"
            >
              <div className="s2-inspector-tablist-wrap">
                <TabList>
                  <Tab id="clip" data-testid="tab-clip">
                    Device
                  </Tab>
                  <Tab id="script" data-testid="tab-script">
                    Script
                    <span className="s2-tab-count">{lineCount}</span>
                  </Tab>
                </TabList>
              </div>
              <TabPanel id="clip" UNSAFE_className="s2-inspector-tabpanel">
                <PhoneClipS2
                  beat={asPhone}
                  overlay={deviceOverlay}
                  onEditScript={() => {
                    setBrowsingAllLines(true);
                    setTab('script');
                  }}
                />
              </TabPanel>
              <TabPanel id="script" UNSAFE_className="s2-inspector-tabpanel">
                <ScriptTabS2
                  beat={asPhone}
                  conversationId={conversationId}
                  thread
                  onInternalLineFocus={() => {
                    internalScriptFocusRef.current = true;
                  }}
                />
              </TabPanel>
            </Tabs>
          ) : (
            <div className="s2-scroll">
              <PhoneClipS2
                beat={asPhone}
                overlay={deviceOverlay}
                onEditScript={() => {
                  setBrowsingAllLines(true);
                  setTab('script');
                }}
              />
            </div>
          )}
        </ErrorBoundary>
      </div>
    );
  }

  if (!beat) {
    return (
      <div className="s2-inspector" data-testid="inspector">
        <div style={{ padding: '48px 16px', textAlign: 'center', color: '#71717a', fontSize: 12 }}>
          Select a clip in the timeline.
        </div>
      </div>
    );
  }

  // A0. Focused Multi-Message Inspector when 2+ cues/bubbles are selected (outside Script list)
  if (!browsingAllLines && selectedLineIds.length > 1) {
    const conv =
      (selection.conversationId ? findConversation(project, selection.conversationId) : undefined) ?? conversation;
    const selectedSet = new Set(selectedLineIds);
    const selectedLines = conv ? conv.lines.filter((l) => selectedSet.has(l.id)) : [];
    if (conv && selectedLines.length > 1) {
      return (
        <ErrorBoundary label="Multi-message inspector" resetKey={`${beat.id}:multi`}>
          <MultiMessageInspectorS2
            beat={beat}
            conversation={conv}
            lines={selectedLines}
            onBack={() => {
              setBrowsingAllLines(false);
              setTab('clip');
              select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined });
            }}
            onAllLines={() => {
              setBrowsingAllLines(true);
              setTab('script');
            }}
          />
        </ErrorBoundary>
      );
    }
  }

  // A. Focused Message Inspector when a dialogue cue/bubble is selected (outside Script list)
  if (!browsingAllLines && selection.lineId) {
    const conv =
      (selection.conversationId ? findConversation(project, selection.conversationId) : undefined) ?? conversation;
    const lineIndex = conv ? conv.lines.findIndex((l) => l.id === selection.lineId) : -1;
    const line = conv && lineIndex >= 0 ? conv.lines[lineIndex] : undefined;
    if (conv && line) {
      return (
        <ErrorBoundary label="Message inspector" resetKey={`${beat.id}:${line.id}`}>
          <MessageInspectorS2
            beat={beat}
            conversation={conv}
            line={line}
            lineIndex={lineIndex}
            onBack={() => {
              setBrowsingAllLines(false);
              setTab('clip');
              select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined });
            }}
            onAllLines={() => {
              setBrowsingAllLines(true);
              setTab('script');
            }}
          />
        </ErrorBoundary>
      );
    }
  }

  // B0. Focused Pose Inspector when a Phone beat's pose pill is selected
  if (beat.type === 'phone' && selection.poseId) {
    const selectedPose = beat.poses?.find((p) => p.id === selection.poseId);
    if (selectedPose) {
      return (
        <ErrorBoundary label="Pose inspector" resetKey={`${beat.id}:pose:${selectedPose.id}`}>
          <PoseInspectorS2
            beat={beat}
            pose={selectedPose}
            onBack={() => {
              setBrowsingAllLines(false);
              setTab('clip');
              select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined, poseId: undefined });
            }}
          />
        </ErrorBoundary>
      );
    }
  }

  // B. Focused Entrance Inspector when a Phone beat's In pill is selected
  if (beat.type === 'phone' && selection.entrance) {
    return (
      <ErrorBoundary label="Entrance inspector" resetKey={`${beat.id}:entrance`}>
        <EntranceInspectorS2
          beat={beat}
          onBack={() => {
            setBrowsingAllLines(false);
            setTab('clip');
            select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined });
          }}
        />
      </ErrorBoundary>
    );
  }

  // C. Focused Cut / Match / Zoom Punch-in Inspector when the punch-in marker is selected
  if (beat.type === 'phone' && selection.punchIn && beat.punchIn) {
    return (
      <ErrorBoundary label="Punch-in inspector" resetKey={`${beat.id}:punchIn`}>
        <PunchInInspectorS2
          beat={beat}
          onBack={() => {
            setBrowsingAllLines(false);
            setTab('clip');
            select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined });
          }}
        />
      </ErrorBoundary>
    );
  }

  // D. Beat Inspector (Clip | Script)
  return (
    <div className="s2-inspector" data-testid="inspector">
      <BeatHeaderS2 beat={beat} />

      <ErrorBoundary label="Inspector" resetKey={beat.id}>
        {hasScript ? (
          <Tabs
            aria-label="Inspector sections"
            density="compact"
            selectedKey={tab}
            onSelectionChange={(k) => {
              const next = String(k) as 'clip' | 'script';
              setTab(next);
              setBrowsingAllLines(next === 'script');
              if (next === 'clip') select({ beatId: beat.id, lineId: undefined, punchIn: undefined, entrance: undefined });
            }}
            UNSAFE_className="s2-inspector-tabs"
          >
            <div className="s2-inspector-tablist-wrap">
              <TabList>
                <Tab id="clip" data-testid="tab-clip">
                  Clip
                </Tab>
                <Tab id="script" data-testid="tab-script">
                  Script
                  <span className="s2-tab-count">{lineCount}</span>
                </Tab>
              </TabList>
            </div>

            <TabPanel id="clip" UNSAFE_className="s2-inspector-tabpanel">
              {beat.type === 'phone' && (
                <PhoneClipS2
                  beat={beat}
                  onEditScript={() => {
                    setBrowsingAllLines(true);
                    setTab('script');
                  }}
                />
              )}
              {beat.type === 'scene' && <SceneClipS2 beat={beat} />}
            </TabPanel>

            <TabPanel id="script" UNSAFE_className="s2-inspector-tabpanel">
              <ScriptTabS2
                beat={beat}
                conversationId={conversationId}
                thread={beat.type === 'phone'}
                onInternalLineFocus={() => {
                  internalScriptFocusRef.current = true;
                }}
              />
            </TabPanel>
          </Tabs>
        ) : (
          <div className="s2-scroll">
            {beat.type === 'phone' && (
              <PhoneClipS2
                beat={beat}
                onEditScript={() => {
                  setBrowsingAllLines(true);
                  setTab('script');
                }}
              />
            )}
            {beat.type === 'card' && <CardClipS2 beat={beat} />}
          </div>
        )}
      </ErrorBoundary>
    </div>
  );
}

/** Clean 44px beat header: subtle icon, editable name, compact duration pill, zero stuck tooltips. */
function BeatHeaderS2({ beat }: { beat: Beat }) {
  const project = useProject();
  const enabled = !!resolvedBeat(project, beat.id);
  const Icon = TYPE_ICON[beat.type];

  return (
    <div className="s2-beat-header" data-testid="beat-header">
      <div className="s2-beat-icon" aria-hidden>
        <Icon size={13} />
      </div>
      <input
        type="text"
        aria-label="Beat name"
        value={beat.label ?? ''}
        placeholder={`${BEAT_TYPE_LABEL[beat.type]} beat`}
        className="s2-beat-name-input"
        onChange={(e) => {
          const v = e.target.value;
          editBeat(
            beat.id,
            (b) => {
              if (v) b.label = v;
              else delete b.label;
            },
            'label',
          );
        }}
      />
      {!enabled && (
        <ActionButton size="XS" onPress={() => setBeatEnabled(beat.id, true)} data-testid="enable-beat">
          Enable
        </ActionButton>
      )}
      <InlineSecondsField
        ariaLabel="Beat duration"
        testId="beat-duration"
        frames={beat.durationFrames}
        fps={project.fps}
        min={1}
        width={42}
        onChange={(v) => editBeat(beat.id, (b) => (b.durationFrames = v), 'duration')}
      />
    </div>
  );
}

/** Clean 44px header for a Device overlay track clip: icon, editable name, duration pill, and delete button. */
function DeviceOverlayHeaderS2({ overlay }: { overlay: DeviceOverlay }) {
  const project = useProject();
  const enabled = overlay.enabled !== false;

  return (
    <div className="s2-beat-header" data-testid="device-overlay-header">
      <div
        className="s2-beat-icon"
        aria-hidden
        style={{ background: 'rgba(47, 142, 168, 0.16)', borderColor: 'rgba(47, 142, 168, 0.35)', color: '#9ee6ff' }}
      >
        <SmartphoneIcon size={13} />
      </div>
      <input
        type="text"
        aria-label="Device overlay name"
        value={overlay.label ?? ''}
        placeholder="Device overlay"
        className="s2-beat-name-input"
        onChange={(e) => {
          const v = e.target.value;
          editDeviceOverlay(
            overlay.id,
            (o) => {
              if (v) o.label = v;
              else delete o.label;
            },
            'label',
          );
        }}
      />
      {!enabled && (
        <ActionButton
          size="XS"
          onPress={() => setDeviceOverlayEnabled(overlay.id, true)}
          data-testid="enable-device-overlay"
        >
          Enable
        </ActionButton>
      )}
      <InlineSecondsField
        ariaLabel="Device overlay duration"
        testId="device-overlay-duration"
        frames={overlay.durationFrames}
        fps={project.fps}
        min={1}
        width={42}
        onChange={(v) =>
          editDeviceOverlay(
            overlay.id,
            (o) => {
              o.durationFrames = v;
            },
            'duration',
          )
        }
      />
      <button
        type="button"
        className="s2-icon-btn"
        aria-label="Delete device overlay"
        title="Delete device overlay"
        data-testid="delete-device-overlay"
        onClick={() => deleteDeviceOverlayById(overlay.id)}
      >
        <Trash2Icon size={13} />
      </button>
    </div>
  );
}
