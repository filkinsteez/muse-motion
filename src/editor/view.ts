import { create } from 'zustand';
import type { MotionCue } from '../motion-ui';

export type PlatformChoice = 'none' | 'reels' | 'tiktok';

export interface ViewState {
  /** Platform UI mock-up drawn over the 9:16 preview (editor-only, never exported). */
  platformUi: PlatformChoice;
  exportOpen: boolean;
  /** "Snap cues" preview: proposed cue positions drawn as ghosts on the beat's motion lane. */
  snapPreview: { beatId: string; cues: MotionCue[] } | null;
  /** "Align plate" preview: plate trim shown on the beat's motion lane before it's applied. */
  trimPreview: { beatId: string; trim: number } | null;
  /** Something is being dragged on the stage: shows the ghost UI boundaries and, when snapped, the center guides. */
  stageDrag: { snapX: boolean; snapY: boolean } | null;
  /** Emitted when clicking a timeline transition pill so the inspector expands the Transitions section. */
  transitionFocus: { beatId: string; seq: number } | null;
}

function storedPlatform(): PlatformChoice {
  const v = localStorage.getItem('muse.platformUi');
  return v === 'reels' || v === 'tiktok' ? v : 'none';
}

export const useView = create<ViewState>()(() => ({
  platformUi: storedPlatform(),
  exportOpen: false,
  snapPreview: null,
  trimPreview: null,
  stageDrag: null,
  transitionFocus: null,
}));

export const getView = useView.getState;
export const setView = useView.setState;

useView.subscribe((s, prev) => {
  if (s.platformUi !== prev.platformUi) localStorage.setItem('muse.platformUi', s.platformUi);
});
