import type { FormatSpec } from '../../engine/formats';
import type { Anchor, FormatId, Locale, Participant, Project } from '../../engine/schema';
import { getAsset, resolveParticipant, type ResolvedLine } from '../../engine/timeline';
import { formatSafeRect, lineVisibleFrom, speakerAnchor } from '../layout/bubbleLayout';
import { AVATAR_CROPS, type AvatarCrop } from '../thread/museChat/tokens';

/** Everything that determines one bubble block's size and look. */
export interface BubbleSpec {
  id: string;
  text: string;
  /** Speaker label above the pill; omitted when labels are off, empty, or a consecutive same-speaker follow-up. */
  label?: string;
  /** Optional circular human-owner portrait anchoring the top-left notched corner badge. */
  ownerAvatar?: { path: string; crop?: AvatarCrop };
  maxWidth: number;
  align: Anchor['align'];
  fill: string;
  textColor: string;
  labelColor: string;
}

/** Lines that draw a bubble (blank text draws nothing). */
export function bubbleLines(lines: ResolvedLine[]): ResolvedLine[] {
  return lines.filter((line) => line.text.trim().length > 0);
}

/** Conversation participants in conversation order (locale-resolved), then any other speakers. */
export function sceneParticipants(project: Project, conversationId: string, locale: Locale, lines: ResolvedLine[]): Participant[] {
  const conversation = project.conversations.find((c) => c.id === conversationId);
  const out: Participant[] = [];
  const seen = new Set<string>();
  for (const id of conversation?.participants ?? []) {
    if (seen.has(id)) continue;
    const fromLine = lines.find((l) => l.speaker.id === id)?.speaker;
    const participant = fromLine ?? (project.participants.some((p) => p.id === id) ? resolveParticipant(project, id, locale) : undefined);
    if (!participant) continue;
    seen.add(id);
    out.push(participant);
  }
  for (const line of lines) {
    if (seen.has(line.speaker.id)) continue;
    seen.add(line.speaker.id);
    out.push(line.speaker);
  }
  return out;
}

export function bubbleSpecs(
  lines: ResolvedLine[],
  participants: Participant[],
  format: FormatSpec,
  speakerLabels: boolean,
  project?: Project,
  speakerAvatars = true,
): BubbleSpec[] {
  const safeWidth = formatSafeRect(format).width;
  const visible = bubbleLines(lines);
  const ordered = visible
    .map((line, order) => ({ line, order }))
    .sort((a, b) => a.line.inFrame - b.line.inFrame || a.line.index - b.line.index || a.order - b.order)
    .map(({ line }) => line);

  const followUpLines = new Set<ResolvedLine>();
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1]!;
    const line = ordered[i]!;
    if (prev.speaker.id === line.speaker.id && prev.outFrame > lineVisibleFrom(line) && line.showAvatar !== true) {
      followUpLines.add(line);
    }
  }

  return visible.map((line) => {
    const anchor = speakerAnchor(line, participants, format);
    const label = speakerLabels && !followUpLines.has(line) && line.speaker.ownerLabel.trim() ? line.speaker.ownerLabel : undefined;
    const showAvatar = line.showAvatar ?? speakerAvatars;
    const ownerAsset = showAvatar && label && project && line.speaker.ownerAvatar ? getAsset(project, line.speaker.ownerAvatar) : undefined;
    const ownerAvatar = ownerAsset ? { path: ownerAsset.path, crop: AVATAR_CROPS[ownerAsset.path] } : undefined;
    return {
      id: line.id,
      text: line.text,
      label,
      ownerAvatar,
      maxWidth: Math.max(1, Math.min(anchor.maxWidth, safeWidth)),
      align: anchor.align,
      fill: line.speaker.color.bubbleFill,
      textColor: line.speaker.color.bubbleText,
      labelColor: line.speaker.color.label,
    };
  });
}

/** Changes whenever anything that affects measured sizes changes (colors excluded). */
export function measureKey(specs: BubbleSpec[], format: FormatId, locale: Locale): string {
  return JSON.stringify([format, locale, specs.map((s) => [s.id, s.text, s.label ?? null, Boolean(s.ownerAvatar), s.maxWidth, s.align])]);
}
