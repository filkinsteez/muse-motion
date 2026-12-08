import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Textarea } from '../../components/ui/textarea';
import { resolveParticipant } from '../../engine/timeline';
import { cn } from '../../lib/utils';
import { listLocales } from '../../engine/locale';
import { findConversation, isBaseLocale } from '../model/edit';
import { languageName } from '../model/language';
import { matchSpeaker, parseScript } from '../model/script';
import { setState, useEditor, useProject } from '../store';
import { SPEAKER_COLORS } from '../theme';
import { CheckboxField, Segmented, SelectField } from '../ui/fields';
import { applyPastedScript } from './ops';

const EXAMPLE = `Jollybot: Can Dan cover Thursday's 1:30 pickup?
Nomos: Yes, Dan can do it.
A: Done. Dan's on pickup.`;

export function PasteScriptDialog() {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const conversationId = useEditor((s) => s.selection.conversationId);
  const conversation = findConversation(project, conversationId) ?? project.conversations[0];
  const base = isBaseLocale(project, locale);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const [retime, setRetime] = useState(true);
  const [nameMap, setNameMap] = useState<Record<string, string>>({});
  const close = () => setState({ modal: null });

  // conversation speakers first (their order defines A/B/C), then everyone else
  const speakers = useMemo(() => {
    const ids = conversation?.participants.length ? conversation.participants : project.participants.map((p) => p.id);
    const rest = project.participants.map((p) => p.id).filter((id) => !ids.includes(id));
    return [...ids, ...rest].map((id) => resolveParticipant(project, id, locale));
  }, [conversation, project, locale]);
  const baseSpeakers = useMemo(() => speakers.map((p) => project.participants.find((x) => x.id === p.id) ?? p), [speakers, project]);

  const parsed = useMemo(() => {
    const result = parseScript(text, speakers, conversation?.participants.length || speakers.length);
    // also accept base-locale names when previewing a translation
    for (const row of result.rows) if (!row.speaker && row.name) row.speaker = matchSpeaker(row.name, baseSpeakers);
    return { rows: result.rows, unknown: [...new Set(result.rows.filter((r) => !r.speaker && r.name).map((r) => r.name as string))] };
  }, [text, speakers, baseSpeakers, conversation]);

  const rows = parsed.rows.map((r) => ({ ...r, speaker: r.speaker ?? (r.name ? nameMap[r.name] : undefined) ?? null }));
  const unresolved = rows.filter((r) => !r.speaker).length;
  const lines = conversation?.lines ?? [];

  const apply = () => {
    if (!conversation) return;
    const ready = rows.filter((r): r is typeof r & { speaker: string } => !!r.speaker && r.text.trim() !== '');
    applyPastedScript(
      conversation.id,
      ready.map((r) => ({ speaker: r.speaker, text: r.text })),
      base ? mode : 'translate',
      retime,
    );
    close();
  };

  if (!conversation) return null;
  const plural = (n: number) => (n === 1 ? '' : 's');

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-[760px]" data-testid="paste-dialog">
        <DialogHeader>
          <DialogTitle>{base ? 'Paste script' : `Paste ${languageName(locale, listLocales(project))} translation`}</DialogTitle>
        </DialogHeader>
        <div className="grid min-h-[320px] grid-cols-2 gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <Textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={EXAMPLE}
              spellCheck={false}
              lang={locale}
              data-testid="paste-text"
              className="max-h-[56vh] min-h-[280px] flex-1 overflow-y-auto font-mono"
            />
            {base && (
              <Segmented
                aria-label="Paste mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'replace', label: 'Replace' },
                  { value: 'append', label: 'Append' },
                ]}
              />
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            {parsed.unknown.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-md border p-2">
                <span className="text-[11px] text-muted-foreground">Unknown speakers</span>
                {parsed.unknown.map((name) => (
                  <div key={name} className="flex items-center gap-2">
                    <span className="w-28 shrink-0 truncate" title={name}>
                      “{name}”
                    </span>
                    <SelectField
                      size="sm"
                      aria-label={`Speaker for ${name}`}
                      value={nameMap[name] ?? ''}
                      placeholder="Choose speaker"
                      options={speakers.map((p) => ({ value: p.id, label: p.displayName }))}
                      onChange={(id) => setNameMap((m) => ({ ...m, [name]: id }))}
                    />
                  </div>
                ))}
              </div>
            )}
            {rows.length === 0 && <div className="py-8 text-center text-muted-foreground">Nothing to preview</div>}
            <div className="flex max-h-[56vh] min-w-0 flex-col gap-1 overflow-y-auto" data-testid="paste-preview">
              {rows.map((r, i) => {
                const sp = speakers.find((p) => p.id === r.speaker);
                const color = SPEAKER_COLORS[Math.max(0, project.participants.findIndex((p) => p.id === r.speaker)) % SPEAKER_COLORS.length];
                const target = !base ? lines[i] : undefined;
                return (
                  <div key={i} className="flex min-w-0 flex-col rounded-md border border-border bg-muted/50 px-2 py-1.5">
                    <span className={cn('flex items-center gap-1.5 text-[11px] font-medium', sp ? 'text-muted-foreground' : 'text-destructive')}>
                      {sp && <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />}
                      {sp ? sp.displayName : r.name ? `“${r.name}”` : 'No speaker'}
                    </span>
                    <span className="break-words whitespace-pre-wrap" lang={locale}>
                      {r.text || <em className="text-muted-foreground">empty</em>}
                    </span>
                    {target && (
                      <span className="truncate text-[11px] text-muted-foreground" title={target.text}>
                        → {target.text}
                      </span>
                    )}
                    {!base && !target && <span className="text-[11px] text-muted-foreground">No matching line</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <DialogFooter className="sm:items-center">
          <CheckboxField checked={retime} onChange={setRetime} label="Auto-time all lines" className="sm:mr-auto" />
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button onClick={apply} disabled={rows.length === 0 || (base && unresolved > 0)} data-testid="paste-apply">
            {base
              ? `${mode === 'replace' ? 'Replace with' : 'Append'} ${rows.length} line${plural(rows.length)}`
              : `Apply ${Math.min(rows.length, lines.length)} translation${plural(Math.min(rows.length, lines.length))}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
