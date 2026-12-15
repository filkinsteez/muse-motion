import type { Asset, CardBeat, Conversation, FormatId, Line, Locale, LocaleOverrides, Participant, Project } from '../../engine/schema';
import { getCardHeadline } from '../../engine/timeline';

export { getCardHeadline };

export interface Timing {
  inFrame: number;
  outFrame?: number;
}

export function emptyOverrides(): LocaleOverrides {
  return { text: {}, timing: {}, participants: {}, strings: {} };
}

export function ensureLocale(project: Project, locale: Locale): LocaleOverrides {
  const existing = project.locales[locale];
  if (existing) {
    existing.text ??= {};
    existing.timing ??= {};
    existing.participants ??= {};
    existing.strings ??= {};
    return existing;
  }
  const created = emptyOverrides();
  project.locales[locale] = created;
  return created;
}

export function isBaseLocale(project: Project, locale: Locale): boolean {
  return locale === project.defaultLocale;
}

export function findConversation(project: Project, id: string | undefined): Conversation | undefined {
  return id ? project.conversations.find((c) => c.id === id) : undefined;
}

export function findLine(project: Project, conversationId: string, lineId: string): Line | undefined {
  return findConversation(project, conversationId)?.lines.find((l) => l.id === lineId);
}

export function findParticipant(project: Project, id: string | undefined): Participant | undefined {
  return id ? project.participants.find((p) => p.id === id) : undefined;
}

// ---------- timing ----------

export function effectiveTiming(project: Project, locale: Locale, line: Line): Timing & { overridden: boolean } {
  if (!isBaseLocale(project, locale)) {
    const o = project.locales[locale]?.timing?.[line.id];
    if (o) return { inFrame: o.inFrame, outFrame: o.outFrame, overridden: true };
  }
  return { inFrame: line.inFrame, outFrame: line.outFrame, overridden: false };
}

/** Writes base timing in the default locale, otherwise the locale's timing override. */
export function setTiming(project: Project, locale: Locale, conversationId: string, lineId: string, t: Timing): void {
  const inFrame = Math.max(0, Math.round(t.inFrame));
  const outFrame = t.outFrame === undefined ? undefined : Math.max(inFrame + 1, Math.round(t.outFrame));
  if (isBaseLocale(project, locale)) {
    const line = findLine(project, conversationId, lineId);
    if (!line) return;
    line.inFrame = inFrame;
    if (outFrame === undefined) delete line.outFrame;
    else line.outFrame = outFrame;
    return;
  }
  const overrides = ensureLocale(project, locale);
  overrides.timing[lineId] = outFrame === undefined ? { inFrame } : { inFrame, outFrame };
}

// ---------- text ----------

export function overrideText(project: Project, locale: Locale, lineId: string): string | undefined {
  if (isBaseLocale(project, locale)) return undefined;
  return project.locales[locale]?.text?.[lineId];
}

/** Base text in the default locale; otherwise the override (empty → falls back to base). */
export function setText(project: Project, locale: Locale, conversationId: string, lineId: string, text: string): void {
  if (isBaseLocale(project, locale)) {
    const line = findLine(project, conversationId, lineId);
    if (line) line.text = text;
    return;
  }
  const overrides = ensureLocale(project, locale);
  if (text === '') delete overrides.text[lineId];
  else overrides.text[lineId] = text;
}

