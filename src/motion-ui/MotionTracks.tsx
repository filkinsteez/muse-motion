import { useId, type CSSProperties } from 'react';
import { TYPING_LEAD_FRAMES } from '../engine/defaults';
import { DEFAULT_MIN_STRENGTH, type MotionData, type MotionEvent } from '../engine/motion';

export interface MotionTrackParticipant {
  id: string;
  /** Sparkline and marker color, e.g. the speaker color the timeline uses for this participant's cues. */
  color: string;
  label?: string;
}

/** A cue in beat frames (conversationStart and locale timing applied, like resolveLines). */
export interface MotionCue {
  lineId: string;
  speaker: string;
  inFrame: number;
  typing?: boolean;
  /** Short marker text, e.g. the line number. */
  label?: string;
}

export interface MotionTracksProps {
  motion: Pick<MotionData, 'tracks' | 'events' | 'trimIn' | 'plateFrameCount'>;
  /** Draws beat frames [0, beatDuration). */
  beatDuration: number;
  /** Pixels per frame, e.g. the timeline's ppf; frame f's left edge is at f × pxPerFrame. */
  pxPerFrame: number;
  /** Row order and colors. Participants without a track draw an empty row. */
  participants: MotionTrackParticipant[];
  /** Plate trim to show; defaults to the analyzed beat's saved trim. Pass the live value while it's being dragged. */
  trimIn?: number;
  /** Current cues, drawn on their speaker's row where the bubble pops. */
  cues?: MotionCue[];
  /** Proposed cue positions (snap preview), drawn as dashed ghosts. */
  proposals?: MotionCue[];
  rowHeight?: number;
  rowGap?: number;
  /** Participant labels at the left of each row. */
  showLabels?: boolean;
  /** Onsets weaker than this aren't drawn. */
  minStrength?: number;
  onOnsetClick?: (event: MotionEvent, beatFrame: number) => void;
  style?: CSSProperties;
}

const popFrame = (cue: MotionCue) => cue.inFrame - (cue.typing ? TYPING_LEAD_FRAMES : 0);
const fmt = (v: number) => (Math.round(v * 100) / 100).toString();

/**
 * One SVG sparkline per participant (motion 0..1 under the beat, read through the plate trim) with reaction onsets
 * (▼ at the top of the row; opacity follows strength) and cue markers (solid ticks; proposals dashed).
 */
