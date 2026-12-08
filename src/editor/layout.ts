import type { PanelImperativeHandle } from 'react-resizable-panels';
import { create } from 'zustand';

/** Width the asset bin reopens at when it has no usable earlier width. */
export const ASSETS_WIDTH = 240;
export const ASSETS_MIN_WIDTH = 200;
/** The collapsed bin stays as a compact tool rail along the left edge. */
export const ASSETS_RAIL_WIDTH = 58;

/** Imperative handle of the asset bin's panel (passed as its `panelRef`). */
export const assetsPanelRef: { current: PanelImperativeHandle | null } = { current: null };

/** Mirrors the panel's collapsed state for the rail and buttons. */
export const useLayout = create<{ assetsCollapsed: boolean }>()(() => ({ assetsCollapsed: false }));

export function onAssetsResize(size: { inPixels: number }): void {
  // an open bin is never narrower than its minimum, so anything below it is the rail
  const collapsed = size.inPixels < ASSETS_MIN_WIDTH - 1;
  if (useLayout.getState().assetsCollapsed !== collapsed) useLayout.setState({ assetsCollapsed: collapsed });
}

export function toggleAssets(): void {
  const panel = assetsPanelRef.current;
  if (!panel) return;
  if (!panel.isCollapsed()) {
    panel.collapse();
    return;
  }
  panel.expand();
  // a bin that started collapsed has no earlier width to go back to
  if (panel.getSize().inPixels < ASSETS_MIN_WIDTH) panel.resize(ASSETS_WIDTH);
}
