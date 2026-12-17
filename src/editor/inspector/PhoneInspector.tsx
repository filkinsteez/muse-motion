import { ArrowDownToLineIcon, LayoutGridIcon, MessageSquareTextIcon, PlusIcon, RotateCcwIcon, ShuffleIcon, XIcon } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { getPhoneRest } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import { resolvePunchInForFormat } from '../../compositions/device/motion';
import { DEFAULT_FINISH, DEFAULT_TURN, FINISH_PRESETS, resolveTurn } from '../../compositions/device3d/specs';
import { COLLABORATOR_STEP_IDS, COLLABORATOR_STEP_LABELS } from '../../compositions/space/figmaSkiTripCollaborators/steps';
import { resolveCollaboratorSteps } from '../../compositions/space/figmaSkiTripCollaborators/timeline';
import { DEFAULT_SPACE, SPACE_IDS, SPACES } from '../../compositions/space/spaces';
import { MOTION as MUSE_CHAT_MOTION } from '../../compositions/thread/museChat/tokens';
import type { Asset, FormatId, Phone3DFinish, Phone3DTurn, PhoneBeat, PhoneMove, PhonePunchIn, PhonePunchInFraming, PhonePunchInMode, PhoneRest, Project, ScreenState, WebGL3DDevice } from '../../engine/schema';
import { cn } from '../../lib/utils';
import { DialogueSection } from '../dialogue/DialoguePanel';
import { isModelAsset, remapScreenStrings, sortScreenStates } from '../model/edit';
import { setFlowCue } from '../model/spaceFlow';
import { assetName } from '../panels/AssetsPanel';
import { getState, toast, useEditor, useProject } from '../store';
import { currentResolvedBeat, update } from '../actions';
import { ColorInput, NumberInput, SecondsInput, Segmented, SelectField, TextInput } from '../ui/fields';
import { FieldRow, IconButton, More } from '../ui/panel';
import { ConversationPicker, editBeat, FramingControls, GridField } from './common';
import { MediaSlot } from './MediaSlot';

const SPACE_OPTIONS = [...SPACE_IDS]
  .sort((a, b) => Number(SPACES[b].approved) - Number(SPACES[a].approved))
  .map((id) => ({ value: id, label: SPACES[id].label.replace(/\s+stand-in$/i, '') }));

const DIRECTIONS: { value: PhoneMove['direction']; label: string }[] = [
  { value: 'bottom', label: 'Bottom' },
  { value: 'top', label: 'Top' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'none', label: 'None' },
];

type Edit = (fn: (b: PhoneBeat) => void, key?: string) => void;

function phoneBeat(d: Project, id: string): PhoneBeat | undefined {
  const b = d.beats.find((x) => x.id === id);
  return b?.type === 'phone' ? b : undefined;
}

const sortScreens = sortScreenStates;

