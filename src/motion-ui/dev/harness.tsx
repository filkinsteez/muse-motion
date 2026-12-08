// Dev harness for <MotionTracks>: live /api/motion data under a mock timeline lane, with read-only
// "Snap cues" / "Align plate" previews. Open /dev/motion-ui-tracks.html?project=<id>&beat=<id>[&ppf=4][&preview=snap|plate]
import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { bestPlateTrim, snapLinesForBeat, snapLinesToReactions } from '../../engine/motion';
import { parseProject, type Project, type SceneBeat } from '../../engine/schema';
import { MotionTracks, type MotionCue } from '../MotionTracks';
import { useMotionTracks } from '../useMotionTracks';

const params = new URLSearchParams(window.location.search);
const PROJECT = params.get('project') ?? 'parents-school-pickup';
const BEAT = params.get('beat') ?? 'agents-scene';
const PPF = Number(params.get('ppf') ?? 4);
const SPEAKER_COLORS = ['#4f8ff7', '#f2a33a', '#3ec79a', '#e46fd2'];
const C = { bg: '#141518', panel: '#1b1d21', border: '#2a2d33', text: '#e7e9ee', dim: '#8b909a' };

function Harness() {
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<'none' | 'snap' | 'plate'>((params.get('preview') as 'snap' | 'plate') ?? 'none');
  const motion = useMotionTracks(PROJECT, BEAT);

  useEffect(() => {
    fetch(`/api/projects/${encodeURIComponent(PROJECT)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${r.statusText}`))))
      .then((raw) => setProject(parseProject(raw)))
      .catch((e: Error) => setError(e.message));
  }, []);

  const beat = project?.beats.find((b): b is SceneBeat => b.id === BEAT && b.type === 'scene');
  const view = useMemo(() => {
    if (!project || !beat || !motion.data) return null;
    const lines = snapLinesForBeat(project, beat, project.defaultLocale);
    const cues: MotionCue[] = lines.map((l) => ({ lineId: l.id, speaker: l.speaker, inFrame: l.inFrame, typing: l.typing, label: String(lines.indexOf(l) + 1) }));
    const snap = snapLinesToReactions(lines, motion.data, { fps: project.fps, locale: project.defaultLocale, readingSpeed: project.readingSpeed, beatDuration: beat.durationFrames });
    const trim = bestPlateTrim(lines, motion.data, { beatDuration: beat.durationFrames });
    const participants = (motion.data.participants ?? Object.keys(motion.data.tracks)).map((id) => ({
      id,
      color: SPEAKER_COLORS[Math.max(0, project.participants.findIndex((p) => p.id === id)) % SPEAKER_COLORS.length]!,
      label: project.participants.find((p) => p.id === id)?.ownerLabel ?? id,
    }));
    return { lines, cues, snap, trim, participants };
  }, [project, beat, motion.data]);

  const failure = error ?? motion.error;
  if (failure) return <p style={{ color: '#ff8a80' }}>Error: {failure}</p>;
  if (!view || !beat || !motion.data) return <p style={{ color: C.dim }}>Loading motion…</p>;

  const trimIn = preview === 'plate' ? view.trim.best.trim : motion.data.trimIn;
  const proposals = preview === 'snap' ? view.snap.lines.filter((s) => s.delta !== 0).map((s) => ({ lineId: s.lineId, speaker: s.speaker, inFrame: s.to })) : undefined;
  const width = beat.durationFrames * PPF;
  const ticks = Array.from({ length: Math.floor(beat.durationFrames / 24) + 1 }, (_, i) => i * 24);
  const button = (active: boolean) => ({
    background: active ? '#2f6fe4' : C.panel,
    color: C.text,
    border: `1px solid ${active ? '#2f6fe4' : C.border}`,
    borderRadius: 6,
    padding: '4px 10px',
    fontSize: 12,
    cursor: 'pointer',
  });

  return (
    <div data-ready="true" style={{ padding: 16, display: 'grid', gap: 12, width: width + 150 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <strong style={{ fontSize: 13 }}>{BEAT}</strong>
        <span style={{ color: C.dim, fontSize: 12 }}>
          plate {motion.data.assetId} · trim {trimIn}
          {preview === 'plate' ? ` (now ${motion.data.trimIn})` : ''} · {motion.data.cached ? 'cached' : 'analyzed'}
        </span>
        <span style={{ flex: 1 }} />
        <button style={button(preview === 'snap')} onClick={() => setPreview(preview === 'snap' ? 'none' : 'snap')}>
          Snap cues
        </button>
        <button style={button(preview === 'plate')} onClick={() => setPreview(preview === 'plate' ? 'none' : 'plate')}>
          Align plate
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '120px auto', rowGap: 4, background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, padding: 10 }}>
        <span />
        <div style={{ position: 'relative', height: 16, width }}>
          {ticks.map((f) => (
            <span key={f} style={{ position: 'absolute', left: f * PPF, fontSize: 10, color: C.dim, borderLeft: `1px solid ${C.border}`, paddingLeft: 3 }}>
              {f}
            </span>
          ))}
        </div>
        <div style={{ display: 'grid', alignContent: 'start', rowGap: 2, paddingTop: 0 }}>
          {view.participants.map((p) => (
            <span key={p.id} style={{ height: 26, lineHeight: '26px', fontSize: 11, color: p.color }}>
              {p.label}
            </span>
          ))}
        </div>
        <MotionTracks motion={motion.data} beatDuration={beat.durationFrames} pxPerFrame={PPF} participants={view.participants} trimIn={trimIn} cues={view.cues} proposals={proposals} rowHeight={26} />
      </div>
      <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.6 }}>
        {preview === 'snap'
          ? view.snap.lines.map((s) => (
              <div key={s.lineId}>
                {s.lineId}: {s.from} → {s.to} ({s.status}) {s.note}
              </div>
            ))
          : preview === 'plate'
            ? `Align plate: trim ${view.trim.current.trim} → ${view.trim.best.trim} (score ${view.trim.current.score} → ${view.trim.best.score}); alternatives ${view.trim.alternatives.map((a) => `${a.trim} (${a.score})`).join(', ')}`
            : 'Triangles: reaction onsets (opacity = strength). White ticks: where each bubble pops. Use the buttons to preview proposals.'}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
