import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { probeMedia } from '../server/media/ffmpeg.js';
import { sha256File } from '../server/media/probe.js';
import { writeFileAtomic } from '../server/projects.js';
import type { RenderManifest } from '../server/render/manifest.js';
import { outputName, REPO_ROOT } from '../server/render/paths.js';
import type { RenderJobStatusResponse } from '../src/editor/api.js';
import { parseProject, type FormatId, type Project } from '../src/engine/schema.js';
import { VIDEO_LOCALES, type VideoLocale } from '../src/engine/videoCopy.js';
import { DriveDelivery, driveId, languageFolders } from './drive.js';
import { resolveProjectArgs } from './glob.js';
import { localizeProject } from './localize.js';

interface Item {
  id: string;
  locale: VideoLocale;
  format: FormatId;
  name: string;
  revision: number;
  sourceHash: string;
  jobId?: string;
  error?: string;
  videoHash?: string;
  driveUrl?: string;
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    batch: { type: 'string' },
    formats: { type: 'string' },
    locales: { type: 'string' },
    'drive-folder': { type: 'string' },
    'submit-only': { type: 'boolean' },
    'dry-run': { type: 'boolean' },
  },
});
const studio = new URL(process.env.MUSE_STUDIO_URL || 'http://127.0.0.1:8787');
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

