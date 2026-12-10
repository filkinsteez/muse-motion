import { toast as sonner } from 'sonner';
import { FORMAT_IDS } from '../engine/formats';
import { listLocales } from '../engine/locale';
import { safeParseProject, type FormatId, type Project } from '../engine/schema';
import { commitBoundary, getTimeline, sanitizeSelection, update } from './actions';
import { api, ApiError } from './api';
import { getState, setState, toast, useEditor, type Selection } from './store';

const AUTOSAVE_MS = 1500;
const RETRY_MS = 5000;
const LAST_PROJECT_KEY = 'muse.lastProject';
/** Opened when nothing is requested and there's no last-opened real project. */
export const DEFAULT_PROJECT_ID = 'parents-school-pickup';

let timer: number | undefined;
let inflight: Promise<void> | null = null;
let booting = true;

/** Dev experiments ('dev.<stem>') and throwaway test copies: never opened or remembered by default. */
export function isScratchProject(key: string): boolean {
  return key.startsWith('dev.') || /(^|[-_])(test|tests|e2e|tmp|scratch)([-_]|$)/i.test(key);
}

function initialSelection(project: Project): Selection {
  const beat = project.beats.find((b) => b.enabled !== false) ?? project.beats[0];
  let conversationId: string | undefined;
  if (beat?.type === 'scene') conversationId = beat.conversation;
  else if (beat?.type === 'phone') conversationId = beat.screen.find((s) => s.kind === 'thread')?.conversation;
  conversationId ??= project.conversations[0]?.id;
  return { beatId: beat?.id, conversationId, participantId: project.participants[0]?.id };
}

/** Open on something worth seeing: a phone beat shows nothing until the phone has come in. */
function posterFrame(project: Project): number {
  const first = getTimeline(project).beats[0];
  if (first?.beat.type !== 'phone') return 0;
  const settle = first.beat.entrance.startFrame + first.beat.entrance.durationFrames;
  return first.start + Math.min(settle, Math.max(0, first.end - first.start - 1));
}

function setUrlProject(key: string | null): void {
  const url = new URL(window.location.href);
  if (key) url.searchParams.set('project', key);
  else url.searchParams.delete('project');
  window.history.replaceState(null, '', url);
}

/** The ?project= param, else the last-opened real project, else the fixture. */
export function requestedProjectId(): string {
  const fromUrl = new URL(window.location.href).searchParams.get('project');
  if (fromUrl) return fromUrl;
  const last = localStorage.getItem(LAST_PROJECT_KEY);
  return last && !isScratchProject(last) ? last : DEFAULT_PROJECT_ID;
}

/** Opens a project by its API id (e.g. 'parents-school-pickup' or 'dev.<stem>'). */
export async function openProject(key: string, opts?: { forceReload?: boolean }): Promise<boolean> {
  const current = getState();
  // The editor boots again after a hot reload; re-opening the open project must keep its history.
  if (!opts?.forceReload && current.project && current.projectKey === key) {
    booting = false;
    return true;
  }
  if (!opts?.forceReload && current.project) await saveNow();
  setState({ loading: true, loadError: null, playing: false });
  try {
    const [raw, list] = await Promise.all([api.getProject(key), api.listProjects().catch(() => [])]);
    const parsed = safeParseProject(raw);
    if (!parsed.ok) throw new Error(`Project file failed validation: ${parsed.error}`);
    const project = parsed.project;
    const summary = list.find((p) => p.id === key);

    const urlParams = new URL(window.location.href).searchParams;
    const requestedFormat = urlParams.get('format') as FormatId | null;
    const requestedLocale = urlParams.get('locale');
    const requestedBeatId = urlParams.get('beat');

    const baseSel = initialSelection(project);
    const matchedBeat = requestedBeatId ? project.beats.find((b) => b.id === requestedBeatId) : undefined;
    const selection: Selection = matchedBeat ? { ...baseSel, beatId: matchedBeat.id } : baseSel;
    const locales = listLocales(project);
    const locale = requestedLocale && locales.includes(requestedLocale) ? requestedLocale : project.defaultLocale;
    const format = requestedFormat && FORMAT_IDS.includes(requestedFormat) ? requestedFormat : current.format;

    commitBoundary();
    setState({
      project,
      projectKey: key,
      projectPath: summary?.path ?? `projects/${key}.muse.json`,
      loading: false,
      loadError: null,
      past: [],
      future: [],
      editVersion: 0,
      savedVersion: 0,
      saveStatus: 'saved',
      saveError: null,
      lastSavedAt: null,
      selection,
      selectedLineIds: [],
      frame: posterFrame(project),
      playing: false,
      format,
      locale,
      bubbleBoxes: [],
      modal: null,
    });
    setUrlProject(key);
    if (!isScratchProject(key)) localStorage.setItem(LAST_PROJECT_KEY, key);
    else if (localStorage.getItem(LAST_PROJECT_KEY) === key) localStorage.removeItem(LAST_PROJECT_KEY);
    document.title = `${project.name} — Muse chat tool`;
    booting = false;
    return true;
  } catch (e) {
    const missing = e instanceof ApiError && e.status === 404;
    setState({ loading: false, loadError: missing ? `Project "${key}" not found` : (e as Error).message });
    if (localStorage.getItem(LAST_PROJECT_KEY) === key) localStorage.removeItem(LAST_PROJECT_KEY);
    const fallback = missing && booting;
    booting = false;
    return fallback ? openFallback(key) : false;
  }
}

