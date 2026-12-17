/**
 * Registers the 14 Muse Studio MCP tools on an `McpServer` instance,
 * supporting both local stdio mode (`FsStorageAdapter`) and remote cloud mode
 * (`CloudStorageAdapter` over Streamable HTTP on Vercel).
 */
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { COLLABORATOR_STEP_IDS } from '../src/compositions/space/figmaSkiTripCollaborators/steps.js';
import { SPACE_IDS } from '../src/compositions/space/spaces.js';
import type { LayerId, MotionBlurSpec, RenderJobSpec, Warning } from '../src/engine/contracts.js';
import { getPhoneRest, getPlateFit, newId } from '../src/engine/defaults.js';
import { getFormat } from '../src/engine/formats.js';
import { listLocales, withLocale } from '../src/engine/locale.js';
import {
  applyTimingEdits,
  bestPlateTrim,
  DEFAULT_LEAD_FRAMES,
  DEFAULT_SNAP_WINDOW,
  plateToBeat,
  snapLinesForBeat,
  snapLinesToReactions,
  timingEdits,
} from '../src/engine/motion.js';
import { autoTime, DEFAULT_GAP_SECONDS, minReadFrames } from '../src/engine/readingTime.js';
import {
  CARD_REVEALS,
  EASING_PRESETS,
  EasingSchema,
  PHONE_PUNCH_IN_MODES,
  THREAD_TEMPLATES,
  type Beat,
  type CardBeat,
  type FormatId,
  type Line,
  type PhoneBeat,
  type PhonePunchIn,
  type Project,
  type SceneBeat,
  type ScreenState,
} from '../src/engine/schema.js';
import { buildTimeline, formatTimecode, framesToSeconds, resolveLines, secondsToFrames } from '../src/engine/timeline.js';
import { validate } from '../src/engine/validate.js';
import { PLATFORM_IDS, type PlatformId } from '../src/overlays/platform/platforms.js';
import { resolveFigmaTokenForUser } from '../server/connections/figmaAuth.js';
import { readResponseWithLimit, safeFetch } from '../server/connections/urlGuard.js';
import { DEFAULT_FIGMA_SCALE, importFigmaNode } from '../server/figma.js';
import { errorMessage, PROJECT_EXT, resolveRepoRoot } from '../server/projects.js';
import { ingestBufferToCloudAsset } from '../server/routes/assets.js';
import type { DispatchCloudRenderFn } from '../server/routes/context.js';
import { getBeatMotionWithStorage } from '../server/routes/motion.js';
import type { RenderManifest } from '../server/render/manifest.js';
import { REPO_ROOT, safeNamePart, timestampDirName } from '../server/render/paths.js';
import type { RenderJobRequest } from '../server/render/plan.js';
import type { runRenderJob as RunRenderJobFn } from '../server/render/renderJob.js';
import { createFsStorageAdapter } from '../server/storage/fsStore.js';
import type { RenderArtifact, StorageAdapter } from '../server/storage/types.js';
import { assignAssetToBeat, importLocalFile, registerAssetInProject, type AssignRole } from './assetImport.js';
import { generateWeaveBeatSheet } from './beatSheet.js';

async function loadLocalRunRenderJob(): Promise<typeof RunRenderJobFn> {
  // Computed specifier keeps Playwright/Vite out of Vercel serverless function tracing.
  const modPath = ['..', 'server', 'render', 'renderJob.js'].join('/');
  const mod = (await import(/* @vite-ignore */ modPath)) as { runRenderJob: typeof RunRenderJobFn };
  return mod.runRenderJob;
}

const FORMAT_ENUM = z.enum(['9x16', '16x9', '4x5']);
const EASING_SCHEMA = EasingSchema.describe(
  `${EASING_PRESETS.join(' | ')}, or a custom curve "cubic-bezier(x1, y1, x2, y2)" (x1, x2 in 0..1; y1, y2 in -1..2)`,
);
const PHONE_FINISH_ENUM = z.enum(['natural-titanium', 'black-titanium', 'silver', 'desert-titanium']);
const MOVE_DIR_ENUM = z.enum(['bottom', 'top', 'left', 'right', 'none']);
const LAYER_ENUM = z.enum(['phone', 'bubbles', 'combined']);
const PLATFORM_ENUM = z.enum(PLATFORM_IDS as [PlatformId, ...PlatformId[]]);
const SPACE_ENUM = z.enum(SPACE_IDS);
const THREAD_TEMPLATE_ENUM = z.enum(THREAD_TEMPLATES);
const PUNCH_IN_MODE_ENUM = z.enum(PHONE_PUNCH_IN_MODES);
const CARD_REVEAL_ENUM = z.enum(CARD_REVEALS);

const PHONE_MOVE_PATCH_SCHEMA = z.object({
  direction: MOVE_DIR_ENUM.optional(),
  startFrame: z.number().int().min(0).optional(),
  durationFrames: z.number().int().min(0).optional(),
  easing: EASING_SCHEMA.optional(),
});

const PHONE_LAYOUT_ENTRY_SCHEMA = z.object({
  cx: z.number().optional(),
  cy: z.number().optional(),
  height: z.number().positive().optional(),
  scalePercent: z.number().min(10).max(500).optional().describe('Phone height as % of the format default (100 = default height)'),
});

const PLATE_LAYOUT_ENTRY_SCHEMA = z.object({
  mode: z.enum(['cover', 'contain']).optional(),
  scale: z.number().positive().optional(),
  offsetX: z.number().optional(),
  offsetY: z.number().optional(),
  fill: z.string().optional(),
});

const SCREEN_PATCH_SCHEMA = z.object({
  index: z.number().int().min(0).optional().describe('Screen entry index to patch (default 0)'),
  kind: z.enum(['image', 'video', 'thread', 'space', 'placeholder']).optional(),
  atFrame: z.number().int().min(0).optional(),
  asset: z.string().optional(),
  fit: z.enum(['cover', 'contain', 'top']).optional(),
  trimInFrame: z.number().int().min(0).optional(),
  conversation: z.string().optional(),
  template: z.enum(['conversationHistory', 'museChat', 'sharedSpace']).optional(),
  conversationStart: z.number().int().optional(),
  title: z.string().optional(),
  body: z.string().optional(),
  typeSeconds: z.number().min(0).max(10).optional().describe('museChat: seconds to type the opening user message'),
  sendPauseSeconds: z.number().min(0).max(5).optional().describe('museChat: pause between typing finish and send'),
  showKeyboard: z.boolean().optional().describe('museChat: show iOS keyboard while typing'),
  typeVariation: z.number().min(0).max(1).optional().describe('museChat: typing rhythm humanization (0 = metronome, 1 = irregular, default 0.55)'),
  typeSeed: z.number().int().optional().describe('museChat: deterministic RNG seed for typing variation'),
  space: SPACE_ENUM.optional().describe(`Shared space screen design (${SPACE_IDS.join(' | ')})`),
  buildStart: z.number().int().optional().describe('Shared space build animation start frame'),
  animate: z.boolean().optional().describe('Shared space: animate cards building in'),
  flow: z
    .array(
      z.object({
        id: z.enum(COLLABORATOR_STEP_IDS),
        atFrame: z.number().int().min(0),
        durationFrames: z.number().int().min(0).optional(),
      }),
    )
    .optional()
    .describe(
      `figma-ski-trip-collaborators: per-step tap cues on the space clock (${COLLABORATOR_STEP_IDS.join(' | ')}); replaces the whole list, omitted steps keep their default timing`,
    ),
  placeholderReason: z.string().optional(),
});

type ScreenPatch = z.infer<typeof SCREEN_PATCH_SCHEMA>;

export interface PreviewFrameResult {
  frame: number;
  url?: string;
  base64Png?: string;
}

export type CloudPreviewFramesFn = (input: {
  projectId: string;
  format: FormatId;
  layer: LayerId;
  locale: string;
  frames: number[];
}) => Promise<PreviewFrameResult[]>;

export interface RegisterToolsOptions {
  getRepoRoot?: () => string;
  storage?: StorageAdapter;
  publicBaseUrl?: string;
  actor?: string | null;
  userId?: string | null;
  dispatchCloudRender?: DispatchCloudRenderFn;
  cloudPreviewFrames?: CloudPreviewFramesFn;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

function ok(payload: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

function fail(message: string, extra?: Record<string, unknown>): CallToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify({ error: message, ...extra }, null, 2) }],
  };
}

async function runTool(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (err) {
    return fail(errorMessage(err));
  }
}

