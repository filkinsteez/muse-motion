import { createContext, useContext } from 'react';
import type { FrameSourceMap, LayerVisibility } from './contracts';
import type { FormatSpec } from './formats';
import type { Frame, Locale, Project } from './schema';
import type { ResolvedBeat, Timeline } from './timeline';

export type RenderMode = 'preview' | 'render';

export interface FrameContextValue {
  project: Project; timeline: Timeline; frame: Frame; fps: number; format: FormatSpec; locale: Locale;
  mode: RenderMode; playing: boolean; layers: LayerVisibility;
  assetUrl: (repoRelativePath: string) => string; // '/' + encodeURI(path)
  frameSources?: FrameSourceMap; // render mode
  showPlaceholderLabels: boolean; // always true in exports
}

export const FrameContext = createContext<FrameContextValue | null>(null);

export function useFrameContext(): FrameContextValue {
  const value = useContext(FrameContext);
  if (!value) throw new Error('useFrameContext() must be used inside <FrameContext.Provider>');
  return value;
}

export interface BeatContextValue { resolved: ResolvedBeat; frame: Frame } // frame is beat-relative

export const BeatContext = createContext<BeatContextValue | null>(null);

export function useBeat(): BeatContextValue {
  const value = useContext(BeatContext);
  if (!value) throw new Error('useBeat() must be used inside <BeatContext.Provider>');
  return value;
}

/** The standard FrameContextValue.assetUrl for the Vite dev server (repo root = web root). */
export function defaultAssetUrl(repoRelativePath: string): string {
  return '/' + encodeURI(repoRelativePath.replace(/^\/+/, ''));
}
