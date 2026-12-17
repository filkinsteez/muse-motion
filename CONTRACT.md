# Muse chat tool — build contract for parallel workers

This is the single source of truth for interfaces, file ownership, ports, and coordination while eight workers build the tool in parallel. Read it fully before writing code. Do not edit it; if something is wrong or missing, work around it inside your own files and say so in your final report.

## 0. Ground rules

- **Repo path:** `/Users/ericfilkins/Developer/muse-chat-tool` (a symlink). The real folder name contains an en-dash followed by a non-breaking space, which breaks file tools. Always use the symlink path in tools and shell commands.
- **Read-only references:**
  - `Docs/muse-chat-tool-handoff.md` — the spec. Read it.
  - `Docs/Demo brief_ Muse Connections + Shared Spaces.pdf`, `Docs/dec 1 meeting notes.pdf`, `Docs/dec 3 meeting notes.pdf`.
  - `Docs/muse_network_proof_of_concept.mp4` — 9 s, 24 fps POC; the middle "agents talking" section.
  - Plan: `/Users/ericfilkins/.cursor/plans/muse_chat_animation_tool_81b6de5b.plan.md` (never edit).
- **Output is 1080p only** (no 2x or 4K). The videos are mainly for social: `9x16` is the primary format, then `16x9` and `4x5`.
- No git commits or branches.
- **Stay inside your owned paths** (section 3); read anything. If you need a change in a file you don't own, make your module work without it and list the request in your final report. Exception: after `.foundation-ready` exists, a minimal compile fix in another worker's file is OK if you report it.
- **Install gating:** do not run `npm install` or `npx playwright install` until `.foundation-ready` exists at the repo root. Write code meanwhile, then wait by polling in a shell, e.g. `until [ -f .foundation-ready ]; do sleep 20; done`. After that, adding a dependency requires the npm mutex: `until mkdir .npm-lock 2>/dev/null; do sleep 5; done; npm install <pkg>; rmdir .npm-lock`. Avoid new dependencies; section 2 should cover everything.
- **Check only your own files:** `npx tsc --noEmit -p tsconfig.json 2>&1 | grep -E '<your paths>'` and `npx vitest run <your test files>`. Other workers' files may be mid-edit; ignore their errors.
- **Ports:** use only your assigned ports (section 4) with `--strictPort`, and stop every server or process you start before you finish.
- **Deterministic rendering:** every animated value is a pure function of the current frame from context. In compositions, no CSS transitions, animations, or keyframes; no timers or intervals; no `Math.random` (use `hash01`); no `Date.now()`.
- **No invented product UI:** never invent screens, taps, permission prompts, confirmations, or results. Anything that isn't an approved asset renders as a clearly labeled placeholder (`PLACEHOLDER — <reason>`), and warnings and manifests flag it. Fictional adult personas only; no real people, brands, or children's data.
- **Units:** integer frames at the project fps (default 24). Pixels are in the format's 1080p canvas: 9x16 = 1080x1920, 16x9 = 1920x1080, 4x5 = 1080x1350.
- **Code style:** relative imports only (no path aliases), ESM, strict TypeScript. Styling is inline styles or CSS modules; no Tailwind.
- **Dev harness pages:** you may create `dev/<your-worker-name>-*.html` at the repo root, with code under a `dev/` folder inside your own module. The Vite dev server serves any HTML file under the root.

## 1. What we're building

A local editor and renderer that animates Muse conversations for social video.

- **Beats.** Beats are hard cuts: phone (user request in the UI) → scene (two Muse characters on a clean plate with POC-style speech bubbles) → phone (shared-space payoff), plus an optional end card.
- **Conversations.** Each conversation is `agent-agent` or `agent-user`, and each beat chooses how to show it: as scene bubbles (`SceneBeat`) or as the Figma "Conversation History" thread inside the phone (a `PhoneBeat` screen state of kind `thread`).
- **Exports** per format and locale, all from frame 0 at the project fps, labeled, with a `manifest.json`:
  - Phone overlay: RGBA PNG sequence plus ProRes 4444.
  - Bubbles overlay: the same.
  - Combined H.264 MP4 for review and social.
  - Optional stills.
- **Editor:** live preview and scrub, timeline, dialogue table, warnings, Figma and file import, export queue.

Visual references:

- **POC bubbles:** light-gray, tail-less pills that fade and rise in next to each speaker and stay on screen. The font is a geometric sans.
- **In-phone threads:** Figma frame `0:106` "Conversation History" (file `TKGDKdTAx6urxoYiBvgiIV`) is the UI source of truth: Optimistic AI VF font, `#f3f4f5` sheet, `#111112` text, 15/20 body type, 34 px sheet radius.

## 2. Stack and scripts

