import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RenderJobSpec, RenderProgress } from '../../src/engine/contracts';
import { createApp } from '../routes/index';
import type { RunRenderFn } from '../routes/render';
import { jsonInit, makeTempRoot, removeTempRoot } from './helpers';

vi.mock('../render/renderJob', () => ({ runRenderJob: vi.fn() }));

const spec: RenderJobSpec = {
  projectPath: 'projects/demo.muse.json',
  formats: ['9x16'],
  layers: ['combined'],
  locales: ['en-US'],
  outputs: { pngSequence: false, prores: false, mp4: true },
};

/** A fake renderer whose jobs stay in 'capturing' until released. */
function gatedRenderer() {
  const gates: { release: () => void; fail: (err: Error) => void; spec: RenderJobSpec }[] = [];
  const run = vi.fn<RunRenderFn>(async (jobSpec, onProgress, opts) => {
    onProgress({ jobId: 'from-renderer', phase: 'capturing', frame: 1, totalFrames: 2 });
    await new Promise<void>((release, fail) => gates.push({ release, fail, spec: jobSpec }));
    onProgress({ jobId: 'from-renderer', phase: 'done', message: 'Rendered 1 output' });
    const outputDir = `exports/demo/${opts?.jobId}`;
    return { jobId: opts?.jobId ?? '', outputDir, outputs: [`${outputDir}/demo.mp4`], manifests: [`${outputDir}/manifest.json`] };
  });
  return { run, gates };
}

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 10));
  }
}

function parseSse(text: string): { event: string; data: RenderProgress }[] {
  return text
    .split('\n\n')
    .filter((block) => block.includes('data:'))
    .map((block) => {
      const lines = block.split('\n');
      const event = lines.find((l) => l.startsWith('event:'))?.slice(6).trim() ?? '';
      const data = lines.filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      return { event, data: JSON.parse(data) as RenderProgress };
    });
}

