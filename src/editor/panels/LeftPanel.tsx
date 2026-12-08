import { ImagesIcon, PanelLeftCloseIcon } from 'lucide-react';
import { toggleAssets, useLayout } from '../layout';
import { ErrorBoundary, IconButton, Tip } from '../ui/panel';
import { AssetsPanel } from './AssetsPanel';

/** The asset bin; collapses (⌘B) to a slim rail to give the stage more room. */
export function LeftPanel() {
  const collapsed = useLayout((s) => s.assetsCollapsed);
  if (collapsed) return <AssetsRail />;
  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <div className="flex h-10 shrink-0 items-center justify-between border-b pr-1.5 pl-3" data-testid="assets-header">
        <span className="text-[13px] font-semibold">Assets</span>
        <IconButton label="Hide assets" shortcut="⌘B" className="text-muted-foreground" onClick={toggleAssets} data-testid="collapse-assets">
          <PanelLeftCloseIcon />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1">
        <ErrorBoundary label="Assets">
          <AssetsPanel />
        </ErrorBoundary>
      </div>
    </div>
  );
}

function AssetsRail() {
  return (
    <div
      className="flex h-full min-h-0 flex-col items-center overflow-hidden bg-sidebar pt-2 select-none"
      data-testid="assets-rail"
    >
      <Tip label="Open assets" shortcut="⌘B" side="right">
        <button
          type="button"
          onClick={toggleAssets}
          aria-label="Open assets"
          data-testid="expand-assets"
          className="s2-assets-rail-btn flex min-h-[50px] w-[46px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-1 py-1.5 text-[#e4e4e7] transition-[background-color,border-color,color,box-shadow] duration-120 hover:border-white/22 hover:bg-white/[0.11] hover:text-white active:bg-white/[0.15] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4b7cf3]"
        >
          <ImagesIcon size={21} strokeWidth={1.75} className="shrink-0" aria-hidden />
          <span className="s2-assets-rail-label text-[10px] leading-[1.1] font-medium tracking-[0.01em] whitespace-nowrap">
            Assets
          </span>
        </button>
      </Tip>
    </div>
  );
}