/** At startup, when the requested project is gone, open the fixture (or the newest real project) instead. */
async function openFallback(missing: string): Promise<boolean> {
  const list = await api.listProjects().catch(() => []);
  const real = list.filter((p) => !p.error && !isScratchProject(p.id) && p.id !== missing);
  const target = real.find((p) => p.id === DEFAULT_PROJECT_ID) ?? real[0];
  if (!target || !(await openProject(target.id))) return false;
  toast(`Project “${missing}” no longer exists; opened “${target.name}”.`, 'info', 6000);
  return true;
}

function schedule(ms = AUTOSAVE_MS): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void saveNow(), ms);
}

/** Saves immediately if there are unsaved edits. Resolves true when the file on disk is current. */
export async function saveNow(): Promise<boolean> {
  window.clearTimeout(timer);
  if (inflight) await inflight;
  const s = getState();
  if (!s.project || !s.projectKey) return true;
  if (s.editVersion === s.savedVersion) return s.saveStatus !== 'error';
  const key = s.projectKey;
  const sentVersion = s.editVersion;
  const parsed = safeParseProject(s.project);
  if (!parsed.ok) {
    setState({ saveStatus: 'error', saveError: `Not saved: the project is invalid (${parsed.error})` });
    return false;
  }
  setState({ saveStatus: 'saving' });
  inflight = (async () => {
    try {
      const saved = await api.saveProject(key, parsed.project);
      const cur = getState();
      if (!cur.project || cur.projectKey !== key) return;
      const stillDirty = cur.editVersion !== sentVersion;
      setState({
        project: { ...cur.project, revision: saved.revision, updatedAt: saved.updatedAt },
        savedVersion: sentVersion,
        saveStatus: stillDirty ? 'dirty' : 'saved',
        saveError: null,
        lastSavedAt: Date.now(),
      });
      if (stillDirty) schedule();
    } catch (e) {
      const message = (e as Error).message;
      const status = e instanceof ApiError ? e.status : 0;
      // 403 (read-only template), 404 (deleted), and 409 (revision/id conflict) won't succeed on retry.
      const final = status === 403 || status === 404 || status === 409;
      if (status === 409 && getState().saveError !== message) {
        sonner.error('Project changed elsewhere', {
          description: message,
          action: { label: 'Reload latest', onClick: () => void openProject(key, { forceReload: true }) },
          duration: 12000,
        });
      } else if (status === 403 && getState().saveError !== message) {
        toast('Read-only template — use Project → Duplicate to save your own copy.', 'info', 8000);
      } else if (final && getState().saveError !== message) {
        toast(`Not saved: ${message}`, 'error', 8000);
      }
      setState({ saveStatus: 'error', saveError: message });
      if (!final) schedule(RETRY_MS);
    } finally {
      inflight = null;
    }
  })();
  await inflight;
  return getState().saveStatus === 'saved';
}

