import {
  Accordion,
  AccordionItem,
  AccordionItemHeader,
  AccordionItemPanel,
  AccordionItemTitle,
  ActionButton,
  ColorSwatch,
  ColorSwatchPicker,
  Menu,
  MenuItem,
  MenuTrigger,
  Picker,
  PickerItem,
  SegmentedControl,
  SegmentedControlItem,
  Switch,
} from '@react-spectrum/s2';
import type { Key } from '@react-types/shared';
import {
  ArrowDownToLineIcon,
  ArrowLeftRightIcon,
  ArrowRightIcon,
  CrosshairIcon,
  LayoutGridIcon,
  MessageSquareTextIcon,
  PlusIcon,
  RotateCcwIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolvePunchInForFormat } from '../../compositions/device/motion';
import {
  DEFAULT_FINISH,
  DEFAULT_TURN,
  FINISH_PRESETS,
  finishSwatchHex,
  resolveTurn,
  STUDIO_FINISH_ORDER,
} from '../../compositions/device3d/specs';
import { activeScreenIndex } from '../../compositions/screens/screenState';
import {
  COLLABORATOR_STEP_IDS,
  COLLABORATOR_STEP_LABELS,
  type CollaboratorStepId,
} from '../../compositions/space/figmaSkiTripCollaborators/steps';
import { resolveCollaboratorSteps } from '../../compositions/space/figmaSkiTripCollaborators/timeline';
import { DEFAULT_SPACE, SPACE_IDS, SPACES } from '../../compositions/space/spaces';
import { getPhoneRest } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import type {
  Asset,
  DeviceOverlay,
  FormatId,
  Phone3DFinish,
  Phone3DTurn,
  PhoneBeat,
  PhoneMove,
  PhonePunchIn,
  PhonePunchInFraming,
  PhonePunchInMode,
  PhoneRest,
  Project,
  ScreenState,
  SpaceFlowCue,
  WebGL3DDevice,
} from '../../engine/schema';
import { activeDeviceOverlays } from '../../engine/timeline';
import {
  currentResolvedBeat,
  resolvedBeat,
  resolvedDeviceOverlay,
  seek,
  select,
  setPlaying,
  update,
} from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { MediaSlot } from '../../editor/inspector/MediaSlot';
import { isModelAsset, remapScreenStrings, sortScreenStates } from '../../editor/model/edit';
import { setFlowCue } from '../../editor/model/spaceFlow';
import { assetName } from '../../editor/panels/AssetsPanel';
import { getState, toast, useEditor, useProject } from '../../editor/store';
import {
  addBeatPoseAtPlayhead,
  addPoseAtPlayhead,
  editDeviceOverlay,
  ensurePhoneBaseLayoutPreviewFrame,
  isSwapPose,
  swapFocusAtPlayhead,
} from '../../editor/timeline/deviceOverlayOps';
import { normalizeHex } from '../../editor/ui/fields';
import { DialGroup, DialScrub, DialSecondsScrub, InlineSecondsField } from '../components/DialScrub';
import { EasingField } from '../components/EasingPicker';
import { ensureEntrancePreviewFrame, ensureTurnPreviewFrame } from './EntranceInspectorS2';
import { ensurePunchInTiltPreviewFrame } from './PunchInInspectorS2';
import { entranceOffTimeline, useFallbackTiming, withEntranceDirection } from './timelineTiming';
import { hasActiveBeatTransition, TransitionControlsS2, useTransitionSectionFocus } from './TransitionControlsS2';
import { TypingControlsS2 } from './TypingControlsS2';

const SPACE_OPTIONS = [...SPACE_IDS]
  .sort((a, b) => Number(SPACES[b].approved) - Number(SPACES[a].approved))
  .map((id) => ({ value: id, label: SPACES[id].label.replace(/\s+stand-in$/i, '') }));

export const DIRECTIONS: { value: PhoneMove['direction']; label: string }[] = [
  { value: 'bottom', label: 'Bottom' },
  { value: 'top', label: 'Top' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'none', label: 'None' },
];

export const FINISHES: { id: Phone3DFinish; label: string; hex: string }[] = STUDIO_FINISH_ORDER.map((id) => ({
  id,
  label: FINISH_PRESETS[id].label,
  hex: finishSwatchHex(id),
}));

const ZOOM_FRAMES = 18;
const MAX_CROSSFADE_FRAMES = 24;

type Edit = (fn: (b: PhoneBeat) => void, key?: string) => void;

function phoneTarget(d: Project, id: string): PhoneBeat | DeviceOverlay | undefined {
  const b = d.beats.find((x) => x.id === id);
  if (b?.type === 'phone') return b;
  return d.deviceOverlays?.find((x) => x.id === id);
}

export function PhoneClipS2({
  beat,
  overlay,
  onEditScript,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  onEditScript: () => void;
}) {
  const project = useProject();
  const formatId = useEditor((s) => s.format);
  const fps = project.fps;
  const edit: Edit = (fn, key) => {
    if (overlay) {
      editDeviceOverlay(overlay.id, (o) => fn(o as unknown as PhoneBeat), key);
    } else {
      editBeat<PhoneBeat>(beat.id, fn, key);
    }
  };

  // Screen, Transform, Device open by default (plus Timing & Motion on DeviceOverlay,
  // Motion when PhoneBeat has poses, or Transitions if active on PhoneBeat).
  const hasPoses = (beat.poses?.length ?? 0) > 0;
  const [expandedKeys, setExpandedKeys] = useState<Set<Key>>(() => {
    if (overlay) return new Set<Key>(['timing', 'screen', 'transform', 'device', 'motion']);
    const keys: Key[] = ['screen', 'transform', 'device'];
    if (hasPoses) keys.push('motion');
    if (hasActiveBeatTransition(beat)) keys.push('transitions');
    return new Set(keys);
  });
  useEffect(() => {
    if (!hasPoses) return;
    setExpandedKeys((prev) => {
      if (prev.has('motion')) return prev;
      const next = new Set(prev);
      next.add('motion');
      return next;
    });
  }, [beat.id, hasPoses]);
  useTransitionSectionFocus(beat.id, setExpandedKeys);

  const addScreen = (kind: 'image' | 'thread' | 'space') => {
    const s = getState();
    let here = -1;
    if (overlay) {
      const inside = s.frame >= overlay.startFrame && s.frame < overlay.startFrame + overlay.durationFrames;
      here = inside ? s.frame - overlay.startFrame : -1;
    } else {
      const rb = currentResolvedBeat(project, s.frame);
      here = rb?.beat.id === beat.id ? s.frame - rb.start : -1;
    }
    const lastAt = beat.screen.length ? Math.max(...beat.screen.map((x) => x.atFrame)) : -1;
    const at = beat.screen.length === 0 ? 0 : here > lastAt ? here : Math.min(Math.max(0, beat.durationFrames - 1), lastAt + fps);
    const state: ScreenState =
      kind === 'thread'
        ? { kind: 'thread', atFrame: at, conversation: project.conversations[0]?.id ?? '', template: 'museChat' }
        : kind === 'space'
          ? { kind: 'space', atFrame: at, template: 'sharedSpace', space: 'muse-network', animate: true }
          : { kind: 'image', atFrame: at, asset: '', fit: 'cover' };
    update((d) => {
      phoneTarget(d, beat.id)?.screen.push(state);
      sortScreenStates(d, beat.id);
    });
  };

  return (
    <Accordion
      allowsMultipleExpanded
      density="compact"
      size="S"
      expandedKeys={expandedKeys}
      onExpandedChange={setExpandedKeys}
      UNSAFE_className="s2-accordion"
    >
      {/* 0. Overlay Timing (Device track clip only) */}
      {overlay && (
        <AccordionItem id="timing" UNSAFE_className="s2-accordion-item" data-testid="section-overlay-timing">
          <AccordionItemHeader>
            <AccordionItemTitle>Timing</AccordionItemTitle>
          </AccordionItemHeader>
          <AccordionItemPanel>
            <DeviceOverlayTimingS2 overlay={overlay} beat={beat} edit={edit} />
          </AccordionItemPanel>
        </AccordionItem>
      )}

      {/* 1. Screen */}
      <AccordionItem id="screen" UNSAFE_className="s2-accordion-item">
        <AccordionItemHeader>
          <AccordionItemTitle>Screen</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <div className="s2-section-body" data-testid="screens">
            <div className="s2-screen-list">
              {beat.screen.map((state, i) => (
                <ScreenRowS2 key={i} beat={beat} overlay={overlay} state={state} index={i} edit={edit} onEditScript={onEditScript} />
              ))}
            </div>
            <div>
              <MenuTrigger>
                <ActionButton isQuiet size="XS" data-testid="add-screen">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <PlusIcon size={12} /> Add screen
                  </span>
                </ActionButton>
                <Menu
                  size="S"
                  onAction={(key) => {
                    const k = String(key);
                    if (k === 'image' || k === 'thread' || k === 'space') addScreen(k);
                  }}
                >
                  <MenuItem id="image">Image or video</MenuItem>
                  <MenuItem id="thread">Chat thread</MenuItem>
                  <MenuItem id="space">Shared space</MenuItem>
                </Menu>
              </MenuTrigger>
            </div>
          </div>
        </AccordionItemPanel>
      </AccordionItem>

      {/* 2. Transform (DialKit) */}
      <AccordionItem id="transform" UNSAFE_className="s2-accordion-item">
        <AccordionItemHeader>
          <AccordionItemTitle>{overlay ? 'Layout' : 'Transform'}</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <PhoneTransformS2 beat={beat} overlay={overlay} edit={edit} formatId={formatId} />
        </AccordionItemPanel>
      </AccordionItem>

      {/* 3. Device */}
      <AccordionItem id="device" UNSAFE_className="s2-accordion-item">
        <AccordionItemHeader>
          <AccordionItemTitle>Device</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <PhoneDeviceS2 beat={beat} edit={edit} />
        </AccordionItemPanel>
      </AccordionItem>

      {/* 4. Motion */}
      <AccordionItem id="motion" UNSAFE_className="s2-accordion-item" data-testid="section-motion">
        <AccordionItemHeader>
          <AccordionItemTitle>Motion</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <PhoneMotionS2 beat={beat} overlay={overlay} edit={edit} />
        </AccordionItemPanel>
      </AccordionItem>

      {/* 5. Transitions (PhoneBeat only) */}
      {!overlay && <TransitionControlsS2 beat={beat} />}

      {/* 6. Background & Timing (PhoneBeat only) */}
      {!overlay && (
        <AccordionItem id="background" UNSAFE_className="s2-accordion-item" data-testid="section-background">
          <AccordionItemHeader>
            <AccordionItemTitle>Background &amp; Timing</AccordionItemTitle>
          </AccordionItemHeader>
          <AccordionItemPanel>
            <PhoneBackgroundTimingS2 beat={beat} edit={edit} />
          </AccordionItemPanel>
        </AccordionItem>
      )}
    </Accordion>
  );
}

