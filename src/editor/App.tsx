import { useEffect } from 'react';
import { useDefaultLayout } from 'react-resizable-panels';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../components/ui/resizable';
import { Spinner } from '../components/ui/spinner';
import { DerivedData } from './derived';
import { PasteScriptDialog } from './dialogue/PasteScriptDialog';
import { Inspector } from './inspector/Inspector';
import { ASSETS_MIN_WIDTH, ASSETS_RAIL_WIDTH, ASSETS_WIDTH, assetsPanelRef, onAssetsResize } from './layout';
import { installDropGuard } from './assetDrop';
import { CloudAuthGate } from './auth/CloudAuthGate';
import { installPasteImport } from './media';
import { LeftPanel } from './panels/LeftPanel';
import { installAutosave, installDiskSync, openProject, requestedProjectId } from './persistence';
import { installPlaybackClock } from './playback';
import { ProjectBrowser, VersionsDialog } from './project/ProjectPicker';
import { ProjectSettingsDialog } from './project/ProjectSettingsDialog';
import { TopBar } from './project/TopBar';
import { loadSession, useSession } from './session';
import { installShortcuts } from './shortcuts';
import { Stage } from './stage/Stage';
import { useEditor } from './store';
import { Timeline } from './timeline/Timeline';
import { ErrorBoundary } from './ui/panel';

let booted = false;

export function App() {
  const project = useEditor((s) => s.project);
  const loading = useEditor((s) => s.loading);
  const loadError = useEditor((s) => s.loadError);
  const modal = useEditor((s) => s.modal);
  const session = useSession((s) => s.session);
  const blockedByAuth = Boolean(session?.mode === 'cloud' && session.authRequired && !session.user);

  useEffect(() => {
    const cleanups = [installAutosave(), installDiskSync(), installPlaybackClock(), installShortcuts(), installPasteImport(), installDropGuard()];
    return () => cleanups.forEach((fn) => fn());
  }, [installAutosave, installDiskSync, installPlaybackClock, installShortcuts, installPasteImport, installDropGuard]);

  useEffect(() => {
    void loadSession().then((info) => {
      if (info?.mode === 'cloud' && info.authRequired && !info.user) return;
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
    <CloudAuthGate>
      {project ? (
        <Editor />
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
    </CloudAuthGate>
  );
}

function Editor() {
  const main = useDefaultLayout({ id: 'editor-main', storage: localStorage });
  const center = useDefaultLayout({ id: 'editor-center', storage: localStorage });
  return (
    <div className="fixed inset-0 flex flex-col" data-testid="editor">
      <TopBar />
      <ResizablePanelGroup
        id="editor-main"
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
              <Stage />
            </ResizablePanel>
            <ResizableHandle />
            <ResizablePanel id="panel-timeline" defaultSize={226} minSize={120} maxSize={560} groupResizeBehavior="preserve-pixel-size">
              <ErrorBoundary label="Timeline">
                <Timeline />
              </ErrorBoundary>
            </ResizablePanel>
          </ResizablePanelGroup>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="panel-right" defaultSize={360} minSize={300} maxSize={720} groupResizeBehavior="preserve-pixel-size">
          <Inspector />
        </ResizablePanel>
      </ResizablePanelGroup>
      <div className="fixed bottom-3 left-3 z-50 max-w-[420px]">
        <DerivedData />
      </div>
    </div>
  );
}
