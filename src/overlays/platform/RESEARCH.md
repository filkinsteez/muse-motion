# Platform player UI over 9:16 video: research notes

Written 2026-12-05 for `src/overlays/platform/`. All numbers are canvas pixels on the 1080x1920 (9x16) frame.

## How this was researched, and its limits

- **No live verification.** The WebSearch and WebFetch tools were blocked by the team admin in this session, so no
  official page could be opened or re-checked. No official templates were found on this machine either.
- The official figures below come from my knowledge of the platforms' published guidance, current to roughly
  2024–2025. The layouts come from the apps' 2024–2025 player screens, rebuilt as generic shapes and revised on
  2026-12-05 from Eric's review (no Reels header, TikTok tab bar, slimmer rails, fitted captions). Late-2026 layouts may
  differ, so check them against the linked pages (see the checklist at the end) before relying on them for paid placements.
- No platform logos, wordmarks, icons, or screenshots were downloaded, traced, or shipped. The overlay uses simple
  vector glyphs and placeholder text (`muse`, `@muse`, "Original audio", "Placeholder caption…").

## Official guidance (last known, not re-verified)

| Platform | Source | What it says | As of |
| --- | --- | --- | --- |
| Instagram Reels (Meta) | Meta Ads Guide, Instagram Reels video placement: https://www.facebook.com/business/ads-guide/update/video/instagram-reels (also the Facebook Reels page under the same guide) | Keep text, logos, and key elements out of about the **top 14%** (Meta writes "250 pixels"), the **bottom 35%** ("670 pixels"), and **6% of each side** (≈ 65 px). These are ad figures: the bottom band also covers the CTA button, the "Sponsored" label, and an expanded caption. | Stable from Reels ads' 2022 launch through 2024–2025 in my knowledge. Medium-high confidence in 14% and 35%; medium confidence in the 6% sides. |
| TikTok | TikTok Ads Manager Help Center, safe zone / in-feed video ad specs: https://ads.tiktok.com/help/ (search "safe zone"); TikTok Creative Center Safe Zone tool: https://ads.tiktok.com/business/creativecenter/tools/safe-zone/pc/en | TikTok mostly publishes its safe zone as an overlay graphic and an upload-and-preview tool per placement, not as a text table. Third-party pixel figures for 1080x1920 disagree: roughly top 120–160, right 120–160, bottom 270–480 (higher when the ad CTA is counted), and left 40–64. | 2023–2025 in my knowledge. I couldn't confirm one official table, so this module's TikTok numbers come from the drawn layout, not a quoted figure. |
| YouTube Shorts (optional) | YouTube Help (Shorts) https://support.google.com/youtube and Google Ads Help (video ads in Shorts) https://support.google.com/google-ads | I don't know of an official pixel table. The numbers come from the drawn layout. | 2024–2025 layout. |

Meta's "14% (250 px)" is its own rounding (14% of 1920 is 269 px). This module uses 250, the published pixel figure.

## The layouts as drawn

Model: the viewer is the whole 9:16 frame, with the app UI anchored to its edges, as in the platforms' own safe-zone
templates. Element sizes come from a 393 pt wide phone (about 2.75 canvas px per pt). The boxes below are the
bounding boxes `PlatformOverlay` draws (`platformUi()` in `platforms.ts`, built from `layouts.ts`). They're exact for
the overlay and approximate (expect ±30 px) for the real apps.

| UI group | Instagram Reels | TikTok | YouTube Shorts |
| --- | --- | --- | --- |
| Top bar | None: the "Reels" title and camera only show on the first video of a session | Following (muted) / For You tabs with a short underline, thin search icon; no LIVE icon: x 300–1044, y 134–200, so **200 from the top** | Search + more icons only, top right: x 856–1052, y 130–206, so **206 from the top** (right side only) |
| Right action column | Thin-outline heart, comment, send (with counts), more, audio cover: x 948–1060, y 1320–1860, so **132 from the right**, starting 69% down | Avatar + follow badge, heart, comment, bookmark, share (with counts), audio disc: x 950–1062, y 958–1770, so **130 from the right**, starting 50% down | Like, dislike, comment, share, remix (with labels), audio cover: x 930–1058, y 1019–1886, so **150 from the right**, starting 53% down |
| Bottom caption block (username + follow pill, two caption lines with "… more", audio row) | x 40–780 (captions fitted to 740 px), y 1610–1866, so **310 from the bottom**; Follow pill outlined | x 36–796 (fitted to 760 px), y 1544–1758, so **376 from the bottom**, above the tab bar; no pill (follow is the avatar badge) | x 36–816 (fitted to 780 px), y 1576–1854, so **344 from the bottom**; solid Subscribe pill |
| Progress bar | y 1914–1920 (**6 px**, white) | y 1778–1782 (**4 px**, white), on top of the tab bar | y 1914–1920 (**6 px**, red) |
| Bottom nav | Optional: tab bar **140 px** over the bottom of the video (as on 9:16 screens); lifts the column, caption block, and progress bar by 140 | Always drawn: solid black tab bar, y 1784–1920 (**136 px**), with Home, Friends, the create pill, Inbox, Profile | Not drawn |
| Scrims | No top scrim; bottom from y 1420 (eased, up to 36%) | Top 0–230 (eased, up to 14%); bottom from 1420 to the tab bar (eased, up to 34%) | Top 0–300 (22%), bottom from 1280 (42%) |

