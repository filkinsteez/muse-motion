import { ActionButton, Divider, Menu, MenuItem, MenuTrigger, Picker, PickerItem, Switch } from '@react-spectrum/s2';
import { ClipboardPasteIcon, EllipsisIcon, PinOffIcon, PlusIcon, UsersIcon, WandSparklesIcon, XIcon } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { listLocales } from '../../engine/locale';
import type { Beat, Conversation, Line, Project } from '../../engine/schema';
import { select, update } from '../../editor/actions';
import { addLine, autoTimeConversation, deleteLine, duplicateLine, moveLine } from '../../editor/dialogue/ops';
import { SpeakersDialog } from '../../editor/inspector/SpeakersDialog';
import { beatName, conversationDisplays, makeConversation } from '../../editor/model/beats';
import { clearLineOverrides, effectiveTiming, findConversation, isBaseLocale, overrideText, setText, setTiming } from '../../editor/model/edit';
import { languageName } from '../../editor/model/language';
import { seekToLine } from '../../editor/navigation';
import { getState, setState, toast, useEditor, useProject } from '../../editor/store';
import { SPEAKER_COLORS } from '../../editor/theme';
import { AutoTextArea, InlineSecondsField } from '../components/DialScrub';

function speakerColor(project: Project, id: string): string {
  return SPEAKER_COLORS[Math.max(0, project.participants.findIndex((p) => p.id === id)) % SPEAKER_COLORS.length];
}

function assignConversation(beat: Beat, conversationId: string, thread: boolean) {
  update(
    (d) => {
      const b = d.beats.find((x) => x.id === beat.id);
      if (b?.type === 'scene' && !thread) b.conversation = conversationId;
      if (b?.type === 'phone') {
        const s = b.screen.find((x) => x.kind === 'thread');
        if (s?.kind === 'thread') s.conversation = conversationId;
      }
    },
    { select: { conversationId, lineId: undefined } },
  );
}

function deleteConversation(project: Project, conversation: Conversation) {
  const users = conversationDisplays(project).filter((d) => d.conversationId === conversation.id);
  if (users.length > 1) {
    toast(`Also used by ${users.map((d) => beatName(d.beat)).join(', ')}`, 'error', 5000);
    return;
  }
  update((d) => {
    d.conversations = d.conversations.filter((x) => x.id !== conversation.id);
    for (const o of Object.values(d.locales)) {
      for (const l of conversation.lines) {
        delete o.text?.[l.id];
        delete o.timing?.[l.id];
      }
    }
  });
}

