import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HTTPException } from 'hono/http-exception';
import { createEmptyProject } from '../src/engine/defaults.js';
import { safeParseProject, type Project } from '../src/engine/schema.js';

export const PROJECT_EXT = '.muse.json';
const PROJECTS_DIR = 'projects';
const DEV_DIR = 'projects/dev';
const VERSIONS_DIR = 'projects/versions';
// Dev projects (projects/dev/<stem>.muse.json) are addressed as `dev.<stem>`; the dot can't occur in a stem.
const DEV_ID_PREFIX = 'dev.';
const STEM_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const VERSION_FILE_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-(\d{3}))?Z-r(\d+)\.muse\.json$/;

export interface ProjectSummary {
  id: string;
  name: string;
  path: string;
  revision: number;
  updatedAt: string;
  dev?: boolean;
  archived?: boolean;
  error?: string;
}

export interface VersionSummary {
  path: string;
  revision: number;
  createdAt: string;
}

interface ProjectLocation {
  abs: string;
  rel: string;
  dev: boolean;
  stem: string;
}

export function resolveRepoRoot(): string {
  const fromEnv = process.env.MUSE_REPO_ROOT?.trim();
  if (fromEnv) return path.resolve(fromEnv);
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isErrnoCode(err: unknown, code: string): boolean {
  return typeof err === 'object' && err !== null && (err as NodeJS.ErrnoException).code === code;
}

export function slugify(input: string, maxLength = 60): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

function tempPathFor(absPath: string): string {
  return `${absPath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
}

export async function writeFileAtomic(absPath: string, data: string | Uint8Array): Promise<void> {
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  const tmp = tempPathFor(absPath);
  try {
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, absPath);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

/** Atomic create-if-absent: returns false when `absPath` already exists. */
async function writeFileExclusive(absPath: string, data: string): Promise<boolean> {
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  const tmp = tempPathFor(absPath);
  await fs.writeFile(tmp, data);
  try {
    await fs.link(tmp, absPath);
    return true;
  } catch (err) {
    if (isErrnoCode(err, 'EEXIST')) return false;
    throw err;
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

const locks = new Map<string, Promise<unknown>>();

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(key, tail);
  try {
    return await run;
  } finally {
    if (locks.get(key) === tail) locks.delete(key);
  }
}

function locateProject(root: string, id: string): ProjectLocation {
  const dev = id.startsWith(DEV_ID_PREFIX);
  const stem = dev ? id.slice(DEV_ID_PREFIX.length) : id;
  if (!STEM_RE.test(stem)) {
    throw new HTTPException(400, { message: `Invalid project id "${id}": use letters, digits, "-" or "_"` });
  }
  const rel = `${dev ? DEV_DIR : PROJECTS_DIR}/${stem}${PROJECT_EXT}`;
  return { abs: path.join(root, rel), rel, dev, stem };
}

function serializeProject(project: Project): string {
  return `${JSON.stringify(project, null, 2)}\n`;
}

function validateProject(raw: unknown, status: 400 | 422, context: string): Project {
  const parsed = safeParseProject(raw);
  if (!parsed.ok) throw new HTTPException(status, { message: `${context}: ${parsed.error}` });
  return parsed.project;
}

async function readFileOr404(abs: string, what: string): Promise<Buffer> {
  try {
    return await fs.readFile(abs);
  } catch (err) {
    if (isErrnoCode(err, 'ENOENT')) throw new HTTPException(404, { message: `${what} not found` });
    throw err;
  }
}

function readRevision(raw: unknown): number {
  const revision = (raw as { revision?: unknown } | null)?.revision;
  return typeof revision === 'number' && Number.isInteger(revision) && revision >= 0 ? revision : 0;
}

async function summarizeFile(root: string, rel: string, id: string, dev: boolean): Promise<ProjectSummary | undefined> {
  const abs = path.join(root, rel);
  const base = { id, path: rel, ...(dev ? { dev: true } : {}) };
  const stat = await fs.stat(abs).catch((err: unknown) => {
    if (isErrnoCode(err, 'ENOENT')) return undefined;
    throw err;
  });
  if (!stat) return undefined;
  try {
    const raw = JSON.parse(await fs.readFile(abs, 'utf8')) as Partial<Project>;
    return {
      ...base,
      name: typeof raw.name === 'string' && raw.name ? raw.name : id,
      ...(raw.archived === true ? { archived: true } : {}),
      revision: readRevision(raw),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : stat.mtime.toISOString(),
    };
  } catch (err) {
    return { ...base, name: id, revision: 0, updatedAt: stat.mtime.toISOString(), error: `Unreadable project file: ${errorMessage(err)}` };
  }
}

async function summarizeDir(root: string, relDir: string, dev: boolean): Promise<ProjectSummary[]> {
  let names: string[];
  try {
    const entries = await fs.readdir(path.join(root, relDir), { withFileTypes: true });
    names = entries.filter((e) => (e.isFile() || e.isSymbolicLink()) && e.name.endsWith(PROJECT_EXT)).map((e) => e.name);
  } catch (err) {
    if (isErrnoCode(err, 'ENOENT')) return [];
    throw err;
  }
  const summaries: ProjectSummary[] = [];
  for (const name of names) {
    const stem = name.slice(0, -PROJECT_EXT.length);
    if (!STEM_RE.test(stem)) continue;
    const id = dev ? `${DEV_ID_PREFIX}${stem}` : stem;
    const summary = await summarizeFile(root, `${relDir}/${name}`, id, dev);
    if (summary) summaries.push(summary);
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

/** Top-level projects first, then projects/dev entries (flagged `dev`). projects/versions is never listed. */
export async function listProjects(root: string): Promise<ProjectSummary[]> {
  return [...(await summarizeDir(root, PROJECTS_DIR, false)), ...(await summarizeDir(root, DEV_DIR, true))];
}

export async function readProject(root: string, id: string): Promise<Project> {
  const loc = locateProject(root, id);
  const bytes = await readFileOr404(loc.abs, `Project "${id}"`);
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new HTTPException(422, { message: `Project "${id}" is not valid JSON: ${errorMessage(err)}` });
  }
  const project = validateProject(raw, 422, `Project "${id}" failed validation`);
  // A dev project is its file: projects/dev/<stem>.muse.json has id <stem>, whatever the copy inside says.
  return loc.dev ? { ...project, id: loc.stem } : project;
}

/**
 * PUT semantics: validates, bumps the revision past both the body's and the file's, stamps updatedAt.
 * The body must be the project that lives in the target file (409 otherwise), and the file must exist
 * (404), so a stale or confused tab can't overwrite another project or resurrect a deleted one.
 */
export async function writeProject(root: string, id: string, body: unknown): Promise<Project> {
  const loc = locateProject(root, id);
  const parsed = validateProject(body, 400, 'Invalid project');
  const accepted = loc.dev ? [loc.stem, `${DEV_ID_PREFIX}${loc.stem}`] : [loc.stem];
  if (!accepted.includes(parsed.id)) {
    throw new HTTPException(409, {
      message: `Refusing to save project "${parsed.id}" into ${loc.rel}, which belongs to project "${loc.stem}". Reopen the project you meant to edit.`,
    });
  }
  const project: Project = { ...parsed, id: loc.stem };
  return withLock(loc.abs, async () => {
    let currentRevision = 0;
    try {
      currentRevision = readRevision(JSON.parse(await fs.readFile(loc.abs, 'utf8')));
    } catch (err) {
      if (isErrnoCode(err, 'ENOENT')) {
        throw new HTTPException(404, { message: `Project "${id}" not found: ${loc.rel} doesn't exist (create projects with POST /api/projects)` });
      }
      if (!(err instanceof SyntaxError)) throw err;
    }
    const next: Project = {
      ...project,
      revision: Math.max(project.revision, currentRevision) + 1,
      updatedAt: new Date().toISOString(),
    };
    await writeFileAtomic(loc.abs, serializeProject(next));
    return next;
  });
}

