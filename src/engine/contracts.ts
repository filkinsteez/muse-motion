import type { FormatId, Frame, Locale, Project, Rect } from './schema';

export type LayerId = 'phone' | 'bubbles' | 'combined';
export interface LayerVisibility { background: boolean; phone: boolean; bubbles: boolean }

export function layerVisibility(layer: LayerId): LayerVisibility {
  switch (layer) {
    case 'phone':
      return { background: false, phone: true, bubbles: false };
    case 'bubbles':
      return { background: false, phone: false, bubbles: true };
    case 'combined':
      return { background: true, phone: true, bubbles: true };
    default: {
      const unhandled: never = layer;
      throw new Error(`Unknown layer: ${String(unhandled)}`);
    }
  }
}

export interface BubbleBox { beatId: string; lineId: string; speaker: string; rect: Rect; visibleFrom: Frame; visibleTo: Frame } // absolute [from, to), frame px, includes typing lead
export type WarningCode =
  | 'bubble-overlap' | 'bubble-offframe' | 'bubble-unsafe' | 'bubble-covers-character'
  | 'line-too-brief' | 'line-out-of-beat' | 'phone-action-before-settle' | 'phone-hold-short' | 'phone-offframe'
  | 'placeholder' | 'font-fallback' | 'missing-asset' | 'fps-mismatch' | 'locale-missing-text';
export interface Warning { id: string; severity: 'error' | 'warning' | 'info'; code: WarningCode; message: string; beatId?: string; lineId?: string; format?: FormatId; locale?: Locale; frame?: Frame }
export interface FontStatus { family: string; loaded: boolean }
export interface ValidationInput { project: Project; format: FormatId; locale: Locale; bubbleBoxes?: BubbleBox[]; fonts?: FontStatus[] }
export interface FrameSourceMap { [assetId: string]: { urlPattern: string; frameCount: number } } // '{frame}' → 6-digit, 0-based, PROJECT fps
export interface RenderOutputs { pngSequence: boolean; prores: boolean; mp4: boolean; stills?: Frame[] }
export interface RenderJobSpec {
  projectPath: string; // repo-relative or absolute .muse.json
  formats: FormatId[]; layers: LayerId[]; locales: Locale[];
  outputs: RenderOutputs;
  beatIds?: string[]; // render exactly these beats (project order), ignoring `enabled`
  frameRange?: [Frame, Frame]; // [start, end)
  outDir?: string; // default exports/<projectId>/<YYYYMMDD-HHMMSS>/
  includePlateAudio?: boolean;
  concurrency?: number; // Playwright pages, default 4
  motionBlur?: MotionBlurSpec; // default { enabled: true, samples: 7, shutterAngle: 180 }
  showPlaceholderLabels?: boolean; // burn PLACEHOLDER pills into frames; default false (manifests always report placeholders)
}
/** Shutter motion blur: `samples` odd 3-15 (default 7), `shutterAngle` 0-360° (default 180). Only moving frames are sub-sampled. */
export interface MotionBlurSpec { enabled: boolean; samples?: number; shutterAngle?: number }
export interface RenderProgress { jobId: string; phase: 'queued' | 'preparing' | 'extracting' | 'capturing' | 'encoding' | 'done' | 'error'; format?: FormatId; layer?: LayerId; locale?: Locale; frame?: number; totalFrames?: number; message?: string; outputs?: string[] }
export interface RenderResult { jobId: string; outputDir: string; outputs: string[]; manifests: string[] }
