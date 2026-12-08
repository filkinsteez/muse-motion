import { useMemo } from 'react';
import { BeatContext, useFrameContext, type BeatContextValue } from '../engine/FrameContext';
import type { LayerVisibility } from '../engine/contracts';
import type { Beat } from '../engine/schema';
import { beatAt } from '../engine/timeline';
import { CardBeatView } from './beats/CardBeat';
import { PhoneBeatView } from './beats/PhoneBeat';
import { SceneBeatView } from './beats/SceneBeat';

export function Sequence(): JSX.Element {
  const { timeline, frame, layers } = useFrameContext();
  const resolved = beatAt(timeline, frame);
  const beatFrame = resolved ? frame - resolved.start : 0;
  const value = useMemo<BeatContextValue | null>(
    () => (resolved ? { resolved, frame: beatFrame } : null),
    [resolved, beatFrame],
  );
  if (!resolved || !value) return <></>;
  return (
    <BeatContext.Provider value={value}>
      <div
        key={resolved.beat.id}
        data-beat-id={resolved.beat.id}
        data-beat-type={resolved.beat.type}
        style={{ position: 'absolute', inset: 0 }}
      >
        <BeatView beat={resolved.beat} layers={layers} />
      </div>
    </BeatContext.Provider>
  );
}

// Cards are background-layer content; phone and scene views gate their own sub-layers.
function BeatView({ beat, layers }: { beat: Beat; layers: LayerVisibility }): JSX.Element {
  switch (beat.type) {
    case 'phone':
      return <PhoneBeatView beat={beat} />;
    case 'scene':
      return <SceneBeatView beat={beat} />;
    case 'card':
      return layers.background ? <CardBeatView beat={beat} /> : <></>;
    default: {
      const unhandled: never = beat;
      throw new Error(`Unknown beat type: ${JSON.stringify(unhandled)}`);
    }
  }
}
