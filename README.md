# Muse Motion Studio

Data-driven visual editor, MCP server, and deterministic 1080p renderer for Muse social-video beats: **animated 3D/2D phone beats** (in-phone Muse chat typing, screen captures, and coded animated Shared Spaces) + **timed speech bubbles** over clean character plates, plus typographic end cards.

Dialogue, speaker styling, timing, per-format framing (`9x16`, `16x9`, `4x5`), and translations live in versioned `.muse.json` project files. The launch languages are UK English (`en-GB`), Brazilian Portuguese (`pt-BR`), Japanese (`ja-JP`), Latin American Spanish (`es-419`), and German (`de-DE`). US English is the original script.

- **Hosted Studio:** [muse-motion.vercel.app](https://muse-motion.vercel.app)
- **Shareable MCP Setup Guide:** [muse-motion.vercel.app/mcp](https://muse-motion.vercel.app/mcp)

---

## Quickstart

Requires **Node.js >= 20** (bundled `ffmpeg-static` and `ffprobe-static` are included; Homebrew `ffmpeg` is not required).

```bash
git clone https://github.com/filkinsteez/muse-motion.git
cd muse-motion
npm install
cp .env.example .env.local
npm run dev
```

- **Visual editor (Spectrum 2 + DialKit):** `http://localhost:5173`
- **Classic UI fallback:** `http://localhost:5173/?ui=classic` (also available in the top-left Project menu)
- **Local API server:** `http://127.0.0.1:8787` (`GET /api/health` -> `{"ok":true}`)

### Optional local setup

- **Local video & still renders (Playwright Chromium):**
  ```bash
  npx playwright install chromium
  ```
- **Figma import / re-sync (`.env.local`, gitignored):**
  Set `FIGMA_TOKEN=<personal access token with read-only file content scope>` in `.env.local`.
- **Optimistic AI VF font (proprietary, gitignored):**
  Place `OptimisticAIVF.ttf` at `assets/fonts/optimistic/OptimisticAIVF.ttf` for brand-accurate renders. On machines without it, typography automatically falls back to bundled `Inter Variable` (Latin) and `Noto Sans JP Variable` (CJK), and render manifests flag the fallback.

---

## Included Playable Demo

This repository ships with one ready-to-play demo project and all of its referenced source assets so you can clone, preview, edit, and render immediately:

| Project | Length (24 fps) | Structure | Locales |
| --- | --- | --- | --- |
| `projects/parents-school-pickup.muse.json` | 601 f (25.04 s) | Intro, phone request, Muse exchange, phone confirmation, tagline and wordmark | `en-US`, `en-GB`, `pt-BR`, `ja-JP`, `es-419`, `de-DE` |

Edits autosave to `projects/<id>.muse.json`, and point-in-time snapshots save under `projects/versions/<id>/` (gitignored).

Use **Project settings → Keep in Archive** to move a cut into the project menu’s **Archive** submenu. Clear it to restore the cut. Project links, filenames and CLI batch inputs stay valid.

---

## CLI Reference

### Localised videos and Drive delivery

With Studio running, use a project path or the `projects` directory for every top-level video. Each batch defaults to the five launch languages and each project's saved formats. Narrow a run with `--formats 16x9` or `--locales pt-BR,ja-JP`.

```bash
npm run localize -- projects
npm run localize -- projects --write
npm run videos -- projects --batch launch-v1 --dry-run
npm run videos -- projects --batch launch-v1 --drive-folder <folder-id-or-link>
```

The localiser matches English copy against `cli/videoScripts.ts` and `src/engine/screenCopy.ts`. Add new wording to the catalog or supply an authored project override. Preserve inline tokens such as `{{plate}}`, `{{plate2}}`, `{{wordmark}}` and `{{cycle}}`. The language picker previews the translated video, including the phone UI.

Each project, format and locale gets its own queue job. Repeating the same command resumes from `exports/batches/<batch>/batch.json`. Use a new batch name for revised inputs. Local Studio keeps project snapshots in the batch's `sources` folder. Pass that directory as the input to resume an earlier local cut after edits. With `--submit-only`, the command returns after queueing. Repeat without that flag to collect exports. Omitting `--drive-folder` keeps delivery local.

For hosted renders, set `MUSE_STUDIO_URL` and `MUSE_STUDIO_TOKEN` to the HTTPS Studio origin and an Agent API token. The hosted worker needs the current render bundle, assets and matching project revisions. After submission the hosted queue can render while the laptop is offline. Collection and Drive delivery run on the connected machine using the signed-in Meta CLI. Drive receives verified combined MP4s in one subfolder per language. A content hash in the filename lets retries reuse uploads. The laptop upload limit is 50 MiB per file.

### Render exports (`npm run render`)

Outputs 1080p @ 24 fps BT.709 H.264 MP4s, transparent straight-alpha ProRes 4444 MOVs, PNG sequences, stills, and `manifest.json` sidecars under `exports/<projectId>/<timestamp>/` (or `--out <dir>`):

```bash
# 9:16 + 16:9 combined MP4 and transparent ProRes 4444 / PNG overlays
npm run render -- projects/parents-school-pickup.muse.json \
  --formats 9x16,16x9 --layers phone,bubbles,combined --locales en-US

# All locales + Reels/TikTok REVIEW ONLY burn-ins (never final deliverables)
npm run render -- projects/parents-school-pickup.muse.json \
  --formats 9x16 --layers combined --locales all --review-overlay reels,tiktok
```

Useful flags: `--beats a,b`, `--frames start-end`, `--no-png`, `--no-prores`, `--no-mp4`, `--still f1,f2`, `--audio`, `--review-overlay reels,tiktok,shorts`, `--no-motion-blur`, `--shutter-samples 7`, `--shutter-angle 180`, `--show-placeholder-labels`, `--concurrency 4`, `--out <dir>`, `--url <http://127.0.0.1:port>`.

### Procedural score (local render)

```bash
npm run render -- projects/parents-school-pickup.muse.json --formats 16x9 --layers combined --locales en-US --score
```

`--score` synthesizes music and subtle message and transition accents from the project timeline. Each combined MP4 gets a matching 48 kHz, 24-bit stereo WAV. The manifest records the project seed, tempo, cue frames, and measured loudness. The same project keeps its theme across formats and languages. A `--frames` export takes the corresponding slice of the full mix. Add `--audio` to include scene plate audio in the mix.

### Quick stills (`npm run snap`)

Captures individual frames (or fractional sub-frames like `128.75`) through the exact `render.html` export pipeline:

```bash
npm run snap -- --project projects/parents-school-pickup.muse.json \
  --format 9x16,16x9 --layer combined --locale en-US \
  --frames 10,82,180,320,410 --out /tmp/snap
```

### Reaction sync (`npm run sync`)

Analyzes character motion inside `characterZones` and proposes cue snaps or `plateTrimInFrame` offsets so bubbles land right before character reactions:

```bash
npm run sync -- projects/parents-school-pickup.muse.json                  # dry run + ASCII motion chart
npm run sync -- projects/parents-school-pickup.muse.json --mode both --apply
```

### Vignette polish audit (`npm run polish`)

```bash
npm run polish -- projects/parents-school-pickup.muse.json --strict
```

### Tests & typecheck

```bash
npm run typecheck         # TypeScript strict check across src, server, cli, scripts, dev, mcp
npm test                  # Unit & DOM test suite (Vitest)
npm run build             # Production Vite client bundle
MUSE_SMOKE=1 npm test     # Full suite incl. Playwright + FFmpeg render, preview sync, & CSS/pixel parity
```

---

## MCP Server (`muse-studio`)

Drive Muse Motion Studio directly from AI agents or Cursor chat — clone templates, edit or localize dialogue with automatic reading-speed timing, update beats, import media/Figma frames, run motion sync, export Weave beat sheets, capture preview stills, and trigger 1080p renders.

- **Remote Streamable HTTP MCP (zero local setup):** see **[muse-motion.vercel.app/mcp](https://muse-motion.vercel.app/mcp)**
- **Local stdio MCP (`npm run mcp`):** pre-configured in `.cursor/mcp.json` — see **[`mcp/README.md`](mcp/README.md)** for full tool catalog and setup instructions.

---

## Swapping Plates, Screens & Translations

Originals stay untouched on disk; uploaded files copy into `assets/<kind>/` with SHA-256 deduplication and H.264 preview proxies in `cache/proxies/`.

- **Import media or Figma frames:** Drop video/image files onto the **Assets** panel (collapsible to a single-icon rail via `⌘B`) or paste a Figma node URL into the Figma import field.
- **Swap a scene plate:** Select a Scene beat and drag a video/image tile onto the **Plate** slot (or click it to pick). Existing dialogue cues and per-format layouts stay intact.
- **Adjust Phone beats & cues:** Click a Phone beat for **Clip** (3D finish, screen stack, framing) and **Script** tabs; click a timeline message cue for **Message Inspector** (`Typing`, `Variation`, `Send pause`), the `In` pill for **Entrance Inspector**, or the `Match`/`Cut` pill for **Punch-in Inspector** (`Cut | Match | Zoom`).
- **Localize without touching base cues:** Switch the language dropdown in the top bar (or manage locales in **Project settings**) to edit per-locale copy and timing overrides while keeping `defaultLocale` intact.

### Weave & Figma Handoff Docs (`handoff/`)

- `handoff/Muse Network Weavy Skill.md` — Core Weave production skill for generating clean Muse character plates.
- `handoff/Muse Network Beat By Beat Weavy Skill.md` — Beat-by-beat timing table, `muse-beat-sheet` v1 JSON spec, and Seedance 2.5 prompt template.
- `handoff/figma-ui-build-system-prompt.md` — Design system & layout reference prompt for building matching Muse UI screens in Figma.
