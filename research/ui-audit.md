# Editor UI audit: cut and clean-up list

Snapshot of `http://localhost:5173`, Dec 5 2026, 10:14–10:20. Viewport 1512×945 (MacBook Pro 14" default), project
"Parents: school pickup". Read-only: headless Chromium with every non-GET request aborted (0 were attempted).
The Editor worker was mid-migration while this was taken: `TopBar`, `ProjectPicker`, `ExportPanel` and `RightPanel` were
already on shadcn; `StageToolbar`, `Timeline`, `Transport`, `AssetsPanel`, the inspectors and `DialoguePanel` were not.

Yardstick, Eric's workflow: **open project → pick beat → write and time dialogue → swap plate / phone screens (drop a file
or paste a Figma link) → preview 9:16 / 16:9 / 4:5 → export.** Anything that doesn't serve one of those steps is cut,
automated, or hidden behind "Advanced".

## The short version

- **The preview is 13% of the screen.** The 9:16 frame renders at about 322×570 px in a 1512×945 window. The side panels
  take 700 px (46%) of the width, and 334 px of the height goes to the top bar, stage toolbar, transport and timeline.
  9:16 is limited by height, so cutting those bars matters more than narrowing the panels.
- **Most visible controls are engineering parameters**: easing curves, rest-position pixels, plate offsets, zone
  coordinates, cps reading speeds, "screen clock", "cue offset", file paths, revision numbers, font-load status, warning
  codes. Each has a working default in `src/engine/defaults.ts`, so the controls can go.
- **Everything is duplicated somewhere**: Export (left tab and top-bar popover), beat enable (block eye icon and inspector
  checkbox), beat reorder (drag and ←/→ buttons), timing (timeline drag and 4 numeric inputs per line), warnings (tab and
  ruler diamonds).
- **Swapping media takes three places**: import in the left panel, then pick from a dropdown in the inspector, with a
  "kind" chosen up front. Swapping should happen where the media is used: drop a file onto the Plate or Screen slot (or
  onto the stage), or paste a Figma link.

---

## P0: remove or fix now

1. **`stage/StageToolbar.tsx`: delete the BG / Phone / Bubbles layer toggles** and the ⌥-click solo (`LAYERS`, `toggleLayer`).
   Remove `layers` from `store.ts` and pass all-on to the `Stage.tsx` frame context. *(Editor: in progress.)*
2. **`panels/AssetsPanel.tsx`: delete "Import as: Auto (by file type)"** (`importKind` state and the `Select`). The kind
   comes from the file type and from where it was dropped (Plate slot means plate, Screen slot means screen, Avatar slot
   means avatar). *(Editor: in progress.)*
3. **`panels/LeftPanel.tsx`: delete the Export and Warnings tabs.** Export already lives in the `TopBar` popover. Warnings
   move to a top-bar chip (item 13). The left panel becomes the media bin only (`LeftTab` collapses to one value, so drop
   the `Tabs` entirely).
4. **`panels/ExportPanel.tsx`: replace the Layers and Files chip rows with one switch, "Transparent layers for editing".**
   Off renders the combined MP4. On also renders Phone and Bubbles as ProRes 4444 with alpha. The current default renders
   3 layers × MP4 + ProRes + PNG sequence (`layers: ['phone','bubbles','combined']`, `outputs: ['mp4','prores','png']`),
   a heavy job for a social MP4. Move PNG sequence, Still, Range and Plate audio under "Advanced". Rename "Locales" to
   "Language" and hide the row when there's only one language.
5. **`stage/StageToolbar.tsx`: delete the Zones / Boxes / Screen overlay toggles and the Fit / 50% / 100% segmented
   control.** Show each guide in context instead: zones while editing zones, bubble boxes while a line is selected or
   being dragged, the phone rest box while a phone beat is selected. Keep one guides toggle ("Safe"). Replace the zoom
   segmented control with a small `Fit ▾` menu. At 1512 px the toolbar already overflows and clips the zoom control at
   "Fit" (`z-stage-toolbar-clip.png`).
6. **`stage/Overlays.tsx`: drop the "SAFE AREA · 9x16" and "CHARACTER ZONE n" SVG text labels.** With a 3 px black
   stroke they render as blobby outlined text over the frame (`z-safe-area-label.png`), and six zone labels pile on top of
   each other (`12-overlays-all-on.png`). Keep the dashed lines; put the name in a hover tooltip.
