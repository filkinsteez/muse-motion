import {
  ActionButton,
  Button,
  DialogTrigger,
  Divider,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Picker,
  PickerItem,
  Popover,
  ProgressBar,
  ProgressCircle,
  SegmentedControl,
  SegmentedControlItem,
  Switch,
  Text,
  ToggleButton,
  ToggleButtonGroup,
} from '@react-spectrum/s2';
import { CheckIcon, ChevronDownIcon, CircleAlertIcon, CopyIcon, DownloadIcon, FolderOpenIcon, PlugIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast as sonner } from 'sonner';
import { create } from 'zustand';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import type { RenderJobSpec, RenderProgress, RenderResult } from '../engine/contracts';
import { FORMAT_IDS } from '../engine/formats';
import { listLocales } from '../engine/locale';
import type { FormatId, Locale } from '../engine/schema';
import { getTimeline, setFormat, setLocale } from '../editor/actions';
import { api, type ProjectSummary, type RenderArtifact, type RenderJobStatusResponse } from '../editor/api';
import { openConnectionsModal } from '../editor/connectionsState';
import { languageName } from '../editor/model/language';
import { openProject, saveNow, saveVersion } from '../editor/persistence';
import { getSessionSnapshot, useSession } from '../editor/session';
import { getState, setState, toast, useEditor, useProject } from '../editor/store';
import { setView, useView } from '../editor/view';

// ---------- Export state (shares API & behavior with ExportPanel) ----------

interface ExportSettings {
  formats: FormatId[];
  locales: Locale[];
  layers: boolean;
  motionBlur: boolean;
}

interface Job {
  jobId: string;
  label: string;
  progress?: RenderProgress;
  result?: RenderResult & { artifacts?: RenderArtifact[] };
  artifacts?: RenderArtifact[];
  error?: string;
  finished: boolean;
}

const useExportS2 = create<{ settings: ExportSettings | null; jobs: Job[] }>()(() => ({ settings: null, jobs: [] }));

const PHASE_LABEL: Record<RenderProgress['phase'], string> = {
  queued: 'Queued',
  preparing: 'Preparing',
  extracting: 'Preparing',
  capturing: 'Rendering',
  encoding: 'Encoding',
  done: 'Done',
  error: 'Failed',
};

function patchJob(jobId: string, patch: Partial<Job>) {
  useExportS2.setState((s) => ({ jobs: s.jobs.map((j) => (j.jobId === jobId ? { ...j, ...patch } : j)) }));
}

function revealPath(p: string) {
  api.reveal(p).catch((e: Error) => toast(`Couldn't show it in Finder: ${e.message}`, 'error'));
}

function jobArtifactsS2(job: Job): RenderArtifact[] {
  const list = job.artifacts ?? job.result?.artifacts ?? [];
  return list.filter((a) => a.kind === 'mp4' || a.kind === 'prores');
}

function copyLinkS2(url: string) {
  const full = url.startsWith('http') ? url : new URL(url, window.location.origin).toString();
  void navigator.clipboard
    .writeText(full)
    .then(() => toast('Download link copied', 'success'))
    .catch(() => toast(full, 'info', 8000));
}

