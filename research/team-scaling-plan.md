# Muse Chat Tool — Team Scaling & Distribution Plan

**Author:** Architecture & Product Plan · **Date:** December 5, 2026  
**Target Repo:** `/Users/ericfilkins/Developer/muse-chat-tool` (Cursor Origin namespace: `meta-ai4p`)  
**Audience:** Motion designers (2–10 daily users), creative producers, PMMs, and localizers scaling Muse Network + Shared Spaces from the December launch package to a Q1 drumbeat of **10–50+ localized social videos**.

---

## Executive Summary

**Bottom line:** Don't jump straight to a hosted cloud app. The sweet spot for scaling `muse-chat-tool` to coworkers right now is **Tier 1 (1-click Mac launcher + Origin repo + `.musebundle` sharing)** stacked with **Tier 2 (a local stdio MCP server in `mcp/server.ts`)**.

Why this stack wins immediately:
1. **Your engine is already headless and agent-ready.** Deterministic `render.html`, Zod-validated `.muse.json`, `validate()`, `autoTime()`, `cli/sync.ts`, `scripts/snap.ts`, and `server/render/renderJob.ts` already exist. Wrapping them in an MCP server takes **1–2 days**, not weeks.
2. **Designers get a 1-click Mac studio; Cursor users get an autonomous multi-MCP production line.** Coworkers can drive **Figma Weave MCP** (character plates) + **Figma MCP** (Space screens) + **Muse Chat Tool MCP** (assembly, reaction sync, localization, guardrails, batch renders) from one chat—and drop into the local Spectrum 2 + DialKit editor (`http://localhost:5173`) only for subjective framing and motion polish.
3. **You avoid premature GPU cloud complexity.** `Phone3D` renders 2× supersampled WebGL (`2160×3840`) with adaptive 180°-shutter motion blur (up to 63 sub-frames/frame). Apple Silicon Macs run this natively on Metal/ANGLE in ~30–60s; cheap CPU cloud containers choke on SwiftShader. Keep rendering on team Macs (or a single Mac Studio runner) until non-technical demand justifies hosted infrastructure.

---

## 1. Repo Audit: Portability & Scaling Blockers

Every item below was verified directly against the current repo and local macOS environment.