export function PhoneInspector({ beat }: { beat: PhoneBeat }) {
  const project = useProject();
  const formatId = useEditor((s) => s.format);
  const fps = project.fps;
  const edit: Edit = (fn, key) => editBeat<PhoneBeat>(beat.id, fn, key);
  const thread = beat.screen.find((s): s is Extract<ScreenState, { kind: 'thread' }> => s.kind === 'thread');

  const addScreen = (kind: 'image' | 'thread' | 'space') => {
    const s = getState();
    const rb = currentResolvedBeat(project, s.frame);
    const here = rb?.beat.id === beat.id ? s.frame - rb.start : -1;
    const lastAt = beat.screen.length ? Math.max(...beat.screen.map((x) => x.atFrame)) : -1;
    const at = beat.screen.length === 0 ? 0 : here > lastAt ? here : Math.min(beat.durationFrames - 1, lastAt + fps);
    const state: ScreenState =
      kind === 'thread'
        ? { kind: 'thread', atFrame: at, conversation: project.conversations[0]?.id ?? '', template: 'museChat' }
        : kind === 'space'
          ? { kind: 'space', atFrame: at, template: 'sharedSpace', space: 'family-hub', animate: true }
          : { kind: 'image', atFrame: at, asset: '', fit: 'cover' };
    update((d) => {
      phoneBeat(d, beat.id)?.screen.push(state);
      sortScreens(d, beat.id);
    });
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-col gap-1" data-testid="screens">
        <Label className="text-muted-foreground">Screens</Label>
        {beat.screen.map((state, i) => (
          <ScreenRow key={i} beat={beat} state={state} index={i} />
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="w-fit text-muted-foreground" data-testid="add-screen">
              <PlusIcon data-icon="inline-start" /> Screen
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem onSelect={() => addScreen('image')}>Image or video</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => addScreen('thread')}>Chat thread</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => addScreen('space')}>Shared space</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <PhoneDevice beat={beat} edit={edit} />
      <PhoneFraming beat={beat} edit={edit} formatId={formatId} />
      <PunchInSection beat={beat} edit={edit} />

      {thread && <DialogueSection beat={beat} conversationId={thread.conversation} thread />}

      <More label="Advanced" storageKey="phone">
        <PhoneAdvanced beat={beat} edit={edit} />
      </More>
    </div>
  );
}

function ScreenRow({ beat, state, index }: { beat: PhoneBeat; state: ScreenState; index: number }) {
  const project = useProject();
  const remove = () =>
    update((d) => {
      const b = phoneBeat(d, beat.id);
      if (!b) return;
      b.screen.splice(index, 1);
      remapScreenStrings(d, beat.id, (i) => (i === index ? null : i > index ? i - 1 : i));
    });
  const setAt = (atFrame: number) =>
    update(
      (d) => {
        const s = phoneBeat(d, beat.id)?.screen[index];
        if (s) s.atFrame = atFrame;
        sortScreens(d, beat.id);
      },
      { key: `screen-at:${beat.id}:${index}` },
    );
  const assign = (asset: Asset) =>
    update((d) => {
      const b = phoneBeat(d, beat.id);
      const s = b?.screen[index];
      if (!b || !s) return;
      b.screen[index] = asset.kind === 'video' ? { kind: 'video', atFrame: s.atFrame, asset: asset.id } : { kind: 'image', atFrame: s.atFrame, asset: asset.id, fit: 'cover' };
    });

  const asset = state.kind === 'image' || state.kind === 'video' ? project.assets.find((a) => a.id === state.asset) : undefined;
  return (
    <div className="group flex items-center gap-1.5" data-testid={`screen-${index}`}>
      <div className="min-w-0 flex-1">
        {state.kind === 'thread' ? (
          <div className="flex flex-col gap-1.5 p-1">
            <div className="flex items-center gap-2">
              <div className="grid size-11 shrink-0 place-items-center rounded bg-background text-muted-foreground">
                <MessageSquareTextIcon className="size-4" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[11px] text-muted-foreground">Chat thread</span>
                <ConversationPicker
                  aria-label="Thread dialogue"
                  value={state.conversation}
                  onChange={(id) =>
                    update((d) => {
                      const s = phoneBeat(d, beat.id)?.screen[index];
                      if (s?.kind === 'thread') s.conversation = id;
                    })
                  }
                />
              </div>
            </div>
            {state.template === 'museChat' && (
              <>
                <div className="grid grid-cols-3 gap-1.5" data-testid={`thread-typing-${index}`}>
                  <GridField label="Typing">
                    <NumberInput
                      aria-label="Typing duration (seconds)"
                      size="sm"
                      value={Number((state.typeSeconds ?? MUSE_CHAT_MOTION.typeSeconds).toFixed(2))}
                      min={0}
                      max={5}
                      step={0.05}
                      precision={2}
                      suffix="s"
                      onChange={(v) =>
                        update(
                          (d) => {
                            const s = phoneBeat(d, beat.id)?.screen[index];
                            if (s?.kind === 'thread') s.typeSeconds = Math.round(v * 100) / 100;
                          },
                          { key: `thread:${beat.id}:${index}:typeSeconds` },
                        )
                      }
                    />
                  </GridField>
                  <GridField
                    label="Variation"
                    action={
                      <IconButton
                        label="Shuffle typing rhythm"
                        size="icon-xs"
                        className="size-4 [&_svg]:size-3"
                        onClick={() =>
                          update((d) => {
                            const s = phoneBeat(d, beat.id)?.screen[index];
                            if (s?.kind === 'thread') s.typeSeed = (s.typeSeed ?? 0) + 1;
                          })
                        }
                      >
                        <ShuffleIcon />
                      </IconButton>
                    }
                  >
                    <NumberInput
                      aria-label="Typing speed variation (%)"
                      size="sm"
                      value={Math.round((state.typeVariation ?? 0.55) * 100)}
                      min={0}
                      max={100}
                      step={5}
                      suffix="%"
                      onChange={(v) =>
                        update(
                          (d) => {
                            const s = phoneBeat(d, beat.id)?.screen[index];
                            if (s?.kind === 'thread') s.typeVariation = Math.max(0, Math.min(1, Math.round(v) / 100));
                          },
                          { key: `thread:${beat.id}:${index}:typeVariation` },
                        )
                      }
                    />
                  </GridField>
                  <GridField label="Send pause">
                    <NumberInput
                      aria-label="Send pause (seconds)"
                      size="sm"
                      value={Number((state.sendPauseSeconds ?? MUSE_CHAT_MOTION.sendPauseSeconds).toFixed(2))}
                      min={0}
                      max={2}
                      step={0.05}
                      precision={2}
                      suffix="s"
                      onChange={(v) =>
                        update(
                          (d) => {
                            const s = phoneBeat(d, beat.id)?.screen[index];
                            if (s?.kind === 'thread') s.sendPauseSeconds = Math.round(v * 100) / 100;
                          },
                          { key: `thread:${beat.id}:${index}:sendPauseSeconds` },
                        )
                      }
                    />
                  </GridField>
                </div>
                <div className="flex flex-col gap-1 pt-0.5">
                  <FieldRow label="Show chat avatars">
                    <Switch
                      aria-label="Show chat avatars"
                      checked={state.showChatAvatars !== false}
                      onCheckedChange={(on) =>
                        update((d) => {
                          const s = phoneBeat(d, beat.id)?.screen[index];
                          if (s?.kind === 'thread') {
                            if (on) delete s.showChatAvatars;
                            else s.showChatAvatars = false;
                          }
                        })
                      }
                    />
                  </FieldRow>
                  <FieldRow label="Show eyebrow">
                    <Switch
                      aria-label="Show eyebrow"
                      checked={state.showEyebrow !== false}
                      onCheckedChange={(on) =>
                        update((d) => {
                          const s = phoneBeat(d, beat.id)?.screen[index];
                          if (s?.kind === 'thread') {
                            if (on) delete s.showEyebrow;
                            else s.showEyebrow = false;
                          }
                        })
                      }
                    />
                  </FieldRow>
                  <FieldRow label="Human face in eyebrow">
                    <Switch
                      aria-label="Human face in eyebrow"
                      checked={state.showEyebrowAvatar !== false}
                      disabled={state.showEyebrow === false}
                      onCheckedChange={(on) =>
                        update((d) => {
                          const s = phoneBeat(d, beat.id)?.screen[index];
                          if (s?.kind === 'thread') {
                            if (on) delete s.showEyebrowAvatar;
                            else s.showEyebrowAvatar = false;
                          }
                        })
                      }
                    />
                  </FieldRow>
                </div>
              </>
            )}
          </div>
        ) : state.kind === 'space' ? (
          <div className="flex flex-col gap-1.5 p-1">
            <div className="flex items-center gap-2">
              <div className="grid size-11 shrink-0 place-items-center rounded bg-background text-muted-foreground">
                <LayoutGridIcon className="size-4" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[11px] text-muted-foreground">Shared space</span>
                <SelectField
                  aria-label="Space"
                  size="sm"
                  value={state.space ?? DEFAULT_SPACE}
                  options={SPACE_OPTIONS}
                  onChange={(space) =>
                    update((d) => {
                      const s = phoneBeat(d, beat.id)?.screen[index];
                      if (s?.kind === 'space') s.space = space;
                    })
                  }
                />
              </div>
              <label className="flex shrink-0 items-center gap-1.5 self-end pb-1 text-[11px] text-muted-foreground">
                <span>Animate</span>
                <Switch
                  aria-label="Animate shared space build"
                  checked={state.animate !== false}
                  onCheckedChange={(animate) =>
                    update((d) => {
                      const s = phoneBeat(d, beat.id)?.screen[index];
                      if (s?.kind === 'space') s.animate = animate;
                    })
                  }
                />
              </label>
            </div>
            {state.space === 'girls-mountain-weekend' && (
              <FieldRow label="Human photos">
                <Switch
                  aria-label="Show human photos in shared space"
                  checked={state.showHumanPhotos !== false}
                  onCheckedChange={(on) =>
                    update((d) => {
                      const s = phoneBeat(d, beat.id)?.screen[index];
                      if (s?.kind === 'space') {
                        if (on) delete s.showHumanPhotos;
                        else s.showHumanPhotos = false;
                      }
                    })
                  }
                />
              </FieldRow>
            )}
          </div>
        ) : (
          <MediaSlot
            testId={`screen-slot-${index}`}
            assetId={asset?.id}
            kinds={['image', 'avatar', 'video']}
            onAssign={assign}
            emptyLabel={state.kind === 'placeholder' ? 'Placeholder' : 'Drop a screen here'}
            detail={state.kind === 'placeholder' || asset?.placeholder ? 'Placeholder · drop the approved screen' : undefined}
          />
        )}
      </div>
      {(index > 0 || state.atFrame > 0) && (
        <SecondsInput aria-label="Cuts in at" size="sm" className="w-[72px]" frames={state.atFrame} fps={project.fps} max={beat.durationFrames - 1} onChange={setAt} />
      )}
      <IconButton label="Remove screen" size="icon-xs" className="opacity-0 group-hover:opacity-100" onClick={remove}>
        <XIcon />
      </IconButton>
    </div>
  );
}

const FINISHES: { id: Phone3DFinish; label: string }[] = [
  { id: 'natural-titanium', label: 'Natural Titanium' },
  { id: 'silver', label: 'Silver' },
  { id: 'black-titanium', label: 'Black Titanium' },
  { id: 'desert-titanium', label: 'Desert Titanium' },
];

const hexColor = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

function PhoneDevice({ beat, edit }: { beat: PhoneBeat; edit: Edit }) {
  const project = useProject();
  const frames = project.assets.filter((a) => a.kind === 'device' && !isModelAsset(a));
  const { device } = beat;
  const finish = device.kind === 'webgl3d' ? (device.finish ?? DEFAULT_FINISH) : null;
  return (
    <div className="flex flex-col gap-1.5">
      <FieldRow label="Device">
        <SelectField
          aria-label="Device"
          size="sm"
          value={device.kind === 'webgl3d' ? 'webgl3d' : device.kind === 'asset' ? device.asset : 'placeholder'}
          options={[
            { value: 'webgl3d', label: '3D Studio Phone (WebGL)' },
            { value: 'placeholder', label: '2D Placeholder' },
            ...frames.map((a) => ({ value: a.id, label: assetName(a) })),
          ]}
          onChange={(v) =>
            edit((b) => {
              b.device = v === 'webgl3d' ? { kind: 'webgl3d', finish: DEFAULT_FINISH } : v === 'placeholder' ? { kind: 'placeholder' } : { kind: 'asset', asset: v };
            })
          }
        />
      </FieldRow>
      {finish && (
        <FieldRow label="Finish">
          <div role="radiogroup" aria-label="Finish" className="flex min-w-0 items-center gap-1.5">
            {FINISHES.map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={finish === f.id}
                aria-label={f.label}
                title={f.label}
                data-testid={`finish-${f.id}`}
                onClick={() =>
                  edit((b) => {
                    if (b.device.kind === 'webgl3d') b.device.finish = f.id;
                  })
                }
                className={cn(
                  'size-5 shrink-0 rounded-full border border-white/25 transition-shadow',
                  finish === f.id ? 'ring-2 ring-selection ring-offset-2 ring-offset-background' : 'hover:ring-1 hover:ring-muted-foreground/60',
                )}
                style={{ background: hexColor(FINISH_PRESETS[f.id].metalColor) }}
              />
            ))}
            <span className="ml-1 truncate text-[11px] text-muted-foreground">{FINISHES.find((f) => f.id === finish)?.label}</span>
          </div>
        </FieldRow>
      )}
    </div>
  );
}