- **Runtime dependencies:** `react`, `react-dom` (19), `zod` (^3.25; `import { z } from 'zod'`), `zustand` (5), `hono` (4), `@hono/node-server`, `playwright`, `ffmpeg-static`, `ffprobe-static`, `@fontsource-variable/inter`, `@fontsource-variable/noto-sans-jp`, `pngjs`, `dotenv`, `nanoid`.
- **Dev dependencies:** `vite`, `@vitejs/plugin-react`, `typescript`, `tsx`, `concurrently`, `vitest`, `jsdom`, `@types/react`, `@types/react-dom`, `@types/node`, `@types/pngjs`.
- **Scripts:**
  - `dev`: Vite on 5173 plus `tsx watch server/index.ts` on 8787.
  - `render`: `tsx cli/render.ts`.
  - `snap`: `tsx scripts/snap.ts`.
  - `test`: `vitest run`.
  - `typecheck`: `tsc --noEmit`.
- **ffmpeg:** Node 24 is installed; Homebrew ffmpeg is not. Use the binary paths exported from `server/media/ffmpeg.ts` (ffmpeg-static / ffprobe-static).
- **Static serving:** the Vite root is the repo root. Entries are `index.html` (editor → `src/editor/main.tsx`) and `render.html` (render page → `src/render-page/main.tsx`). In dev, `/assets/**`, `/projects/**`, and `/cache/**` are served as static files. The cache directory is `cache/`, not dot-prefixed.
- **Gitignored:** `node_modules`, `dist`, `exports`, `cache`, `projects/dev`, `.env.local`, `.npm-lock`, `.fixture-lock`, `.foundation-ready`, `*.log`, `.DS_Store`.

## 3. File ownership

- **Foundation (W1):**
  - Config: `package.json`, `package-lock.json`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `render.html`, `.gitignore`, `.env.example`.
  - Engine: `src/engine/{schema,formats,easing,geometry,defaults,timeline,contracts,readiness}.ts`, `src/engine/FrameContext.tsx`, `src/compositions/{Composition,Sequence}.tsx`.
  - Media and fixture: `server/media/ffmpeg.ts`, `assets/plates/**`, the initial `projects/parents-school-pickup.muse.json`.
  - Stubs: an initial stub of every other module in section 5. Stubs compile and export the agreed signatures; each module's owner replaces them.
  - Handover at `.foundation-ready`: `src/engine/media/**`, `src/render-page/**`, `server/media/frames.ts`, and `scripts/snap.ts` pass to Render; `server/index.ts` passes to Server.
- **Scene (W2):** `src/compositions/beats/SceneBeat.tsx`, `src/compositions/bubbles/**`, `src/compositions/layout/**`, `src/compositions/probe/**`.
- **Phone (W3):** `src/compositions/beats/PhoneBeat.tsx`, `src/compositions/beats/CardBeat.tsx`, `src/compositions/device/**`, `src/compositions/screens/**`, `assets/devices/**`.
- **Thread (W4):** `src/compositions/thread/**`, `assets/figma/**`.
- **Render (W5):** `src/render-page/**`, `src/engine/media/**`, `server/render/**`, `server/media/frames.ts`, `cli/**`, `scripts/snap.ts`.
- **Server (W6):** `server/index.ts`, `server/routes/**`, `server/projects.ts`, `server/figma.ts`, `server/media/probe.ts`, `server/media/proxy.ts`, and the server tests (except under `server/render/**`).
- **Editor (W7):** `src/editor/**`, plus `index.html` after `.foundation-ready`.
- **Localization (W8):** `src/engine/{readingTime,validate,locale}.ts` and their tests, `src/styles/**`, `assets/fonts/**`.
- **Integration (W9, later):** `README.md`, the final fixture, cross-module fixes.

## 4. Ports (always `--strictPort`)

- Foundation: Vite 5173, API 8787.
- Scene: Vite 5201.
- Phone: Vite 5202.
- Thread: Vite 5203.
- Render: Vite 5204, plus free ports for job servers.
- Server: API 8788, Vite 5205.
- Editor: Vite 5206 and API 8789 (`MUSE_API_PORT=8789` for both).
- Localization: Vite 5207.

The Vite 8 CLI refuses to start while another Vite dev process for this project is running ("Found another Vite dev process…"). Since workers run in parallel, always add `--bypass-lock` when starting Vite from the CLI, e.g. `npx vite --port 5203 --strictPort --bypass-lock`. Programmatic `createServer` (snap, render jobs) is not affected.

`vite.config.ts` reads `MUSE_API_PORT` (default 8787) for the `/api` proxy. `server/index.ts` listens on `PORT`, else `MUSE_API_PORT`, else 8787, bound to 127.0.0.1. `npm run snap -- --port <yours>` starts a Vite instance on your port.

## 5. Types and module APIs (export these names and shapes exactly)