| # | Blocker | Severity | Concrete Evidence in Repo | Impact on a Coworker's Mac | Fix |
|---|---|---|---|---|---|
| **1** | **Missing `cache/proxies/` on fresh clone breaks thumbnails & 3D video previews** | **High (Breaks UX)** | `.gitignore:4` ignores `cache/`; `projects/parents-school-pickup.muse.json:199,219,496,516` hardcodes `proxyPath: "cache/proxies/*.mp4"`. `AssetsPanel.tsx:267`, `MediaSlot.tsx:29`, and `Phone3D.tsx:477` read `asset.proxyPath ?? asset.path` with **no `onError` fallback** (`VideoFrame.tsx:59` falls back to raw 3852×2152 HEVC `.mov`, which stutters or fails in Playwright/Chrome). | Every video thumbnail in Assets & Inspector 404s on first launch; 3D phone video screens fail to preview. | Add `npm run warmup` (runs `ensureProxy()` from `server/media/proxy.ts` for all video assets in `projects/`) on startup + lazy `GET /api/assets/:id/proxy` fallback + `onError` fallback in `AssetsPanel`, `MediaSlot`, and `Phone3D`. |
| **2** | **No git commits, no remote, and stray workspace artifacts** | **High (Blocks sharing)** | `git status` shows `No commits yet on master`, no remote configured; stray test files sit in `projects/` (`editor-framing-e2e-test.muse.json`, `zz-editor-redesign-test.muse.json`), stray `.editor-fixes-done` at root; `projects/versions/` is **not** gitignored; unused `ffprobe-static` (whose `darwin/arm64` binary is actually `x86_64`, noted in `server/media/ffmpeg.ts:5`) and `next-themes` remain in `package.json`. | Coworkers can't clone yet; test projects pollute the project picker; version snapshots create noisy git diffs. | Clean stray files, add `projects/versions/` to `.gitignore`, remove unused `ffprobe-static` & `next-themes`, commit cleanly, and push to Cursor Origin `meta-ai4p`. |
| **3** | **Hardcoded machine paths & non-breaking space (`–\u00a0`) directory** | **Medium** | `projects/parents-school-pickup.muse.json:210,230,527` (and `projects/versions/**`) store `"originalPath": "/Users/ericfilkins/Desktop/Motion/120226 –\u00a0Muse Network/Assets/..."`. `README.md:7,16`, `CONTRACT.md:7,12`, and `handoff/*Weavy Skill.md:84,287` hardcode `/Users/ericfilkins/...`. | Leaks personal paths in JSON & manifests; breaks Weave handoff paths for coworkers; cloning into any folder with non-ASCII/NBSP breaks CLI tools. | Strip `originalPath` to basename only in `server/routes/assets.ts:190`; clean fixture & handoff docs to repo-relative paths; add a path-hygiene warning in the launcher script. |
| **4** | **Proprietary `OptimisticAIVF.ttf` font missing on coworkers' Macs + `local()` reliability** | **High (Visual mismatch)** | `assets/fonts/optimistic/.gitignore` correctly ignores `*.ttf`. `src/styles/fonts.ts:11-16` checks `url("/assets/fonts/optimistic/OptimisticAIVF.ttf")` then `local("Optimistic AI VF App")`. On Eric's Mac, `/Library/Fonts/` (IT-managed `root:wheel`) only has older static `OptimisticV5_*.ttf`; `OptimisticAIVF_A_DrkmOpszWghtItal.ttf` is user-installed in `~/Library/Fonts/`. | Coworkers with only IT-pushed fonts silently fall back to `Inter Variable` (only logged as `info` in `validate.ts:560-567`). Even when installed locally, Chromium `local()` variable-font lookup can vary across macOS/headless builds vs deterministic `url()`. | In `scripts/setup-mac.sh`, auto-detect `~/Library/Fonts/OptimisticAIVF*.ttf` (or `/Library/Fonts/`) and symlink/copy it into gitignored `assets/fonts/optimistic/OptimisticAIVF.ttf`; if absent, print the internal Meta font download link. Add `--strict-fonts` render flag for launch exports. |
| **5** | **Playwright Chromium + 2× WebGL 3D (`Phone3D`) on Intel vs Apple Silicon Macs** | **High (Render failures/speed)** | `server/render/browser.ts:76-90` needs full Chromium (`channel: 'chromium'`) for Metal/ANGLE GPU compositing; `npm install` does **not** download it (~250 MB into `~/Library/Caches/ms-playwright`). `Phone3D.tsx:260` renders at `pixelRatio = 2` (`2160×3840` WebGL MSAA + PBR + PMREM HDRI) × up to 63 adaptive motion-blur sub-frames (`motionBlur.ts:28-29`) across `DEFAULT_CONCURRENCY = 4` pages (`plan.ts:9`). `rendererPool.ts:40-56` silently returns `null` if WebGL context creation fails! | Missing Chromium breaks all renders; `headless-shell` fallback is 10–30× slower on WebGL; Intel/16 GB Macs can exhaust GPU VRAM at `concurrency=4`; silent WebGL failure renders blank phone beats instead of failing loudly. | Automate `npx playwright install chromium` in `setup-mac.sh`; add `scripts/doctor.ts` to verify GPU WebGL + Chromium; default concurrency to `2` on `x64` or `<24 GB` RAM; fail hard in render mode if `device.kind === 'webgl3d'` gets a `null` WebGL context. |
| **6** | **`FIGMA_TOKEN` PAT setup friction** | **Medium** | `server/figma.ts:74-86` reads `FIGMA_TOKEN` from hidden `.env.local` at repo root. PATs expire, cannot be shared safely, and non-engineers struggle with dotfiles in Finder. | Coworkers hit 400 errors pasting Figma links into the Assets panel. | (1) Guided prompt in `setup-mac.sh` + an in-editor **Settings → Figma Token** input that writes `.env.local` safely; (2) in Tier 2 MCP workflows, delegate Figma frame downloads to **Figma MCP** (already OAuth-authenticated in Cursor—zero PAT required). |
| **7** | **Binary asset growth & missing `git-lfs`** | **High (At 10–50+ videos)** | Current binary assets total **~65 MB** (`assets/plates/` 22 MB, `assets/videos/` 5.2 MB, `assets/figma/` 18 MB, `Docs/` 9.6 MB, `handoff/` 9 MB). Scaling to 50 vignettes × 3852×2152 Seedance `.mov` plates (5–10 MB × multiple takes) = **0.5–3 GB**. Crucially, **`git-lfs` is not installed by default on macOS** (verified `git-lfs not found` on Eric's own Mac!). | Without `git-lfs` installed before clone, LFS-tracked plates check out as 130-byte pointer text files and `ffprobe` crashes. Without LFS/external storage, the git repo bloats rapidly. | Track `assets/plates/**`, `assets/videos/**`, and `*.glb` via Git LFS (with `setup-mac.sh` installing `git-lfs` first) OR an internal shared storage sync (`npm run assets:pull`), plus `.musebundle.zip` per-project export/import. |
| **8** | **Non-engineer terminal & port friction** | **High (Adoption blocker)** | Running today requires Node >= 20 (`package.json:7`), `npm install`, `npx playwright install chromium`, `npm run dev`, and opening `http://localhost:5173`. Both Vite (`--port 5173 --strictPort`, `package.json:10`) and Hono (`8787`, `server/index.ts:6`) abort immediately if ports are occupied. `server/routes/reveal.ts:9` uses macOS-only `open -R`. | Motion designers and producers won't adopt a tool that requires memorizing 4 terminal commands or debugging `EADDRINUSE`. | Ship `scripts/setup-mac.sh` + double-clickable `Start Muse Studio.command` that checks/installs prerequisites, picks/reuses ports cleanly, waits for `/api/health`, and auto-opens Chrome. |
| **9** | **Concurrent edits & cross-process lock mismatch** | **Medium (Critical for MCP)** | `server/projects.ts:210-238` increments `revision = Math.max(project.revision, currentRevision) + 1` without checking `expectedRevision` (last-write-wins). `server/projects.ts:100` uses an in-memory `Map` lock while `cli/sync.ts:332` uses `.fixture-lock` directory locking—they don't coordinate! Good news: `src/editor/persistence.ts:206-247` already auto-reloads disk changes on tab focus when clean. | If an MCP tool or `npm run sync` edits a project while an editor tab has unsaved edits, autosave silently clobbers it 1.5s later. Two coworkers editing the same `.muse.json` in git face messy JSON merge conflicts. | Add optimistic concurrency (`expectedRevision` → `409 Conflict` with reload/diff toast), unify cross-process file locking (or have MCP write through the running Hono API), add SSE `/api/projects/:id/events` for instant live reload, and adopt one-file-per-vignette naming (`projects/<story>-<owner>.muse.json`). |

---

## 2. Four-Tier Scaling Architecture (Complementary, Not Either/Or)

Each tier builds directly on the previous one without throwaway work.

| Tier | Target Users | Effort | Solves | Rendering Runs On | When to Build |
|---|---|---|---|---|---|
| **Tier 1: 1-Click Mac Studio** | 2–10 motion designers | **~0.5–1 day** | Easy install, double-click launch, font/proxy hydration, Slack/AirDrop `.musebundle` handoff | Each designer's Mac (Metal GPU) | **Now (Monday)** |
| **Tier 2: Muse Chat Tool MCP** | Designers & technical producers in Cursor | **~1–2 days** | Prompt-driven assembly, Weave/Figma bridging, reaction sync, localization, inline frame review, batch control | Local Mac via stdio MCP | **This week** |
| **Tier 3: Batch Variant Engine** | Launch team (10–50+ videos) | **~1 day** (on top of Tier 2) | CSV/JSON sheet → 50 validated, localized, multi-format videos + contact sheets | Team Macs / dedicated Mac Studio | **Next week (Q1 drumbeat)** |
| **Tier 4: Hosted Web + Worker** | 10+ PMMs, producers, localizers (zero install) | **~2–4 weeks** (or **3–4 days** for Tier 3.5 hybrid) | Browser-only editing/review with SSO, shared project DB, Figma OAuth | Dedicated Mac Studio runner(s) or GPU Linux worker | **Only after Tiers 1–2 prove daily pull** |

---

### Tier 1 — Frictionless Coworker Mac Setup (~1 Day, 2–10 Motion Designers)

#### 1.1 Repository & Asset Strategy (`meta-ai4p` on Cursor Origin)
- **Host repo** in the team's Cursor Origin namespace (`meta-ai4p/muse-chat-tool`, already confirmed available).
- **Split lightweight vs heavyweight assets cleanly:**
  - **Normal git (<20 MB total):** code, UI SVGs (`assets/figma/muse-chat/**`, `assets/figma/space/assets/**`, `assets/figma/icons/**`), avatars (`assets/avatars/**`), starter fixture (`projects/parents-school-pickup.muse.json`), and starter templates (`templates/*.muse.json`).
  - **Git LFS (verify LFS quota on `origin.cursor.com`) OR Shared Asset Pull (`npm run assets:pull`):** `assets/plates/*.mov`, `assets/videos/*.mov`, `*.mp4`, `*.glb`, `Docs/*.mp4`.
    - *Important fallback:* If Origin doesn't support LFS or hits size caps once 50 plates accumulate, store raw `.mov` plates in a shared internal Meta Manifold bucket / Google Drive folder and commit a lightweight `assets/manifest.lock.json` (`path`, `sha256`, `uri`). `npm run assets:pull` downloads only the plates referenced by the project you open!
  - **Always gitignored:** `assets/fonts/optimistic/*.ttf` (proprietary), `.env.local`, `cache/`, `exports/`, `projects/dev/`, `projects/versions/`.

#### 1.2 One-Command Bootstrap + Double-Clickable Mac Launcher
Give motion designers **two files at the repo root**:

1. **`scripts/setup-mac.sh`** (one-time setup, idempotent—safe to re-run anytime):
   - Verifies the checkout path has no non-ASCII/NBSP characters (warns if cloned into a weird Desktop folder).
   - Checks/installs **Node 20+** (detects `fnm`/`nvm`/Homebrew; installs Node 24 LTS via `brew install node@24` if missing).
   - Checks/installs **`git-lfs`** (`brew install git-lfs && git lfs install && git lfs pull`) so `.mov` plates are never 130-byte pointers.
   - Runs `npm ci` + `npx playwright install chromium` (downloads full GPU Chromium, not just headless shell).
   - **Auto-configures Optimistic AI VF font:** searches `~/Library/Fonts` and `/Library/Fonts` for `OptimisticAIVF*.ttf` and symlinks/copies it into gitignored `assets/fonts/optimistic/OptimisticAIVF.ttf`. If absent, prints the internal Meta font link and notes the clean Inter fallback.
   - **Warms preview proxies:** runs `npm run warmup` to populate `cache/proxies/*.mp4` for existing plates so thumbnails & scrubbing work immediately on frame 1.
   - **Optional Figma token:** asks interactively if they want to paste a `FIGMA_TOKEN` into `.env.local` (can skip if using Figma MCP).
   - Runs **`scripts/doctor.ts`**: verifies Node, ffmpeg/ffprobe, Chromium full binary, WebGL Metal/ANGLE acceleration, font status, and proxy presence—prints green checkmarks or exact 1-line fixes.

2. **`Start Muse Studio.command`** (double-clickable from Finder, `chmod +x`):
   - If `node_modules/` or Chromium is missing, invokes `scripts/setup-mac.sh` automatically.
   - If `http://127.0.0.1:8787/api/health` is already running, simply focuses/opens `http://localhost:5173` instead of crashing on `EADDRINUSE`!
   - Otherwise, starts Vite + Hono API (auto-selecting a free port pair if `5173`/`8787` are occupied by another app), polls `/api/health`, and opens `http://localhost:<port>` in Chrome.
   - *(Optional polish: wrap in a tiny signed macOS `.app` bundle via Automator/Platypus with a Muse icon so designers can pin it to their Dock.)*

#### 1.3 Portable Project Packager (`.musebundle.zip`)
Coworkers frequently want to pass *one* project via Slack or AirDrop without pushing half-finished plates to git.
- **Export (`POST /api/projects/:id/bundle` + `npm run bundle -- export <project>`):**
  - Uses `collectAssetUses()` (`server/render/manifest.ts:55`) + participant avatars + optional `device.modelAsset` to gather **only the assets referenced by that project** (skipping unused plates in `assets/`).
  - Strips machine-specific `originalPath` values, writes `project.muse.json` + referenced `assets/**` + `bundle-manifest.json` (schema version, SHA-256 checksums, font requirements, placeholder summary) into `<projectId>.musebundle.zip` (typically **8–25 MB**).
- **Import (`POST /api/projects/import-bundle` + drag-and-drop `.musebundle.zip` into the editor):**
  - Deduplicates assets into `assets/**` by SHA-256 (matching `server/routes/assets.ts:95-133`), regenerates `cache/proxies/*.mp4` automatically via `ensureProxy()`, writes `projects/<uniqueId>.muse.json`, and opens it immediately.

---

### Tier 2 — Muse Chat Tool MCP Server (`mcp/server.ts`, ~1–2 Days)

#### 2.1 Why MCP Is the Force Multiplier Here
Your coworkers already use Cursor (and have Figma MCP + Weave MCP). Without a Muse Chat Tool MCP, scaling from 1 video to 20 means manually downloading plates, dragging them into the UI, copying Figma URLs, editing JSON/dialogue tables, running `npm run sync`, running `npm run snap`, checking safe zones, and triggering renders.

With **`mcp/server.ts`** (`@modelcontextprotocol/sdk`, **stdio transport** locally, ready for **Streamable HTTP** later), the entire repeatable assembly pipeline becomes composable natural-language tool calls—**reusing 100% of your existing TypeScript modules** (`server/projects.ts`, `server/figma.ts`, `server/routes/assets.ts`, `server/motion/analyze.ts`, `src/engine/readingTime.ts`, `src/engine/validate.ts`, `server/render/renderJob.ts`).

#### 2.2 End-to-End Multi-MCP Creative Loop

```mermaid
flowchart LR
  User["Coworker in Cursor<br/>(Creative Producer / Motion Designer)"]

  subgraph MCPs ["Connected MCP Servers in Cursor"]
    Weave["Figma Weave MCP<br/>(GPT Image 2.5 + Seedance 2.5)"]
    Figma["Figma MCP<br/>(Approved UI & Shared Spaces)"]
    Muse["Muse Chat Tool MCP<br/>(mcp/server.ts · stdio)"]
  end

  subgraph Local ["Local Muse Studio (Mac)"]
    JSON["projects/*.muse.json<br/>+ assets/**"]
    Editor["Spectrum 2 + DialKit Editor<br/>http://localhost:5173<br/>(auto-reloads via disk sync)"]
    Render["Playwright + Metal WebGL<br/>+ 180° Motion Blur + FFmpeg"]
  end

  User -->|"1. Create vignette from template<br/>+ script + locales"| Muse
  Muse -->|"2. export_weave_beat_sheet<br/>(JSON + Seedance prompt)"| User
  User -->|"3. Generate character swap<br/>& beat-timed plate"| Weave
  Weave -->|"4. 480p draft → 1080p .mov"| Muse
  User -->|"5. Pull Space screens"| Figma
  Figma -->|"6. @3x PNGs / tokens"| Muse
  Muse -->|"7. swap_plate + sync_reactions<br/>+ validate_project + snap_frames"| JSON
  Muse -.->|"Inline PNG frames<br/>for chat review"| User
  JSON <-->|"Live sync for<br/>subjective polish"| Editor
  Editor -->|"Framing / drag bubbles /<br/>motion feel"| JSON
  Muse -->|"8. render_video / batch_render"| Render
  Render -->|"1080p MP4, ProRes 4444 alpha,<br/>Reels/TikTok review copies"| User
```

#### 2.3 Proposed MCP Tool Surface (`mcp/server.ts`)

Every tool returns structured JSON (`content` + `structuredContent`) and validates against Zod (`ProjectSchema`) before touching disk. When `http://127.0.0.1:8787` is up, mutating tools can route through the Hono API (or share a cross-process lock + bump `revision`) so an open editor tab reloads seamlessly.

##### A. Project & Template Tools
| Tool | Inputs | Output | Reuses Existing Code |
|---|---|---|---|
| `list_projects` | `{ includeDev?: boolean }` | Array of `{ id, name, path, revision, updatedAt, formats, locales, durationSec }` | `server/projects.ts:listProjects` |
| `get_project` | `{ projectId, view?: "summary" \| "full" }` | Structured summary (beats, conversations, locales, assets, placeholder flags) or full `.muse.json` | `server/projects.ts:readProject` |
| `create_from_template` | `{ name, template: "parents-network" \| "friends-space" \| "smb-space" \| "space-only" \| "hero-60s", locales?: string[] }` | Created project ID + path with pre-tuned 9:16/16:9/4:5 layouts, 3D phone beats, and safe anchors | `server/projects.ts:createProject` + `templates/*.muse.json` |
| `duplicate_project` | `{ fromId, name }` | New cloned project (`revision: 1`) | `server/projects.ts:createProject` |
| `export_bundle` / `import_bundle` | `{ projectId, outPath? }` / `{ bundlePath, name? }` | `.musebundle.zip` path or imported project ID | `server/render/manifest.ts:collectAssetUses` + `ensureProxy` |

##### B. Content, Timing & Framing Tools
| Tool | Inputs | Output | Reuses Existing Code |
|---|---|---|---|
| `set_dialogue` | `{ projectId, conversationId, lines: [{ id?, speaker, text, inFrame?, outFrame?, typing? }], autoTime?: boolean, gapFrames?: number }` | Updated conversation + computed frame timings + any `line-too-brief` warnings | `src/engine/readingTime.ts:autoTime` |
| `set_locale_copy` | `{ projectId, locale, text?: Record<lineId, string>, participants?: Record<id, { ownerLabel?, displayName? }>, strings?: Record<key, string>, autoRetime?: boolean }` | Updated locale overrides (base locale untouched) + locale completeness report | `src/engine/locale.ts` + `autoTime` |
| `swap_plate` | `{ projectId, beatId, filePath, trimInFrame?: number, runReactionSync?: boolean, syncMode?: "cues" \| "plate" \| "both" }` | Imported asset metadata (width/fps/edgeColor/proxy), updated beat, optional sync proposal/applied edits | `server/routes/assets.ts:ingestUpload` + `server/motion/analyze.ts` |
| `set_phone_screen` | `{ projectId, beatId, screenIndex?, screen: { kind: "image", figmaUrl \| assetId, fit? } \| { kind: "space", space: "family-hub" \| "ski-weekend" \| "invoices", animate? } \| { kind: "thread", conversation, template: "museChat" \| "conversationHistory", typeSeconds?, showKeyboard? } }` | Updated `PhoneBeat.screen` + settle/hold timing validation | `src/engine/schema.ts` + `server/figma.ts` |
| `set_punch_in` | `{ projectId, beatId, enabled, mode?: "cut" \| "match" \| "zoom", startFrame?, durationFrames?, scale?, focusX?, focusY?, rampFrames?, easeFrames? }` | Updated `beat.punchIn` | `src/engine/schema.ts:PhonePunchIn` |
| `set_beat_transition` | `{ projectId, beatId, kind: "cut" \| "matchZoomIn" \| "matchZoomOut", outFrames?, inFrames?, intensity? }` | Updated `beat.transitionIn` | `src/engine/schema.ts:BeatTransition` |

##### C. Weave & Figma Bridge Tools
| Tool | Inputs | Output | Reuses Existing Code |
|---|---|---|---|
| `export_weave_beat_sheet` | `{ projectId, beatId?, videoSlug, sceneSlug, pairSlug, outfits?: { left, right }, endingGesture?: "fist-bump" \| "heart-react" \| "none", reactions?: Record<lineId, { reaction, listener }> }` | **Exact** Markdown table + `kind: "muse-beat-sheet"` v1 JSON + word-for-word Seedance 2.5 **Beat Motion Prompt** matching `handoff/Muse Network Beat By Beat Weavy Skill.md` §5–7, plus suggested filename `mn_<video>_<scene>_<pair>_v01_480p.mov` | `src/engine/timeline.ts` + Weavy Skill §5–7 templates |
| `import_figma_frame` | `{ projectId, url?, localPngPath?, label?, scale?: 1\|2\|3\|4, resyncAssetId? }` | Imported `Asset` (`assets/figma/...`) — uses `FIGMA_TOKEN` REST API when `url` is given, **OR** ingests a PNG already fetched by Figma MCP when `localPngPath` is given (zero PAT needed!) | `server/figma.ts:importFigmaNode`, `resyncFigmaAsset` |
| `sync_reactions` | `{ projectId, beatId?, locale?, mode?: "cues" \| "plate" \| "both", apply?: boolean, leadFrames?, windowFrames? }` | Structured motion tracks summary, reaction onsets, proposed frame moves, recommendation verdict, and applied changes if `apply: true` | `server/motion/analyze.ts` + `src/engine/motion.ts` (same engine as `cli/sync.ts`) |

##### D. Validation, Visual Inspection & Render Tools
| Tool | Inputs | Output | Reuses Existing Code |
|---|---|---|---|
| `validate_project` | `{ projectId, formats?: FormatId[], locales?: Locale[], measureBubbles?: boolean, checkBriefGuardrails?: boolean }` | Grouped `errors`, `warnings`, `infos` across formats/locales + **Brief Guardrail checks** (flags `"pair"`, connector brand names, placeholder assets, font fallback, CJK/safe-zone overflows) | `src/engine/validate.ts` + headless `diagnostics()` + guardrail linter |
| `snap_frames` | `{ projectId, format?: FormatId, layer?: LayerId, locale?: Locale, frames: number[], reviewOverlay?: PlatformId, returnImages?: boolean }` | Saved PNG paths **plus** MCP `image` content blocks so Cursor displays rendered frames directly in chat for visual QA! | `scripts/snap.ts` / `server/render/browser.ts` |
| `render_video` | `{ projectId, formats?, layers?, locales?, prores?: boolean, pngSequence?: boolean, mp4?: boolean, audio?: boolean, reviewOverlays?: PlatformId[], motionBlur?: boolean, stills?: number[], strictGuardrails?: boolean }` | Output folder, delivered file list (MP4 / ProRes 4444 / PNGs / review copies), render timing, and `manifest.json` summary (streams MCP progress notifications!) | `server/render/renderJob.ts:runRenderJob` |
| `batch_render` | `{ specPath, mode: "validate" \| "contact-sheets" \| "render", concurrency?: number, allowPlaceholders?: boolean, motionBlur?: boolean }` | Per-variant status table, failure reasons, contact sheet paths, and master `batch-manifest.json` | Tier 3 batch runner wrapping `runRenderJob` |

#### 2.4 Trivial Coworker Install: Project-Scoped `.cursor/mcp.json`
Committing a project-level `.cursor/mcp.json` at the repo root means **any coworker who opens the repo in Cursor gets the Muse Chat Tool MCP automatically** (Cursor prompts once to enable it—zero manual JSON editing, zero hardcoded user paths):

```json
{
  "mcpServers": {
    "muse-chat-tool": {
      "command": "npx",
      "args": ["tsx", "mcp/server.ts"],
      "env": {
        "MUSE_REPO_ROOT": "${workspaceFolder}",
        "MUSE_API_URL": "http://127.0.0.1:8787"
      }
    }
  }
}
```

> **Bonus:** Pair `.cursor/mcp.json` with a repo-local Cursor skill (`.cursor/skills/muse-studio/SKILL.md`) that teaches the agent the exact creative workflow (template selection → Weave beat sheet → draft plate sync → Figma Space import → guardrail check → visual `snap_frames` QA → final render).

#### 2.5 Honest Boundary: What MCP Excels At vs. What Still Needs the Visual Editor

| Task | MCP (`mcp/server.ts`) | Local Visual Editor (`localhost:5173`) |
|---|---|---|
| Spinning up 10–50 persona/locale variants from a brief or sheet | **Best tool** (seconds, zero clicks) | Tedious, error-prone |
| Generating Weave beat sheets + Seedance prompts from scene timing | **Best tool** (exact frame math) | Not suited |
| Batch localization (`en-US` → `ja-JP`, `de-DE`, `es-ES`) + auto-timing | **Best tool** | Slow row-by-row |
| Swapping plates, importing Figma frames, running `sync_reactions` | **Great** | Also good for one-offs |
| Pre-export guardrail QA & safe-zone/overlap auditing | **Best tool** (automated gate) | Good visual overlay |
| **Dragging bubbles around a character's head on stage** | Poor (blind coordinate guessing) | **Essential** (pink snap guides, live canvas) |
| **Feeling pacing, punch-in rhythm, and 3D phone yaw/pitch turns** | Poor (still frames ≠ motion feel) | **Essential** (real-time playback + DialKit scrubbers) |
| **Marking `characterZones` on a brand-new cast layout** | Approximate | **Essential** (direct visual rect draw) |
| **Subjective creative exploration ("make this pop more")** | Helpful for rapid options | **Essential** (instant visual feedback) |

**Workflow rule of thumb:** Use **MCP** for the 80% structured production work (scaffolding, Weave/Figma bridging, syncing, localizing, validating, batch rendering) and pop open the **Visual Editor** for the 20% craft work (blocking, framing, timing feel).

---

### Tier 3 — Batch Variant Engine (Scaling to 10–50+ Social Videos)

Directly fulfills the Demo Brief's ideal state (*"10+ examples… steady drumbeat on social over time"* and *"plan for scaling to 50+ variants by swapping personas and data"*, `Docs/Demo brief_ Muse Connections + Shared Spaces.pdf`, pp. 2, 21).

#### 3.1 Data-Driven Variant Sheet (`variants/q1-batch.json` or `.csv`)
Creative producers & PMMs work in a spreadsheet (Google Sheets / Notion / Airtable) and export CSV/JSON matching one clean schema:

```json
{
  "batchId": "2027-q1-drumbeat-01",
  "defaults": {
    "formats": ["9x16", "16x9", "4x5"],
    "locales": ["en-US", "ja-JP", "de-DE"],
    "layers": ["combined"],
    "reviewOverlays": ["reels", "tiktok"],
    "motionBlur": true
  },
  "variants": [
    {
      "id": "parents-pickup-maya-dan",
      "template": "parents-network",
      "audience": "parents",
      "personas": {
        "you": { "displayName": "Maya", "ownerLabel": "You" },
        "muse-a": { "displayName": "Jollybot", "ownerLabel": "Your Muse" },
        "muse-b": { "displayName": "Nomos", "ownerLabel": "Dan's Muse" }
      },
      "plate": "assets/plates/mn_parents_pickup_plushduo_v01_1080p.mov",
      "payoff": { "kind": "space", "space": "family-hub", "animate": true },
      "request": [
        { "speaker": "you", "text": "Check who can cover Thursday's early school pickup and update our family hub." },
        { "speaker": "muse-a", "text": "On it!" }
      ],
      "scene": [
        { "speaker": "muse-a", "text": "Can Dan cover Thursday's 1:30 pickup?" },
        { "speaker": "muse-b", "text": "Yes, Dan can do it." },
        { "speaker": "muse-a", "text": "Done. Dan's on pickup." }
      ],
      "endCard": "Get more done together, with Muse.",
      "translations": "variants/locales/parents-pickup-maya-dan.json"
    }
  ]
}
```

#### 3.2 Four-Stage Batch Pipeline (`npm run batch -- variants/q1-batch.json` or MCP `batch_render`)
1. **Generate:** Clones each row's base template, swaps personas/copy/plates/Figma Space screens, runs `autoTime()` + optional `sync_reactions`, and saves `projects/batch/<batchId>/<variantId>.muse.json`.
2. **Validate (Zero-Cost Gate):** Runs `validate()` (including measured bubble boxes) + **Brief Copy Guardrail Linter** across every format & locale *before* encoding a single video:
   - Fails fast on: `bubble-offframe`, `bubble-unsafe`, `bubble-overlap`, `bubble-covers-character`, `phone-offframe`, `line-too-brief`, `missing-asset`, `locale-missing-text`, banned terms (`"pair"`), connector brand names (`Gmail`, `Google Calendar`, `Instacart`, `Plaid`, `Spotify`, `Expedia`, `QuickBooks`, `Apple Health`), unapproved placeholders (unless `--allow-placeholders`), or missing `Optimistic AI VF` font (when `--strict-fonts` is set).
3. **Contact-Sheet Creative Review (Fast Pass):** Captures 5–6 key frames per variant (phone request, scene cues 1–3, payoff Space, end card) via `snap` and builds:
   - Per-variant strip PNG + a single clickable **`exports/batch/<batchId>/review.html`** gallery with warning badges and Reels/TikTok safe-zone toggles.
   - PMM, Legal, and Creative sign off on 50 variants in 5 minutes instead of scrubbing 150 MP4s.
4. **Full Render + Delivery Package:** Renders approved variants across `9x16`, `16x9`, `4x5` × locales:
   - Fast review cuts: `--no-motion-blur` cuts capture time by ~3–5× for PMM/copy approvals.
   - Final launch delivery: full 180°-shutter motion blur + ProRes 4444 alpha overlays (`phone`, `bubbles`) + combined MP4s + master `batch-manifest.json` + CSV delivery tracker (excluding `_REVIEW-*.mp4` from the final deliverable zip!).

#### 3.3 Realistic Throughput Expectations
- **Single Apple Silicon Mac (M3/M4 Max):** ~30–60s per 9:16 combined MP4 with 180° motion blur (~10–15s with `--no-motion-blur` for review cuts).
  - **12 hero demos × 1 locale (review):** ~3 minutes.
  - **50 variants × 9:16 (final with motion blur):** ~25–50 minutes unattended (easily run over lunch or split across 2–3 team Macs by sharding `--slice 1/3`, `--slice 2/3`, `--slice 3/3`).
  - **50 variants × 3 formats × 3 locales (450 outputs):** ~4–7 hours on one Mac Studio, or ~90 minutes across 3–4 machines.

---

### Tier 4 — Shared Hosted Web App + Render Worker (When Non-Technical Demand Grows)

Only needed when **10+ non-technical PMMs, producers, and localizers** need zero-install browser access—**do not build this before Tiers 1–2 prove daily team pull.**

#### 4.1 Full Hosted Architecture (Honest Trade-Offs)
- **Frontend:** Existing React SPA (`vite build` already builds `dist/index.html` and `dist/render.html`, `vite.config.ts:48-53`) served behind Meta internal SSO / Corp Auth.
- **API & Auth:** Existing Hono server (`server/routes/index.ts`), swapping `loopbackOnly` middleware (lines 32–38) for SSO identity + team RBAC, and swapping `server/routes/reveal.ts` (macOS `open -R`) for signed download links.
- **State & Storage:**
  - **Database:** Postgres (JSONB `projects` + `project_versions` table with strict optimistic locking on `revision`) replacing local `projects/*.muse.json` files.
  - **Object Storage:** Meta Manifold / S3 for `assets/`, `cache/proxies/`, `cache/frames/`, and `exports/` via signed URLs.
  - **Figma Auth:** Replace per-user `.env.local` `FIGMA_TOKEN` with a Meta-internal **Figma OAuth2** app (per-user OAuth token stored encrypted per session).
  - **Job Queue:** Persistent queue (Redis/BullMQ or internal Meta job queue) replacing the single-process in-memory `RenderQueue` (`server/routes/render.ts:60`), with SSE/WebSocket progress fan-out.

#### 4.2 Honest Hardware Reality: WebGL 3D (`Phone3D`) + 180° Motion Blur in the Cloud
This is the #1 architectural trap if you blindly drop `muse-chat-tool` into a standard Docker container:
- `Phone3D.tsx:260` renders at `pixelRatio = 2` (`2160×3840` WebGL canvas, MSAA, PBR `MeshPhysicalMaterial`, PMREM HDRI, AgX tone mapping).
- `motionBlur.ts:28-29` captures **7 to 63 sub-frames per moving frame**, and `blendPool.ts` averages them in linear-light RGBA (~0.4s/frame across worker threads).
- `browser.ts:76` relies on GPU-composited full Chromium (`channel: 'chromium'`).
- **What happens on cheap CPU-only Linux containers:** Chromium either fails WebGL context creation (Chromium 135+ restricts automatic SwiftShader fallback unless `--enable-unsafe-swiftshader` is passed) or runs SwiftShader on CPU—turning a 40-second Mac render into a **10–20 minute crawl** and risking OOM across 4 concurrent Playwright pages. Plus Linux font rasterization & color management can diverge slightly from macOS unless fonts and sRGB profiles are tightly pinned.

**Two viable render-worker options if you host:**
1. **Option A — Dedicated Apple Silicon Mac Studio Render Node(s) (Recommended first):** Put 1–2 Mac Studios (M2/M4 Ultra, 64+ GB RAM) on Meta's internal network polling the render queue. Native Metal/ANGLE GPU, **pixel-identical** to designers' Macs, zero Linux WebGL driver headaches, ~2–4× cheaper than always-on cloud GPU nodes.
2. **Option B — GPU Linux Workers (NVIDIA L4/T4):** Containerized Chromium with Vulkan/EGL ANGLE (`--use-gl=angle --use-angle=vulkan --enable-features=Vulkan`) + pinned `OptimisticAIVF.ttf` mounted from internal secret volume. Higher ops overhead, scales elastically if you ever cross 500+ renders/week.

#### 4.3 Recommended Bridge Before Full Tier 4: "Tier 3.5" Lightweight Copy & Review Portal
If PMMs and localizers ask for browser access before full hosted editing makes sense, build a tiny **Copy, Localization & Review Portal** (3–4 days):
- PMMs & localizers open a web URL (SSO-protected), pick a vignette, edit dialogue copy / `ja-JP` / `de-DE` translations, see live reading-time & guardrail checks (`validate()` runs in-browser in pure TypeScript—zero server GPU needed!), and click **Request Render**.
- Submitting either opens a PR / updates the shared store and triggers a single **Mac Studio render worker** that posts the rendered MP4 + Reels/TikTok review copy + contact sheet back to the portal (and Slack/Workplace).
- **Result:** 90% of non-technical stakeholder value at ~10% of the engineering cost of a multi-tenant hosted 3D editor.

---

## 3. Actionable Phased Rollout Plan

### Phase 1 — Ready for Coworkers Monday (~0.5–1 Day)
- [ ] **Repo hygiene & initial push:** Delete stray test files (`projects/editor-framing-e2e-test.muse.json`, `projects/zz-editor-redesign-test.muse.json`, `.editor-fixes-done`), add `projects/versions/` to `.gitignore`, remove unused `ffprobe-static` & `next-themes`, strip hardcoded `/Users/ericfilkins/...` paths from `projects/parents-school-pickup.muse.json` and `handoff/*Weavy Skill.md`.
- [ ] **Fix fresh-clone blockers:**
  - Strip absolute directory in `server/routes/assets.ts:190` (`originalPath: path.basename(...)`).
  - Add `npm run warmup` (auto-builds missing `cache/proxies/*.mp4`) + `onError` proxy fallback in `AssetsPanel.tsx`, `MediaSlot.tsx`, and `Phone3D.tsx`.
  - Add render-mode hard error in `Phone3D.tsx` when WebGL fails + auto-cap `DEFAULT_CONCURRENCY` to `2` on Intel/low-RAM Macs.
  - Add auto-port fallback / existing-instance detection so `Start Muse Studio.command` never fails on `EADDRINUSE`.
- [ ] **One-click Mac setup & launcher:** Add `scripts/setup-mac.sh` (Node, `git-lfs`, `npm ci`, `playwright install chromium`, auto-link `OptimisticAIVF*.ttf` from `~/Library/Fonts`, proxy warmup, optional `FIGMA_TOKEN`), `scripts/doctor.ts`, and double-clickable `Start Muse Studio.command`.
- [ ] **Push to Cursor Origin `meta-ai4p`** with `.gitattributes` LFS config (verify LFS support on Origin first; fall back to `assets:pull` manifest if needed).
- [ ] **Project Packager:** Add `.musebundle.zip` export/import (CLI + Editor top bar) so coworkers can AirDrop/Slack individual vignettes.
- [ ] **Smoke test on a clean second Mac** (have 1 coworker run `git clone` + double-click `Start Muse Studio.command` while you watch for any friction!).

### Phase 2 — Agentic & Batch Scale (~1–2 Days)
- [ ] **Optimistic concurrency & live editor sync:** Enforce `expectedRevision` (`409 Conflict`) in `server/projects.ts:writeProject`, unify cross-process locking with `cli/sync.ts`, and add SSE `/api/projects/:id/events` so MCP edits appear immediately in an open Spectrum 2 editor tab without clicking focus.
- [ ] **Build `mcp/server.ts` (stdio):** Implement the 4 tool groups (`list_projects`/`create_from_template`, `set_dialogue`/`set_locale_copy`/`swap_plate`/`set_phone_screen`/`set_punch_in`, `export_weave_beat_sheet`/`import_figma_frame`/`sync_reactions`, `validate_project`/`snap_frames`/`render_video`).
- [ ] **Commit `.cursor/mcp.json` + `.cursor/skills/muse-studio/SKILL.md`:** Zero-config Cursor onboarding for coworkers, plus **Figma MCP** handoff so coworkers don't need a `FIGMA_TOKEN` PAT to pull Space frames.
- [ ] **Build `cli/batch.ts` + Brief Guardrail Linter:** CSV/JSON variant sheet → template hydration → automated guardrail check → HTML contact sheet gallery → unattended multi-format/multi-locale batch render.
- [ ] **Extract 3 reusable templates** into `templates/`: `parents-network.muse.json`, `friends-space.muse.json`, `smb-space.muse.json`.

### Phase 3 — Scale Beyond ~10 Non-Technical Users (Later / On Demand)
- [ ] **Trigger criterion:** Build only once ≥5 coworkers use Tiers 1–2 weekly and PMMs/localizers ask to self-serve copy edits without installing Cursor/Node.
- [ ] **Step 3a (Tier 3.5 Hybrid — 3–4 days):** Hosted Copy/Localization/Review Portal behind Meta SSO + 1 dedicated Mac Studio render runner polling a job queue.
- [ ] **Step 3b (Full Tier 4 — 2–4 weeks, if needed):** Multi-tenant hosted Spectrum 2 editor, Postgres + Manifold storage, Figma OAuth2 app, and auto-scaled Mac Studio / GPU Linux workers.

---

## 4. Guardrails & Security Checklist

These must be enforced mechanically—not via honor system—as soon as coworkers clone the repo:

1. **Proprietary Font Protection (`OptimisticAIVF.ttf`):**
   - Keep `assets/fonts/optimistic/.gitignore` intact; add a git pre-commit / CI guard rejecting any `*.ttf`, `*.otf`, `*.woff*` staged under `assets/fonts/optimistic/`.
   - Never bundle `OptimisticAIVF.ttf` inside `.musebundle.zip` exports (record only `"requiresFont": "Optimistic AI VF"` in `bundle-manifest.json`).
   - Add `--strict-fonts` (enabled by default in `batch_render` final mode) so a coworker without Optimistic installed can never accidentally ship a launch video rendered in `Inter Variable`.
2. **Secret Hygiene (`FIGMA_TOKEN` & `.env.local`):**
   - Keep `.env.local` gitignored; add a pre-commit regex check blocking `figd_` tokens anywhere in tracked files.
   - Prefer **Figma MCP** (Cursor OAuth) for MCP workflows and short-lived read-only PATs for local editor imports.
   - Never expose `server/index.ts` beyond `127.0.0.1` (`loopbackOnly` stays mandatory in Tiers 1–3).
3. **Automated Muse Demo Brief Guardrail Gate (Before Any Batch Export):**
   - Run `validate()` + a deterministic copy linter on every locale before batch rendering:
     - **Terminology:** Flag `"pair"` / `"pairing"` (must say `"connect"` per brief p. 3 & p. 20); flag unauthorized `"encrypted"` / `"CVM"` claims.
     - **No Connector Brands / Third-Party IP:** Flag `"Gmail"`, `"Google Calendar"`, `"Instagram"`, `"Instacart"`, `"Plaid"`, `"Spotify"`, `"Expedia"`, `"OpenTable"`, `"QuickBooks"`, `"Canva"`, `"Apple Health"` in user-facing bubble/screen copy (use generic `"email"`, `"calendar"`, `"health app"`, etc.).
     - **No PII / Minors:** Warn on email addresses, phone numbers, real-looking URLs, or `@handles`.
     - **Visual & Layout Integrity:** Zero `bubble-offframe`, `bubble-unsafe`, `bubble-overlap`, `bubble-covers-character`, `phone-offframe`, `missing-asset`, or `locale-missing-text` warnings.
     - **Placeholder Lock:** Block final batch deliverables whenever `manifest.placeholders.any === true` unless `--allow-placeholders` is explicitly passed for internal WIP reviews.
4. **Review-Only Burn-In Safety:**
   - Keep `_REVIEW-reels.mp4` / `_REVIEW-tiktok.mp4` marked `deliverable: false` in `manifest.json` and automatically exclude `*_REVIEW-*.mp4` from any final delivery archive or upload script.

---

## 5. "Build Next" Menu

Pick whichever unlocks the team fastest this week:

1. **Option A — "Ready for Coworkers Monday" Pack (~half day):** Repo cleanup + proxy warmup/fallback fixes + `scripts/setup-mac.sh` + `scripts/doctor.ts` + double-clickable `Start Muse Studio.command` + `.musebundle.zip` packager, ready to push to Origin `meta-ai4p`.
2. **Option B — Muse Chat Tool MCP Server (`mcp/server.ts`) (~1–2 days):** Working stdio MCP with the full tool surface above (including `export_weave_beat_sheet`, `swap_plate` + `sync_reactions`, `validate_project` with brief guardrails, inline `snap_frames`, and `render_video`), `.cursor/mcp.json`, and optimistic revision sync with the open Spectrum 2 editor.
3. **Option C — Batch Variant Runner + 3 Launch Templates (~1 day):** Extract `parents-network`, `friends-space`, and `smb-space` templates + build `cli/batch.ts` with CSV/JSON ingestion, automated brief guardrail checks, and an HTML contact-sheet review gallery for scaling to 10–50+ videos.
