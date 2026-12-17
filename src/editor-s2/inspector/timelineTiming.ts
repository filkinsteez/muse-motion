import { useState } from 'react';
import type { Phone3DKeyframePose, PhoneMove } from '../../engine/schema';

/**
 * Whether the timeline draws a draggable, trimmable In pill for this entrance (same test as its phone sub-tracks), so
 * its start and length are set there rather than in the inspector.
 */
export function entranceOnTimeline(entrance: PhoneMove, clipDurationFrames: number): boolean {
  const dur = Math.max(1, clipDurationFrames);
  const start = Math.min(dur, entrance.startFrame);
  return entrance.direction !== 'none' && Math.min(dur - start, entrance.durationFrames) > 0;
}

/** An entrance that moves but has no In pill (no length, or it starts after the clip ends), so no timeline timing. */
export function entranceOffTimeline(entrance: PhoneMove, clipDurationFrames: number): boolean {
  return entrance.direction !== 'none' && !entranceOnTimeline(entrance, clipDurationFrames);
}

/** A cut pose (no length) is a marker that only moves on the timeline: its length can't be trimmed there. */
export function poseLengthOffTimeline(pose: Phone3DKeyframePose): boolean {
  return pose.durationFrames <= 0;
}

/**
 * Whether to show timing dials that only items the timeline can't edit get: shown while `needed`, and kept for as long
 * as `itemKey` stays selected once shown, so a dial never disappears from under the pointer mid-scrub.
 */
export function useFallbackTiming(itemKey: string, needed: boolean): boolean {
  const [held, setHeld] = useState({ itemKey, show: needed });
  const show = needed || (held.itemKey === itemKey && held.show);
  if (held.itemKey !== itemKey || held.show !== show) setHeld({ itemKey, show });
  return show;
}

/**
 * The entrance with `direction` set. One that would then have no In pill (e.g. the second half of a split, which comes
 * in with no length) gets the default length of a new phone beat from the clip's start, so the pill appears.
 */
export function withEntranceDirection(
  entrance: PhoneMove,
  direction: PhoneMove['direction'],
  clipDurationFrames: number,
  fps: number,
): PhoneMove {
  const next = { ...entrance, direction };
  if (!entranceOffTimeline(next, clipDurationFrames)) return next;
  return { ...next, startFrame: 0, durationFrames: Math.max(1, Math.min(Math.round(fps * 0.83), clipDurationFrames)) };
}
