import { ChevronDownIcon, MagnetIcon, MoveHorizontalIcon, PlusIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Label } from '../../components/ui/label';
import { Spinner } from '../../components/ui/spinner';
import { Switch } from '../../components/ui/switch';
import { getPlateFit } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import { applyTimingEdits, bestPlateTrim, snapLinesForBeat, snapLinesToReactions, timingEdits, type SnapResult, type TrimCandidate } from '../../engine/motion';
import type { CharacterZone, PlateFit, SceneBeat, ZonePart } from '../../engine/schema';
import { getAsset } from '../../engine/timeline';
import { useMotionTracks } from '../../motion-ui';
import { update } from '../actions';
import { DialogueSection } from '../dialogue/DialoguePanel';
import { setState, toast, useEditor, useProject } from '../store';
import { SecondsInput, Segmented, SelectField } from '../ui/fields';
import { FieldRow, IconButton, More } from '../ui/panel';
import { setView } from '../view';
import { editBeat, FramingControls } from './common';
import { MediaSlot } from './MediaSlot';

export function SceneInspector({ beat }: { beat: SceneBeat }) {
  const project = useProject();
  const fps = project.fps;
  const edit = (fn: (b: SceneBeat) => void, key?: string) => editBeat<SceneBeat>(beat.id, fn, key);
  const plate = getAsset(project, beat.plate);

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-col gap-1">
        <Label className="text-muted-foreground">Plate</Label>
        <MediaSlot
          testId="plate-slot"
          assetId={beat.plate}
          kinds={['video', 'image']}
          emptyLabel="Drop a plate video"
          detail={plate?.placeholder ? 'Placeholder · drop the approved plate' : undefined}
          onAssign={(a) => edit((b) => (b.plate = a.id))}
        />
        {plate?.kind === 'video' && (
          <FieldRow label="Start at">
            <SecondsInput aria-label="Plate start" size="sm" frames={beat.plateTrimInFrame ?? 0} fps={fps} onChange={(v) => edit((b) => (b.plateTrimInFrame = v), 'trim')} />
          </FieldRow>
        )}
        {plate?.kind === 'video' && <MotionActions beat={beat} />}
      </div>

      {beat.plate && <SceneFraming beat={beat} />}

      <DialogueSection beat={beat} conversationId={beat.conversation} />

      <More label="Advanced" storageKey="scene">
        <SceneAdvanced beat={beat} />
      </More>
    </div>
  );
}