// ---------- Device Overlay Timing ----------

function DeviceOverlayTimingS2({
  overlay,
  beat,
  edit,
}: {
  overlay: DeviceOverlay;
  beat: PhoneBeat;
  edit: Edit;
}) {
  const fps = useProject().fps;
  const settle = overlay.entrance.direction === 'none' ? 0 : overlay.entrance.startFrame + overlay.entrance.durationFrames;
  const spaces = beat.screen
    .map((s, i) => ({ s, i }))
    .filter((x): x is { s: Extract<ScreenState, { kind: 'space' }>; i: number } => x.s.kind === 'space');

  return (
    <div className="s2-section-body" data-testid="device-overlay-timing">
      <div className="s2-subhead">
        <span className="s2-subhead-label s2-tabular">
          f{overlay.startFrame}–f{overlay.startFrame + overlay.durationFrames}
        </span>
      </div>

      <div className="s2-subsection">
        <div className="s2-subhead">
          <span className="s2-subhead-label">Screen clock</span>
          {beat.screenStartFrame !== settle && (
            <ActionButton isQuiet size="XS" onPress={() => edit((b) => (b.screenStartFrame = settle))}>
              When it lands
            </ActionButton>
          )}
        </div>
        <DialGroup>
          <DialSecondsScrub
            label="Screen starts"
            frames={beat.screenStartFrame}
            fps={fps}
            maxFrames={beat.durationFrames}
            testId="dial-overlay-screen-start"
            onChange={(v) => edit((b) => (b.screenStartFrame = v), 'screenStart')}
          />
        </DialGroup>
      </div>

      <div className="s2-row">
        <span className="s2-row-label">Contact shadow</span>
        <Switch
          size="S"
          aria-label="Contact shadow"
          isSelected={!!beat.contactShadow}
          onChange={(v) => edit((b) => (b.contactShadow = v))}
        />
      </div>

      {spaces.length > 0 && (
        <div className="s2-subsection">
          {spaces.map(({ s, i }) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <DialGroup>
                <DialSecondsScrub
                  label="Build starts"
                  frames={s.buildStart ?? 0}
                  fps={fps}
                  maxFrames={beat.durationFrames}
                  onChange={(v) =>
                    edit((b) => {
                      const st = b.screen[i];
                      if (st?.kind !== 'space') return;
                      if (v) st.buildStart = v;
                      else delete st.buildStart;
                    }, `space-build-start:${i}`)
                  }
                />
              </DialGroup>
              {s.space === 'figma-ski-trip-collaborators' && (
                <SpaceFlowS2 beat={beat} state={s} index={i} edit={edit} clipStart={overlay.startFrame} />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Space Flow (figma-ski-trip-collaborators) ----------

function SpaceFlowS2({
  beat,
  state,
  index,
  edit,
  clipStart,
}: {
  beat: PhoneBeat;
  state: Extract<ScreenState, { kind: 'space' }>;
  index: number;
  edit: Edit;
  clipStart?: number;
}) {
  const fps = useProject().fps;
  const steps = resolveCollaboratorSteps(state.flow, fps);
  const spaceStart = beat.screenStartFrame + (state.buildStart ?? 0);
  const maxAt = Math.max(1, beat.durationFrames - spaceStart);

  // Parks the playhead mid-answer when it sits outside the step's tap → settle window.
  const seekToStep = (id: CollaboratorStepId, flow: SpaceFlowCue[]) => {
    const s = getState();
    if (!s.project) return;
    const start = clipStart ?? resolvedBeat(s.project, beat.id)?.start ?? resolvedDeviceOverlay(s.project, beat.id)?.start;
    if (start === undefined) return;
    const step = resolveCollaboratorSteps(flow, fps)[id];
    const rel = s.frame - start - spaceStart;
    if (rel >= step.at && rel <= step.start + step.duration) return;
    const maxRel = Math.max(0, beat.durationFrames - 1);
    setPlaying(false);
    seek(start + Math.max(0, Math.min(maxRel, spaceStart + step.start + Math.round(step.duration / 2))));
  };

  const setAt = (id: CollaboratorStepId, atFrame: number) => {
    const flow = setFlowCue(state.flow, id, atFrame);
    edit((b) => {
      const st = b.screen[index];
      if (st?.kind !== 'space') return;
      st.flow = setFlowCue(st.flow, id, atFrame);
    }, `space-flow:${index}:${id}`);
    seekToStep(id, flow);
  };

  return (
    <div className="s2-subsection" data-testid={`space-flow-${index}`}>
      <div className="s2-subhead">
        <span className="s2-subhead-label">Flow</span>
        <ActionButton
          isQuiet
          size="XS"
          isDisabled={!state.flow?.length}
          data-testid={`space-flow-reset-${index}`}
          onPress={() =>
            edit((b) => {
              const st = b.screen[index];
              if (st?.kind === 'space') delete st.flow;
            })
          }
        >
          <span className="s2-btn-inner" style={{ gap: 3 }}>
            <RotateCcwIcon size={11} /> Reset
          </span>
        </ActionButton>
      </div>
      <DialGroup testId={`space-flow-dials-${index}`}>
        {COLLABORATOR_STEP_IDS.map((id) => (
          <DialScrub
            key={id}
            label={COLLABORATOR_STEP_LABELS[id]}
            value={steps[id].at}
            min={0}
            max={maxAt}
            step={1}
            unit="f"
            testId={`dial-space-flow-${index}-${id}`}
            onChange={(v) => setAt(id, v)}
          />
        ))}
      </DialGroup>
    </div>
  );
}

// ---------- Screen Row ----------

/** Parks the playhead mid-dissolve when it sits outside a space state's crossfade window. */
function ensureCrossfadePreviewFrame(beat: PhoneBeat, atFrame: number, crossfadeFrames: number, clipStart?: number) {
  if (crossfadeFrames <= 0) return;
  const s = getState();
  if (!s.project) return;
  const start = clipStart ?? resolvedBeat(s.project, beat.id)?.start;
  if (start === undefined) return;
  const rel = s.frame - start;
  if (rel > atFrame && rel < atFrame + crossfadeFrames) return;
  const maxRel = Math.max(0, beat.durationFrames - 1);
  setPlaying(false);
  seek(start + Math.max(0, Math.min(maxRel, atFrame + Math.round(crossfadeFrames / 2))));
}

function ScreenRowS2({
  beat,
  overlay,
  state,
  index,
  edit,
  onEditScript,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  state: ScreenState;
  index: number;
  edit: Edit;
  onEditScript: () => void;
}) {
  const project = useProject();

  const remove = () =>
    update((d) => {
      const b = phoneTarget(d, beat.id);
      if (!b) return;
      b.screen.splice(index, 1);
      remapScreenStrings(d, beat.id, (i) => (i === index ? null : i > index ? i - 1 : i));
    });

  const setAt = (atFrame: number) =>
    update(
      (d) => {
        const s = phoneTarget(d, beat.id)?.screen[index];
        if (s) s.atFrame = atFrame;
        sortScreenStates(d, beat.id);
      },
      { key: `screen-at:${beat.id}:${index}` },
    );

  const assign = (asset: Asset) =>
    update((d) => {
      const b = phoneTarget(d, beat.id);
      const s = b?.screen[index];
      if (!b || !s) return;
      b.screen[index] =
        asset.kind === 'video'
          ? { kind: 'video', atFrame: s.atFrame, asset: asset.id }
          : { kind: 'image', atFrame: s.atFrame, asset: asset.id, fit: 'cover' };
    });

  const showCutTime = index > 0 || state.atFrame > 0;

  if (state.kind === 'thread') {
    const conv = project.conversations.find((c) => c.id === state.conversation);
    const label = conv?.title || conv?.id || 'Unlinked thread';
    const isMuseChat = state.template === 'museChat';

    return (
      <div className="s2-screen-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }} data-testid={`screen-${index}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="s2-screen-thumb">
            <MessageSquareTextIcon size={15} />
          </div>
          {overlay && project.conversations.length > 0 ? (
            <div style={{ flex: 1, minWidth: 0 }}>
              <Picker
                aria-label="Thread conversation"
                size="S"
                selectedKey={state.conversation || project.conversations[0]?.id}
                onSelectionChange={(k) => {
                  if (k === null) return;
                  update((d) => {
                    const s = phoneTarget(d, beat.id)?.screen[index];
                    if (s?.kind === 'thread') s.conversation = String(k);
                  });
                }}
                UNSAFE_style={{ width: '100%' }}
              >
                {project.conversations.map((c) => (
                  <PickerItem key={c.id} id={c.id}>
                    {c.title || c.id}
                  </PickerItem>
                ))}
              </Picker>
            </div>
          ) : (
            <div className="s2-screen-info">
              <span className="s2-screen-kicker">Chat thread</span>
              <span className="s2-screen-title">{label}</span>
            </div>
          )}
          {showCutTime && (
            <InlineSecondsField
              ariaLabel="Cut in at"
              frames={state.atFrame}
              fps={project.fps}
              max={beat.durationFrames - 1}
              width={36}
              onChange={setAt}
            />
          )}
          <ActionButton isQuiet size="XS" onPress={onEditScript} data-testid="edit-script-link">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              Edit script <ArrowRightIcon size={11} />
            </span>
          </ActionButton>
          {beat.screen.length > 1 && (
            <button type="button" className="s2-icon-btn s2-screen-remove" aria-label="Remove screen" onClick={remove}>
              <XIcon size={12} />
            </button>
          )}
        </div>

        {isMuseChat && (
          <>
            <TypingControlsS2
              beat={beat}
              screenIndex={index}
              state={state}
              grouped
              testIds={{
                group: `thread-typing-dials-${index}`,
                typing: `dial-thread-typing-${index}`,
                variation: `dial-thread-variation-${index}`,
                shuffle: `shuffle-thread-typing-${index}`,
                pause: `dial-thread-pause-${index}`,
              }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }} data-testid={`thread-display-toggles-${index}`}>
              <div className="s2-row" style={{ minHeight: 24 }}>
                <span className="s2-row-label">Show chat avatars</span>
                <Switch
                  size="S"
                  aria-label="Show chat avatars"
                  isSelected={state.showChatAvatars !== false}
                  data-testid={`thread-show-chat-avatars-${index}`}
                  onChange={(on) =>
                    update((d) => {
                      const s = phoneTarget(d, beat.id)?.screen[index];
                      if (s?.kind === 'thread') {
                        if (on) delete s.showChatAvatars;
                        else s.showChatAvatars = false;
                      }
                    })
                  }
                />
              </div>
              <div className="s2-row" style={{ minHeight: 24 }}>
                <span className="s2-row-label">Show eyebrow</span>
                <Switch
                  size="S"
                  aria-label="Show eyebrow"
                  isSelected={state.showEyebrow !== false}
                  data-testid={`thread-show-eyebrow-${index}`}
                  onChange={(on) =>
                    update((d) => {
                      const s = phoneTarget(d, beat.id)?.screen[index];
                      if (s?.kind === 'thread') {
                        if (on) delete s.showEyebrow;
                        else s.showEyebrow = false;
                      }
                    })
                  }
                />
              </div>
              <div className="s2-row" style={{ minHeight: 24 }}>
                <span
                  className="s2-row-label"
                  style={{ opacity: state.showEyebrow === false ? 0.45 : undefined }}
                >
                  Human face in eyebrow
                </span>
                <Switch
                  size="S"
                  aria-label="Human face in eyebrow"
                  isSelected={state.showEyebrowAvatar !== false}
                  isDisabled={state.showEyebrow === false}
                  data-testid={`thread-show-eyebrow-avatar-${index}`}
                  onChange={(on) =>
                    update((d) => {
                      const s = phoneTarget(d, beat.id)?.screen[index];
                      if (s?.kind === 'thread') {
                        if (on) delete s.showEyebrowAvatar;
                        else s.showEyebrowAvatar = false;
                      }
                    })
                  }
                />
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  if (state.kind === 'space') {
    // Mirrors ScreenStack: the dissolve only shows when an earlier state is on screen just before this one cuts in.
    const canCrossfade = activeScreenIndex(beat.screen, state.atFrame - 1) >= 0;
    const setCrossfade = (frames: number) => {
      ensureCrossfadePreviewFrame(beat, state.atFrame, frames, overlay?.startFrame);
      edit((b) => {
        const st = b.screen[index];
        if (st?.kind !== 'space') return;
        if (frames > 0) st.crossfadeFrames = frames;
        else delete st.crossfadeFrames;
      }, `space-crossfade:${index}`);
    };
    return (
      <div className="s2-screen-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }} data-testid={`screen-${index}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="s2-screen-thumb">
            <LayoutGridIcon size={15} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Picker
              aria-label="Shared space"
              size="S"
              selectedKey={state.space ?? DEFAULT_SPACE}
              onSelectionChange={(k) => {
                if (k === null) return;
                update((d) => {
                  const s = phoneTarget(d, beat.id)?.screen[index];
                  if (s?.kind === 'space') s.space = String(k) as typeof s.space;
                });
              }}
              UNSAFE_style={{ width: '100%' }}
            >
              {SPACE_OPTIONS.map((opt) => (
                <PickerItem key={opt.value} id={opt.value}>
                  {opt.label}
                </PickerItem>
              ))}
            </Picker>
          </div>
          {showCutTime && (
            <InlineSecondsField
              ariaLabel="Cut in at"
              frames={state.atFrame}
              fps={project.fps}
              max={beat.durationFrames - 1}
              width={36}
              onChange={setAt}
            />
          )}
          {beat.screen.length > 1 && (
            <button type="button" className="s2-icon-btn s2-screen-remove" aria-label="Remove screen" onClick={remove}>
              <XIcon size={12} />
            </button>
          )}
        </div>
        {canCrossfade && (
          <DialGroup testId={`space-crossfade-${index}`}>
            <DialSecondsScrub
              label="Crossfade"
              frames={state.crossfadeFrames ?? 0}
              fps={project.fps}
              maxFrames={MAX_CROSSFADE_FRAMES}
              testId={`dial-space-crossfade-${index}`}
              onChange={setCrossfade}
            />
          </DialGroup>
        )}
        <div className="s2-row" style={{ minHeight: 22, paddingLeft: 38 }}>
          <span className="s2-row-label">Animate build</span>
          <Switch
            size="S"
            aria-label="Animate shared space build"
            isSelected={state.animate !== false}
            onChange={(animate) =>
              update((d) => {
                const s = phoneTarget(d, beat.id)?.screen[index];
                if (s?.kind === 'space') s.animate = animate;
              })
            }
          />
        </div>
        {state.space === 'girls-mountain-weekend' && (
          <div className="s2-row" style={{ minHeight: 22, paddingLeft: 38 }}>
            <span className="s2-row-label">Human photos</span>
            <Switch
              size="S"
              aria-label="Show human photos in shared space"
              isSelected={state.showHumanPhotos !== false}
              data-testid={`space-show-human-photos-${index}`}
              onChange={(on) =>
                update((d) => {
                  const s = phoneTarget(d, beat.id)?.screen[index];
                  if (s?.kind === 'space') {
                    if (on) delete s.showHumanPhotos;
                    else s.showHumanPhotos = false;
                  }
                })
              }
            />
          </div>
        )}
      </div>
    );
  }

  const asset = state.kind === 'image' || state.kind === 'video' ? project.assets.find((a) => a.id === state.asset) : undefined;
  return (
    <div className="s2-screen-row" data-testid={`screen-${index}`}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <MediaSlot
          testId={`screen-slot-${index}`}
          assetId={asset?.id}
          kinds={['image', 'avatar', 'video']}
          onAssign={assign}
          emptyLabel={state.kind === 'placeholder' ? 'Placeholder' : 'Drop a screen here'}
          detail={state.kind === 'placeholder' || asset?.placeholder ? 'Placeholder · drop approved screen' : undefined}
        />
      </div>
      {showCutTime && (
        <InlineSecondsField
          ariaLabel="Cut in at"
          frames={state.atFrame}
          fps={project.fps}
          max={beat.durationFrames - 1}
          width={36}
          onChange={setAt}
        />
      )}
      {beat.screen.length > 1 && (
        <button type="button" className="s2-icon-btn s2-screen-remove" aria-label="Remove screen" onClick={remove}>
          <XIcon size={12} />
        </button>
      )}
    </div>
  );
}

// ---------- Transform (DialKit) ----------

function PhoneTransformS2({
  beat,
  overlay,
  edit,
  formatId,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  edit: Edit;
  formatId: FormatId;
}) {
  const format = getFormat(formatId);
  const rest = getPhoneRest(beat, format);
  const base = getPhoneRest({ ...beat, layout: {} }, format).height;
  const scalePct = Math.round((rest.height / base) * 100);
  const centered = rest.cx === format.width / 2 && rest.cy === format.height / 2;
  const hasOverride = !!beat.layout[formatId];

  const set = (patch: Partial<PhoneRest>, key: string) => {
    ensurePhoneBaseLayoutPreviewFrame(beat, formatId, overlay?.startFrame);
    edit((b) => {
      b.layout[formatId] = { ...getPhoneRest(b, format), ...patch };
    }, `framing:${formatId}:${key}`);
  };

  return (
    <div className="s2-section-body" data-testid="phone-framing">
      <div className="s2-subhead">
        <span className="s2-subhead-label">{formatId.replace('x', ':')} framing</span>
        <div className="s2-subhead-actions">
          <ActionButton
            isQuiet
            size="XS"
            isDisabled={centered}
            onPress={() => set({ cx: format.width / 2, cy: format.height / 2 }, 'center')}
            data-testid="phone-framing-center"
          >
            <span className="s2-btn-inner" style={{ gap: 3 }}>
              <CrosshairIcon size={11} /> Center
            </span>
          </ActionButton>
          <ActionButton
            isQuiet
            size="XS"
            isDisabled={!hasOverride}
            onPress={() => {
              ensurePhoneBaseLayoutPreviewFrame(beat, formatId, overlay?.startFrame);
              edit((b) => void delete b.layout[formatId]);
            }}
            data-testid="phone-framing-reset"
          >
            <span className="s2-btn-inner" style={{ gap: 3 }}>
              <RotateCcwIcon size={11} /> Reset
            </span>
          </ActionButton>
        </div>
      </div>

      <DialGroup testId="phone-transform-dials">
        <DialScrub
          label="X"
          value={Math.round(rest.cx)}
          min={-Math.round(format.width * 0.5)}
          max={Math.round(format.width * 1.5)}
          step={1}
          unit="px"
          testId="dial-phone-x"
          onChange={(cx) => set({ cx: Math.round(cx) }, 'x')}
        />
        <DialScrub
          label="Y"
          value={Math.round(rest.cy)}
          min={-Math.round(format.height * 0.75)}
          max={Math.round(format.height * 1.75)}
          step={1}
          unit="px"
          testId="dial-phone-y"
          onChange={(cy) => set({ cy: Math.round(cy) }, 'y')}
        />
        {overlay ? (
          <DialScrub
            label="Height"
            value={Math.round(rest.height)}
            min={260}
            max={3200}
            step={1}
            unit="px"
            testId="dial-phone-height"
            onChange={(height) => set({ height: Math.max(100, Math.round(height)) }, 'height')}
          />
        ) : (
          <DialScrub
            label="Scale"
            value={scalePct}
            min={25}
            max={400}
            step={1}
            unit="%"
            testId="dial-phone-scale"
            onChange={(pct) => set({ height: Math.max(100, Math.round((base * pct) / 100)) }, 'scale')}
          />
        )}
      </DialGroup>
    </div>
  );
}

// ---------- Device ----------

function PhoneDeviceS2({ beat, edit }: { beat: PhoneBeat; edit: Edit }) {
  const project = useProject();
  const frames = project.assets.filter((a) => a.kind === 'device' && !isModelAsset(a));
  const { device } = beat;
  const selectedKey = device.kind === 'webgl3d' ? 'webgl3d' : device.kind === 'asset' ? device.asset : 'placeholder';
  const finish = device.kind === 'webgl3d' ? (device.finish ?? DEFAULT_FINISH) : null;
  const activeFinish = finish ? FINISHES.find((f) => f.id === finish) ?? FINISHES[0] : null;

  return (
    <div className="s2-section-body">
      <div className="s2-row">
        <span className="s2-row-label">Model</span>
        <div className="s2-row-control-full" style={{ maxWidth: 215 }}>
          <Picker
            aria-label="Device model"
            size="S"
            selectedKey={selectedKey}
            onSelectionChange={(k) => {
              if (k === null) return;
              const v = String(k);
              edit((b) => {
                b.device =
                  v === 'webgl3d'
                    ? { kind: 'webgl3d', finish: DEFAULT_FINISH }
                    : v === 'placeholder'
                      ? { kind: 'placeholder' }
                      : { kind: 'asset', asset: v };
              });
            }}
            UNSAFE_style={{ width: '100%' }}
          >
            <PickerItem id="webgl3d">3D Studio Phone</PickerItem>
            <PickerItem id="placeholder">2D Placeholder</PickerItem>
            {frames.map((a) => (
              <PickerItem key={a.id} id={a.id}>
                {assetName(a)}
              </PickerItem>
            ))}
          </Picker>
        </div>
      </div>

      {activeFinish && (
        <div className="s2-subsection" data-testid="phone-finish-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Finish</span>
            <span className="s2-finish-name" data-testid="phone-finish-label" style={{ maxWidth: 168, textAlign: 'right' }}>
              {activeFinish.label}
            </span>
          </div>
          <div style={{ height: 54, display: 'flex', alignItems: 'center' }}>
            <ColorSwatchPicker
              aria-label="Phone finish"
              size="S"
              rounding="full"
              density="compact"
              value={activeFinish.hex}
              UNSAFE_style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(5, 24px)',
                gap: 6,
                width: 144,
              }}
              onChange={(color) => {
                const hex = color.toString('hex').toLowerCase();
                const match = FINISHES.find((f) => f.hex.toLowerCase() === hex);
                if (!match) return;
                edit((b) => {
                  if (b.device.kind === 'webgl3d') b.device.finish = match.id;
                });
              }}
            >
              {FINISHES.map((f) => (
                <ColorSwatch key={f.id} color={f.hex} aria-label={f.label} />
              ))}
            </ColorSwatchPicker>
          </div>
        </div>
      )}

      {project.participants.length > 0 && (
        <div className="s2-row">
          <span className="s2-row-label">Owner</span>
          <div className="s2-row-control-full" style={{ maxWidth: 215 }}>
            <Picker
              aria-label="Phone owner"
              size="S"
              selectedKey={beat.owner ?? '__auto__'}
              data-testid="phone-owner-picker"
              onSelectionChange={(k) => {
                if (k === null) return;
                const v = String(k);
                edit((b) => {
                  if (v === '__auto__') delete b.owner;
                  else b.owner = v;
                }, 'owner');
              }}
              UNSAFE_style={{ width: '100%' }}
            >
              <PickerItem id="__auto__">Auto</PickerItem>
              {project.participants.map((p) => (
                <PickerItem key={p.id} id={p.id}>
                  {p.displayName}
                  {p.ownerLabel ? ` (${p.ownerLabel})` : ''}
                </PickerItem>
              ))}
            </Picker>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Motion (Entrance, Punch in, 3D Turn, Exit) ----------

function PhoneMotionS2({ beat, overlay, edit }: { beat: PhoneBeat; overlay?: DeviceOverlay; edit: Edit }) {
  const project = useProject();
  const fps = project.fps;
  const formatId = useEditor((s) => s.format);
  const frame = useEditor((s) => s.frame);
  const overlappingAtPlayhead = overlay ? activeDeviceOverlays(project, frame).length >= 2 : false;
  const poses = beat.poses ?? [];
  const punchIn = beat.punchIn;
  const punchMode: PhonePunchInMode = punchIn ? (punchIn.mode ?? (punchIn.durationFrames === 0 ? 'cut' : 'zoom')) : 'cut';
  const punchFraming = punchIn ? resolvePunchInForFormat(punchIn, formatId) : null;
  const fallbackEntranceTiming = useFallbackTiming(`${beat.id}:entrance`, entranceOffTimeline(beat.entrance, beat.durationFrames));

  const setPunch = (patch: Partial<PhonePunchIn>, key: string) =>
    edit((b) => {
      if (b.punchIn) Object.assign(b.punchIn, patch);
    }, `punch-in:${key}`);

  const setPunchFormat = (patch: Partial<PhonePunchInFraming>, key: string) => {
    if (patch.yawDeg !== undefined || patch.pitchDeg !== undefined || patch.rollDeg !== undefined) {
      ensurePunchInTiltPreviewFrame(beat, overlay?.startFrame);
    }
    edit((b) => {
      if (!b.punchIn) return;
      b.punchIn.formats = {
        ...(b.punchIn.formats ?? {}),
        [formatId]: { ...(b.punchIn.formats?.[formatId] ?? {}), ...patch },
      };
    }, `punch-in:${formatId}:${key}`);
  };

  const setPunchMode = (next: PhonePunchInMode) =>
    edit((b) => {
      if (!b.punchIn) return;
      b.punchIn.mode = next;
      if (next === 'cut') {
        b.punchIn.durationFrames = 0;
      } else if (next === 'match') {
        b.punchIn.durationFrames = 0;
        b.punchIn.rampFrames = b.punchIn.rampFrames ?? 6;
        b.punchIn.easeFrames = b.punchIn.easeFrames ?? 10;
      } else {
        b.punchIn.durationFrames = Math.max(1, Math.min(b.punchIn.durationFrames || ZOOM_FRAMES, b.durationFrames - b.punchIn.startFrame));
      }
    });

  const setPunchToPlayhead = () => {
    const s = getState();
    let clipStart: number | undefined;
    if (overlay) {
      const inside = s.frame >= overlay.startFrame && s.frame < overlay.startFrame + overlay.durationFrames;
      clipStart = inside ? overlay.startFrame : undefined;
    } else {
      const rb = s.project ? currentResolvedBeat(s.project, s.frame) : undefined;
      clipStart = rb?.beat.id === beat.id ? rb.start : undefined;
    }
    if (!punchIn || clipStart === undefined) {
      toast(overlay ? 'Move the playhead into this device overlay first' : 'Move the playhead into this beat first');
      return;
    }
    const at = Math.max(0, Math.min(beat.durationFrames - 1, s.frame - clipStart));
    const patch: Partial<PhonePunchIn> = { startFrame: at };
    if (punchMode === 'zoom') patch.durationFrames = Math.max(1, Math.min(punchIn.durationFrames, beat.durationFrames - at));
    setPunch(patch, 'start');
  };

  return (
    <div className="s2-section-body">
      {/* Entrance */}
      <div className="s2-subsection">
        <div className="s2-subhead">
          <span className="s2-subhead-label">Entrance</span>
        </div>
        <SegmentedControl
          aria-label="Entrance direction"
          isJustified
          UNSAFE_className="s2-seg-compact"
          UNSAFE_style={{ width: '100%' }}
          selectedKey={beat.entrance.direction}
          onSelectionChange={(k) =>
            edit((b) => {
              b.entrance = withEntranceDirection(b.entrance, String(k) as PhoneMove['direction'], b.durationFrames, fps);
            }, 'entrance')
          }
        >
          {DIRECTIONS.map((d) => (
            <SegmentedControlItem key={d.value} id={d.value}>
              {d.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {beat.entrance.direction !== 'none' && (
          <>
            {fallbackEntranceTiming && (
              <DialGroup testId="phone-entrance-timing-dials">
                <div className="s2-dial-grid-2">
                  <DialSecondsScrub
                    label="Start"
                    frames={beat.entrance.startFrame}
                    fps={fps}
                    maxFrames={beat.durationFrames}
                    onChange={(startFrame) => edit((b) => (b.entrance = { ...b.entrance, startFrame }), 'entrance-start')}
                  />
                  <DialSecondsScrub
                    label="Duration"
                    frames={beat.entrance.durationFrames}
                    fps={fps}
                    minFrames={1}
                    maxFrames={beat.durationFrames}
                    onChange={(durationFrames) => edit((b) => (b.entrance = { ...b.entrance, durationFrames }), 'entrance-dur')}
                  />
                </div>
              </DialGroup>
            )}
            <EasingField
              ariaLabel="Entrance easing"
              value={beat.entrance.easing}
              onChange={(easing, source) => {
                if (source === 'curve') ensureEntrancePreviewFrame(beat, overlay?.startFrame);
                edit((b) => {
                  b.entrance = { ...b.entrance, easing };
                }, 'entrance-easing');
              }}
              testId="entrance-easing"
            />
          </>
        )}
      </div>

      {/* Punch in */}
      <div className="s2-subsection" data-testid="punch-in-section">
        <div className="s2-subhead">
          <span className="s2-subhead-label">Punch in</span>
          <div className="s2-subhead-actions">
            {punchIn && (
              <ActionButton isQuiet size="XS" onPress={setPunchToPlayhead} data-testid="punch-in-at-playhead">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <ArrowDownToLineIcon size={11} /> Playhead
                </span>
              </ActionButton>
            )}
            <Switch
              size="S"
              aria-label="Punch in"
              isSelected={!!punchIn}
              onChange={(on) =>
                edit((b) => {
                  if (!on) delete b.punchIn;
                  else
                    b.punchIn = {
                      startFrame: Math.max(0, Math.min(60, b.durationFrames - 1)),
                      durationFrames: 0,
                      scale: 1.48,
                      focusY: 0.23,
                      easing: 'easeInOutCubic',
                    };
                })
              }
            />
          </div>
        </div>

        {punchIn && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="punch-in">
            <SegmentedControl
              aria-label="Punch in style"
              isJustified
              UNSAFE_className="s2-seg-compact"
              UNSAFE_style={{ width: '100%' }}
              selectedKey={punchMode}
              onSelectionChange={(k) => setPunchMode(String(k) as PhonePunchInMode)}
            >
              <SegmentedControlItem id="cut">Cut</SegmentedControlItem>
              <SegmentedControlItem id="match">Match</SegmentedControlItem>
              <SegmentedControlItem id="zoom">Zoom</SegmentedControlItem>
            </SegmentedControl>

            <DialGroup>
              {punchMode === 'match' && (
                <div className="s2-dial-grid-2">
                  <DialSecondsScrub
                    label="Ramp"
                    frames={punchIn.rampFrames ?? 6}
                    fps={fps}
                    minFrames={1}
                    maxFrames={Math.max(2, Math.min(36, punchIn.startFrame || beat.durationFrames - 1))}
                    onChange={(rampFrames) => setPunch({ rampFrames }, 'ramp')}
                  />
                  <DialSecondsScrub
                    label="Ease"
                    frames={punchIn.easeFrames ?? 10}
                    fps={fps}
                    minFrames={1}
                    maxFrames={Math.max(2, beat.durationFrames - punchIn.startFrame)}
                    onChange={(easeFrames) => setPunch({ easeFrames }, 'ease')}
                  />
                </div>
              )}
              <DialScrub
                label={`Zoom · ${formatId.replace('x', ':')}`}
                value={Math.round((punchFraming?.scale ?? punchIn.scale) * 100)}
                min={100}
                max={250}
                step={1}
                unit="%"
                onChange={(v) => setPunchFormat({ scale: Math.round(v) / 100 }, 'zoom')}
              />
              <div className="s2-dial-grid-2">
                <DialScrub
                  label="Focus X"
                  value={Math.round((punchFraming?.focusX ?? 0.5) * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(v) => setPunchFormat({ focusX: Math.round(v) / 100 }, 'focus-x')}
                />
                <DialScrub
                  label="Focus Y"
                  value={Math.round((punchFraming?.focusY ?? 0.24) * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  onChange={(v) => setPunchFormat({ focusY: Math.round(v) / 100 }, 'focus-y')}
                />
              </div>
              {beat.device.kind === 'webgl3d' && punchFraming && (
                <>
                  <DialScrub
                    label="Tilt Yaw"
                    value={Number(punchFraming.yawDeg.toFixed(1))}
                    min={-90}
                    max={90}
                    step={0.5}
                    unit="°"
                    onChange={(v) => setPunchFormat({ yawDeg: Math.round(v * 2) / 2 }, 'yaw')}
                  />
                  <div className="s2-dial-grid-2">
                    <DialScrub
                      label="Pitch"
                      value={Number(punchFraming.pitchDeg.toFixed(1))}
                      min={-90}
                      max={90}
                      step={0.5}
                      unit="°"
                      onChange={(v) => setPunchFormat({ pitchDeg: Math.round(v * 2) / 2 }, 'pitch')}
                    />
                    <DialScrub
                      label="Roll"
                      value={Number(punchFraming.rollDeg.toFixed(1))}
                      min={-45}
                      max={45}
                      step={0.5}
                      unit="°"
                      onChange={(v) => setPunchFormat({ rollDeg: Math.round(v * 2) / 2 }, 'roll')}
                    />
                  </div>
                </>
              )}
            </DialGroup>
          </div>
        )}
      </div>

      {/* 3D Keyframe Poses & Dual-Phone Focus Swap */}
      {(overlay || beat.device.kind === 'webgl3d' || poses.length > 0) && (
        <div className="s2-subsection" data-testid="poses-section">
          <div className="s2-subhead">
            <span className="s2-subhead-label">Poses</span>
            <div className="s2-subhead-actions">
              {overlay && overlappingAtPlayhead && (
                <ActionButton
                  isQuiet
                  size="XS"
                  data-testid="swap-focus-here"
                  onPress={() => swapFocusAtPlayhead(overlay.id)}
                >
                  <span className="s2-btn-inner" style={{ gap: 3 }}>
                    <ArrowLeftRightIcon size={11} /> Swap focus here
                  </span>
                </ActionButton>
              )}
              {(overlay || beat.device.kind === 'webgl3d') && (
                <ActionButton
                  isQuiet
                  size="XS"
                  data-testid="add-pose-btn"
                  onPress={() => (overlay ? addPoseAtPlayhead(overlay.id) : addBeatPoseAtPlayhead(beat.id))}
                >
                  <span className="s2-btn-inner" style={{ gap: 3 }}>
                    <PlusIcon size={11} /> Pose
                  </span>
                </ActionButton>
              )}
            </div>
          </div>
          {poses.length >= 2 && (
            <SegmentedControl
              aria-label="Between poses"
              isJustified
              UNSAFE_className="s2-seg-compact"
              UNSAFE_style={{ width: '100%', marginBottom: 6 }}
              selectedKey={beat.poseInterpolation ?? 'eased'}
              onSelectionChange={(k) =>
                edit((b) => {
                  if (k === 'smooth') b.poseInterpolation = 'smooth';
                  else delete b.poseInterpolation;
                }, 'pose-interpolation')
              }
              data-testid="pose-interpolation"
            >
              <SegmentedControlItem id="eased">Stop at each</SegmentedControlItem>
              <SegmentedControlItem id="smooth">Glide through</SegmentedControlItem>
            </SegmentedControl>
          )}
          {poses.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {poses.map((pose) => {
                const swap = isSwapPose(pose);
                const startSec = (pose.startFrame / fps).toFixed(1);
                const durSec = (pose.durationFrames / fps).toFixed(1);
                const depthLabel = pose.depth !== undefined ? `z ${pose.depth.toFixed(1)}` : null;
                const opacityLabel = pose.opacity !== undefined ? `${Math.round(pose.opacity * 100)}%` : null;
                return (
                  <button
                    key={pose.id}
                    type="button"
                    title={pose.id}
                    data-testid={`pose-row-${pose.id}`}
                    onClick={() => {
                      select(
                        overlay
                          ? { deviceOverlayId: overlay.id, poseId: pose.id, lineId: undefined, punchIn: undefined, entrance: undefined }
                          : { beatId: beat.id, poseId: pose.id, lineId: undefined, punchIn: undefined, entrance: undefined },
                      );
                      const clipStart = overlay ? overlay.startFrame : resolvedBeat(project, beat.id)?.start;
                      if (clipStart !== undefined) {
                        const maxRel = Math.max(0, beat.durationFrames - 1);
                        const targetRel =
                          overlay && swap
                            ? Math.min(maxRel, pose.startFrame + Math.round(pose.durationFrames * 0.5))
                            : Math.min(maxRel, pose.startFrame + pose.durationFrames);
                        setPlaying(false);
                        seek(clipStart + targetRel);
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: '1px solid rgba(255,255,255,0.08)',
                      background: 'rgba(255,255,255,0.035)',
                      color: '#e4e4e7',
                      fontSize: 11,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span className={`s2-pill ${swap ? 's2-pill-accent' : ''}`}>{swap ? 'Swap' : 'Pose'}</span>
                      <span className="s2-tabular" style={{ color: '#a1a1aa' }}>
                        {startSec}s · {durSec}s
                      </span>
                    </span>
                    <span className="s2-tabular" style={{ color: '#71717a', fontSize: 10.5 }}>
                      {[depthLabel, opacityLabel].filter(Boolean).join(' · ') || 'Edit'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3D Turn */}
      {beat.device.kind === 'webgl3d' && (
        <Phone3DTurnS2 beat={beat} overlay={overlay} device={beat.device} hasEntrance={beat.entrance.direction !== 'none'} edit={edit} />
      )}

      {/* Muse chat keyboard toggle */}
      {beat.screen.some((s) => s.kind === 'thread' && s.template === 'museChat') && (
        <div className="s2-subsection" data-testid="thread-keyboard-section">
          {beat.screen.map((s, i) =>
            s.kind === 'thread' && s.template === 'museChat' ? (
              <div key={i} className="s2-row">
                <span className="s2-row-label">Keyboard</span>
                <Switch
                  size="S"
                  aria-label="Show iOS keyboard while typing"
                  isSelected={s.showKeyboard === true}
                  data-testid={`thread-keyboard-${i}`}
                  onChange={(on) =>
                    edit((b) => {
                      const st = b.screen[i];
                      if (st?.kind === 'thread') {
                        if (on) st.showKeyboard = true;
                        else delete st.showKeyboard;
                      }
                    })
                  }
                />
              </div>
            ) : null,
          )}
        </div>
      )}

      {/* Exit */}
      <div className="s2-subsection">
        <div className="s2-subhead">
          <span className="s2-subhead-label">Exit</span>
          <Switch
            size="S"
            aria-label="Exit animation"
            isSelected={!!beat.exit}
            onChange={(on) =>
              edit((b) => {
                if (!on) delete b.exit;
                else b.exit = { direction: 'bottom', startFrame: Math.max(0, b.durationFrames - 14), durationFrames: 12, easing: 'easeInCubic' };
              })
            }
          />
        </div>
        {beat.exit && (
          <>
            <SegmentedControl
              aria-label="Exit direction"
              isJustified
              UNSAFE_className="s2-seg-compact"
              UNSAFE_style={{ width: '100%' }}
              selectedKey={beat.exit.direction}
              onSelectionChange={(k) =>
                edit((b) => {
                  if (b.exit) b.exit = { ...b.exit, direction: String(k) as PhoneMove['direction'] };
                }, 'exit')
              }
            >
              {DIRECTIONS.map((d) => (
                <SegmentedControlItem key={d.value} id={d.value}>
                  {d.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            {beat.exit.direction !== 'none' && (
              <DialGroup>
                <div className="s2-dial-grid-2">
                  <DialSecondsScrub
                    label="Start"
                    frames={beat.exit.startFrame}
                    fps={fps}
                    maxFrames={beat.durationFrames}
                    onChange={(startFrame) => edit((b) => b.exit && (b.exit = { ...b.exit, startFrame }), 'exit-start')}
                  />
                  <DialSecondsScrub
                    label="Duration"
                    frames={beat.exit.durationFrames}
                    fps={fps}
                    maxFrames={beat.durationFrames}
                    onChange={(durationFrames) => edit((b) => b.exit && (b.exit = { ...b.exit, durationFrames }), 'exit-dur')}
                  />
                </div>
              </DialGroup>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------- 3D Turn (DialKit) ----------

function Phone3DTurnS2({
  beat,
  overlay,
  device,
  hasEntrance,
  edit,
}: {
  beat: PhoneBeat;
  overlay?: DeviceOverlay;
  device: WebGL3DDevice;
  hasEntrance: boolean;
  edit: Edit;
}) {
  const project = useProject();
  const models = project.assets.filter((a) => a.kind === 'device' && isModelAsset(a));
  const turn = resolveTurn(device.turn);

  const setTurn = (key: keyof Phone3DTurn, value: number) => {
    ensureTurnPreviewFrame(beat, key, overlay?.startFrame);
    edit((b) => {
      if (b.device.kind !== 'webgl3d') return;
      const next: Phone3DTurn = { ...b.device.turn, [key]: value };
      if (value === DEFAULT_TURN[key]) delete next[key];
      if (Object.keys(next).length) b.device.turn = next;
      else delete b.device.turn;
    }, `turn:${key}`);
  };

  return (
    <div className="s2-subsection" data-testid="phone-3d-turn">
      <div className="s2-subhead" style={{ flexWrap: 'wrap', rowGap: 2 }}>
        <span className="s2-subhead-label">{beat.punchIn ? 'Wide angle (before cut)' : 'Rest angle'}</span>
        {(beat.punchIn || device.turn) && (
          <div className="s2-subhead-actions" style={{ marginLeft: 'auto' }}>
            {beat.punchIn && (
              <ActionButton
                isQuiet
                size="XS"
                onPress={() =>
                  select(
                    overlay
                      ? { deviceOverlayId: overlay.id, lineId: undefined, punchIn: true, entrance: undefined }
                      : { beatId: beat.id, lineId: undefined, punchIn: true, entrance: undefined },
                  )
                }
                data-testid="phone-closeup-angle-link"
              >
                <span className="s2-btn-inner" style={{ gap: 3 }}>
                  Close-up angle <ArrowRightIcon size={11} />
                </span>
              </ActionButton>
            )}
            {device.turn && (
              <ActionButton
                isQuiet
                size="XS"
                onPress={() =>
                  edit((b) => {
                    if (b.device.kind === 'webgl3d') delete b.device.turn;
                  })
                }
              >
                <span className="s2-btn-inner" style={{ gap: 3 }}>
                  <RotateCcwIcon size={11} /> Reset
                </span>
              </ActionButton>
            )}
          </div>
        )}
      </div>

      <DialGroup>
        <DialScrub
          label="Yaw"
          value={Number(turn.yawEndDeg.toFixed(1))}
          min={-90}
          max={90}
          step={0.5}
          unit="°"
          onChange={(v) => setTurn('yawEndDeg', Math.round(v * 2) / 2)}
        />
        <div className="s2-dial-grid-2">
          <DialScrub
            label="Pitch"
            value={Number(turn.pitchEndDeg.toFixed(1))}
            min={-90}
            max={90}
            step={0.5}
            unit="°"
            onChange={(v) => setTurn('pitchEndDeg', Math.round(v * 2) / 2)}
          />
          <DialScrub
            label="Roll"
            value={Number(turn.rollEndDeg.toFixed(1))}
            min={-45}
            max={45}
            step={0.5}
            unit="°"
            onChange={(v) => setTurn('rollEndDeg', Math.round(v * 2) / 2)}
          />
        </div>
        <DialScrub
          label="Drift"
          value={Number(turn.holdFloatDeg.toFixed(1))}
          min={0}
          max={5}
          step={0.1}
          unit="°"
          onChange={(v) => setTurn('holdFloatDeg', Math.round(v * 10) / 10)}
        />
      </DialGroup>

      {hasEntrance && (
        <>
          <div className="s2-subhead" style={{ marginTop: 4 }}>
            <span className="s2-subhead-label">Start angle</span>
          </div>
          <DialGroup>
            <DialScrub
              label="Start Yaw"
              value={Math.round(turn.yawStartDeg)}
              min={-90}
              max={90}
              step={1}
              unit="°"
              onChange={(v) => setTurn('yawStartDeg', Math.round(v))}
            />
            <div className="s2-dial-grid-2">
              <DialScrub
                label="Start Pitch"
                value={Math.round(turn.pitchStartDeg)}
                min={-90}
                max={90}
                step={1}
                unit="°"
                onChange={(v) => setTurn('pitchStartDeg', Math.round(v))}
              />
              <DialScrub
                label="Start Roll"
                value={Math.round(turn.rollStartDeg)}
                min={-45}
                max={45}
                step={1}
                unit="°"
                onChange={(v) => setTurn('rollStartDeg', Math.round(v))}
              />
            </div>
          </DialGroup>
        </>
      )}

      {models.length > 0 && (
        <div className="s2-row">
          <span className="s2-row-label">3D model</span>
          <div className="s2-row-control-full" style={{ maxWidth: 190 }}>
            <Picker
              aria-label="3D model"
              size="S"
              selectedKey={device.modelAsset ?? 'builtin'}
              onSelectionChange={(k) => {
                if (k === null) return;
                const v = String(k);
                edit((b) => {
                  if (b.device.kind !== 'webgl3d') return;
                  if (v === 'builtin') {
                    delete b.device.modelAsset;
                    delete b.device.screenMeshName;
                  } else b.device.modelAsset = v;
                });
              }}
              UNSAFE_style={{ width: '100%' }}
            >
              <PickerItem id="builtin">Built-in phone</PickerItem>
              {models.map((a) => (
                <PickerItem key={a.id} id={a.id}>
                  {assetName(a)}
                </PickerItem>
              ))}
            </Picker>
          </div>
        </div>
      )}

      {device.modelAsset && (
        <div className="s2-row">
          <span className="s2-row-label">Screen mesh</span>
          <input
            type="text"
            aria-label="Screen mesh name"
            className="s2-text-input"
            style={{ maxWidth: 170 }}
            value={device.screenMeshName ?? ''}
            placeholder="Auto-detect"
            onChange={(e) => {
              const v = e.target.value;
              edit((b) => {
                if (b.device.kind !== 'webgl3d') return;
                if (v.trim()) b.device.screenMeshName = v.trim();
                else delete b.device.screenMeshName;
              }, 'screen-mesh');
            }}
          />
        </div>
      )}
    </div>
  );
}

// ---------- Background & Timing ----------

function PhoneBackgroundTimingS2({ beat, edit }: { beat: PhoneBeat; edit: Edit }) {
  const project = useProject();
  const fps = project.fps;
  const settle = beat.entrance.startFrame + beat.entrance.durationFrames;
  const spaces = beat.screen
    .map((s, i) => ({ s, i }))
    .filter((x): x is { s: Extract<ScreenState, { kind: 'space' }>; i: number } => x.s.kind === 'space');

  const bgKind = beat.background.kind;
  const bgColor = beat.background.color ?? '#ffffff';

  return (
    <div className="s2-section-body">
      {/* Screen starts */}
      <div className="s2-subsection">
        <div className="s2-subhead">
          <span className="s2-subhead-label">Screen clock</span>
          {beat.screenStartFrame !== settle && (
            <ActionButton isQuiet size="XS" onPress={() => edit((b) => (b.screenStartFrame = settle))}>
              When it lands
            </ActionButton>
          )}
        </div>
        <DialGroup>
          <DialSecondsScrub
            label="Screen starts"
            frames={beat.screenStartFrame}
            fps={fps}
            maxFrames={beat.durationFrames}
            onChange={(v) => edit((b) => (b.screenStartFrame = v), 'screenStart')}
          />
        </DialGroup>
      </div>

      {/* Background */}
      <div className="s2-subsection">
        <div className="s2-row">
          <span className="s2-row-label">Background</span>
          <SegmentedControl
            aria-label="Background"
            UNSAFE_className="s2-seg-compact"
            selectedKey={bgKind}
            onSelectionChange={(k) => {
              const kind = String(k) as PhoneBeat['background']['kind'];
              edit((b) => {
                b.background = {
                  ...b.background,
                  kind,
                  ...(kind === 'color' && !b.background.color ? { color: '#ffffff' } : {}),
                };
              });
            }}
          >
            <SegmentedControlItem id="transparent">None</SegmentedControlItem>
            <SegmentedControlItem id="color">Color</SegmentedControlItem>
            {bgKind === 'image' && <SegmentedControlItem id="image">Image</SegmentedControlItem>}
            {bgKind === 'video' && <SegmentedControlItem id="video">Video</SegmentedControlItem>}
          </SegmentedControl>
        </div>

        {bgKind === 'color' && (
          <div className="s2-row">
            <span className="s2-row-label">Fill</span>
            <ColorSwatchInput
              ariaLabel="Background color"
              value={bgColor}
              onChange={(color) => edit((b) => (b.background = { ...b.background, color }), 'bgcolor')}
            />
          </div>
        )}

        <div className="s2-row">
          <span className="s2-row-label">Contact shadow</span>
          <Switch
            size="S"
            aria-label="Contact shadow"
            isSelected={!!beat.contactShadow}
            onChange={(v) => edit((b) => (b.contactShadow = v))}
          />
        </div>
      </div>

      {/* Shared space extras */}
      {spaces.length > 0 && (
        <div className="s2-subsection">
          {spaces.map(({ s, i }) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <DialGroup>
                <DialSecondsScrub
                  label="Build starts"
                  frames={s.buildStart ?? 0}
                  fps={fps}
                  maxFrames={beat.durationFrames}
                  onChange={(v) =>
                    edit((b) => {
                      const st = b.screen[i];
                      if (st?.kind !== 'space') return;
                      if (v) st.buildStart = v;
                      else delete st.buildStart;
                    }, `space-build-start:${i}`)
                  }
                />
              </DialGroup>
              <div className="s2-row">
                <span className="s2-row-label">Placeholder</span>
                <input
                  type="text"
                  aria-label="Shared space placeholder reason"
                  className="s2-text-input"
                  style={{ maxWidth: 185 }}
                  value={s.placeholderReason ?? ''}
                  placeholder="None (approved)"
                  onChange={(e) => {
                    const v = e.target.value;
                    edit((b) => {
                      const st = b.screen[i];
                      if (st?.kind !== 'space') return;
                      if (v.trim()) st.placeholderReason = v;
                      else delete st.placeholderReason;
                    }, `space-placeholder:${i}`);
                  }}
                />
              </div>
              {s.space === 'figma-ski-trip-collaborators' && <SpaceFlowS2 beat={beat} state={s} index={i} edit={edit} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ColorSwatchInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (hex: string) => void;
  ariaLabel: string;
}) {
  const safeHex = normalizeHex(value) ?? normalizeHex(value.match(/#[0-9a-fA-F]{3,8}/)?.[0] ?? '') ?? '#000000';
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="s2-color-pill">
      <input
        type="color"
        aria-label={ariaLabel}
        value={safeHex}
        className="s2-color-swatch-input"
        onChange={(e) => onChange(e.target.value)}
      />
      <input
        type="text"
        spellCheck={false}
        aria-label={`${ariaLabel} hex`}
        value={draft ?? value}
        className="s2-color-hex"
        onFocus={() => setDraft(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => {
          const parsed = normalizeHex(e.target.value);
          setDraft(null);
          if (parsed) onChange(parsed);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}
