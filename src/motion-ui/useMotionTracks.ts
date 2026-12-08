import { useCallback, useEffect, useState } from 'react';
import type { MotionData } from '../engine/motion';

export interface UseMotionTracksOptions {
  /** API origin; default same origin (the Vite dev server proxies /api). */
  apiBase?: string;
  /** false skips fetching (e.g. the beat isn't a scene with a video plate). */
  enabled?: boolean;
  /** Refetch when this changes, e.g. the saved revision or a hash of the beat's zones and plate. */
  key?: string | number;
}

export interface MotionTracksState {
  /** Motion for the requested project/beat; null while the first request runs or after an error. */
  data: MotionData | null;
  loading: boolean;
  error: string | null;
  /** Refetch; served from cache/motion unless the plate or zones changed on disk. */
  reload: () => void;
  /** Re-run the analysis (?refresh=1). */
  reanalyze: () => void;
}

export function motionUrl(projectId: string, beatId: string, opts: { apiBase?: string; refresh?: boolean } = {}): string {
  const query = new URLSearchParams({ projectId, beatId });
  if (opts.refresh) query.set('refresh', '1');
  return `${opts.apiBase ?? ''}/api/motion?${query}`;
}

async function failure(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text) as { error?: unknown };
    if (typeof body.error === 'string') return body.error;
  } catch {
    // not JSON
  }
  return text.trim() || `${res.status} ${res.statusText}`;
}

interface Loaded {
  key: string;
  data: MotionData | null;
  error: string | null;
  loading: boolean;
}

/**
 * Fetches GET /api/motion for a scene beat. The server reads the project from disk, so after editing zones or the
 * plate, save first and bump `key`. The plate trim isn't part of the analysis: pass the live value to <MotionTracks>.
 */
export function useMotionTracks(projectId: string | undefined, beatId: string | undefined, opts: UseMotionTracksOptions = {}): MotionTracksState {
  const enabled = opts.enabled !== false && Boolean(projectId) && Boolean(beatId);
  const requestKey = `${projectId ?? ''}/${beatId ?? ''}`;
  const [loaded, setLoaded] = useState<Loaded>({ key: '', data: null, error: null, loading: false });
  const [nonce, setNonce] = useState({ n: 0, refresh: false });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoaded((prev) => ({ key: requestKey, data: prev.key === requestKey ? prev.data : null, error: null, loading: true }));
    fetch(motionUrl(projectId!, beatId!, { apiBase: opts.apiBase, refresh: nonce.refresh }), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(await failure(res));
        return (await res.json()) as MotionData;
      })
      .then((data) => setLoaded({ key: requestKey, data, error: null, loading: false }))
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        setLoaded({ key: requestKey, data: null, error: message, loading: false });
      });
    return () => controller.abort();
  }, [enabled, requestKey, projectId, beatId, opts.apiBase, opts.key, nonce]);

  const reload = useCallback(() => setNonce((s) => ({ n: s.n + 1, refresh: false })), []);
  const reanalyze = useCallback(() => setNonce((s) => ({ n: s.n + 1, refresh: true })), []);
  const current = enabled && loaded.key === requestKey;
  return {
    data: current ? loaded.data : null,
    loading: current ? loaded.loading : enabled,
    error: current ? loaded.error : null,
    reload,
    reanalyze,
  };
}