/** Dedicated Script tab: single conversation header, hairline-separated airy dialogue rows, bottom Add line. */
export function ScriptTabS2({
  beat,
  conversationId,
  thread = false,
  onInternalLineFocus,
}: {
  beat: Beat;
  conversationId: string;
  thread?: boolean;
  onInternalLineFocus?: () => void;
}) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const [speakersOpen, setSpeakersOpen] = useState(false);
  const conversation = findConversation(project, conversationId);
  const base = isBaseLocale(project, locale);

  const createAndAssign = () => {
    const c = makeConversation(project, thread ? 'agent-user' : 'agent-agent');
    update((d) => void d.conversations.push(c));
    assignConversation(beat, c.id, thread);
  };

  const openPaste = () => {
    if (conversation) select({ beatId: beat.id, conversationId: conversation.id });
    setState({ modal: 'paste-script' });
  };

  return (
    <div className="s2-script-root" data-testid="dialogue">
      {/* Single clean header bar */}
      <div className="s2-script-header">
        <div className="s2-script-header-top">
          <div style={{ flex: 1, minWidth: 0 }}>
            <Picker
              aria-label="Conversation"
              size="S"
              selectedKey={conversation ? conversation.id : null}
              placeholder="Choose conversation…"
              onSelectionChange={(k) => k !== null && assignConversation(beat, String(k), thread)}
              UNSAFE_style={{ width: '100%' }}
              data-testid="conversation-select"
            >
              {project.conversations.map((c) => (
                <PickerItem key={c.id} id={c.id}>
                  {c.title || c.id}
                </PickerItem>
              ))}
            </Picker>
          </div>

          <ActionButton isQuiet size="S" aria-label="Speakers" onPress={() => setSpeakersOpen(true)} data-testid="speakers">
            <UsersIcon size={14} />
          </ActionButton>

          <MenuTrigger align="end">
            <ActionButton isQuiet size="S" aria-label="Conversation actions">
              <EllipsisIcon size={14} />
            </ActionButton>
            <Menu
              size="S"
              onAction={(k) => {
                const action = String(k);
                if (action === 'new') createAndAssign();
                else if (action === 'rename' && conversation) {
                  const title = window.prompt('Conversation name', conversation.title ?? '');
                  if (title !== null) {
                    update((d) => {
                      const c = d.conversations.find((x) => x.id === conversation.id);
                      if (c) c.title = title.trim() || undefined;
                    });
                  }
                } else if (action === 'delete' && conversation) {
                  deleteConversation(project, conversation);
                }
              }}
            >
              <MenuItem id="new">New conversation</MenuItem>
              {conversation && <MenuItem id="rename">Rename…</MenuItem>}
              {conversation && <Divider />}
              {conversation && <MenuItem id="delete">Delete conversation</MenuItem>}
            </Menu>
          </MenuTrigger>
        </div>

        {conversation && (
          <div className="s2-script-header-actions">
            <ActionButton isQuiet size="XS" onPress={openPaste} data-testid="paste-script">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ClipboardPasteIcon size={12} /> {base ? 'Paste script' : 'Paste translation'}
              </span>
            </ActionButton>
            <ActionButton
              isQuiet
              size="XS"
              isDisabled={conversation.lines.length === 0}
              onPress={() => autoTimeConversation(conversation.id)}
              data-testid="auto-time"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <WandSparklesIcon size={12} /> Auto-time
              </span>
            </ActionButton>
          </div>
        )}

        {conversation && !base && (
          <div className="s2-locale-banner" data-testid="locale-banner">
            Editing {languageName(locale, listLocales(project))}. Changes apply to this language only.
          </div>
        )}
      </div>

      {/* Hairline-separated message rows */}
      <div className="s2-script-list">
        {conversation?.lines.map((line, i) => (
          <ScriptLineRowS2
            key={line.id}
            beat={beat}
            conversation={conversation}
            line={line}
            index={i}
            count={conversation.lines.length}
            thread={thread}
            onInternalLineFocus={onInternalLineFocus}
          />
        ))}

        {conversation && conversation.lines.length === 0 && (
          <div style={{ padding: '28px 16px', textAlign: 'center', color: '#71717a', fontSize: 12 }}>
            No lines yet. Add a line or paste a script.
          </div>
        )}

        {!conversation && (
          <div style={{ padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <span style={{ color: '#71717a', fontSize: 12 }}>No conversation linked.</span>
            <ActionButton size="S" onPress={createAndAssign}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <PlusIcon size={13} /> New conversation
              </span>
            </ActionButton>
          </div>
        )}
      </div>

      {/* Bottom Add line bar */}
      {conversation && base && (
        <div className="s2-script-footer">
          <ActionButton
            size="S"
            onPress={() => addLine(conversation.id, undefined)}
            data-testid="add-line"
            UNSAFE_style={{ width: '100%' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <PlusIcon size={13} /> Add line
            </span>
          </ActionButton>
        </div>
      )}

      {speakersOpen && <SpeakersDialog onClose={() => setSpeakersOpen(false)} />}
    </div>
  );
}

// ---------- Single Script Row (clean, airy, hairline-separated) ----------

const ScriptLineRowS2 = memo(function ScriptLineRowS2({
  beat,
  conversation,
  line,
  index,
  count,
  thread,
  onInternalLineFocus,
}: {
  beat: Beat;
  conversation: Conversation;
  line: Line;
  index: number;
  count: number;
  thread: boolean;
  onInternalLineFocus?: () => void;
}) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const formatId = useEditor((s) => s.format);
  const selected = useEditor(
    (s) =>
      s.selection.conversationId === conversation.id &&
      (s.selectedLineIds.length > 0 ? s.selectedLineIds.includes(line.id) : s.selection.lineId === line.id),
  );
  const ref = useRef<HTMLDivElement>(null);

  const base = isBaseLocale(project, locale);
  const fps = project.fps;
  const timing = effectiveTiming(project, locale, line);
  const override = overrideText(project, locale, line.id);
  const shownText = base ? line.text : (override ?? '');
  const order = [...conversation.participants, ...project.participants.map((p) => p.id).filter((id) => !conversation.participants.includes(id))];
  const speakerIds = order.includes(line.speaker) ? order : [...order, line.speaker];
  const pinned = line.positions?.[formatId];
  const hasOverride = !base && (override !== undefined || timing.overridden);

  useEffect(() => {
    if (selected && ref.current && !ref.current.contains(document.activeElement)) {
      ref.current.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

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

  const focusRow = () => {
    if (selected && getState().selectedLineIds.length <= 1) return;
    onInternalLineFocus?.();
    select({ beatId: beat.id, conversationId: conversation.id, lineId: line.id });
    seekToLine(conversation.id, line.id, true);
  };

  return (
    <div
      ref={ref}
      data-testid={`line-row-${index}`}
      onPointerDownCapture={focusRow}
      onFocusCapture={focusRow}
      className={`s2-script-row ${selected ? 's2-script-row-selected' : ''}`}
    >
      {/* Row header: speaker selector + Typing switch + hover actions */}
      <div className="s2-script-row-head">
        <span className="s2-speaker-dot" style={{ background: speakerColor(project, line.speaker) }} aria-hidden />
        <select
          aria-label="Speaker"
          data-testid={`line-speaker-${index}`}
          disabled={!base}
          value={line.speaker}
          className="s2-speaker-select"
          onChange={(e) => {
            const v = e.target.value;
            editLine((l, c) => {
              l.speaker = v;
              if (!c.participants.includes(v)) c.participants.push(v);
              const hasUser = c.lines.some((x) => project.participants.find((p) => p.id === x.speaker)?.kind === 'user');
              c.variant = hasUser ? 'agent-user' : 'agent-agent';
            });
          }}
        >
          {speakerIds.map((id) => (
            <option key={id} value={id}>
              {project.participants.find((x) => x.id === id)?.displayName ?? id}
            </option>
          ))}
        </select>

        <div className="s2-script-row-tools">
          {thread && base && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#a1a1aa' }}>
              <span>Typing</span>
              <Switch
                size="S"
                aria-label="Show typing indicator"
                isSelected={!!line.typing}
                onChange={(v) => editLine((l) => (l.typing = v ? true : undefined))}
              />
            </label>
          )}

          {base && (
            <div className="s2-script-row-hover-tools">
              <MenuTrigger align="end">
                <ActionButton isQuiet size="XS" aria-label="Line actions">
                  <EllipsisIcon size={12} />
                </ActionButton>
                <Menu
                  size="S"
                  onAction={(k) => {
                    const act = String(k);
                    if (act === 'dup') duplicateLine(conversation.id, line.id);
                    else if (act === 'up') moveLine(conversation.id, line.id, -1);
                    else if (act === 'down') moveLine(conversation.id, line.id, 1);
                    else if (act === 'del') deleteLine(conversation.id, line.id);
                  }}
                >
                  <MenuItem id="dup">Duplicate</MenuItem>
                  <MenuItem id="up" isDisabled={index === 0}>
                    Move up
                  </MenuItem>
                  <MenuItem id="down" isDisabled={index === count - 1}>
                    Move down
                  </MenuItem>
                  <Divider />
                  <MenuItem id="del">Delete</MenuItem>
                </Menu>
              </MenuTrigger>
              <button
                type="button"
                className="s2-icon-btn"
                aria-label="Delete line"
                data-testid={`line-delete-${index}`}
                onClick={() => deleteLine(conversation.id, line.id)}
              >
                <XIcon size={12} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Base reference when editing translation */}
      {!base && <div className="s2-base-ref">{line.text || '—'}</div>}

      {/* Auto-sizing clean TextArea */}
      <AutoTextArea
        ariaLabel="Line text"
        testId={`line-text-${index}`}
        value={shownText}
        placeholder={base ? 'What do they say?' : 'Untranslated'}
        override={!base && override !== undefined}
        lang={locale}
        minRows={2}
        onChange={(v) => update((d) => setText(d, locale, conversation.id, line.id, v), { key: `text:${line.id}:${locale}` })}
      />

      {/* Compact single meta line: In · Out · Timestamp */}
      <div className="s2-script-meta">
        <span className="s2-meta-pair">
          <span className="s2-meta-label">In</span>
          <InlineSecondsField
            ariaLabel="Line in time"
            testId={`line-in-${index}`}
            frames={timing.inFrame}
            fps={fps}
            override={timing.overridden}
            width={40}
            onChange={(inFrame) => setTime({ inFrame })}
          />
        </span>

        <span className="s2-meta-pair">
          <span className="s2-meta-label">Out</span>
          <InlineSecondsField
            ariaLabel="Line out time"
            testId={`line-out-${index}`}
            frames={timing.outFrame}
            placeholder="end"
            fps={fps}
            override={timing.overridden}
            width={40}
            onChange={(outFrame) => setTime({ outFrame })}
          />
          {timing.outFrame !== undefined && (
            <button
              type="button"
              className="s2-icon-btn"
              aria-label="Hold until beat ends"
              onClick={() => setTime({ outFrame: null })}
            >
              <XIcon size={11} />
            </button>
          )}
        </span>

        {thread && base && (
          <input
            type="text"
            aria-label="Thread timestamp"
            value={line.timestamp ?? ''}
            placeholder="8:40am"
            className="s2-timestamp-input"
            onChange={(e) => editLine((l) => (l.timestamp = e.target.value || undefined), 'timestamp')}
          />
        )}
      </div>

      {/* Conditional override / pinned badges */}
      {(hasOverride || pinned) && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingTop: 2 }}>
          {!base && override === undefined && <span className="s2-pill s2-pill-warning">Untranslated</span>}
          {pinned && (
            <span className="s2-pill s2-pill-accent">
              Pinned
              <button
                type="button"
                aria-label="Unpin bubble"
                style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', display: 'inline-grid', placeItems: 'center' }}
                onClick={() =>
                  editLine((l) => {
                    if (!l.positions) return;
                    delete l.positions[formatId];
                    if (Object.keys(l.positions).length === 0) delete l.positions;
                  })
                }
              >
                <PinOffIcon size={10} />
              </button>
            </span>
          )}
          {hasOverride && (
            <ActionButton
              isQuiet
              size="XS"
              onPress={() => update((d) => clearLineOverrides(d, locale, line.id, 'both'))}
              data-testid={`clear-override-${index}`}
            >
              <span className="s2-btn-inner">{`Reset to ${languageName(project.defaultLocale)}`}</span>
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
});
