import { CheckIcon, ChevronDownIcon, CircleAlertIcon, CopyIcon, HistoryIcon, PlusIcon, SettingsIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Spinner } from '../../components/ui/spinner';
import { cn } from '../../lib/utils';
import { api, type ProjectSummary, type VersionSummary } from '../api';
import { openProject, restoreVersion, saveNow, saveVersion } from '../persistence';
import { getState, setState, toast, useEditor, useProject } from '../store';
import { PanelEmpty } from '../ui/panel';

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** Projects Eric works on; projects/dev/* experiments stay reachable by URL only. */
function useProjectList(): [ProjectSummary[] | null, string | null, () => void] {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    api
      .listProjects()
      .then((list) => {
        setProjects(list.filter((p) => !p.dev).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  return [projects, error, refresh];
}

async function openAndReport(id: string): Promise<boolean> {
  const ok = await openProject(id);
  if (!ok) toast(getState().loadError ?? 'Could not open the project', 'error', 6000);
  return ok;
}

/** Creates a project (optionally a copy of `fromId`) and opens it. */
function NameDialog({ fromId, initial, onClose }: { fromId?: string; initial: string; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const projectName = name.trim();
    if (!projectName) return;
    setBusy(true);
    try {
      if (getState().project) await saveNow();
      const p = await api.createProject(projectName, fromId);
      if (await openAndReport(p.id)) {
        toast(fromId ? `Duplicated as “${p.name}”` : `Created “${p.name}”`, 'success');
        onClose();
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
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || busy} data-testid="create-project">
              {busy && <Spinner data-icon="inline-start" />}
              {fromId ? 'Duplicate' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Project name in the top bar: switch, create, duplicate, versions. */
export function ProjectMenu() {
  const project = useProject();
  const currentKey = useEditor((s) => s.projectKey);
  const [projects, , refresh] = useProjectList();
  const [dialog, setDialog] = useState<'new' | 'duplicate' | null>(null);

  return (
    <>
      <DropdownMenu modal={false} onOpenChange={(open) => open && refresh()}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="max-w-[280px] font-semibold" data-testid="project-menu">
            <span className="truncate">{project.name}</span>
            <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {projects === null && (
            <DropdownMenuItem disabled>
              <Spinner />
            </DropdownMenuItem>
          )}
          {projects?.map((p) => (
            <DropdownMenuItem
              key={p.id}
              disabled={!!p.error}
              title={p.error}
              onSelect={() => p.id !== currentKey && void openAndReport(p.id)}
              data-testid={`project-${p.id}`}
            >
              {p.error && <CircleAlertIcon className="text-destructive" />}
              <span className="truncate">{p.name}</span>
              {p.id === currentKey && <CheckIcon className="ml-auto" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog('new')} data-testid="new-project">
            <PlusIcon /> New project…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('duplicate')} data-testid="duplicate-project">
            <CopyIcon /> Duplicate…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setState({ modal: 'versions' })} data-testid="versions">
            <HistoryIcon /> Versions…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setState({ modal: 'settings' })} data-testid="settings">
            <SettingsIcon /> Project settings…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog && (
        <NameDialog
          fromId={dialog === 'duplicate' ? (currentKey ?? project.id) : undefined}
          initial={dialog === 'duplicate' ? `${project.name} copy` : ''}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

/** Start screen when no project is open. */
export function ProjectBrowser() {
  const [projects, error, refresh] = useProjectList();
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(refresh, [refresh]);

  return (
    <div className="flex flex-col gap-2" data-testid="project-browser">
      <div className="flex flex-col overflow-hidden rounded-lg border bg-card">
        {error && <PanelEmpty className="text-destructive">{error}</PanelEmpty>}
        {projects === null && !error && (
          <PanelEmpty>
            <Spinner className="mx-auto" />
          </PanelEmpty>
        )}
        {projects?.length === 0 && <PanelEmpty>No projects</PanelEmpty>}
        {projects?.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={!!p.error || busy !== null}
            title={p.error}
            onClick={async () => {
              setBusy(p.id);
              await openAndReport(p.id);
              setBusy(null);
            }}
            className={cn(
              'flex h-9 items-center gap-2 border-b px-3 text-left last:border-b-0 hover:bg-muted/50 disabled:opacity-50',
              p.error && 'text-destructive',
            )}
            data-testid={`project-${p.id}`}
          >
            <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
            {busy === p.id ? <Spinner /> : <span className="text-muted-foreground">{when(p.updatedAt)}</span>}
          </button>
        ))}
      </div>
      <Button variant="outline" className="w-fit" onClick={() => setDialog(true)} data-testid="new-project">
        <PlusIcon data-icon="inline-start" /> New project
      </Button>
      {dialog && <NameDialog initial="" onClose={() => setDialog(false)} />}
    </div>
  );
}

export function VersionsDialog() {
  const projectId = useEditor((s) => s.projectKey);
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const close = () => setState({ modal: null });

  const load = useCallback(() => {
    if (!projectId) return;
    api
      .listVersions(projectId)
      .then((v) => setVersions([...v].sort((a, b) => b.createdAt.localeCompare(a.createdAt))))
      .catch((e: Error) => setError(e.message));
  }, [projectId]);
  useEffect(load, [load]);

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md" data-testid="versions-dialog">
        <DialogHeader>
          <DialogTitle>Versions</DialogTitle>
        </DialogHeader>
        <Button
          variant="outline"
          className="w-fit"
          disabled={saving}
          data-testid="save-version"
          onClick={async () => {
            setSaving(true);
            await saveVersion();
            setSaving(false);
            load();
          }}
        >
          {saving && <Spinner data-icon="inline-start" />}
          Save current version
        </Button>
        <div className="-mx-4 max-h-[60vh] overflow-y-auto px-4">
          {error && <PanelEmpty className="text-destructive">{error}</PanelEmpty>}
          {versions === null && !error && (
            <PanelEmpty>
              <Spinner className="mx-auto" />
            </PanelEmpty>
          )}
          {versions?.length === 0 && <PanelEmpty>No versions</PanelEmpty>}
          {versions?.map((v) => (
            <div key={v.path} className="flex h-9 items-center gap-3 border-b last:border-b-0">
              <span className="w-20 font-medium tabular-nums">Version {v.revision}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{when(v.createdAt)}</span>
              <Button size="sm" variant="outline" onClick={() => void restoreVersion(v.path)}>
                Restore
              </Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