function warningCounts(warnings: readonly Warning[]): { total: number; errors: number; warnings: number; info: number } {
  let errors = 0;
  let warns = 0;
  let info = 0;
  for (const w of warnings) {
    if (w.severity === 'error') errors++;
    else if (w.severity === 'warning') warns++;
    else info++;
  }
  return { total: warnings.length, errors, warnings: warns, info };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function editorDeepLink(
  baseUrl: string,
  projectId?: string,
  extras?: { format?: string; locale?: string; beat?: string; panel?: string },
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const u = new URL(cleanBase + '/');
  if (projectId) u.searchParams.set('project', projectId);
  if (extras?.format) u.searchParams.set('format', extras.format);
  if (extras?.locale) u.searchParams.set('locale', extras.locale);
  if (extras?.beat) u.searchParams.set('beat', extras.beat);
  if (extras?.panel) u.searchParams.set('panel', extras.panel);
  return u.toString();
}

function summarizeBeat(project: Project, beat: Beat, span?: { start: number; end: number }): Record<string, unknown> {
  const fps = project.fps;
  const base: Record<string, unknown> = {
    id: beat.id,
    label: beat.label ?? null,
    type: beat.type,
    enabled: beat.enabled !== false,
    durationFrames: beat.durationFrames,
    durationSec: round2(framesToSeconds(beat.durationFrames, fps)),
    startFrame: span ? span.start : null,
    endFrame: span ? span.end : null,
    startTimecode: span ? formatTimecode(span.start, fps) : null,
    endTimecode: span ? formatTimecode(span.end, fps) : null,
  };

  if (beat.type === 'phone') {
    const layoutSummary: Record<string, unknown> = {};
    for (const fmtId of project.formats) {
      const format = getFormat(fmtId);
      const rest = getPhoneRest(beat, format);
      const defaultHeight = getPhoneRest({ ...beat, layout: {} }, format).height;
      layoutSummary[fmtId] = {
        cx: rest.cx,
        cy: rest.cy,
        height: rest.height,
        scalePercent: Math.round((rest.height / defaultHeight) * 100),
      };
    }
    return {
      ...base,
      device: beat.device,
      entrance: beat.entrance,
      exit: beat.exit ?? null,
      punchIn: beat.punchIn ?? null,
      screenStartFrame: beat.screenStartFrame,
      background: beat.background,
      contactShadow: beat.contactShadow ?? null,
      layout: layoutSummary,
      screen: beat.screen,
    };
  }

  if (beat.type === 'scene') {
    return {
      ...base,
      plate: beat.plate ?? null,
      plateTrimInFrame: beat.plateTrimInFrame ?? 0,
      conversation: beat.conversation,
      conversationStart: beat.conversationStart ?? 0,
      speakerLabels: beat.speakerLabels !== false,
      characterZoneCount: beat.characterZones.length,
      plateLayout: beat.plateLayout,
    };
  }

  return {
    ...base,
    text: beat.text,
    background: beat.background,
    color: beat.color,
    fadeInFrames: beat.fadeInFrames ?? null,
    fontScale: beat.fontScale ?? null,
    reveal: beat.reveal ?? null,
    mark: beat.mark ?? null,
  };
}

function findConversationDurationHint(project: Project, conversationId: string): { beatDuration?: number; isScene: boolean } {
  const scene = project.beats.find((b): b is SceneBeat => b.type === 'scene' && b.conversation === conversationId);
  if (scene) {
    return { beatDuration: Math.max(0, scene.durationFrames - (scene.conversationStart ?? 0)), isScene: true };
  }
  for (const beat of project.beats) {
    if (beat.type !== 'phone') continue;
    const thread = beat.screen.find((s) => s.kind === 'thread' && s.conversation === conversationId);
    if (thread && thread.kind === 'thread') {
      const avail = Math.max(0, beat.durationFrames - beat.screenStartFrame - (thread.conversationStart ?? 0));
      return { beatDuration: avail, isScene: false };
    }
  }
  return { beatDuration: undefined, isScene: false };
}

function applyScreenPatch(existing: ScreenState | undefined, patch: ScreenPatch): ScreenState {
  const inferredKind: ScreenState['kind'] =
    patch.kind ??
    (patch.space !== undefined ||
    patch.template === 'sharedSpace' ||
    patch.buildStart !== undefined ||
    patch.animate !== undefined ||
    patch.flow !== undefined
      ? 'space'
      : patch.conversation !== undefined ||
          patch.template === 'museChat' ||
          patch.template === 'conversationHistory' ||
          patch.typeSeconds !== undefined ||
          patch.sendPauseSeconds !== undefined ||
          patch.showKeyboard !== undefined ||
          patch.typeVariation !== undefined ||
          patch.typeSeed !== undefined
        ? 'thread'
        : patch.body !== undefined
          ? 'placeholder'
          : existing?.kind ?? 'placeholder');

  const atFrame = patch.atFrame ?? existing?.atFrame ?? 0;

  if (inferredKind === 'thread') {
    const prev = existing?.kind === 'thread' ? existing : undefined;
    const conversation = patch.conversation ?? prev?.conversation;
    if (!conversation) throw new Error('Thread screen requires "conversation" id.');
    const template =
      patch.template && patch.template !== 'sharedSpace'
        ? patch.template
        : prev?.template ?? 'conversationHistory';
    return {
      kind: 'thread',
      atFrame,
      conversation,
      template: THREAD_TEMPLATE_ENUM.parse(template),
      ...(patch.conversationStart !== undefined
        ? { conversationStart: patch.conversationStart }
        : prev?.conversationStart !== undefined
          ? { conversationStart: prev.conversationStart }
          : {}),
      ...(patch.title !== undefined ? { title: patch.title } : prev?.title !== undefined ? { title: prev.title } : {}),
      ...(patch.typeSeconds !== undefined
        ? { typeSeconds: patch.typeSeconds }
        : prev?.typeSeconds !== undefined
          ? { typeSeconds: prev.typeSeconds }
          : {}),
      ...(patch.sendPauseSeconds !== undefined
        ? { sendPauseSeconds: patch.sendPauseSeconds }
        : prev?.sendPauseSeconds !== undefined
          ? { sendPauseSeconds: prev.sendPauseSeconds }
          : {}),
      ...(patch.showKeyboard !== undefined
        ? { showKeyboard: patch.showKeyboard }
        : prev?.showKeyboard !== undefined
          ? { showKeyboard: prev.showKeyboard }
          : {}),
      ...(patch.typeVariation !== undefined
        ? { typeVariation: patch.typeVariation }
        : prev?.typeVariation !== undefined
          ? { typeVariation: prev.typeVariation }
          : {}),
      ...(patch.typeSeed !== undefined
        ? { typeSeed: patch.typeSeed }
        : prev?.typeSeed !== undefined
          ? { typeSeed: prev.typeSeed }
          : {}),
    };
  }

  if (inferredKind === 'space') {
    const prev = existing?.kind === 'space' ? existing : undefined;
    return {
      kind: 'space',
      atFrame,
      template: 'sharedSpace',
      ...(patch.space !== undefined ? { space: patch.space } : prev?.space !== undefined ? { space: prev.space } : {}),
      ...(patch.buildStart !== undefined
        ? { buildStart: patch.buildStart }
        : prev?.buildStart !== undefined
          ? { buildStart: prev.buildStart }
          : {}),
      ...(patch.animate !== undefined ? { animate: patch.animate } : prev?.animate !== undefined ? { animate: prev.animate } : {}),
      ...(patch.flow !== undefined ? { flow: patch.flow } : prev?.flow !== undefined ? { flow: prev.flow } : {}),
      ...(patch.placeholderReason !== undefined
        ? { placeholderReason: patch.placeholderReason }
        : prev?.placeholderReason !== undefined
          ? { placeholderReason: prev.placeholderReason }
          : {}),
    };
  }

  if (inferredKind === 'image') {
    const prev = existing?.kind === 'image' ? existing : undefined;
    const asset = patch.asset ?? prev?.asset;
    if (!asset) throw new Error('Image screen requires "asset" id.');
    return {
      kind: 'image',
      atFrame,
      asset,
      ...(patch.fit !== undefined ? { fit: patch.fit } : prev?.fit !== undefined ? { fit: prev.fit } : {}),
    };
  }

  if (inferredKind === 'video') {
    const prev = existing?.kind === 'video' ? existing : undefined;
    const asset = patch.asset ?? prev?.asset;
    if (!asset) throw new Error('Video screen requires "asset" id.');
    return {
      kind: 'video',
      atFrame,
      asset,
      ...(patch.trimInFrame !== undefined
        ? { trimInFrame: patch.trimInFrame }
        : prev?.trimInFrame !== undefined
          ? { trimInFrame: prev.trimInFrame }
          : {}),
    };
  }

  const prev = existing?.kind === 'placeholder' ? existing : undefined;
  return {
    kind: 'placeholder',
    atFrame,
    title: patch.title ?? prev?.title ?? 'PLACEHOLDER',
    ...(patch.body !== undefined ? { body: patch.body } : prev?.body !== undefined ? { body: prev.body } : {}),
  };
}

function projectRelPathForId(projectId: string): string {
  if (projectId.startsWith('dev.')) {
    return `projects/dev/${projectId.slice('dev.'.length)}${PROJECT_EXT}`;
  }
  return `projects/${projectId}${PROJECT_EXT}`;
}

async function probeHttp(url: string, timeoutMs = 1000): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok || res.status < 500;
  } catch {
    return false;
  }
}

function decodeBase64OrDataUrl(input: string, fallbackName = 'upload.png'): { bytes: Buffer; mimeType?: string; fileName: string } {
  const dataUrlMatch = /^data:([^;]+);base64,(.+)$/s.exec(input.trim());
  if (dataUrlMatch) {
    const mimeType = dataUrlMatch[1]!;
    const ext = mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'bin';
    return {
      bytes: Buffer.from(dataUrlMatch[2]!, 'base64'),
      mimeType,
      fileName: fallbackName.includes('.') ? fallbackName : `${fallbackName}.${ext}`,
    };
  }
  return {
    bytes: Buffer.from(input.trim(), 'base64'),
    fileName: fallbackName,
  };
}

const MAX_REMOTE_ASSET_BYTES = 100 * 1024 * 1024; // 100 MB

async function downloadRemoteUrl(
  url: string,
  fetchImpl: typeof fetch,
  opts: { allowLocalhost?: boolean; resolveDns?: boolean; maxBytes?: number } = {},
): Promise<{ bytes: Buffer; fileName: string; mimeType?: string }> {
  const { response: res, finalUrl } = await safeFetch(url, {
    method: 'GET',
    signal: AbortSignal.timeout(120_000),
    fetchImpl,
    guard: {
      allowLocalhost: Boolean(opts.allowLocalhost),
      allowHttp: Boolean(opts.allowLocalhost),
      resolveDns: opts.resolveDns ?? (fetchImpl === fetch && !opts.allowLocalhost),
    },
  });
  if (!res.ok) throw new Error(`Failed to download remote URL (HTTP ${res.status} ${res.statusText})`);
  const bytes = await readResponseWithLimit(res, opts.maxBytes ?? MAX_REMOTE_ASSET_BYTES);
  if (bytes.byteLength === 0) throw new Error('Downloaded file from remote URL is empty');
  const mimeType = res.headers.get('content-type')?.split(';')[0]?.trim() || undefined;
  const urlBase = path.posix.basename(finalUrl.pathname) || 'imported-media';
  return { bytes, fileName: decodeURIComponent(urlBase), mimeType };
}

function defaultPreviewFrames(project: Project): number[] {
  const timeline = buildTimeline(project);
  const picks: number[] = [];
  for (const rb of timeline.beats) {
    const len = rb.end - rb.start;
    if (len <= 0) continue;
    const mid = rb.start + Math.min(len - 1, Math.round(len * 0.65));
    picks.push(mid);
    if (picks.length >= 4) break;
  }
  return picks.length > 0 ? picks : [0];
}