```ts
// ---------- src/engine/schema.ts (Foundation): zod schemas + inferred types ----------
export const SCHEMA_VERSION = 1;
export type FormatId = '9x16' | '16x9' | '4x5';
export type Locale = string;   // BCP-47, e.g. 'en-US', 'ja-JP'
export type Frame = number;    // integer frames at project fps
export type EasingPreset = 'linear' | 'easeInCubic' | 'easeOutCubic' | 'easeInOutCubic' | 'easeInOutSine' | 'easeInOutSoft' | 'easeOutQuint' | 'easeOutExpo';
export type CubicBezierEasing = `cubic-bezier(${string})`;  // x1, x2 in 0..1; y1, y2 in -1..2, e.g. 'cubic-bezier(0.34, 1.56, 0.64, 1)'
export type Easing = EasingPreset | CubicBezierEasing;

export interface Rect { x: number; y: number; width: number; height: number }
export interface Point { x: number; y: number }

export interface FigmaSource { url: string; fileKey: string; nodeId: string; nodeName?: string; version?: string; lastModified?: string; scale: number }
export interface AssetSource { type: 'file' | 'figma' | 'generated'; originalPath?: string; sha256?: string; figma?: FigmaSource; importedAt?: string }
export interface DeviceSpec { screen: Rect & { radius: number }; glassPath?: string; shadowPath?: string } // aperture in device-image px

export interface Asset {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'avatar' | 'device';
  path: string;                    // repo-relative, no spaces, e.g. 'assets/plates/x.mov'
  proxyPath?: string;              // repo-relative H.264 preview proxy (videos)
  width?: number; height?: number; fps?: number; durationSec?: number; frameCount?: number; hasAudio?: boolean;
  edgeColor?: string;              // '#rrggbb' sampled from the border; letterbox fill
  device?: DeviceSpec;             // kind === 'device'
  placeholder?: boolean;           // stand-in, not approved
  label?: string;
  source: AssetSource;
}

// Bubble anchor for one speaker in one format (frame px).
// align 'left' → bubble's left edge at x; 'right' → right edge at x; 'center' → centered on x.
// y = top of the speaker's first bubble; later bubbles stack (see bubbleLayout).
export interface Anchor { x: number; y: number; align: 'left' | 'right' | 'center'; maxWidth: number }

export interface Participant {
  id: string;
  kind: 'agent' | 'user';
  displayName: string;             // 'Jollybot'
  ownerLabel: string;              // 'Your Muse' | "Dan's Muse" | 'You'
  isOwnMuse?: boolean;             // thread shows the Figma star badge on this avatar
  avatar?: string;                 // asset id
  color: { bubbleFill: string; bubbleText: string; label: string };
  sceneAnchors: Partial<Record<FormatId, Anchor>>;
}

export interface Line {
  id: string;
  speaker: string;                 // participant id
  text: string;                    // plain text, defaultLocale
  inFrame: Frame;                  // relative to the conversation start in the displaying beat
  outFrame?: Frame;                // exclusive; omitted → until the beat ends
  timestamp?: string;              // display-only thread meta, e.g. '8:40am'
  typing?: boolean;                // typing indicator before the reveal
  positions?: Partial<Record<FormatId, Point>>; // manual top-left bubble position per format
}
export interface Conversation { id: string; title?: string; variant: 'agent-agent' | 'agent-user'; participants: string[]; lines: Line[] }

// Phone screen states. atFrame is beat-relative; the active state is the last with atFrame <= beat frame (hard cuts).
export type ScreenState =
  | { kind: 'image'; atFrame: Frame; asset: string; fit?: 'cover' | 'contain' | 'top' }
  | { kind: 'video'; atFrame: Frame; asset: string; trimInFrame?: Frame }
  | { kind: 'thread'; atFrame: Frame; conversation: string; template: 'conversationHistory'; conversationStart?: Frame; title?: string }
  | { kind: 'placeholder'; atFrame: Frame; title: string; body?: string };

export interface PhoneRest { cx: number; cy: number; height: number }   // device center + device height, frame px
export interface PhoneMove { direction: 'bottom' | 'top' | 'left' | 'right' | 'none'; startFrame: Frame; durationFrames: Frame; easing: Easing }
export interface Background { kind: 'transparent' | 'color' | 'image' | 'video'; color?: string; asset?: string; fit?: 'cover' | 'contain' }
export interface PlateFit { mode: 'cover' | 'contain'; scale: number; offsetX: number; offsetY: number; fill?: string } // scale multiplies the fit; offsets in px from centered

interface BeatBase { id: string; label?: string; durationFrames: Frame; enabled?: boolean } // enabled defaults to true; disabled beats are skipped
export interface PhoneBeat extends BeatBase {
  type: 'phone';
  device: { kind: 'placeholder' } | { kind: 'asset'; asset: string };
  entrance: PhoneMove;             // off-screen (direction) → rest
  exit?: PhoneMove;                // rest → off-screen
  layout: Partial<Record<FormatId, PhoneRest>>;
  screen: ScreenState[];
  screenStartFrame: Frame;         // beat-relative start of the screen clock (video playback / thread cues); keep >= settle frame
  background: Background;          // drawn only when layers.background
  contactShadow?: boolean;
}
export interface SceneBeat extends BeatBase {
  type: 'scene';
  plate?: string;                  // asset id (video or image)
  plateTrimInFrame?: Frame;
  plateLayout: Partial<Record<FormatId, PlateFit>>;
  conversation: string;
  conversationStart?: Frame;       // beat-relative offset added to line in/out
  speakerLabels?: boolean;         // default true
  characterZones: Rect[];          // normalized 0..1 in PLATE coordinates (format-independent)
}
export interface CardBeat extends BeatBase { type: 'card'; text: string; background: string; color: string; fadeInFrames?: number }
export type Beat = PhoneBeat | SceneBeat | CardBeat;

export interface LocaleOverrides {
  text: Record<string, string>;                                 // lineId → text
  timing: Record<string, { inFrame: Frame; outFrame?: Frame }>;  // lineId → retiming (base untouched)
  participants: Record<string, { displayName?: string; ownerLabel?: string }>;
  strings: Record<string, string>;                               // 'card:<beatId>', 'screen:<beatId>:<index>:title|body', 'thread:<beatId>:<index>:title'
}
export interface ReadingSpeed { latinCps: number; cjkCps: number; minSeconds: number; leadSeconds: number } // defaults 15, 6, 1.2, 0.4

export interface Project {
  schemaVersion: 1;
  id: string; name: string; notes?: string;
  revision: number; createdAt: string; updatedAt: string;
  fps: 24 | 25 | 30 | 60;
  formats: FormatId[];             // enabled formats; first = primary
  defaultLocale: Locale;
  locales: Record<Locale, LocaleOverrides>;   // includes defaultLocale (empty overrides)
  readingSpeed: ReadingSpeed;
  participants: Participant[];
  assets: Asset[];
  conversations: Conversation[];
  beats: Beat[];
}
export const ProjectSchema: z.ZodType<Project>;
export function migrateProject(raw: unknown): unknown;     // upgrade older schemaVersions (v1 current; keep the hook)
export function parseProject(raw: unknown): Project;       // migrate + validate; throws on invalid
export function safeParseProject(raw: unknown): { ok: true; project: Project } | { ok: false; error: string };

// ---------- src/engine/formats.ts (Foundation) ----------
export interface FormatSpec { id: FormatId; label: string; width: number; height: number; safe: { top: number; right: number; bottom: number; left: number } }
export const FORMAT_IDS: FormatId[];                 // ['9x16', '16x9', '4x5']
export const FORMATS: Record<FormatId, FormatSpec>;
//  9x16 1080x1920 safe { top: 250, right: 120, bottom: 420, left: 60 }   (Reels/TikTok UI)
// 16x9  1920x1080 safe { top: 54,  right: 96,  bottom: 54,  left: 96 }
//  4x5  1080x1350 safe { top: 60,  right: 60,  bottom: 60,  left: 60 }
export function getFormat(id: FormatId): FormatSpec;
export function safeRect(id: FormatId): Rect;

// ---------- src/engine/easing.ts (Foundation) ----------
export const EASINGS: Record<EasingPreset, (t: number) => number>;
export function resolveEasing(easing: Easing): (t: number) => number;   // preset or custom curve; use instead of EASINGS[easing]
export function parseCubicBezier(value: string): readonly [number, number, number, number] | null;
export function formatCubicBezier(points: readonly [number, number, number, number]): CubicBezierEasing;  // canonical, 2 decimals
export function clamp(v: number, min: number, max: number): number;
export function progress(frame: number, start: number, duration: number, easing?: Easing): number;  // eased 0..1, clamped
export function interpolate(frame: number, input: [number, number], output: [number, number], opts?: { easing?: Easing; clamp?: boolean }): number;
export function hash01(seed: string): number;        // deterministic 0..1

// ---------- src/engine/geometry.ts (Foundation) ----------
export function plateRect(plate: { width: number; height: number }, fit: PlateFit, format: FormatSpec): Rect;  // displayed plate rect, frame px
export function normToRect(norm: Rect, within: Rect): Rect;
export function intersects(a: Rect, b: Rect): boolean;
export function intersection(a: Rect, b: Rect): Rect | null;
export function contains(outer: Rect, inner: Rect): boolean;
export function phoneRestRect(rest: PhoneRest, deviceAspect: number): Rect;    // deviceAspect = width / height

// ---------- src/engine/defaults.ts (Foundation) ----------
export const DEFAULT_FPS = 24;
export const DEFAULT_READING_SPEED: ReadingSpeed;            // { latinCps: 15, cjkCps: 6, minSeconds: 1.2, leadSeconds: 0.4 }
export const PLACEHOLDER_DEVICE_ASPECT: number;              // ≈ 0.478 (Phone worker may refine; screen aperture must stay 393:852)
export const THREAD_SCREEN: { width: 393; height: 852 };     // Figma frame 0:106 logical px
export const BUBBLE_REVEAL_FRAMES = 10, BUBBLE_EXIT_FRAMES = 6, TYPING_LEAD_FRAMES = 16, ROW_REVEAL_FRAMES = 8;
export function getPhoneRest(beat: PhoneBeat, format: FormatSpec): PhoneRest;        // beat.layout[format] ?? default
export function getPlateFit(beat: SceneBeat, format: FormatSpec): PlateFit;          // ?? default: cover (16x9), contain×1.6 (9x16), contain×1.3 (4x5)
export function getAnchor(p: Participant, index: number, format: FormatSpec): Anchor; // ?? default by participant index
export function deviceAspect(project: Project, beat: PhoneBeat): number;             // device asset width/height, else PLACEHOLDER_DEVICE_ASPECT
export function createEmptyProject(name: string): Project;
export function newId(prefix: string): string;

// ---------- src/engine/timeline.ts (Foundation) ----------
export interface ResolvedBeat { beat: Beat; index: number; start: Frame; end: Frame }  // absolute [start, end); enabled beats, or the beatIds override
export interface Timeline { fps: number; durationFrames: Frame; beats: ResolvedBeat[] }
export function buildTimeline(project: Project, opts?: { beatIds?: string[] }): Timeline;
export function beatAt(tl: Timeline, frame: Frame): ResolvedBeat | undefined;
export interface ResolvedLine {
  id: string; index: number; speaker: Participant;    // speaker with locale overrides applied
  text: string;                                       // locale text, falls back to base
  inFrame: Frame; outFrame: Frame;                    // offset applied; locale timing applied; outFrame defaults to beatDuration
  timestamp?: string; typing: boolean; positions?: Partial<Record<FormatId, Point>>;
}
export function resolveLines(project: Project, conversationId: string, locale: Locale, offset: Frame, beatDuration: Frame): ResolvedLine[];
export function resolveParticipant(project: Project, id: string, locale: Locale): Participant;
export function localizedString(project: Project, locale: Locale, key: string, fallback: string): string;
export function getAsset(project: Project, id: string | undefined): Asset | undefined;
export function secondsToFrames(seconds: number, fps: number): Frame;   // rounds
export function framesToSeconds(frames: Frame, fps: number): number;
export function formatTimecode(frame: Frame, fps: number): string;      // 'MM:SS:FF'

// ---------- src/engine/contracts.ts (Foundation) ----------
export type LayerId = 'phone' | 'bubbles' | 'combined';
export interface LayerVisibility { background: boolean; phone: boolean; bubbles: boolean }
export function layerVisibility(layer: LayerId): LayerVisibility;  // phone → phone only; bubbles → bubbles only; combined → all
export interface BubbleBox { beatId: string; lineId: string; speaker: string; rect: Rect; visibleFrom: Frame; visibleTo: Frame } // absolute [from, to), frame px, includes typing lead
export type WarningCode =
  | 'bubble-overlap' | 'bubble-offframe' | 'bubble-unsafe' | 'bubble-covers-character'
  | 'line-too-brief' | 'line-out-of-beat' | 'phone-action-before-settle' | 'phone-hold-short' | 'phone-offframe'
  | 'placeholder' | 'font-fallback' | 'missing-asset' | 'fps-mismatch' | 'locale-missing-text';
export interface Warning { id: string; severity: 'error' | 'warning' | 'info'; code: WarningCode; message: string; beatId?: string; lineId?: string; format?: FormatId; locale?: Locale; frame?: Frame }
export interface FontStatus { family: string; loaded: boolean }
export interface ValidationInput { project: Project; format: FormatId; locale: Locale; bubbleBoxes?: BubbleBox[]; fonts?: FontStatus[] }
export interface FrameSourceMap { [assetId: string]: { urlPattern: string; frameCount: number } } // '{frame}' → 6-digit, 0-based, PROJECT fps
export interface RenderOutputs { pngSequence: boolean; prores: boolean; mp4: boolean; stills?: Frame[] }
export interface RenderJobSpec {
  projectPath: string;            // repo-relative or absolute .muse.json
  formats: FormatId[]; layers: LayerId[]; locales: Locale[];
  outputs: RenderOutputs;
  beatIds?: string[];             // render exactly these beats (project order), ignoring `enabled`
  frameRange?: [Frame, Frame];    // [start, end)
  outDir?: string;                // default exports/<projectId>/<YYYYMMDD-HHMMSS>/
  includePlateAudio?: boolean;
  concurrency?: number;           // Playwright pages, default 4
}
export interface RenderProgress { jobId: string; phase: 'queued' | 'preparing' | 'extracting' | 'capturing' | 'encoding' | 'done' | 'error'; format?: FormatId; layer?: LayerId; locale?: Locale; frame?: number; totalFrames?: number; message?: string; outputs?: string[] }
export interface RenderResult { jobId: string; outputDir: string; outputs: string[]; manifests: string[] }

// ---------- src/engine/FrameContext.tsx (Foundation) ----------
export type RenderMode = 'preview' | 'render';
export interface FrameContextValue {
  project: Project; timeline: Timeline; frame: Frame; fps: number; format: FormatSpec; locale: Locale;
  mode: RenderMode; playing: boolean; layers: LayerVisibility;
  assetUrl: (repoRelativePath: string) => string;   // '/' + encodeURI(path)
  frameSources?: FrameSourceMap;                    // render mode
  showPlaceholderLabels: boolean;                   // always true in exports
}
export const FrameContext: React.Context<FrameContextValue | null>;
export function useFrameContext(): FrameContextValue;
export interface BeatContextValue { resolved: ResolvedBeat; frame: Frame }    // frame is beat-relative
export const BeatContext: React.Context<BeatContextValue | null>;
export function useBeat(): BeatContextValue;

// ---------- src/engine/readiness.ts (Foundation) ----------
export function delayRender(label: string): number;
export function continueRender(handle: number): void;
export function pendingLabels(): string[];
export function waitUntilReady(timeoutMs?: number): Promise<void>;   // resolves when nothing is pending; rejects with labels on timeout
// Components that load images, videos, or fonts in render mode must call delayRender() first and continueRender() on load AND on error.

// ---------- src/engine/media/{VideoFrame,ImageAsset}.tsx (Foundation baseline → Render owns) ----------
export function VideoFrame(props: { asset: Asset; sourceFrame: Frame; style?: React.CSSProperties; fit?: 'cover' | 'contain' }): JSX.Element;
//   preview: <video muted playsInline> (proxyPath ?? path); seek to (sourceFrame + 0.5) / fps when paused or drift > 2 frames; play while ctx.playing
//   render:  <img> from ctx.frameSources[asset.id], frame clamped to frameCount - 1, with delayRender/continueRender
//   sourceFrame is in PROJECT fps
export function ImageAsset(props: { asset: Asset; style?: React.CSSProperties; fit?: 'cover' | 'contain' | 'top' }): JSX.Element;

// ---------- src/compositions (root: Foundation; beats: Scene/Phone) ----------
// Composition.tsx  export function Composition(): JSX.Element
//   root <div>: exactly format.width x format.height, position relative, overflow hidden, transparent background, fontFamily FONT_STACK; renders <Sequence/>
// Sequence.tsx     export function Sequence(): JSX.Element
//   active beat from the timeline at ctx.frame → <BeatContext.Provider> → beat view; renders nothing past the end
// beats/SceneBeat.tsx  export function SceneBeatView(props: { beat: SceneBeat }): JSX.Element   (Scene)
// beats/PhoneBeat.tsx  export function PhoneBeatView(props: { beat: PhoneBeat }): JSX.Element   (Phone)
// beats/CardBeat.tsx   export function CardBeatView(props: { beat: CardBeat }): JSX.Element     (Phone)
// Layer rules: plates, backgrounds, letterbox fills, cards → only if layers.background;
//              phone device + screen → only if layers.phone; scene bubbles → only if layers.bubbles.

// ---------- src/compositions/thread/ConversationHistory.tsx (Thread) ----------
export function ConversationHistory(props: {
  lines: ResolvedLine[];         // in/out relative to the thread clock
  frame: Frame;                  // thread clock = beatFrame - screenStartFrame - (conversationStart ?? 0); may be negative
  fps: number; locale: Locale;
  variant: 'agent-agent' | 'agent-user';
  title?: string;                // default = Figma text
  project: Project; assetUrl: (path: string) => string;
  showPlaceholderLabel: boolean;
}): JSX.Element;                 // renders at exactly THREAD_SCREEN (393x852) logical px; PhoneBeat scales it into the aperture

// ---------- Scene bubble layout (Scene) ----------
// src/compositions/layout/bubbleLayout.ts (pure)
export interface BubbleSize { lineId: string; width: number; height: number }
export function layoutBubbles(args: { lines: ResolvedLine[]; sizes: BubbleSize[]; format: FormatSpec; participants: Participant[] }): Record<string, Rect>; // lineId → rect
// src/compositions/probe/LayoutProbe.tsx
export function useBubbleBoxes(project: Project, format: FormatId, locale: Locale): BubbleBox[];  // offscreen measurement of all scene beats; recomputes on input/font changes

// ---------- Device geometry (Phone) ----------
// src/compositions/device/geometry.ts
export function phoneScreenRect(project: Project, beat: PhoneBeat, format: FormatSpec): Rect;  // screen aperture at rest, frame px (editor overlays/validation)

// ---------- Localization + validation (Localization) ----------
// src/engine/readingTime.ts
export type Script = 'latin' | 'cjk' | 'mixed';
export function countGraphemes(text: string, locale?: Locale): number;
export function detectScript(text: string): Script;
export function minReadFrames(text: string, locale: Locale, fps: number, speed: ReadingSpeed): Frame;
export function autoTime(lines: { speaker: string; text: string }[], opts: { fps: number; locale: Locale; speed: ReadingSpeed; startFrame?: Frame; gapFrames?: Frame; beatDuration?: Frame }): { inFrame: Frame; outFrame?: Frame }[];
// src/engine/validate.ts
export function validate(input: ValidationInput): Warning[];
// src/engine/locale.ts
export function listLocales(project: Project): Locale[];
export function withLocale(project: Project, locale: Locale): Project;     // adds empty overrides if missing
export function isCJKLocale(locale: Locale): boolean;
// src/styles/text.ts
export const FONT_STACK: string;   // '"Optimistic AI VF", "Inter Variable", "Noto Sans JP Variable", system-ui, sans-serif'
export function langAttr(locale: Locale): string;
export function localeTextStyle(locale: Locale): React.CSSProperties;     // CJK: wordBreak 'auto-phrase', lineBreak 'strict'; others: overflowWrap 'break-word'
// src/styles/fonts.ts
export function loadFonts(): Promise<FontStatus[]>;   // fontsource CSS + Optimistic AI VF from /assets/fonts/optimistic/ when present; resolves after document.fonts settle
```

