// Reusable Vignette Polish & Framing QA audit across formats and locales.
// Usage: npm run polish -- projects/*.muse.json [--formats 9x16,16x9] [--locales all] [--no-browser] [--strict] [--json]
import { realpathSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Browser } from 'playwright';
import { deviceLayout } from '../src/compositions/device/geometry';
import { phonePunchIn, resolvePunchInForFormat } from '../src/compositions/device/motion';
import { PHONE_3D_ASPECT, resolveTurn } from '../src/compositions/device3d/specs';
import { spaceBuildEndFrame } from '../src/compositions/space/animation';
import { DEFAULT_SPACE } from '../src/compositions/space/spaces';
import type { BubbleBox, FontStatus, Warning } from '../src/engine/contracts';
import { getPhoneRest } from '../src/engine/defaults';
import { getFormat, type FormatSpec } from '../src/engine/formats';
import { phoneRestRect } from '../src/engine/geometry';
import { isCJKLocale, listLocales } from '../src/engine/locale';
import {
  parseProject,
  type CardBeat,
  type FormatId,
  type Locale,
  type PhoneBeat,
  type Project,
  type Rect,
} from '../src/engine/schema';
import { buildTimeline, deviceOverlayAsPhoneBeat, isWordmarkRevealCard, localizedString } from '../src/engine/timeline';
import { phoneHoldEndFrame, validate } from '../src/engine/validate';
import { REPO_ROOT } from '../server/render/paths';
import { startRenderServer, type RenderServer } from '../server/render/viteServer';
import { auditProjectAvatars } from './avatarAudit';
import { resolveProjectArgs } from './glob';

const USAGE = `Audit Muse vignettes for framing, 3D hero tilt, Space payoff completeness, tagline consistency, circular avatars, and bubble layout.

Usage:
  npm run polish -- <project.muse.json | glob | folder> [...] [options]

Options:
  --formats 9x16,16x9         Formats to audit (default: 9x16,16x9; "all" = every project format)
  --locales all|en-US,ja-JP   Locales to audit (default: all locales present in each project)
  --no-browser                Skip Playwright bubble-box measurement (static checks only)
  --strict                    Exit 1 if any error or warning remains
  --strict-reading            Also fail --strict on reading-speed info notices
  --json                      Output machine-readable JSON report
  -h, --help                  Show this help`;

