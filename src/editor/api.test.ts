import { describe, expect, it } from 'vitest';
import { fetchWithRetry, RETRY_DELAYS_MS } from './api';

type Step = number | 'network';

/** A fetch that answers each call with the next status (or a network error), and records the calls. */
function fakeFetch(steps: Step[]) {
  const calls: string[] = [];
  const impl = (async (_url: string, init?: RequestInit) => {
    calls.push(init?.method ?? 'GET');
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step === 'network') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ ok: step < 400 }), { status: step });
  }) as typeof fetch;
  return { impl, calls };
}

function recorder() {
  const waits: number[] = [];
  return { waits, wait: async (ms: number) => void waits.push(ms) };
}

describe('fetchWithRetry', () => {
  it('rides out an API restart: 502, network error, then 200', async () => {
    const f = fakeFetch([502, 'network', 200]);
    const r = recorder();
    const res = await fetchWithRetry('/api/projects', { method: 'GET' }, { fetchImpl: f.impl, wait: r.wait });
    expect(res.status).toBe(200);
    expect(f.calls).toHaveLength(3);
    expect(r.waits).toEqual(RETRY_DELAYS_MS.slice(0, 2));
  });

  it('retries 503 and 504 for PUT and DELETE', async () => {
    for (const method of ['PUT', 'DELETE']) {
      const f = fakeFetch([503, 504, 200]);
      const res = await fetchWithRetry('/api/x', { method }, { fetchImpl: f.impl, wait: recorder().wait });
      expect(res.status).toBe(200);
      expect(f.calls).toEqual([method, method, method]);
    }
  });

  it('backs off 200, 400, 800, 1500 ms and then returns the last failure', async () => {
    const f = fakeFetch([502]);
    const r = recorder();
    const res = await fetchWithRetry('/api/projects', {}, { fetchImpl: f.impl, wait: r.wait });
    expect(res.status).toBe(502);
    expect(f.calls).toHaveLength(5);
    expect(r.waits).toEqual([200, 400, 800, 1500]);
  });

  it('rethrows the network error after the last retry', async () => {
    const f = fakeFetch(['network']);
    await expect(fetchWithRetry('/api/projects', {}, { fetchImpl: f.impl, wait: recorder().wait })).rejects.toThrow('Failed to fetch');
    expect(f.calls).toHaveLength(5);
  });

  it('never retries POST, which may not be safe to send twice', async () => {
    const f = fakeFetch([502, 200]);
    const res = await fetchWithRetry('/api/render', { method: 'POST' }, { fetchImpl: f.impl, wait: recorder().wait });
    expect(res.status).toBe(502);
    expect(f.calls).toEqual(['POST']);
  });

  it("doesn't retry real errors like 404 or 409", async () => {
    for (const status of [404, 409, 500]) {
      const f = fakeFetch([status, 200]);
      const res = await fetchWithRetry('/api/projects/x', {}, { fetchImpl: f.impl, wait: recorder().wait });
      expect(res.status).toBe(status);
      expect(f.calls).toHaveLength(1);
    }
  });

  it("doesn't retry an aborted request, even while waiting to retry", async () => {
    const already = new AbortController();
    already.abort();
    const f = fakeFetch(['network']);
    await expect(fetchWithRetry('/api/projects', { signal: already.signal }, { fetchImpl: f.impl })).rejects.toBeTruthy();
    expect(f.calls).toHaveLength(1);

    const later = new AbortController();
    const g = fakeFetch([502, 200]);
    const pending = fetchWithRetry('/api/projects', { signal: later.signal }, { fetchImpl: g.impl, delays: [10_000] });
    await Promise.resolve();
    later.abort();
    await expect(pending).rejects.toBeTruthy();
    expect(g.calls).toHaveLength(1);
  });
});
