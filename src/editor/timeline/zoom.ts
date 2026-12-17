export type TimelineZoomCommand = 'in' | 'out' | 'fit';

type ZoomHandler = (command: TimelineZoomCommand) => void;

let handler: ZoomHandler | null = null;

/** The mounted timeline registers how it zooms, so keyboard shortcuts can drive it. */
export function registerTimelineZoom(next: ZoomHandler | null): void {
  handler = next;
}

/** Returns false when no timeline is mounted. */
export function zoomTimeline(command: TimelineZoomCommand): boolean {
  if (!handler) return false;
  handler(command);
  return true;
}