export function MotionTracks(props: MotionTracksProps) {
  const { motion, beatDuration, pxPerFrame: ppf, participants, rowHeight = 22, rowGap = 2 } = props;
  const trim = props.trimIn ?? motion.trimIn;
  const minStrength = props.minStrength ?? DEFAULT_MIN_STRENGTH;
  const width = Math.max(1, beatDuration * ppf);
  const height = Math.max(rowHeight, participants.length * (rowHeight + rowGap) - rowGap);
  const hatchId = `motion-hatch-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  // Past the plate's last frame the plate holds still (SceneBeat clamps), so there's no motion to show.
  const plateEnd = Math.max(0, Math.min(beatDuration, motion.plateFrameCount - trim));

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${fmt(width)} ${height}`}
      data-testid="motion-tracks"
      style={{ display: 'block', overflow: 'visible', ...props.style }}
    >
      <defs>
        <pattern id={hatchId} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1={0} y1={0} x2={0} y2={6} stroke="rgba(255,255,255,0.18)" strokeWidth={2} />
        </pattern>
      </defs>
      {plateEnd < beatDuration ? (
        <rect data-plate-end x={fmt(plateEnd * ppf)} y={0} width={fmt((beatDuration - plateEnd) * ppf)} height={height} fill={`url(#${hatchId})`}>
          <title>The plate ends here and holds its last frame</title>
        </rect>
      ) : null}
      {participants.map((p, row) => {
        const top = row * (rowHeight + rowGap);
        const pad = 2;
        const base = top + rowHeight - pad;
        const scale = rowHeight - pad * 2 - 4;
        const track = motion.tracks[p.id] ?? [];
        const points: string[] = [];
        for (let f = 0; f < beatDuration; f++) {
          const plate = f + trim;
          const v = plate < motion.plateFrameCount ? Math.max(0, Math.min(1, track[plate] ?? 0)) : 0;
          points.push(`${fmt((f + 0.5) * ppf)},${fmt(base - v * scale)}`);
        }
        const line = points.length ? `M${points.join('L')}` : '';
        const area = points.length ? `M${fmt(0.5 * ppf)},${base}L${points.join('L')}L${fmt((beatDuration - 0.5) * ppf)},${base}Z` : '';
        const onsets = motion.events
          .filter((e) => e.participant === p.id && e.strength >= minStrength)
          .map((e) => ({ e, beatFrame: e.plateFrame - trim }))
          .filter(({ beatFrame }) => beatFrame >= 0 && beatFrame < beatDuration);
        const cues = (props.cues ?? []).filter((c) => c.speaker === p.id);
        const ghosts = (props.proposals ?? []).filter((c) => c.speaker === p.id);
        return (
          <g key={p.id} data-participant={p.id}>
            <rect x={0} y={top} width={fmt(width)} height={rowHeight} rx={3} fill={p.color} fillOpacity={0.06} />
            <path d={area} fill={p.color} fillOpacity={0.22} />
            <path d={line} fill="none" stroke={p.color} strokeWidth={1.25} strokeLinejoin="round" />
            {props.showLabels && p.label ? (
              <text x={4} y={top + 11} fontSize={10} fill={p.color} style={{ fontFamily: 'inherit', pointerEvents: 'none' }}>
                {p.label}
              </text>
            ) : null}
            {onsets.map(({ e, beatFrame }) => {
              const x = beatFrame * ppf;
              const opacity = 0.45 + 0.55 * Math.min(1, e.strength);
              return (
                <g
                  key={`onset-${e.plateFrame}`}
                  data-onset={beatFrame}
                  opacity={opacity}
                  style={{ cursor: props.onOnsetClick ? 'pointer' : undefined }}
                  onClick={props.onOnsetClick ? () => props.onOnsetClick!(e, beatFrame) : undefined}
                >
                  <title>{`${p.label ?? p.id} reaction · beat ${beatFrame} (plate ${e.plateFrame}) · strength ${e.strength.toFixed(2)}${e.part ? ` · ${e.part}` : ''}`}</title>
                  <line x1={fmt(x)} y1={top + 5} x2={fmt(x)} y2={top + rowHeight} stroke={p.color} strokeWidth={1} />
                  <path d={`M${fmt(x - 4)},${top}L${fmt(x + 4)},${top}L${fmt(x)},${top + 6}Z`} fill={p.color} />
                </g>
              );
            })}
            {cues.map((c) => {
              const x = popFrame(c) * ppf;
              return (
                <g key={`cue-${c.lineId}`} data-cue={c.lineId}>
                  <title>{`${c.lineId} pops at beat ${popFrame(c)}`}</title>
                  <rect x={fmt(x - 1)} y={top} width={2} height={rowHeight} fill="#ffffff" fillOpacity={0.9} />
                  {c.label ? (
                    <text x={fmt(x + 3)} y={top + rowHeight - 4} fontSize={9} fill="#ffffff" style={{ fontFamily: 'inherit', pointerEvents: 'none' }}>
                      {c.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
            {ghosts.map((c) => {
              const x = popFrame(c) * ppf;
              return (
                <g key={`ghost-${c.lineId}`} data-proposal={c.lineId}>
                  <title>{`${c.lineId} would pop at beat ${popFrame(c)}`}</title>
                  <line x1={fmt(x)} y1={top} x2={fmt(x)} y2={top + rowHeight} stroke="#ffffff" strokeWidth={1.5} strokeDasharray="2 2" />
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
