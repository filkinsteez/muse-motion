import { ClipboardPasteIcon, EllipsisIcon, PinOffIcon, PlusIcon, UsersIcon, WandSparklesIcon, XIcon } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '../../components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Label } from '../../components/ui/label';
import type { Beat, Conversation, Line, Project } from '../../engine/schema';
import { cn } from '../../lib/utils';
import { select, update } from '../actions';
import { SpeakersDialog } from '../inspector/SpeakersDialog';
import { beatName, conversationDisplays, makeConversation } from '../model/beats';
import { clearLineOverrides, effectiveTiming, findConversation, isBaseLocale, overrideText, setText, setTiming } from '../model/edit';
import { languageName } from '../model/language';
import { listLocales } from '../../engine/locale';
import { seekToLine } from '../navigation';
import { setState, toast, useEditor, useProject } from '../store';
import { SPEAKER_COLORS } from '../theme';
import { SecondsInput, SelectField, TextArea, TextInput } from '../ui/fields';
import { IconButton } from '../ui/panel';
import { addLine, autoTimeConversation, deleteLine, duplicateLine, moveLine } from './ops';

function speakerColor(project: Project, id: string): string {
  return SPEAKER_COLORS[Math.max(0, project.participants.findIndex((p) => p.id === id)) % SPEAKER_COLORS.length];
}

/** Points the beat (or its thread screen) at another dialogue. */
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

