---
name: muse-vignette-polish
description: Reusable QA and visual polish workflow for Muse chat animation vignettes across 9:16 and 16:9. Use when auditing or polishing any `.muse.json` deliverable for Space payoff completeness, per-format phone framing, Apple-style 3D hero tilt on velocity cuts and close-ups, end-card tagline consistency, and zero bubble overlap/character-cover warnings.
---

# Muse Vignette Polish & Framing QA

Use this workflow to audit, visually direct, and verify any Muse vignette (`projects/*.muse.json`) across **9:16** (`1080×1920`) and **16:9** (`1920×1080`) plus all configured locales before final export.

Always operate inside the symlink repo root `/Users/ericfilkins/Developer/muse-chat-tool`.

## 1. Run the Automated Polish Audit

Run the reusable CLI audit across one or all deliverables:

```bash
npm run polish -- projects/*.muse.json
```

Use `--strict` to fail on any framing, payoff, 3D tilt, tagline, or bubble warning:

```bash
npm run polish -- projects/*.muse.json --strict
```

What `npm run polish` checks per project, format (`9x16`, `16x9`), and locale (`en-US`, `ja-JP`, `de-DE`):

1. **Payoff Space completeness:** `payoff-phone.durationFrames` (and optional `screen[0].buildStart`) covers the Space's full animation end frame (`familyHubEndFrame` = `56 f`, `invoicesEndFrame` = `46 f`, `skiWeekendEndFrame` = `74 f` @ 24 fps) plus readable hold.
2. **Per-format phone framing (`9x16` & `16x9`):**
   - Resting `request-phone` fits cleanly inside the canvas without clipping.
   - Punched-in `request-phone` (resolved via `punchIn.formats[format]` → base `punchIn`) keeps the typed prompt, `"On it!"` reply, and composer legible and centered without over-zooming `16x9`.
   - Close-up `payoff-phone` keeps the phone top bezel, Space header, and primary payoff card cleanly inside the viewport.
3. **3D visual interest (`webgl3d`):**
   - `request-phone` velocity cut (`punchIn`) carries confident non-zero 3D hero tilt (`yawDeg`, `pitchDeg`, `rollDeg`) so the cut lands dynamically with titanium rail highlights rather than flat `0°/0°/0°`.
   - Close-up `payoff-phone` carries a subtle studio hero angle (`device.turn.yawEndDeg` / `pitchEndDeg` / `rollEndDeg` + `holdFloatDeg > 0`).
4. **End-card tagline & scale consistency:**
   - Closing `end-card` matches canonical copy (`en-US`: `"Get more done together, with Muse."`, `ja-JP`: `"Museと、みんなで、もっとはかどる。"`, `de-DE`: `"Gemeinsam mehr erledigen – mit Muse."`) and includes the project's 2-avatar `mark.assets`.
   - `16x9` uses balanced `fontScales["16x9"]` (≤ `1.2`) so `1080p` widescreen cards aren't oversized by the `√(1920/1080)` base scale factor.
5. **Bubble layout & engine validation:** Runs Playwright-measured `bubbleBoxes` + `validate()` to confirm zero `bubble-overlap`, `bubble-offframe`, `bubble-unsafe`, `bubble-covers-character`, `missing-asset`, or `placeholder` issues.

## 2. Snap & Visually Inspect Key Frames (`9x16` + `16x9`)

Never trust numbers alone — always snap key beat moments in both formats and inspect them directly with the `Read` tool:

```bash
# Example key frames for a 439f vignette (131 + 168 + 68 + 72):
#   f12  = 3D entrance turn (mid-motion)
#   f28  = request-phone wide settled rest
#   f55  = post-velocity-cut tilted 3D punch-in (typing)
#   f115 = tilted punch-in with "On it!" reply
#   f260 = agents-scene with all 3 bubbles visible
#   f358 = payoff-phone settled Space payoff (near end of 68f beat)
#   f405 = end-card settled lockup
npm run snap -- --project projects/<id>.muse.json --format 9x16 --layer combined --locale en-US --frames 12,28,55,115,260,358,405 --out /tmp/polish-snap-9x16
npm run snap -- --project projects/<id>.muse.json --format 16x9 --layer combined --locale en-US --frames 12,28,55,115,260,358,405 --out /tmp/polish-snap-16x9
```

Inspect every tile for:
- **Entrance & Cut:** Crisp 3/4 titanium turn into rest, then unmistakable 3D hero tilt on the `Match` cut (`f35`) with readable chat copy and clean titanium rail sheen.
- **Widescreen 16:9 composition:** Full phone visible at rest (`height` ~`920`, `cy: 540`), controlled punch-in (`punchIn.formats["16x9"]` `scale` ~`1.55–1.65`, `focusY` ~`0.92`), Space payoff header + hero card cleanly framed inside `1920×1080`, and balanced `end-card` typography via `fontScales["16x9"]`.
- **Scene bubbles:** Zero overlap with character heads/hands in both `en-US` and localized plates (`ja-JP`).
- **Payoff Space:** All key Space state transitions complete with readable hold before the End Card cut.

## 3. Tune Project JSON & Re-Verify

Edit only the target `.muse.json` keys (`layout`, `punchIn`, `punchIn.formats`, `device.turn`, `payoff-phone.durationFrames`, `screen[0].buildStart`, `card.fontScales`, `locales.*.strings["card:end-card"]`), bump `revision` + `updatedAt`, and re-run:

```bash
npm run polish -- projects/*.muse.json --strict
```

Confirm `0 error(s), 0 warning(s)`, re-snap any tweaked frames to verify visually, then render final `9x16` + `16x9` MP4s (`npm run render -- ... --formats 9x16,16x9 --layers combined`), verify every output with `npx tsx server/render/dev/verify-export.ts`, and inspect final MP4 contact sheets.
