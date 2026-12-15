import fs from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { AVATAR_CROPS, type AvatarCrop } from '../src/compositions/thread/museChat/tokens';
import type { Asset, Project } from '../src/engine/schema';
import { getAsset } from '../src/engine/timeline';

export interface AvatarAuditThresholds {
  /** Minimum fraction (0..1) of non-white foreground pixels inside the inscribed circle. */
  minCoverage: number;
  /** Maximum Euclidean distance (0..0.5) of foreground center-of-mass from (0.5, 0.5). */
  maxCenterOffset: number;
  /** Maximum difference between left and right circle-rim margins across the central band. */
  maxHorizontalMarginImbalance: number;
  /** Maximum difference between top and bottom circle-rim margins across the central band. */
  maxVerticalMarginImbalance: number;
  /** Edge margin at or below this fraction counts as clipped against the circular rim. */
  clippedEdgeThreshold: number;
  /** Opposite horizontal whitespace at or above this fraction while the near side is clipped triggers imbalance. */
  oppositeHorizontalWhitespace: number;
  /** Opposite vertical whitespace at or above this fraction while the near side is clipped triggers imbalance. */
  oppositeVerticalWhitespace: number;
}

export const AVATAR_AUDIT_THRESHOLDS: AvatarAuditThresholds = {
  minCoverage: 0.55,
  maxCenterOffset: 0.12,
  maxHorizontalMarginImbalance: 0.18,
  maxVerticalMarginImbalance: 0.24,
  clippedEdgeThreshold: 0.03,
  oppositeHorizontalWhitespace: 0.18,
  oppositeVerticalWhitespace: 0.24,
};

export interface AvatarAnalyzeOptions {
  /** Sampling resolution along each axis of the inscribed circle (default 128). */
  sampleGrid: number;
  /** Effective RGB channel value (after white-compositing alpha) at or above which a pixel is background (default 244). */
  whiteThreshold: number;
  /** Alpha below this value is treated as transparent background (default 24). */
  alphaThreshold: number;
}

export const DEFAULT_AVATAR_ANALYZE_OPTIONS: AvatarAnalyzeOptions = {
  sampleGrid: 128,
  whiteThreshold: 244,
  alphaThreshold: 24,
};

export interface AvatarMargins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface AvatarMetrics {
  coverage: number;
  centerOfMass: { x: number; y: number };
  centerOffset: number;
  margins: AvatarMargins;
  horizontalImbalance: number;
  verticalImbalance: number;
  circleSamples: number;
  foregroundSamples: number;
}

export type AvatarIssueCode =
  | 'avatar-missing-file'
  | 'avatar-low-coverage'
  | 'avatar-off-center'
  | 'avatar-edge-imbalance';

export interface AvatarIssue {
  code: AvatarIssueCode;
  message: string;
}

export interface ReferencedAvatarAsset {
  asset: Asset;
  refs: string[];
}

export interface AvatarFileAudit {
  assetId: string;
  path: string;
  refs: string[];
  crop?: AvatarCrop;
  metrics?: AvatarMetrics;
  issues: AvatarIssue[];
}

/** Returns true when a pixel is transparent or near-white studio background. */
export function isBackgroundPixel(
  r: number,
  g: number,
  b: number,
  a: number,
  whiteThreshold = DEFAULT_AVATAR_ANALYZE_OPTIONS.whiteThreshold,
  alphaThreshold = DEFAULT_AVATAR_ANALYZE_OPTIONS.alphaThreshold,
): boolean {
  if (a < alphaThreshold) return true;
  const alpha = a / 255;
  const inv = 1 - alpha;
  const effR = r * alpha + 255 * inv;
  const effG = g * alpha + 255 * inv;
  const effB = b * alpha + 255 * inv;
  return effR >= whiteThreshold && effG >= whiteThreshold && effB >= whiteThreshold;
}

function secondSmallest(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(1, sorted.length - 1)]!;
}

