import { describe, expect, it } from 'vitest';
import { syncVideo, type SyncableVideo } from './videoSync';

const FPS = 24;
const at = (frame: number) => (frame + 0.5) / FPS;

class FakeVideo implements SyncableVideo {
  readyState = 4;
  duration = 10;
  paused = true;
  seeking = false;
  playbackRate = 1;
  seeks: number[] = [];
  plays = 0;
  private time = 0;

  get currentTime(): number {
    return this.time;
  }
  set currentTime(value: number) {
    this.time = value;
    this.seeks.push(value);
    this.seeking = true;
  }
  /** Simulates the browser finishing a seek. */
  seeked(): void {
    this.seeking = false;
  }
  play(): Promise<void> {
    this.plays++;
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
}

describe('syncVideo (preview mode)', () => {
  it('waits for metadata', () => {
    const video = new FakeVideo();
    video.readyState = 0;
    syncVideo(video, { time: at(10), playing: false, fps: FPS });
    expect(video.seeks).toEqual([]);
  });

  it('seeks paused/scrubbed video to the middle of the exact frame', () => {
    const video = new FakeVideo();
    syncVideo(video, { time: at(10), playing: false, fps: FPS });
    expect(video.seeks).toEqual([at(10)]);
    expect(video.paused).toBe(true);
    video.seeked();
    syncVideo(video, { time: at(10), playing: false, fps: FPS });
    expect(video.seeks).toHaveLength(1);
  });

  it('coalesces rapid scrubbing: no new seek while one is in flight, then lands on the latest frame', () => {
    const video = new FakeVideo();
    syncVideo(video, { time: at(10), playing: false, fps: FPS });
    syncVideo(video, { time: at(11), playing: false, fps: FPS });
    syncVideo(video, { time: at(12), playing: false, fps: FPS });
    expect(video.seeks).toEqual([at(10)]);
    video.seeked();
    syncVideo(video, { time: at(12), playing: false, fps: FPS }); // the 'seeked' handler re-syncs
    expect(video.seeks).toEqual([at(10), at(12)]);
  });

  it('plays natively while playing and pauses when playback stops', () => {
    const video = new FakeVideo();
    video.currentTime = at(48);
    video.seeked();
    syncVideo(video, { time: at(48), playing: true, fps: FPS });
    expect(video.plays).toBe(1);
    expect(video.paused).toBe(false);
    expect(video.playbackRate).toBe(1);
    syncVideo(video, { time: at(49), playing: false, fps: FPS });
    expect(video.paused).toBe(true);
    expect(video.seeks.at(-1)).toBe(at(49));
  });

  it('nudges the rate for small drift and seeks for large drift while playing', () => {
    const video = new FakeVideo();
    video.currentTime = at(50);
    video.seeked();
    video.paused = false;
    syncVideo(video, { time: at(48), playing: true, fps: FPS }); // video 2 frames ahead → slow down
    expect(video.playbackRate).toBeLessThan(1);
    syncVideo(video, { time: at(52), playing: true, fps: FPS }); // 2 frames behind → speed up
    expect(video.playbackRate).toBeGreaterThan(1);
    const seeksBefore = video.seeks.length;
    syncVideo(video, { time: at(60), playing: true, fps: FPS }); // 10 frames behind → seek
    expect(video.seeks).toHaveLength(seeksBefore + 1);
    expect(video.seeks.at(-1)).toBe(at(60));
    expect(video.playbackRate).toBe(1);
  });

  it('holds the last frame past the end of the clip', () => {
    const video = new FakeVideo();
    video.duration = 2; // 48 frames
    video.paused = false;
    syncVideo(video, { time: at(100), playing: true, fps: FPS });
    expect(video.paused).toBe(true);
    expect(video.seeks.at(-1)).toBeCloseTo(2 - 0.5 / FPS, 6);
  });
});
