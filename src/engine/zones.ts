import { getAnchor, getPlateFit } from './defaults.js';
import { getFormat } from './formats.js';
import { plateRect } from './geometry.js';
import type { CharacterZone, Participant, Project, Rect, SceneBeat, ZonePart } from './schema.js';
import { getAsset } from './timeline.js';

/** How a zone's participant was decided: its own label, a labeled zone in the same cluster, or a fallback. */
export type ZoneAssignment = 'label' | 'cluster' | 'anchor' | 'side' | 'order';

export interface ResolvedZone extends Rect {
  /** Position in beat.characterZones. */
  index: number;
  participant: string;
  part: ZonePart;
  assignedBy: ZoneAssignment;
  /** True when `part` was guessed from the zone's vertical order. */
  partInferred: boolean;
}

/** Zone x-centers further apart than this (normalized plate width) belong to different characters. */
const CLUSTER_GAP = 0.04;
/** Participant homes closer than this can't tell characters apart. */
const HOME_TIE = 0.02;

const centerX = (r: Rect) => r.x + r.width / 2;
const centerY = (r: Rect) => r.y + r.height / 2;
const labelOf = (z: CharacterZone) => (z.participant && z.participant.trim() ? z.participant.trim() : undefined);

/** The scene's speakers: conversation participants, then any other speakers, ordered by who speaks first. */
export function sceneSpeakers(project: Project, beat: SceneBeat): string[] {
  const conversation = project.conversations.find((c) => c.id === beat.conversation);
  const ids = [...(conversation?.participants ?? [])];
  for (const line of conversation?.lines ?? []) if (!ids.includes(line.speaker)) ids.push(line.speaker);
  const firstIn = new Map<string, number>();
  for (const line of conversation?.lines ?? []) {
    firstIn.set(line.speaker, Math.min(firstIn.get(line.speaker) ?? Infinity, line.inFrame));
  }
  return ids
    .map((id, order) => ({ id, order, first: firstIn.get(id) ?? Infinity }))
    .sort((a, b) => a.first - b.first || a.order - b.order)
    .map((p) => p.id);
}

/**
 * Where a participant sits across the plate (normalized x), from its 16x9 bubble anchor (bubble center, mapped through
 * the 16x9 plate fit), else from its bubble side (left 0.25, right 0.75; default anchors alternate by index).
 */
export function participantHome(project: Project, beat: SceneBeat, participant: Participant, index: number): { x: number; from: 'anchor' | 'side' } {
  const wide = participant.sceneAnchors['16x9'];
  if (wide) {
    const format = getFormat('16x9');
    const plate = getAsset(project, beat.plate);
    const rect =
      plate?.width && plate.height
        ? plateRect({ width: plate.width, height: plate.height }, getPlateFit(beat, format), format)
        : { x: 0, y: 0, width: format.width, height: format.height };
    const half = wide.maxWidth / 2;
    const cx = wide.align === 'left' ? wide.x + half : wide.align === 'right' ? wide.x - half : wide.x;
    return { x: (cx - rect.x) / rect.width, from: 'anchor' };
  }
  const explicit = (['9x16', '4x5'] as const).map((f) => participant.sceneAnchors[f]).find(Boolean);
  const align = explicit?.align ?? getAnchor(participant, index, getFormat('16x9')).align;
  return { x: align === 'left' ? 0.25 : align === 'right' ? 0.75 : 0.5, from: 'side' };
}

interface Cluster {
  zones: number[];
  x: number;
  label?: string;
}