/**
 * Samples an avatar PNG through the exact `object-fit: cover` + `AVATAR_CROPS` circular mask
 * transform used by `MuseAvatar` and `CardMarkLockup`, returning fill, center-of-mass, and
 * opposite-edge rim margin metrics inside the inscribed circle.
 */
export function analyzeAvatarPng(
  png: Pick<PNG, 'width' | 'height' | 'data'>,
  crop?: AvatarCrop,
  options?: Partial<AvatarAnalyzeOptions>,
): AvatarMetrics {
  const opts: AvatarAnalyzeOptions = { ...DEFAULT_AVATAR_ANALYZE_OPTIONS, ...options };
  const n = Math.max(16, Math.round(opts.sampleGrid));
  const coverSize = Math.min(png.width, png.height);
  const coverX0 = (png.width - coverSize) / 2;
  const coverY0 = (png.height - coverSize) / 2;

  const fgMask = new Uint8Array(n * n);
  let circleSamples = 0;
  let foregroundSamples = 0;
  let sumU = 0;
  let sumV = 0;

  for (let iy = 0; iy < n; iy++) {
    const v = (iy + 0.5) / n;
    const dv = v - 0.5;
    for (let ix = 0; ix < n; ix++) {
      const u = (ix + 0.5) / n;
      const du = u - 0.5;
      if (du * du + dv * dv > 0.25) continue;
      circleSamples++;

      const px = crop ? crop.x + du / crop.zoom : u;
      const py = crop ? crop.y + dv / crop.zoom : v;
      if (px < 0 || px >= 1 || py < 0 || py >= 1) continue;

      const sx = Math.min(png.width - 1, Math.max(0, Math.floor(coverX0 + px * coverSize)));
      const sy = Math.min(png.height - 1, Math.max(0, Math.floor(coverY0 + py * coverSize)));
      const idx = (sy * png.width + sx) * 4;
      const r = png.data[idx]!;
      const g = png.data[idx + 1]!;
      const b = png.data[idx + 2]!;
      const a = png.data[idx + 3]!;

      if (!isBackgroundPixel(r, g, b, a, opts.whiteThreshold, opts.alphaThreshold)) {
        fgMask[iy * n + ix] = 1;
        foregroundSamples++;
        sumU += u;
        sumV += v;
      }
    }
  }

  const coverage = circleSamples > 0 ? foregroundSamples / circleSamples : 0;
  const comX = foregroundSamples > 0 ? sumU / foregroundSamples : 0.5;
  const comY = foregroundSamples > 0 ? sumV / foregroundSamples : 0.5;
  const centerOffset = Math.hypot(comX - 0.5, comY - 0.5);

  // Measure chord-relative rim clearances across the central 50% band on each axis so
  // off-center or half-cropped faces cannot hide behind a corner prop (e.g. laptop edge).
  const rowLeftMargins: number[] = [];
  const rowRightMargins: number[] = [];
  for (let iy = 0; iy < n; iy++) {
    const v = (iy + 0.5) / n;
    if (v < 0.25 || v > 0.75) continue;
    const halfChord = Math.sqrt(Math.max(0, 0.25 - (v - 0.5) * (v - 0.5)));
    const uLeftRim = 0.5 - halfChord;
    const uRightRim = 0.5 + halfChord;

    let count = 0;
    let firstIx = -1;
    let lastIx = -1;
    const rowOff = iy * n;
    for (let ix = 0; ix < n; ix++) {
      if (fgMask[rowOff + ix]) {
        count++;
        if (firstIx < 0) firstIx = ix;
        lastIx = ix;
      }
    }
    if (count < 2) continue;
    const firstU = (firstIx + 0.5) / n;
    const lastU = (lastIx + 0.5) / n;
    rowLeftMargins.push(Math.max(0, firstU - uLeftRim));
    rowRightMargins.push(Math.max(0, uRightRim - lastU));
  }

  const colTopMargins: number[] = [];
  const colBotMargins: number[] = [];
  for (let ix = 0; ix < n; ix++) {
    const u = (ix + 0.5) / n;
    if (u < 0.25 || u > 0.75) continue;
    const halfChord = Math.sqrt(Math.max(0, 0.25 - (u - 0.5) * (u - 0.5)));
    const vTopRim = 0.5 - halfChord;
    const vBotRim = 0.5 + halfChord;

    let count = 0;
    let firstIy = -1;
    let lastIy = -1;
    for (let iy = 0; iy < n; iy++) {
      if (fgMask[iy * n + ix]) {
        count++;
        if (firstIy < 0) firstIy = iy;
        lastIy = iy;
      }
    }
    if (count < 2) continue;
    const firstV = (firstIy + 0.5) / n;
    const lastV = (lastIy + 0.5) / n;
    colTopMargins.push(Math.max(0, firstV - vTopRim));
    colBotMargins.push(Math.max(0, vBotRim - lastV));
  }

  const margins: AvatarMargins = {
    left: secondSmallest(rowLeftMargins, 0.5),
    right: secondSmallest(rowRightMargins, 0.5),
    top: secondSmallest(colTopMargins, 0.5),
    bottom: secondSmallest(colBotMargins, 0.5),
  };

  return {
    coverage,
    centerOfMass: { x: comX, y: comY },
    centerOffset,
    margins,
    horizontalImbalance: Math.abs(margins.left - margins.right),
    verticalImbalance: Math.abs(margins.top - margins.bottom),
    circleSamples,
    foregroundSamples,
  };
}

