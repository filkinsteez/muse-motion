import { LocateFixedIcon, MessagesSquareIcon, SmartphoneIcon, TypeIcon } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import { CARD_DEFAULT_REVEAL_SEC, CARD_WORDMARK_KINDS } from '../../compositions/beats/CardBeat';
import type { Beat, CardBeat, CardReveal, CardWordmark } from '../../engine/schema';
import { resolvedBeat } from '../actions';
import { BEAT_TYPE_LABEL } from '../model/beats';
import { getCardHeadline, setCardHeadline, stringKeys } from '../model/edit';
import { useEditor, useProject } from '../store';
import { BEAT_COLORS } from '../theme';
import { setBeatEnabled } from '../timeline/beatOps';
import { ColorInput, NumberInput, SecondsInput, SelectField, TextInput } from '../ui/fields';
import { ErrorBoundary, FieldRow, More, PanelEmpty, PanelScroll } from '../ui/panel';
import { cardUsesWordmark, editBeat, ensureWordmarkPreviewFrame, LocalizedText } from './common';
import { MediaSlot } from './MediaSlot';
import { PhoneInspector } from './PhoneInspector';
import { SceneInspector } from './SceneInspector';

const TYPE_ICON = { phone: SmartphoneIcon, scene: MessagesSquareIcon, card: TypeIcon } as const;

/** The right panel: everything about the selected beat. */
export function Inspector() {
  const project = useProject();
  const beatId = useEditor((s) => s.selection.beatId);
  const beat = project.beats.find((b) => b.id === beatId);
  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar" data-testid="inspector">
      {beat ? (
        <>
          <BeatHeader beat={beat} />
          <PanelScroll>
            <ErrorBoundary label="Inspector" resetKey={beat.id}>
              {beat.type === 'phone' && <PhoneInspector beat={beat} />}
              {beat.type === 'scene' && <SceneInspector beat={beat} />}
              {beat.type === 'card' && <CardInspector beat={beat} />}
            </ErrorBoundary>
          </PanelScroll>
        </>
      ) : (
        <PanelEmpty>Select a beat in the timeline.</PanelEmpty>
      )}
    </div>
  );
}

function BeatHeader({ beat }: { beat: Beat }) {
  const project = useProject();
  const enabled = !!resolvedBeat(project, beat.id);
  const Icon = TYPE_ICON[beat.type];
  const colors = BEAT_COLORS[beat.type];
  return (
    <div className="flex flex-col gap-1.5 border-b p-3" data-testid="beat-header">
      <div className="flex items-center gap-2">
        <div className="grid size-7 shrink-0 place-items-center rounded-md" style={{ background: colors.fill, color: colors.text, border: `1px solid ${colors.border}` }}>
          <Icon className="size-3.5" />
        </div>
        <TextInput
          aria-label="Beat name"
          value={beat.label ?? ''}
          placeholder={`${BEAT_TYPE_LABEL[beat.type]} beat`}
          className="h-7 border-transparent bg-transparent px-1.5 text-[13px] font-semibold shadow-none hover:border-input dark:bg-transparent"
          onChange={(v) =>
            editBeat(
              beat.id,
              (b) => {
                if (v) b.label = v;
                else delete b.label;
              },
              'label',
            )
          }
        />
      </div>
      <div className="flex items-center gap-2 pl-9">
        <span className="text-muted-foreground">{BEAT_TYPE_LABEL[beat.type]}</span>
        <SecondsInput
          aria-label="Duration"
          data-testid="beat-duration"
          size="sm"
          className="w-[84px]"
          frames={beat.durationFrames}
          fps={project.fps}
          min={1}
          onChange={(v) => editBeat(beat.id, (b) => (b.durationFrames = v), 'duration')}
        />
        <div className="flex-1" />
        {!enabled && (
          <Button size="sm" variant="outline" onClick={() => setBeatEnabled(beat.id, true)} data-testid="enable-beat">
            Off · Enable
          </Button>
        )}
      </div>
    </div>
  );
}

