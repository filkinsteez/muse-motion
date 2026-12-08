import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TYPING_LEAD_FRAMES } from '../engine/defaults';
import type { MotionData } from '../engine/motion';
import { MotionTracks, type MotionTracksProps } from './MotionTracks';
import { motionUrl, useMotionTracks, type MotionTracksState } from './useMotionTracks';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const MOTION: MotionData = {
  version: 1,
  fps: 24,
  plateFrameCount: 241,
  trimIn: 64,
  tracks: { 'muse-a': Array.from({ length: 241 }, (_, f) => (f >= 158 && f < 165 ? 0.4 : 0)), 'muse-b': Array.from({ length: 241 }, (_, f) => (f >= 120 && f < 132 ? 1 : 0)) },
  events: [
    { participant: 'muse-a', plateFrame: 16, strength: 0.99 },
    { participant: 'muse-a', plateFrame: 158, strength: 0.36 },
    { participant: 'muse-b', plateFrame: 4, strength: 0.79 },
    { participant: 'muse-b', plateFrame: 120, strength: 0.99, part: 'head' },
    { participant: 'muse-b', plateFrame: 140, strength: 0.1 },
  ],
};

const PARTICIPANTS = [
  { id: 'muse-a', color: '#4f8ff7', label: 'Your Muse' },
  { id: 'muse-b', color: '#f2a33a', label: "Dan's Muse" },
];

function render(props: Partial<MotionTracksProps> = {}): SVGSVGElement {
  act(() => root.render(<MotionTracks motion={MOTION} beatDuration={168} pxPerFrame={4} participants={PARTICIPANTS} {...props} />));
  return host.querySelector<SVGSVGElement>('svg[data-testid="motion-tracks"]')!;
}

const xOf = (g: Element) => Number(g.querySelector('line')!.getAttribute('x1'));

describe('MotionTracks', () => {
  it('draws one sparkline row per participant, sized by pixels per frame', () => {
    const svg = render();
    expect(svg.getAttribute('width')).toBe('672');
    expect(svg.getAttribute('height')).toBe(String(22 * 2 + 2));
    const rows = svg.querySelectorAll('g[data-participant]');
    expect([...rows].map((g) => g.getAttribute('data-participant'))).toEqual(['muse-a', 'muse-b']);
    const line = rows[1]!.querySelectorAll('path')[1]!;
    expect(line.getAttribute('stroke')).toBe('#f2a33a');
    expect(line.getAttribute('d')!.split('L')).toHaveLength(168);
  });

  it('places reaction onsets through the trim and hides weak or off-beat ones', () => {
    const svg = render();
    const onsets = [...svg.querySelectorAll('g[data-onset]')];
    expect(onsets.map((g) => g.getAttribute('data-onset'))).toEqual(['94', '56']);
    expect(xOf(onsets[1]!)).toBe(56 * 4);
    expect(onsets[1]!.querySelector('title')!.textContent).toBe("Dan's Muse reaction · beat 56 (plate 120) · strength 0.99 · head");
    const slid = render({ trimIn: 8 });
    expect([...slid.querySelectorAll('g[data-onset]')].map((g) => g.getAttribute('data-onset'))).toEqual(['8', '150', '112']);
  });

  it('marks cues where the bubble pops, and proposals as dashed ghosts', () => {
    const svg = render({
      cues: [
        { lineId: 'pickup-2', speaker: 'muse-b', inFrame: 55, label: '2' },
        { lineId: 'typed', speaker: 'muse-a', inFrame: 40, typing: true },
      ],
      proposals: [{ lineId: 'pickup-2', speaker: 'muse-b', inFrame: 53 }],
    });
    const cue = svg.querySelector('g[data-participant="muse-b"] g[data-cue="pickup-2"] rect')!;
    expect(Number(cue.getAttribute('x'))).toBe(55 * 4 - 1);
    const typed = svg.querySelector('g[data-participant="muse-a"] g[data-cue="typed"] rect')!;
    expect(Number(typed.getAttribute('x'))).toBe((40 - TYPING_LEAD_FRAMES) * 4 - 1);
    const ghost = svg.querySelector('g[data-proposal="pickup-2"] line')!;
    expect(Number(ghost.getAttribute('x1'))).toBe(53 * 4);
    expect(ghost.getAttribute('stroke-dasharray')).toBe('2 2');
  });

  it('hatches the part of the beat past the end of the plate', () => {
    expect(render().querySelector('rect[data-plate-end]')).toBeNull();
    const late = render({ trimIn: 100 });
    const hatch = late.querySelector('rect[data-plate-end]')!;
    expect(Number(hatch.getAttribute('x'))).toBe((241 - 100) * 4);
  });

  it('reports onset clicks with the beat frame', () => {
    const onOnsetClick = vi.fn();
    const svg = render({ onOnsetClick });
    act(() => svg.querySelector<SVGGElement>('g[data-onset="56"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onOnsetClick).toHaveBeenCalledWith(MOTION.events[3], 56);
  });
});

describe('useMotionTracks', () => {
  let state: MotionTracksState | undefined;
  function Probe(props: { projectId?: string; beatId?: string; enabled?: boolean }) {
    state = useMotionTracks(props.projectId, props.beatId, { enabled: props.enabled });
    return null;
  }
  const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  it('fetches the beat motion and exposes loading, data, reload, and reanalyze', async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(MOTION), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    act(() => root.render(<Probe projectId="parents-school-pickup" beatId="agents-scene" />));
    expect(state!.loading).toBe(true);
    await flush();
    expect(state!.loading).toBe(false);
    expect(state!.data?.events).toHaveLength(5);
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/motion?projectId=parents-school-pickup&beatId=agents-scene');
    act(() => state!.reanalyze());
    await flush();
    expect(fetchMock.mock.calls[1]![0]).toBe(motionUrl('parents-school-pickup', 'agents-scene', { refresh: true }));
    expect(state!.data).not.toBeNull();
  });

  it('surfaces API errors and skips fetching when disabled', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'Scene "x" has no character zones' }), { status: 422 }));
    vi.stubGlobal('fetch', fetchMock);
    act(() => root.render(<Probe projectId="p" beatId="x" />));
    await flush();
    expect(state).toMatchObject({ data: null, loading: false, error: 'Scene "x" has no character zones' });
    act(() => root.render(<Probe projectId="p" beatId="y" enabled={false} />));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state).toMatchObject({ data: null, loading: false, error: null });
  });
});