## 6. Render page, media helpers, server API, render module

### Render page (Foundation baseline → Render owns)

URL: `/render.html?project=/projects/<file>.muse.json&format=9x16&layer=combined&locale=en-US[&frameSources=/cache/frames/<job>.json][&beats=id1,id2]`

```ts
window.__museRender = {
  init(): Promise<{ durationFrames: number; fps: number; width: number; height: number }>; // loads project, fonts, frame sources
  setFrame(frame: number): Promise<void>;  // render, then wait for readiness idle + document.fonts.ready + 2 rAF
}
```

- The html and body backgrounds are transparent, the Composition sits at (0,0), and the Playwright viewport equals the format size with deviceScaleFactor 1.
- Playwright's bundled Chromium cannot decode H.264 or HEVC, so in render mode videos always come from extracted frames.

### Media helpers

- **`server/media/ffmpeg.ts` (Foundation):** `export const FFMPEG: string; export const FFPROBE: string; runFfmpeg(args, opts?): Promise<void>; runFfprobeJson(args): Promise<any>; probeMedia(absPath): Promise<ProbeResult>`, where `interface ProbeResult { kind: 'video' | 'image' | 'audio'; width?; height?; fps?; durationSec?; frameCount?; hasAudio: boolean; codec? }`.
- **`server/media/frames.ts` (Foundation baseline → Render):** `ensureFrameSources(project, opts: { repoRoot: string; formats: FormatSpec[]; beatIds?: string[] }): Promise<FrameSourceMap>`.
  - Extracts each video asset used by the rendered beats into `cache/frames/<key>/000000.jpg…` at the project fps, scaled to at most 1920 px wide: JPEG q2 for plates, PNG for screen recordings.
  - The cache key covers path, size, mtime, fps, and width. It writes an `index.json` and returns `'/cache/frames/<key>/{frame}.jpg'` patterns.