export function installAutosave(): () => void {
  const unsub = useEditor.subscribe((s, prev) => {
    if (s.editVersion !== prev.editVersion && s.project && s.editVersion !== s.savedVersion) schedule();
  });
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    const s = getState();
    if (s.project && s.projectKey && s.editVersion !== s.savedVersion) {
      // best effort; keepalive lets the request outlive the page
      const parsed = safeParseProject(s.project);
      if (parsed.ok) void api.saveProject(s.projectKey, parsed.project, { keepalive: true }).catch(() => undefined);
      e.preventDefault();
    }
  };
  window.addEventListener('beforeunload', onBeforeUnload);
  return () => {
    unsub();
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.clearTimeout(timer);
  };
}

/** Key-sorted JSON, so two copies of a project compare equal whatever order their keys were written in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

function settled(): boolean {
  const s = getState();
  return !!s.project && !!s.projectKey && !inflight && s.saveStatus === 'saved' && s.editVersion === s.savedVersion;
}

let syncing = false;

/**
 * Picks up changes written to the project file from outside this tab (scripts, agents, another window). Only runs
 * when nothing here is unsaved, so it never overwrites an edit; scripts that write the file directly don't bump
 * `revision`, so the content is compared rather than the revision.
 */
async function syncFromDisk(): Promise<void> {
  if (syncing || !settled()) return;
  const { projectKey: key, editVersion } = getState();
  if (!key) return;
  syncing = true;
  try {
    const parsed = safeParseProject(await api.getProject(key));
    const cur = getState();
    if (!parsed.ok || !cur.project || cur.projectKey !== key || cur.editVersion !== editVersion || !settled()) return;
    const mine = safeParseProject(cur.project);
    if (mine.ok && canonical(mine.project) === canonical(parsed.project)) return;
    const project = parsed.project;
    const last = Math.max(0, getTimeline(project).durationFrames - 1);
    const stillSelected =
      (cur.selection.deviceOverlayId && (project.deviceOverlays ?? []).some((o) => o.id === cur.selection.deviceOverlayId)) ||
      project.beats.some((b) => b.id === cur.selection.beatId);
    const nextSel = stillSelected ? sanitizeSelection(cur.selection, project) : initialSelection(project);
    commitBoundary();
    setState({
      project,
      past: [],
      future: [],
      selection: nextSel,
      selectedLineIds: nextSel.selectedLineIds ?? [],
      frame: Math.min(cur.frame, last),
      locale: listLocales(project).includes(cur.locale) ? cur.locale : project.defaultLocale,
      bubbleBoxes: [],
    });
    document.title = `${project.name} — Muse chat tool`;
  } catch {
    // offline or the API is restarting: the next focus tries again
  } finally {
    syncing = false;
  }
}

export function installDiskSync(): () => void {
  const onFocus = () => void syncFromDisk();
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncFromDisk();
  };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisible);
  };
}

export async function saveVersion(): Promise<void> {
  const key = getState().projectKey;
  if (!key) return;
  if (!(await saveNow())) {
    toast('Save failed; version not created', 'error');
    return;
  }
  try {
    const v = await api.saveVersion(key);
    toast(`Saved version r${v.revision}`, 'success');
  } catch (e) {
    toast(`Couldn't save version: ${(e as Error).message}`, 'error', 6000);
  }
}

/** Replace the open project's content with a saved version (undoable). */
export async function restoreVersion(path: string): Promise<void> {
  const s = getState();
  if (!s.project) return;
  try {
    const fetchUrl = path.startsWith('/') ? path : '/' + encodeURI(path);
    const res = await fetch(fetchUrl, { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const parsed = safeParseProject(await res.json());
    if (!parsed.ok) throw new Error(parsed.error);
    const keep = { id: s.project.id, revision: s.project.revision, createdAt: s.project.createdAt, updatedAt: s.project.updatedAt };
    commitBoundary();
    update((draft) => {
      for (const k of Object.keys(draft)) delete (draft as unknown as Record<string, unknown>)[k];
      Object.assign(draft, structuredClone(parsed.project), keep);
    });
    setState({ modal: null });
    toast(`Restored r${parsed.project.revision}. Undo with ⌘Z.`, 'success', 5000);
  } catch (e) {
    toast(`Couldn't restore: ${(e as Error).message}`, 'error', 6000);
  }
}
