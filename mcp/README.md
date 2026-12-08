# Muse Studio MCP Server (`muse-studio`)

Drive the Muse chat animation tool directly from your **internal work agent (Remote Streamable HTTP MCP)** or **Cursor AI chat (local stdio MCP)** — clone templates, rewrite or localize dialogue with automatic reading-speed timing, adjust phone/scene beats, import media from URLs or Figma frames, run reaction-sync motion analysis, export exact **Weave Beat By Beat** sheets + Seedance prompts, capture quick visual preview frames, trigger async 1080p cloud renders, and jump straight into the hosted visual editor.

---

## Option A: Remote Streamable HTTP MCP (for coworkers & internal work agents — zero local setup)

Once deployed on Vercel (`npm run cloud:provision && npx vercel --prod`):

- **MCP Endpoint:** `https://<your-deployment>.vercel.app/api/mcp`
- **Transport:** Streamable HTTP (stateless, JSON/SSE compatible)
- **Authentication:**
  - `Authorization: Bearer <MUSE_MCP_AUTH_TOKEN>`
  - Optional `X-Muse-User: coworker@yourcompany.com` header for per-user project/render attribution

### Example internal agent / MCP client config

```json
{
  "mcpServers": {
    "muse-studio": {
      "url": "https://<your-deployment>.vercel.app/api/mcp",
      "headers": {
        "Authorization": "Bearer ${MUSE_MCP_AUTH_TOKEN}",
        "X-Muse-User": "${USER_EMAIL}"
      }
    }
  }
}
```

### Recommended internal agent workflow

1. Call `muse_list_projects` to inspect available read-only templates (`isTemplate: true`).
2. Call `muse_create_project({ name, fromId })` to clone a template before editing.
3. Call `muse_set_dialogue` / `muse_update_beat` / `muse_import_asset` (`sourceUrl` or `base64`) / `muse_import_figma`.
4. Call `muse_validate` and optionally `muse_preview_frames` (fast 1–5 frame still capture) to inspect framing before rendering video.
5. Call `muse_render` (returns immediately with `jobId` + `editorUrl`), then poll `muse_get_render_status({ jobId })` until `status === "done"` to deliver authenticated MP4 / ProRes download links.

---

## Option B: Local stdio setup (for developers on macOS/Linux)

1. **Clone the repo** and install dependencies:
   ```bash
   npm install
   npx playwright install chromium
   ```
2. *(Optional, for Figma imports)* Add a read-only Figma personal access token to `.env.local`:
   ```bash
   FIGMA_TOKEN=figd_...
   ```
3. **Open this repo in Cursor.** `.cursor/mcp.json` runs `npx tsx mcp/server.ts` over stdio.
4. *(Optional)* Run `npm run dev` to keep the visual editor live on `http://localhost:5173`.

---

## Tool catalog (14 tools)

| Tool | Purpose |
| --- | --- |
| `muse_list_projects` | List templates (`isTemplate: true`) and team projects (excludes version snapshots). |
| `muse_get_project` | Structured summary of beats (with timecodes), conversations, participants, assets, locales, warning counts, and `editorUrl` (`full: true` for raw JSON). |
| `muse_create_project` | Create a blank project or clone a template (`fromId`, e.g. `parents-school-pickup`, `work-partners-smb`, `close-friends-ski`, `hero-60s-parents-friends`). |
| `muse_set_dialogue` | Update conversation lines for base or locale overrides (`ja-JP`, `de-DE`, etc.), with optional `autoTime: true` and validation warnings. |
| `muse_update_beat` | Edit beat duration, label, enabled flag, **Phone** (`device`, per-format layout, `entrance`, `exit`, `punchIn`, `screen`/`screenUpdate`), **Scene** (`plate`, `plateTrimInFrame`, `speakerLabels`, `plateLayout`), or **Card** (`text`, `background`, `color`, `reveal`). |
| `muse_import_asset` | Import media from `sourceUrl` (HTTPS), `base64`/`dataUrl`, or local `filePath` (local mode), probe metadata, sample `edgeColor`, build H.264 preview proxy, and optionally assign to `assignToBeatId`. |
| `muse_import_figma` | Export a Figma frame URL at `@3x`, save to Private Vercel Blob (cloud) or `assets/figma/` (local), and optionally assign to a beat. |
| `muse_validate` | Run `validate()` for any format (`9x16`, `16x9`, `4x5`) and locale. |
| `muse_analyze_motion` | Run reaction-sync motion analysis on a scene beat's plate (cached in Neon `motion_cache` in cloud mode), returning onset proposals and optional `apply: "plate" \| "cues"`. |
| `muse_export_beat_sheet` | Export exact **Weave Beat By Beat** Markdown table + `muse-beat-sheet` v1 JSON + **Seedance 2.5 Beat Motion Prompt**. |
| `muse_render` | Render 1080p MP4s, transparent ProRes 4444 / PNG overlays, stills, and review overlays. Async via Vercel Sandbox + Workflow in cloud mode; returns `jobId` + `editorUrl`. |
| `muse_get_render_status` | Poll an async render job for phase, percentage progress, and authenticated download URLs for MP4, ProRes MOV, stills, and `manifest.json`. |
| `muse_preview_frames` | Fast 1–5 frame still capture (motion blur off) returning preview URLs and inline PNG images for quick visual verification. |
| `muse_open_editor` | Return a deep-linked hosted editor URL (`?project=...&format=...&locale=...&beat=...`) or local dev URL. |