export function registerMuseTools(server: McpServer, opts: RegisterToolsOptions = {}): void {
  const getRoot = opts.getRepoRoot ?? (() => opts.storage?.repoRoot ?? resolveRepoRoot());
  const resolveStorage = (): StorageAdapter => opts.storage ?? createFsStorageAdapter(getRoot());
  const log = opts.log ?? ((msg: string) => process.stderr.write(`[muse-mcp] ${msg}\n`));
  const fetchImpl = opts.fetchImpl ?? fetch;
  const actor = opts.actor ?? null;
  const userId = opts.userId ?? opts.actor ?? null;

  const baseEditorUrl = (storage: StorageAdapter): string =>
    opts.publicBaseUrl?.trim() ||
    process.env.PUBLIC_BASE_URL?.trim() ||
    (storage.mode === 'cloud' ? 'https://muse-studio.vercel.app' : 'http://localhost:5173');

  // 1. muse_list_projects
  server.registerTool(
    'muse_list_projects',
    {
      title: 'List Muse projects',
      description:
        'List all Muse animation projects (templates and editable team projects; excludes version snapshots). Set includeDev: true to also list scratch dev projects in local mode.',
      inputSchema: {
        includeDev: z.boolean().optional().describe('Include projects/dev scratch projects (default false).'),
      },
    },
    async ({ includeDev }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const all = await storage.projects.list();
        const projects = includeDev ? all : all.filter((p) => !p.dev);
        return ok({
          mode: storage.mode,
          ...(storage.mode === 'fs' ? { repoRoot: storage.repoRoot } : {}),
          count: projects.length,
          projects,
        });
      }),
  );

  // 2. muse_get_project
  server.registerTool(
    'muse_get_project',
    {
      title: 'Get Muse project',
      description:
        'Read a project summary (beats with absolute timecodes, conversations and dialogue lines, participants, assets, locales, and validation warning counts), or the full raw project JSON when full: true.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id, e.g. "parents-school-pickup"'),
        locale: z.string().optional().describe('Locale for resolved dialogue text and validation (defaults to project.defaultLocale)'),
        format: FORMAT_ENUM.optional().describe('Format for validation summary (defaults to project primary format or "9x16")'),
        full: z.boolean().optional().describe('Return full raw .muse.json project object instead of the structured summary (default false).'),
      },
    },
    async ({ projectId, locale, format, full }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        if (full) return ok(project);

        const isTemplate = await storage.projects.isTemplate(projectId);
        const targetLocale = locale ?? project.defaultLocale;
        const targetFormat: FormatId = format ?? project.formats[0] ?? '9x16';
        const timeline = buildTimeline(project);
        const spansByBeatId = new Map(timeline.beats.map((rb) => [rb.beat.id, { start: rb.start, end: rb.end }]));

        const warnings = validate({ project, format: targetFormat, locale: targetLocale });
        const beats = project.beats.map((beat) => summarizeBeat(project, beat, spansByBeatId.get(beat.id)));
        const conversations = project.conversations.map((conv) => {
          const resolved = resolveLines(project, conv.id, targetLocale, 0, timeline.durationFrames);
          return {
            id: conv.id,
            title: conv.title ?? null,
            variant: conv.variant,
            participants: conv.participants,
            lines: conv.lines.map((line, i) => ({
              id: line.id,
              speaker: line.speaker,
              speakerLabel: resolved[i]?.speaker.ownerLabel || resolved[i]?.speaker.displayName || line.speaker,
              text: resolved[i]?.text ?? line.text,
              ...(targetLocale !== project.defaultLocale && resolved[i]?.text !== line.text ? { baseText: line.text } : {}),
              inFrame: resolved[i]?.inFrame ?? line.inFrame,
              outFrame: line.outFrame ?? null,
              typing: Boolean(line.typing),
              timestamp: line.timestamp ?? null,
            })),
          };
        });

        return ok({
          id: project.id,
          name: project.name,
          isTemplate,
          ...(isTemplate ? { templateHint: `Read-only template. Clone via muse_create_project({ name: "...", fromId: "${project.id}" }) before making edits.` } : {}),
          notes: project.notes ?? null,
          revision: project.revision,
          fps: project.fps,
          formats: project.formats,
          defaultLocale: project.defaultLocale,
          locales: listLocales(project),
          updatedAt: project.updatedAt,
          durationFrames: timeline.durationFrames,
          durationSec: round2(framesToSeconds(timeline.durationFrames, project.fps)),
          durationTimecode: formatTimecode(timeline.durationFrames, project.fps),
          editorUrl: editorDeepLink(baseEditorUrl(storage), project.id, { format: targetFormat, locale: targetLocale }),
          beats,
          conversations,
          participants: project.participants.map((p) => ({
            id: p.id,
            kind: p.kind,
            displayName: p.displayName,
            ownerLabel: p.ownerLabel,
            isOwnMuse: Boolean(p.isOwnMuse),
            avatar: p.avatar ?? null,
            color: p.color,
          })),
          assets: project.assets.map((a) => ({
            id: a.id,
            kind: a.kind,
            path: a.path,
            proxyPath: a.proxyPath ?? null,
            width: a.width ?? null,
            height: a.height ?? null,
            fps: a.fps ?? null,
            durationSec: a.durationSec ? round2(a.durationSec) : null,
            frameCount: a.frameCount ?? null,
            edgeColor: a.edgeColor ?? null,
            placeholder: Boolean(a.placeholder),
            label: a.label ?? null,
            sourceType: a.source.type,
          })),
          warnings: {
            format: targetFormat,
            locale: targetLocale,
            ...warningCounts(warnings),
          },
        });
      }),
  );

  // 3. muse_create_project
  server.registerTool(
    'muse_create_project',
    {
      title: 'Create or clone Muse project',
      description:
        'Create a new empty Muse project OR clone an existing project/template (set fromId, e.g. "parents-school-pickup", "work-partners-smb", "close-friends-ski", "hero-60s-parents-friends"). Generates a unique slug id and returns the editor URL.',
      inputSchema: {
        name: z.string().min(1).describe('Human-readable project name'),
        fromId: z.string().min(1).optional().describe('Optional existing project/template id to clone (e.g. "parents-school-pickup")'),
        notes: z.string().optional().describe('Optional notes to record on the new project'),
      },
    },
    async ({ name, fromId, notes }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const created = await storage.projects.create({ name, fromId, notes, ownerId: actor });
        return ok({
          id: created.id,
          name: created.name,
          path: projectRelPathForId(created.id),
          revision: created.revision,
          fromId: fromId ?? null,
          ownerId: actor,
          fps: created.fps,
          formats: created.formats,
          defaultLocale: created.defaultLocale,
          locales: listLocales(created),
          beatCount: created.beats.length,
          conversationCount: created.conversations.length,
          assetCount: created.assets.length,
          editorUrl: editorDeepLink(baseEditorUrl(storage), created.id),
        });
      }),
  );

  // 4. muse_set_dialogue
  server.registerTool(
    'muse_set_dialogue',
    {
      title: 'Set conversation dialogue',
      description:
        'Update a conversation\'s lines for the base locale or a target locale override (e.g. "ja-JP", "de-DE"). Optionally auto-times cues using readingTime.autoTime(), saves atomically, and returns updated cues plus validate() warnings.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        conversationId: z.string().min(1).describe('Conversation id (e.g. "request", "pickup")'),
        locale: z
          .string()
          .optional()
          .describe('Target BCP-47 locale (e.g. "ja-JP", "de-DE"). Omit or match defaultLocale to edit the base script.'),
        lines: z
          .array(
            z.object({
              id: z.string().min(1).optional().describe('Line id (matches existing line when editing a locale or preserves id on base)'),
              speaker: z.string().min(1).optional().describe('Participant id (required when adding/replacing base lines; optional for locale overrides)'),
              text: z.string().describe('Dialogue line text'),
              inFrame: z.number().int().optional().describe('Cue in-frame relative to conversation start'),
              outFrame: z.number().int().optional().describe('Optional exclusive out-frame'),
              typing: z.boolean().optional().describe('Show typing indicator before reveal'),
              timestamp: z.string().optional().describe('Display-only thread timestamp metadata'),
            }),
          )
          .min(1)
          .describe('Ordered list of lines for this conversation'),
        autoTime: z.boolean().optional().describe('Recompute inFrame cues from reading speed via autoTime() (default false)'),
        startFrame: z.number().int().min(0).optional().describe('First cue inFrame when autoTime is true'),
        gapFrames: z.number().int().min(0).optional().describe('Gap between cues in frames when autoTime is true'),
        beatDuration: z.number().int().min(0).optional().describe('Optional beat duration cap for autoTime (inferred from referencing beat if omitted)'),
        participantLabels: z
          .record(z.string(), z.object({ displayName: z.string().optional(), ownerLabel: z.string().optional() }))
          .optional()
          .describe('Optional localized participant displayName/ownerLabel overrides when writing a non-default locale'),
      },
    },
    async ({ projectId, conversationId, locale, lines, autoTime: shouldAutoTime, startFrame, gapFrames, beatDuration, participantLabels }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        if (await storage.projects.isTemplate(projectId)) {
          return fail(
            `Project "${projectId}" is a read-only template. Clone it first with muse_create_project({ name: "...", fromId: "${projectId}" }) before editing dialogue.`,
            { isTemplate: true, suggestedAction: 'muse_create_project' },
          );
        }

        const next = structuredClone(project);
        const conv = next.conversations.find((c) => c.id === conversationId);
        if (!conv) {
          const ids = next.conversations.map((c) => c.id).join(', ') || '(none)';
          return fail(`Conversation "${conversationId}" not found in "${projectId}". Available conversations: ${ids}`);
        }

        const targetLocale = locale?.trim() || next.defaultLocale;
        const isBase = targetLocale === next.defaultLocale;
        const hint = findConversationDurationHint(next, conversationId);
        const effectiveBeatDuration = beatDuration ?? hint.beatDuration;

        if (isBase) {
          const prevById = new Map(conv.lines.map((l) => [l.id, l]));
          const claimedIds = new Set(lines.map((l) => l.id).filter((x): x is string => Boolean(x)));
          const usedIds = new Set<string>();
          const defaultGap = Math.round(next.fps * DEFAULT_GAP_SECONDS);

          let fallbackCursor = conv.lines[0]?.inFrame ?? (hint.isScene ? 5 : 0);
          const built: Line[] = lines.map((entry, index) => {
            const positional = conv.lines[index];
            let id = entry.id;
            if (!id) {
              if (positional && !claimedIds.has(positional.id) && !usedIds.has(positional.id)) {
                id = positional.id;
              } else {
                id = newId(conversationId);
              }
            }
            if (usedIds.has(id)) {
              throw new Error(`Duplicate line id "${id}" in lines array.`);
            }
            usedIds.add(id);

            const matched = prevById.get(id) ?? positional;
            const speaker = entry.speaker ?? matched?.speaker;
            if (!speaker) {
              throw new Error(`Line #${index + 1} ("${entry.text.slice(0, 32)}") is missing "speaker" participant id.`);
            }

            const inFrame = entry.inFrame ?? matched?.inFrame ?? fallbackCursor;
            fallbackCursor = inFrame + minReadFrames(entry.text, targetLocale, next.fps, next.readingSpeed) + defaultGap;

            const outFrame = entry.outFrame !== undefined ? entry.outFrame : entry.inFrame === undefined ? matched?.outFrame : undefined;
            const typing = entry.typing !== undefined ? entry.typing : matched?.typing;
            const timestamp = entry.timestamp !== undefined ? entry.timestamp : matched?.timestamp;

            return {
              id,
              speaker,
              text: entry.text,
              inFrame,
              ...(outFrame !== undefined ? { outFrame } : {}),
              ...(timestamp !== undefined ? { timestamp } : {}),
              ...(typing !== undefined ? { typing } : {}),
              ...(matched?.positions ? { positions: matched.positions } : {}),
            };
          });

          if (shouldAutoTime) {
            const firstStart = startFrame ?? conv.lines[0]?.inFrame ?? (hint.isScene ? 5 : 0);
            const cues = autoTime(
              built.map((l) => ({ speaker: l.speaker, text: l.text })),
              {
                fps: next.fps,
                locale: targetLocale,
                speed: next.readingSpeed,
                startFrame: firstStart,
                gapFrames,
                beatDuration: effectiveBeatDuration,
              },
            );
            built.forEach((line, i) => {
              line.inFrame = cues[i]!.inFrame;
              if (lines[i]!.outFrame === undefined) delete line.outFrame;
            });
          }

          conv.lines = built;
          const knownParticipants = new Set(next.participants.map((p) => p.id));
          for (const line of built) {
            if (knownParticipants.has(line.speaker) && !conv.participants.includes(line.speaker)) {
              conv.participants.push(line.speaker);
            }
          }
        } else {
          const withLoc = withLocale(next, targetLocale);
          next.locales = withLoc.locales;
          const overrides = next.locales[targetLocale]!;
          const baseById = new Map(conv.lines.map((l) => [l.id, l]));

          for (let i = 0; i < lines.length; i++) {
            const entry = lines[i]!;
            const baseLine = entry.id ? baseById.get(entry.id) : conv.lines[i];
            if (!baseLine) {
              const available = conv.lines.map((l) => l.id).join(', ');
              throw new Error(
                entry.id
                  ? `Line id "${entry.id}" not found in conversation "${conversationId}". Available base line ids: ${available}`
                  : `Locale override line #${i + 1} exceeds base conversation length (${conv.lines.length}). Update the base locale first or pass existing line ids.`,
              );
            }
            overrides.text[baseLine.id] = entry.text;
            if (!shouldAutoTime && (entry.inFrame !== undefined || entry.outFrame !== undefined)) {
              const prevTiming = overrides.timing[baseLine.id];
              const inFrame = entry.inFrame ?? prevTiming?.inFrame ?? baseLine.inFrame;
              overrides.timing[baseLine.id] =
                entry.outFrame !== undefined ? { inFrame, outFrame: entry.outFrame } : { inFrame };
            }
          }

          if (shouldAutoTime) {
            const firstStart = startFrame ?? conv.lines[0]?.inFrame ?? (hint.isScene ? 5 : 0);
            const localizedInputs = conv.lines.map((baseLine) => ({
              speaker: baseLine.speaker,
              text: overrides.text[baseLine.id] ?? baseLine.text,
            }));
            const cues = autoTime(localizedInputs, {
              fps: next.fps,
              locale: targetLocale,
              speed: next.readingSpeed,
              startFrame: firstStart,
              gapFrames,
              beatDuration: effectiveBeatDuration,
            });
            conv.lines.forEach((baseLine, i) => {
              const cue = cues[i]!;
              overrides.timing[baseLine.id] =
                cue.outFrame !== undefined ? { inFrame: cue.inFrame, outFrame: cue.outFrame } : { inFrame: cue.inFrame };
            });
          }

          if (participantLabels) {
            for (const [pid, labelPatch] of Object.entries(participantLabels)) {
              overrides.participants[pid] = { ...overrides.participants[pid], ...labelPatch };
            }
          }
        }

        const saved = await storage.projects.save(projectId, next, { expectedRevision: project.revision, actor });
        const primaryFormat: FormatId = saved.formats[0] ?? '9x16';
        const warnings = validate({ project: saved, format: primaryFormat, locale: targetLocale });
        const resolved = resolveLines(saved, conversationId, targetLocale, 0, effectiveBeatDuration ?? 0);

        return ok({
          projectId: saved.id,
          revision: saved.revision,
          conversationId,
          locale: targetLocale,
          autoTimed: Boolean(shouldAutoTime),
          lines: resolved.map((r) => ({
            id: r.id,
            speaker: r.speaker.id,
            speakerLabel: r.speaker.ownerLabel || r.speaker.displayName,
            text: r.text,
            inFrame: r.inFrame,
            inSec: round2(framesToSeconds(r.inFrame, saved.fps)),
            outFrame: r.outFrame,
            typing: r.typing,
          })),
          warningsSummary: warningCounts(warnings),
          warnings,
        });
      }),
  );

  // 5. muse_update_beat
  server.registerTool(
    'muse_update_beat',
    {
      title: 'Update beat properties',
      description:
        'Update a beat\'s timing, label, enabled flag, and type-specific properties: Phone (device placeholder/asset/webgl3d + finish, per-format scalePercent/cx/cy/height, entrance, exit, punchIn cut|match|zoom, screen/screenUpdate including museChat typeSeconds/sendPauseSeconds/typeVariation/showKeyboard or shared space family-hub/invoices/ski-weekend), Scene (plate, plateTrimInFrame, speakerLabels, per-format plateLayout scale/offsetX/offsetY), or Card (text, background, color, fadeInFrames, reveal, fontScale, mark, wordmark asset/scale/offsetY).',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        beatId: z.string().min(1).describe('Target beat id'),
        label: z.string().optional(),
        durationFrames: z.number().int().min(0).optional(),
        durationSeconds: z.number().min(0).optional().describe('Convenience alternative to durationFrames; converted at project fps'),
        enabled: z.boolean().optional(),

        device: z
          .object({
            kind: z.enum(['placeholder', 'asset', 'webgl3d']),
            asset: z.string().optional(),
            finish: PHONE_FINISH_ENUM.optional(),
            modelAsset: z.string().optional(),
            screenMeshName: z.string().optional(),
            turn: z
              .object({
                yawStartDeg: z.number().optional(),
                yawEndDeg: z.number().optional(),
                pitchStartDeg: z.number().optional(),
                pitchEndDeg: z.number().optional(),
                rollStartDeg: z.number().optional(),
                rollEndDeg: z.number().optional(),
                holdFloatDeg: z.number().optional(),
              })
              .optional(),
          })
          .optional()
          .describe('Phone beat: device style (placeholder, 2D asset, or webgl3d + finish)'),
        layout: z
          .object({
            '9x16': PHONE_LAYOUT_ENTRY_SCHEMA.optional(),
            '16x9': PHONE_LAYOUT_ENTRY_SCHEMA.optional(),
            '4x5': PHONE_LAYOUT_ENTRY_SCHEMA.optional(),
          })
          .optional()
          .describe('Phone beat: per-format rest position (cx, cy) and size (scalePercent or height)'),
        entrance: PHONE_MOVE_PATCH_SCHEMA.optional().describe('Phone beat: entrance animation patch'),
        exit: PHONE_MOVE_PATCH_SCHEMA.nullable().optional().describe('Phone beat: exit animation patch, or null to remove'),
        punchIn: z
          .object({
            mode: PUNCH_IN_MODE_ENUM.optional().describe('cut | match | zoom'),
            startFrame: z.number().int().min(0).optional(),
            durationFrames: z.number().int().min(0).optional(),
            scale: z.number().positive().optional(),
            focusX: z.number().min(0).max(1).optional(),
            focusY: z.number().min(0).max(1).optional(),
            easing: EASING_SCHEMA.optional(),
            rampFrames: z.number().int().min(0).optional(),
            easeFrames: z.number().int().min(0).optional(),
          })
          .nullable()
          .optional()
          .describe('Phone beat: camera punch-in patch (mode: cut | match | zoom), or null to remove'),
        screenStartFrame: z.number().int().optional().describe('Phone beat: beat-relative start frame of screen clock'),
        background: z
          .object({
            kind: z.enum(['transparent', 'color', 'image', 'video']),
            color: z.string().optional(),
            asset: z.string().optional(),
            fit: z.enum(['cover', 'contain']).optional(),
          })
          .optional()
          .describe('Phone beat: background fill'),
        contactShadow: z.boolean().optional().describe('Phone beat: render phone contact shadow'),
        screenUpdate: SCREEN_PATCH_SCHEMA.optional().describe(
          'Phone beat: patch a single screen entry (defaults to index 0; e.g. { typeSeconds, sendPauseSeconds, typeVariation } or { space: "family-hub" })',
        ),
        screen: z
          .union([SCREEN_PATCH_SCHEMA, z.array(SCREEN_PATCH_SCHEMA)])
          .optional()
          .describe('Phone beat: patch screen[index ?? 0] (object) or replace the screen states array'),

        plate: z.string().nullable().optional().describe('Scene beat: video/image plate asset id, or null to clear'),
        plateTrimInFrame: z.number().int().min(0).optional().describe('Scene beat: plate start trim in project frames (e.g. 24 for 1.0 s Weave handle)'),
        conversation: z.string().optional().describe('Scene beat: conversation id'),
        conversationStart: z.number().int().optional().describe('Scene beat: beat-relative offset for dialogue lines'),
        speakerLabels: z.boolean().optional().describe('Scene beat: show speaker owner labels above bubbles'),
        plateLayout: z
          .object({
            '9x16': PLATE_LAYOUT_ENTRY_SCHEMA.optional(),
            '16x9': PLATE_LAYOUT_ENTRY_SCHEMA.optional(),
            '4x5': PLATE_LAYOUT_ENTRY_SCHEMA.optional(),
          })
          .optional()
          .describe('Scene beat: per-format plate fit (mode, scale, offsetX, offsetY, fill)'),

        text: z.string().optional().describe('Card beat: card headline text'),
        cardBackground: z.string().optional().describe('Card beat: background color hex (or pass backgroundColor)'),
        backgroundColor: z.string().optional().describe('Card beat: alias for background color hex'),
        color: z.string().optional().describe('Card beat: text color hex'),
        fadeInFrames: z.number().int().min(0).optional().describe('Card beat: fade-in frames'),
        fontScale: z.number().min(0.4).max(2.5).optional().describe('Card beat: headline size multiplier'),
        reveal: CARD_REVEAL_ENUM.optional().describe('Card beat: staccato | words | fade | none'),
        mark: z
          .object({
            assets: z.array(z.string().min(1)).max(2),
            size: z.number().min(24).max(320).optional(),
          })
          .nullable()
          .optional()
          .describe('Card beat: optional 1-2 avatar/mark lockup above headline, or null to remove'),
        wordmark: z
          .object({
            asset: z.string().min(1).optional(),
            capTop: z.number().min(0).max(1).optional(),
            baseline: z.number().min(0).max(1).optional(),
            scale: z.number().min(0.5).max(2).optional(),
            offsetY: z.number().min(-0.5).max(0.5).optional(),
          })
          .nullable()
          .optional()
          .describe(
            'Card beat: inline brand wordmark at the {{wordmark}} headline token, merged into the existing config (asset image id, capTop/baseline 0..1 inside the image, scale 0.5..2 on top of the cap-height match, offsetY -0.5..0.5 of the headline font size, positive = down), or null to remove',
          ),
        locale: z.string().optional().describe('Card beat: when non-default, write text into locales[locale].strings["card:<beatId>"]'),
      },
    },
    async (args) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(args.projectId);
        if (await storage.projects.isTemplate(args.projectId)) {
          return fail(
            `Project "${args.projectId}" is a read-only template. Clone it first with muse_create_project({ name: "...", fromId: "${args.projectId}" }) before editing beats.`,
            { isTemplate: true, suggestedAction: 'muse_create_project' },
          );
        }

        const next = structuredClone(project);
        const beat = next.beats.find((b) => b.id === args.beatId);
        if (!beat) {
          const ids = next.beats.map((b) => b.id).join(', ') || '(none)';
          return fail(`Beat "${args.beatId}" not found in "${args.projectId}". Available beats: ${ids}`);
        }

        if (args.label !== undefined) beat.label = args.label;
        if (args.durationFrames !== undefined) beat.durationFrames = args.durationFrames;
        else if (args.durationSeconds !== undefined) beat.durationFrames = secondsToFrames(args.durationSeconds, next.fps);
        if (args.enabled !== undefined) beat.enabled = args.enabled;

        if (beat.type === 'phone') {
          const pb: PhoneBeat = beat;

          if (args.device) {
            if (args.device.kind === 'placeholder') {
              pb.device = { kind: 'placeholder' };
            } else if (args.device.kind === 'asset') {
              const assetId = args.device.asset ?? (pb.device.kind === 'asset' ? pb.device.asset : undefined);
              if (!assetId) throw new Error('device.asset is required when device.kind is "asset".');
              pb.device = { kind: 'asset', asset: assetId };
            } else {
              const prev = pb.device.kind === 'webgl3d' ? pb.device : undefined;
              pb.device = {
                kind: 'webgl3d',
                ...(args.device.finish !== undefined ? { finish: args.device.finish } : prev?.finish ? { finish: prev.finish } : {}),
                ...(args.device.modelAsset !== undefined
                  ? { modelAsset: args.device.modelAsset }
                  : prev?.modelAsset
                    ? { modelAsset: prev.modelAsset }
                    : {}),
                ...(args.device.screenMeshName !== undefined
                  ? { screenMeshName: args.device.screenMeshName }
                  : prev?.screenMeshName
                    ? { screenMeshName: prev.screenMeshName }
                    : {}),
                ...(args.device.turn !== undefined
                  ? { turn: { ...prev?.turn, ...args.device.turn } }
                  : prev?.turn
                    ? { turn: prev.turn }
                    : {}),
              };
            }
          }

          if (args.layout) {
            for (const fmtId of ['9x16', '16x9', '4x5'] as const) {
              const patch = args.layout[fmtId];
              if (!patch) continue;
              const format = getFormat(fmtId);
              const current = getPhoneRest(pb, format);
              const baseHeight = getPhoneRest({ ...pb, layout: {} }, format).height;
              const height =
                patch.height !== undefined
                  ? patch.height
                  : patch.scalePercent !== undefined
                    ? Math.round((baseHeight * patch.scalePercent) / 100)
                    : current.height;
              pb.layout[fmtId] = {
                cx: patch.cx ?? current.cx,
                cy: patch.cy ?? current.cy,
                height,
              };
            }
          }

          if (args.entrance) {
            pb.entrance = { ...pb.entrance, ...args.entrance };
          }

          if (args.exit === null) {
            delete pb.exit;
          } else if (args.exit) {
            pb.exit = {
              direction: args.exit.direction ?? pb.exit?.direction ?? 'bottom',
              startFrame: args.exit.startFrame ?? pb.exit?.startFrame ?? Math.max(0, pb.durationFrames - 18),
              durationFrames: args.exit.durationFrames ?? pb.exit?.durationFrames ?? 18,
              easing: args.exit.easing ?? pb.exit?.easing ?? 'easeInCubic',
            };
          }

          if (args.punchIn === null) {
            delete pb.punchIn;
          } else if (args.punchIn) {
            const prev = pb.punchIn;
            const mode = args.punchIn.mode ?? prev?.mode;
            const defaultDuration =
              mode === 'cut' ? 0 : mode === 'zoom' ? (prev?.durationFrames && prev.durationFrames > 0 ? prev.durationFrames : 18) : (prev?.durationFrames ?? 0);
            const merged: PhonePunchIn = {
              startFrame: args.punchIn.startFrame ?? prev?.startFrame ?? Math.max(0, Math.min(30, pb.durationFrames - 1)),
              durationFrames: args.punchIn.durationFrames ?? defaultDuration,
              scale: args.punchIn.scale ?? prev?.scale ?? 1.5,
              ...(args.punchIn.focusX !== undefined
                ? { focusX: args.punchIn.focusX }
                : prev?.focusX !== undefined
                  ? { focusX: prev.focusX }
                  : {}),
              ...(args.punchIn.focusY !== undefined
                ? { focusY: args.punchIn.focusY }
                : prev?.focusY !== undefined
                  ? { focusY: prev.focusY }
                  : {}),
              ...(args.punchIn.easing !== undefined
                ? { easing: args.punchIn.easing }
                : prev?.easing !== undefined
                  ? { easing: prev.easing }
                  : {}),
              ...(mode !== undefined ? { mode } : {}),
              ...(args.punchIn.rampFrames !== undefined
                ? { rampFrames: args.punchIn.rampFrames }
                : prev?.rampFrames !== undefined
                  ? { rampFrames: prev.rampFrames }
                  : {}),
              ...(args.punchIn.easeFrames !== undefined
                ? { easeFrames: args.punchIn.easeFrames }
                : prev?.easeFrames !== undefined
                  ? { easeFrames: prev.easeFrames }
                  : {}),
            };
            pb.punchIn = merged;
          }

          if (args.screenStartFrame !== undefined) pb.screenStartFrame = args.screenStartFrame;
          if (args.background !== undefined) pb.background = args.background;
          if (args.contactShadow !== undefined) pb.contactShadow = args.contactShadow;

          if (args.screen !== undefined) {
            if (Array.isArray(args.screen)) {
              pb.screen = args.screen.map((patch, idx) => applyScreenPatch(pb.screen[idx], patch));
            } else {
              const idx = args.screen.index ?? 0;
              pb.screen[idx] = applyScreenPatch(pb.screen[idx], args.screen);
            }
          }
          if (args.screenUpdate !== undefined) {
            const idx = args.screenUpdate.index ?? 0;
            pb.screen[idx] = applyScreenPatch(pb.screen[idx], args.screenUpdate);
          }
        } else if (beat.type === 'scene') {
          const sb: SceneBeat = beat;
          if (args.plate === null) delete sb.plate;
          else if (args.plate !== undefined) sb.plate = args.plate;
          if (args.plateTrimInFrame !== undefined) sb.plateTrimInFrame = args.plateTrimInFrame;
          if (args.conversation !== undefined) sb.conversation = args.conversation;
          if (args.conversationStart !== undefined) sb.conversationStart = args.conversationStart;
          if (args.speakerLabels !== undefined) sb.speakerLabels = args.speakerLabels;

          if (args.plateLayout) {
            for (const fmtId of ['9x16', '16x9', '4x5'] as const) {
              const patch = args.plateLayout[fmtId];
              if (!patch) continue;
              const current = getPlateFit(sb, getFormat(fmtId));
              sb.plateLayout[fmtId] = {
                mode: patch.mode ?? current.mode,
                scale: patch.scale ?? current.scale,
                offsetX: patch.offsetX ?? current.offsetX,
                offsetY: patch.offsetY ?? current.offsetY,
                ...(patch.fill !== undefined ? { fill: patch.fill } : current.fill !== undefined ? { fill: current.fill } : {}),
              };
            }
          }
        } else {
          const cb: CardBeat = beat;
          if (args.text !== undefined) {
            if (args.locale && args.locale !== next.defaultLocale) {
              const withLoc = withLocale(next, args.locale);
              next.locales = withLoc.locales;
              next.locales[args.locale]!.strings[`card:${cb.id}`] = args.text;
            } else {
              cb.text = args.text;
            }
          }
          const cardBg = args.cardBackground ?? args.backgroundColor ?? (args.background?.kind === 'color' ? args.background.color : undefined);
          if (cardBg !== undefined) cb.background = cardBg;
          if (args.color !== undefined) cb.color = args.color;
          if (args.fadeInFrames !== undefined) cb.fadeInFrames = args.fadeInFrames;
          if (args.fontScale !== undefined) cb.fontScale = args.fontScale;
          if (args.reveal !== undefined) cb.reveal = args.reveal;
          if (args.mark === null) delete cb.mark;
          else if (args.mark !== undefined) cb.mark = args.mark;
          if (args.wordmark === null) delete cb.wordmark;
          else if (args.wordmark !== undefined) {
            const asset = args.wordmark.asset ?? cb.wordmark?.asset;
            if (!asset) return fail('wordmark.asset is required when the card has no wordmark yet');
            cb.wordmark = { ...cb.wordmark, ...args.wordmark, asset };
          }
        }

        const saved = await storage.projects.save(args.projectId, next, { expectedRevision: project.revision, actor });
        const savedBeat = saved.beats.find((b) => b.id === args.beatId)!;
        const primaryFormat: FormatId = saved.formats[0] ?? '9x16';
        const targetLocale = args.locale ?? saved.defaultLocale;
        const warnings = validate({ project: saved, format: primaryFormat, locale: targetLocale });

        return ok({
          projectId: saved.id,
          revision: saved.revision,
          beat: savedBeat,
          warningsSummary: warningCounts(warnings),
          warnings,
        });
      }),
  );

  // 6. muse_import_asset
  server.registerTool(
    'muse_import_asset',
    {
      title: 'Import media asset',
      description:
        'Import a video, image, or audio file into a project. Accepts `sourceUrl` (HTTPS/presigned URL), `base64` / `dataUrl` (for small images/avatars), or `filePath` (local mode only). Probes metadata, samples edgeColor, builds an H.264 preview proxy for videos, deduplicates by sha256, and optionally assigns to assignToBeatId.',
      inputSchema: {
        projectId: z.string().min(1).describe('Target project id'),
        filePath: z.string().min(1).optional().describe('Local file path (local stdio/FS mode only)'),
        sourceUrl: z.string().url().optional().describe('HTTPS URL to download media from (works in both cloud and local modes)'),
        base64: z.string().min(1).optional().describe('Base64 bytes or data:<mime>;base64,... string for small images/avatars'),
        fileName: z.string().min(1).optional().describe('Optional file name when importing via base64 or sourceUrl'),
        kind: z.enum(['image', 'video', 'audio', 'avatar', 'device']).optional().describe('Optional explicit asset kind'),
        label: z.string().optional().describe('Optional human-readable asset label'),
        placeholder: z.boolean().optional().describe('Mark asset as a stand-in placeholder (default false)'),
        assignToBeatId: z.string().optional().describe('Optional beat id to attach this asset to immediately'),
        assignRole: z
          .enum(['plate', 'screen', 'background', 'device'])
          .optional()
          .describe('For phone beats: "screen" (default), "background", or "device". Scene beats always assign "plate".'),
        plateTrimInFrame: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Optional plateTrimInFrame when assigning a video plate to a scene beat (e.g. 24 for a 1.0 s Weave handle)'),
      },
    },
    async ({ projectId, filePath, sourceUrl, base64, fileName, kind, label, placeholder, assignToBeatId, assignRole, plateTrimInFrame }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        if (await storage.projects.isTemplate(projectId)) {
          return fail(
            `Project "${projectId}" is a read-only template. Clone it first with muse_create_project({ name: "...", fromId: "${projectId}" }).`,
            { isTemplate: true },
          );
        }
        if (assignToBeatId && !project.beats.some((b) => b.id === assignToBeatId)) {
          const ids = project.beats.map((b) => b.id).join(', ') || '(none)';
          return fail(`Beat "${assignToBeatId}" not found in "${projectId}". Available beats: ${ids}`);
        }

        const editorUploadUrl = editorDeepLink(baseEditorUrl(storage), projectId, { panel: 'assets' });

        if (!filePath && !sourceUrl && !base64) {
          return fail(
            'Provide one of "sourceUrl", "base64", or (in local mode) "filePath". For large local files on your laptop, drag-and-drop them directly in the hosted editor Assets panel.',
            { editorUploadUrl },
          );
        }

        let importedAsset;
        let deduplicatedOnDisk = false;

        if (storage.mode === 'cloud') {
          if (filePath && !sourceUrl && !base64) {
            return fail(
              'Local file paths are not accessible to the remote cloud server. Pass a downloadable HTTPS "sourceUrl", pass "base64" for small images, or upload the file directly in the hosted editor.',
              { editorUploadUrl },
            );
          }
          const payload = sourceUrl
            ? await downloadRemoteUrl(sourceUrl, fetchImpl, { allowLocalhost: false })
            : decodeBase64OrDataUrl(base64!, fileName ?? 'upload.png');
          const result = await ingestBufferToCloudAsset(storage.assets, {
            bytes: payload.bytes,
            fileName: fileName ?? payload.fileName,
            mimeType: payload.mimeType,
            kind,
            label,
            originalPath: sourceUrl ?? fileName ?? payload.fileName,
            placeholder,
            actor,
          });
          importedAsset = result.asset;
          deduplicatedOnDisk = result.deduplicated;
        } else if (sourceUrl || base64) {
          const payload = sourceUrl
            ? await downloadRemoteUrl(sourceUrl, fetchImpl, { allowLocalhost: true })
            : decodeBase64OrDataUrl(base64!, fileName ?? 'upload.png');
          const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-mcp-import-'));
          const tmpPath = path.join(tmpDir, path.basename(fileName ?? payload.fileName));
          try {
            await fs.writeFile(tmpPath, payload.bytes);
            const imported = await importLocalFile(storage.repoRoot, {
              filePath: tmpPath,
              kind,
              label: label ?? fileName ?? payload.fileName,
              placeholder,
              onWarn: log,
            });
            importedAsset = imported.asset;
            deduplicatedOnDisk = imported.deduplicatedOnDisk;
          } finally {
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
          }
        } else {
          const imported = await importLocalFile(storage.repoRoot, {
            filePath: filePath!,
            kind,
            label,
            placeholder,
            onWarn: log,
          });
          importedAsset = imported.asset;
          deduplicatedOnDisk = imported.deduplicatedOnDisk;
        }

        const next = structuredClone(project);
        const { asset, reusedInProject } = registerAssetInProject(next, importedAsset, label);
        const assigned = assignToBeatId
          ? assignAssetToBeat(next, asset, assignToBeatId, { role: assignRole as AssignRole | undefined, plateTrimInFrame })
          : null;

        const saved = await storage.projects.save(projectId, next, { expectedRevision: project.revision, actor });
        return ok({
          projectId: saved.id,
          revision: saved.revision,
          asset,
          deduplicatedOnDisk,
          reusedInProject,
          assigned,
          editorUploadUrl,
        });
      }),
  );

  // 6b. muse_import_asset_from_url
  server.registerTool(
    'muse_import_asset_from_url',
    {
      title: 'Import remote image/video from URL',
      description:
        'Fetch an image or video from a remote HTTPS URL (e.g. produced by Figma, Weave, or Higgsfield MCP), validate against SSRF and size limits, save into Muse Storage (local assets/ or Private Vercel Blob), register on the project, and optionally attach directly to beatId.',
      inputSchema: {
        projectId: z.string().min(1).describe('Target project id'),
        url: z.string().url().describe('Remote HTTPS image or video URL'),
        kind: z
          .enum(['plate', 'screen', 'avatar', 'image', 'video', 'audio', 'device'])
          .describe('Semantic role or media kind: "plate" (scene plate), "screen" (phone screen), "avatar", or explicit asset kind'),
        filename: z.string().min(1).optional().describe('Optional filename override (e.g. "hero-plate.mp4")'),
        label: z.string().optional().describe('Optional human-readable asset label'),
        beatId: z.string().optional().describe('Optional beat id to attach this asset to immediately'),
        plateTrimInFrame: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Optional plateTrimInFrame when attaching a plate to a scene beat'),
      },
    },
    async ({ projectId, url, kind, filename, label, beatId, plateTrimInFrame }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        if (await storage.projects.isTemplate(projectId)) {
          return fail(
            `Project "${projectId}" is a read-only template. Clone it first with muse_create_project({ name: "...", fromId: "${projectId}" }).`,
            { isTemplate: true },
          );
        }
        if (beatId && !project.beats.some((b) => b.id === beatId)) {
          const ids = project.beats.map((b) => b.id).join(', ') || '(none)';
          return fail(`Beat "${beatId}" not found in "${projectId}". Available beats: ${ids}`);
        }

        const payload = await downloadRemoteUrl(url, fetchImpl, {
          allowLocalhost: storage.mode === 'fs',
        });

        const explicitAssetKind =
          kind === 'plate' || kind === 'screen' ? undefined : kind;
        const resolvedAssignRole: AssignRole | undefined =
          kind === 'plate' ? 'plate' : kind === 'screen' ? 'screen' : kind === 'device' ? 'device' : undefined;
        const effectiveFileName = filename?.trim() || payload.fileName;

        let importedAsset;
        let deduplicatedOnDisk = false;

        if (storage.mode === 'cloud') {
          const result = await ingestBufferToCloudAsset(storage.assets, {
            bytes: payload.bytes,
            fileName: effectiveFileName,
            mimeType: payload.mimeType,
            kind: explicitAssetKind,
            label: label ?? effectiveFileName,
            originalPath: url,
            actor,
          });
          importedAsset = result.asset;
          deduplicatedOnDisk = result.deduplicated;
        } else {
          const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-url-import-'));
          const tmpPath = path.join(tmpDir, path.basename(effectiveFileName));
          try {
            await fs.writeFile(tmpPath, payload.bytes);
            const imported = await importLocalFile(storage.repoRoot, {
              filePath: tmpPath,
              kind: explicitAssetKind,
              label: label ?? effectiveFileName,
              onWarn: log,
            });
            importedAsset = imported.asset;
            deduplicatedOnDisk = imported.deduplicatedOnDisk;
          } finally {
            await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
          }
        }

        const next = structuredClone(project);
        const { asset, reusedInProject } = registerAssetInProject(next, importedAsset, label);
        const assigned = beatId
          ? assignAssetToBeat(next, asset, beatId, { role: resolvedAssignRole, plateTrimInFrame })
          : null;

        const saved = await storage.projects.save(projectId, next, { expectedRevision: project.revision, actor });
        return ok({
          projectId: saved.id,
          revision: saved.revision,
          asset,
          deduplicatedOnDisk,
          reusedInProject,
          assigned,
          editorUrl: editorDeepLink(baseEditorUrl(storage), saved.id, { panel: 'assets' }),
        });
      }),
  );

  // 7. muse_import_figma
  server.registerTool(
    'muse_import_figma',
    {
      title: 'Import Figma frame',
      description:
        'Export a Figma frame URL at @3x (default) via the Figma REST API, store it in project assets (local disk or Private Vercel Blob), and optionally assign it to a beat. Uses the user\'s connected Figma account or FIGMA_TOKEN fallback.',
      inputSchema: {
        projectId: z.string().min(1).describe('Target project id'),
        url: z.string().min(1).describe('Figma frame URL including ?node-id=..., e.g. https://www.figma.com/design/<fileKey>/<name>?node-id=39-2320'),
        scale: z.number().min(0.01).max(4).optional().describe('Export PNG scale multiplier (default 3)'),
        label: z.string().optional().describe('Optional label override'),
        assignToBeatId: z.string().optional().describe('Optional beat id to assign the imported frame to'),
        assignRole: z.enum(['screen', 'background', 'plate', 'device']).optional().describe('Role when assigning to a phone beat (default "screen")'),
      },
    },
    async ({ projectId, url, scale, label, assignToBeatId, assignRole }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        if (await storage.projects.isTemplate(projectId)) {
          return fail(
            `Project "${projectId}" is a read-only template. Clone it first with muse_create_project({ name: "...", fromId: "${projectId}" }).`,
            { isTemplate: true },
          );
        }
        if (assignToBeatId && !project.beats.some((b) => b.id === assignToBeatId)) {
          const ids = project.beats.map((b) => b.id).join(', ') || '(none)';
          return fail(`Beat "${assignToBeatId}" not found in "${projectId}". Available beats: ${ids}`);
        }

        const resolvedFigma = await resolveFigmaTokenForUser({
          userId,
          storage,
          fetchImpl,
        });
        if (!resolvedFigma) {
          return fail(
            storage.mode === 'cloud'
              ? 'Figma is not connected. Open Muse Studio > Connections > Figma to link your Figma account (or set FIGMA_TOKEN on the server).'
              : `Figma is not connected. Open Connections > Figma in Muse Studio, or add "FIGMA_TOKEN=<your-token>" to ${path.join(storage.repoRoot, '.env.local')} and retry.`,
            { tokenConfigured: false },
          );
        }

        const imported = await importFigmaNode({
          root: storage.repoRoot,
          token: resolvedFigma.token,
          authMode: resolvedFigma.authMode,
          url,
          scale: scale ?? DEFAULT_FIGMA_SCALE,
          assetStore: storage.mode === 'cloud' ? storage.assets : undefined,
          actor,
          fetch: fetchImpl,
        });
        if (label?.trim()) imported.label = label.trim();

        const next = structuredClone(project);
        const { asset, reusedInProject } = registerAssetInProject(next, imported, label);
        const assigned = assignToBeatId
          ? assignAssetToBeat(next, asset, assignToBeatId, { role: assignRole as AssignRole | undefined })
          : null;

        const saved = await storage.projects.save(projectId, next, { expectedRevision: project.revision, actor });
        return ok({
          projectId: saved.id,
          revision: saved.revision,
          asset,
          reusedInProject,
          assigned,
        });
      }),
  );

  // 8. muse_validate
  server.registerTool(
    'muse_validate',
    {
      title: 'Validate project',
      description:
        'Run engine validate() on a project for a format (default "9x16") and locale (default "en-US" / project.defaultLocale) and return all errors, warnings, and info notices.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        format: FORMAT_ENUM.optional().describe('Format to validate (default "9x16")'),
        locale: z.string().optional().describe('Locale to validate (default project.defaultLocale / "en-US")'),
      },
    },
    async ({ projectId, format, locale }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        const targetFormat: FormatId = format ?? '9x16';
        const targetLocale = locale?.trim() || project.defaultLocale || 'en-US';
        const warnings = validate({ project, format: targetFormat, locale: targetLocale });
        return ok({
          projectId: project.id,
          revision: project.revision,
          format: targetFormat,
          locale: targetLocale,
          summary: warningCounts(warnings),
          warnings,
        });
      }),
  );

  // 9. muse_analyze_motion
  server.registerTool(
    'muse_analyze_motion',
    {
      title: 'Analyze scene reaction motion',
      description:
        'Run reaction-sync motion analysis on a scene beat\'s video plate, returning detected character reaction onsets, bestPlateTrim, and snapLinesToReactions proposals. Optionally apply "plate" or "cues" directly and save.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        beatId: z.string().optional().describe('Scene beat id (defaults to the first enabled scene beat with a video plate)'),
        locale: z.string().optional().describe('Locale whose cues to evaluate (default: project.defaultLocale)'),
        leadFrames: z.number().int().min(0).optional().describe(`Frames before reaction onset that bubble pops (default ${DEFAULT_LEAD_FRAMES})`),
        windowFrames: z.number().int().min(0).optional().describe(`Max frames a cue may move (default ${DEFAULT_SNAP_WINDOW})`),
        refresh: z.boolean().optional().describe('Bypass cache/motion and re-analyze the video plate (default false)'),
        apply: z
          .enum(['plate', 'cues'])
          .optional()
          .describe('Optional: write the proposed best plateTrimInFrame ("plate") or snapped cue times ("cues") to the project'),
      },
    },
    async ({ projectId, beatId, locale, leadFrames, windowFrames, refresh, apply }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        const beat = beatId
          ? project.beats.find((b) => b.id === beatId)
          : project.beats.find(
              (b): b is SceneBeat =>
                b.type === 'scene' && b.enabled !== false && project.assets.some((a) => a.id === b.plate && a.kind === 'video'),
            );
        if (!beat) {
          return fail(
            beatId
              ? `Beat "${beatId}" not found in "${projectId}".`
              : `No enabled scene beat with a video plate found in "${projectId}".`,
          );
        }
        if (beat.type !== 'scene') {
          return fail(`Beat "${beat.id}" is a "${beat.type}" beat; motion analysis requires a scene beat.`);
        }

        const motion = await getBeatMotionWithStorage(storage, project, beat.id, {
          refresh: Boolean(refresh),
          onAnalyze: ({ assetId, path: assetPath }) => log(`Analyzing motion for ${assetId} (${assetPath})...`),
        });

        const targetLocale = locale?.trim() || project.defaultLocale;
        const lines = snapLinesForBeat(project, beat, targetLocale, { lockBaseTiming: true });
        const trimResult = bestPlateTrim(lines, motion, {
          lead: leadFrames,
          beatDuration: beat.durationFrames,
        });
        const snapResult = snapLinesToReactions(lines, motion, {
          fps: project.fps,
          locale: targetLocale,
          readingSpeed: project.readingSpeed,
          beatDuration: beat.durationFrames,
          lead: leadFrames,
          window: windowFrames,
          trimIn: motion.trimIn,
        });

        let applied: Record<string, unknown> | null = null;
        let revision = project.revision;

        if (apply) {
          if (await storage.projects.isTemplate(projectId)) {
            return fail(
              `Project "${projectId}" is a read-only template. Clone it first before applying "${apply}".`,
              { isTemplate: true },
            );
          }
          if (apply === 'plate') {
            if (trimResult.best.trim !== motion.trimIn) {
              const next = structuredClone(project);
              const targetBeat = next.beats.find((b) => b.id === beat.id) as SceneBeat;
              targetBeat.plateTrimInFrame = trimResult.best.trim;
              const saved = await storage.projects.save(projectId, next, { expectedRevision: project.revision, actor });
              revision = saved.revision;
              applied = { mode: 'plate', changed: true, from: motion.trimIn, to: trimResult.best.trim, revision };
            } else {
              applied = { mode: 'plate', changed: false, trimIn: motion.trimIn, revision };
            }
          } else if (apply === 'cues') {
            const edits = timingEdits(project, beat, targetLocale, snapResult.lines);
            if (edits.length > 0) {
              const next = applyTimingEdits(project, edits);
              const saved = await storage.projects.save(projectId, next, { expectedRevision: project.revision, actor });
              revision = saved.revision;
              applied = { mode: 'cues', changed: true, edits, revision };
            } else {
              applied = { mode: 'cues', changed: false, edits: [], revision };
            }
          }
        }

        return ok({
          projectId: project.id,
          revision,
          beatId: beat.id,
          locale: targetLocale,
          assetId: motion.assetId,
          fps: motion.fps,
          plateFrameCount: motion.plateFrameCount,
          currentTrimIn: motion.trimIn,
          beatDuration: beat.durationFrames,
          cached: Boolean(motion.cached),
          analysis: {
            width: motion.analysis.width,
            height: motion.analysis.height,
            elapsedMs: motion.analysis.elapsedMs,
          },
          participants: motion.participants.map((id) => {
            const p = project.participants.find((x) => x.id === id);
            return { id, displayName: p?.displayName ?? id, ownerLabel: p?.ownerLabel ?? '' };
          }),
          events: motion.events.map((e) => ({
            ...e,
            beatFrame: plateToBeat(e.plateFrame, motion.trimIn),
          })),
          bestPlateTrim: {
            range: trimResult.range,
            current: trimResult.current,
            best: trimResult.best,
            alternatives: trimResult.alternatives,
          },
          cueSnap: snapResult,
          applied,
        });
      }),
  );

  // 10. muse_export_beat_sheet
  server.registerTool(
    'muse_export_beat_sheet',
    {
      title: 'Export Weave Beat Sheet & Seedance prompt',
      description:
        'Export the exact Weave Beat By Beat Markdown table + JSON beat sheet (kind: "muse-beat-sheet") AND ready-to-paste Seedance 2.5 Beat Motion Prompt for any scene beat, using real cue times, project fps, 1.0 s handle, cast labels/outfits, and optional ending gesture.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        beatId: z.string().optional().describe('Scene beat id (defaults to the first enabled scene beat)'),
        locale: z.string().optional().describe('Locale for bubble context text and owner labels (default: project.defaultLocale)'),
        video: z.string().optional().describe('Lowercase video slug: e.g. "parents", "friends", "smb", "hero"'),
        scene: z.string().optional().describe('Lowercase scene slug: e.g. "pickup", "skitrip", "invoices"'),
        pair: z.string().optional().describe('Lowercase pair slug: e.g. "plushduo", "skiduo", "shopduo"'),
        version: z.number().int().min(1).max(99).optional().describe('Version number (default 1 -> v01)'),
        cast: z
          .object({
            left: z
              .object({
                participant: z.string().optional(),
                look: z.string().optional(),
                action: z.string().optional(),
              })
              .optional(),
            right: z
              .object({
                participant: z.string().optional(),
                look: z.string().optional(),
                action: z.string().optional(),
              })
              .optional(),
          })
          .optional()
          .describe('Optional cast overrides for left/right chairs (participant id, outfit look description, working action)'),
        reactions: z
          .record(
            z.string(),
            z.object({
              reaction: z.string().optional(),
              listener: z.string().optional(),
            }),
          )
          .optional()
          .describe('Optional per-lineId reaction and listener descriptions overriding the Weave skill defaults'),
        endingGesture: z
          .enum(['fist-bump', 'heart-react', 'none'])
          .optional()
          .describe('Optional ending gesture beat after the last line (default "fist-bump")'),
        durationSec: z.number().int().min(1).optional().describe('Optional explicit Seedance node duration in whole seconds'),
      },
    },
    async (args) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(args.projectId);
        const exported = generateWeaveBeatSheet(project, {
          beatId: args.beatId,
          locale: args.locale,
          video: args.video,
          scene: args.scene,
          pair: args.pair,
          version: args.version,
          cast: args.cast,
          reactions: args.reactions,
          endingGesture: args.endingGesture,
          durationSec: args.durationSec,
        });
        return ok(exported);
      }),
  );

  // 11. muse_render
  server.registerTool(
    'muse_render',
    {
      title: 'Render video outputs',
      description:
        'Render a project via Playwright + ffmpeg (1080p MP4 combined, optional transparent ProRes 4444 / PNG overlay sequences, stills, review overlays, motion blur). In cloud mode (or when async: true), enqueues a durable Vercel Sandbox render job and returns immediately with jobId so you can poll via muse_get_render_status.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        formats: z.array(FORMAT_ENUM).min(1).optional().describe('Formats to render (default: project.formats)'),
        layers: z
          .array(LAYER_ENUM)
          .min(1)
          .optional()
          .describe('Layers to render ("phone", "bubbles", "combined"). Defaults to ["combined"] unless transparentLayers is true.'),
        locales: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe('Locales to render (default: [project.defaultLocale]; pass ["all"] for every locale)'),
        transparentLayers: z
          .boolean()
          .optional()
          .describe('When true and layers is omitted, renders phone + bubbles (ProRes 4444 + PNG sequences) alongside combined MP4'),
        motionBlur: z
          .union([
            z.boolean(),
            z.object({
              enabled: z.boolean(),
              samples: z.number().int().optional(),
              shutterAngle: z.number().optional(),
            }),
          ])
          .optional()
          .describe('Shutter motion blur (default true: 180°, 7 samples; pass false to disable)'),
        reviewOverlay: z
          .union([PLATFORM_ENUM, z.array(PLATFORM_ENUM)])
          .optional()
          .describe('Optional REVIEW ONLY platform UI overlay(s) ("reels" | "tiktok" | "shorts") burned into extra 9x16 combined copies'),
        stills: z.array(z.number().int().min(0)).optional().describe('Timeline frames to also save as PNG stills'),
        beatIds: z.array(z.string().min(1)).optional().describe('Render only these beat ids in project order (ignores enabled)'),
        frameRange: z.tuple([z.number().int().min(0), z.number().int().min(1)]).optional().describe('[startFrame, endFrame) exclusive range'),
        includePlateAudio: z.boolean().optional().describe('Mux scene plate audio into combined MP4 (default false)'),
        showPlaceholderLabels: z.boolean().optional().describe('Burn PLACEHOLDER pills into frames (default false)'),
        concurrency: z.number().int().min(1).max(16).optional().describe('Parallel Playwright pages (default 4)'),
        outDir: z.string().optional().describe('Optional output folder path (local mode only)'),
        async: z.boolean().optional().describe('Return immediately with jobId and poll via muse_get_render_status (always true in cloud mode)'),
        waitSeconds: z.number().int().min(0).max(20).optional().describe('In async mode, optionally wait up to 20s before returning if the job finishes fast'),
      },
    },
    async (args) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(args.projectId);

        const formats: FormatId[] = args.formats ?? project.formats;
        const layers: LayerId[] =
          args.layers ?? (args.transparentLayers ? ['phone', 'bubbles', 'combined'] : ['combined']);
        const hasOverlay = layers.some((l) => l !== 'combined');
        const hasCombined = layers.includes('combined');

        let locales = args.locales ?? [project.defaultLocale];
        if (locales.length === 1 && locales[0] === 'all') {
          locales = listLocales(project);
        }

        const reviewOverlays: PlatformId[] | undefined =
          args.reviewOverlay === undefined
            ? undefined
            : Array.isArray(args.reviewOverlay)
              ? args.reviewOverlay
              : [args.reviewOverlay];

        const motionBlur: MotionBlurSpec | undefined =
          args.motionBlur === undefined
            ? undefined
            : typeof args.motionBlur === 'boolean'
              ? { enabled: args.motionBlur }
              : args.motionBlur;

        const useAsync = storage.mode === 'cloud' || Boolean(args.async) || Boolean(opts.dispatchCloudRender);

        if (useAsync) {
          const jobId = newId('job');
          const jobSpec: RenderJobSpec = {
            projectPath: projectRelPathForId(project.id),
            formats,
            layers,
            locales,
            outputs: {
              pngSequence: hasOverlay,
              prores: hasOverlay,
              mp4: hasCombined,
              ...(args.stills ? { stills: args.stills } : {}),
            },
            ...(args.beatIds ? { beatIds: args.beatIds } : {}),
            ...(args.frameRange ? { frameRange: args.frameRange } : {}),
            ...(args.includePlateAudio !== undefined ? { includePlateAudio: args.includePlateAudio } : {}),
            ...(args.concurrency !== undefined ? { concurrency: args.concurrency } : {}),
            ...(motionBlur ? { motionBlur } : {}),
            ...(args.showPlaceholderLabels !== undefined ? { showPlaceholderLabels: args.showPlaceholderLabels } : {}),
          };

          await storage.renderJobs.create({
            id: jobId,
            projectId: project.id,
            projectRevision: project.revision,
            requestedBy: actor,
            spec: jobSpec,
          });

          if (opts.dispatchCloudRender) {
            const dispatched = await opts.dispatchCloudRender({
              jobId,
              projectId: project.id,
              spec: jobSpec,
              requestedBy: actor,
            });
            if (dispatched.workflowRunId) {
              await storage.renderJobs.setWorkflowRunId(jobId, dispatched.workflowRunId);
            }
          }

          // Optional short wait so fast stills/clips can complete in one tool round-trip.
          const waitSec = args.waitSeconds ?? 0;
          if (waitSec > 0) {
            const deadline = Date.now() + waitSec * 1000;
            while (Date.now() < deadline) {
              const current = await storage.renderJobs.get(jobId);
              if (current && (current.status === 'done' || current.status === 'error' || current.status === 'cancelled')) {
                return ok({
                  jobId,
                  projectId: project.id,
                  status: current.status,
                  progress: current.progress,
                  outputs: current.outputs,
                  error: current.error,
                  editorUrl: editorDeepLink(baseEditorUrl(storage), project.id),
                });
              }
              await new Promise((r) => setTimeout(r, 1000));
            }
          }

          const latest = await storage.renderJobs.get(jobId);
          return ok({
            jobId,
            projectId: project.id,
            status: latest?.status ?? 'queued',
            progress: latest?.progress ?? { jobId, phase: 'queued' },
            pollWith: 'muse_get_render_status',
            editorUrl: editorDeepLink(baseEditorUrl(storage), project.id),
            message: `Render job ${jobId} queued. Call muse_get_render_status({ jobId: "${jobId}" }) to check progress and retrieve download URLs.`,
          });
        }

        // Local synchronous render path (stdio / FS mode).
        const root = storage.repoRoot;
        const projectPath = path.join(root, projectRelPathForId(args.projectId));
        const outDir =
          args.outDir ??
          (path.resolve(root) !== path.resolve(REPO_ROOT)
            ? path.join(root, 'exports', safeNamePart(project.id), timestampDirName())
            : undefined);

        const spec: RenderJobRequest = {
          projectPath,
          formats,
          layers,
          locales,
          outputs: {
            pngSequence: hasOverlay,
            prores: hasOverlay,
            mp4: hasCombined,
            ...(args.stills ? { stills: args.stills } : {}),
          },
          ...(args.beatIds ? { beatIds: args.beatIds } : {}),
          ...(args.frameRange ? { frameRange: args.frameRange } : {}),
          ...(outDir ? { outDir } : {}),
          ...(args.includePlateAudio !== undefined ? { includePlateAudio: args.includePlateAudio } : {}),
          ...(args.concurrency !== undefined ? { concurrency: args.concurrency } : {}),
          ...(reviewOverlays ? { reviewOverlays } : {}),
          ...(motionBlur ? { motionBlur } : {}),
          ...(args.showPlaceholderLabels !== undefined ? { showPlaceholderLabels: args.showPlaceholderLabels } : {}),
        };

        const jobId = newId('job');
        await storage.renderJobs.create({
          id: jobId,
          projectId: project.id,
          projectRevision: project.revision,
          requestedBy: actor,
          spec,
        });

        log(`Starting render for ${project.id} (${layers.join(',')} × ${formats.join(',')} × ${locales.join(',')})`);
        const runRenderJob = await loadLocalRunRenderJob();
        const result = await runRenderJob(
          spec,
          (p) => {
            const scope = [p.format, p.layer, p.locale].filter(Boolean).join('/');
            const count = p.frame !== undefined && p.totalFrames !== undefined ? ` ${p.frame}/${p.totalFrames}` : '';
            log(`render[${p.phase}]${scope ? ` ${scope}` : ''}${count}${p.message ? ` — ${p.message}` : ''}`);
            void storage.renderJobs.updateProgress(jobId, p);
          },
          { jobId },
        );

        const artifacts: RenderArtifact[] = result.outputs.map((filePath) => {
          const base = path.basename(filePath);
          const kind: RenderArtifact['kind'] = base.endsWith('.mp4')
            ? 'mp4'
            : base.endsWith('.mov')
              ? 'prores'
              : base.endsWith('.json')
                ? 'manifest'
                : 'still';
          return {
            name: base,
            label: base,
            kind,
            localPath: filePath,
            downloadUrl: `/api/render/${encodeURIComponent(jobId)}/download/${encodeURIComponent(base)}`,
          };
        });
        await storage.renderJobs.complete(jobId, result, artifacts);

        const manifestSummaries = await Promise.all(
          result.manifests.map(async (manifestPath) => {
            try {
              const raw = JSON.parse(await fs.readFile(manifestPath, 'utf8')) as RenderManifest;
              return {
                manifestPath,
                name: raw.name,
                layer: raw.layer,
                format: raw.format.id,
                locale: raw.locale,
                frameCount: raw.frameCount,
                durationSeconds: round2(raw.durationSeconds),
                outputs: raw.outputs,
                review: raw.review ?? null,
                placeholdersAny: raw.placeholders.any,
                warningsSummary: warningCounts(raw.warnings),
                timing: raw.timing,
              };
            } catch {
              return { manifestPath };
            }
          }),
        );

        return ok({
          jobId: result.jobId,
          projectId: project.id,
          outputDir: result.outputDir,
          outputs: result.outputs,
          manifests: manifestSummaries,
        });
      }),
  );

  // 12. muse_get_render_status
  server.registerTool(
    'muse_get_render_status',
    {
      title: 'Get render job status',
      description:
        'Poll an asynchronous render job started via muse_render. Returns phase, frame progress percentage, error details, and authenticated download URLs for finished MP4, ProRes MOV, stills, and manifest.json outputs.',
      inputSchema: {
        jobId: z.string().min(1).describe('Render job id returned by muse_render'),
      },
    },
    async ({ jobId }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const job = await storage.renderJobs.get(jobId);
        if (!job) return fail(`Render job "${jobId}" not found.`);

        const p = job.progress;
        const percent = p.totalFrames ? Math.min(100, Math.round(((p.frame ?? 0) / p.totalFrames) * 100)) : job.status === 'done' ? 100 : null;
        const base = baseEditorUrl(storage).replace(/\/+$/, '');
        const outputs = job.outputs.map((artifact) => ({
          ...artifact,
          downloadUrl: artifact.downloadUrl.startsWith('http') ? artifact.downloadUrl : `${base}${artifact.downloadUrl}`,
        }));

        return ok({
          jobId: job.id,
          projectId: job.projectId,
          projectRevision: job.projectRevision ?? null,
          status: job.status,
          percent,
          progress: job.progress,
          outputs,
          error: job.error ?? null,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt,
          editorUrl: editorDeepLink(baseEditorUrl(storage), job.projectId),
        });
      }),
  );

  // 13. muse_preview_frames
  server.registerTool(
    'muse_preview_frames',
    {
      title: 'Capture fast preview frames',
      description:
        'Quickly render 1-5 keyframe PNG stills (motion blur disabled) so the agent can visually inspect framing, typography, and bubble placement before committing to a full video render.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project id'),
        frames: z.array(z.number().int().min(0)).min(1).max(5).optional().describe('Up to 5 timeline frame numbers to capture (defaults to representative frames across beats)'),
        format: FORMAT_ENUM.optional().describe('Format to capture (default: project primary format or "9x16")'),
        layer: LAYER_ENUM.optional().describe('Layer to capture (default "combined")'),
        locale: z.string().optional().describe('Locale to capture (default: project.defaultLocale)'),
      },
    },
    async ({ projectId, frames, format, layer, locale }) =>
      runTool(async () => {
        const storage = resolveStorage();
        const project = await storage.projects.get(projectId);
        const targetFormat: FormatId = format ?? project.formats[0] ?? '9x16';
        const targetLayer: LayerId = layer ?? 'combined';
        const targetLocale = locale?.trim() || project.defaultLocale;
        const targetFrames = (frames && frames.length > 0 ? frames : defaultPreviewFrames(project)).slice(0, 5);

        let previews: PreviewFrameResult[];
        if (opts.cloudPreviewFrames) {
          previews = await opts.cloudPreviewFrames({
            projectId: project.id,
            format: targetFormat,
            layer: targetLayer,
            locale: targetLocale,
            frames: targetFrames,
          });
        } else if (storage.mode === 'cloud') {
          return fail(
            'Cloud preview runner is not configured yet. Configure MUSE_SANDBOX_IMAGE / Sandbox credentials, or inspect the project in the hosted editor.',
            { editorUrl: editorDeepLink(baseEditorUrl(storage), project.id, { format: targetFormat, locale: targetLocale }) },
          );
        } else {
          const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'muse-preview-'));
          try {
            const runRenderJob = await loadLocalRunRenderJob();
            const res = await runRenderJob(
              {
                projectPath: path.join(storage.repoRoot, projectRelPathForId(project.id)),
                formats: [targetFormat],
                layers: [targetLayer],
                locales: [targetLocale],
                outputs: { mp4: false, prores: false, pngSequence: false, stills: targetFrames },
                motionBlur: { enabled: false },
                outDir,
                concurrency: Math.min(4, targetFrames.length),
              },
              () => undefined,
            );
            const pngPaths = res.outputs.filter((o) => o.endsWith('.png')).sort();
            previews = await Promise.all(
              pngPaths.map(async (p, idx) => {
                const buf = await fs.readFile(p);
                return {
                  frame: targetFrames[idx] ?? idx,
                  base64Png: buf.toString('base64'),
                };
              }),
            );
          } finally {
            await fs.rm(outDir, { recursive: true, force: true }).catch(() => undefined);
          }
        }

        const content: CallToolResult['content'] = [
          {
            type: 'text',
            text: JSON.stringify(
              {
                projectId: project.id,
                format: targetFormat,
                layer: targetLayer,
                locale: targetLocale,
                frames: previews.map((p) => ({ frame: p.frame, url: p.url ?? null, inlineImage: Boolean(p.base64Png) })),
                editorUrl: editorDeepLink(baseEditorUrl(storage), project.id, { format: targetFormat, locale: targetLocale }),
              },
              null,
              2,
            ),
          },
        ];

        for (const p of previews) {
          if (p.base64Png) {
            content.push({
              type: 'image',
              data: p.base64Png,
              mimeType: 'image/png',
            });
          }
        }
        return { content };
      }),
  );

  // 14. muse_open_editor
  server.registerTool(
    'muse_open_editor',
    {
      title: 'Open visual editor',
      description:
        'Return the visual editor URL (hosted Vercel URL in cloud mode, or http://localhost:5173 in local mode) with optional deep-link parameters (project, format, locale, beat). In local macOS mode, optionally launches the browser.',
      inputSchema: {
        projectId: z.string().min(1).optional().describe('Project id to open in the visual editor'),
        format: FORMAT_ENUM.optional().describe('Optional aspect format to select on open'),
        locale: z.string().optional().describe('Optional locale to select on open'),
        beatId: z.string().optional().describe('Optional beat id to select on open'),
        launchBrowser: z
          .boolean()
          .optional()
          .describe('Local macOS mode only: open the URL in the default browser when Vite is running (default false)'),
      },
    },
    async ({ projectId, format, locale, beatId, launchBrowser }) =>
      runTool(async () => {
        const storage = resolveStorage();
        if (projectId) {
          await storage.projects.get(projectId);
        }

        const base = baseEditorUrl(storage);
        const url = editorDeepLink(base, projectId, { format, locale, beat: beatId });

        if (storage.mode === 'cloud') {
          return ok({
            mode: 'cloud',
            url,
            projectId: projectId ?? null,
            launched: false,
            message: `Open the hosted Muse Studio editor at ${url}`,
          });
        }

        const [viteRunning, apiRunning] = await Promise.all([
          probeHttp('http://127.0.0.1:5173/'),
          probeHttp('http://127.0.0.1:8787/api/health'),
        ]);

        let launched = false;
        if (launchBrowser && viteRunning && process.platform === 'darwin') {
          const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
          child.unref();
          launched = true;
        }

        const bothRunning = viteRunning && apiRunning;
        const message = bothRunning
          ? launched
            ? `Opened ${url} in your default browser.`
            : `Muse visual editor is running at ${url}.`
          : `Dev server is not fully running (vite 5173: ${viteRunning ? 'up' : 'down'}, api 8787: ${apiRunning ? 'up' : 'down'}). Start it in the repo root with: npm run dev — then open ${url}`;

        return ok({
          mode: 'fs',
          url,
          projectId: projectId ?? null,
          devServer: {
            viteRunning,
            apiRunning,
            viteUrl: 'http://localhost:5173',
            apiUrl: 'http://127.0.0.1:8787',
          },
          launched,
          startCommand: 'npm run dev',
          message,
        });
      }),
  );
}