7. **`transport/Transport.tsx`: cut the transport down to prev beat · Play · next beat · `00:07:11 / 00:17:00` · Loop.**
   Delete the "frame" label and number input, "/ 408", "24 fps", the ±10-frame and ±1-frame buttons (arrow keys already
   do this), and the beat readout. At the default width "/ 408" and "24 fps" wrap onto two lines and the beat readout
   truncates (`z-transport-wrap.png`). Clicking the timecode should let you type a time or a frame.
8. **`inspector/ProjectInspector.tsx`: the "Shortcuts → Keyboard shortcuts" button is dead.** `App.tsx` force-closes the
   `'shortcuts'` modal, and the `?` key in `shortcuts.ts` hits the same dead end. Delete both.
9. **`inspector/RightPanel.tsx` + `panels/AssetInspector.tsx`: delete the conditional "Asset" tab.** `AssetInspector` is a
   stub that only prints the asset's name, and nothing in the UI sets `view.assetId`. Asset actions belong in the asset's
   right-click menu, not a fifth tab.
10. **`dialogue/DialoguePanel.tsx` `LineRow`: the row toolbar overflows.** Speaker, Typing, seek, up, down, duplicate and
    delete don't fit in the 400 px panel, so the delete icon is clipped (`z-dialogue-row-clip.png`). Cut each line to
    **Speaker · Text · In · Out** plus a delete × on hover. Merge the 4 time inputs (In f, In s, Out f, Out s) into 2
    fields in seconds that also accept "55f". Delete the Variant segmented control, the Speakers checkboxes and the
    "Shown in …" line; derive speakers and variant from the lines. Show "on screen / needs" only when a line is too brief.
11. **`inspector/PhoneInspector.tsx`: default view shows only Name, Duration and Screens.** Move Device, Contact shadow,
    Entrance (From / Start / Duration / Easing), Exit, Rest position X/Y/Height, "Screen clock = settle" and Background
    under "Advanced". Each Screen is a drop slot: thumbnail, drop a file or paste a Figma link, "cuts in at", ×. Delete
    "Placeholder" from "Add screen", and delete the screen ↑/↓ buttons (screens sort by cut time).
12. **`inspector/SceneInspector.tsx`: default view shows Name, Duration, a Plate slot (thumbnail, drop to replace, Trim
    in) and the dialogue lines inline.** Move Plate fit (Mode / Scale / Offset X / Offset Y / Fill / Edge), Cue offset,
    Speaker labels and Character zones under "Advanced". Delete the X/Y/W/H number rows for zones (zones are dragged on
    stage) and the "Edit dialogue" button (once the dialogue is inline).
13. **`panels/WarningsPanel.tsx`: replace the tab with a `⚠ 2` chip in `TopBar` that opens a popover.** Delete the
    "Fonts: ● Optimistic AI VF …" status line (report only fonts that fail to load), the monospace codes (`line-too-brief`,
    `placeholder`), and the Info group (5 placeholder notices that repeat the labels already on the preview). Keep the
    ruler diamonds.
14. **`panels/AssetsPanel.tsx` asset rows and the Figma import section.** Each row stacks 4 icon buttons, and the
    placeholder toggle shows a ⚠ icon on every approved asset, which reads as an error. Keep Re-sync (Figma assets only).
    Move Reveal in Finder, Mark placeholder and Remove to a right-click menu, and the dimensions / fps / duration / audio
    line to a tooltip. In the Figma section, delete the "NO TOKEN" badge, the scale select (AUTOMATE: 3×) and the
    always-visible `FIGMA_TOKEN` paragraph; show the token help only when an import fails. Delete the drop zone's
    "Copied into assets/, probed, and proxied" line.
15. **`timeline/Timeline.tsx` header and blocks.** Delete the "TIMELINE" label, the selected-beat name echo, the ←/→ move
    buttons (drag to reorder already works), the "⌘-scroll to zoom" text and the zoom ± buttons (keep Fit). Merge
    "+ Phone / + Scene / + Card" into one "+ Beat ▾" menu. Delete the eye toggle on every beat block (the inspector
    checkbox duplicates it); move enable, duplicate and delete to a right-click menu with ⌫ and ⌘D shortcuts.

## P1: next

