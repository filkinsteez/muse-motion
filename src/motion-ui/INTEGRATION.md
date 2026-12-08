# Reaction sync in the editor: integration note

For the Editor worker. Everything here is self-contained in `src/motion-ui/` and `src/engine/motion.ts`; nothing in
`src/editor/**` was touched. The components use inline SVG attributes only (no Tailwind, no CSS modules), so they drop
into the shadcn editor as-is. A working reference is `dev/motion-ui-tracks.html` (code in `src/motion-ui/dev/`).

## 1. The motion lane under the scene beat

In `Timeline.tsx`, render a lane for every scene beat with a video plate, directly under its `BeatBlock` and above the
cue lanes (add one more fixed row to `LANES_TOP`, about 2 × 26 px):

```tsx
const motion = useMotionTracks(projectKey, beat.id, { enabled: isVideoScene, key: savedRevision });
// left = geo.x(eb.editStart); width = beat.durationFrames * geo.ppf
<MotionTracks
  motion={motion.data}
  beatDuration={beat.durationFrames}
  pxPerFrame={geo.ppf}
  trimIn={beat.plateTrimInFrame ?? 0}            // live value, so trim edits redraw without a refetch
  participants={ids.map((id) => ({ id, color: SPEAKER_COLORS[participantIndex(id) % SPEAKER_COLORS.length], label }))}
  cues={lines.map((l) => ({ lineId: l.id, speaker: l.speaker.id, inFrame: l.inFrame, typing: l.typing }))}
  proposals={preview?.cues}                       // ghosts while a snap preview is open
  onOnsetClick={(_, beatFrame) => seek(eb.editStart + beatFrame)}
/>
```

- `projectKey` is the API id (`dev.<stem>` for dev projects). Participant ids come from `motion.data.participants`.
- Frame f's left edge is at `f × ppf`, the same as `CueBar`. Cues are drawn where the bubble pops (typing cues 16 f
  earlier), on their speaker's row; reactions are ▼ markers whose opacity follows strength.
- The API reads the saved file. After zones or the plate change, wait for autosave and bump `key` (the saved revision
  works). The first call for a plate takes about 1.5 s; after that it's cached.

## 2. "Snap cues" button (scene beat selected)

```ts
const lines = snapLinesForBeat(project, beat, locale, { lockBaseTiming: true });
const result = snapLinesToReactions(lines, motion.data, { fps: project.fps, locale, readingSpeed: project.readingSpeed, beatDuration: beat.durationFrames });
```

Show `result.lines` (from → to, status, confidence) as ghosts first; on confirm apply everything as one undo step:
`update((d) => Object.assign(d, applyTimingEdits(d, timingEdits(d, beat, locale, result.lines))), { key })`, or call the
editor's `setTiming` per changed line (same rules: the default locale writes base timing, other locales write their
override, and out points move with in points). Cues never reorder and keep gaps and read times. In a non-default locale,
only cues the locale retimes itself can move.

## 3. "Align plate" button

`bestPlateTrim(lines, motion.data, { beatDuration: beat.durationFrames })` returns `best`, `current`, and
`alternatives` (trim + score + which cue each reaction lands on). Preview by passing `trimIn={best.trim}` to
`<MotionTracks>` (and the stage, if you want); confirm with `beat.plateTrimInFrame = best.trim`. List the alternatives
in a menu: different trims often favor different cues, which is a creative call.

## 4. Magnet toggle

While dragging a cue (CueBar `move` / `in` modes), snap to a nearby reaction of that line's speaker:

```ts
const beatFrame = inFrame + display.offset;  // CueBar works in conversation frames
if (magnet && motion.data) inFrame = magnetSnap(beatFrame, line.speaker.id, motion.data, { radius: 4, typing: line.typing, trimIn: liveTrim }).inFrame - display.offset;
```

Hold Alt to drag freely. `magnetSnap` returns the input unchanged when no reaction is within the radius.

## 5. Zone labels

`characterZones[]` now take optional `participant` and `part` (`'head' | 'body' | 'legs'`). In `SceneInspector`'s
`ZoneRow`, add a participant select and a part select; unlabeled zones fall back to position (see
`src/engine/zones.ts`). The stage overlay edits zones in place and `ZoneRow` spreads them, so labels survive drags and
numeric edits. A project loaded before the schema change lost these keys in memory: reload it before editing, or the
next autosave writes them away.