/** Groups zone indexes by x-center: splits at gaps wider than CLUSTER_GAP, then merges the closest down to `max`. */
function clusterByX(zones: CharacterZone[], indexes: number[], max: number): Cluster[] {
  const sorted = [...indexes].sort((a, b) => centerX(zones[a]!) - centerX(zones[b]!));
  const groups: number[][] = [];
  for (const i of sorted) {
    const last = groups[groups.length - 1];
    if (last && centerX(zones[i]!) - centerX(zones[last[last.length - 1]!]!) <= CLUSTER_GAP) last.push(i);
    else groups.push([i]);
  }
  const mean = (g: number[]) => g.reduce((s, i) => s + centerX(zones[i]!), 0) / g.length;
  while (groups.length > Math.max(1, max)) {
    let best = 0;
    for (let k = 1; k < groups.length - 1; k++) {
      if (mean(groups[k + 1]!) - mean(groups[k]!) < mean(groups[best + 1]!) - mean(groups[best]!)) best = k;
    }
    groups.splice(best, 2, [...groups[best]!, ...groups[best + 1]!]);
  }
  return groups.map((g) => {
    const labels = new Map<string, number>();
    for (const i of g) {
      const l = labelOf(zones[i]!);
      if (l) labels.set(l, (labels.get(l) ?? 0) + 1);
    }
    const label = [...labels.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { zones: g, x: mean(g), label };
  });
}

function inferPart(rank: number, count: number): ZonePart {
  if (count === 1) return 'body';
  if (rank === 0) return 'head';
  return count >= 3 && rank === count - 1 ? 'legs' : 'body';
}

/**
 * Every character zone of a scene beat with its participant and body part. Labels win; an unlabeled zone joins the
 * label of its x-cluster; otherwise clusters go left-to-right to the remaining speakers ordered by their 16x9 anchor
 * (or bubble side), and when those can't tell them apart, left → first speaker. Unlabeled parts follow vertical order
 * within each participant: top → head, bottom of three or more → legs, the rest → body.
 */
export function resolveCharacterZones(project: Project, beat: SceneBeat): ResolvedZone[] {
  const zones = beat.characterZones;
  if (!zones.length) return [];
  const speakers = sceneSpeakers(project, beat);
  const assigned: { participant: string; by: ZoneAssignment }[] = zones.map((z) => {
    const l = labelOf(z);
    return l ? { participant: l, by: 'label' } : { participant: '', by: 'order' };
  });

  const clusters = clusterByX(
    zones,
    zones.map((_, i) => i),
    Math.max(1, speakers.length, new Set(zones.map(labelOf).filter(Boolean)).size),
  );
  const free: Cluster[] = [];
  for (const c of clusters) {
    if (!c.label) {
      free.push(c);
      continue;
    }
    for (const i of c.zones) if (assigned[i]!.by !== 'label') assigned[i] = { participant: c.label, by: 'cluster' };
  }

  if (free.length) {
    const taken = new Set(clusters.map((c) => c.label).filter(Boolean));
    const remaining = speakers.filter((id) => !taken.has(id));
    const pool = remaining.length ? remaining : speakers;
    const homes = pool.map((id) => {
      const index = speakers.indexOf(id);
      const p = project.participants.find((x) => x.id === id);
      return { id, ...(p ? participantHome(project, beat, p, index) : { x: NaN, from: 'side' as const }) };
    });
    const byHome = [...homes].sort((a, b) => a.x - b.x);
    const distinct = byHome.every((h, k) => Number.isFinite(h.x) && (k === 0 || h.x - byHome[k - 1]!.x > HOME_TIE));
    const ordered = [...free].sort((a, b) => a.x - b.x);
    ordered.forEach((cluster, k) => {
      let pick: { id: string; by: ZoneAssignment } | undefined;
      if (pool.length === 0) pick = undefined;
      else if (distinct && ordered.length === byHome.length) {
        pick = { id: byHome[k]!.id, by: byHome[k]!.from };
      } else if (distinct) {
        const nearest = [...byHome].sort((a, b) => Math.abs(a.x - cluster.x) - Math.abs(b.x - cluster.x))[0]!;
        pick = { id: nearest.id, by: nearest.from };
      } else {
        pick = { id: pool[Math.min(k, pool.length - 1)]!, by: 'order' };
      }
      for (const i of cluster.zones) assigned[i] = { participant: pick?.id ?? '', by: pick?.by ?? 'order' };
    });
  }

  const resolved: ResolvedZone[] = zones.map((z, index) => ({
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    index,
    participant: assigned[index]!.participant,
    part: z.part ?? 'body',
    assignedBy: assigned[index]!.by,
    partInferred: !z.part,
  }));
  const byParticipant = new Map<string, ResolvedZone[]>();
  for (const r of resolved) byParticipant.set(r.participant, [...(byParticipant.get(r.participant) ?? []), r]);
  for (const group of byParticipant.values()) {
    const vertical = [...group].sort((a, b) => centerY(a) - centerY(b));
    vertical.forEach((r, rank) => {
      if (r.partInferred) r.part = inferPart(rank, vertical.length);
    });
  }
  return resolved.filter((r) => r.participant !== '');
}

/** The beat's zones with every participant and part written out explicitly (rects untouched). */
export function labelCharacterZones(project: Project, beat: SceneBeat): CharacterZone[] {
  const resolved = new Map(resolveCharacterZones(project, beat).map((r) => [r.index, r]));
  return beat.characterZones.map((z, i) => {
    const r = resolved.get(i);
    return r ? { ...z, participant: r.participant, part: r.part } : { ...z };
  });
}