function normalizeCardHeadlineWords(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Writes a base-locale CardBeat headline edit for `formatId`.
 * - If `beat.headlinesByFormat` exists and only line breaks / whitespace changed, updates just that format's
 *   override so other formats keep their tailored wraps (dropping the override if it matches `beat.text`).
 * - If the wording itself changed (or no per-format overrides exist), writes `beat.text` and clears stale
 *   `headlinesByFormat` overrides so the new copy applies everywhere immediately.
 */
export function setCardHeadline(beat: CardBeat, formatId: FormatId, nextText: string): void {
  const byFormat = beat.headlinesByFormat;
  if (!byFormat || Object.keys(byFormat).length === 0) {
    beat.text = nextText;
    if (byFormat) delete beat.headlinesByFormat;
    return;
  }

  const prevText = getCardHeadline(beat, formatId);
  if (normalizeCardHeadlineWords(nextText) === normalizeCardHeadlineWords(prevText)) {
    if (nextText === beat.text) {
      delete byFormat[formatId];
      if (Object.keys(byFormat).length === 0) delete beat.headlinesByFormat;
    } else {
      byFormat[formatId] = nextText;
    }
    return;
  }

  beat.text = nextText;
  delete beat.headlinesByFormat;
}

// ---------- bubble positions ----------

export interface LinePositionUpdate {
  lineId: string;
  x: number;
  y: number;
}

/**
 * Batch-updates manual `(x, y)` bubble positions for one or more lines in a format.
 * Coordinates are rounded to integer frame px; intended to run inside a single `update()` call
 * so group drags and nudges commit as one undo step.
 */
export function moveLines(
  project: Project,
  conversationId: string,
  formatId: FormatId,
  updates: readonly LinePositionUpdate[],
): void {
  const conv = findConversation(project, conversationId);
  if (!conv) return;
  for (const { lineId, x, y } of updates) {
    const line = conv.lines.find((l) => l.id === lineId);
    if (!line) continue;
    line.positions = { ...(line.positions ?? {}), [formatId]: { x: Math.round(x), y: Math.round(y) } };
  }
}

/** Clears manual `(x, y)` bubble overrides for one or more lines in a format (back to auto-layout). */
export function resetLinePositions(
  project: Project,
  conversationId: string,
  formatId: FormatId,
  lineIds: readonly string[],
): void {
  const conv = findConversation(project, conversationId);
  if (!conv) return;
  for (const lineId of lineIds) {
    const line = conv.lines.find((l) => l.id === lineId);
    if (!line?.positions || !(formatId in line.positions)) continue;
    delete line.positions[formatId];
    if (Object.keys(line.positions).length === 0) delete line.positions;
  }
}

export function clearLineOverrides(project: Project, locale: Locale, lineId: string, what: 'text' | 'timing' | 'both' = 'both'): void {
  const o = project.locales[locale];
  if (!o || isBaseLocale(project, locale)) return;
  if (what !== 'timing') delete o.text[lineId];
  if (what !== 'text') delete o.timing[lineId];
}

/** Removes every locale's overrides for lines that no longer exist. */
export function pruneLineOverrides(project: Project, lineIds: string[]): void {
  for (const o of Object.values(project.locales)) {
    for (const id of lineIds) {
      delete o.text?.[id];
      delete o.timing?.[id];
    }
  }
}

// ---------- participants ----------

export type ParticipantTextField = 'displayName' | 'ownerLabel';

export function participantText(project: Project, locale: Locale, p: Participant, field: ParticipantTextField): { value: string; overridden: boolean } {
  if (!isBaseLocale(project, locale)) {
    const v = project.locales[locale]?.participants?.[p.id]?.[field];
    if (v !== undefined) return { value: v, overridden: true };
  }
  return { value: p[field], overridden: false };
}

export function setParticipantText(project: Project, locale: Locale, participantId: string, field: ParticipantTextField, value: string): void {
  if (isBaseLocale(project, locale)) {
    const p = findParticipant(project, participantId);
    if (p) p[field] = value;
    return;
  }
  const overrides = ensureLocale(project, locale);
  const entry = { ...(overrides.participants[participantId] ?? {}) };
  if (value === '') delete entry[field];
  else entry[field] = value;
  if (Object.keys(entry).length === 0) delete overrides.participants[participantId];
  else overrides.participants[participantId] = entry;
}

// ---------- localized strings (cards, screen titles…) ----------

export function stringOverride(project: Project, locale: Locale, key: string): string | undefined {
  if (isBaseLocale(project, locale)) return undefined;
  return project.locales[locale]?.strings?.[key];
}

export function setStringOverride(project: Project, locale: Locale, key: string, value: string): void {
  if (isBaseLocale(project, locale)) return;
  const overrides = ensureLocale(project, locale);
  if (value === '') delete overrides.strings[key];
  else overrides.strings[key] = value;
}

export const stringKeys = {
  card: (beatId: string) => `card:${beatId}`,
  screen: (beatId: string, index: number, field: 'title' | 'body') => `screen:${beatId}:${index}:${field}`,
  thread: (beatId: string, index: number) => `thread:${beatId}:${index}:title`,
};

const SCREEN_KEY = /^(screen|thread):(.+):(\d+):(title|body)$/;

/** Re-index screen/thread string keys after reordering or deleting a beat's screen states. */
export function remapScreenStrings(project: Project, beatId: string, map: (oldIndex: number) => number | null): void {
  for (const o of Object.values(project.locales)) {
    if (!o.strings) continue;
    const next: Record<string, string> = {};
    for (const [key, value] of Object.entries(o.strings)) {
      const m = SCREEN_KEY.exec(key);
      if (m && m[2] === beatId) {
        const ni = map(Number(m[3]));
        if (ni !== null) next[`${m[1]}:${beatId}:${ni}:${m[4]}`] = value;
      } else next[key] = value;
    }
    o.strings = next;
  }
}

/** Copies a beat's screen/thread strings onto another beat, re-indexed by `map` (null skips one). */
export function copyScreenStrings(project: Project, fromBeatId: string, toBeatId: string, map: (oldIndex: number) => number | null): void {
  for (const o of Object.values(project.locales)) {
    if (!o.strings) continue;
    for (const [key, value] of Object.entries(o.strings)) {
      const m = SCREEN_KEY.exec(key);
      if (!m || m[2] !== fromBeatId) continue;
      const ni = map(Number(m[3]));
      if (ni !== null) o.strings[`${m[1]}:${toBeatId}:${ni}:${m[4]}`] = value;
    }
  }
}

/** Keeps a phone beat's or device overlay's screens in cut order; localized screen strings follow their state. */
export function sortScreenStates(project: Project, targetId: string): void {
  const beat = project.beats.find((x) => x.id === targetId);
  const target = beat?.type === 'phone' ? beat : (project.deviceOverlays ?? []).find((x) => x.id === targetId);
  if (!target) return;
  const order = target.screen.map((s, i) => ({ s, i })).sort((a, z) => a.s.atFrame - z.s.atFrame || a.i - z.i);
  if (order.every((o, i) => o.i === i)) return;
  const newIndex = new Map(order.map((o, i) => [o.i, i]));
  target.screen = order.map((o) => o.s);
  remapScreenStrings(project, targetId, (old) => newIndex.get(old) ?? old);
}

/** Copy (or drop, when `toBeatId` is null) every localized string that belongs to a beat. */
export function copyBeatStrings(project: Project, fromBeatId: string, toBeatId: string | null): void {
  for (const o of Object.values(project.locales)) {
    if (!o.strings) continue;
    for (const [key, value] of Object.entries(o.strings)) {
      let rest: string | null = null;
      if (key === `card:${fromBeatId}`) rest = '';
      else {
        const m = SCREEN_KEY.exec(key);
        if (m && m[2] === fromBeatId) rest = `${m[1]}|${m[3]}:${m[4]}`;
      }
      if (rest === null) continue;
      if (toBeatId === null) {
        delete o.strings[key];
        continue;
      }
      if (rest === '') o.strings[`card:${toBeatId}`] = value;
      else {
        const [kind, tail] = rest.split('|');
        o.strings[`${kind}:${toBeatId}:${tail}`] = value;
      }
    }
  }
}

// ---------- assets ----------

/** Every place an asset id is referenced, for delete guards and re-sync remaps. */
export function assetUsages(project: Project, assetId: string): string[] {
  const uses: string[] = [];
  for (const b of project.beats) {
    const name = b.label || b.id;
    if (b.type === 'scene' && b.plate === assetId) uses.push(`${name} plate`);
    if (b.type === 'card') {
      if (b.plate === assetId) uses.push(`${name} plate`);
      if (b.mark?.assets.includes(assetId)) uses.push(`${name} mark`);
    }
    if (b.type === 'phone') {
      if (b.device.kind === 'asset' && b.device.asset === assetId) uses.push(`${name} device`);
      if (b.device.kind === 'webgl3d' && b.device.modelAsset === assetId) uses.push(`${name} 3D model`);
      if (b.background.asset === assetId) uses.push(`${name} background`);
      b.screen.forEach((s, i) => {
        if ((s.kind === 'image' || s.kind === 'video') && s.asset === assetId) uses.push(`${name} screen ${i + 1}`);
      });
    }
  }
  for (const o of project.deviceOverlays ?? []) {
    const name = o.label || o.id;
    if (o.device.kind === 'asset' && o.device.asset === assetId) uses.push(`${name} device`);
    if (o.device.kind === 'webgl3d' && o.device.modelAsset === assetId) uses.push(`${name} 3D model`);
    o.screen.forEach((s, i) => {
      if ((s.kind === 'image' || s.kind === 'video') && s.asset === assetId) uses.push(`${name} screen ${i + 1}`);
    });
  }
  for (const p of project.participants) if (p.avatar === assetId) uses.push(`${p.displayName} avatar`);
  return uses;
}

export function remapAssetReferences(project: Project, fromId: string, toId: string): void {
  if (fromId === toId) return;
  for (const b of project.beats) {
    if (b.type === 'scene' && b.plate === fromId) b.plate = toId;
    if (b.type === 'card') {
      if (b.plate === fromId) b.plate = toId;
      if (b.mark?.assets.includes(fromId)) {
        b.mark = { ...b.mark, assets: b.mark.assets.map((id) => (id === fromId ? toId : id)) };
      }
    }
    if (b.type === 'phone') {
      if (b.device.kind === 'asset' && b.device.asset === fromId) b.device.asset = toId;
      if (b.device.kind === 'webgl3d' && b.device.modelAsset === fromId) b.device.modelAsset = toId;
      if (b.background.asset === fromId) b.background.asset = toId;
      for (const s of b.screen) if ((s.kind === 'image' || s.kind === 'video') && s.asset === fromId) s.asset = toId;
    }
  }
  for (const o of project.deviceOverlays ?? []) {
    if (o.device.kind === 'asset' && o.device.asset === fromId) o.device.asset = toId;
    if (o.device.kind === 'webgl3d' && o.device.modelAsset === fromId) o.device.modelAsset = toId;
    for (const s of o.screen) if ((s.kind === 'image' || s.kind === 'video') && s.asset === fromId) s.asset = toId;
  }
  for (const p of project.participants) if (p.avatar === fromId) p.avatar = toId;
}

/** A device asset that's a 3D model (.glb/.gltf) rather than a 2D phone frame. */
export function isModelAsset(asset: Asset): boolean {
  return /\.(glb|gltf)$/i.test(asset.path);
}

/** Newest import first; same or missing timestamps keep later-added assets first. Missing dates sort as oldest. */
export function newestFirst(assets: Asset[]): Asset[] {
  const time = (a: Asset) => {
    const t = a.source.importedAt ? Date.parse(a.source.importedAt) : NaN;
    return Number.isNaN(t) ? -Infinity : t;
  };
  return assets
    .map((a, i) => ({ a, i, t: time(a) }))
    .sort((x, y) => (x.t === y.t ? y.i - x.i : y.t - x.t))
    .map((x) => x.a);
}