- **Layout: make the stage dominate** (see the target layout below). A 9:16 preview is limited by height, so the win
  comes from vertical chrome. Today that's 334 px: top bar 40, stage toolbar 40, transport 44, timeline 210. The target
  is about 266 px: top bar 40, one 36 px bar that holds both the transport and the timeline header, and a 190 px
  timeline. That takes the 9:16 frame from about 322×570 to about 370×655 (+32% area). A 16:9 preview is limited by
  width, so the side panels matter there: left media bin 240 px, collapsible (⌘B) and collapsed by default once
  drop-to-slot works; right inspector 360 px. That takes 16:9 from 772×434 to about 888×500 with the bin open, or about
  1128×634 with it collapsed. Delete the stage toolbar row: format and language move to the center of the top bar;
  guides and zoom float in a corner of the stage. Cut the stage padding from 20 to 12 px.
- **One inspector, no tabs.** Beat / Dialogue / Cast / Project become a single context inspector for the selected beat.
  Scene and thread beats show their dialogue table inline. Cast becomes a speakers strip in the dialogue header (name,
  label above the bubble, avatar; colors and anchors under Advanced). Project becomes a "Project settings…" dialog in the
  project menu.
- **Drop to replace, everywhere.** Dropping a file on the stage or on a slot replaces the selected beat's plate or screen.
  ⌘V with a figma.com link imports the frame and assigns it to the selected screen slot.
- **Direct manipulation instead of numbers.** Drag a beat's right edge to set its duration (the timeline has no beat
  trim handle today). Drag the plate on stage to reframe it, drag the phone to move its rest position, and drag bubbles
  to pin them, all without first switching on an overlay toggle.
- **Bug: blank first frame.** Opening a project lands on frame 0, which is an empty white frame because the phone hasn't
  entered yet (`02-main-initial-9x16.png`). Open on a poster frame instead, e.g. the first beat's settle frame.
- **Bug: disabled beats.** Selecting a disabled beat shows its inspector while the stage and transport keep showing the
  End card (`09-beat-disabled-thread-phone.png`). Disabled alternates also take full width; here one fills about a third
  of the timeline. Collapse disabled beats to a ~24 px stub, and preview a disabled beat on its own when it's selected.
- **Project picker and project menu list test fixtures** (`editor-test`, `editor-undo-e2e-test`,
  `zz Editor redesign test`) next to the real project. Tests should write to `projects/dev/` or clean up after themselves.
  Separately, `dev.scene-tune` is also named "Parents: school pickup".