- **`server/media/probe.ts` and `proxy.ts` (Server):** probing, sha256, edgeColor sampling, and H.264 1280 px preview proxies in `cache/proxies/`.

### Server API (Server implements, Editor consumes; JSON unless noted)

```
GET  /api/health                          → { ok: true }
GET  /api/projects                        → { projects: { id, name, path, revision, updatedAt }[] }
GET  /api/projects/:id                    → Project
PUT  /api/projects/:id   (Project)        → Project  (parseProject; revision + 1; updatedAt now; writes projects/<id>.muse.json, 2-space JSON)
POST /api/projects       ({ name, fromId? }) → Project (id = unique slug; duplicates fromId when given)
POST /api/projects/:id/versions           → { path, revision }  (snapshot → projects/versions/<id>/<ISO>-r<rev>.muse.json)
GET  /api/projects/:id/versions           → { versions: { path, revision, createdAt }[] }
POST /api/assets/upload  (multipart: file, kind?) → Asset  (copy → assets/<images|videos|audio|devices>/<slug>-<hash8>.<ext>; probe; proxy for video; edgeColor; source.originalPath + sha256; originals untouched)
GET  /api/figma/status                    → { tokenConfigured: boolean }
POST /api/figma/import   ({ url, scale? = 3 }) → Asset  (REST PNG export → assets/figma/<fileKey>/<node-id>_v<version>@<scale>x.png; source.figma filled)
POST /api/figma/resync   ({ asset })      → { asset: Asset; changed: boolean }
POST /api/render         (RenderJobSpec)  → { jobId }
GET  /api/render/:jobId                   → { progress: RenderProgress; result?: RenderResult }
GET  /api/render/:jobId/events            → text/event-stream of RenderProgress (event: progress)
POST /api/reveal         ({ path })       → { ok: true }  (macOS `open -R`)
```

