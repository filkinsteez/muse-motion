import {
  Accordion,
  AccordionItem,
  AccordionItemHeader,
  AccordionItemPanel,
  AccordionItemTitle,
  ActionButton,
  Menu,
  MenuItem,
  MenuTrigger,
  Picker,
  PickerItem,
  ProgressCircle,
  SegmentedControl,
  SegmentedControlItem,
  Switch,
} from '@react-spectrum/s2';
import type { Key } from '@react-types/shared';
import { ChevronDownIcon, CrosshairIcon, MagnetIcon, MoveHorizontalIcon, PlusIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { getPlateFit } from '../../engine/defaults';
import { getFormat } from '../../engine/formats';
import {
  applyTimingEdits,
  bestPlateTrim,
  snapLinesForBeat,
  snapLinesToReactions,
  timingEdits,
  type SnapResult,
  type TrimCandidate,
} from '../../engine/motion';
import type { CharacterZone, PlateFit, SceneBeat, ZonePart } from '../../engine/schema';
import { getAsset } from '../../engine/timeline';
import { useMotionTracks } from '../../motion-ui';
import { update } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import { MediaSlot } from '../../editor/inspector/MediaSlot';
import { setState, toast, useEditor, useProject } from '../../editor/store';
import { setView } from '../../editor/view';
import { DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';
import { hasActiveBeatTransition, TransitionControlsS2, useTransitionSectionFocus } from './TransitionControlsS2';

const PARTS: { value: ZonePart | 'any'; label: string }[] = [
  { value: 'any', label: 'Whole' },
  { value: 'head', label: 'Head' },
  { value: 'body', label: 'Body' },
  { value: 'legs', label: 'Legs' },
];

export function SceneClipS2({ beat }: { beat: SceneBeat }) {
  const project = useProject();
  const formatId = useEditor((s) => s.format);
  const overlays = useEditor((s) => s.overlays);
  const fps = project.fps;
  const edit = (fn: (b: SceneBeat) => void, key?: string) => editBeat<SceneBeat>(beat.id, fn, key);
  const plate = getAsset(project, beat.plate);

  // Plate & Transform expanded by default (plus Transitions if active); Zones collapsed by default.
  const [expandedKeys, setExpandedKeys] = useState<Set<Key>>(() => {
    const keys: Key[] = ['plate', 'transform'];
    if (hasActiveBeatTransition(beat)) keys.push('transitions');
    return new Set(keys);
  });
  useTransitionSectionFocus(beat.id, setExpandedKeys);

  const speakers = project.conversations.find((c) => c.id === beat.conversation)?.participants ?? project.participants.map((p) => p.id);
  const editZone = (i: number, patch: Partial<CharacterZone>) =>
    edit((b) => {
      const z = b.characterZones[i];
      if (!z) return;
      Object.assign(z, patch);
      if (!z.participant) delete z.participant;
      if (!z.part) delete z.part;
    });

  const maxTrimFrames = plate?.frameCount ? Math.max(beat.durationFrames, plate.frameCount - 1) : Math.max(beat.durationFrames, fps * 15);

  return (
    <Accordion
      allowsMultipleExpanded
      density="compact"
      size="S"
      expandedKeys={expandedKeys}
      onExpandedChange={setExpandedKeys}
      UNSAFE_className="s2-accordion"
    >
      {/* 1. Plate */}
      <AccordionItem id="plate" UNSAFE_className="s2-accordion-item">
        <AccordionItemHeader>
          <AccordionItemTitle>Plate</AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <div className="s2-section-body">
            <div className="s2-screen-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <MediaSlot
                  testId="plate-slot"
                  assetId={beat.plate}
                  kinds={['video', 'image']}
                  emptyLabel="Drop a plate video"
                  detail={plate?.placeholder ? 'Placeholder · drop approved plate' : undefined}
                  onAssign={(a) => edit((b) => (b.plate = a.id))}
                />
              </div>
            </div>

            {plate?.kind === 'video' && (
              <DialGroup>
                <DialSecondsScrub
                  label="Trim in"
                  frames={beat.plateTrimInFrame ?? 0}
                  fps={fps}
                  maxFrames={maxTrimFrames}
                  testId="dial-plate-trim"
                  onChange={(v) => edit((b) => (b.plateTrimInFrame = v), 'trim')}
                />
              </DialGroup>
            )}

            {plate?.kind === 'video' && <SceneMotionSyncS2 beat={beat} />}

            <div className="s2-row">
              <span className="s2-row-label">Speaker labels</span>
              <Switch
                size="S"
                aria-label="Speaker labels"
                isSelected={beat.speakerLabels !== false}
                onChange={(v) => edit((b) => (b.speakerLabels = v))}
              />
            </div>

            <div className="s2-row">
              <span
                className="s2-row-label"
                style={{ opacity: beat.speakerLabels === false ? 0.45 : undefined }}
              >
                Speaker avatars
              </span>
              <Switch
                size="S"
                aria-label="Speaker avatars"
                isSelected={beat.speakerAvatars !== false}
                isDisabled={beat.speakerLabels === false}
                data-testid="toggle-scene-speaker-avatars"
                onChange={(v) => edit((b) => (b.speakerAvatars = v))}
              />
            </div>
          </div>
        </AccordionItemPanel>
      </AccordionItem>

      {/* 2. Transform (DialKit) */}
      {beat.plate && (
        <AccordionItem id="transform" UNSAFE_className="s2-accordion-item">
          <AccordionItemHeader>
            <AccordionItemTitle>Transform</AccordionItemTitle>
          </AccordionItemHeader>
          <AccordionItemPanel>
            <SceneTransformS2 beat={beat} formatId={formatId} />
          </AccordionItemPanel>
        </AccordionItem>
      )}

      {/* 3. Transitions */}
      <TransitionControlsS2 beat={beat} />

      {/* 4. Zones (collapsed by default) */}
      <AccordionItem id="zones" UNSAFE_className="s2-accordion-item" data-testid="section-zones">
        <AccordionItemHeader>
          <AccordionItemTitle>
            Zones{beat.characterZones.length > 0 ? ` (${beat.characterZones.length})` : ''}
          </AccordionItemTitle>
        </AccordionItemHeader>
        <AccordionItemPanel>
          <div className="s2-section-body">
            <div className="s2-subsection">
              <DialGroup>
                <DialSecondsScrub
                  label="Cue offset"
                  frames={beat.conversationStart ?? 0}
                  fps={fps}
                  minFrames={-beat.durationFrames}
                  maxFrames={beat.durationFrames}
                  onChange={(v) => edit((b) => (b.conversationStart = v), 'convStart')}
                />
              </DialGroup>
            </div>

            <div className="s2-subsection">
              <div className="s2-subhead">
                <span className="s2-subhead-label">Character zones</span>
              </div>
              {beat.characterZones.map((z, i) => (
                <div key={i} className="s2-zone-row">
                  <span className="s2-zone-idx">{i + 1}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Picker
                      aria-label={`Zone ${i + 1} character`}
                      size="S"
                      selectedKey={z.participant ?? 'auto'}
                      onSelectionChange={(k) => k !== null && editZone(i, { participant: String(k) === 'auto' ? undefined : String(k) })}
                      UNSAFE_style={{ width: '100%' }}
                    >
                      <PickerItem id="auto">Auto</PickerItem>
                      {speakers.map((id) => (
                        <PickerItem key={id} id={id}>
                          {project.participants.find((p) => p.id === id)?.displayName ?? id}
                        </PickerItem>
                      ))}
                    </Picker>
                  </div>
                  <div style={{ width: 90, flexShrink: 0 }}>
                    <Picker
                      aria-label={`Zone ${i + 1} part`}
                      size="S"
                      selectedKey={z.part ?? 'any'}
                      onSelectionChange={(k) => k !== null && editZone(i, { part: String(k) === 'any' ? undefined : (String(k) as ZonePart) })}
                      UNSAFE_style={{ width: '100%' }}
                    >
                      {PARTS.map((p) => (
                        <PickerItem key={p.value} id={p.value}>
                          {p.label}
                        </PickerItem>
                      ))}
                    </Picker>
                  </div>
                  <button
                    type="button"
                    className="s2-icon-btn"
                    aria-label="Remove zone"
                    onClick={() => edit((b) => void b.characterZones.splice(i, 1))}
                  >
                    <XIcon size={12} />
                  </button>
                </div>
              ))}
              <div>
                <ActionButton
                  isQuiet
                  size="XS"
                  onPress={() => {
                    edit((b) => void b.characterZones.push({ x: 0.35, y: 0.3, width: 0.3, height: 0.5 }));
                    if (!overlays.characterZones) setState({ overlays: { ...overlays, characterZones: true } });
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <PlusIcon size={12} /> Add zone
                  </span>
                </ActionButton>
              </div>
            </div>
          </div>
        </AccordionItemPanel>
      </AccordionItem>
    </Accordion>
  );
}

// ---------- Scene Transform (DialKit) ----------

function SceneTransformS2({ beat, formatId }: { beat: SceneBeat; formatId: '9x16' | '16x9' | '4x5' }) {
  const format = getFormat(formatId);
  const fit = getPlateFit(beat, format);
  const edit = (fn: (b: SceneBeat) => void, key?: string) => editBeat<SceneBeat>(beat.id, fn, key);
  const setFit = (patch: Partial<PlateFit>, key: string) =>
    edit((b) => {
      b.plateLayout[formatId] = { ...getPlateFit(b, format), ...patch };
    }, `fit:${formatId}:${key}`);

  const centered = fit.offsetX === 0 && fit.offsetY === 0;
  const hasOverride = !!beat.plateLayout[formatId];

  return (
    <div className="s2-section-body" data-testid="plate-framing">
      <div className="s2-subhead">
        <span className="s2-subhead-label">{formatId.replace('x', ':')} framing</span>
        <div className="s2-subhead-actions">
          <ActionButton
            isQuiet
            size="XS"
            isDisabled={centered}
            onPress={() => setFit({ offsetX: 0, offsetY: 0 }, 'center')}
            data-testid="plate-framing-center"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <CrosshairIcon size={11} /> Center
            </span>
          </ActionButton>
          <ActionButton
            isQuiet
            size="XS"
            isDisabled={!hasOverride}
            onPress={() => edit((b) => void delete b.plateLayout[formatId])}
            data-testid="plate-framing-reset"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <RotateCcwIcon size={11} /> Reset
            </span>
          </ActionButton>
        </div>
      </div>

      <div className="s2-row">
        <span className="s2-row-label">Fit mode</span>
        <SegmentedControl
          aria-label="Plate fit mode"
          UNSAFE_className="s2-seg-compact"
          selectedKey={fit.mode}
          onSelectionChange={(k) => setFit({ mode: String(k) as PlateFit['mode'] }, 'mode')}
        >
          <SegmentedControlItem id="contain">Contain</SegmentedControlItem>
          <SegmentedControlItem id="cover">Cover</SegmentedControlItem>
        </SegmentedControl>
      </div>

      <DialGroup testId="plate-transform-dials">
        <DialScrub
          label="X"
          value={Math.round(fit.offsetX)}
          min={-format.width}
          max={format.width}
          step={1}
          unit="px"
          testId="dial-plate-x"
          onChange={(offsetX) => setFit({ offsetX: Math.round(offsetX) }, 'x')}
        />
        <DialScrub
          label="Y"
          value={Math.round(fit.offsetY)}
          min={-format.height}
          max={format.height}
          step={1}
          unit="px"
          testId="dial-plate-y"
          onChange={(offsetY) => setFit({ offsetY: Math.round(offsetY) }, 'y')}
        />
        <DialScrub
          label="Scale"
          value={Math.round(fit.scale * 100)}
          min={50}
          max={350}
          step={1}
          unit="%"
          testId="dial-plate-scale"
          onChange={(pct) => setFit({ scale: pct / 100 }, 'scale')}
        />
      </DialGroup>
    </div>
  );
}

// ---------- Motion sync (Snap cues / Align plate) ----------

function SceneMotionSyncS2({ beat }: { beat: SceneBeat }) {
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#a1a1aa' }}>
        <ProgressCircle size="S" isIndeterminate aria-label="Analyzing motion" />
        Reading character motion…
      </div>
    ) : null;
  }

  const data = motion.data;

  const previewSnap = () => {
    clear();
    const lines = snapLinesForBeat(project, beat, locale, { lockBaseTiming: true });
    const result = snapLinesToReactions(lines, data, {
      fps,
      locale,
      readingSpeed: project.readingSpeed,
      beatDuration: beat.durationFrames,
    });
    if (!result.changed) {
      toast('The cues already land on the reactions.', 'info');
      return;
    }
    setSnap(result);
    setView({
      snapPreview: {
        beatId: beat.id,
        cues: result.lines.map((l) => ({
          lineId: l.lineId,
          speaker: l.speaker,
          inFrame: l.to,
          typing: lines.find((x) => x.id === l.lineId)?.typing,
        })),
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="motion-actions">
      <div style={{ display: 'flex', gap: 6 }}>
        <ActionButton size="XS" onPress={previewSnap}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MagnetIcon size={12} /> Snap cues
          </span>
        </ActionButton>
        <ActionButton size="XS" onPress={previewTrim}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MoveHorizontalIcon size={12} /> Align plate
          </span>
        </ActionButton>
      </div>

      {snap && (
        <div className="s2-preview-bar">
          <span style={{ flex: 1 }}>
            Move {moved} cue{moved === 1 ? '' : 's'}
          </span>
          <ActionButton size="XS" onPress={applySnap} data-testid="apply-snap">
            Apply
          </ActionButton>
          <ActionButton isQuiet size="XS" onPress={clear}>
            Cancel
          </ActionButton>
        </div>
      )}

      {trims && (
        <div className="s2-preview-bar">
          <span style={{ flex: 1 }}>
            Start at {sec(trims.pick.trim)} (was {sec(trims.current)})
          </span>
          {trims.all.length > 1 && (
            <MenuTrigger>
              <ActionButton isQuiet size="XS" aria-label="Other alignments">
                <ChevronDownIcon size={12} />
              </ActionButton>
              <Menu
                size="S"
                onAction={(k) => {
                  const found = trims.all.find((c) => String(c.trim) === String(k));
                  if (found) pickTrim(found);
                }}
              >
                {trims.all.map((c) => (
                  <MenuItem key={c.trim} id={String(c.trim)}>
                    {sec(c.trim)} · {Math.round(c.score * 100)}% match
                  </MenuItem>
                ))}
              </Menu>
            </MenuTrigger>
          )}
          <ActionButton size="XS" onPress={applyTrim} data-testid="apply-trim">
            Apply
          </ActionButton>
          <ActionButton isQuiet size="XS" onPress={clear}>
            Cancel
          </ActionButton>
        </div>
      )}
    </div>
  );
}
