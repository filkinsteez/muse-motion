import { CheckIcon, CopyIcon, DownloadIcon, FolderOpenIcon, XIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { toast as sonner } from 'sonner';
import { create } from 'zustand';
import { Button } from '../../components/ui/button';
import { Spinner } from '../../components/ui/spinner';
import { ToggleGroup, ToggleGroupItem } from '../../components/ui/toggle-group';
import type { RenderJobSpec, RenderProgress, RenderResult } from '../../engine/contracts';
import { FORMAT_IDS } from '../../engine/formats';
import { listLocales } from '../../engine/locale';
import type { FormatId, Locale } from '../../engine/schema';
import { getTimeline } from '../actions';
import { api, type RenderArtifact, type RenderJobStatusResponse } from '../api';
import { languageName } from '../model/language';
import { saveNow } from '../persistence';
import { getSessionSnapshot, useSession } from '../session';
import { getState, toast, useEditor, useProject } from '../store';
import { SwitchField } from '../ui/fields';
import { IconButton } from '../ui/panel';

interface ExportSettings {
  formats: FormatId[];
  locales: Locale[];
  /** Adds the phone and bubbles layers with transparency (PNG sequence + ProRes 4444) next to the MP4. */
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

const useExport = create<{ settings: ExportSettings | null; jobs: Job[] }>()(() => ({ settings: null, jobs: [] }));

/** True while any render job is still running. */
export function useRendering(): boolean {
  return useExport((s) => s.jobs.some((j) => !j.finished));
}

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
  useExport.setState((s) => ({ jobs: s.jobs.map((j) => (j.jobId === jobId ? { ...j, ...patch } : j)) }));
}

function reveal(path: string) {
  api.reveal(path).catch((e: Error) => toast(`Couldn't show it in Finder: ${e.message}`, 'error'));
}

function downloadableArtifacts(job: Job): RenderArtifact[] {
  const list = job.artifacts ?? job.result?.artifacts ?? [];
  return list.filter((a) => a.kind === 'mp4' || a.kind === 'prores');
}

function copyShareLink(url: string) {
  const full = url.startsWith('http') ? url : new URL(url, window.location.origin).toString();
  void navigator.clipboard
    .writeText(full)
    .then(() => toast('Download link copied', 'success'))
    .catch(() => toast(full, 'info', 8000));
}

function formatRemoteJobLabel(item: RenderJobStatusResponse): string {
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

function announce(jobId: string) {
  const job = useExport.getState().jobs.find((j) => j.jobId === jobId);
  if (!job) return;
  const dir = job.result?.outputDir;
  const artifacts = downloadableArtifacts(job);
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
      action: dir && canReveal ? { label: 'Show in Finder', onClick: () => reveal(dir) } : undefined,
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
  announce(jobId);
}

function follow(jobId: string) {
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
          announce(jobId);
          return;
        }
      } catch (e) {
        patchJob(jobId, { finished: true, error: (e as Error).message });
        announce(jobId);
        return;
      }
      window.setTimeout(() => void poll(), 1000);
    };
    void poll();
  };
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <span className="w-16 shrink-0 text-muted-foreground">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function Chips<T extends string>({ value, items, onChange, label }: { value: T[]; items: { id: T; label: string }[]; onChange: (v: T[]) => void; label: string }) {
  return (
    <ToggleGroup type="multiple" variant="outline" size="sm" spacing={0} value={value} onValueChange={(v) => onChange(v as T[])} aria-label={label}>
      {items.map((it) => (
        <ToggleGroupItem key={it.id} value={it.id} data-testid={`export-${it.id}`}>
          {it.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function ExportPanel() {
  const project = useProject();
  const projectKey = useEditor((s) => s.projectKey);
  const currentFormat = useEditor((s) => s.format);
  const currentLocale = useEditor((s) => s.locale);
  const saveStatus = useEditor((s) => s.saveStatus);
  const stored = useExport((s) => s.settings);
  const jobs = useExport((s) => s.jobs);
  const locales = listLocales(project);

  // Hydrate recent render jobs (including renders triggered by the remote MCP agent) for this project.
  useEffect(() => {
    if (!projectKey) return;
    let active = true;
    void api
      .listRenders(projectKey)
      .then((list) => {
        if (!active || list.length === 0) return;
        useExport.setState((st) => {
          const seen = new Set(st.jobs.map((j) => j.jobId));
          const hydrated: Job[] = [];
          for (const item of list) {
            const id = item.jobId;
            if (!id || seen.has(id)) continue;
            const finished = item.progress.phase === 'done' || item.progress.phase === 'error';
            hydrated.push({
              jobId: id,
              label: formatRemoteJobLabel(item),
              progress: item.progress,
              result: item.result,
              artifacts: item.artifacts ?? item.result?.artifacts,
              error: item.error ?? undefined,
              finished,
            });
            if (!finished) follow(id);
          }
          return hydrated.length ? { jobs: [...st.jobs, ...hydrated] } : st;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [projectKey]);

  const settings: ExportSettings = stored ?? { formats: [currentFormat], locales: [currentLocale], layers: false, motionBlur: true };
  const set = (patch: Partial<ExportSettings>) => useExport.setState({ settings: { ...settings, ...patch } });
  const chosenLocales = locales.length > 1 ? settings.locales.filter((l) => locales.includes(l)) : [project.defaultLocale];
  const videos = settings.formats.length * chosenLocales.length;
  const canRender = videos > 0 && getTimeline(project).durationFrames > 0;

  const render = async () => {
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
      useExport.setState((st) => ({ jobs: [{ jobId, label, finished: false }, ...st.jobs] }));
      follow(jobId);
    } catch (e) {
      toast(`Render failed to start: ${(e as Error).message}`, 'error', 7000);
    }
  };

  return (
    <div className="flex min-h-0 flex-col" data-testid="export-panel">
      <div className="flex flex-col gap-2 p-3">
        <Row label="Formats">
          <Chips label="Formats" value={settings.formats} onChange={(formats) => set({ formats })} items={FORMAT_IDS.map((f) => ({ id: f, label: f.replace('x', ':') }))} />
        </Row>
        {locales.length > 1 && (
          <Row label="Language">
            <Chips label="Language" value={chosenLocales} onChange={(l) => set({ locales: l })} items={locales.map((l) => ({ id: l, label: languageName(l, locales) }))} />
          </Row>
        )}
        <SwitchField
          checked={settings.layers}
          onChange={(layers) => set({ layers })}
          label="Transparent layers for editing"
          title="Also renders the phone and the bubbles as separate layers with transparency (PNG sequence and ProRes 4444)"
          data-testid="export-layers"
        />
        <SwitchField
          checked={settings.motionBlur}
          onChange={(motionBlur) => set({ motionBlur })}
          label="Motion blur"
          title="180° shutter optical blur on moving frames"
          data-testid="export-motion-blur"
        />
        <Button disabled={!canRender} onClick={() => void render()} data-testid="render" className="mt-1">
          {saveStatus === 'saving' && <Spinner data-icon="inline-start" />}
          Render {videos} video{videos === 1 ? '' : 's'}
        </Button>
      </div>
      {jobs.length > 0 && (
        <div className="flex min-h-0 flex-col overflow-y-auto border-t">
          {jobs.map((j) => (
            <JobRow key={j.jobId} job={j} />
          ))}
        </div>
      )}
    </div>
  );
}

function JobRow({ job }: { job: Job }) {
  const session = useSession((s) => s.session);
  const p = job.progress;
  const failed = !!job.error || p?.phase === 'error';
  const done = !failed && p?.phase === 'done';
  const running = !done && !failed;
  const pct = p?.totalFrames ? Math.min(1, (p.frame ?? 0) / p.totalFrames) : done ? 1 : 0;
  const dir = job.result?.outputDir;
  const artifacts = downloadableArtifacts(job);
  const canReveal = session?.capabilities.reveal ?? true;

  return (
    <div className="flex flex-col gap-1.5 border-b px-3 py-2 last:border-b-0" data-testid="render-job">
      <div className="flex min-h-6 items-center gap-2">
        {running && <Spinner className="size-3.5 text-muted-foreground" />}
        {done && <CheckIcon className="size-3.5 text-success" />}
        {failed && <XIcon className="size-3.5 text-destructive" />}
        <span className="min-w-0 flex-1 truncate" title={job.label}>
          {job.label}
        </span>
        <span className="text-muted-foreground tabular-nums">
          {running ? (p ? `${PHASE_LABEL[p.phase]}${p.totalFrames ? ` ${Math.round(pct * 100)}%` : ''}` : 'Starting') : done ? 'Done' : 'Failed'}
        </span>
        {running && (
          <IconButton label="Cancel" size="icon-xs" onClick={() => api.cancelRender(job.jobId).catch((e: Error) => toast(`Couldn't cancel: ${e.message}`, 'error'))}>
            <XIcon />
          </IconButton>
        )}
        {done && artifacts.length > 0 && (
          <>
            <IconButton label="Download video" size="icon-xs" onClick={() => window.open(artifacts[0]!.downloadUrl, '_blank', 'noopener')}>
              <DownloadIcon />
            </IconButton>
            <IconButton label="Copy download link" size="icon-xs" onClick={() => copyShareLink(artifacts[0]!.downloadUrl)}>
              <CopyIcon />
            </IconButton>
          </>
        )}
        {done && artifacts.length === 0 && dir && canReveal && (
          <IconButton label="Show in Finder" size="icon-xs" onClick={() => reveal(dir)}>
            <FolderOpenIcon />
          </IconButton>
        )}
      </div>
      {done && artifacts.length > 1 && (
        <div className="flex flex-wrap gap-1.5 pl-5">
          {artifacts.map((art) => (
            <a
              key={art.name}
              href={art.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:border-foreground/40 hover:text-foreground"
            >
              {art.name}
            </a>
          ))}
        </div>
      )}
      {running && (
        <div className="h-1 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-selection transition-[width] duration-200" style={{ width: `${Math.round(pct * 100)}%` }} />
        </div>
      )}
      {failed && <div className="text-[11px] whitespace-pre-wrap text-destructive">{job.error ?? p?.message}</div>}
    </div>
  );
}