function CardInspector({ beat }: { beat: CardBeat }) {
  const project = useProject();
  const formatId = useEditor((s) => s.format);
  const edit = (fn: (b: CardBeat) => void, key?: string) => editBeat<CardBeat>(beat.id, fn, key);
  const moved = !!beat.positions?.[formatId];
  return (
    <div className="flex flex-col gap-2 p-3">
      <LocalizedText
        aria-label="Card text"
        base={getCardHeadline(beat, formatId)}
        stringKey={stringKeys.card(beat.id)}
        editKey={`card:${beat.id}`}
        multiline
        onBaseChange={(v) => edit((b) => setCardHeadline(b, formatId, v), 'text')}
      />
      {moved && (
        <Button
          variant="ghost"
          size="sm"
          className="w-fit text-muted-foreground"
          data-testid="card-reset-center"
          title="Put the text back in the middle of the frame"
          onClick={() =>
            edit((b) => {
              if (!b.positions) return;
              delete b.positions[formatId];
              if (Object.keys(b.positions).length === 0) delete b.positions;
            })
          }
        >
          <LocateFixedIcon data-icon="inline-start" /> Reset center
        </Button>
      )}
      <FieldRow label="Size">
        <NumberInput
          aria-label="Font size (%)"
          size="sm"
          value={Math.round((beat.fontScale ?? 1) * 100)}
          min={50}
          max={200}
          step={5}
          suffix="%"
          onChange={(pct) =>
            edit((b) => {
              const next = Math.max(0.4, Math.min(2.5, Math.round(pct) / 100));
              if (Math.abs(next - 1) < 0.001) delete b.fontScale;
              else b.fontScale = next;
            }, 'fontScale')
          }
        />
      </FieldRow>
      <FieldRow label="Reveal">
        <SelectField<CardReveal>
          size="sm"
          aria-label="Reveal preset"
          value={beat.reveal ?? 'words'}
          options={[
            { value: 'staccato', label: 'Staccato' },
            { value: 'words', label: 'Float' },
            { value: 'fade', label: 'Fade' },
            { value: 'none', label: 'None' },
          ]}
          onChange={(v) =>
            edit((b) => {
              if (v === 'words') delete b.reveal;
              else b.reveal = v;
            })
          }
        />
      </FieldRow>
      <FieldRow label="Colors">
        <ColorInput aria-label="Background" value={beat.background} onChange={(v) => v && edit((b) => (b.background = v), 'bg')} />
        <ColorInput aria-label="Text color" value={beat.color} onChange={(v) => v && edit((b) => (b.color = v), 'color')} />
      </FieldRow>
      {cardUsesWordmark(beat) && <CardWordmarkFields beat={beat} />}
      {beat.plateStyle === 'inline' && (
        <FieldRow label="Show inline pills">
          <Switch
            aria-label="Show inline pills"
            checked={beat.showInlinePlates !== false}
            onCheckedChange={(on) =>
              edit((b) => {
                if (on) delete b.showInlinePlates;
                else b.showInlinePlates = false;
              })
            }
          />
        </FieldRow>
      )}
      <More label="Advanced" storageKey="card">
        {(beat.reveal ?? 'words') !== 'none' && (
          <FieldRow label="Reveal time">
            <SecondsInput
              aria-label="Reveal duration"
              frames={beat.fadeInFrames ?? Math.max(1, Math.round(project.fps * CARD_DEFAULT_REVEAL_SEC))}
              fps={project.fps}
              min={1}
              max={beat.durationFrames}
              onChange={(v) => edit((b) => (b.fadeInFrames = v), 'fade')}
            />
          </FieldRow>
        )}
      </More>
    </div>
  );
}

function CardWordmarkFields({ beat }: { beat: CardBeat }) {
  const wordmark = beat.wordmark;
  const setWordmark = (fn: (w: CardWordmark) => void, key: string) => {
    ensureWordmarkPreviewFrame(beat.id);
    editBeat<CardBeat>(
      beat.id,
      (b) => {
        if (!b.wordmark) return;
        const next = { ...b.wordmark };
        fn(next);
        b.wordmark = next;
      },
      `wordmark:${key}`,
    );
  };
  return (
    <div className="flex flex-col gap-2" data-testid="card-wordmark-fields">
      <FieldRow label="Wordmark">
        <MediaSlot
          testId="card-wordmark-slot"
          assetId={wordmark?.asset}
          kinds={[...CARD_WORDMARK_KINDS]}
          emptyLabel="Choose wordmark image or Lottie"
          detail={wordmark ? undefined : 'Fills the {{wordmark}} token'}
          onAssign={(a) => editBeat<CardBeat>(beat.id, (b) => (b.wordmark = { ...(b.wordmark ?? {}), asset: a.id }))}
        />
      </FieldRow>
      {wordmark && (
        <>
          <FieldRow label="Wordmark size">
            <NumberInput
              aria-label="Wordmark size (%)"
              size="sm"
              value={Math.round((wordmark.scale ?? 1) * 100)}
              min={50}
              max={200}
              step={1}
              suffix="%"
              onChange={(pct) =>
                setWordmark((w) => {
                  const next = Math.max(0.5, Math.min(2, Math.round(pct) / 100));
                  if (Math.abs(next - 1) < 0.001) delete w.scale;
                  else w.scale = next;
                }, 'scale')
              }
            />
          </FieldRow>
          <FieldRow label="Wordmark offset">
            <NumberInput
              aria-label="Wordmark vertical offset (% of headline size)"
              size="sm"
              value={Math.round((wordmark.offsetY ?? 0) * 1000) / 10}
              min={-50}
              max={50}
              step={0.5}
              precision={1}
              suffix="%"
              onChange={(pct) =>
                setWordmark((w) => {
                  const next = Math.max(-0.5, Math.min(0.5, Math.round(pct * 10) / 1000));
                  if (Math.abs(next) < 0.0005) delete w.offsetY;
                  else w.offsetY = next;
                }, 'offsetY')
              }
            />
          </FieldRow>
        </>
      )}
    </div>
  );
}
