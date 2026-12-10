import { ShuffleIcon } from 'lucide-react';
import type { ChatTiming } from '../../compositions/thread/museChat/timeline';
import { MOTION as MUSE_CHAT_MOTION } from '../../compositions/thread/museChat/tokens';
import type { DeviceOverlay, PhoneBeat, Project } from '../../engine/schema';
import { deviceOverlayAsPhoneBeat } from '../../engine/timeline';
import { resolvedBeat, resolvedDeviceOverlay, seek, setPlaying, update } from '../../editor/actions';
import {
  computeTypingPreviewTarget,
  resolveMuseChatTiming,
  type MuseChatThreadScreen,
  type TypingPreviewParam,
} from '../../editor/model/museChatCue';
import { getState, useEditor, useProject } from '../../editor/store';
import { DialGroup, DialScrub } from '../components/DialScrub';

function phoneTarget(d: Project, id: string): PhoneBeat | DeviceOverlay | undefined {
  const b = d.beats.find((x) => x.id === id);
  if (b?.type === 'phone') return b;
  return d.deviceOverlays?.find((x) => x.id === id);
}

/**
 * Ensures the playhead sits inside the active typing / send-pause window when scrubbing a
 * `museChat` typing control so canvas updates are 1:1 WYSIWYG. Leaves the playhead untouched
 * when it is already parked inside that parameter's active visible range.
 */
export function ensureTypingPreviewFrame(
  beat: PhoneBeat,
  screenIndex: number,
  param: TypingPreviewParam,
  nextTiming?: ChatTiming,
): void {
  const s = getState();
  if (!s.project) return;
  const raw = phoneTarget(s.project, beat.id);
  const liveBeat = raw ? ('type' in raw ? raw : deviceOverlayAsPhoneBeat(raw)) : undefined;
  const liveState = liveBeat?.screen[screenIndex];
  if (!liveBeat || liveState?.kind !== 'thread' || liveState.template !== 'museChat') return;
  const start = resolvedBeat(s.project, liveBeat.id)?.start ?? resolvedDeviceOverlay(s.project, liveBeat.id)?.start;
  if (start === undefined) return;
  const { timeline, offset } = resolveMuseChatTiming(s.project, liveBeat, liveState, s.locale, nextTiming);
  const rel = s.frame - start;
  const target = computeTypingPreviewTarget(rel, liveBeat.durationFrames, liveState.atFrame, timeline.intro, offset, param);
  if (target !== null) {
    setPlaying(false);
    seek(start + target);
  }
}

export interface TypingControlsTestIds {
  group?: string;
  typing?: string;
  variation?: string;
  shuffle?: string;
  pause?: string;
  sendsAt?: string;
}

export interface TypingControlsS2Props {
  beat: PhoneBeat;
  screenIndex: number;
  state: MuseChatThreadScreen;
  /** Wrap controls in their own DialGroup (true in PhoneClipS2; false inside MessageInspectorS2's DialGroup). */
  grouped?: boolean;
  /** Render a live `Sends at X.XXs` readout row below the dials. */
  showSendsAt?: boolean;
  testIds?: TypingControlsTestIds;
}

/**
 * Reusable DialKit controls for `museChat` composer typing (`Typing`, `Variation` + Shuffle, `Send pause`,
 * and optional live `Sends at` readout). Shared by `PhoneClipS2` and `MessageInspectorS2`.
 */