### Render module (Render)

- **API:** `server/render/renderJob.ts` exports `runRenderJob(spec: RenderJobSpec, onProgress: (p: RenderProgress) => void, opts?: { jobId?: string; baseUrl?: string; signal?: AbortSignal }): Promise<RenderResult>`. It starts its own Vite server on a free port unless `baseUrl` or `MUSE_RENDER_URL` is given.
- **Outputs:** `exports/<projectId>/<YYYYMMDD-HHMMSS>/<projectId>_<layer>_<format>_<fps>fps_<locale>/`, containing:
  - `frames/`: PNG, overlays only.
  - `<name>.mov`: ProRes 4444 with alpha, overlays.
  - `<name>.mp4`: H.264 yuv420p, combined.
  - `stills/*.png`.
  - `manifest.json`.
- **CLI:** `npm run render -- projects/x.muse.json [more or globs] --formats 9x16,16x9,4x5 --layers phone,bubbles,combined --locales en-US,ja-JP [--beats a,b] [--frames 0-120] [--no-png] [--no-prores] [--no-mp4] [--still 0,48] [--audio] [--concurrency 4]`
- **Snap (dev screenshots):** `npm run snap -- --project projects/x.muse.json --format 9x16 --layer combined --locale en-US --frames 0,24,48 --out /tmp/snap [--port 52xx] [--beats a,b]`

