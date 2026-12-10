import { currentResolvedBeat, getTimeline } from './actions';
import { getState, setState, useEditor, type EditorState } from './store';

/**
 * Frame-accurate rAF clock. The frame is derived from elapsed wall time at the
 * project fps (never incremented per tick), so playback doesn't drift on 60/120 Hz
 * displays. Loops the whole sequence, or the beat under the playhead when
 * "loop beat" is on. Any external seek while playing re-bases the clock.
 */
export function installPlaybackClock(): () => void {
  let raf = 0;
  let t0 = 0;
  let f0 = 0;
  let lastSet = -1;
  let range: [number, number] = [0, 0];

  const loopRange = (s: EditorState): [number, number] => {
    if (!s.project) return [0, 0];
    const tl = getTimeline(s.project);
    if (s.loopBeat) {
      const rb = currentResolvedBeat(s.project, s.frame);
      if (rb) return [rb.start, rb.end];
    }
    return [0, tl.durationFrames];
  };

  const tick = (now: number) => {
    const s = getState();
    if (!s.playing || !s.project) {
      raf = 0;
      return;
    }
    if (s.frame !== lastSet) {
      range = loopRange(s);
      t0 = now;
      f0 = s.frame < range[0] || s.frame >= range[1] ? range[0] : s.frame;
    }
    const span = range[1] - range[0];
    if (span <= 0) {
      setState({ playing: false });
      raf = 0;
      return;
    }
    const fps = s.project.fps;
    let f = f0 + Math.floor(((now - t0) * fps) / 1000);
    if (f >= range[1]) {
      const over = (f - range[0]) % span;
      f = range[0] + over;
      f0 = range[0];
      t0 = now - (over * 1000) / fps;
    }
    lastSet = f;
    if (f !== s.frame) setState({ frame: f });
    raf = requestAnimationFrame(tick);
  };

  const startLoop = (s: EditorState) => {
    lastSet = -1;
    if (!raf) raf = requestAnimationFrame(tick);
    // pressing play on the last frame restarts the loop
    if (s.project) {
      const r = loopRange(s);
      if (s.frame >= r[1] - 1) setState({ frame: r[0] });
    }
  };

  const unsub = useEditor.subscribe((s, prev) => {
    if (!s.playing || !s.project) {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      return;
    }
    if (!prev.playing || !raf) {
      startLoop(s);
      return;
    }
    if (s.loopBeat !== prev.loopBeat || s.project !== prev.project) lastSet = -1;
  });

  // Resume immediately if playback was already active when the clock (re)mounted (e.g. StrictMode / HMR).
  const initial = getState();
  if (initial.playing && initial.project) startLoop(initial);

  return () => {
    unsub();
    if (raf) cancelAnimationFrame(raf);
  };
}