function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

/** Evaluates circular avatar metrics against the polish QA thresholds. */
export function evaluateAvatarMetrics(
  metrics: AvatarMetrics,
  label: string,
  overrides?: Partial<AvatarAuditThresholds>,
): AvatarIssue[] {
  const t: AvatarAuditThresholds = { ...AVATAR_AUDIT_THRESHOLDS, ...overrides };
  const issues: AvatarIssue[] = [];

  if (metrics.coverage < t.minCoverage) {
    issues.push({
      code: 'avatar-low-coverage',
      message: `${label}: circular non-white foreground coverage is ${pct(metrics.coverage)} (minimum ${pct(t.minCoverage)}). Re-extract with scripts/extract-avatar.ts so the head fills ~78-84% of the circle.`,
    });
  }

  if (metrics.centerOffset > t.maxCenterOffset) {
    issues.push({
      code: 'avatar-off-center',
      message: `${label}: circular foreground center-of-mass is (${metrics.centerOfMass.x.toFixed(3)}, ${metrics.centerOfMass.y.toFixed(3)}), offset ${metrics.centerOffset.toFixed(3)} from (0.500, 0.500) (maximum ${t.maxCenterOffset.toFixed(2)}). Re-center with scripts/extract-avatar.ts.`,
    });
  }

  const horizClippedAgainstVoid =
    Math.min(metrics.margins.left, metrics.margins.right) <= t.clippedEdgeThreshold &&
    Math.max(metrics.margins.left, metrics.margins.right) >= t.oppositeHorizontalWhitespace;
  const vertClippedAgainstVoid =
    Math.min(metrics.margins.top, metrics.margins.bottom) <= t.clippedEdgeThreshold &&
    Math.max(metrics.margins.top, metrics.margins.bottom) >= t.oppositeVerticalWhitespace;

  const badHoriz = metrics.horizontalImbalance > t.maxHorizontalMarginImbalance || horizClippedAgainstVoid;
  const badVert = metrics.verticalImbalance > t.maxVerticalMarginImbalance || vertClippedAgainstVoid;

  if (badHoriz || badVert) {
    const reasons: string[] = [];
    if (badHoriz) {
      reasons.push(
        `L/R margins ${pct(metrics.margins.left)} vs ${pct(metrics.margins.right)} (diff ${pct(metrics.horizontalImbalance)}, max ${pct(t.maxHorizontalMarginImbalance)})`,
      );
    }
    if (badVert) {
      reasons.push(
        `T/B margins ${pct(metrics.margins.top)} vs ${pct(metrics.margins.bottom)} (diff ${pct(metrics.verticalImbalance)}, max ${pct(t.maxVerticalMarginImbalance)})`,
      );
    }
    issues.push({
      code: 'avatar-edge-imbalance',
      message: `${label}: unbalanced opposite-edge circular margins (${reasons.join('; ')}) — subject is clipped against empty opposite whitespace. Re-extract with scripts/extract-avatar.ts.`,
    });
  }

  return issues;
}