## 7. Fixture and shared JSON edits

`projects/parents-school-pickup.muse.json` (Foundation creates it). The copy is demo copy, not approved product copy, and the personas are fictional.

- **Project settings:** id `parents-school-pickup`, fps 24, formats `['9x16','16x9','4x5']`, defaultLocale `en-US`, locales `{ 'en-US': empty overrides }`.
- **Participants:**
  - `you`: user, `Maya`, ownerLabel `You`.
  - `muse-a`: agent, `Jollybot`, ownerLabel `Your Muse`, `isOwnMuse: true`, avatar `avatar-jollybot`. The hamster in the space suit, on the LEFT of the plate.
  - `muse-b`: agent, `Nomos`, ownerLabel `Dan's Muse`, avatar `avatar-nomos`. The golden retriever with glasses, on the RIGHT.
- **Assets:**
  - `plate-hamster-dog`: video, `assets/plates/seedance-hamster-dog-21-14-02.mov`. Clean plate (no text), 3852x2152, 24 fps, ~10.04 s, HEVC, white background, `edgeColor '#ffffff'`.
  - `avatar-jollybot` (`assets/figma/avatars/jollybot.png`) and `avatar-nomos` (`assets/figma/avatars/nomos.png`): avatars, source figma, node 0:106. The Thread worker creates the files.
