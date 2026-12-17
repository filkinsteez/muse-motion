import {
  AccordionItem,
  AccordionItemHeader,
  AccordionItemPanel,
  AccordionItemTitle,
  ActionButton,
  SegmentedControl,
  SegmentedControlItem,
} from '@react-spectrum/s2';
import type { Key } from '@react-types/shared';
import { RotateCcwIcon } from 'lucide-react';
import { useEffect, type Dispatch, type SetStateAction } from 'react';
import {
  DEFAULT_TRANSITION_FOCUS,
  DEFAULT_TRANSITION_WARP,
  effectiveTransitionDurations,
  resolveTransitionZoomMagnitude,
  type TransitionPhase,
} from '../../compositions/transitions/lensWarp';
import type { Beat, BeatTransition, TransitionDirection, TransitionKind } from '../../engine/schema';
import { resolvedBeat, seek, setPlaying } from '../../editor/actions';
import { editBeat } from '../../editor/inspector/common';
import {
  computeTransitionPreviewTarget,
  defaultBeatTransition,
  hasActiveBeatTransition,
  isTransitionActive,
  MAX_TRANSITION_DURATION_FRAMES,
  MIN_TRANSITION_DURATION_FRAMES,
} from '../../editor/model/transitions';
import { getState, useProject } from '../../editor/store';
import { useView } from '../../editor/view';
import { DialGroup, DialScrub, DialSecondsScrub } from '../components/DialScrub';

export { hasActiveBeatTransition };

/**
 * Ensures the playhead sits on an active near-peak frame inside `phase`'s transition window so
 * scrubbing `Duration`, `Zoom`, or `Lens warp` previews the live optical warp 1:1 on the canvas.
 */
export function ensureTransitionPreviewFrame(
  beat: Beat,
  phase: TransitionPhase,
  nextTransition?: BeatTransition,
): void {
  const s = getState();
  if (!s.project) return;
  const liveBeat = s.project.beats.find((b) => b.id === beat.id);
  if (!liveBeat) return;
  const rb = resolvedBeat(s.project, liveBeat.id);
  if (!rb) return;

  const beatDur = rb.end - rb.start;
  const previewBeat =
    nextTransition === undefined
      ? liveBeat
      : phase === 'in'
        ? { ...liveBeat, inTransition: nextTransition }
        : { ...liveBeat, outTransition: nextTransition };

  const activeTr = phase === 'in' ? previewBeat.inTransition : previewBeat.outTransition;
  if (!isTransitionActive(activeTr)) return;

  const { inDur, outDur } = effectiveTransitionDurations(previewBeat, beatDur);
  const effDur = phase === 'in' ? (inDur > 0 ? inDur : activeTr.durationFrames) : outDur > 0 ? outDur : activeTr.durationFrames;
  const rel = s.frame - rb.start;
  const target = computeTransitionPreviewTarget(rel, beatDur, phase, effDur);
  if (target !== null) {
    setPlaying(false);
    seek(rb.start + target);
  }
}

/** Expands the `transitions` accordion item whenever a transition pill for `beatId` is clicked on the timeline. */
export function useTransitionSectionFocus(beatId: string, setExpandedKeys: Dispatch<SetStateAction<Set<Key>>>): void {
  const focus = useView((s) => s.transitionFocus);
  useEffect(() => {
    if (!focus || focus.beatId !== beatId) return;
    setExpandedKeys((prev) => {
      if (prev.has('transitions')) return prev;
      const next = new Set(prev);
      next.add('transitions');
      return next;
    });
  }, [focus, beatId, setExpandedKeys]);
}

