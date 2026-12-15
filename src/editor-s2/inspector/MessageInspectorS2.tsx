import { ActionButton, Picker, PickerItem, Switch } from '@react-spectrum/s2';
import { ArrowLeftIcon, CopyIcon, ListIcon, RotateCcwIcon, Trash2Icon, UsersIcon } from 'lucide-react';
import { useState } from 'react';
import { getFormat } from '../../engine/formats';
import { listLocales } from '../../engine/locale';
import type { Beat, Conversation, Line, Project } from '../../engine/schema';
import { getAsset } from '../../engine/timeline';
import { select, update } from '../../editor/actions';
import { deleteLine, duplicateLine } from '../../editor/dialogue/ops';
import { SpeakersDialog } from '../../editor/inspector/SpeakersDialog';
import { beatName } from '../../editor/model/beats';
import { clearLineOverrides, effectiveTiming, isBaseLocale, overrideText, setText, setTiming } from '../../editor/model/edit';
import { languageName } from '../../editor/model/language';
import { findMuseChatThread, resolveMuseChatTiming } from '../../editor/model/museChatCue';
import { seekToLine } from '../../editor/navigation';
import { useEditor, useProject } from '../../editor/store';
import { SPEAKER_COLORS } from '../../editor/theme';
import { AutoTextArea, DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';
import { ensureTypingPreviewFrame, TypingControlsS2 } from './TypingControlsS2';

function speakerColor(project: Project, id: string): string {
  return SPEAKER_COLORS[Math.max(0, project.participants.findIndex((p) => p.id === id)) % SPEAKER_COLORS.length];
}

/**
 * Focused inspector when a single dialogue cue/bubble is selected on the timeline or stage.
 * Shows ONLY properties relevant to this message: Speaker, Text, Timing (+ Typing/Variation/Send pause
 * for typed user lines in Muse chat), and Display (Typing dots or Bubble X/Y).
 */
export function MessageInspectorS2({
  beat,
  conversation,
  line,
  lineIndex,
  onBack,
  onAllLines,
}: {
  beat: Beat;
  conversation: Conversation;
  line: Line;
  lineIndex: number;
  onBack: () => void;
  onAllLines: () => void;
}) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const formatId = useEditor((s) => s.format);
  const bubbleBoxes = useEditor((s) => s.bubbleBoxes);
  const [speakersOpen, setSpeakersOpen] = useState(false);

  const fps = project.fps;
  const base = isBaseLocale(project, locale);
  const timing = effectiveTiming(project, locale, line);
  const override = overrideText(project, locale, line.id);
  const shownText = base ? line.text : (override ?? '');
  const hasOverride = !base && (override !== undefined || timing.overridden);

  const speaker = project.participants.find((p) => p.id === line.speaker);
  const order = [...conversation.participants, ...project.participants.map((p) => p.id).filter((id) => !conversation.participants.includes(id))];
  const speakerIds = order.includes(line.speaker) ? order : [...order, line.speaker];

  // Detect whether this cue belongs to a Muse chat phone thread and whether it is the typed user line
  // (either an opening user line at index 0, or a proactive user reply with `typing: true`).
  const museChatThread = findMuseChatThread(beat, conversation.id);
  const isMuseChat = beat.type === 'phone' && !!museChatThread;
  const museChat = isMuseChat && beat.type === 'phone' && museChatThread
    ? resolveMuseChatTiming(project, beat, museChatThread.state, locale)
    : null;
  const isTypedIntro = museChat?.timeline.intro?.lineIndex === lineIndex;
  const isTypedUserLine = isTypedIntro || (isMuseChat && speaker?.kind === 'user' && !!line.typing);
  const firstSpeaker = conversation.lines[0]
    ? project.participants.find((p) => p.id === conversation.lines[0]!.speaker)
    : undefined;
  const canToggleTypedReply =
    isMuseChat && speaker?.kind === 'user' && lineIndex > 0 && firstSpeaker?.kind !== 'user';

  const isAgent = speaker?.kind === 'agent';
  const sceneBeat = beat.type === 'scene' ? beat : null;
  const isScene = sceneBeat !== null;
  const hasOwnerAvatar = Boolean(speaker?.ownerAvatar && getAsset(project, speaker.ownerAvatar));
  const sceneSpeakerLabels = sceneBeat ? sceneBeat.speakerLabels !== false : true;
  const sceneSpeakerAvatars = sceneBeat ? sceneBeat.speakerAvatars !== false : true;
  const effectiveShowAvatar = line.showAvatar ?? sceneSpeakerAvatars;
  const canShowAvatar = sceneSpeakerLabels && Boolean(speaker?.ownerLabel.trim());

  const format = getFormat(formatId);
  const pinned = line.positions?.[formatId];
  const measured = isScene ? bubbleBoxes.find((b) => b.beatId === beat.id && b.lineId === line.id)?.rect : undefined;
  const bubbleX = Math.round(pinned?.x ?? measured?.x ?? format.width * 0.2);
  const bubbleY = Math.round(pinned?.y ?? measured?.y ?? format.height * 0.25);

  const editLine = (fn: (l: Line, c: Conversation) => void, key?: string) =>
    update(
      (d) => {
        const c = d.conversations.find((x) => x.id === conversation.id);
        const l = c?.lines.find((x) => x.id === line.id);
        if (c && l) fn(l, c);
      },
      { key: key ? `line:${line.id}:${key}` : undefined },
    );

  const setTime = (patch: { inFrame?: number; outFrame?: number | null }) =>
    update(
      (d) => {
        const inFrame = patch.inFrame ?? timing.inFrame;
        const outFrame = patch.outFrame === null ? undefined : (patch.outFrame ?? timing.outFrame);
        setTiming(d, locale, conversation.id, line.id, {
          inFrame,
          outFrame: outFrame !== undefined && outFrame <= inFrame ? inFrame + 1 : outFrame,
        });
      },
      { key: `time:${line.id}:${locale}` },
    );

  const toggleTypedReply = (on: boolean) => {
    editLine((l, c) => {
      if (on) {
        for (let i = 1; i < c.lines.length; i++) {
          const other = c.lines[i]!;
          if (other.id !== l.id && project.participants.find((p) => p.id === other.speaker)?.kind === 'user') {
            delete other.typing;
          }
        }
        l.typing = true;
      } else {
        delete l.typing;
      }
    });
    if (on && beat.type === 'phone' && museChatThread) {
      ensureTypingPreviewFrame(beat, museChatThread.index, 'typeSeconds');
    }
  };

  const maxFrame = Math.max(beat.durationFrames, timing.inFrame + fps, isMuseChat ? 0 : (timing.outFrame ?? 0));

  return (
    <div className="s2-inspector" data-testid="message-inspector">
      {/* Breadcrumb back header */}
      <div className="s2-sub-header">
        <button type="button" className="s2-back-btn" onClick={onBack} data-testid="inspector-back">
          <ArrowLeftIcon size={13} />
          <span className="s2-back-label">{beatName(beat)}</span>
        </button>
        <ActionButton isQuiet size="XS" onPress={onAllLines} data-testid="open-all-lines">
          <span className="s2-btn-inner" style={{ gap: 4 }}>
            <ListIcon size={11} /> All lines
          </span>
        </ActionButton>
      </div>

      <div className="s2-scroll">
        {/* 1. Message (Speaker + Copy) */}
        <div className="s2-focus-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Message</span>
            <ActionButton isQuiet size="XS" aria-label="Edit speakers" onPress={() => setSpeakersOpen(true)}>
              <UsersIcon size={12} />
            </ActionButton>
          </div>

          <div className="s2-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, flex: 1, minWidth: 0 }}>
              <span className="s2-speaker-dot" style={{ background: speakerColor(project, line.speaker) }} aria-hidden />
              <div style={{ flex: 1, minWidth: 0 }}>
                <Picker
                  aria-label="Speaker"
                  size="S"
                  isDisabled={!base}
                  selectedKey={line.speaker}
                  onSelectionChange={(k) => {
                    if (k === null) return;
                    const v = String(k);
                    editLine((l, c) => {
                      l.speaker = v;
                      if (!c.participants.includes(v)) c.participants.push(v);
                      const hasUser = c.lines.some((x) => project.participants.find((p) => p.id === x.speaker)?.kind === 'user');
                      c.variant = hasUser ? 'agent-user' : 'agent-agent';
                    });
                  }}
                  UNSAFE_style={{ width: '100%' }}
                  data-testid="message-speaker"
                >
                  {speakerIds.map((id) => (
                    <PickerItem key={id} id={id}>
                      {project.participants.find((x) => x.id === id)?.displayName ?? id}
                    </PickerItem>
                  ))}
                </Picker>
              </div>
            </div>
          </div>

          {!base && (
            <>
              <div className="s2-locale-banner" data-testid="locale-banner">
                Editing {languageName(locale, listLocales(project))} only.
              </div>
              <div className="s2-base-ref">{line.text || '—'}</div>
            </>
          )}

          <AutoTextArea
            ariaLabel="Message text"
            testId="message-text"
            value={shownText}
            placeholder={base ? 'What do they say?' : 'Untranslated'}
            override={!base && override !== undefined}
            lang={locale}
            minRows={3}
            onChange={(v) => update((d) => setText(d, locale, conversation.id, line.id, v), { key: `text:${line.id}:${locale}` })}
          />
        </div>

        {/* 2. Timing (DialKit scrubbable!) */}
        <div className="s2-focus-section" data-testid="message-timing">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Timing</span>
            <div className="s2-subhead-actions">
              {!isMuseChat &&
                (timing.outFrame !== undefined ? (
                  <ActionButton isQuiet size="XS" onPress={() => setTime({ outFrame: null })} data-testid="message-hold-end">
                    Hold to end
                  </ActionButton>
                ) : (
                  <ActionButton
                    isQuiet
                    size="XS"
                    onPress={() => setTime({ outFrame: Math.min(beat.durationFrames, timing.inFrame + Math.round(fps * 2)) })}
                    data-testid="message-set-out"
                  >
                    Set out
                  </ActionButton>
                ))}
              {hasOverride && (
                <ActionButton
                  isQuiet
                  size="XS"
                  onPress={() => update((d) => clearLineOverrides(d, locale, line.id, 'both'))}
                >
                  Reset
                </ActionButton>
              )}
            </div>
          </div>

          {canToggleTypedReply && base && (
            <div className="s2-row">
              <span className="s2-row-label">Type in composer</span>
              <Switch
                size="S"
                aria-label="Type reply in composer"
                isSelected={!!line.typing}
                data-testid="message-typed-reply"
                onChange={toggleTypedReply}
              />
            </div>
          )}

          <DialGroup testId="message-timing-dials">
            <DialSecondsScrub
              label="In"
              frames={timing.inFrame}
              fps={fps}
              minFrames={0}
              maxFrames={maxFrame}
              testId="dial-message-in"
              onChange={(inFrame) => setTime(isMuseChat ? { inFrame, outFrame: null } : { inFrame })}
            />

            {!isMuseChat &&
              (timing.outFrame !== undefined ? (
                <DialSecondsScrub
                  label="Out"
                  frames={timing.outFrame}
                  fps={fps}
                  minFrames={timing.inFrame + 1}
                  maxFrames={maxFrame}
                  testId="dial-message-out"
                  onChange={(outFrame) => setTime({ outFrame })}
                />
              ) : (
                <div className="s2-static-dial-row" data-testid="message-out-end">
                  <span>Out</span>
                  <span className="s2-static-dial-val">End of clip</span>
                </div>
              ))}

            {isTypedUserLine && beat.type === 'phone' && museChatThread && (
              <TypingControlsS2
                beat={beat}
                screenIndex={museChatThread.index}
                state={museChatThread.state}
                showSendsAt={isTypedIntro}
                testIds={{
                  typing: 'dial-message-typing',
                  variation: 'dial-message-variation',
                  shuffle: 'shuffle-message-typing',
                  pause: 'dial-message-pause',
                  sendsAt: 'message-sends-at',
                }}
              />
            )}
          </DialGroup>
        </div>

        {/* 3. Display (only what applies to this cue!) */}
        {(isAgent || isScene) && (
          <div className="s2-focus-section" data-testid="message-display">
            <div className="s2-subhead">
              <span className="s2-subhead-label">Display</span>
              {isScene && pinned && (
                <ActionButton
                  isQuiet
                  size="XS"
                  data-testid="message-unpin"
                  onPress={() =>
                    editLine((l) => {
                      if (!l.positions) return;
                      delete l.positions[formatId];
                      if (Object.keys(l.positions).length === 0) delete l.positions;
                    })
                  }
                >
                  <span className="s2-btn-inner" style={{ gap: 3 }}>
                    <RotateCcwIcon size={11} /> Auto
                  </span>
                </ActionButton>
              )}
            </div>

            {isAgent && base && (
              <div className="s2-row">
                <span className="s2-row-label">Typing dots</span>
                <Switch
                  size="S"
                  aria-label="Show typing dots before message"
                  isSelected={!!line.typing}
                  data-testid="message-typing-dots"
                  onChange={(on) => editLine((l) => (l.typing = on ? true : undefined))}
                />
              </div>
            )}

            {sceneBeat && base && hasOwnerAvatar && (
              <div className="s2-row">
                <span
                  className="s2-row-label"
                  style={{ opacity: canShowAvatar ? undefined : 0.45 }}
                >
                  Avatar
                </span>
                <Switch
                  size="S"
                  aria-label="Show avatar in speech bubble"
                  isSelected={effectiveShowAvatar}
                  isDisabled={!canShowAvatar}
                  data-testid="toggle-bubble-avatar"
                  onChange={(on) => {
                    editLine((l) => {
                      if (on === sceneSpeakerAvatars) delete l.showAvatar;
                      else l.showAvatar = on;
                    });
                    seekToLine(conversation.id, line.id, true);
                  }}
                />
              </div>
            )}

            {isScene && (
              <DialGroup testId="message-position-dials">
                <DialScrub
                  label="X"
                  value={bubbleX}
                  min={0}
                  max={format.width}
                  step={1}
                  unit="px"
                  testId="dial-message-x"
                  onChange={(x) =>
                    editLine((l) => {
                      l.positions = { ...(l.positions ?? {}), [formatId]: { x: Math.round(x), y: bubbleY } };
                    }, `pos:${formatId}:x`)
                  }
                />
                <DialScrub
                  label="Y"
                  value={bubbleY}
                  min={0}
                  max={format.height}
                  step={1}
                  unit="px"
                  testId="dial-message-y"
                  onChange={(y) =>
                    editLine((l) => {
                      l.positions = { ...(l.positions ?? {}), [formatId]: { x: bubbleX, y: Math.round(y) } };
                    }, `pos:${formatId}:y`)
                  }
                />
              </DialGroup>
            )}
          </div>
        )}
      </div>

      {/* Footer: Duplicate & Delete */}
      {base && (
        <div className="s2-focus-footer">
          <ActionButton
            size="S"
            onPress={() => duplicateLine(conversation.id, line.id)}
            data-testid="message-duplicate"
          >
            <span className="s2-btn-inner" style={{ gap: 4 }}>
              <CopyIcon size={12} /> Duplicate
            </span>
          </ActionButton>
          <ActionButton
            isQuiet
            size="S"
            onPress={() => {
              deleteLine(conversation.id, line.id);
              select({ beatId: beat.id, lineId: undefined, punchIn: undefined });
            }}
            data-testid="message-delete"
          >
            <span className="s2-btn-inner" style={{ gap: 4, color: '#f87171' }}>
              <Trash2Icon size={12} /> Delete
            </span>
          </ActionButton>
        </div>
      )}

      {speakersOpen && <SpeakersDialog onClose={() => setSpeakersOpen(false)} />}
    </div>
  );
}