- **Conversations:**
  - `request` (agent-user): `you` "Check who can cover Thursday's early school pickup and update our family hub." (in 6), then `muse-a` "On it. I'll check with Dan's Muse." (in 40).
  - `pickup` (agent-agent): `muse-a` "Can Dan cover Thursday's 1:30 pickup?" (in 5), then `muse-b` "Yes, Dan can do it." (in 55), then `muse-a` "Done. Dan's on pickup." (in 103). This matches the POC pace.
- **Beats, in order:**
  1. `request-phone`: phone, 96 f. Placeholder device; entrance bottom 0→20 easeOutQuint; screenStartFrame 24; screen `[thread 'request' atFrame 0]`.
  2. `agents-scene`: scene, 168 f. `plate-hamster-dog`, conversation `pickup`, speakerLabels true.
  3. `payoff-phone`: phone, 96 f. Placeholder device; screen `[placeholder atFrame 0, "PLACEHOLDER — approved shared space capture needed" / "Family hub: calendar, owners, to-dos"]`.
  4. `thread-phone`: phone, 168 f, `enabled: false`. Screen `[thread 'pickup' atFrame 0]`, screenStartFrame 24. This is the in-phone agent-agent alternative to beat 2.
  5. `end-card`: card, 48 f. "Get more done together, with Muse." in `#111112` on `#FFFFFF`.

**Dev projects:** put experiments in `projects/dev/<worker>-*.muse.json` (gitignored), never in the fixture.

**Editing the shared fixture after `.foundation-ready`** (atomic and key-scoped):

```
until mkdir .fixture-lock 2>/dev/null; do sleep 2; done
# re-read the file → change ONLY your keys → write 2-space JSON
rmdir .fixture-lock
```

Who owns which keys:

- **Scene:** `participants[].sceneAnchors`, `participants[].color`, the `agents-scene` `plateLayout` and `characterZones`, and the `pickup` line `positions`.
- **Phone:** phone beats' `layout`, `entrance`, `exit`, `device`, `background`, and `contactShadow`.
- **Thread:** the avatar assets' metadata.
- **Localization:** `locales`.
- **Integration (final):** everything.

## 8. Final report (every worker)

Reply with:

1. Files created or changed.
2. How you verified: the commands, their results, and screenshot paths.
3. Known gaps.
4. Requests for other workers' files.
