import { ActionButton, Tab, TabList, TabPanel, Tabs } from '@react-spectrum/s2';
import { MessagesSquareIcon, SmartphoneIcon, TypeIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Beat } from '../../engine/schema';
import { resolvedBeat, select } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { BEAT_TYPE_LABEL, beatConversationId } from '../../editor/model/beats';
import { findConversation } from '../../editor/model/edit';
import { useEditor, useProject } from '../../editor/store';
import { setBeatEnabled } from '../../editor/timeline/beatOps';
import { ErrorBoundary } from '../../editor/ui/panel';
import { InlineSecondsField } from '../components/DialScrub';
import { CardClipS2 } from './CardClipS2';
import { EntranceInspectorS2 } from './EntranceInspectorS2';
import { MessageInspectorS2 } from './MessageInspectorS2';
import { PhoneClipS2 } from './PhoneClipS2';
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
  const beat = project.beats.find((b) => b.id === selection.beatId);
  const [tab, setTab] = useState<'clip' | 'script'>('clip');
  // True only when the user explicitly opened the full Script list ("Script" tab or "All lines")
  // so editing inside ScriptTabS2 doesn't bounce them into the single-message view.
  const [browsingAllLines, setBrowsingAllLines] = useState(false);
  const internalScriptFocusRef = useRef(false);

  const conversationId = beatConversationId(beat);
  const conversation = conversationId ? findConversation(project, conversationId) : undefined;
  const hasScript = conversationId !== undefined;
  const lineCount = conversation?.lines.length ?? 0;

  // Whenever an external click selects a cue (timeline / stage), entrance pill, or punch-in marker, exit Script-list browsing
  useEffect(() => {
    if (internalScriptFocusRef.current) {
      internalScriptFocusRef.current = false;
      return;
    }
    if (selection.lineId || selection.punchIn || selection.entrance) {
      setBrowsingAllLines(false);
    }
  }, [selection.beatId, selection.conversationId, selection.lineId, selection.punchIn, selection.entrance]);

  // Reset to Clip tab when switching to a beat with no dialogue
  useEffect(() => {
    if (!hasScript && tab !== 'clip') {
      setTab('clip');
      setBrowsingAllLines(false);
    }
  }, [hasScript, tab]);

  if (!beat) {
    return (
      <div className="s2-inspector" data-testid="inspector">
        <div style={{ padding: '48px 16px', textAlign: 'center', color: '#71717a', fontSize: 12 }}>
          Select a clip in the timeline.
        </div>
      </div>
    );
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
