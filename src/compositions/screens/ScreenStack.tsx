import { useFrameContext } from '../../engine/FrameContext';
import type { Frame, PhoneBeat, ScreenState } from '../../engine/schema';
import { SharedSpace } from '../space/SharedSpace';
import { ImageScreen } from './ImageScreen';
import { LogicalScreen } from './LogicalScreen';
import { PlaceholderScreen } from './PlaceholderScreen';
import { activeScreenIndex, screenClock } from './screenState';
import { ThreadScreen } from './ThreadScreen';
import { VideoScreen } from './VideoScreen';

/** Active screen state for a beat-relative frame, sized to the aperture. Hard cuts between states. */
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
  return (
    <ScreenView
      key={index}
      beat={beat}
      index={index}
      state={state}
      clock={screenClock(beat, frame)}
      width={width}
      height={height}
      owner={owner ?? beat.owner}
    />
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
