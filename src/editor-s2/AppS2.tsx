import '@react-spectrum/s2/page.css';
import './dialkit-slider.css';
import './editor-s2.css';

import { Provider } from '@react-spectrum/s2';
import { useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useDefaultLayout } from 'react-resizable-panels';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../components/ui/resizable';
import { Spinner } from '../components/ui/spinner';
import { installDropGuard } from '../editor/assetDrop';
import { CloudAuthGate } from '../editor/auth/CloudAuthGate';
import { consumeConnectionsQueryFeedback } from '../editor/connectionsState';
import { DerivedData } from '../editor/derived';
import { PasteScriptDialog } from '../editor/dialogue/PasteScriptDialog';
import { ASSETS_MIN_WIDTH, ASSETS_RAIL_WIDTH, ASSETS_WIDTH, assetsPanelRef, onAssetsResize } from '../editor/layout';
import { installPasteImport } from '../editor/media';
import { LeftPanel } from '../editor/panels/LeftPanel';
import { installAutosave, installDiskSync, openProject, requestedProjectId } from '../editor/persistence';
import { installPlaybackClock } from '../editor/playback';
import { ProjectBrowser, VersionsDialog } from '../editor/project/ProjectPicker';
import { ProjectSettingsDialog } from '../editor/project/ProjectSettingsDialog';
import { loadSession, useSession } from '../editor/session';
import { installShortcuts } from '../editor/shortcuts';
import { Stage } from '../editor/stage/Stage';
import { useEditor } from '../editor/store';
import { Timeline } from '../editor/timeline/Timeline';
import { ErrorBoundary } from '../editor/ui/panel';
import { ConnectionsDialogS2 } from './ConnectionsDialogS2';
import { InspectorS2 } from './inspector/InspectorS2';
import { TopBarS2 } from './TopBarS2';

let booted = false;

// Spectrum 2's <Provider> unconditionally preloads Adobe Clean from use.typekit.net via ReactDOM.preload(),
// even though editor-s2.css overrides --s2-font-family-sans with locally bundled Inter Variable.
// Skip external Typekit preloads so the local editor produces zero network/console errors offline or behind proxies.
const origReactPreload = (ReactDOM as { preload?: (href: string, opts?: unknown) => void }).preload;
if (typeof origReactPreload === 'function') {
  try {
    (ReactDOM as { preload: (href: string, opts?: unknown) => void }).preload = (href, opts) => {
      if (typeof href === 'string' && href.includes('use.typekit.net')) return;
      origReactPreload(href, opts);
    };
  } catch {
    // Non-writable namespace in strict ESM builds; no-op.
  }
}

export function AppS2() {
  const project = useEditor((s) => s.project);
  const loading = useEditor((s) => s.loading);
  const loadError = useEditor((s) => s.loadError);
  const modal = useEditor((s) => s.modal);
  const session = useSession((s) => s.session);
  const blockedByAuth = Boolean(session?.mode === 'cloud' && session.authRequired && !session.user);

  // Tell Spectrum 2 portals (Picker/Menu/Popover rendered under <body>) to use dark mode.
  useEffect(() => {
    const html = document.documentElement;
    const prev = html.dataset.colorScheme;
    html.dataset.colorScheme = 'dark';
    return () => {
      if (prev === undefined) delete html.dataset.colorScheme;
      else html.dataset.colorScheme = prev;
    };
  }, []);

  useEffect(() => {
    const cleanups = [
      installAutosave(),
      installDiskSync(),
      installPlaybackClock(),
      installShortcuts(),
      installPasteImport(),
      installDropGuard(),
    ];
    return () => cleanups.forEach((fn) => fn());
  }, [installAutosave, installDiskSync, installPlaybackClock, installShortcuts, installPasteImport, installDropGuard]);

  useEffect(() => {
    void loadSession().then((info) => {
      if (info?.mode === 'cloud' && info.authRequired && !info.user) return;
      consumeConnectionsQueryFeedback();
      if (!booted) {
        booted = true;
        const id = requestedProjectId();
        if (id) void openProject(id);
      }
    });
  }, []);

  useEffect(() => {
    if (!blockedByAuth && session && !booted) {
      booted = true;
      const id = requestedProjectId();
      if (id) void openProject(id);
    }
  }, [blockedByAuth, session]);

  return (
    <Provider colorScheme="dark" background="base" UNSAFE_className="s2-provider">
      <CloudAuthGate>
        {project ? (
          <EditorS2 />
        ) : (
          <div className="fixed inset-0 flex items-center justify-center p-6">
            <div className="flex w-[480px] max-w-full flex-col gap-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <span>Muse</span>
                {loading && <Spinner className="ml-auto text-muted-foreground" />}
              </div>
              {loadError && (
                <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive">
                  {loadError}
                </div>
              )}
              <ProjectBrowser />
            </div>
          </div>
        )}
        {project && modal === 'versions' && <VersionsDialog />}
        {project && modal === 'paste-script' && <PasteScriptDialog />}
        {project && modal === 'settings' && <ProjectSettingsDialog />}
        {modal === 'connections' && <ConnectionsDialogS2 />}
      </CloudAuthGate>
    </Provider>
  );
}