- **`ProjectInspector`.** Delete the File path and revision ("r6"). Delete the per-project Formats checkboxes and "Make
  primary": every format is always available, the export picks which ones to render, and the editor opens on the last-used
  format (this also deletes the toolbar's "not exported" label). Move Frame rate, Reading speed and Notes under Advanced.
- **Seconds first.** Duration, In/Out, Trim in and "at" should display in seconds, with frames accepted as input.
  Today they're frames-first with seconds as a suffix.
- **Language labels.** Show "English / 日本語 / Deutsch" instead of `en-US (base)` / `ja-JP`; hide the picker when the
  project has one language. Shorten the locale banner to "Editing Japanese. Changes apply to Japanese only."
- **Versions.** Merge "Save version" into the Versions dialog and take a snapshot automatically on every render. Rename
  "r6" to "Version 6".

## P2: polish

- **Consistency.** Two control systems sit side by side: the old `ui/controls` (26 px controls, inline `C.*` colors,
  custom `icons.tsx`) and shadcn (28 px, tokens, lucide). Finish the migration so heights, radii and icons match. Every
  panel uses uppercase collapsible section headers; with the cuts above, most panels need none.
- **Always-on help text.** There are at least 15 permanent hint paragraphs (`<Hint>` and `hint=` in the Phone, Project,
  Cast and Assets panels, plus the Scene inspector before its current edit). Make them tooltips, or delete them once
  their control moves under Advanced.
- **Truncated labels.** The 92 px label column cuts off "Contact shad…"; the Advanced section can use full-width labels.
- **Timeline phone markers.** Delete `BeatMarkers`' entrance and exit bars and the screen-clock tick (4 px, unreadable);
  keep the screen-cut ticks.
- **Warning copy.** "Thread row 'Check who…' (Maya) is on screen for 3.0 s (72 f) from 1.0 s; it needs 5.5 s (133 f) to
  read on mute (en-US). Lengthen the beat…" should read "Maya's line needs 5.5 s, gets 3.0 s." plus a "Lengthen beat"
  action.
- **Paste script dialog.** Cut the help to one line ("One bubble per line: `Name: text`"). With no rows, "Replace with
  0 lines" should look disabled.
- **Undo / redo buttons in `TopBar`.** Optional removal: ⌘Z / ⇧⌘Z work everywhere, and pro tools don't spend top-bar
  space on them.
- **Empty states.** The Assets empty state should say "Drop a plate video or phone screens here, or paste a Figma link."
  The Warnings empty state should say "All clear." The no-conversation state shows two buttons (Agent ↔ agent /
  Agent ↔ user); make it one "New dialogue".

---

## Per-control verdicts

KEEP / REMOVE / AUTOMATE (sensible default, no control) / MERGE / ADV (move to Advanced) / RENAME.

### Top bar (`project/TopBar.tsx`, `project/ProjectPicker.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Logo | KEEP | Harmless identity. |
| Project name ▾ (switch project) | KEEP | Step 1. Filter out test projects. |
| New project…, Duplicate… | KEEP | Variants of a video start as copies. |
| Save version | MERGE → Versions dialog + AUTOMATE on render | Two menu items for one concept. |
| Versions… | KEEP | Restore is real safety. Rename "r6" to "Version 6". |
| Save indicator (✓ icon) | KEEP | Quiet; text only on failure. |
| Undo / Redo buttons | REMOVE (P2) | ⌘Z / ⇧⌘Z. |
| Export (popover) | KEEP | The single export entry point. |
| — new: format switch, language, ⚠ chip | ADD | Moved from the stage toolbar and the Warnings tab. |

### Stage toolbar (`stage/StageToolbar.tsx`): delete the row

| Control | Verdict | Reason |
| --- | --- | --- |
| 9:16 / 16:9 / 4:5 | KEEP, move to top bar | Step 5. |
| "not exported" label | REMOVE | Goes away with the per-project format enabling. |
| Locale select `en-US (base)` | RENAME "Language", move to top bar | Plain words; hide with one language. |
| BG / Phone / Bubbles (+ ⌥ solo) | REMOVE | Eric: superfluous. |
| Safe | KEEP as the one "Guides" toggle | Social safe zones matter. |
| Zones | AUTOMATE | Show while editing zones in a scene beat. |
| Boxes | AUTOMATE | Show while a line is selected or dragged. |
| Screen | AUTOMATE | Show while a phone beat is selected. |
| Fit / 50% / 100% | MERGE → `Fit ▾` in a stage corner | Currently clipped; rarely changed. |

### Stage (`stage/Stage.tsx`, `stage/Overlays.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Preview | KEEP, make it dominate (≈ 912 px wide; 9:16 ≈ 370×655) | It's the product. |
| Overlay text labels (SAFE AREA, CHARACTER ZONE n) | REMOVE → tooltip | Render as glitchy outlined text and collide. |
| Drag bubble to pin / drag phone / drag zones | KEEP, no toggle needed | Direct manipulation beats number fields. |
| Selected-bubble name chip ("Nomos") | KEEP | Clear selection feedback. |
| Drop file on stage | ADD (P1) | Replace the selected beat's plate or screen. |

### Transport (`transport/Transport.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Beat start / Beat end | KEEP as prev / next beat | Fast beat hopping. |
| ±10 frames, ±1 frame buttons | REMOVE | ←/→ and ⇧←/⇧→ already do this. |
| Play / Pause | KEEP | — |
| Timecode | KEEP, add "/ total"; click to type | One readout instead of three. |
| "frame" + number input, "/ 408", "24 fps" | REMOVE (MERGE into timecode) | Wraps; fps belongs in settings. |
| Beat-under-playhead readout | REMOVE | The timeline shows it; it truncates. |
| Loop beat | KEEP, icon toggle with tooltip "Loop beat (L)" | Useful when timing a beat. |

### Timeline (`timeline/Timeline.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| "TIMELINE" label | REMOVE | Self-evident. |
| + Phone / + Scene / + Card | MERGE → "+ Beat ▾" | One button. |
| Selected-beat name echo | REMOVE | The block is highlighted. |
| Move earlier / later ←/→ | REMOVE | Drag to reorder exists. |
| Duplicate / Delete beat | MOVE → right-click menu, ⌘D / ⌫ | Not needed on screen all the time. |
| "⌘-scroll to zoom" text | REMOVE → tooltip on Fit | Chrome noise. |
| Zoom out / zoom in | REMOVE | ⌘-scroll and pinch. |
| Fit | KEEP | — |
| Ruler + scrub | KEEP | — |
| Warning diamonds on the ruler | KEEP, slightly bigger | The best place for warnings. |
| Beat blocks (select, seek, drag-reorder, double-click) | KEEP | Step 2. |
| Beat right-edge drag to set duration | ADD (P1) | Missing; duration is only editable as a number. |
| Eye (enable / disable) on each block | REMOVE → right-click menu | Duplicates the inspector checkbox; clutters every block. |
| Disabled beats at full width | FIX → ~24 px stub | Alternates waste a third of the timeline. |
| Phone markers (entrance / exit bars, clock tick) | REMOVE | 4 px, unreadable. Keep the screen-cut ticks. |
| Cue bars (move, retime edges, click to seek) | KEEP | Step 3: the core timing UI. |
| Locale timing dot ● on cues | KEEP | Needed when localizing. |
| Playhead | KEEP | — |

### Left panel / Assets (`panels/LeftPanel.tsx`, `panels/AssetsPanel.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Tabs Assets / Warnings / Export | REMOVE tabs | Export duplicated; Warnings goes to a chip. |
| "IMPORT" section header | REMOVE | — |
| Drop zone + browse | KEEP | Step 4. |
| "Copied into assets/, probed, and proxied…" | REMOVE | Implementation detail. |
| Import as: Auto (by file type) | REMOVE | Eric: "WHY". The file type decides. |
| Upload progress rows | KEEP | — |
| "IMPORT FROM FIGMA" header + token badge (NO TOKEN / token set) | REMOVE | Error only on failure. |
| Figma URL field | KEEP → "Paste a Figma link" | Step 4. Enter imports; ⌘V anywhere (P1). |
| Figma scale 1× / 2× / 3× / 4× | AUTOMATE (3×) | Nobody should choose this per import. |
| Import button | KEEP (or Enter) | — |
| FIGMA_TOKEN help paragraph | REMOVE → show on failure | Permanent setup text. |
| Group headers Video / Images / Avatars / Devices / Audio + counts | KEEP, lighter | Fine as small labels or a filter. |
| Thumbnail | KEEP | — |
| Inline label input | KEEP (rename on double-click) | Always-on inputs look editable-noisy. |
| Placeholder / Figma vN badges | KEEP | The Figma badge signals re-sync. |
| Meta line (3852×2152 · 24 fps · 10.04s · audio) | MOVE → tooltip | — |
| "Used in …" / "Unused" | KEEP, short | Useful when replacing. |
| Re-sync from Figma | KEEP | The Figma-update loop. |
| Reveal in Finder | MOVE → right-click menu | Occasional. |
| Mark placeholder / approved (⚠ / ✓ icon) | MOVE → right-click menu (ADV) | The ⚠ icon on approved assets reads as an error. |
| Remove from project | MOVE → right-click menu | — |
| "No assets yet." | RENAME | "Drop a plate video or phone screens here, or paste a Figma link." |

### Warnings (`panels/WarningsPanel.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| "Checking 9×16 · en-US. Click a warning…" | REMOVE | — |
| Fonts: ● Optimistic AI VF ● Inter Variable ● Noto Sans JP | REMOVE (warn only on failure) | Dev diagnostics. |
| Validator-failed box | KEEP | Rare, real error. |
| Errors / Warnings groups | KEEP, in a popover from the ⚠ chip | — |
| Info group (placeholder notices) | ADV / collapse | Duplicates the on-preview labels. |
| Warning code (`line-too-brief`) | REMOVE | Dev-facing. |
| Beat name + timecode, click to jump | KEEP | — |
| "No warnings for this format and locale." | RENAME "All clear" | — |

### Export (`panels/ExportPanel.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Formats chips | KEEP | Default: the current preview format; remember the last choice. |
| Layers Phone / Bubbles / Combined | MERGE → "Transparent layers for editing" switch | One decision, not three. |
| Locales chips | RENAME "Language"; hide with one language | — |
| Files MP4 / ProRes / PNG / Still | AUTOMATE (MP4 always; ProRes when layers are on) | PNG sequence goes to ADV; Still becomes ADV "Save current frame". |
| Range Sequence / current beat | ADV | Occasional. |
| More → Plate audio in the MP4 | ADV (default off) | Already hidden; keep it there. |
| Render | KEEP; label it with the output count ("Render 2 videos") | Sets expectations. |
| Job rows (progress, cancel, show in Finder, error) | KEEP; simplify the label | Use "9:16 · English" rather than layer lists. |
| Export tab in the left panel | REMOVE | Duplicate. |

### Right panel tabs (`inspector/RightPanel.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Beat | KEEP as the only inspector | Context follows the selection. |
| Dialogue | MERGE into the Beat inspector (inline table) | No tab hop between plate and lines. |
| Cast | MERGE → speakers strip + "Edit speakers" popover | Set once per project. |
| Project | MOVE → "Project settings…" dialog | Set once. |
| Asset (conditional) + `AssetInspector` stub | REMOVE | Stub; unreachable. |

### Beat inspector, all types (`inspector/BeatInspector.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Header icon + name | KEEP | — |
| "Scene beat 2 of 5 · frames 96–263" | REMOVE (show "Scene · 7.0 s") | Frame ranges are dev info. |
| "BEAT" section header | REMOVE | — |
| Label | RENAME "Name" | — |
| Duration (frames + s suffix) | KEEP, seconds first; plus edge-drag | — |
| Enabled checkbox | MOVE → right-click menu; header shows "Disabled · Enable" | Only for alternates. |

### Phone beat (`inspector/PhoneInspector.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Device select ("Placeholder device (labeled)") + hint | AUTOMATE (one project device) → ADV | Not a per-beat choice. |
| Contact shadow | ADV | Rare; its label truncates. |
| Entrance From / Start / Duration / Easing + "settles at 20f" | ADV (one "Entrance: Slide up / None" preset at most) | House motion is a default. |
| Exit toggle + fields | ADV (same preset) | — |
| Rest position X / Y / Height + Reset + custom badge + hint | ADV; drag the phone on stage | Per-format defaults exist. |
| Screen clock + "= settle" + hint | AUTOMATE (= settle) → ADV | Jargon; the default is already right. |
| Screen cards: kind icon, "at" (cut time), × | KEEP | Step 4. |
| Screen ↑ / ↓ | REMOVE | Sort by cut time. |
| Image / Video asset picker | KEEP as a drop slot (thumbnail, drop, paste a Figma link) | Swap in place. |
| Image fit Cover / Contain / Top | ADV | Figma screens are exact-size. |
| Video trim in | KEEP (seconds) | Real need for screen recordings. |
| Thread conversation picker | KEEP | Which dialogue the phone shows. |
| Thread cue offset | ADV | Retiming happens in the timeline. |
| Thread title | KEEP (secondary) | Visible text on the screen. |
| Placeholder title / body | ADV | Dev scaffold. |
| Add screen: Image / Video / Thread / Placeholder | MERGE → "+ Screen" (drop or paste; menu: Thread) | One entry point. |
| "Each screen state hard-cuts…" hint | REMOVE | — |
| Background (None / Color / Image / Video, fit, hint) | ADV | Rarely changed. |

### Scene beat (`inspector/SceneInspector.tsx`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Plate picker | KEEP as a drop slot | Step 4. |
| Plate meta (3852×2152 · 24 fps · 10.04s) | MOVE → tooltip; keep the fps-mismatch warning | — |
| Trim in | KEEP (seconds) | Choosing the plate in-point is real work. |
| Plate fit Mode / Scale / Offset X / Offset Y / Fill / Edge / Reset + hint | ADV; drag on stage; keep "Reset fit" | Per-format defaults exist. |
| Conversation picker | KEEP, label "Dialogue" | — |
| Cue offset | ADV | Drag the cues in the timeline. |
| Speaker labels checkbox | ADV (project-level style) | Set once. |
| Edit dialogue button | REMOVE (dialogue inline) | — |
| Character zones: count, Show, X/Y/W/H rows, Add zone, hint | ADV; edit by dragging on stage | Numeric rectangles aren't a motion designer's tool. |

### Card beat (`BeatInspector.tsx` `CardInspector`)

| Control | Verdict | Reason |
| --- | --- | --- |
| Text | KEEP | — |
| Background / Text color | KEEP (one row) | Brand cards vary. |
| Fade in | ADV | A default (0 or 6f) is fine. |

### Dialogue (`dialogue/DialoguePanel.tsx`)

Minimal table: **Speaker · Line · In · Out** (blank Out = "until beat end"), with delete × on hover. Typing and
Timestamp appear only for phone-thread dialogue; language badges only in a non-base language.

| Control | Verdict | Reason |
| --- | --- | --- |
| Conversation select ("Thursday pickup · agent-agent · 3 lines") | KEEP, label "Thursday pickup" only | Strip the jargon. |
| New / delete conversation | MOVE into the select's menu | — |
| Title input | MERGE (rename from the menu) | — |
| Variant Agent ↔ agent / Agent ↔ user | AUTOMATE (a user speaks → agent-user) | — |
| Speakers checkboxes + (A)/(B) | AUTOMATE from the lines | — |
| "Shown in … (bubbles) · … (phone thread, +24f, disabled)" | REMOVE → tooltip | — |
| Locale banner | KEEP, shorten | — |
| Add line / Paste script / Auto-time | KEEP | Step 3. |
| "3 lines" | REMOVE | — |
| Row number | KEEP (small) | — |
| Speaker select "Jollybot · Your Muse" | KEEP, name + color dot only | — |
| Typing | ADV / phone-thread only | — |
| Seek (target) | REMOVE; selecting a row seeks to its In while paused | — |
| ↑ / ↓ | REMOVE → drag handle | — |
| Duplicate | MOVE → right-click menu | — |
| Delete | KEEP (hover ×) | Currently clipped. |
| Text | KEEP | — |
| In: frames + seconds | MERGE → one field (s, accepts "55f") | 2 inputs for 1 value. |
| Out: frames + seconds + × + "end" | MERGE → one field; empty = "end" | — |
| Timestamp ("time, e.g. 8:40am") | Phone-thread only | Display-only in the phone thread. |
| "on screen 6.8s · needs 2.9s" | AUTOMATE: show only when too brief | — |
| Badges: `ja-JP timing`, untranslated, pinned 9x16 × | KEEP | Needed state. |
| Clear override | RENAME "Reset to English" | — |
| Base text reference (non-base language) | KEEP | Translation context. |

### Cast (`inspector/CastInspector.tsx`), folded into the dialogue speakers strip

| Control | Verdict | Reason |
| --- | --- | --- |
| "3 participants" + Muse / User buttons | MERGE → "+ Speaker" | — |
| Display name | KEEP | Shows in thread bubbles. |
| Owner label | RENAME "Label above bubble" | Plain words. |
| Kind Muse (agent) / User | AUTOMATE (set at creation) | — |
| Own Muse ★ | ADV | — |
| Avatar | KEEP (drop slot) | — |
| Bubble fill / text / label colors | ADV | Brand defaults. |
| Bubble anchor X / Y / Align / Max width + Reset + hint | ADV; drag bubbles on stage | Numbers for a spatial task. |
| Remove | MOVE → right-click menu | — |

### Project settings (`inspector/ProjectInspector.tsx`) → dialog

| Control | Verdict | Reason |
| --- | --- | --- |
| Name | KEEP | — |
| File path + "r6" | REMOVE | Dev info. |
| Frame rate 24 / 25 / 30 / 60 | ADV | Set once. |
| Notes | ADV | Optional. |
| Formats checkboxes + Make primary + hint | REMOVE | All formats always on; export chooses. |
| Locales list / add / remove / counts / hint | KEEP, RENAME "Languages", show names | Feeds Export → Language. |
| Reading speed Latin / CJK / Minimum / Lead / Defaults + hint | ADV | Tuning constants. |
| Shortcuts → Keyboard shortcuts | REMOVE | Dead button. |

### Dialogs

| Dialog | Verdict | Notes |
| --- | --- | --- |
| Start screen (`ProjectBrowser`) | KEEP | Hide test projects. "New project" is fine. |
| New / Duplicate name dialog | KEEP | — |
| Versions | KEEP | Add a "Save current" button; rename "r6". |
| Paste script | KEEP | One-line help; Replace / Append and Auto-time are good. Disabled state when empty. |
| Shortcuts (`?`) | REMOVE (or build a real sheet later) | Currently opens nothing. |

---

## Target layout

1512×945, dark. The stage gets every pixel not needed for the timeline and the inspector. The transport and the
timeline header share one 36 px bar, which buys the 9:16 frame its height.

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◆ Parents: school pickup ▾  ✓        [ 9:16 | 16:9 | 4:5 ]   English ▾          ⚠ 2  [Export]│ 40
├───────────┬──────────────────────────────────────────────────────────┬───────────────────────┤
│ MEDIA  «  │                      ┌──────────────┐                    │ Muses coordinate      │
│           │                      │              │                    │ Scene · 7.0 s         │
│ ┌───────┐ │                      │              │                    │───────────────────────│
│ │ drop  │ │                      │              │                    │ Plate                 │
│ │ files │ │                      │    9 : 16    │                    │ [▣ thumb] Two plush…  │
│ └───────┘ │                      │   preview    │                    │ drop to replace       │
│ Paste a   │                      │  (~370×655)  │                    │ Trim in    2.67 s     │
│ Figma link│                      │              │                    │───────────────────────│
│ ───────── │                      │              │                    │ Dialogue  Thursday ▾  │
│ ▣ ▣ ▣     │                      │              │                    │ ● Jollybot  Can Dan…  │
│ ▣ ▣ ▣     │                      │              │                    │      0.21 s → end     │
│ (thumbs;  │                      └──────────────┘    Safe  ◫ Fit ▾   │ ● Nomos  Yes, Dan…    │
│ right-    ├──────────────────────────────────────────────────────────┤      2.29 s → end     │
│ click for │ + Beat ▾    |◀  ▶  ▶|  00:07:11 / 00:17:00  ⟲       Fit  │ + Line  Paste  Auto-time│ 36
│ reveal,   │ 0s     2s ◆    4s      6s      8s     10s     12s    16s │                       │
│ remove)   │ [📱 User request ][💬 Muses coordinate      ][📱 Payoff][▫][■ End]│ ▸ Advanced    │
│  240 px,  │  ▬Maya ▬Joll       ▬Jollybot  ▬Nomos  ▬Jollybot          │   (plate fit, zones,  │
│ ⌘B hides  │                                       ▫ = disabled stub  │    cue offset, labels)│
└───────────┴──────────────────────────────────────────────────────────┴───────────────────────┘
   240 px          stage ≈ 912 px wide; timeline 190 px                        360 px
```

Phone beat inspector: Name · Duration · **Screens** (each a drop slot with thumbnail, "cuts in at 0.00 s", ×) ·
"+ Screen" · ▸ Advanced (device, entrance / exit, rest position, screen clock, background).
Card beat inspector: Name · Duration · Text · Background / Text color · ▸ Advanced (fade in).

Export popover:

```
Export ───────────────────────────────────────
Formats    [✓ 9:16] [ 16:9 ] [ 4:5 ]
Language   [✓ English] [ 日本語 ] [ Deutsch ]      (hidden with one language)
[  ] Transparent layers for editing
     adds Phone + Bubbles as ProRes 4444 with alpha
▸ Advanced  PNG sequence · Save current frame · This beat only · Plate audio
[              Render 1 video              ]
─ 9:16 · English          Rendering 42%   ×
```

---

## Screenshots (`/tmp/ui-audit/`)

Most telling:

- `04-beat-scene-9x16.png`: main view; the stage is 13% of the screen, the left panel is import chrome, the toolbar
  clips, the transport wraps.
- `15-export-popover.png`: 5 rows of chips plus "More"; the default renders 3 layers × MP4 / ProRes / PNG.
- `03-beat-phone-9x16.png`: the phone inspector is easing curves, pixel positions and a "screen clock".

All captures:

| File | What |
| --- | --- |
| `01-project-picker.png` | Start screen; test projects listed. |
| `02-main-initial-9x16.png` | First open on frame 0: a blank white frame. |
| `03-beat-phone-9x16.png` | Phone beat inspector (request). |
| `04-beat-scene-9x16.png` | Scene beat, 9:16. |
| `05-scene-16x9.png`, `06-scene-4x5.png` | Same beat, 16:9 and 4:5. |
| `07-beat-payoff-phone-9x16.png` | Phone beat with the Figma payoff screen. |
| `08-beat-card.png` | Card beat inspector. |
| `09-beat-disabled-thread-phone.png` | Disabled beat selected; the stage still shows the End card. |
| `10-dialogue-line-selected.png` | Dialogue panel with a line selected. |
| `11-dialogue-ja-JP.png` | Dialogue in ja-JP (override UI). |
| `12-overlays-all-on.png` | Zones / Boxes / Screen overlays on; colliding labels. |
| `13-warnings.png` | Warnings tab (font status, codes, Info group). |
| `14-export-left-tab.png` | Duplicate Export tab in the left panel. |
| `15-export-popover.png` | Export popover from the top bar. |
| `16-project-menu.png`, `17-versions-dialog.png` | Project menu, Versions. |
| `18-paste-script-dialog.png` | Paste script. |
| `19-cast.png`, `20-project-settings.png` | Cast tab, Project tab. |
| `t-right-*.png`, `t-left-assets.png` | Full-height panel captures (viewport 2600 px tall). |
| `c-topbar-toolbar.png`, `c-timeline.png`, `c-transport.png` | Chrome crops. |
| `z-safe-area-label.png`, `z-transport-wrap.png`, `z-stage-toolbar-clip.png`, `z-dialogue-row-clip.png` | Bug close-ups. |

Script: `/tmp/ui-audit/shoot.cjs` (re-runnable with `BASE=http://127.0.0.1:<port> node shoot.cjs`; aborts all writes).
