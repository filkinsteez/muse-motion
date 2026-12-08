import { PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Switch } from '../../components/ui/switch';
import { newId } from '../../engine/defaults';
import type { Participant } from '../../engine/schema';
import { update } from '../actions';
import { isBaseLocale, participantText, setParticipantText, type ParticipantTextField } from '../model/edit';
import { useEditor, useProject } from '../store';
import { ColorInput, Segmented, TextInput } from '../ui/fields';
import { FieldRow, IconButton, More } from '../ui/panel';
import { MediaSlot } from './MediaSlot';

function editParticipant(id: string, fn: (p: Participant) => void, key?: string) {
  update(
    (d) => {
      const p = d.participants.find((x) => x.id === id);
      if (p) fn(p);
    },
    { key: key ? `participant:${id}:${key}` : undefined },
  );
}

/** Who speaks: names, the label above each bubble, avatars and bubble colors. */
export function SpeakersDialog({ onClose }: { onClose: () => void }) {
  const project = useProject();
  const add = () =>
    update((d) => {
      const n = d.participants.length + 1;
      d.participants.push({
        id: newId('muse'),
        kind: 'agent',
        displayName: `Speaker ${n}`,
        ownerLabel: 'Their Muse',
        color: { bubbleFill: '#EEEFF1', bubbleText: '#1C1C1E', label: '#5B5F66' },
        sceneAnchors: {},
      });
    });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[460px]" data-testid="speakers-dialog">
        <DialogHeader>
          <DialogTitle>Speakers</DialogTitle>
        </DialogHeader>
        <div className="-mx-4 flex max-h-[70vh] flex-col gap-3 overflow-y-auto px-4">
          {project.participants.map((p) => (
            <SpeakerCard key={p.id} participant={p} />
          ))}
          <Button variant="ghost" size="sm" className="w-fit text-muted-foreground" onClick={add}>
            <PlusIcon data-icon="inline-start" /> Speaker
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SpeakerCard({ participant: p }: { participant: Participant }) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);
  const base = isBaseLocale(project, locale);
  const lines = project.conversations.reduce((n, c) => n + c.lines.filter((l) => l.speaker === p.id).length, 0);
  const text = (field: ParticipantTextField) => {
    const t = participantText(project, locale, p, field);
    return base ? p[field] : t.overridden ? t.value : '';
  };
  const setTextField = (field: ParticipantTextField, v: string) =>
    update((d) => setParticipantText(d, locale, p.id, field, v), { key: `participant:${p.id}:${field}:${locale}` });

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border p-2.5" data-testid={`speaker-${p.id}`}>
      <div className="flex items-start gap-2">
        <div className="w-[150px] shrink-0">
          <MediaSlot
            assetId={p.avatar}
            kinds={['avatar', 'image']}
            emptyLabel="Avatar"
            detail="Drop an image"
            onAssign={(a) => editParticipant(p.id, (x) => (x.avatar = a.id))}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <TextInput aria-label="Name" value={text('displayName')} placeholder={p.displayName} onChange={(v) => setTextField('displayName', v)} />
          <TextInput aria-label="Label above the bubble" value={text('ownerLabel')} placeholder={p.ownerLabel || 'Label above the bubble'} onChange={(v) => setTextField('ownerLabel', v)} />
        </div>
        <IconButton
          label={lines ? `Speaks ${lines} line${lines === 1 ? '' : 's'}` : 'Remove speaker'}
          size="icon-xs"
          disabled={lines > 0}
          onClick={() =>
            update((d) => {
              d.participants = d.participants.filter((x) => x.id !== p.id);
              for (const c of d.conversations) c.participants = c.participants.filter((x) => x !== p.id);
              for (const o of Object.values(d.locales)) delete o.participants?.[p.id];
            })
          }
        >
          <Trash2Icon />
        </IconButton>
      </div>
      <FieldRow label="Bubble">
        <ColorInput aria-label="Bubble color" value={p.color.bubbleFill} onChange={(v) => v && editParticipant(p.id, (x) => (x.color.bubbleFill = v), 'fill')} />
      </FieldRow>
      <More label="Advanced" storageKey="speaker">
        <FieldRow label="Text color">
          <ColorInput aria-label="Bubble text color" value={p.color.bubbleText} onChange={(v) => v && editParticipant(p.id, (x) => (x.color.bubbleText = v), 'text')} />
        </FieldRow>
        <FieldRow label="Label color">
          <ColorInput aria-label="Label color" value={p.color.label} onChange={(v) => v && editParticipant(p.id, (x) => (x.color.label = v), 'label')} />
        </FieldRow>
        <FieldRow label="Is">
          <Segmented
            size="sm"
            aria-label="Kind"
            value={p.kind}
            options={[
              { value: 'agent', label: 'A Muse' },
              { value: 'user', label: 'A person' },
            ]}
            onChange={(kind) => editParticipant(p.id, (x) => (x.kind = kind))}
          />
        </FieldRow>
        {p.kind === 'agent' && (
          <FieldRow label="Your Muse" title="Shows the star badge in the phone thread">
            <Switch aria-label="Your Muse" checked={!!p.isOwnMuse} onCheckedChange={(v) => editParticipant(p.id, (x) => (x.isOwnMuse = v))} />
          </FieldRow>
        )}
      </More>
    </div>
  );
}