/**
 * Wraps the shared Stage and converts native SVG <title> elements inside stage overlays into `aria-label`.
 * Native SVG <title> tooltips linger/stick over adjacent panels in macOS Chromium when switching beats.
 */
function StageHostS2() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const stripSvgTitles = () => {
      const svg = host.querySelector('[data-testid="stage-overlays"]');
      if (!svg) return;
      svg.querySelectorAll('title').forEach((titleEl) => {
        const text = titleEl.textContent?.trim();
        const parent = titleEl.parentElement;
        if (text && parent && !parent.getAttribute('aria-label')) {
          parent.setAttribute('aria-label', text);
        }
        titleEl.remove();
      });
    };
    stripSvgTitles();
    const observer = new MutationObserver(stripSvgTitles);
    observer.observe(host, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={hostRef} className="flex min-h-0 flex-1 flex-col">
      <Stage />
    </div>
  );
}

function EditorS2() {
  const main = useDefaultLayout({ id: 'editor-s2-main', storage: localStorage });
  const center = useDefaultLayout({ id: 'editor-center', storage: localStorage });

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="editor" data-ui="s2">
      <TopBarS2 />
      <ResizablePanelGroup
        id="editor-s2-main"
        orientation="horizontal"
        className="min-h-0 flex-1"
        defaultLayout={main.defaultLayout}
        onLayoutChanged={main.onLayoutChanged}
      >
        <ResizablePanel
          id="panel-left"
          panelRef={assetsPanelRef}
          collapsible
          collapsedSize={ASSETS_RAIL_WIDTH}
          defaultSize={ASSETS_WIDTH}
          minSize={ASSETS_MIN_WIDTH}
          maxSize={480}
          groupResizeBehavior="preserve-pixel-size"
          onResize={onAssetsResize}
        >
          <LeftPanel />
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="panel-center" minSize={320}>
          <ResizablePanelGroup
            id="editor-center"
            orientation="vertical"
            defaultLayout={center.defaultLayout}
            onLayoutChanged={center.onLayoutChanged}
          >
            <ResizablePanel id="panel-stage" minSize={200} className="flex flex-col">
              <StageHostS2 />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel
              id="panel-timeline"
              defaultSize={226}
              minSize={120}
              maxSize={560}
              groupResizeBehavior="preserve-pixel-size"
            >
              <ErrorBoundary label="Timeline">
                <Timeline />
              </ErrorBoundary>
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel
          id="panel-right"
          defaultSize={340}
          minSize={300}
          maxSize={640}
          groupResizeBehavior="preserve-pixel-size"
        >
          <InspectorS2 />
        </ResizablePanel>
      </ResizablePanelGroup>
      <div className="fixed bottom-3 left-3 z-50 max-w-[420px]">
        <DerivedData />
      </div>
    </div>
  );
}