async function request(route: string, body?: unknown): Promise<Response> {
  const headers = new Headers();
  if (body) headers.set('Content-Type', 'application/json');
  if (process.env.MUSE_STUDIO_TOKEN && process.env.MUSE_STUDIO_URL) {
    if (studio.protocol !== 'https:') throw new Error('Use HTTPS for authenticated Studio requests.');
    headers.set('Authorization', 'Bearer ' + process.env.MUSE_STUDIO_TOKEN);
  }
  const response = await fetch(new URL('/api/' + route, studio), {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok && response.status !== 404) throw new Error(`Studio ${route}: HTTP ${response.status}`);
  return response;
}

async function plan(files: string[]) {
  const locales = values.locales?.split(',') ?? VIDEO_LOCALES;
  const items: Item[] = [];
  const sources = new Map<string, Project>();
  for (const file of files) {
    const project = parseProject(JSON.parse(await fs.readFile(file, 'utf8')));
    if (!/^[a-zA-Z0-9_-]+$/.test(project.id) || sources.has(project.id)) throw new Error(`Invalid or duplicate id: ${project.id}`);
    const sourceHash = hash(JSON.stringify(project, null, 2));
    sources.set(project.id, project);
    for (const tag of new Set(locales)) {
      const locale = VIDEO_LOCALES.find(code => code === tag);
      if (!locale) throw new Error(`Unknown target: ${tag}. Choose from ${VIDEO_LOCALES.join(', ')}.`);
      const before = JSON.stringify(project.locales[locale]);
      const missing = localizeProject(project, locale);
      if (missing.length) throw new Error(missing.join('\n'));
      if (before !== JSON.stringify(project.locales[locale])) throw new Error(`Run npm run localize -- "${file}" --write first.`);
      for (const requested of new Set(values.formats?.split(',') ?? project.formats)) {
        const format = project.formats.find(f => f === requested);
        if (!format) throw new Error(`${project.id} has no ${requested} layout.`);
        const name = outputName(project.id, 'combined', format, project.fps, locale);
        items.push({ id: project.id, revision: project.revision, sourceHash, name, locale, format });
      }
    }
  }
  return { items, sources };
}

async function collect(item: Item, folder: string, cloud: boolean) {
  const dir = path.join(folder, item.name);
  const mp4 = item.name + '.mp4';
  async function read(name: string) {
    if (!cloud) return fs.readFile(path.join(dir, name));
    const response = await request(`render/${item.jobId}/download/${encodeURIComponent(name)}`);
    if (!response.ok) throw new Error(`Missing artifact ${name}`);
    return Buffer.from(await response.arrayBuffer());
  }
  const json = await read('manifest.json');
  const m: RenderManifest = JSON.parse(json.toString());
  if (m.jobId !== item.jobId || m.name !== item.name || m.layer !== 'combined' || m.locale !== item.locale ||
      m.format.id !== item.format || m.project.id !== item.id || m.project.revision !== item.revision ||
      (!cloud && m.project.sha256 !== item.sourceHash) || m.outputs.mp4 !== mp4 ||
      m.startFrame !== 0 || m.frameCount !== m.timelineDurationFrames || m.beatSelection || m.placeholders.any ||
      m.warnings.some(w => w.code === 'locale-missing-text' || w.code === 'missing-asset')) {
    throw new Error(`Incomplete or mismatched export for ${item.name}. Check its manifest.`);
  }
  const file = path.join(dir, mp4);
  if (cloud) {
    await writeFileAtomic(file, await read(mp4));
    await writeFileAtomic(path.join(dir, 'manifest.json'), json);
  }
  const media = await probeMedia(file);
  if (media.codec !== 'h264' || media.frameCount !== m.frameCount || media.fps !== m.fps ||
      media.width !== m.format.width || media.height !== m.format.height) {
    throw new Error(`Encoded video does not match its manifest: ${mp4}`);
  }
  item.videoHash = await sha256File(file);
  delete item.error;
}

async function run(folder: string, items: Item[], sources: Map<string, Project>) {
  const stateFile = path.join(folder, 'batch.json');
  const identity = hash(JSON.stringify([studio.origin, items]));
  const existing = await fs.readFile(stateFile, 'utf8').catch(err => {
    if (err.code !== 'ENOENT') throw err;
    return '';
  });
  if (existing) {
    const saved = JSON.parse(existing);
    if (saved.identity !== identity) throw new Error('Batch inputs changed. Choose a new --batch name for the revised cuts.');
    items = saved.items;
  }
  const save = () => writeFileAtomic(stateFile, JSON.stringify({ identity, items }, null, 2) + '\n');
  const session = await (await request('session')).json();
  const cloud = session.mode === 'cloud';
  if (!cloud && session.mode !== 'fs') throw new Error('Expected a Muse Studio endpoint.');
  for (const [id, source] of sources) {
    if (cloud) {
      const remote = await request('projects/' + id);
      if (!remote.ok || !isDeepStrictEqual(parseProject(await remote.json()), source)) {
        throw new Error(`Sync ${id} and its media to the hosted Studio before cloud rendering.`);
      }
    } else {
      await writeFileAtomic(path.join(folder, 'sources', id + '.muse.json'), JSON.stringify(source, null, 2));
    }
  }
  await save();
  for (const item of items) {
    if (item.videoHash) {
      const file = path.join(folder, item.name, item.name + '.mp4');
      if (await sha256File(file).catch(() => null) === item.videoHash) continue;
      delete item.videoHash;
      delete item.driveUrl;
      if (!cloud) delete item.jobId;
    }
    // A local queue restart loses job ids. Completed renders still have a verifiable manifest.
    if (!cloud && item.jobId) {
      const saved = await fs.readFile(path.join(folder, item.name, 'manifest.json'), 'utf8').catch(() => null);
      if (saved && JSON.parse(saved).jobId === item.jobId) {
        await collect(item, folder, false);
        await save();
        continue;
      }
    }
    if (item.jobId && !(await request('render/' + item.jobId)).ok) delete item.jobId;
    if (item.jobId) continue;
    const response = await request('render', {
      projectPath: cloud ? `projects/${item.id}.muse.json` : path.relative(REPO_ROOT, path.join(folder, 'sources', item.id + '.muse.json')),
      formats: [item.format], locales: [item.locale], layers: ['combined'],
      outputs: { mp4: true, prores: false, pngSequence: false },
      ...(!cloud && { outDir: path.relative(REPO_ROOT, folder) }),
    });
    if (!response.ok) throw new Error(`Cannot queue ${item.name}`);
    item.jobId = (await response.json()).jobId;
    if (!item.jobId) throw new Error('Studio did not return a job id.');
    delete item.error;
    await save();
    console.log(`Queued ${item.name} (${item.jobId})`);
  }
  if (values['submit-only']) return;
  for (const item of items) {
    while (!item.videoHash) {
      const response = await request('render/' + item.jobId);
      if (!response.ok) throw new Error('Studio restarted. Rerun this batch to resume.');
      const result: RenderJobStatusResponse = await response.json();
      const phase = result.status ?? result.progress.phase;
      if (phase === 'error' || phase === 'cancelled') {
        item.error = result.progress.message || phase;
        delete item.jobId;
      } else if (phase === 'done' && result.result) {
        // Keep the completed job id if a download fails. Resume can fetch the artifact again.
        await collect(item, folder, cloud);
        console.log('Verified ' + item.name);
      } else {
        await delay(4000);
        continue;
      }
      await save();
      break;
    }
  }
  const failures = items.filter(item => !item.videoHash);
  if (failures.length) throw new Error(failures.map(item => item.name + ': ' + item.error).join('\n'));
  const parent = values['drive-folder'];
  if (!parent) return;
  const drive = new DriveDelivery(driveId(parent));
  for (const item of items) {
    const file = path.join(folder, item.name, item.name + '.mp4');
    const digest = await sha256File(file);
    if (digest !== item.videoHash) throw new Error(`Video changed during delivery: ${file}`);
    item.driveUrl = await drive.upload(item.locale, file, digest, (await fs.stat(file)).size);
    await save();
    console.log(item.driveUrl);
  }
}

async function main() {
  if (!positionals.length || !values.batch || !/^[\w-]+$/.test(values.batch)) {
    throw new Error('Usage: npm run videos -- <projects> --batch <name> [--formats 16x9] [--locales de-DE,ja-JP] [--drive-folder ID] [--dry-run | --submit-only]');
  }
  if (values['drive-folder']) driveId(values['drive-folder']);
  const { items, sources } = await plan(await resolveProjectArgs(positionals, process.cwd()));
  const folder = path.join(REPO_ROOT, 'exports', 'batches', values.batch);
  console.log(`${items.length} videos in ${folder}`);
  if (values['dry-run']) {
    for (const item of items) console.log(languageFolders[item.locale] + '/' + item.name + '.mp4');
    return;
  }
  await fs.mkdir(folder, { recursive: true });
  const lock = path.join(folder, '.lock');
  try {
    await fs.writeFile(lock, String(process.pid), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const pid = Number(await fs.readFile(lock, 'utf8'));
    try {
      process.kill(pid, 0);
      throw new Error(`Batch already running (PID ${pid}).`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ESRCH') throw err;
    }
    await fs.unlink(lock);
    await fs.writeFile(lock, String(process.pid), { flag: 'wx' });
  }
  try {
    await run(folder, items, sources);
  } finally {
    await fs.unlink(lock);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