function remoteJobLabelS2(item: RenderJobStatusResponse): string {
  const spec = item.spec;
  if (!spec) return item.jobId ?? 'Render';
  return [
    spec.formats.map((f) => f.replace('x', ':')).join(', '),
    spec.locales.length > 0 ? spec.locales.join(', ') : null,
    spec.layers.some((l) => l !== 'combined') ? 'with layers' : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function announceJob(jobId: string) {
  const job = useExportS2.getState().jobs.find((j) => j.jobId === jobId);
  if (!job) return;
  const dir = job.result?.outputDir;
  const artifacts = jobArtifactsS2(job);
  const canReveal = getSessionSnapshot()?.capabilities.reveal ?? true;
  if (job.error || job.progress?.phase === 'error') {
    sonner.error(`Render failed: ${job.error ?? job.progress?.message ?? job.label}`, { duration: 8000 });
  } else if (artifacts.length > 0) {
    sonner.success('Render finished', {
      description: job.label,
      action: { label: 'Download', onClick: () => window.open(artifacts[0]!.downloadUrl, '_blank', 'noopener') },
      duration: 10000,
    });
  } else {
    sonner.success('Render finished', {
      description: job.label,
      action: dir && canReveal ? { label: 'Show in Finder', onClick: () => revealPath(dir) } : undefined,
      duration: 10000,
    });
  }
}

async function finishJob(jobId: string) {
  try {
    const r = await api.getRender(jobId);
    patchJob(jobId, {
      progress: r.progress,
      result: r.result,
      artifacts: r.artifacts ?? r.result?.artifacts,
      finished: r.progress.phase === 'done' || r.progress.phase === 'error',
    });
  } catch (e) {
    patchJob(jobId, { finished: true, error: (e as Error).message });
  }
  announceJob(jobId);
}

function followJob(jobId: string) {
  let closed = false;
  const es = new EventSource(api.renderEventsUrl(jobId));
  const onProgress = (ev: MessageEvent<string>) => {
    try {
      const p = JSON.parse(ev.data) as RenderProgress;
      patchJob(jobId, { progress: p, ...(p.phase === 'error' ? { error: p.message ?? 'Render failed' } : {}) });
      if (p.phase === 'done' || p.phase === 'error') {
        closed = true;
        es.close();
        void finishJob(jobId);
      }
    } catch {
      // ignore malformed events
    }
  };
  es.addEventListener('progress', onProgress as EventListener);
  es.onmessage = onProgress;
  es.onerror = () => {
    if (closed) return;
    es.close();
    const poll = async () => {
      try {
        const r = await api.getRender(jobId);
        patchJob(jobId, { progress: r.progress, result: r.result, artifacts: r.artifacts ?? r.result?.artifacts });
        if (r.progress.phase === 'done' || r.progress.phase === 'error') {
          patchJob(jobId, { finished: true, ...(r.progress.phase === 'error' ? { error: r.progress.message ?? 'Render failed' } : {}) });
          announceJob(jobId);
          return;
        }
      } catch (e) {
        patchJob(jobId, { finished: true, error: (e as Error).message });
        announceJob(jobId);
        return;
      }
      window.setTimeout(() => void poll(), 1000);
    };
    void poll();
  };
}

// ---------- URL helper for instant A/B switch to Classic UI ----------

function classicUiUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.set('ui', 'classic');
  return url.toString();
}

// ---------- Project name dialog ----------

function ProjectNameDialog({ fromId, initial, onClose }: { fromId?: string; initial: string; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const projectName = name.trim();
    if (!projectName) return;
    setBusy(true);
    try {
      if (getState().project) await saveNow();
      const p = await api.createProject(projectName, fromId);
      const ok = await openProject(p.id);
      if (ok) {
        toast(fromId ? `Duplicated as “${p.name}”` : `Created “${p.name}”`, 'success');
        onClose();
      } else {
        toast(getState().loadError ?? 'Could not open the project', 'error', 6000);
      }
    } catch (e) {
      toast(`Couldn't create the project: ${(e as Error).message}`, 'error', 6000);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm" data-testid="project-name-dialog">
        <DialogHeader>
          <DialogTitle>{fromId ? 'Duplicate project' : 'New project'}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Project name"
            aria-label="Project name"
            data-testid="new-project-name"
          />
          <DialogFooter>
            <Button variant="secondary" size="S" UNSAFE_className="s2-btn-centered" onPress={onClose}>
              <span className="s2-btn-inner">Cancel</span>
            </Button>
            <Button variant="accent" size="S" type="submit" UNSAFE_className="s2-btn-centered" isDisabled={!name.trim() || busy}>
              <span className="s2-btn-inner">{fromId ? 'Duplicate' : 'Create'}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Project Menu (Spectrum 2) ----------

function ProjectMenuS2() {
  const project = useProject();
  const currentKey = useEditor((s) => s.projectKey);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [dialog, setDialog] = useState<'new' | 'duplicate' | null>(null);

  const refresh = useCallback(() => {
    api
      .listProjects()
      .then((list) => {
        setProjects(list.filter((p) => !p.dev).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
      })
      .catch(() => undefined);
  }, []);

  const handleAction = (key: React.Key) => {
    const id = String(key);
    if (id === '__new') setDialog('new');
    else if (id === '__duplicate') setDialog('duplicate');
    else if (id === '__save-version') void saveVersion();
    else if (id === '__versions') setState({ modal: 'versions' });
    else if (id === '__settings') setState({ modal: 'settings' });
    else if (id === '__classic') window.location.assign(classicUiUrl());
    else if (id.startsWith('proj:')) {
      const target = id.slice(5);
      if (target !== currentKey) {
        void openProject(target).then((ok) => {
          if (!ok) toast(getState().loadError ?? 'Could not open the project', 'error', 6000);
        });
      }
    }
  };

  return (
    <>
      <MenuTrigger onOpenChange={(open) => open && refresh()}>
        <ActionButton isQuiet size="S" UNSAFE_className="s2-btn-centered" data-testid="project-menu" aria-label="Project menu">
          <span className="s2-btn-inner" style={{ gap: 4 }}>
            <span className="s2-project-name">{project.name}</span>
            <ChevronDownIcon size={13} style={{ opacity: 0.65 }} />
          </span>
        </ActionButton>
        <Menu size="S" onAction={handleAction}>
          {projects && projects.length > 0 && (
            <MenuSection>
              {projects.map((p) => (
                <MenuItem key={p.id} id={`proj:${p.id}`} isDisabled={!!p.error}>
                  <Text slot="label">
                    {p.id === currentKey ? `✓ ${p.name}` : p.name}
                    {p.isTemplate ? ' (Template)' : ''}
                  </Text>
                </MenuItem>
              ))}
            </MenuSection>
          )}
          <Divider />
          <MenuSection>
            <MenuItem id="__new">New project…</MenuItem>
            <MenuItem id="__duplicate">Duplicate…</MenuItem>
          </MenuSection>
          <Divider />
          <MenuSection>
            <MenuItem id="__save-version">Save version</MenuItem>
            <MenuItem id="__versions">Versions…</MenuItem>
            <MenuItem id="__settings">Project settings…</MenuItem>
          </MenuSection>
          <Divider />
          <MenuSection>
            <MenuItem id="__classic">Switch to Classic UI</MenuItem>
          </MenuSection>
        </Menu>
      </MenuTrigger>
      {dialog && (
        <ProjectNameDialog
          fromId={dialog === 'duplicate' ? (currentKey ?? project.id) : undefined}
          initial={dialog === 'duplicate' ? `${project.name} copy` : ''}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

// ---------- Save Status (quiet: ONLY visible when saving or error) ----------

function SaveIndicatorS2() {
  const status = useEditor((s) => s.saveStatus);
  const error = useEditor((s) => s.saveError);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (status !== 'saving') {
      setSlow(false);
      return;
    }
    const t = window.setTimeout(() => setSlow(true), 300);
    return () => window.clearTimeout(t);
  }, [status]);

  if (status === 'error') {
    return (
      <span className="s2-save-pill s2-save-pill-error" role="status" data-testid="save-status" data-status={status}>
        <CircleAlertIcon size={13} />
        {error ? 'Not saved' : 'Not saved'}
      </span>
    );
  }
  if (status === 'saving' && slow) {
    return (
      <span className="s2-save-pill" role="status" data-testid="save-status" data-status={status}>
        <ProgressCircle size="S" isIndeterminate aria-label="Saving" />
        Saving…
      </span>
    );
  }
  return (
    <span className="sr-only" role="status" data-testid="save-status" data-status={status}>
      {status === 'saved' ? 'Saved' : ''}
    </span>
  );
}

// ---------- Export Popover (Spectrum 2) ----------

function ExportPopoverBodyS2() {
  const project = useProject();
  const projectKey = useEditor((s) => s.projectKey);
  const currentFormat = useEditor((s) => s.format);
  const currentLocale = useEditor((s) => s.locale);
  const saveStatus = useEditor((s) => s.saveStatus);
  const stored = useExportS2((s) => s.settings);
  const jobs = useExportS2((s) => s.jobs);
  const session = useSession((s) => s.session);
  const locales = listLocales(project);
  const canReveal = session?.capabilities.reveal ?? true;

  useEffect(() => {
    if (!projectKey) return;
    let active = true;
    void api
      .listRenders(projectKey)
      .then((list) => {
        if (!active || list.length === 0) return;
        useExportS2.setState((st) => {
          const seen = new Set(st.jobs.map((j) => j.jobId));
          const hydrated: Job[] = [];
          for (const item of list) {
            const id = item.jobId;
            if (!id || seen.has(id)) continue;
            const finished = item.progress.phase === 'done' || item.progress.phase === 'error';
            hydrated.push({
              jobId: id,
              label: remoteJobLabelS2(item),
              progress: item.progress,
              result: item.result,
              artifacts: item.artifacts ?? item.result?.artifacts,
              error: item.error ?? undefined,
              finished,
            });
            if (!finished) followJob(id);
          }
          return hydrated.length ? { jobs: [...st.jobs, ...hydrated] } : st;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [projectKey]);

  const settings: ExportSettings = stored ?? {
    formats: [currentFormat],
    locales: [currentLocale],
    layers: false,
    motionBlur: true,
  };
  const set = (patch: Partial<ExportSettings>) => useExportS2.setState({ settings: { ...settings, ...patch } });
  const chosenLocales = locales.length > 1 ? settings.locales.filter((l) => locales.includes(l)) : [project.defaultLocale];
  const videos = settings.formats.length * chosenLocales.length;
  const canRender = videos > 0 && getTimeline(project).durationFrames > 0;

  const startRender = async () => {
    if (!(await saveNow())) {
      toast("Couldn't save the project, so the render didn't start.", 'error', 5000);
      return;
    }
    const s = getState();
    if (s.projectKey) await api.saveVersion(s.projectKey).catch(() => undefined);
    const spec: RenderJobSpec = {
      projectPath: s.projectPath ?? `projects/${s.projectKey ?? project.id}.muse.json`,
      formats: FORMAT_IDS.filter((f) => settings.formats.includes(f)),
      layers: settings.layers ? ['phone', 'bubbles', 'combined'] : ['combined'],
      locales: chosenLocales,
      outputs: { mp4: true, prores: settings.layers, pngSequence: settings.layers },
      motionBlur: { enabled: settings.motionBlur, samples: 7, shutterAngle: 180 },
    };
    try {
      const { jobId } = await api.startRender(spec);
      const label = [
        spec.formats.map((f) => f.replace('x', ':')).join(', '),
        locales.length > 1 ? spec.locales.map((l) => languageName(l, locales)).join(', ') : null,
        settings.layers ? 'with layers' : null,
      ]
        .filter(Boolean)
        .join(' · ');
      useExportS2.setState((st) => ({ jobs: [{ jobId, label, finished: false }, ...st.jobs] }));
      followJob(jobId);
    } catch (e) {
      toast(`Render failed to start: ${(e as Error).message}`, 'error', 7000);
    }
  };

  return (
    <div className="s2-export-popover" data-testid="export-panel">
      <div className="s2-export-body">
        <div className="s2-row">
          <span className="s2-row-label">Formats</span>
          <ToggleButtonGroup
            size="S"
            selectionMode="multiple"
            selectedKeys={new Set(settings.formats)}
            onSelectionChange={(keys) => set({ formats: [...keys].map(String) as FormatId[] })}
            aria-label="Export formats"
          >
            {FORMAT_IDS.map((f) => (
              <ToggleButton key={f} id={f}>
                {f.replace('x', ':')}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </div>

        {locales.length > 1 && (
          <div className="s2-row">
            <span className="s2-row-label">Language</span>
            <ToggleButtonGroup
              size="S"
              selectionMode="multiple"
              selectedKeys={new Set(chosenLocales)}
              onSelectionChange={(keys) => set({ locales: [...keys].map(String) as Locale[] })}
              aria-label="Export languages"
            >
              {locales.map((l) => (
                <ToggleButton key={l} id={l}>
                  {languageName(l, locales)}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </div>
        )}

        <div className="s2-row">
          <span className="s2-row-label">Transparent layers</span>
          <Switch
            size="S"
            aria-label="Transparent layers for editing"
            isSelected={settings.layers}
            onChange={(layers) => set({ layers })}
            data-testid="export-layers"
          />
        </div>

        <div className="s2-row">
          <span className="s2-row-label">Motion blur</span>
          <Switch
            size="S"
            aria-label="Motion blur"
            isSelected={settings.motionBlur}
            onChange={(motionBlur) => set({ motionBlur })}
            data-testid="export-motion-blur"
          />
        </div>

        <Button
          variant="accent"
          size="M"
          isDisabled={!canRender}
          isPending={saveStatus === 'saving'}
          onPress={() => void startRender()}
          data-testid="render"
          UNSAFE_className="s2-btn-centered"
          UNSAFE_style={{ width: '100%' }}
        >
          <span className="s2-btn-inner">{`Render ${videos} video${videos === 1 ? '' : 's'}`}</span>
        </Button>
      </div>

      {jobs.length > 0 && (
        <div className="s2-export-jobs">
          {jobs.map((j) => {
            const p = j.progress;
            const failed = !!j.error || p?.phase === 'error';
            const done = !failed && p?.phase === 'done';
            const running = !done && !failed;
            const pct = p?.totalFrames ? Math.min(100, Math.round(((p.frame ?? 0) / p.totalFrames) * 100)) : done ? 100 : 0;
            const dir = j.result?.outputDir;
            const artifacts = jobArtifactsS2(j);
            return (
              <div key={j.jobId} className="s2-export-job" data-testid="render-job">
                <div className="s2-export-job-row">
                  {done && <CheckIcon size={13} style={{ color: '#4fd18b', flexShrink: 0 }} />}
                  {failed && <XIcon size={13} style={{ color: '#f87171', flexShrink: 0 }} />}
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.label}</span>
                  <span style={{ fontSize: 11, color: '#a1a1aa', fontVariantNumeric: 'tabular-nums' }}>
                    {running ? (p ? `${PHASE_LABEL[p.phase]}${p.totalFrames ? ` ${pct}%` : ''}` : 'Starting') : done ? 'Done' : 'Failed'}
                  </span>
                  {running && (
                    <button
                      type="button"
                      className="s2-icon-btn"
                      aria-label="Cancel render"
                      onClick={() => api.cancelRender(j.jobId).catch((e: Error) => toast(`Couldn't cancel: ${e.message}`, 'error'))}
                    >
                      <XIcon size={13} />
                    </button>
                  )}
                  {done && artifacts.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="s2-icon-btn"
                        aria-label="Download video"
                        onClick={() => window.open(artifacts[0]!.downloadUrl, '_blank', 'noopener')}
                      >
                        <DownloadIcon size={13} />
                      </button>
                      <button
                        type="button"
                        className="s2-icon-btn"
                        aria-label="Copy download link"
                        onClick={() => copyLinkS2(artifacts[0]!.downloadUrl)}
                      >
                        <CopyIcon size={13} />
                      </button>
                    </>
                  )}
                  {done && artifacts.length === 0 && dir && canReveal && (
                    <button type="button" className="s2-icon-btn" aria-label="Show in Finder" onClick={() => revealPath(dir)}>
                      <FolderOpenIcon size={13} />
                    </button>
                  )}
                </div>
                {running && <ProgressBar size="S" aria-label="Render progress" value={pct} isIndeterminate={!p?.totalFrames} />}
                {failed && <div style={{ fontSize: 11, color: '#f87171', whiteSpace: 'pre-wrap' }}>{j.error ?? p?.message}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ExportButtonS2() {
  const open = useView((s) => s.exportOpen);
  const rendering = useExportS2((s) => s.jobs.some((j) => !j.finished));
  return (
    <DialogTrigger isOpen={open} onOpenChange={(exportOpen) => setView({ exportOpen })}>
      <Button variant="accent" size="S" UNSAFE_className="s2-btn-centered" data-testid="open-export">
        <span className="s2-btn-inner">
          <DownloadIcon size={13} />
          <span>{rendering ? 'Exporting…' : 'Export'}</span>
        </span>
      </Button>
      <Popover placement="bottom end" hideArrow padding="none">
        <ExportPopoverBodyS2 />
      </Popover>
    </DialogTrigger>
  );
}

// ---------- Top Bar ----------

export function TopBarS2() {
  const project = useProject();
  const format = useEditor((s) => s.format);
  const locale = useEditor((s) => s.locale);
  const locales = listLocales(project);

  return (
    <header className="s2-topbar" data-testid="topbar-s2">
      <div className="s2-topbar-left">
        <ProjectMenuS2 />
        <SaveIndicatorS2 />
      </div>

      <div className="s2-topbar-center">
        <SegmentedControl
          aria-label="Aspect format"
          UNSAFE_className="s2-seg-topbar"
          selectedKey={format}
          onSelectionChange={(k) => setFormat(String(k) as FormatId)}
        >
          {FORMAT_IDS.map((id) => (
            <SegmentedControlItem key={id} id={id}>
              {id.replace('x', ':')}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>

        {locales.length > 1 && (
          <Picker
            aria-label="Language"
            size="S"
            selectedKey={locale}
            onSelectionChange={(k) => k !== null && setLocale(String(k) as Locale)}
            UNSAFE_style={{ width: 120 }}
          >
            {locales.map((l) => (
              <PickerItem key={l} id={l}>
                {languageName(l, locales)}
              </PickerItem>
            ))}
          </Picker>
        )}
      </div>

      <div className="s2-topbar-right">
        <ActionButton
          isQuiet
          size="S"
          UNSAFE_className="s2-btn-centered"
          data-testid="open-connections"
          onPress={() => openConnectionsModal('figma')}
        >
          <span className="s2-btn-inner">
            <PlugIcon size={13} />
            <span>Connections</span>
          </span>
        </ActionButton>
        <ExportButtonS2 />
      </div>
    </header>
  );
}