export async function createProject(root: string, input: { name?: unknown; fromId?: unknown }): Promise<Project> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new HTTPException(400, { message: '"name" is required' });
  if (input.fromId !== undefined && typeof input.fromId !== 'string') {
    throw new HTTPException(400, { message: '"fromId" must be a project id string' });
  }
  const base = input.fromId === undefined ? createEmptyProject(name) : structuredClone(await readProject(root, input.fromId));
  delete base.archived;
  const now = new Date().toISOString();
  const slug = slugify(name) || 'project';
  for (let n = 1; n <= 999; n++) {
    const id = n === 1 ? slug : `${slug}-${n}`;
    const project = validateProject({ ...base, id, name, revision: 1, createdAt: now, updatedAt: now }, 400, 'Invalid project');
    if (await writeFileExclusive(path.join(root, PROJECTS_DIR, `${id}${PROJECT_EXT}`), serializeProject(project))) {
      return project;
    }
  }
  throw new HTTPException(409, { message: `Could not find a free id for "${name}"` });
}

function versionsDirRel(id: string): string {
  return `${VERSIONS_DIR}/${id}`;
}

export async function listVersions(root: string, id: string): Promise<VersionSummary[]> {
  locateProject(root, id);
  const dirRel = versionsDirRel(id);
  let names: string[];
  try {
    names = await fs.readdir(path.join(root, dirRel));
  } catch (err) {
    if (isErrnoCode(err, 'ENOENT')) return [];
    throw err;
  }
  const versions: VersionSummary[] = [];
  for (const name of names) {
    const m = VERSION_FILE_RE.exec(name);
    if (!m) continue;
    const [, date, hh, mm, ss, ms, rev] = m;
    versions.push({ path: `${dirRel}/${name}`, revision: Number(rev), createdAt: `${date}T${hh}:${mm}:${ss}.${ms ?? '000'}Z` });
  }
  return versions.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.revision - a.revision);
}

/** Snapshots the saved file byte-for-byte; re-snapshotting an unchanged revision returns the existing copy. */
export async function snapshotVersion(root: string, id: string): Promise<{ path: string; revision: number }> {
  const loc = locateProject(root, id);
  return withLock(loc.abs, async () => {
    const bytes = await readFileOr404(loc.abs, `Project "${id}"`);
    let revision = 0;
    try {
      revision = readRevision(JSON.parse(bytes.toString('utf8')));
    } catch {
      // Unparseable files are still worth backing up; they snapshot as r0.
    }
    for (const existing of await listVersions(root, id)) {
      if (existing.revision !== revision) continue;
      const prior = await fs.readFile(path.join(root, existing.path)).catch(() => undefined);
      if (prior?.equals(bytes)) return { path: existing.path, revision };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rel = `${versionsDirRel(id)}/${stamp}-r${revision}${PROJECT_EXT}`;
    await writeFileAtomic(path.join(root, rel), bytes);
    return { path: rel, revision };
  });
}