Left text margins are 40 (Reels) and 36 (TikTok, Shorts). Captions are cut at a word boundary to their fitted
width, with "… more" kept at the end (`textFit.ts`, an Inter width estimate that runs slightly wide on purpose).

## Safe zones exported (`PLATFORM_SAFE_ZONES`)

Each zone follows one rule (tests in `platforms.test.ts` enforce it):

- Clear every drawn UI group by at least 16 px.
- Leave one spare 64 px row above the caption block for labels and chips such as "Paid partnership", location, a
  translated caption, or a template link.
- Never go below Meta's published Reels figures (top 250, sides 65).

| Zone | top | right | bottom | left |
| --- | --- | --- | --- | --- |
| `reels` | 250 | 150 | 390 | 65 |
| `tiktok` (tab bar included) | 220 | 150 | 460 | 60 |
| `shorts` | 230 | 170 | 430 | 60 |
| `unionSafeZone()` (all three) | 250 | 170 | 460 | 65 |
| `unionSafeZone(['reels', 'tiktok'])` | 250 | 150 | 460 | 65 |
| `formats.ts` 9x16 as of 2026-12-05, for comparison | 250 | 170 | 430 | 65 |

Two adjustments:

- **Reels with the tab bar drawn** (`bottomNav`): bottom +140, so 550 (`platformSafeZone('reels', { bottomNav: true })`).
- **Paid Reels placements:** Meta asks for bottom 670 (35%).

The zones are rectangles, so the right inset excludes the full height even though the action columns only start
around y 960–1320. A bubble in the upper right can sit outside a zone and still be nowhere near the UI.
`platformUiHits()` checks real overlaps instead.

## Device caveats

- Most current phones are taller than 9:16. Apps either letterbox 9:16 video or crop it to fill the screen. Cropping can
  hide about 40–50 px on each side, which is why the 60–65 px side margins matter even where no UI is drawn.
- When the player runs edge to edge, the status bar (clock, battery) can cover the top ~120–150 px.
- Caption blocks grow with long captions, translations, and ad CTAs. The spare row covers one extra line.

## Recommendation for `src/engine/formats.ts` (not changed here)

- **Keep one shared 9x16 safe area.** The same MP4 is posted to every platform, so layout and validation should use the
  union. Use per-platform zones only for review: the overlays, review MP4s, and the editor's safe outline while an
  overlay is selected.
- **`formats.ts` now uses `{ top: 250, right: 170, bottom: 430, left: 65 }`**, the earlier union. Since TikTok's tab
  bar is now drawn over the video, the union's bottom is **460**. At 430, content still clears every drawn caption
  block (TikTok's starts 54 px below the safe edge) but loses part of the spare row. Raise it to 460 to keep that row on
  TikTok.
- **Why the right side matters:** the action columns start 130–150 px from the right edge, so 150–170 is needed with a
  margin.
- **Alternative to a full-height right inset:** keep `right: 120` and add a lower-right exclusion covering the three
  columns plus 16 px: `{ x: 910, y: 920, width: 170, height: 1000 }`. This needs a new `FormatSpec` field and support in
  `validate` and `bubbleLayout`, which is a contract change.

## Verification checklist (when web access is available)

1. Meta Ads Guide, Instagram Reels (video): confirm the 14% / 35% / 6% wording and the pixel values. Update
   `PLATFORM_SAFE_ZONES.reels` and the "never below Meta" test if they changed.
2. TikTok Creative Center Safe Zone tool: upload `tiktok_f40_safe.png` from the capture script (or a clean still), then
   compare the action column's left edge (950 here), the caption block's top (1544 here), and the tab bar (136 px).
3. YouTube Shorts and current Reels: compare against a current-device screenshot. Use it as a reference only; don't
   commit it.
4. Edit `layouts.ts`, then run `npx vitest run src/overlays/platform`. The tests re-check every zone against the drawn UI.

## Tools

- `PlatformOverlay` (editor and render page), `PLATFORM_SAFE_ZONES`, `unionSafeZone()`, `platformUi()`, `platformUiHits()`.
- Review MP4s: `npm run render -- <project> --formats 9x16 --layers combined --review-overlay reels,tiktok [--still 40,215,395]`.
- Contact sheets and collision tables: `npx tsx src/overlays/platform/dev/capture.ts [--project …] [--frames …]`, which
  starts Vite on port 5209. For interactive use, open `dev/overlays-sheet.html` on your own Vite port, e.g.
  `npx vite --port 5209 --strictPort --bypass-lock`, then
  `http://127.0.0.1:5209/dev/overlays-sheet.html?safe=1&regions=1`.
