import { clamp } from '../easing';

/** The subset of HTMLVideoElement the preview sync uses (a fake in tests). */
export interface SyncableVideo {
  readyState: number;
  duration: number;
  currentTime: number;
  paused: boolean;
  seeking: boolean;
  playbackRate: number;
  play(): Promise<void>;
  pause(): void;
}

export interface SyncTarget {
  /** Seconds: (sourceFrame + 0.5) / fps, i.e. mid-frame, so Chrome and Safari both land on sourceFrame. */
  time: number;
  playing: boolean;
  fps: number;
}

const HAVE_METADATA = 1;
// Small drifts nudge the playback rate; larger ones seek.
const SEEK_DRIFT_FRAMES = 3;
const NUDGE_DRIFT_FRAMES = 0.5;
const MAX_RATE_NUDGE = 0.12;
const PAUSED_TOLERANCE_FRAMES = 0.25;

/** Seeks unless a seek is in flight; the caller re-syncs on 'seeked', so rapid scrubbing coalesces to the latest target. */
function seekTo(video: SyncableVideo, time: number): void {
  if (!video.seeking) video.currentTime = time;
}

/**
 * Keeps a preview <video> on the editor clock. Paused or scrubbing: pause and seek to the exact frame.
 * Playing: play natively, nudge the rate for small drift, seek when it drifts more than SEEK_DRIFT_FRAMES.
 * Past the end of the clip it holds the last frame. Call on every clock change and on loadedmetadata/seeked/canplay.
 */
export function syncVideo(video: SyncableVideo, target: SyncTarget): void {
  if (video.readyState < HAVE_METADATA) return;
  const { fps, playing } = target;
  const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.5 / fps) : Infinity;
  const time = Math.min(target.time, end);
  const drift = (video.currentTime - time) * fps; // frames; positive = video ahead of the editor clock
  if (playing && time < end) {
    if (Math.abs(drift) > SEEK_DRIFT_FRAMES) {
      video.playbackRate = 1;
      seekTo(video, time);
    } else {
      video.playbackRate = Math.abs(drift) > NUDGE_DRIFT_FRAMES ? clamp(1 - drift * 0.04, 1 - MAX_RATE_NUDGE, 1 + MAX_RATE_NUDGE) : 1;
    }
    if (video.paused) video.play().catch(() => undefined);
    return;
  }
  if (!video.paused) video.pause();
  video.playbackRate = 1;
  if (Math.abs(drift) > PAUSED_TOLERANCE_FRAMES) seekTo(video, time);
}