const REST_TURN_FIELDS: { key: keyof Phone3DTurn; label: string; min: number; max: number; step: number }[] = [
  { key: 'yawEndDeg', label: 'Yaw', min: -90, max: 90, step: 0.5 },
  { key: 'pitchEndDeg', label: 'Pitch', min: -90, max: 90, step: 0.5 },
  { key: 'rollEndDeg', label: 'Roll', min: -45, max: 45, step: 0.5 },
  { key: 'holdFloatDeg', label: 'Drift', min: 0, max: 5, step: 0.1 },
];

const START_TURN_FIELDS: { key: keyof Phone3DTurn; label: string; min: number; max: number; step: number }[] = [
  { key: 'yawStartDeg', label: 'Start Yaw', min: -90, max: 90, step: 1 },
  { key: 'pitchStartDeg', label: 'Start Pitch', min: -90, max: 90, step: 1 },
  { key: 'rollStartDeg', label: 'Start Roll', min: -45, max: 45, step: 1 },
];

function Phone3DAdvanced({ device, edit }: { device: WebGL3DDevice; edit: Edit }) {
  const project = useProject();
  const models = project.assets.filter((a) => a.kind === 'device' && isModelAsset(a));
  const turn = resolveTurn(device.turn);
  const setTurn = (key: keyof Phone3DTurn, value: number) =>
    edit((b) => {
      if (b.device.kind !== 'webgl3d') return;
      const next: Phone3DTurn = { ...b.device.turn, [key]: value };
      if (value === DEFAULT_TURN[key]) delete next[key];
      if (Object.keys(next).length) b.device.turn = next;
      else delete b.device.turn;
    }, `turn:${key}`);

  return (
    <>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-muted-foreground">Entrance rotation</span>
        {device.turn && (
          <IconButton
            label="Reset rotation"
            size="icon-xs"
            onClick={() =>
              edit((b) => {
                if (b.device.kind === 'webgl3d') delete b.device.turn;
              })
            }
          >
            <RotateCcwIcon />
          </IconButton>
        )}
      </div>
      <div className="grid grid-cols-4 gap-1.5" data-testid="phone-3d-turn">
        {REST_TURN_FIELDS.map((f) => (
          <GridField key={f.key} label={f.label}>
            <NumberInput
              aria-label={`${f.label} (degrees)`}
              size="sm"
              value={turn[f.key]}
              min={f.min}
              max={f.max}
              step={f.step}
              precision={f.step < 1 ? 1 : 0}
              suffix="°"
              onChange={(v) => setTurn(f.key, v)}
            />
          </GridField>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {START_TURN_FIELDS.map((f) => (
          <GridField key={f.key} label={f.label}>
            <NumberInput
              aria-label={`${f.label} (degrees)`}
              size="sm"
              value={turn[f.key]}
              min={f.min}
              max={f.max}
              step={f.step}
              precision={0}
              suffix="°"
              onChange={(v) => setTurn(f.key, v)}
            />
          </GridField>
        ))}
      </div>
      {models.length > 0 && (
        <FieldRow label="3D model">
          <SelectField
            aria-label="3D model"
            size="sm"
            value={device.modelAsset ?? 'builtin'}
            options={[{ value: 'builtin', label: 'Built-in phone' }, ...models.map((a) => ({ value: a.id, label: assetName(a) }))]}
            onChange={(v) =>
              edit((b) => {
                if (b.device.kind !== 'webgl3d') return;
                if (v === 'builtin') {
                  delete b.device.modelAsset;
                  delete b.device.screenMeshName;
                } else b.device.modelAsset = v;
              })
            }
          />
        </FieldRow>
      )}
      {device.modelAsset && (
        <FieldRow label="Screen mesh">
          <TextInput
            aria-label="Screen mesh name"
            className="h-6"
            value={device.screenMeshName ?? ''}
            placeholder="Auto-detect"
            onChange={(v) =>
              edit((b) => {
                if (b.device.kind !== 'webgl3d') return;
                if (v.trim()) b.device.screenMeshName = v.trim();
                else delete b.device.screenMeshName;
              }, 'screen-mesh')
            }
          />
        </FieldRow>
      )}
    </>
  );
}

/** Where the phone rests in the current format. 100% scale is the format's default phone height. */
function PhoneFraming({ beat, edit, formatId }: { beat: PhoneBeat; edit: Edit; formatId: FormatId }) {
  const format = getFormat(formatId);
  const rest = getPhoneRest(beat, format);
  const base = getPhoneRest({ ...beat, layout: {} }, format).height;
  const set = (patch: Partial<PhoneRest>, key: string) => edit((b) => (b.layout[formatId] = { ...getPhoneRest(b, format), ...patch }), `framing:${formatId}:${key}`);
  const centered = rest.cx === format.width / 2 && rest.cy === format.height / 2;
  return (
    <FramingControls
      noun="Phone"
      testId="phone-framing"
      formatId={formatId}
      x={rest.cx}
      y={rest.cy}
      scale={Math.round((rest.height / base) * 100)}
      scaleRange={[30, 300]}
      xRange={[-format.width, format.width * 2]}
      yRange={[-format.height, format.height * 2]}
      onChange={(field, v) => set(field === 'x' ? { cx: v } : field === 'y' ? { cy: v } : { height: Math.round((base * v) / 100) }, field)}
      onCenter={centered ? undefined : () => set({ cx: format.width / 2, cy: format.height / 2 }, 'center')}
      onReset={beat.layout[formatId] ? () => edit((b) => delete b.layout[formatId]) : undefined}
    />
  );
}

const ZOOM_FRAMES = 18;

function PunchInSection({ beat, edit }: { beat: PhoneBeat; edit: Edit }) {
  const fps = useProject().fps;
  const formatId = useEditor((s) => s.format);
  const punchIn = beat.punchIn;
  const mode: PhonePunchInMode = punchIn ? (punchIn.mode ?? (punchIn.durationFrames === 0 ? 'cut' : 'zoom')) : 'cut';
  const framing = punchIn ? resolvePunchInForFormat(punchIn, formatId) : null;
  const set = (patch: Partial<PhonePunchIn>, key: string) =>
    edit((b) => {
      if (b.punchIn) Object.assign(b.punchIn, patch);
    }, `punch-in:${key}`);
  const setFmt = (patch: Partial<PhonePunchInFraming>, key: string) =>
    edit((b) => {
      if (!b.punchIn) return;
      b.punchIn.formats = { ...(b.punchIn.formats ?? {}), [formatId]: { ...(b.punchIn.formats?.[formatId] ?? {}), ...patch } };
    }, `punch-in:${formatId}:${key}`);
  const startAtPlayhead = () => {
    const s = getState();
    const rb = s.project ? currentResolvedBeat(s.project, s.frame) : undefined;
    if (!punchIn || rb?.beat.id !== beat.id) {
      toast('Move the playhead into this beat first');
      return;
    }
    const at = Math.max(0, Math.min(beat.durationFrames - 1, s.frame - rb.start));
    const patch: Partial<PhonePunchIn> = { startFrame: at };
    if (mode === 'zoom') patch.durationFrames = Math.max(1, Math.min(punchIn.durationFrames, beat.durationFrames - at));
    set(patch, 'start');
  };

  return (
    <div className="flex flex-col gap-1.5">
      <FieldRow label="Punch in">
        <Switch
          aria-label="Punch in"
          checked={!!punchIn}
          onCheckedChange={(on) =>
            edit((b) => {
              if (!on) delete b.punchIn;
              else b.punchIn = { startFrame: Math.max(0, Math.min(60, b.durationFrames - 1)), durationFrames: 0, scale: 1.48, focusY: 0.23, easing: 'easeInOutCubic' };
            })
          }
        />
        {punchIn && (
          <Segmented<PhonePunchInMode>
            size="sm"
            aria-label="Punch in style"
            value={mode}
            options={[
              { value: 'cut', label: 'Cut' },
              { value: 'match', label: 'Match' },
              { value: 'zoom', label: 'Zoom' },
            ]}
            onChange={(style) =>
              edit((b) => {
                if (!b.punchIn) return;
                b.punchIn.mode = style;
                if (style === 'cut') b.punchIn.durationFrames = 0;
                else if (style === 'match') {
                  b.punchIn.durationFrames = 0;
                  b.punchIn.rampFrames = b.punchIn.rampFrames ?? 6;
                  b.punchIn.easeFrames = b.punchIn.easeFrames ?? 10;
                } else {
                  b.punchIn.durationFrames = Math.max(1, Math.min(b.punchIn.durationFrames || ZOOM_FRAMES, b.durationFrames - b.punchIn.startFrame));
                }
              })
            }
          />
        )}
      </FieldRow>
      {punchIn && (
        <div className="flex flex-col gap-1.5" data-testid="punch-in">
          <div className={cn('grid gap-1.5', mode === 'zoom' ? 'grid-cols-3' : 'grid-cols-2')}>
            <GridField
              label={mode === 'cut' ? 'Cut at' : 'Start'}
              action={
                <IconButton label={mode === 'cut' ? 'Cut at the playhead' : 'Start at the playhead'} size="icon-xs" className="size-4 [&_svg]:size-3" onClick={startAtPlayhead} data-testid="punch-in-at-playhead">
                  <ArrowDownToLineIcon />
                </IconButton>
              }
            >
              <SecondsInput aria-label="Punch in start" size="sm" frames={punchIn.startFrame} fps={fps} max={beat.durationFrames - 1} onChange={(startFrame) => set({ startFrame }, 'start')} />
            </GridField>
            {mode === 'zoom' && (
              <GridField label="Duration">
                <SecondsInput aria-label="Punch in duration" size="sm" frames={punchIn.durationFrames} fps={fps} min={1} max={beat.durationFrames} onChange={(durationFrames) => set({ durationFrames }, 'duration')} />
              </GridField>
            )}
            <GridField label={`Zoom · ${formatId.replace('x', ':')}`}>
              <NumberInput aria-label="Punch in zoom" size="sm" value={Math.round((framing?.scale ?? punchIn.scale) * 100)} min={100} max={250} step={5} suffix="%" onChange={(v) => setFmt({ scale: v / 100 }, 'zoom')} />
            </GridField>
          </div>
          {mode === 'match' && (
            <div className="grid grid-cols-2 gap-1.5">
              <GridField label="Ramp">
                <SecondsInput aria-label="Match ramp" size="sm" frames={punchIn.rampFrames ?? 6} fps={fps} min={1} max={Math.max(2, Math.min(36, punchIn.startFrame || beat.durationFrames - 1))} onChange={(rampFrames) => set({ rampFrames }, 'ramp')} />
              </GridField>
              <GridField label="Ease">
                <SecondsInput aria-label="Match ease" size="sm" frames={punchIn.easeFrames ?? 10} fps={fps} min={1} max={Math.max(2, beat.durationFrames - punchIn.startFrame)} onChange={(easeFrames) => set({ easeFrames }, 'ease')} />
              </GridField>
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <GridField label="Focus X">
              <NumberInput
                aria-label="Punch in focus X"
                size="sm"
                value={Math.round((framing?.focusX ?? 0.5) * 100)}
                min={0}
                max={100}
                suffix="%"
                title="Where on the phone to hold in frame: 0% left, 100% right"
                onChange={(v) => setFmt({ focusX: v / 100 }, 'focus-x')}
              />
            </GridField>
            <GridField label="Focus Y">
              <NumberInput
                aria-label="Punch in focus Y"
                size="sm"
                value={Math.round((framing?.focusY ?? 0.24) * 100)}
                min={0}
                max={100}
                suffix="%"
                title="Where on the phone to hold in frame: 0% top, 100% bottom"
                onChange={(v) => setFmt({ focusY: v / 100 }, 'focus-y')}
              />
            </GridField>
          </div>
          {beat.device.kind === 'webgl3d' && framing && (
            <div className="grid grid-cols-3 gap-1.5">
              <GridField label="Tilt Yaw">
                <NumberInput aria-label="Punch in yaw" size="sm" value={framing.yawDeg} min={-90} max={90} step={0.5} precision={1} suffix="°" onChange={(v) => setFmt({ yawDeg: v }, 'yaw')} />
              </GridField>
              <GridField label="Pitch">
                <NumberInput aria-label="Punch in pitch" size="sm" value={framing.pitchDeg} min={-90} max={90} step={0.5} precision={1} suffix="°" onChange={(v) => setFmt({ pitchDeg: v }, 'pitch')} />
              </GridField>
              <GridField label="Roll">
                <NumberInput aria-label="Punch in roll" size="sm" value={framing.rollDeg} min={-45} max={45} step={0.5} precision={1} suffix="°" onChange={(v) => setFmt({ rollDeg: v }, 'roll')} />
              </GridField>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MoveRows({ move, fps, max, onChange }: { move: PhoneMove; fps: number; max: number; onChange: (m: PhoneMove) => void }) {
  return (
    <>
      <FieldRow label="From">
        <Segmented size="sm" aria-label="From" value={move.direction} options={DIRECTIONS} onChange={(direction) => onChange({ ...move, direction })} />
      </FieldRow>
      {move.direction !== 'none' && (
        <FieldRow label="Start · length">
          <SecondsInput aria-label="Start" size="sm" frames={move.startFrame} fps={fps} max={max} onChange={(startFrame) => onChange({ ...move, startFrame })} />
          <SecondsInput aria-label="Length" size="sm" frames={move.durationFrames} fps={fps} max={max} onChange={(durationFrames) => onChange({ ...move, durationFrames })} />
        </FieldRow>
      )}
    </>
  );
}

function PhoneAdvanced({ beat, edit }: { beat: PhoneBeat; edit: Edit }) {
  const project = useProject();
  const fps = project.fps;
  const settle = beat.entrance.startFrame + beat.entrance.durationFrames;
  const threads = beat.screen.map((s, i) => ({ s, i })).filter((x): x is { s: Extract<ScreenState, { kind: 'thread' }>; i: number } => x.s.kind === 'thread');
  const spaces = beat.screen.map((s, i) => ({ s, i })).filter((x): x is { s: Extract<ScreenState, { kind: 'space' }>; i: number } => x.s.kind === 'space');

  return (
    <>
      <span className="text-[11px] font-medium text-muted-foreground">Comes in</span>
      <MoveRows move={beat.entrance} fps={fps} max={beat.durationFrames} onChange={(m) => edit((b) => (b.entrance = m), 'entrance')} />
      <FieldRow label="Leaves">
        <Switch
          aria-label="Leaves"
          checked={!!beat.exit}
          onCheckedChange={(on) =>
            edit((b) => {
              if (!on) delete b.exit;
              else b.exit = { direction: 'bottom', startFrame: Math.max(0, b.durationFrames - 14), durationFrames: 12, easing: 'easeInCubic' };
            })
          }
        />
      </FieldRow>
      {beat.exit && <MoveRows move={beat.exit} fps={fps} max={beat.durationFrames} onChange={(m) => edit((b) => (b.exit = m), 'exit')} />}

      <FieldRow label="Screen starts">
        <SecondsInput aria-label="Screen starts" size="sm" frames={beat.screenStartFrame} fps={fps} max={beat.durationFrames} onChange={(v) => edit((b) => (b.screenStartFrame = v), 'screenStart')} />
        {beat.screenStartFrame !== settle && (
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => edit((b) => (b.screenStartFrame = settle))} title="When the phone stops moving">
            When it lands
          </Button>
        )}
      </FieldRow>

      <FieldRow label="Background">
        <Segmented
          size="sm"
          aria-label="Background"
          value={beat.background.kind === 'color' ? 'color' : beat.background.kind === 'transparent' ? 'transparent' : beat.background.kind}
          options={[
            { value: 'transparent', label: 'None' },
            { value: 'color', label: 'Color' },
            ...(beat.background.kind === 'image' || beat.background.kind === 'video' ? [{ value: beat.background.kind, label: beat.background.kind === 'image' ? 'Image' : 'Video' }] : []),
          ]}
          onChange={(kind) => edit((b) => (b.background = { ...b.background, kind, ...(kind === 'color' && !b.background.color ? { color: '#ffffff' } : {}) }))}
        />
        {beat.background.kind === 'color' && (
          <ColorInput aria-label="Background color" value={beat.background.color} onChange={(color) => color && edit((b) => (b.background = { ...b.background, color }), 'bgcolor')} />
        )}
      </FieldRow>

      {beat.device.kind === 'webgl3d' && <Phone3DAdvanced device={beat.device} edit={edit} />}
      <FieldRow label="Shadow">
        <Switch aria-label="Contact shadow" checked={!!beat.contactShadow} onCheckedChange={(v) => edit((b) => (b.contactShadow = v))} />
      </FieldRow>

      {threads.map(({ s, i }) =>
        s.template === 'museChat' ? (
          <FieldRow key={i} label="Keyboard">
            <Switch
              aria-label="Show iOS keyboard while typing"
              checked={s.showKeyboard === true}
              onCheckedChange={(on) =>
                edit((b) => {
                  const st = b.screen[i];
                  if (st?.kind === 'thread') {
                    if (on) st.showKeyboard = true;
                    else delete st.showKeyboard;
                  }
                })
              }
            />
          </FieldRow>
        ) : null,
      )}

      {spaces.map(({ s, i }) => (
        <div key={`space-${i}`} className="flex flex-col gap-2">
          <FieldRow label="Build starts" title="Offset from Screen starts when the shared space build animation begins">
            <SecondsInput
              aria-label="Shared space build starts"
              size="sm"
              frames={s.buildStart ?? 0}
              fps={fps}
              max={beat.durationFrames}
              onChange={(v) =>
                edit((b) => {
                  const st = b.screen[i];
                  if (st?.kind !== 'space') return;
                  if (v) st.buildStart = v;
                  else delete st.buildStart;
                }, `space-build-start:${i}`)
              }
            />
          </FieldRow>
          <FieldRow label="Placeholder" title="Shown on screen and flagged in render manifests; clear once approved">
            <TextInput
              aria-label="Shared space placeholder reason"
              value={s.placeholderReason ?? ''}
              placeholder="None (approved)"
              onChange={(v) =>
                edit((b) => {
                  const st = b.screen[i];
                  if (st?.kind !== 'space') return;
                  if (v.trim()) st.placeholderReason = v;
                  else delete st.placeholderReason;
                }, `space-placeholder:${i}`)
              }
            />
          </FieldRow>
          {s.space === 'figma-ski-trip-collaborators' && (
            <>
              <span className="text-[11px] font-medium text-muted-foreground">Flow taps</span>
              <div className="grid grid-cols-2 gap-1.5" data-testid={`space-flow-${i}`}>
                {COLLABORATOR_STEP_IDS.map((id) => (
                  <GridField key={id} label={COLLABORATOR_STEP_LABELS[id]}>
                    <NumberInput
                      aria-label={`${COLLABORATOR_STEP_LABELS[id]} tap frame`}
                      size="sm"
                      value={resolveCollaboratorSteps(s.flow, fps)[id].at}
                      min={0}
                      suffix="f"
                      onChange={(v) =>
                        edit((b) => {
                          const st = b.screen[i];
                          if (st?.kind === 'space') st.flow = setFlowCue(st.flow, id, v);
                        }, `space-flow:${i}:${id}`)
                      }
                    />
                  </GridField>
                ))}
              </div>
            </>
          )}
        </div>
      ))}
    </>
  );
}