/** The selected beat's dialogue: speaker, text, in and out per line. */
export function DialogueSection({ beat, conversationId, thread = false }: { beat: Beat; conversationId: string; thread?: boolean }) {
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

  return (
    <div className="flex flex-col gap-1.5" data-testid="dialogue">
      <div className="flex items-center gap-1">
        <Label className="mr-1 text-muted-foreground">Dialogue</Label>
        <SelectField
          aria-label="Dialogue"
          data-testid="conversation-select"
          size="sm"
          className="min-w-0 flex-1"
          value={conversation ? conversation.id : ''}
          placeholder="Choose…"
          options={project.conversations.map((c) => ({ value: c.id, label: c.title || c.id }))}
          onChange={(id) => assignConversation(beat, id, thread)}
        />
        <IconButton label="Speakers" onClick={() => setSpeakersOpen(true)} data-testid="speakers">
          <UsersIcon />
        </IconButton>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Dialogue actions" className="text-muted-foreground">
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={createAndAssign}>New dialogue</DropdownMenuItem>
            {conversation && (
              <DropdownMenuItem
                onSelect={() => {
                  const title = window.prompt('Dialogue name', conversation.title ?? '');
                  if (title !== null)
                    update((d) => {
                      const c = d.conversations.find((x) => x.id === conversation.id);
                      if (c) c.title = title.trim() || undefined;
                    });
                }}
              >
                Rename…
              </DropdownMenuItem>
            )}
            {conversation && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => deleteConversation(project, conversation)}>
                  Delete dialogue
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {conversation && !base && <LocaleBanner />}

      {conversation?.lines.map((line, i) => (
        <LineRow key={line.id} beat={beat} conversation={conversation} line={line} index={i} count={conversation.lines.length} thread={thread} />
      ))}

      {conversation && (
        <div className="flex flex-wrap items-center gap-1">
          {base && (
            <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => addLine(conversation.id, undefined)} data-testid="add-line">
              <PlusIcon data-icon="inline-start" /> Line
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setState({ modal: 'paste-script' })} data-testid="paste-script">
            <ClipboardPasteIcon data-icon="inline-start" /> {base ? 'Paste script' : 'Paste translation'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => autoTimeConversation(conversation.id)}
            disabled={conversation.lines.length === 0}
            data-testid="auto-time"
            title="Time every line from how long it takes to read"
          >
            <WandSparklesIcon data-icon="inline-start" /> Auto-time
          </Button>
        </div>
      )}
      {!conversation && (
        <Button size="sm" variant="outline" className="w-fit" onClick={createAndAssign}>
          <PlusIcon data-icon="inline-start" /> New dialogue
        </Button>
      )}
      {speakersOpen && <SpeakersDialog onClose={() => setSpeakersOpen(false)} />}
    </div>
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

function LocaleBanner() {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const name = languageName(locale, listLocales(project));
  return (
    <div data-testid="locale-banner" className="rounded-md bg-warning/10 px-2 py-1 text-[11px] text-warning">
      Editing {name}. Changes apply to {name} only.
    </div>
  );
}

const LineRow = memo(function LineRow({
  beat,
  conversation,
  line,
  index,
  count,
  thread,
}: {
  beat: Beat;
  conversation: Conversation;
  line: Line;
  index: number;
  count: number;
  thread: boolean;
}) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const formatId = useEditor((s) => s.format);
  const selected = useEditor((s) => s.selection.lineId === line.id && s.selection.conversationId === conversation.id);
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
    if (selected && ref.current && !ref.current.contains(document.activeElement)) ref.current.scrollIntoView({ block: 'nearest' });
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
        setTiming(d, locale, conversation.id, line.id, { inFrame, outFrame: outFrame !== undefined && outFrame <= inFrame ? inFrame + 1 : outFrame });
      },
      { key: `time:${line.id}:${locale}` },
    );
  const focusRow = () => {
    if (selected) return;
    select({ beatId: beat.id, conversationId: conversation.id, lineId: line.id });
    seekToLine(conversation.id, line.id, true);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={ref}
          data-testid={`line-row-${index}`}
          onPointerDownCapture={focusRow}
          onFocusCapture={focusRow}
          className={cn('group flex flex-col gap-1 rounded-md border bg-card/40 p-1.5', selected ? 'border-selection/60 bg-selection/5' : 'border-border')}
        >
          <div className="flex items-center gap-1">
            <span className="ml-1 size-2 shrink-0 rounded-full" style={{ background: speakerColor(project, line.speaker) }} aria-hidden />
            <SelectField
              aria-label="Speaker"
              data-testid={`line-speaker-${index}`}
              size="sm"
              className="w-auto max-w-[160px] border-transparent bg-transparent shadow-none dark:bg-transparent"
              value={line.speaker}
              disabled={!base}
              options={speakerIds.map((id) => ({ value: id, label: project.participants.find((x) => x.id === id)?.displayName ?? id }))}
              onChange={(v) =>
                editLine((l, c) => {
                  l.speaker = v;
                  if (!c.participants.includes(v)) c.participants.push(v);
                  // a user in the dialogue makes it an agent ↔ user conversation
                  const hasUser = c.lines.some((x) => project.participants.find((p) => p.id === x.speaker)?.kind === 'user');
                  c.variant = hasUser ? 'agent-user' : 'agent-agent';
                })
              }
            />
            <div className="flex-1" />
            {thread && base && (
              <Button
                size="xs"
                variant={line.typing ? 'secondary' : 'ghost'}
                className="text-muted-foreground"
                onClick={() => editLine((l) => (l.typing = l.typing ? undefined : true))}
                title="Show typing dots before the message"
              >
                Typing
              </Button>
            )}
            {base && (
              <IconButton label="Delete line" size="icon-xs" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" onClick={() => deleteLine(conversation.id, line.id)} data-testid={`line-delete-${index}`}>
                <XIcon />
              </IconButton>
            )}
          </div>
          {!base && <div className="truncate px-1 text-[11px] text-muted-foreground" title={line.text}>{line.text || '—'}</div>}
          <TextArea
            aria-label="Line text"
            data-testid={`line-text-${index}`}
            value={shownText}
            placeholder={base ? 'What do they say?' : 'Untranslated'}
            override={!base && override !== undefined}
            lang={locale}
            onChange={(v) => update((d) => setText(d, locale, conversation.id, line.id, v), { key: `text:${line.id}:${locale}` })}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">In</span>
            <SecondsInput aria-label="In" data-testid={`line-in-${index}`} size="sm" className="w-[72px]" frames={timing.inFrame} fps={fps} override={timing.overridden} onChange={(inFrame) => setTime({ inFrame })} />
            <span className="text-[11px] text-muted-foreground">Out</span>
            <SecondsInput
              aria-label="Out"
              data-testid={`line-out-${index}`}
              size="sm"
              className="w-[72px]"
              frames={timing.outFrame}
              placeholder="end"
              fps={fps}
              override={timing.overridden}
              onChange={(outFrame) => setTime({ outFrame })}
            />
            {timing.outFrame !== undefined && (
              <IconButton label="Hold until the beat ends" size="icon-xs" onClick={() => setTime({ outFrame: null })}>
                <XIcon />
              </IconButton>
            )}
            {thread && base && (
              <TextInput
                aria-label="Time shown in the thread"
                value={line.timestamp ?? ''}
                placeholder="8:40am"
                className="h-6 w-[64px] px-1.5"
                onChange={(v) => editLine((l) => (l.timestamp = v || undefined), 'timestamp')}
              />
            )}
          </div>
          {(hasOverride || pinned) && (
            <div className="flex flex-wrap items-center gap-1">
              {!base && override === undefined && <Badge variant="warning">untranslated</Badge>}
              {pinned && (
                <Badge variant="selection">
                  pinned
                  <button
                    type="button"
                    aria-label="Unpin"
                    title="Back to the speaker's spot"
                    className="ml-0.5"
                    onClick={() =>
                      editLine((l) => {
                        if (!l.positions) return;
                        delete l.positions[formatId];
                        if (Object.keys(l.positions).length === 0) delete l.positions;
                      })
                    }
                  >
                    <PinOffIcon className="size-2.5" />
                  </button>
                </Badge>
              )}
              {hasOverride && (
                <Button size="xs" variant="ghost" className="ml-auto text-muted-foreground" onClick={() => update((d) => clearLineOverrides(d, locale, line.id, 'both'))} data-testid={`clear-override-${index}`}>
                  Reset to {languageName(project.defaultLocale)}
                </Button>
              )}
            </div>
          )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem disabled={!base} onSelect={() => duplicateLine(conversation.id, line.id)}>
          Duplicate
        </ContextMenuItem>
        <ContextMenuItem disabled={!base || index === 0} onSelect={() => moveLine(conversation.id, line.id, -1)}>
          Move up
        </ContextMenuItem>
        <ContextMenuItem disabled={!base || index === count - 1} onSelect={() => moveLine(conversation.id, line.id, 1)}>
          Move down
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem variant="destructive" disabled={!base} onSelect={() => deleteLine(conversation.id, line.id)}>
          Delete
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});
