export interface SheetInfo {
  frames: number;
  cells: number;
  /** Frame images that failed to load. */
  failed: string[];
}

export interface SheetApi {
  ready: Promise<SheetInfo>;
}

export type SheetWindow = Window & { __overlaySheet?: SheetApi };