const OPTIONS = {
  formats: { type: 'string' },
  locales: { type: 'string' },
  'no-browser': { type: 'boolean', default: false },
  strict: { type: 'boolean', default: false },
  'strict-reading': { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
} as const;

export const CANONICAL_END_TAGLINES: Record<string, string> = {
  'en-US': 'Bring your people and plans together with Muse Network.',
  'ja-JP': 'Muse Networkで、大切な人と予定をひとつに。',
  'de-DE': 'Gemeinsam mehr erledigen – mit Muse.',
};

export const CANONICAL_SHARED_SPACES_END_TAGLINES: Record<string, string> = {
  'en-US': 'Bring your people and your plans together, with Muse Shared Spaces.',
};

const ACCEPTED_END_TAGLINES: Record<string, readonly string[]> = {
  'en-US': [CANONICAL_END_TAGLINES['en-US'], 'Keep your business moving with Muse Network.'],
};

const ACCEPTED_SHARED_SPACES_END_TAGLINES: Record<string, readonly string[]> = {
  'en-US': [
    'Bring your people and your plans together, with Muse Shared Spaces.',
    'Bring your people and your plans together with Muse Shared Spaces.',
  ],
};

function normalizeTagline(text: string, locale: Locale): string {
  if (isCJKLocale(locale)) {
    return text
      .replace(/[ \t]*\{\{plate2?\}\}[ \t]*/g, '')
      .replace(/\r?\n/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return text
    .replace(/[ \t]*\{\{plate2?\}\}[ \t]*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

type Severity = 'error' | 'warning' | 'info';
type Category = 'payoff' | 'framing' | '3d' | 'tagline' | 'bubbles' | 'avatars' | 'reading' | 'validate';

export interface PolishFinding {
  severity: Severity;
  category: Category;
  code: string;
  beatId?: string;
  format?: FormatId;
  locale?: Locale;
  message: string;
}

export interface ProjectAudit {
  file: string;
  id: string;
  name: string;
  revision: number;
  fps: number;
  durationFrames: number;
  durationSeconds: number;
  formats: FormatId[];
  locales: Locale[];
  findings: PolishFinding[];
}

class UsageError extends Error {}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function parseList(value: string | undefined): string[] | undefined {
  if (!value) return undefined;
  const list = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

function displayPath(file: string): string {
  const rel = path.relative(process.cwd(), file);
  return rel && !rel.startsWith('..') ? rel : file;
}

function screenRectForRest(project: Project, beat: PhoneBeat, rest: { cx: number; cy: number; height: number }, format: FormatSpec): Rect {
  if (beat.device.kind === 'webgl3d') {
    const body = phoneRestRect(rest, PHONE_3D_ASPECT);
    // Procedural CAD phone border ratio: 2.315 mm / 71.5 mm ≈ 3.24% width per side, 1.55% height per side.
    const padX = body.width * 0.0324;
    const padY = body.height * 0.0155;
    return { x: body.x + padX, y: body.y + padY, width: body.width - padX * 2, height: body.height - padY * 2 };
  }
  const restRect = phoneRestRect(rest, PHONE_3D_ASPECT);
  const layout = deviceLayout(project, beat, format);
  const baseBody = layout.body;
  const scaleX = baseBody.width > 0 ? restRect.width / baseBody.width : 1;
  const scaleY = baseBody.height > 0 ? restRect.height / baseBody.height : 1;
  return {
    x: restRect.x + (layout.screen.x - baseBody.x) * scaleX,
    y: restRect.y + (layout.screen.y - baseBody.y) * scaleY,
    width: layout.screen.width * scaleX,
    height: layout.screen.height * scaleY,
  };
}

function phoneSurfaces(project: Project): { beat: PhoneBeat; isOverlay: boolean }[] {
  const tl = buildTimeline(project);
  const out: { beat: PhoneBeat; isOverlay: boolean }[] = [];
  for (const { beat } of tl.beats) {
    if (beat.type === 'phone') {
      out.push({ beat, isOverlay: false });
    } else if (beat.type === 'card' && beat.phone) {
      out.push({
        beat: {
          id: beat.id,
          label: beat.label,
          durationFrames: beat.durationFrames,
          enabled: beat.enabled,
          type: 'phone',
          device: beat.phone.device,
          entrance: beat.phone.entrance,
          exit: beat.phone.exit,
          punchIn: beat.phone.punchIn,
          layout: beat.phone.layout,
          screen: beat.phone.screen,
          screenStartFrame: beat.phone.screenStartFrame,
          background: { kind: 'transparent' },
          contactShadow: beat.phone.contactShadow,
        },
        isOverlay: true,
      });
    }
  }
  for (const ro of tl.deviceOverlays) {
    out.push({ beat: deviceOverlayAsPhoneBeat(ro.overlay), isOverlay: true });
  }
  return out;
}

function auditPayoffCompleteness(project: Project, findings: PolishFinding[]): void {
  for (const { beat } of phoneSurfaces(project)) {
    const holdEnd = phoneHoldEndFrame(beat);
    beat.screen.forEach((state, idx) => {
      if (state.kind !== 'space' || state.animate === false) return;
      const space = state.space ?? DEFAULT_SPACE;
      const buildEnd = spaceBuildEndFrame(space, project.fps, { showInvitations: state.showInvitations, flow: state.flow });
      const finishAt = beat.screenStartFrame + (state.buildStart ?? 0) + buildEnd;
      const holdAfter = holdEnd - finishAt;
      if (holdAfter < 0) {
        findings.push({
          severity: 'error',
          category: 'payoff',
          code: 'payoff-truncated',
          beatId: beat.id,
          message: `${beat.id} (${space}): Space animation finishes at f${finishAt} (${(finishAt / project.fps).toFixed(2)}s) but beat holds only to f${holdEnd} (${(holdEnd / project.fps).toFixed(2)}s; short by ${-holdAfter}f). Lengthen durationFrames or adjust screen[${idx}].buildStart.`,
        });
      } else if (holdAfter < Math.round(project.fps * 0.2)) {
        findings.push({
          severity: 'warning',
          category: 'payoff',
          code: 'payoff-hold-tight',
          beatId: beat.id,
          message: `${beat.id} (${space}): Space finishes at f${finishAt} with only ${holdAfter}f (${(holdAfter / project.fps).toFixed(2)}s) of settled hold before cut at f${holdEnd}.`,
        });
      }
    });
  }
}

function auditPhoneFramingAnd3D(project: Project, formats: FormatId[], findings: PolishFinding[]): void {
  for (const { beat, isOverlay } of phoneSurfaces(project)) {
    const hasSpace = beat.screen.some((s) => s.kind === 'space');
    const hasThread = beat.screen.some((s) => s.kind === 'thread');
    const hasPunch = Boolean(beat.punchIn);

    for (const fmtId of formats) {
      const fmt = getFormat(fmtId);
      const rest = getPhoneRest(beat, fmt);
      const restBody = phoneRestRect(rest, PHONE_3D_ASPECT);
      const restScreen = screenRectForRest(project, beat, rest, fmt);

      if (hasPunch && beat.punchIn && !hasSpace) {
        // Wide hero shot before punch-in should fit comfortably inside the canvas without clipping.
        // Exception: in 16x9 widescreen, bottom-focused request-phone close-ups intentionally crop the
        // top bezel above y=0 so the chat composer and messages read large; require horizontal bounds,
        // bottom bezel, and the active lower chat region (56%..90% of screen height) to stay inside 1920x1080.
        // Device overlays also intentionally allow rising bottom overflow (top 1/3..1/2 rising from bottom edge).
        const tol = 2;
        const allowTopCrop16x9 = fmtId === '16x9' && hasThread;
        if (allowTopCrop16x9) {
          const restMsgTop = restScreen.y + restScreen.height * 0.56;
          const restMsgBot = restScreen.y + restScreen.height * 0.90;
          const outH = restBody.x < -tol || restBody.x + restBody.width > fmt.width + tol;
          const outBottomBezel = !isOverlay && restBody.y + restBody.height > fmt.height + tol;
          const outChat = restMsgTop < -8 || restMsgBot > fmt.height + 8;
          if (outH || outBottomBezel || outChat) {
            findings.push({
              severity: 'error',
              category: 'framing',
              code: 'phone-rest-clipped',
              beatId: beat.id,
              format: fmtId,
              message: `${beat.id} (${fmtId}): resting bottom-focused close-up (cy=${rest.cy}, h=${rest.height}, body bottom=${Math.round(restBody.y + restBody.height)}, msg y=${Math.round(restMsgTop)}..${Math.round(restMsgBot)}) clips chat or bottom bezel outside ${fmt.width}x${fmt.height}.`,
            });
          }
        } else if (
          restBody.y < -tol ||
          (!isOverlay && restBody.y + restBody.height > fmt.height + tol) ||
          (isOverlay && restBody.y >= fmt.height - 120) ||
          restBody.x < -tol ||
          restBody.x + restBody.width > fmt.width + tol
        ) {
          findings.push({
            severity: 'error',
            category: 'framing',
            code: 'phone-rest-clipped',
            beatId: beat.id,
            format: fmtId,
            message: `${beat.id} (${fmtId}): resting phone (cy=${rest.cy}, h=${rest.height}, body y=${Math.round(restBody.y)}..${Math.round(restBody.y + restBody.height)}) clips outside ${fmt.width}x${fmt.height}.`,
          });
        }

        // Check punched-in framing at settled post-cut frame.
        const resolved = resolvePunchInForFormat(beat.punchIn, fmtId);
        const settledFrame = Math.max(beat.punchIn.startFrame + (beat.punchIn.easeFrames ?? 14) + 2, beat.durationFrames - 1);
        const punch = phonePunchIn(beat, settledFrame, restBody, fmtId);
        const effRest = { cx: rest.cx + punch.offsetX, cy: rest.cy + punch.offsetY, height: rest.height * punch.scale };
        const effBody = phoneRestRect(effRest, PHONE_3D_ASPECT);
        const effScreen = screenRectForRest(project, beat, effRest, fmt);

        // For museChat request phones, ensure the lower chat window (messages + reply + composer: ~56%..90% of screen height)
        // stays visible inside the frame and horizontally inside canvas bounds (and for 16x9 bottom-focused close-ups, the bottom bezel stays inside).
        if (hasThread) {
          const msgTop = effScreen.y + effScreen.height * 0.56;
          const msgBot = effScreen.y + effScreen.height * 0.90;
          const outH = effScreen.x < -12 || effScreen.x + effScreen.width > fmt.width + 12;
          const outV = msgTop < -8 || msgBot > fmt.height + 8;
          const outBottomBezel16x9 = !isOverlay && fmtId === '16x9' && effBody.y + effBody.height > fmt.height + 12;
          if (outH || outV || outBottomBezel16x9) {
            findings.push({
              severity: 'error',
              category: 'framing',
              code: 'punchin-clipped',
              beatId: beat.id,
              format: fmtId,
              message: `${beat.id} (${fmtId}): punched-in screen (scale=${resolved.scale}, focusY=${resolved.focusY}, screen x=${Math.round(effScreen.x)}..${Math.round(effScreen.x + effScreen.width)}, msg y=${Math.round(msgTop)}..${Math.round(msgBot)}, body bottom=${Math.round(effBody.y + effBody.height)}) clips active chat area or bottom bezel in ${fmt.width}x${fmt.height}.`,
            });
          }
          // In widescreen 16x9, bottom-focused close-ups intentionally zoom to ~2.0x frame height so chat reads large;
          // flag excessive over-zooming beyond 2.15x canvas height where text and margins feel cramped.
          if (fmtId === '16x9' && effRest.height > fmt.height * 2.15) {
            findings.push({
              severity: 'warning',
              category: 'framing',
              code: 'punchin-overzoomed-16x9',
              beatId: beat.id,
              format: fmtId,
              message: `${beat.id} (16x9): punched-in phone height (${Math.round(effRest.height)}px) exceeds 2.15x frame height (${fmt.height}px); tune punchIn.formats['16x9'].`,
            });
          }
        }

        // Check 3D hero tilt on WebGL3D punch-in (allow gentle square-to-camera push-in zoom on thread payoff phones
        // and dead-square 0°/0°/0° product demos for Shared Spaces).
        const isGentleSquarePushIn =
          hasThread && beat.punchIn.mode === 'zoom' && resolved.scale <= 1.1 && beat.punchIn.startFrame === 0;
        const isSharedSpacesDemo = /shared[- ]spaces/i.test(project.id);
        if (beat.device.kind === 'webgl3d' && !isGentleSquarePushIn && !isSharedSpacesDemo) {
          const tiltMag = Math.abs(resolved.yawDeg) + Math.abs(resolved.pitchDeg) + Math.abs(resolved.rollDeg);
          if (tiltMag < 0.5) {
            findings.push({
              severity: 'warning',
              category: '3d',
              code: 'flat-punchin-3d',
              beatId: beat.id,
              format: fmtId,
              message: `${beat.id} (${fmtId}): WebGL3D punchIn has flat 0°/0°/0° angle; add hero tilt (yawDeg/pitchDeg/rollDeg) on the cut.`,
            });
          }
        }
      } else if (hasSpace) {
        // Close-up payoff Space framing: header & hero card must stay inside the viewport both at frame 0
        // and at the end of any subtle push-in zoom. Top-1/3..1/2 rising device overlays intentionally overflow
        // past the bottom edge so we require the top header + upper hero region (~4%..48%) to stay visible.
        const heroFraction = isOverlay ? 0.48 : 0.56;
        const checkRest = (r: { cx: number; cy: number; height: number }, label: string) => {
          const body = phoneRestRect(r, PHONE_3D_ASPECT);
          const scr = screenRectForRest(project, beat, r, fmt);
          const headerY = scr.y + scr.height * 0.05;
          const heroBotY = scr.y + scr.height * heroFraction;
          if (body.y < -12 || headerY < 0 || heroBotY > fmt.height + 12 || scr.x < -12 || scr.x + scr.width > fmt.width + 12) {
            findings.push({
              severity: 'error',
              category: 'framing',
              code: 'payoff-framing-clipped',
              beatId: beat.id,
              format: fmtId,
              message: `${beat.id} (${fmtId} ${label}): Space payoff phone (cy=${Math.round(r.cy)}, h=${Math.round(r.height)}, bodyTop=${Math.round(body.y)}, heroY=${Math.round(headerY)}..${Math.round(heroBotY)}) clips top/header/hero region in ${fmt.width}x${fmt.height}.`,
            });
          }
        };
        checkRest(rest, 'start');
        if (hasPunch && beat.punchIn) {
          const punchEnd = phonePunchIn(beat, beat.durationFrames - 1, restBody, fmtId);
          checkRest({ cx: rest.cx + punchEnd.offsetX, cy: rest.cy + punchEnd.offsetY, height: rest.height * punchEnd.scale }, 'push-in end');
        }
      }
    }

    // Check subtle motion on close-up WebGL3D payoff phones: either a square-to-camera push-in (scale > 1),
    // an animated 3D entrance sweep (which may settle rock-steady at holdFloatDeg: 0 to avoid UI wiggle),
    // dead-square Shared Spaces product demos, or a 3D hero tilt + drift.
    if (hasSpace && beat.device.kind === 'webgl3d' && !/shared[- ]spaces/i.test(project.id)) {
      const hasPushIn = Boolean(beat.punchIn && resolvePunchInForFormat(beat.punchIn, formats[0] ?? '9x16').scale > 1.005);
      const hasEntranceMove = beat.entrance.direction !== 'none' && beat.entrance.durationFrames > 0;
      const turn = resolveTurn(beat.device.turn);
      const endTilt = Math.abs(turn.yawEndDeg) + Math.abs(turn.pitchEndDeg) + Math.abs(turn.rollEndDeg);
      const has3dMotion = (endTilt >= 0.5 && turn.holdFloatDeg > 0) || hasEntranceMove;
      if (!hasPushIn && !has3dMotion) {
        findings.push({
          severity: 'warning',
          category: '3d',
          code: 'flat-payoff-3d',
          beatId: beat.id,
          message: `${beat.id}: close-up WebGL3D payoff is static (add subtle push-in punchIn scale > 1 or 3D tilt + drift).`,
        });
      }
    }
  }
}

function auditEndCardAndTagline(project: Project, formats: FormatId[], locales: Locale[], findings: PolishFinding[]): void {
  const tl = buildTimeline(project);
  const cards = tl.beats.map((b) => b.beat).filter((b): b is CardBeat => b.type === 'card');

  for (const card of cards) {
    if (formats.includes('16x9') && !isWordmarkRevealCard(card)) {
      const eff16x9 = card.fontScales?.['16x9'] ?? card.fontScale ?? 1;
      if (eff16x9 > 1.25) {
        findings.push({
          severity: 'warning',
          category: 'framing',
          code: 'card-scale-16x9',
          beatId: card.id,
          format: '16x9',
          message: `${card.id} (16x9): effective fontScale ${eff16x9} overwhelms 1080p widescreen (base scales by √(1920/1080)=1.33x); add fontScales['16x9'] ≤ 1.2.`,
        });
      }
    }
  }

  // A closing wordmark reveal plays after the tagline end card; the audits below look at the beats before it.
  let tailBeats = tl.beats;
  while (tailBeats.length > 0) {
    const last = tailBeats[tailBeats.length - 1]!.beat;
    if (last.type !== 'card' || !isWordmarkRevealCard(last)) break;
    tailBeats = tailBeats.slice(0, -1);
  }
  const taglineCards = cards.filter((c) => tailBeats.some((r) => r.beat === c));
  const explicitEndCard = taglineCards.find((c) => c.id === 'end-card');
  const endCard = explicitEndCard ?? taglineCards[taglineCards.length - 1];
  if (!endCard) return;

  const usesSharedSpace =
    /shared[- ]spaces/i.test(project.id) ||
    phoneSurfaces(project).some(({ beat }) =>
      beat.screen.some((s) => s.kind === 'space' && s.space !== 'muse-network'),
    );

  // Shared Spaces product demos may end directly on a multi-phone showcase card (e.g. Figma 161:4982
  // "Shared Spaces · Three-screen end card") with no separate trailing tagline card.
  const lastResolvedBeat = tailBeats[tailBeats.length - 1];
  const endsOnMultiPhoneShowcase =
    usesSharedSpace &&
    !explicitEndCard &&
    lastResolvedBeat?.beat.type === 'card' &&
    (lastResolvedBeat.beat.id === 'three-spaces-showcase' ||
      tl.deviceOverlays.filter((o) => o.start < lastResolvedBeat.end && o.end > lastResolvedBeat.start).length >= 2);
  if (endsOnMultiPhoneShowcase) return;

  for (const locale of locales) {
    const accepted = usesSharedSpace ? ACCEPTED_SHARED_SPACES_END_TAGLINES[locale] : ACCEPTED_END_TAGLINES[locale];
    const expected = (usesSharedSpace ? CANONICAL_SHARED_SPACES_END_TAGLINES[locale] : undefined) ?? CANONICAL_END_TAGLINES[locale];
    if (!expected) continue;
    const actual = localizedString(project, locale, `card:${endCard.id}`, endCard.text);
    const normalizedActual = normalizeTagline(actual, locale);
    const matches = accepted
      ? accepted.some((candidate) => normalizedActual === normalizeTagline(candidate, locale))
      : normalizedActual === normalizeTagline(expected, locale);
    if (!matches) {
      findings.push({
        severity: 'error',
        category: 'tagline',
        code: 'tagline-mismatch',
        beatId: endCard.id,
        locale,
        message: `${endCard.id} (${locale}): expected "${expected}", got "${actual}".`,
      });
    }
  }

  const hasInlineVideoPill =
    endCard.plateStyle === 'inline' &&
    endCard.showInlinePlates !== false &&
    (Boolean(endCard.plate) || Object.values(endCard.localePlates ?? {}).some(Boolean));
  const isTextOnlyInlineToggle = endCard.plateStyle === 'inline' && endCard.showInlinePlates === false;
  if (usesSharedSpace) {
    if (endCard.mark?.assets?.length && /shared spaces/i.test(endCard.text)) {
      findings.push({
        severity: 'warning',
        category: 'tagline',
        code: 'shared-spaces-unexpected-mark',
        beatId: endCard.id,
        message: `${endCard.id}: Shared Spaces end card should render clean typography without leftover Muse avatar mark.assets.`,
      });
    }
  } else if (!hasInlineVideoPill && !isTextOnlyInlineToggle && (!endCard.mark?.assets || endCard.mark.assets.length < 2)) {
    findings.push({
      severity: 'warning',
      category: 'tagline',
      code: 'end-card-missing-mark',
      beatId: endCard.id,
      message: `${endCard.id}: missing 2-avatar Muse mark lockup in mark.assets.`,
    });
  }
}

export async function auditAvatars(project: Project, findings: PolishFinding[], repoRoot = REPO_ROOT): Promise<void> {
  const audits = await auditProjectAvatars(project, repoRoot);
  for (const audit of audits) {
    for (const issue of audit.issues) {
      findings.push({
        severity: 'error',
        category: 'avatars',
        code: issue.code,
        message: issue.message,
      });
    }
  }
}

function classifyEngineWarning(w: Warning, beatById: Map<string, Project['beats'][number]>): PolishFinding | null {
  if (w.code.startsWith('bubble-')) {
    return {
      severity: w.code === 'bubble-offframe' ? 'error' : 'warning',
      category: 'bubbles',
      code: w.code,
      beatId: w.beatId,
      format: w.format,
      locale: w.locale,
      message: w.message,
    };
  }
  if (w.code === 'missing-asset' || w.code === 'line-out-of-beat') {
    return { severity: 'error', category: 'validate', code: w.code, beatId: w.beatId, format: w.format, locale: w.locale, message: w.message };
  }
  if (w.code === 'fps-mismatch' || w.code === 'locale-missing-text' || w.code === 'placeholder' || w.code === 'phone-action-before-settle') {
    return { severity: 'warning', category: 'validate', code: w.code, beatId: w.beatId, format: w.format, locale: w.locale, message: w.message };
  }
  if (w.code === 'line-too-brief') {
    return { severity: 'info', category: 'reading', code: w.code, beatId: w.beatId, format: w.format, locale: w.locale, message: w.message };
  }
  if (w.code === 'phone-hold-short') {
    // Space build truncation is already audited with exact detail in auditPayoffCompleteness; keep non-space phone hold warnings.
    if (w.id.includes(':space-build')) return null;
    return { severity: 'warning', category: 'validate', code: w.code, beatId: w.beatId, format: w.format, locale: w.locale, message: w.message };
  }
  if (w.code === 'phone-offframe') {
    // Intentional close-up payoff phones extend past the bottom edge; our dedicated framing audit checks header/hero/rest bounds.
    const beat = w.beatId ? beatById.get(w.beatId) : undefined;
    if (!beat) {
      // DeviceOverlay already allows intentional bottom overflow in validate.ts; any remaining phone-offframe is an error.
      return { severity: 'error', category: 'framing', code: w.code, beatId: w.beatId, format: w.format, locale: w.locale, message: w.message };
    }
    if (beat.type === 'phone' && beat.screen.some((s) => s.kind === 'space')) return null;
    return null; // request-phone rest clipping is checked with exact bounds in auditPhoneFramingAnd3D.
  }
  return null;
}

async function measureDiagnostics(
  browser: Browser,
  serverUrl: string,
  projectFile: string,
  format: FormatId,
  locale: Locale,
): Promise<{ bubbleBoxes?: BubbleBox[]; fonts?: FontStatus[] }> {
  const spec = getFormat(format);
  const rel = path.relative(REPO_ROOT, projectFile).split(path.sep).join('/');
  const page = await browser.newPage({ viewport: { width: spec.width, height: spec.height }, deviceScaleFactor: 1 });
  try {
    const url = `${serverUrl}/render.html?project=/${encodeURI(rel)}&format=${format}&layer=combined&locale=${encodeURIComponent(locale)}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean((window as unknown as { __museRender?: { init?: unknown } }).__museRender?.init), { timeout: 20_000 });
    await page.evaluate(() => (window as unknown as { __museRender: { init: () => Promise<unknown> } }).__museRender.init());
    const diag = await page.evaluate(() =>
      (window as unknown as { __museRender: { diagnostics: (o: { bubbleBoxes: boolean }) => Promise<{ bubbleBoxes?: BubbleBox[]; fonts?: FontStatus[] }> } })
        .__museRender.diagnostics({ bubbleBoxes: true }),
    );
    return diag ?? {};
  } finally {
    await page.close();
  }
}

function formatTable(rows: string[][], right: boolean[]): string[] {
  const widths = rows[0]!.map((_, c) => Math.max(...rows.map((r) => [...(r[c] ?? '')].length)));
  return rows.map((r) =>
    r
      .map((cell, c) => {
        const gap = ' '.repeat(widths[c]! - [...cell].length);
        return right[c] ? gap + cell : cell + gap;
      })
      .join('  ')
      .trimEnd(),
  );
}

function dedupeFindings(findings: PolishFinding[]): PolishFinding[] {
  const seen = new Set<string>();
  const out: PolishFinding[] = [];
  for (const f of findings) {
    const key = `${f.severity}|${f.category}|${f.code}|${f.beatId ?? ''}|${f.format ?? ''}|${f.locale ?? ''}|${f.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

async function main(argv: string[]): Promise<number> {
  let values: {
    formats?: string;
    locales?: string;
    'no-browser'?: boolean;
    strict?: boolean;
    'strict-reading'?: boolean;
    json?: boolean;
    help?: boolean;
  };
  let positionals: string[];
  try {
    const parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (err) {
    console.error(`${errorMessage(err)}\n\n${USAGE}`);
    return 2;
  }
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const targets = positionals.length ? positionals : ['projects/*.muse.json'];
  let files: string[];
  try {
    files = await resolveProjectArgs(targets, process.cwd());
  } catch (err) {
    console.error(errorMessage(err));
    return err instanceof UsageError ? 2 : 1;
  }

  const useBrowser = !values['no-browser'];
  let server: RenderServer | undefined;
  let browser: Browser | undefined;
  const audits: ProjectAudit[] = [];

  try {
    if (useBrowser) {
      // If a sandbox overrides PLAYWRIGHT_BROWSERS_PATH to an empty dir while macOS's default cache exists, use it
      // before importing Playwright so its registry reads the populated browser path.
      const envPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
      if (envPath) {
        const entries = await fs.readdir(envPath).catch(() => []);
        if (entries.length === 0) {
          const macCache = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
          const macEntries = await fs.readdir(macCache).catch(() => []);
          if (macEntries.length > 0) process.env.PLAYWRIGHT_BROWSERS_PATH = macCache;
        }
      }
      const { launchBrowser } = await import('../server/render/browser');
      server = await startRenderServer({ repoRoot: REPO_ROOT });
      browser = await launchBrowser();
    }

    for (const file of files) {
      const raw = JSON.parse(await fs.readFile(file, 'utf8'));
      const project = parseProject(raw);
      const tl = buildTimeline(project);
      const beatById = new Map(project.beats.map((b) => [b.id, b]));

      const reqFormats = parseList(values.formats);
      const formats: FormatId[] =
        reqFormats && reqFormats[0] === 'all'
          ? project.formats
          : ((reqFormats ?? ['9x16', '16x9']).filter((f): f is FormatId => f === '9x16' || f === '16x9' || f === '4x5'));

      const allLocales = listLocales(project);
      const reqLocales = parseList(values.locales);
      const locales: Locale[] = !reqLocales || reqLocales[0] === 'all' ? allLocales : reqLocales;

      const findings: PolishFinding[] = [];
      auditPayoffCompleteness(project, findings);
      auditPhoneFramingAnd3D(project, formats, findings);
      auditEndCardAndTagline(project, formats, locales, findings);
      await auditAvatars(project, findings);

      for (const locale of locales) {
        for (const fmt of formats) {
          const diag = browser && server ? await measureDiagnostics(browser, server.url, file, fmt, locale) : undefined;
          const warnings = validate({
            project,
            format: fmt,
            locale,
            bubbleBoxes: diag?.bubbleBoxes,
            fonts: diag?.fonts,
          });
          for (const w of warnings) {
            const mapped = classifyEngineWarning(w, beatById);
            if (mapped) findings.push(mapped);
          }
        }
      }

      audits.push({
        file: displayPath(file),
        id: project.id,
        name: project.name,
        revision: project.revision,
        fps: project.fps,
        durationFrames: tl.durationFrames,
        durationSeconds: Number((tl.durationFrames / tl.fps).toFixed(2)),
        formats,
        locales,
        findings: dedupeFindings(findings),
      });
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await server?.close().catch(() => undefined);
  }

  const totalErrors = audits.reduce((n, a) => n + a.findings.filter((f) => f.severity === 'error').length, 0);
  const totalWarnings = audits.reduce((n, a) => n + a.findings.filter((f) => f.severity === 'warning').length, 0);
  const totalInfos = audits.reduce((n, a) => n + a.findings.filter((f) => f.severity === 'info').length, 0);

  if (values.json) {
    console.log(JSON.stringify({ audits, summary: { errors: totalErrors, warnings: totalWarnings, infos: totalInfos } }, null, 2));
  } else {
    const rows: string[][] = [['Project', 'Rev', 'Duration', 'Payoff', 'Framing', '3D', 'Tagline', 'Bubbles', 'Avatars', 'Reading', 'Status']];
    const countCat = (a: ProjectAudit, cat: Category) => {
      const items = a.findings.filter((f) => f.category === cat);
      const err = items.filter((f) => f.severity === 'error').length;
      const warn = items.filter((f) => f.severity === 'warning').length;
      const info = items.filter((f) => f.severity === 'info').length;
      if (cat === 'reading') return info ? `${info} info` : 'ok';
      if (err) return `${err} ERR${warn ? `/${warn}w` : ''}`;
      if (warn) return `${warn} warn`;
      return 'ok';
    };

    for (const a of audits) {
      const err = a.findings.filter((f) => f.severity === 'error').length;
      const warn = a.findings.filter((f) => f.severity === 'warning').length;
      rows.push([
        a.id,
        `r${a.revision}`,
        `${a.durationFrames}f (${a.durationSeconds.toFixed(2)}s)`,
        countCat(a, 'payoff'),
        countCat(a, 'framing'),
        countCat(a, '3d'),
        countCat(a, 'tagline'),
        countCat(a, 'bubbles'),
        countCat(a, 'avatars'),
        countCat(a, 'reading'),
        err ? 'FAIL' : warn ? 'WARN' : 'PASS',
      ]);
    }

    console.log('\nMuse Vignette Polish & Framing QA');
    console.log(`Formats: ${audits[0]?.formats.join(', ') ?? '—'} · Browser bubble probe: ${useBrowser ? 'on' : 'off'}\n`);
    for (const line of formatTable(rows, [false, true, true, false, false, false, false, false, false, false, false])) {
      console.log(line);
    }

    for (const a of audits) {
      const actionable = a.findings.filter((f) => f.severity !== 'info');
      const infos = a.findings.filter((f) => f.severity === 'info');
      if (actionable.length || infos.length) {
        console.log(`\n${a.id} (${a.file}):`);
        for (const f of actionable) {
          const tag = f.severity === 'error' ? 'ERROR' : 'WARN ';
          const scope = [f.format, f.locale].filter(Boolean).join('/');
          console.log(`  [${tag}] ${f.category}/${f.code}${scope ? ` (${scope})` : ''}: ${f.message}`);
        }
        if (infos.length) {
          console.log(`  [INFO ] reading-speed: ${infos.length} notice(s) across ${a.locales.join(', ')} (run --json for per-line detail)`);
        }
      }
    }

    console.log(`\nSummary: ${totalErrors} error(s), ${totalWarnings} warning(s), ${totalInfos} reading-speed info notice(s).`);
  }

  if (values.strict && (totalErrors > 0 || totalWarnings > 0 || (values['strict-reading'] && totalInfos > 0))) {
    return 1;
  }
  return 0;
}

function samePath(a: string | undefined, b: string): boolean {
  if (!a) return false;
  try {
    return realpathSync(path.resolve(a)) === realpathSync(path.resolve(b));
  } catch {
    return path.resolve(a) === path.resolve(b);
  }
}

if (samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
      setTimeout(() => process.exit(code), 1500).unref();
    },
    (err) => {
      console.error(errorMessage(err));
      process.exit(1);
    },
  );
}