export function TypingControlsS2({
  beat,
  screenIndex,
  state,
  grouped = false,
  showSendsAt = false,
  testIds,
}: TypingControlsS2Props) {
  const project = useProject();
  const locale = useEditor((s) => s.locale);

  const typeSec = Number((state.typeSeconds ?? MUSE_CHAT_MOTION.typeSeconds).toFixed(2));
  const variationPct = Math.round((state.typeVariation ?? MUSE_CHAT_MOTION.typeVariation) * 100);
  const pauseSec = Number((state.sendPauseSeconds ?? MUSE_CHAT_MOTION.sendPauseSeconds).toFixed(2));

  const setThreadField = (
    fn: (s: MuseChatThreadScreen) => void,
    key: string,
    previewParam: TypingPreviewParam,
    nextTiming?: ChatTiming,
  ) => {
    ensureTypingPreviewFrame(beat, screenIndex, previewParam, nextTiming);
    update(
      (d) => {
        const s = phoneTarget(d, beat.id)?.screen[screenIndex];
        if (s?.kind === 'thread') fn(s);
      },
      { key: `thread:${beat.id}:${screenIndex}:${key}` },
    );
  };

  let sendsAtRow = null;
  if (showSendsAt) {
    const { timeline, offset } = resolveMuseChatTiming(project, beat, state, locale);
    const intro = timeline.intro;
    if (intro) {
      const sendBeatFrame = offset + intro.send;
      const sendSec = (sendBeatFrame / project.fps).toFixed(2);
      const threadSendSec = (intro.send / project.fps).toFixed(2);
      const typeStartSec = ((offset + intro.typeStart) / project.fps).toFixed(2);
      const typeEndSec = ((offset + intro.typeEnd) / project.fps).toFixed(2);
      const pastClipEnd = sendBeatFrame >= beat.durationFrames;
      const tooltip =
        offset !== 0
          ? `Types ${typeStartSec}s–${typeEndSec}s · sends at ${sendSec}s in clip (thread ${threadSendSec}s + ${(offset / project.fps).toFixed(2)}s screen start)`
          : `Types ${typeStartSec}s–${typeEndSec}s · sends at ${sendSec}s`;
      sendsAtRow = (
        <div className="s2-static-dial-row" data-testid={testIds?.sendsAt} title={tooltip}>
          <span>Sends at</span>
          <span className={`s2-static-dial-val${pastClipEnd ? ' s2-static-dial-val-warn' : ''}`}>{sendSec}s</span>
        </div>
      );
    }
  }

  const controls = (
    <>
      <DialScrub
        label="Typing"
        value={typeSec}
        min={0}
        max={5}
        step={0.05}
        unit="s"
        testId={testIds?.typing}
        onChange={(v) => {
          const rounded = Math.round(v * 100) / 100;
          setThreadField((s) => (s.typeSeconds = rounded), 'typeSeconds', 'typeSeconds', { typeSeconds: rounded });
        }}
      />
      <div className="s2-dial-with-action">
        <DialScrub
          label="Variation"
          value={variationPct}
          min={0}
          max={100}
          step={5}
          unit="%"
          testId={testIds?.variation}
          onChange={(pct) => {
            const next = Math.max(0, Math.min(1, Math.round(pct) / 100));
            setThreadField((s) => (s.typeVariation = next), 'typeVariation', 'typeVariation');
          }}
        />
        <button
          type="button"
          className="s2-dial-action-btn"
          aria-label="Shuffle typing rhythm"
          title="Try another typing rhythm"
          data-testid={testIds?.shuffle}
          onClick={() => setThreadField((s) => (s.typeSeed = (s.typeSeed ?? 0) + 1), 'typeSeed', 'typeSeed')}
        >
          <ShuffleIcon size={12} />
        </button>
      </div>
      <DialScrub
        label="Send pause"
        value={pauseSec}
        min={0}
        max={2}
        step={0.05}
        unit="s"
        testId={testIds?.pause}
        onChange={(v) => {
          const rounded = Math.round(v * 100) / 100;
          setThreadField((s) => (s.sendPauseSeconds = rounded), 'sendPauseSeconds', 'sendPauseSeconds', {
            sendPauseSeconds: rounded,
          });
        }}
      />
      {sendsAtRow}
    </>
  );

  return grouped ? <DialGroup testId={testIds?.group}>{controls}</DialGroup> : controls;
}