/** Collects every avatar asset actively referenced by project participants or enabled CardBeat marks. */
export function collectReferencedAvatarAssets(project: Project): ReferencedAvatarAsset[] {
  const byId = new Map<string, ReferencedAvatarAsset>();
  const addRef = (assetId: string, ref: string) => {
    const asset = getAsset(project, assetId);
    if (!asset) return;
    const existing = byId.get(asset.id);
    if (existing) {
      if (!existing.refs.includes(ref)) existing.refs.push(ref);
      return;
    }
    byId.set(asset.id, { asset, refs: [ref] });
  };

  for (const participant of project.participants) {
    const who = participant.displayName || participant.id;
    if (participant.avatar) addRef(participant.avatar, `participant "${who}"`);
    if (participant.ownerAvatar) addRef(participant.ownerAvatar, `participant "${who}" owner`);
  }

  for (const beat of project.beats) {
    if (beat.enabled === false) continue;
    if (beat.type === 'card') {
      if (beat.mark?.assets?.length) {
        for (const assetId of beat.mark.assets) {
          addRef(assetId, `card "${beat.id}" mark`);
        }
      }
      if (beat.connection) {
        addRef(beat.connection.left.personAvatar, `card "${beat.id}" connection left person`);
        addRef(beat.connection.left.museAvatar, `card "${beat.id}" connection left Muse`);
        addRef(beat.connection.right.personAvatar, `card "${beat.id}" connection right person`);
        addRef(beat.connection.right.museAvatar, `card "${beat.id}" connection right Muse`);
      }
    }
  }

  return [...byId.values()];
}

/** Audits one avatar PNG file on disk with optional `AVATAR_CROPS` framing. */
export async function auditAvatarFile(
  absPath: string,
  repoRelPath: string,
  label: string,
  crop?: AvatarCrop,
  thresholds?: Partial<AvatarAuditThresholds>,
): Promise<{ metrics?: AvatarMetrics; issues: AvatarIssue[] }> {
  let buf: Buffer;
  try {
    buf = await fs.readFile(absPath);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      issues: [
        {
          code: 'avatar-missing-file',
          message: `${label}: avatar file "${repoRelPath}" could not be read (${detail}).`,
        },
      ],
    };
  }

  let png: PNG;
  try {
    png = PNG.sync.read(buf);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      issues: [
        {
          code: 'avatar-missing-file',
          message: `${label}: avatar file "${repoRelPath}" is not a valid PNG (${detail}).`,
        },
      ],
    };
  }

  const metrics = analyzeAvatarPng(png, crop);
  return { metrics, issues: evaluateAvatarMetrics(metrics, label, thresholds) };
}

/** Audits all referenced PNG avatars in a project using `AVATAR_CROPS` from museChat tokens. */
export async function auditProjectAvatars(
  project: Project,
  repoRoot: string,
  thresholds?: Partial<AvatarAuditThresholds>,
): Promise<AvatarFileAudit[]> {
  const referenced = collectReferencedAvatarAssets(project);
  const results: AvatarFileAudit[] = [];

  for (const { asset, refs } of referenced) {
    const normalizedPath = asset.path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalizedPath.toLowerCase().endsWith('.png')) continue;
    const absPath = path.resolve(repoRoot, normalizedPath);
    const crop = AVATAR_CROPS[normalizedPath];
    const label = `${asset.id} (${normalizedPath}; used by ${refs.join(', ')})`;
    const { metrics, issues } = await auditAvatarFile(absPath, normalizedPath, label, crop, thresholds);
    results.push({ assetId: asset.id, path: normalizedPath, refs, crop, metrics, issues });
  }

  return results;
}