function getTransition(beat: Beat, phase: TransitionPhase): BeatTransition | undefined {
  switch (phase) {
    case 'in':
      return beat.inTransition;
    case 'out':
      return beat.outTransition;
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}

function setTransitionOnBeat(beat: Beat, phase: TransitionPhase, value: BeatTransition | undefined): void {
  switch (phase) {
    case 'in':
      if (value) beat.inTransition = value;
      else delete beat.inTransition;
      return;
    case 'out':
      if (value) beat.outTransition = value;
      else delete beat.outTransition;
      return;
    default: {
      const unhandled: never = phase;
      throw new Error(`Unknown transition phase: ${String(unhandled)}`);
    }
  }
}

function parseTransitionKind(key: Key): TransitionKind {
  const v = String(key);
  switch (v) {
    case 'none':
    case 'velocity':
    case 'lens-warp':
      return v;
    default:
      return 'none';
  }
}

function parseTransitionDirection(key: Key): TransitionDirection {
  const v = String(key);
  switch (v) {
    case 'in':
    case 'out':
      return v;
    default:
      return 'in';
  }
}

function TransitionEdgeBlockS2({ beat, phase, fps }: { beat: Beat; phase: TransitionPhase; fps: number }) {
  const transition = getTransition(beat, phase);
  const kind: TransitionKind = transition?.kind ?? 'none';
  const heading = phase === 'in' ? 'In (head)' : 'Out (tail)';
  const edit = (fn: (b: Beat) => void, key?: string) => editBeat<Beat>(beat.id, fn, key);

  const onKindChange = (nextKey: Key) => {
    const nextKind = parseTransitionKind(nextKey);
    if (nextKind === kind) return;

    switch (nextKind) {
      case 'none':
        edit((b) => setTransitionOnBeat(b, phase, undefined));
        return;
      case 'velocity':
      case 'lens-warp': {
        const seeded = defaultBeatTransition(beat.type, phase, nextKind);
        const next: BeatTransition =
          transition && transition.kind !== 'none'
            ? {
                ...transition,
                kind: nextKind,
                durationFrames: Math.max(
                  MIN_TRANSITION_DURATION_FRAMES,
                  Math.min(MAX_TRANSITION_DURATION_FRAMES, transition.durationFrames || seeded.durationFrames),
                ),
                ...(nextKind === 'lens-warp' && transition.warp === undefined
                  ? { warp: seeded.warp ?? DEFAULT_TRANSITION_WARP }
                  : {}),
                ...(nextKind === 'velocity' && Math.abs(resolveTransitionZoomMagnitude(transition, phase) - 1) <= 0.01
                  ? { zoom: seeded.zoom }
                  : {}),
              }
            : seeded;
        ensureTransitionPreviewFrame(beat, phase, next);
        edit((b) => setTransitionOnBeat(b, phase, next));
        return;
      }
      default: {
        const unhandled: never = nextKind;
        throw new Error(`Unknown transition kind: ${String(unhandled)}`);
      }
    }
  };

  const onDirectionChange = (nextKey: Key) => {
    if (!transition || transition.kind === 'none') return;
    const direction = parseTransitionDirection(nextKey);
    if (direction === transition.direction) return;
    const next: BeatTransition = { ...transition, direction };
    ensureTransitionPreviewFrame(beat, phase, next);
    edit((b) => setTransitionOnBeat(b, phase, next));
  };

  const updateTransition = (patch: Partial<BeatTransition>, key: string) => {
    if (!transition || transition.kind === 'none') return;
    const next: BeatTransition = { ...transition, ...patch };
    ensureTransitionPreviewFrame(beat, phase, next);
    edit((b) => {
      const cur = getTransition(b, phase);
      if (!cur || cur.kind === 'none') return;
      const merged: BeatTransition = { ...cur, ...patch };
      if (merged.focusX === undefined) delete merged.focusX;
      if (merged.focusY === undefined) delete merged.focusY;
      if (!merged.panY) delete merged.panY;
      setTransitionOnBeat(b, phase, merged);
    }, `transition:${phase}:${key}`);
  };

  const resetFocus = () => {
    updateTransition({ focusX: undefined, focusY: undefined }, 'focus-reset');
  };

  const zoomMag = transition ? Number(resolveTransitionZoomMagnitude(transition, phase).toFixed(2)) : 1.5;
  const warpPct = transition ? Math.round((transition.warp ?? DEFAULT_TRANSITION_WARP) * 100) : Math.round(DEFAULT_TRANSITION_WARP * 100);
  const panPct = Math.round((transition?.panY ?? 0) * 100);
  const focusXPct = Math.round((transition?.focusX ?? DEFAULT_TRANSITION_FOCUS) * 100);
  const focusYPct = Math.round((transition?.focusY ?? DEFAULT_TRANSITION_FOCUS) * 100);
  const hasCustomFocus =
    transition !== undefined &&
    kind !== 'none' &&
    (Math.abs((transition.focusX ?? DEFAULT_TRANSITION_FOCUS) - DEFAULT_TRANSITION_FOCUS) > 1e-4 ||
      Math.abs((transition.focusY ?? DEFAULT_TRANSITION_FOCUS) - DEFAULT_TRANSITION_FOCUS) > 1e-4);

  return (
    <div className="s2-subsection" data-testid={`transition-${phase}`}>
      <div className="s2-subhead">
        <span className="s2-subhead-label">{heading}</span>
        {hasCustomFocus && (
          <ActionButton isQuiet size="XS" onPress={resetFocus} data-testid={`transition-${phase}-focus-reset`}>
            <span className="s2-btn-inner" style={{ gap: 3 }}>
              <RotateCcwIcon size={11} /> Center
            </span>
          </ActionButton>
        )}
      </div>

      <SegmentedControl
        aria-label={`${heading} transition mode`}
        isJustified
        UNSAFE_className="s2-seg-compact"
        UNSAFE_style={{ width: '100%' }}
        selectedKey={kind}
        onSelectionChange={onKindChange}
        data-testid={`transition-${phase}-kind`}
      >
        <SegmentedControlItem id="none">None</SegmentedControlItem>
        <SegmentedControlItem id="velocity">Velocity</SegmentedControlItem>
        <SegmentedControlItem id="lens-warp">Lens warp</SegmentedControlItem>
      </SegmentedControl>

      {transition && kind !== 'none' && (
        <>
          <SegmentedControl
            aria-label={`${heading} transition direction`}
            isJustified
            UNSAFE_className="s2-seg-compact"
            UNSAFE_style={{ width: '100%' }}
            selectedKey={transition.direction}
            onSelectionChange={onDirectionChange}
            data-testid={`transition-${phase}-direction`}
          >
            <SegmentedControlItem id="in">Dive in</SegmentedControlItem>
            <SegmentedControlItem id="out">Pull out</SegmentedControlItem>
          </SegmentedControl>

          <DialGroup testId={`transition-${phase}-dials`}>
            <DialSecondsScrub
              label="Duration"
              frames={transition.durationFrames}
              fps={fps}
              minFrames={MIN_TRANSITION_DURATION_FRAMES}
              maxFrames={MAX_TRANSITION_DURATION_FRAMES}
              testId={`dial-transition-${phase}-duration`}
              onChange={(durationFrames) => updateTransition({ durationFrames }, 'duration')}
            />
            <DialScrub
              label="Zoom"
              value={zoomMag}
              min={1}
              max={4}
              step={0.01}
              unit="×"
              testId={`dial-transition-${phase}-zoom`}
              onChange={(v) => updateTransition({ zoom: Math.round(v * 100) / 100 }, 'zoom')}
            />
            <DialScrub
              label="Pan"
              value={panPct}
              min={-100}
              max={100}
              step={1}
              unit="%"
              testId={`dial-transition-${phase}-pan`}
              onChange={(pct) => updateTransition({ panY: Math.max(-1, Math.min(1, Math.round(pct) / 100)) }, 'pan')}
            />
            {kind === 'lens-warp' && (
              <DialScrub
                label="Warp"
                value={warpPct}
                min={0}
                max={100}
                step={1}
                unit="%"
                testId={`dial-transition-${phase}-warp`}
                onChange={(pct) => updateTransition({ warp: Math.max(0, Math.min(1, Math.round(pct) / 100)) }, 'warp')}
              />
            )}
            <div className="s2-dial-grid-2">
              <DialScrub
                label="Focus X"
                value={focusXPct}
                min={0}
                max={100}
                step={1}
                unit="%"
                testId={`dial-transition-${phase}-focus-x`}
                onChange={(pct) => updateTransition({ focusX: Math.max(0, Math.min(1, Math.round(pct) / 100)) }, 'focus-x')}
              />
              <DialScrub
                label="Focus Y"
                value={focusYPct}
                min={0}
                max={100}
                step={1}
                unit="%"
                testId={`dial-transition-${phase}-focus-y`}
                onChange={(pct) => updateTransition({ focusY: Math.max(0, Math.min(1, Math.round(pct) / 100)) }, 'focus-y')}
              />
            </div>
          </DialGroup>
        </>
      )}
    </div>
  );
}

/**
 * Uniform Spectrum 2 + DialKit collapsible `Transitions` accordion item shared across Phone, Scene, and Card clips.
 * Must be rendered inside a Spectrum 2 `<Accordion>` whose expandedKeys optionally includes `'transitions'`.
 */
export function TransitionControlsS2({ beat }: { beat: Beat }) {
  const fps = useProject().fps;
  const activeCount = (isTransitionActive(beat.inTransition) ? 1 : 0) + (isTransitionActive(beat.outTransition) ? 1 : 0);

  return (
    <AccordionItem id="transitions" UNSAFE_className="s2-accordion-item" data-testid="section-transitions">
      <AccordionItemHeader>
        <AccordionItemTitle>
          Transitions{activeCount > 0 ? ` (${activeCount})` : ''}
        </AccordionItemTitle>
      </AccordionItemHeader>
      <AccordionItemPanel>
        <div className="s2-section-body" data-testid="transitions-body">
          <TransitionEdgeBlockS2 beat={beat} phase="in" fps={fps} />
          <TransitionEdgeBlockS2 beat={beat} phase="out" fps={fps} />
        </div>
      </AccordionItemPanel>
    </AccordionItem>
  );
}
