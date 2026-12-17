import { useMemo } from 'react';
import { BeatContext, useFrameContext, type BeatContextValue } from '../engine/FrameContext';
import type { LayerVisibility } from '../engine/contracts';
import type { Beat } from '../engine/schema';
import { activeDeviceOverlays, beatAt, deviceOverlaysAt } from '../engine/timeline';
import { CardBeatView } from './beats/CardBeat';
import { PhoneBeatView } from './beats/PhoneBeat';
import { SceneBeatView } from './beats/SceneBeat';
import { PhoneOverlayRenderer } from './device/PhoneOverlayRenderer';
import { evaluateAndSortDeviceOverlays } from './device3d/motion3d';
import { TransitionWrap } from './transitions/TransitionWrap';

export function Sequence(): JSX.Element {
  const { project, timeline, frame, fps, format, layers } = useFrameContext();
  const resolved = beatAt(timeline, frame);
  const beatFrame = resolved ? frame - resolved.start : 0;
  const value = useMemo<BeatContextValue | null>(
    () => (resolved ? { resolved, frame: beatFrame } : null),
    [resolved, beatFrame],
  );
  const sortedOverlays = useMemo(() => {
    if (!layers.phone) return [];
    const active = timeline.deviceOverlays
      ? deviceOverlaysAt(timeline, frame).map((o) => ({ overlay: o.overlay, index: o.index }))
      : activeDeviceOverlays(project, frame).map((overlay, index) => ({ overlay, index }));
    if (active.length === 0) return [];
    return evaluateAndSortDeviceOverlays({ overlays: active, frame, fps, format, baseZIndex: 20 });
  }, [layers.phone, timeline, project, frame, fps, format]);

  if ((!resolved || !value) && sortedOverlays.length === 0) return <></>;
  // Keep coextensive phones in the card's transform for the entire beat, including
  // the settled hold, so the WebGL canvases stay mounted as the lens warp ends.
  const warpCard = resolved?.beat.type === 'card' &&
    (resolved.beat.inTransition?.kind === 'lens-warp' || resolved.beat.outTransition?.kind === 'lens-warp');
  const cardPhones: JSX.Element[] = [];
  const independentPhones: JSX.Element[] = [];
  for (const item of sortedOverlays) {
    const { overlay } = item;
    const onCard = warpCard && overlay.startFrame === resolved.start && overlay.durationFrames === resolved.end - resolved.start;
    const phones = onCard ? cardPhones : independentPhones;
    phones.push(
      <PhoneOverlayRenderer
        key={overlay.id}
        phoneBeat={item.phoneBeat}
        frame={item.localFrame}
        zIndex={item.zIndex}
        opacity={item.opacity}
        depthShadowStrength={item.depthShadowStrength}
        dataAttr={{
          'data-device-overlay': overlay.id,
          'data-device-zindex': String(item.zIndex),
          'data-device-depth': item.depth.toFixed(3),
        }}
      />,
    );
  }
  return (
    <>
      {resolved && value && (
        <BeatContext.Provider value={value}>
          <div
            key={resolved.beat.id}
            data-beat-id={resolved.beat.id}
            data-beat-type={resolved.beat.type}
            style={{ position: 'absolute', inset: 0 }}
          >
            <TransitionWrap beat={resolved.beat} frame={beatFrame} durationFrames={resolved.end - resolved.start}>
              <BeatView beat={resolved.beat} layers={layers} />
              {cardPhones}
            </TransitionWrap>
          </div>
        </BeatContext.Provider>
      )}
      {independentPhones}
    </>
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
      return layers.background || (layers.phone && Boolean(beat.phone)) ? <CardBeatView beat={beat} /> : <></>;
    default: {
      const unhandled: never = beat;
      throw new Error(`Unknown beat type: ${JSON.stringify(unhandled)}`);
    }
  }
}