/** "Snap cues" moves cues onto the speakers' reactions; "Align plate" slides the plate instead. Both preview first. */
function MotionActions({ beat }: { beat: SceneBeat }) {
  const project = useProject();
  const projectKey = useEditor((s) => s.projectKey);
  const locale = useEditor((s) => s.locale);
  const motion = useMotionTracks(projectKey ?? undefined, beat.id, { key: project.revision });
  const [snap, setSnap] = useState<SnapResult | null>(null);
  const [trims, setTrims] = useState<{ pick: TrimCandidate; all: TrimCandidate[]; current: number } | null>(null);
  const fps = project.fps;

  const clear = () => {
    setSnap(null);
    setTrims(null);
    setView({ snapPreview: null, trimPreview: null });
  };

  if (!motion.data) {
    return motion.loading ? (
      <div className="flex items-center gap-2 pl-1 text-[11px] text-muted-foreground">
        <Spinner className="size-3" /> Reading the characters' motion…
      </div>
    ) : null;
  }
  const data = motion.data;

  const previewSnap = () => {
    clear();
    const lines = snapLinesForBeat(project, beat, locale, { lockBaseTiming: true });
    const result = snapLinesToReactions(lines, data, { fps, locale, readingSpeed: project.readingSpeed, beatDuration: beat.durationFrames });
    if (!result.changed) {
      toast('The cues already land on the reactions.', 'info');
      return;
    }
    setSnap(result);
    setView({
      snapPreview: {
        beatId: beat.id,
        cues: result.lines.map((l) => ({ lineId: l.lineId, speaker: l.speaker, inFrame: l.to, typing: lines.find((x) => x.id === l.lineId)?.typing })),
      },
    });
  };
  const applySnap = () => {
    if (!snap) return;
    update((d) => {
      const b = d.beats.find((x): x is SceneBeat => x.id === beat.id && x.type === 'scene');
      if (b) Object.assign(d, applyTimingEdits(d, timingEdits(d, b, locale, snap.lines)));
    });
    clear();
  };

  const previewTrim = () => {
    clear();
    const lines = snapLinesForBeat(project, beat, locale);
    const result = bestPlateTrim(lines, data, { beatDuration: beat.durationFrames });
    const current = beat.plateTrimInFrame ?? 0;
    if (result.best.trim === current) {
      toast('The plate already lines up with the cues.', 'info');
      return;
    }
    setTrims({ pick: result.best, all: [result.best, ...result.alternatives], current });
    setView({ trimPreview: { beatId: beat.id, trim: result.best.trim } });
  };
  const pickTrim = (c: TrimCandidate) => {
    if (!trims) return;
    setTrims({ ...trims, pick: c });
    setView({ trimPreview: { beatId: beat.id, trim: c.trim } });
  };
  const applyTrim = () => {
    if (!trims) return;
    const trim = trims.pick.trim;
    editBeat<SceneBeat>(beat.id, (b) => (b.plateTrimInFrame = trim));
    clear();
  };

  const moved = snap?.lines.filter((l) => l.delta !== 0).length ?? 0;
  const sec = (f: number) => `${(f / fps).toFixed(2)}s`;
  return (
    <div className="flex flex-col gap-1.5 pl-1" data-testid="motion-actions">
      <div className="flex gap-1">
        <Button variant="outline" size="sm" onClick={previewSnap} title="Move each cue onto its speaker's reaction in the plate">
          <MagnetIcon data-icon="inline-start" /> Snap cues
        </Button>
        <Button variant="outline" size="sm" onClick={previewTrim} title="Slide the plate so the reactions land on the cues">
          <MoveHorizontalIcon data-icon="inline-start" /> Align plate
        </Button>
      </div>
      {snap && (
        <div className="flex items-center gap-1.5 rounded-md bg-selection/10 px-2 py-1">
          <span className="flex-1">
            Move {moved} cue{moved === 1 ? '' : 's'} (dashed in the timeline)
          </span>
          <Button size="xs" onClick={applySnap} data-testid="apply-snap">
            Apply
          </Button>
          <Button size="xs" variant="ghost" onClick={clear}>
            Cancel
          </Button>
        </div>
      )}
      {trims && (
        <div className="flex items-center gap-1.5 rounded-md bg-selection/10 px-2 py-1">
          <span className="flex-1">
            Start plate at {sec(trims.pick.trim)} (now {sec(trims.current)})
          </span>
          {trims.all.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon-xs" variant="ghost" aria-label="Other options">
                  <ChevronDownIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {trims.all.map((c) => (
                  <DropdownMenuItem key={c.trim} onSelect={() => pickTrim(c)}>
                    {sec(c.trim)} · {Math.round(c.score * 100)}% match
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button size="xs" onClick={applyTrim} data-testid="apply-trim">
            Apply
          </Button>
          <Button size="xs" variant="ghost" onClick={clear}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

const PARTS: { value: ZonePart | 'any'; label: string }[] = [
  { value: 'any', label: 'Whole' },
  { value: 'head', label: 'Head' },
  { value: 'body', label: 'Body' },
  { value: 'legs', label: 'Legs' },
];

/** The plate's framing in the current format: offset from centered and scale on top of Fit/Fill. */
function SceneFraming({ beat }: { beat: SceneBeat }) {
  const formatId = useEditor((s) => s.format);
  const format = getFormat(formatId);
  const fit = getPlateFit(beat, format);
  const edit = (fn: (b: SceneBeat) => void, key?: string) => editBeat<SceneBeat>(beat.id, fn, key);
  const setFit = (patch: Partial<PlateFit>, key: string) => edit((b) => (b.plateLayout[formatId] = { ...getPlateFit(b, format), ...patch }), `fit:${formatId}:${key}`);
  return (
    <FramingControls
      noun="Plate"
      testId="plate-framing"
      formatId={formatId}
      x={Math.round(fit.offsetX)}
      y={Math.round(fit.offsetY)}
      scale={Math.round(fit.scale * 100)}
      scaleRange={[50, 350]}
      xRange={[-format.width * 2, format.width * 2]}
      yRange={[-format.height * 2, format.height * 2]}
      onChange={(field, v) => setFit(field === 'x' ? { offsetX: v } : field === 'y' ? { offsetY: v } : { scale: v / 100 }, field)}
      onCenter={fit.offsetX || fit.offsetY ? () => setFit({ offsetX: 0, offsetY: 0 }, 'center') : undefined}
      onReset={beat.plateLayout[formatId] ? () => edit((b) => delete b.plateLayout[formatId]) : undefined}
      extra={
        <Segmented
          size="sm"
          aria-label="Fit or fill"
          value={fit.mode}
          options={[
            { value: 'contain', label: 'Fit' },
            { value: 'cover', label: 'Fill' },
          ]}
          onChange={(mode) => setFit({ mode }, 'mode')}
        />
      }
    />
  );
}

function SceneAdvanced({ beat }: { beat: SceneBeat }) {
  const project = useProject();
  const overlays = useEditor((s) => s.overlays);
  const fps = project.fps;
  const edit = (fn: (b: SceneBeat) => void, key?: string) => editBeat<SceneBeat>(beat.id, fn, key);
  const speakers = project.conversations.find((c) => c.id === beat.conversation)?.participants ?? project.participants.map((p) => p.id);
  const editZone = (i: number, patch: Partial<CharacterZone>) =>
    edit((b) => {
      const z = b.characterZones[i];
      if (!z) return;
      Object.assign(z, patch);
      if (!z.participant) delete z.participant;
      if (!z.part) delete z.part;
    });

  return (
    <>
      <FieldRow label="Cue offset">
        <SecondsInput aria-label="Cue offset" size="sm" min={-9999} frames={beat.conversationStart ?? 0} fps={fps} onChange={(v) => edit((b) => (b.conversationStart = v), 'convStart')} />
      </FieldRow>
      <FieldRow label="Speaker labels">
        <Switch aria-label="Speaker labels" checked={beat.speakerLabels !== false} onCheckedChange={(v) => edit((b) => (b.speakerLabels = v))} />
      </FieldRow>
      <FieldRow label="Speaker avatars">
        <Switch
          aria-label="Speaker avatars"
          checked={beat.speakerAvatars !== false}
          disabled={beat.speakerLabels === false}
          onCheckedChange={(v) => edit((b) => (b.speakerAvatars = v))}
        />
      </FieldRow>

      <span className="pt-1 text-[11px] font-medium text-muted-foreground">Character zones</span>
      {beat.characterZones.map((z, i) => (
        <div key={i} className="group flex items-center gap-1.5">
          <span className="w-4 text-center text-[11px] text-muted-foreground">{i + 1}</span>
          <SelectField
            aria-label={`Zone ${i + 1} character`}
            size="sm"
            value={z.participant ?? 'auto'}
            options={[{ value: 'auto', label: 'Auto' }, ...speakers.map((id) => ({ value: id, label: project.participants.find((p) => p.id === id)?.displayName ?? id }))]}
            onChange={(v) => editZone(i, { participant: v === 'auto' ? undefined : v })}
          />
          <SelectField
            aria-label={`Zone ${i + 1} part`}
            size="sm"
            className="w-[84px]"
            value={z.part ?? 'any'}
            options={PARTS}
            onChange={(v) => editZone(i, { part: v === 'any' ? undefined : (v as ZonePart) })}
          />
          <IconButton label="Remove zone" size="icon-xs" className="opacity-0 group-hover:opacity-100" onClick={() => edit((b) => b.characterZones.splice(i, 1))}>
            <XIcon />
          </IconButton>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="w-fit text-muted-foreground"
        onClick={() => {
          edit((b) => b.characterZones.push({ x: 0.35, y: 0.3, width: 0.3, height: 0.5 }));
          if (!overlays.characterZones) setState({ overlays: { ...overlays, characterZones: true } });
        }}
      >
        <PlusIcon data-icon="inline-start" /> Zone
      </Button>
    </>
  );
}
