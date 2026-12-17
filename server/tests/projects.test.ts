import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../src/engine/schema';
import { createApp } from '../routes/index';
import { jsonInit, makeTempRoot, removeTempRoot, renderNotExpected } from './helpers';

vi.mock('../render/renderJob', () => ({ runRenderJob: vi.fn() }));

describe('projects API', () => {
  let root: string;
  let app: ReturnType<typeof createApp>;

  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, jsonInit(method, body));
    return { status: res.status, body: await res.json() };
  };
  const readProjectFile = async (rel: string) => readFile(path.join(root, rel), 'utf8');

  beforeEach(async () => {
    root = await makeTempRoot();
    app = createApp({ repoRoot: root, runRender: renderNotExpected });
  });

  afterEach(async () => {
    await removeTempRoot(root);
  });

  it('creates projects with unique slugs and writes 2-space JSON', async () => {
    const first = await call('POST', '/api/projects', { name: 'School Pickup Test' });
    expect(first.status).toBe(201);
    const project = first.body as Project;
    expect(project).toMatchObject({ id: 'school-pickup-test', name: 'School Pickup Test', revision: 1, schemaVersion: 1 });
    expect(await readProjectFile('projects/school-pickup-test.muse.json')).toBe(`${JSON.stringify(project, null, 2)}\n`);

    const second = await call('POST', '/api/projects', { name: 'School Pickup Test' });
    expect(second.body.id).toBe('school-pickup-test-2');

    expect((await call('POST', '/api/projects', { name: '   ' })).status).toBe(400);
  });

  it('lists, reads, and updates with revision bumps', async () => {
    const created = (await call('POST', '/api/projects', { name: 'Alpha' })).body as Project;

    const list = await call('GET', '/api/projects');
    expect(list.body.projects).toEqual([
      { id: 'alpha', name: 'Alpha', path: 'projects/alpha.muse.json', revision: 1, updatedAt: created.updatedAt },
    ]);

    const read = await call('GET', '/api/projects/alpha');
    expect(read.body).toEqual(created);

    const put = await call('PUT', '/api/projects/alpha', { ...created, name: 'Alpha renamed' });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ id: 'alpha', name: 'Alpha renamed', revision: 2 });
    expect(Date.parse(put.body.updatedAt)).toBeGreaterThanOrEqual(Date.parse(created.updatedAt));
    expect(JSON.parse(await readProjectFile('projects/alpha.muse.json'))).toEqual(put.body);

    // A stale body still lands above the revision on disk.
    const stale = await call('PUT', '/api/projects/alpha', { ...created, name: 'From stale tab' });
    expect(stale.body.revision).toBe(3);

    const leftovers = (await readdir(path.join(root, 'projects'))).filter((n) => n.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });

  it('rejects invalid bodies, mismatched ids, and unsafe ids', async () => {
    const created = (await call('POST', '/api/projects', { name: 'Beta' })).body as Project;

    const invalid = await call('PUT', '/api/projects/beta', { ...created, fps: 23 });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toMatch(/Invalid project/);

    const mismatch = await call('PUT', '/api/projects/beta', { ...created, id: 'other' });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error).toMatch(/Refusing to save project "other" into projects\/beta\.muse\.json/);

    expect((await call('GET', '/api/projects/missing')).status).toBe(404);
    expect((await call('GET', `/api/projects/${encodeURIComponent('../secrets')}`)).status).toBe(400);
    expect((await call('GET', '/api/projects/has.dot')).status).toBe(400);

    await writeFile(path.join(root, 'projects/broken.muse.json'), '{ not json');
    expect((await call('GET', '/api/projects/broken')).status).toBe(422);
    const list = await call('GET', '/api/projects');
    expect(list.body.projects.find((p: { id: string }) => p.id === 'broken').error).toMatch(/Unreadable/);
  });

  it('duplicates a project with fromId', async () => {
    const source = (await call('POST', '/api/projects', { name: 'Source' })).body as Project;
    const edited = (await call('PUT', '/api/projects/source', { ...source, notes: 'keep me', archived: true })).body as Project;
    expect((await call('GET', '/api/projects')).body.projects[0].archived).toBe(true);

    const copy = await call('POST', '/api/projects', { name: 'Source copy', fromId: 'source' });
    expect(copy.status).toBe(201);
    expect(copy.body).toMatchObject({ id: 'source-copy', name: 'Source copy', revision: 1, notes: 'keep me' });
    expect(copy.body.archived).toBeUndefined();
    expect(copy.body.beats).toEqual(edited.beats);
    expect((await call('POST', '/api/projects', { name: 'X', fromId: 'nope' })).status).toBe(404);
  });

  it('snapshots versions and lists them newest first', async () => {
    const created = (await call('POST', '/api/projects', { name: 'Gamma' })).body as Project;

    const v1 = await call('POST', '/api/projects/gamma/versions');
    expect(v1.status).toBe(201);
    expect(v1.body.revision).toBe(1);
    expect(v1.body.path).toMatch(/^projects\/versions\/gamma\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-r1\.muse\.json$/);
    expect(await readProjectFile(v1.body.path)).toBe(await readProjectFile('projects/gamma.muse.json'));

    const again = await call('POST', '/api/projects/gamma/versions');
    expect(again.body.path).toBe(v1.body.path);

    await call('PUT', '/api/projects/gamma', { ...created, name: 'Gamma 2' });
    const v2 = await call('POST', '/api/projects/gamma/versions');
    expect(v2.body.revision).toBe(2);

    const versions = await call('GET', '/api/projects/gamma/versions');
    expect(versions.body.versions.map((v: { revision: number }) => v.revision)).toEqual([2, 1]);
    for (const v of versions.body.versions) expect(Date.parse(v.createdAt)).not.toBeNaN();

    const list = await call('GET', '/api/projects');
    expect(list.body.projects.map((p: { id: string }) => p.id)).toEqual(['gamma']);
    expect((await call('POST', '/api/projects/missing/versions')).status).toBe(404);
  });

  it('includes projects/dev entries with a dev flag and saves them in place', async () => {
    const created = (await call('POST', '/api/projects', { name: 'Fixture' })).body as Project;
    await mkdir(path.join(root, 'projects/dev'), { recursive: true });
    await writeFile(path.join(root, 'projects/dev/scene-test.muse.json'), JSON.stringify({ ...created, name: 'Scene test' }, null, 2));

    const list = await call('GET', '/api/projects');
    expect(list.body.projects.map((p: { id: string; dev?: boolean }) => [p.id, p.dev ?? false])).toEqual([
      ['fixture', false],
      ['dev.scene-test', true],
    ]);

    // the copy inside still says "fixture"; the file name wins
    const dev = await call('GET', '/api/projects/dev.scene-test');
    expect(dev.body).toMatchObject({ id: 'scene-test', name: 'Scene test' });
    const saved = await call('PUT', '/api/projects/dev.scene-test', { ...dev.body, name: 'Scene test 2' });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ id: 'scene-test', name: 'Scene test 2' });
    expect(JSON.parse(await readProjectFile('projects/dev/scene-test.muse.json'))).toMatchObject({ id: 'scene-test', name: 'Scene test 2' });
    expect(JSON.parse(await readProjectFile('projects/fixture.muse.json')).name).toBe('Fixture');
  });

  describe('save guard', () => {
    let fixture: Project;
    const fixtureFile = () => readProjectFile('projects/fixture.muse.json');
    const devFile = () => readProjectFile('projects/dev/scene-test.muse.json');

    beforeEach(async () => {
      fixture = (await call('POST', '/api/projects', { name: 'Fixture' })).body as Project;
      await mkdir(path.join(root, 'projects/dev'), { recursive: true });
      await writeFile(path.join(root, 'projects/dev/scene-test.muse.json'), JSON.stringify({ ...fixture, name: 'Scene test' }, null, 2));
    });

    it("rejects a dev project's content saved over another project (409, file untouched)", async () => {
      const dev = (await call('GET', '/api/projects/dev.scene-test')).body as Project;
      const before = await fixtureFile();
      const res = await call('PUT', '/api/projects/fixture', { ...dev, name: 'Wrong file' });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/"scene-test" into projects\/fixture\.muse\.json/);
      expect(await fixtureFile()).toBe(before);
    });

    it("rejects another project's content saved into a dev file (409, file untouched)", async () => {
      const before = await devFile();
      const res = await call('PUT', '/api/projects/dev.scene-test', { ...fixture, name: 'Wrong file' });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/"fixture" into projects\/dev\/scene-test\.muse\.json, which belongs to project "scene-test"/);
      expect(await devFile()).toBe(before);
    });

    it('accepts the dev.<stem> address as the id and stores the stem', async () => {
      const dev = (await call('GET', '/api/projects/dev.scene-test')).body as Project;
      const res = await call('PUT', '/api/projects/dev.scene-test', { ...dev, id: 'dev.scene-test' });
      expect(res.status).toBe(200);
      expect(res.body.id).toBe('scene-test');
      expect(JSON.parse(await devFile()).id).toBe('scene-test');
    });

    it('refuses to recreate a deleted project (404, nothing written)', async () => {
      const res = await call('PUT', '/api/projects/gone', { ...fixture, id: 'gone' });
      expect(res.status).toBe(404);
      expect(res.body.error).toMatch(/projects\/gone\.muse\.json doesn't exist/);
      expect((await readdir(path.join(root, 'projects'))).filter((n) => n.startsWith('gone'))).toEqual([]);
      expect((await call('PUT', '/api/projects/dev.gone', { ...fixture, id: 'gone' })).status).toBe(404);
    });

    it('duplicates a dev project under a fresh id', async () => {
      const copy = await call('POST', '/api/projects', { name: 'From dev', fromId: 'dev.scene-test' });
      expect(copy.status).toBe(201);
      expect(copy.body).toMatchObject({ id: 'from-dev', name: 'From dev' });
    });
  });
});