describe('render job routes', () => {
  let root: string;

  beforeEach(async () => {
    root = await makeTempRoot();
    await mkdir(path.join(root, 'projects'), { recursive: true });
    await writeFile(path.join(root, 'projects/demo.muse.json'), '{}');
  });

  afterEach(async () => {
    await removeTempRoot(root);
  });

  it('runs one job at a time, reports status, and streams progress until done', async () => {
    const renderer = gatedRenderer();
    const app = createApp({ repoRoot: root, runRender: renderer.run });

    const first = await app.request('/api/render', jsonInit('POST', spec));
    expect(first.status).toBe(202);
    const { jobId: a } = await first.json();
    const { jobId: b } = await (await app.request('/api/render', jsonInit('POST', { ...spec, formats: ['16x9'] }))).json();
    expect(a).not.toBe(b);

    await waitFor(() => renderer.gates.length === 1);
    expect(renderer.run).toHaveBeenCalledTimes(1);
    expect(renderer.run.mock.calls[0][2]).toMatchObject({ jobId: a });

    const statusA = await (await app.request(`/api/render/${a}`)).json();
    expect(statusA).toEqual({ progress: { jobId: a, phase: 'capturing', frame: 1, totalFrames: 2 } });
    const statusB = await (await app.request(`/api/render/${b}`)).json();
    expect(statusB.progress).toMatchObject({ jobId: b, phase: 'queued' });

    const events = await app.request(`/api/render/${a}/events`);
    expect(events.headers.get('content-type')).toContain('text/event-stream');
    const streamed = events.text();
    renderer.gates[0].release();
    const messages = parseSse(await streamed);
    expect(messages.every((m) => m.event === 'progress')).toBe(true);
    expect(messages[0].data).toMatchObject({ jobId: a, phase: 'capturing' });
    expect(messages.at(-1)?.data).toEqual({
      jobId: a,
      phase: 'done',
      message: 'Rendered 1 output',
      outputs: [`exports/demo/${a}/demo.mp4`],
    });

    const doneA = await (await app.request(`/api/render/${a}`)).json();
    expect(doneA.progress.phase).toBe('done');
    expect(doneA.result).toEqual({
      jobId: a,
      outputDir: `exports/demo/${a}`,
      outputs: [`exports/demo/${a}/demo.mp4`],
      manifests: [`exports/demo/${a}/manifest.json`],
    });

    await waitFor(() => renderer.gates.length === 2);
    expect(renderer.gates[1].spec.formats).toEqual(['16x9']);
    renderer.gates[1].release();
    await waitFor(async () => (await (await app.request(`/api/render/${b}`)).json()).progress.phase === 'done');

    // A finished job's stream replays the final state and closes.
    const replay = parseSse(await (await app.request(`/api/render/${a}/events`)).text());
    expect(replay).toHaveLength(1);
    expect(replay[0].data.phase).toBe('done');

    const list = await (await app.request('/api/render')).json();
    expect(list.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([b, a]);
  });

  it('reports renderer failures as an error phase and moves on', async () => {
    const renderer = gatedRenderer();
    const app = createApp({ repoRoot: root, runRender: renderer.run });
    const { jobId } = await (await app.request('/api/render', jsonInit('POST', spec))).json();
    await waitFor(() => renderer.gates.length === 1);
    const streamed = Promise.resolve(app.request(`/api/render/${jobId}/events`)).then((r) => r.text());
    renderer.gates[0].fail(new Error('ffmpeg exploded'));
    const messages = parseSse(await streamed);
    expect(messages.at(-1)?.data).toMatchObject({ jobId, phase: 'error', message: 'ffmpeg exploded' });
    const status = await (await app.request(`/api/render/${jobId}`)).json();
    expect(status.progress.phase).toBe('error');
    expect(status.result).toBeUndefined();
  });

  it('cancels queued and running jobs', async () => {
    const renderer = gatedRenderer();
    const app = createApp({ repoRoot: root, runRender: renderer.run });
    const { jobId: running } = await (await app.request('/api/render', jsonInit('POST', spec))).json();
    const { jobId: queued } = await (await app.request('/api/render', jsonInit('POST', spec))).json();
    await waitFor(() => renderer.gates.length === 1);

    expect((await app.request(`/api/render/${queued}`, { method: 'DELETE' })).status).toBe(200);
    expect((await (await app.request(`/api/render/${queued}`)).json()).progress).toMatchObject({ phase: 'error', message: 'Cancelled' });

    expect((await app.request(`/api/render/${running}`, { method: 'DELETE' })).status).toBe(200);
    const signal = renderer.run.mock.calls[0][2]?.signal;
    expect(signal?.aborted).toBe(true);
    renderer.gates[0].fail(new Error('aborted'));
    await waitFor(async () => (await (await app.request(`/api/render/${running}`)).json()).progress.message === 'Cancelled');
    expect((await app.request(`/api/render/${running}`, { method: 'DELETE' })).status).toBe(409);
    expect(renderer.run).toHaveBeenCalledTimes(1);
  });

  it('validates specs and keeps paths inside the repo', async () => {
    const renderer = gatedRenderer();
    const app = createApp({ repoRoot: root, runRender: renderer.run });
    const post = (body: unknown) => app.request('/api/render', jsonInit('POST', body));

    const badFormat = await post({ ...spec, formats: ['1x1'] });
    expect(badFormat.status).toBe(400);
    expect((await badFormat.json()).error).toMatch(/formats/);
    expect((await post({ ...spec, layers: [] })).status).toBe(400);
    expect((await post({ ...spec, frameRange: [10, 5] })).status).toBe(400);
    expect((await post({ ...spec, projectPath: '../outside.muse.json' })).status).toBe(403);
    expect((await post({ ...spec, projectPath: '/etc/hosts' })).status).toBe(403);
    expect((await post({ ...spec, outDir: '/tmp/elsewhere' })).status).toBe(403);
    expect((await post({ ...spec, projectPath: 'projects/missing.muse.json' })).status).toBe(404);
    expect((await app.request('/api/render/nope')).status).toBe(404);
    expect((await app.request('/api/render/nope/events')).status).toBe(404);
    expect(renderer.run).not.toHaveBeenCalled();

    const absolute = await post({ ...spec, projectPath: path.join(root, 'projects/demo.muse.json'), outDir: 'exports/custom' });
    expect(absolute.status).toBe(202);
    await waitFor(() => renderer.gates.length === 1);
    expect(renderer.gates[0].spec).toMatchObject({ projectPath: 'projects/demo.muse.json', outDir: 'exports/custom' });
    renderer.gates[0].release();
  });
});
