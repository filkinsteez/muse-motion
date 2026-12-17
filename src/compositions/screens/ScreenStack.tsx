import type { CSSProperties } from 'react';
import { clamp, EASINGS } from '../../engine/easing';
import { useFrameContext } from '../../engine/FrameContext';
import type { Frame, PhoneBeat, ScreenState } from '../../engine/schema';
import { SharedSpace } from '../space/SharedSpace';
import { ImageScreen } from './ImageScreen';
import { LogicalScreen } from './LogicalScreen';
import { PlaceholderScreen } from './PlaceholderScreen';
import { activeScreenIndex, screenClock } from './screenState';
import { ThreadScreen } from './ThreadScreen';
import { VideoScreen } from './VideoScreen';

const FILL: CSSProperties = { position: 'absolute', inset: 0 };

function crossfadeFrames(state: ScreenState): number {
  return state.kind === 'space' ? (state.crossfadeFrames ?? 0) : 0;
}

/**
 * Active screen state for a beat-relative frame, sized to the aperture. Hard cuts between states, except a space state
 * with `crossfadeFrames`, which dissolves in over the previous state (screen content only; the device never fades).
 */
export function ScreenStack({
  beat,
  frame,
  width,
  height,
  owner,
}: {
  beat: PhoneBeat;
  frame: Frame;
  width: number;
  height: number;
  owner?: string;
}) {
  const index = activeScreenIndex(beat.screen, frame);
  const state = beat.screen[index];
  if (!state) return null;
  const clock = screenClock(beat, frame);
  const view = (i: number, s: ScreenState) => (
    <ScreenView key={i} beat={beat} index={i} state={s} clock={clock} width={width} height={height} owner={owner ?? beat.owner} />
  );
  if (!beat.screen.some((s) => crossfadeFrames(s) > 0)) return view(index, state);

  const fade = crossfadeFrames(state);
  const t = fade > 0 ? clamp((frame - state.atFrame) / fade, 0, 1) : 1;
  const prevIndex = t < 1 ? activeScreenIndex(beat.screen, state.atFrame - 1) : -1;
  const prev = prevIndex >= 0 && prevIndex !== index ? beat.screen[prevIndex] : undefined;
  const opacity = prev ? EASINGS.easeInOutSine(t) : 1;
  return (
    <>
      {prev && (
        <div key={`screen-${prevIndex}`} style={FILL}>
          {view(prevIndex, prev)}
        </div>
      )}
      <div key={`screen-${index}`} style={opacity < 1 ? { ...FILL, opacity } : FILL}>
        {view(index, state)}
      </div>
    </>
  );
}

function SpaceScreen({
  beat,
  state,
  clock,
  width,
}: {
  beat: PhoneBeat;
  state: Extract<ScreenState, { kind: 'space' }>;
  clock: Frame;
  width: number;
}) {
  const { project, locale, fps, assetUrl, showPlaceholderLabels } = useFrameContext();
  return (
    <LogicalScreen width={width}>
      <SharedSpace
        frame={clock - (state.buildStart ?? 0)}
        fps={fps}
        locale={locale}
        project={project}
        assetUrl={assetUrl}
        showPlaceholderLabel={showPlaceholderLabels}
        beatId={beat.id}
        build={state.animate !== false}
        showHumanPhotos={state.showHumanPhotos}
        showInvitations={state.showInvitations}
        flow={state.flow}
        placeholderReason={state.placeholderReason}
        space={state.space}
      />
    </LogicalScreen>
  );
}

function ScreenView({
  beat,
  index,
  state,
  clock,
  width,
  height,
  owner,
}: {
  beat: PhoneBeat;
  index: number;
  state: ScreenState;
  clock: Frame;
  width: number;
  height: number;
  owner?: string;
}) {
  switch (state.kind) {
    case 'image':
      return <ImageScreen state={state} width={width} height={height} />;
    case 'video':
      return <VideoScreen state={state} clock={clock} width={width} height={height} />;
    case 'thread':
      return <ThreadScreen beat={beat} index={index} state={state} clock={clock} width={width} owner={owner} />;
    case 'space':
      return <SpaceScreen beat={beat} state={state} clock={clock} width={width} />;
    case 'placeholder':
      return <PlaceholderScreen beat={beat} index={index} state={state} width={width} />;
    default: {
      const unhandled: never = state;
      throw new Error(`Unknown screen state: ${JSON.stringify(unhandled)}`);
    }
  }
}
