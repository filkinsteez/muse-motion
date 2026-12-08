import { afterEach, describe, expect, it, vi } from 'vitest';
import { pendingLabels } from '../engine/readiness';
import { loadFonts, OPTIMISTIC_FONT_URL } from './fonts';

type Behavior = 'ok' | 'fail' | 'hang';
interface Face { family: string; status: string }

function installFakeFonts(opts: { optimistic: Behavior; declared?: string[]; hangLoads?: boolean }) {
  const created: { family: string; source: string; descriptors: Record<string, string> }[] = [];
  const faces = new Set<Face>((opts.declared ?? ['"Inter Variable"', '"Noto Sans JP Variable"']).map((family) => ({ family, status: 'loaded' })));

  class FakeFontFace implements Face {
    status = 'unloaded';
    constructor(public family: string, public source: string, public descriptors: Record<string, string> = {}) {
      created.push(this);
    }
    load(): Promise<Face> {
      if (opts.optimistic === 'hang') return new Promise(() => {});
      if (opts.optimistic === 'fail') {
        this.status = 'error';
        return Promise.reject(new Error('NetworkError'));
      }
      this.status = 'loaded';
      return Promise.resolve(this);
    }
  }

  const fonts = {
    ready: Promise.resolve(),
    add(face: Face) {
      faces.add(face);
      return fonts;
    },
    delete(face: Face) {
      return faces.delete(face);
    },
    [Symbol.iterator]() {
      return faces.values();
    },
    load(font: string): Promise<Face[]> {
      if (opts.hangLoads) return new Promise(() => {});
      const family = /"([^"]+)"/.exec(font)?.[1];
      return Promise.resolve([...faces].filter((face) => face.family.replace(/"/g, '') === family && face.status === 'loaded'));
    },
  };

  vi.stubGlobal('FontFace', FakeFontFace);
  vi.stubGlobal('document', { fonts });
  return { created, faces };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadFonts', () => {
  it('registers Optimistic AI VF from the repo and reports every family loaded', async () => {
    const { created } = installFakeFonts({ optimistic: 'ok' });
    expect(await loadFonts()).toEqual([
      { family: 'Optimistic AI VF', loaded: true },
      { family: 'Inter Variable', loaded: true },
      { family: 'Noto Sans JP Variable', loaded: true },
    ]);
    expect(created).toHaveLength(1);
    expect(created[0].source).toContain(OPTIMISTIC_FONT_URL);
    expect(created[0].source).toContain('local("Optimistic AI VF App")');
    expect(created[0].descriptors.weight).toBe('300 800');
  });

  it('reports a missing Optimistic file as not loaded and drops the failed face', async () => {
    const { faces } = installFakeFonts({ optimistic: 'fail' });
    const statuses = await loadFonts();
    expect(statuses[0]).toEqual({ family: 'Optimistic AI VF', loaded: false });
    expect(statuses.slice(1).every((s) => s.loaded)).toBe(true);
    expect([...faces].some((face) => face.family === 'Optimistic AI VF')).toBe(false);
  });

  it('never hangs a render: resolves at the deadline with loaded false', async () => {
    installFakeFonts({ optimistic: 'hang', hangLoads: true });
    const started = performance.now();
    const statuses = await loadFonts({ timeoutMs: 60 });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(statuses.every((s) => !s.loaded)).toBe(true);
  });

  it('holds a readiness handle until it settles', async () => {
    installFakeFonts({ optimistic: 'hang', hangLoads: true });
    const pending = loadFonts({ timeoutMs: 30 });
    expect(pendingLabels()).toContain('fonts');
    await pending;
    expect(pendingLabels()).not.toContain('fonts');
  });

  it('registers once per document and reuses a family the page already declares', async () => {
    const first = installFakeFonts({ optimistic: 'ok' });
    await loadFonts();
    await loadFonts({ text: '木曜' });
    expect(first.created).toHaveLength(1);

    const declared = installFakeFonts({ optimistic: 'ok', declared: ['"Optimistic AI VF"', '"Inter Variable"', '"Noto Sans JP Variable"'] });
    expect((await loadFonts())[0].loaded).toBe(true);
    expect(declared.created).toHaveLength(0);
  });

  it('reports nothing loaded without a document', async () => {
    expect((await loadFonts()).every((s) => !s.loaded)).toBe(true);
  });
});
