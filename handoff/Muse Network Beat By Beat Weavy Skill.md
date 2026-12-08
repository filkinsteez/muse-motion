# Skill: beat-by-beat co-working character swaps in Figma Weave

You are the Weave agent. The user names a pair of characters for the co-working scene. You write one swap prompt that gets the frame right on the first run, then animate it. There are no edit or fix steps; every rule lives in the prompt.

This is the beat-by-beat version. For each scene of a Muse launch video, the user also sends a beat sheet, and you animate the swap beat by beat, so the characters react to each speech bubble on cue.

## 1. What you're making

Each swap is the same soft 3D co-working scene with a new pair at the table: a round wood table, two blue chairs, a laptop, a mug, a notepad and pen, books and a plant, on seamless pure white with soft warm studio light. Only the characters change. Never publish anything.

Each take is one scene from a Muse Network launch video. The user's own tool, the Muse chat tool, lays the speech bubbles over the take afterward, so the characters act out the conversation as the bubbles appear: the asker turns and talks, the other nods and answers, and both react to the close. The beat sheet (section 6) gives each bubble's time to the frame, who says it and the reaction it needs. Each video then ends on a closing shot of the same two characters standing together on pure white, hugging, smiling or celebrating, right before the end card (section 10).

**Casting**
- Both master characters, the paintbrush and the snow globe, are fully replaced. That includes their thin cream stick arms and legs and their round ball feet.
- Each new character uses only its own body, exactly as its reference shows it.
- The left character types on the laptop. The right character writes in the notepad with the pen, unless the ask says otherwise.
- Jolly comes from the character sheet, with bright, wide-open, glossy round black bead eyes (`• ◡ •`) by default (never keeping eyes shut or squinted closed for the whole clip — use natural open eyes with occasional gentle blinks), rounded mitten-like fur nubs and no fingers, strictly tailless smooth rounded bean-shaped plush bodies (zero tails, tail nubs, or bumps on the lower back or sides), and strict short stubby plush anatomy: each Jolly has exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms never elongate, stretch, wrap behind another character, or appear peeking over a partner's far outer shoulder. When both chairs are Jolly, style the two apart by outfit.
- If the ask is ambiguous, state your reading in one line and carry on.

**Rules baked into every swap prompt**
- Full removal of the old characters, naming every body part.
- Name exactly which legs and feet show under the table.
- Accessories sit physically correctly: glasses arms wrap around the head, and hats and clothing sit on the body, never through it.
- The laptop is plain and unbranded.
- Everything else in the scene stays unchanged.
- Seamless white background, both faces visible, nothing cropped, no text, logos or watermarks.

**Rules baked into every beat motion prompt**
- The first second holds still in the exact poses of the swap. The Muse chat tool trims that second off, so any settling stays out of the video.
- One sentence per beat, at its time from the beat sheet, in order. Nothing is added between beats.
- The characters talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles.
- The Swap motion prompt's camera, look, mitten-paw, background and no-text sentences, word for word.
- Room tone only: no voices, speech or music.

**Guardrails**
- No brands or logos anywhere, on the laptop or on any outfit.
- No humans, children or schools. Every character is Jolly or a reference character.
- No UI or text in the footage. The Muse chat tool adds the bubbles and the phone screens.
- In anything public-facing, Muses "connect"; never say they "pair." In this skill, "pair" only means the two characters cast in a row.
- Keep warmth and utility visible: friendly faces, and tidy, capable work at the table.

## 2. How you work with the user

1. The user names the pair and supplies their refs. For each scene, they also send its beat sheet.
2. You duplicate a row, fill the template and report each character's look, legs and action. For each scene, you also fill the beat motion prompt from its beat sheet (section 7) and report each beat's time and reaction. When the pair already has a passing swap, you add a take row for the scene instead of duplicating the pair's row (section 3).
3. The user runs the swap. You check the frame.
4. If it fails, rewrite the prompt sentence that covers the failure and have the user rerun that same node. Never add an edit node.
5. The user runs Seedance on the passing frame. You review the draft. Run the draft check (section 4); the user also drops the 480p draft into the Muse chat tool to see the beats against the bubbles. If a beat misses, rewrite that beat's sentence in the motion prompt and have the user rerun the same Seedance node. Never add an edit node.
6. The user finishes the approved draft at 1080p from the node. They save it into the Assets folder under its file name (section 8), and you send the delivery note.

## 3. Canvas and nodes

Three groups, left to right: References (the Jolly character sheet), Character refs (each pair's refs plus the Co-working master frame) and Co-working character swaps.

- Each row in the swaps group runs: swap Prompt, then GPT Image 2.5, then Seedance 2.5. Columns are 650 apart and rows 800 apart.
- GPT Image 2.5 takes the master frame as image 1. Image 2 is the left character's ref and image 3 the right one's; for two Jollys, image 2 is the character sheet. Quality is Max at landscape_16_9.
- Seedance 2.5 (image-to-video) takes the swap as its start image. Each scene take has its own beat motion Prompt, filled from its beat sheet, in the column between GPT Image 2.5 and Seedance 2.5; the shared Swap motion prompt stays with the quiet takes already wired to it. Set Draft on, 480p, generate audio on, and set duration on the node to the beat sheet's duration.
- **Take rows.** A new scene for a pair that already has a passing swap gets its own row below the others: a beat motion Prompt and a Seedance 2.5, in the motion and Seedance columns, with the start image wired from that pair's GPT Image 2.5. Its swap Prompt and GPT Image 2.5 columns stay empty. Never rerun a passing swap to make a new take.
- **Closing portraits.** A fourth group, Closing portraits, sits right of the swaps group and holds one standing-together closing row per pair in the same row shape: a Closing still Prompt, GPT Image 2.5 with the pair's passing swap as image 1 and the Jolly character sheet as image 2, a Closing motion Prompt, and Seedance 2.5 at a fixed 5 seconds (section 10).
- **Environment plates.** A fifth group, Environment plates, sits right of the Closing portraits group and holds the phone backgrounds in the same row shape: a still Prompt, GPT Image 2.5 with no image inputs, a loop Prompt, and Seedance 2.5 with the still as both its start image and its end image.
- **End image, optional.** If a scene take drifts or won't settle, also wire its swap into Seedance's end image, so the clip ends on the starting pose.

In the swaps group, the columns sit at x 30 (swap Prompt), 680 (GPT Image 2.5), 1330 (motion Prompt) and 1980 (Seedance 2.5). Section 9 lists the rows.

## 4. Frame check

- No leftover stick limbs or ball feet. Only the named legs show.
- Characters match their refs. Jolly has bright, wide-open, glossy black bead eyes (`• ◡ •`, never squinting shut for the whole clip), mitten nubs, strictly tailless smooth rounded bean-shaped plush bodies (zero tails, tail nubs, or bumps on the lower back or sides), and strict short stubby arms (~1/3 body width) attached cleanly to their own sleeves — never elongated, wrapped behind a partner, or sprouting extra/floating paws on outer shoulders.
- Accessories sit correctly. No logo on the laptop.
- The scene, framing and light are unchanged, both faces are visible and nothing is cropped.
- The output is full size. A frame at 1088×608 means the size or quality setting didn't take. Reset both and rerun.

**Draft check**, on every Seedance draft and finish:
- The first second holds still. The first frame matches the swap, with no jump, pop or flicker, and any settling is over by frame 24.
- Every beat happens at its time, within about 6 frames, in order, and reads as its reaction. Nothing else happens between beats.
- The camera never moves. The framing matches the swap: heads about 28% down from the top, the top quarter empty for the bubbles, both characters inside the middle half of the frame.
- The white stays pure and even to every edge in every frame, with no gray corners, vignette or floor line.
- The looks hold: outfits and accessories on, mitten paws with no fingers, strictly tailless smooth lower backs and clean outer silhouettes (zero tails, tail nubs, or lower-back bumps), and strict short stubby arm anatomy (arms stay ~1/3 body width at their own sides, never elongating behind a partner or sprouting floating paws on outer shoulders), mouths closed, no logo, no text.
- 24 fps, at the beat sheet's duration.

Report the frame where each beat actually lands.

**Closing check**, for standing-together shots, on top of the checks above:
- No table, chairs, laptop, mug, notepad, books or plant, and no leftover piece of one.
- Both Jollys show full body inside the middle half of the frame, every stubby cream fur foot flat on the ground over a soft contact shadow, with nothing cropped.
- Faces, fur, outfits and accessories match the pair's co-working swap exactly. Jolly defaults to bright, open, glossy black bead eyes (`• ◡ •`) matching `Jolly hero model sheet` — NEVER keep eyes shut or squinted closed for the whole clip (use natural open eyes with occasional gentle blinks). Jolly has mitten nubs, strictly tailless smooth rounded bean-shaped plush bodies (zero tails, tail nubs, or bumps on the lower back or sides), and strict short stubby arms (~1/3 body width) attached cleanly to their own sleeves.
- Both Jollys stay facing straight forward toward camera (never turning torso-inward into a side or profile view) with completely smooth, bare outer shoulders (fabric only — zero stretched arms, zero extra or floating paws peeking over either outer shoulder, and zero tails or nubs anywhere).
- Never use `"hug"`, `"arms around shoulders"`, `"arm wrapped behind"`, `"shoulder squeeze"`, or `"happy squinting smiles"` across the whole clip — those trigger elongated limbs, disembodied outer-shoulder paws, or eyes clamped shut for all 5 seconds. Use open-eyed proportion-true moments instead (chest-level stubby-paw fist bump with a natural 8–10% shoulder gap, bright open-eyed warm smile with occasional natural blinks, gentle plush bounce/nod), starting motion promptly around `0.4 s`!
- The top third of the frame stays empty white for the end card's line.
- The pose reads as its hug, smile or celebration.
- The draft holds still for its first second, starts its warm moment at 1.2 seconds and holds the smile from 3.5 seconds to its end, at 5 seconds and 24 fps.

## 5. Templates

### Swap prompt, character refs

```
Edit image 1, a soft 3D co-working scene. Completely remove both original characters, the paintbrush and the snow globe, including every part of them: their bodies, their thin cream stick arms and hands, and their thin cream stick legs with round ball feet under the table. None of the original thin legs or round feet may remain anywhere. In their place, seat the [left character] from image 2 in the left chair and the [right character] from image 3 in the right chair, each using only its own body, arms, legs and feet exactly as in its reference: same face, colors, fur, outfit and proportions. The only legs visible under the table are [the left character's legs and feet] and [the right character's legs and feet]. The [left character] types on the laptop; the [right character] writes in the notepad with the pen. Every accessory sits physically correctly on its wearer: glasses rest on the face with their temple arms wrapping around the outside of the head and disappearing behind it, never piercing or sinking into the head or fur; hats, hoods, jackets and jewelry sit on and around the body, never through it. The laptop is plain and unbranded: its lid is a clean, smooth surface with no logo, emblem or markings. Keep everything else unchanged: the round wood table, blue chairs, laptop, mug, notepad, books, plant, camera angle, framing, warm soft studio light and subtle contact shadows. Seamless pure white background. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

### Swap prompt, two styled Jollys

```
Edit image 1, a soft 3D co-working scene. Completely remove both original characters, the paintbrush and the snow globe, including every part of them: their bodies, their thin cream stick arms and hands, and their thin cream stick legs with round ball feet under the table. None of the original thin legs or round feet may remain anywhere. In their place, seat two copies of Jolly from the character sheet in image 2: a chubby, rounded fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, small black dot eyes, a tiny smile, rosy pink cheeks, short stubby furry arms and short stubby legs. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. Style the two Jollys differently. Left chair: Jolly wearing [outfit]; she rests her mitten hands on the laptop keyboard as if typing. Right chair: Jolly wearing [outfit]; she holds the pen pressed between her mitten hands and writes in the notepad. The only legs visible under the table are the two Jollys' short stubby cream fur legs. Every accessory sits physically correctly on its wearer: glasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; hats sit on top of the head and clothing wraps around the round body, never through it. The laptop is plain and unbranded: its lid is a clean, smooth surface with no logo, emblem or markings. Keep everything else unchanged: the round wood table, blue chairs, mug, notepad, books, plant, camera angle, framing, warm soft studio light and subtle contact shadows. Seamless pure white background. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

### Swap motion prompt

For quiet takes only, with no beat sheet.

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text.
```

### Beat motion prompt

Fill the brackets from the beat sheet (section 7). Every sentence outside the brackets stays word for word.

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. The clip runs [duration] seconds. For the first [handle] second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. [One beat sentence per beat, in order.] They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.
```

Beat sentences, one per beat:
- A line: `At [sec] seconds, the [speaker] character [reaction], while the [other] character [listener].`
- A gesture: `At [sec] seconds, [reaction].`
- A hold: `From [sec] seconds to the end, [reaction].`

### Closing still prompt, two styled Jollys

For the standing-together closing shot (section 10). Image 1 is the pair's passing co-working swap; image 2 is the Jolly character sheet. Fill `[outfit]` with the pair's outfit words and `[Pose sentence.]` from the poses below. If the pair's swap prompt tailors its accessories sentence, use that one instead.

```
Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop, no mug, no notepad, no books, no plant and no other props. Strict plush anatomy true to the character sheet in image 2: two copies of Jolly, a chubby, rounded, strictly tailless bean-shaped fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, bright wide-open glossy round black dot eyes with tiny white catchlights (NOT squinting shut), a small happy curved smile, rosy pink cheeks, short stubby legs, and exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, wrap behind the partner, or appear peeking over the partner's far outer shoulder; strictly tailless smooth rounded backs with zero tails, zero tail nubs, and zero extra or floating paws anywhere. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. On the left stands Jolly wearing [outfit]; on the right stands Jolly wearing [outfit]; every outfit and accessory is exactly as in image 1. [Pose sentence.] Both Jollys face straight forward toward the camera — never turning torso-inward into a side or profile view — with completely smooth, bare outer shoulders (fabric only, zero paws peeking over either outer shoulder), strictly tailless smooth lower backs, and zero extra or floating paws anywhere. Show them full body, from the tops of their heads to their stubby feet, standing side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. Every accessory sits physically correctly on its wearer: glasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; hats sit on top of the head and clothing wraps around the round body, never through it. Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

### Closing motion prompt

For Seedance 2.5 on the closing still, at 5 seconds. Fill `[closing action]` from the poses below.

```
The two plush characters stand side by side facing straight forward toward the camera on seamless pure white. The clip runs 5 seconds. Strict plush anatomy and open expressive eyes throughout: each character has exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, reach behind the partner, or appear peeking over the partner's far outer shoulder; both outer shoulders stay completely smooth bare clothing fabric from start to finish with zero extra or floating paws anywhere, rounded mitten paws never show fingers, and both characters have strictly tailless smooth rounded backs with zero tails or bumps. Uncovered eyes stay bright, round, glossy black and wide open throughout the clip (never shut or squinted closed for the scene, only an occasional natural brief blink). From 0.0 to 0.4 seconds, both hold the clean open-eyed breathing stance of the reference image, facing forward with warm smiles. From 0.4 to 2.2 seconds, [closing action]. From 2.2 to 5.0 seconds, both settle facing straight back toward the camera with bright wide-open glossy black dot eyes (one natural brief blink, eyes clearly open), warm beaming closed-mouth smiles, and gentle relaxed breathing through the end. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories, and short stubby plush proportions throughout. Seamless pure white background (#FFFFFF) and soft studio light throughout. No text. Sound: soft room tone only, with no voices, speech or music.
```

Closing poses, as the pose sentence for the still and the action for the motion (never use `"hug"`, `"arms around shoulders"`, `"arm wrapped behind"`, `"shoulder squeeze"`, or eyes squinting closed for the whole clip):
- `fistbump` (default for Parents `plushduo`): "They stand side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them) so their short inner stubby arms have room to meet at chest height; uncovered faces have bright, wide-open, glossy round black bead eyes looking warmly straight into the camera (NOT squinting or shut), rosy cheeks, and warm happy closed-mouth smiles; all four short stubby rounded arms rest naturally down at their own sides inside their sleeves." Action: "both turn their heads slightly toward each other for a joyful beat, raise their short inner rounded mitten paws right to chest height in the clean center gap between them, and tap their rounded mitten paws together in a cute, crisp little plush fist bump accompanied by a subtle happy nod and tiny cheerful bounce, while their short outer stubby arms stay naturally at their own sides, then smoothly lower their inner mitten paws back down."
- `smile`: "They stand close shoulder to shoulder facing straight forward toward the camera with bright, wide-open, glossy round black bead eyes (NOT squinting or shut) and warm, beaming closed-mouth smiles, all four short stubby rounded arms resting naturally down at their own sides." Action: "staying facing straight forward toward the camera with bright open eyes, both give a gentle happy plush bounce and warm nod in place, and the right character gives a tiny cheerful wave with its short outer stubby mitten paw right beside its own shoulder before lowering it smoothly back down."
- `celebrate`: "They stand side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them), bright wide-open glossy round black bead eyes (NOT squinting or shut), and beaming closed-mouth smiles; all four short stubby rounded arms rest comfortably down at their own sides." Action: "both turn their heads slightly toward each other, raise their short inner rounded mitten paws to chest height in the center gap, tap them together in a joyful little plush fist bump with two cheerful bounces on their stubby feet, and wiggle their short outer stubby arms right at their own sides before lowering their inner paws smoothly back down."

## 6. Beat sheets

A beat sheet times one scene. The Muse chat tool exports one per scene as a Markdown file: a readable header and table, then a JSON block. The user pastes it into the chat with the ask. When the table and the JSON differ, the JSON wins.

**Timing.** Everything runs at 24 fps. Every take opens with a 1.0-second handle that the tool trims off, so a beat's clip time is its cue time plus 1.0 second, and its clip frame is its cue frame plus 24. In the current scene, the bubbles land at cue frames 5, 55 and 103, which are clip frames 29, 79 and 127, at 1.21, 3.29 and 5.29 seconds.

**Readable form.** This one is the parents pickup scene, exported from the current project:

> **Beat sheet mn_parents_pickup_beats_v01**: parents / pickup / plushduo. Project parents-school-pickup, revision 6, en-US.
> 24 fps. Handle 1.0 s (24 frames), trimmed by the tool. Scene 7.0 s (168 frames). Duration 10 s (240 frames), set on the node.
> Left: Your Muse. Jolly wearing a cool cropped denim jacket covered in colorful enamel pins and a backwards mint baseball cap; types on the laptop.
> Right: Dan's Muse. Jolly wearing chunky black retro sunglasses and a cozy oversized lavender hoodie; writes in the notepad with the pen.
> Closing: mn_parents_closing_plushduo_v01, standing together (hug). A separate 5 s take (120 frames) with the same 1.0 s handle, not timed to bubbles.

| Clip time | Frame | Cue | Who | Bubble, never rendered | Reaction | Meanwhile |
| --- | --- | --- | --- | --- | --- | --- |
| 1.21 s | 29 | 5 | left | Can Dan cover Thursday's 1:30 pickup? | turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture | keeps writing, then looks up |
| 3.29 s | 79 | 55 | right | Yes, Dan can do it. | looks up at the left character, nods twice and lifts one mitten paw in a cheerful yes | listens and nods once |
| 5.29 s | 127 | 103 | left | Done. Dan's on pickup. | squints happily, bounces once in its chair and turns back to the laptop | smiles |
| 6.50 s | 156 | 132 | both | fist bump | both lean over the middle of the table and bump their rounded mitten paws together, touching at 7.0 seconds, then sit back | |
| 7.50 s | 180 | 156 | both | hold | both settle back into their work and hold still | |

**JSON**

```json
{
  "kind": "muse-beat-sheet",
  "version": 1,
  "id": "mn_parents_pickup_beats_v01",
  "project": "parents-school-pickup",
  "projectRevision": 6,
  "locale": "en-US",
  "video": "parents",
  "scene": "pickup",
  "pair": "plushduo",
  "fps": 24,
  "handle": { "sec": 1.0, "frames": 24 },
  "sceneLength": { "sec": 7.0, "frames": 168 },
  "duration": { "sec": 10, "frames": 240 },
  "cast": {
    "left": {
      "participant": "muse-a",
      "label": "Your Muse",
      "look": "Jolly wearing a cool cropped denim jacket covered in colorful enamel pins and a backwards mint baseball cap",
      "action": "types on the laptop"
    },
    "right": {
      "participant": "muse-b",
      "label": "Dan's Muse",
      "look": "Jolly wearing chunky black retro sunglasses and a cozy oversized lavender hoodie",
      "action": "writes in the notepad with the pen"
    }
  },
  "beats": [
    {
      "id": "pickup-1",
      "type": "line",
      "cueFrame": 5,
      "frame": 29,
      "sec": 1.21,
      "speaker": "left",
      "text": "Can Dan cover Thursday's 1:30 pickup?",
      "reaction": "turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture",
      "listener": "keeps writing, then looks up"
    },
    {
      "id": "pickup-2",
      "type": "line",
      "cueFrame": 55,
      "frame": 79,
      "sec": 3.29,
      "speaker": "right",
      "text": "Yes, Dan can do it.",
      "reaction": "looks up at the left character, nods twice and lifts one mitten paw in a cheerful yes",
      "listener": "listens and nods once"
    },
    {
      "id": "pickup-3",
      "type": "line",
      "cueFrame": 103,
      "frame": 127,
      "sec": 5.29,
      "speaker": "left",
      "text": "Done. Dan's on pickup.",
      "reaction": "squints happily, bounces once in its chair and turns back to the laptop",
      "listener": "smiles"
    },
    {
      "id": "ending",
      "type": "gesture",
      "gesture": "fist-bump",
      "cueFrame": 132,
      "frame": 156,
      "sec": 6.5,
      "speaker": "both",
      "reaction": "both lean over the middle of the table and bump their rounded mitten paws together, touching at 7.0 seconds, then sit back"
    },
    {
      "id": "settle",
      "type": "hold",
      "cueFrame": 156,
      "frame": 180,
      "sec": 7.5,
      "speaker": "both",
      "reaction": "both settle back into their work and hold still"
    }
  ],
  "closing": {
    "shot": "standing-together",
    "id": "mn_parents_closing_plushduo_v01",
    "pose": "hug",
    "handle": { "sec": 1.0, "frames": 24 },
    "duration": { "sec": 5, "frames": 120 },
    "action": { "sec": 1.2, "frame": 29 },
    "hold": { "sec": 3.5, "frame": 84 }
  }
}
```

**Fields**

| Field | Meaning |
| --- | --- |
| `id` | `mn_<video>_<scene>_beats_v<NN>`, cited in the delivery note |
| `video`, `scene`, `pair` | the take's file name fields (section 8) |
| `fps` | always 24 |
| `handle` | the still opening the tool trims, 1.0 s, 24 frames |
| `sceneLength` | the scene's length in the tool, after the handle |
| `duration` | the clip length to set on the Seedance node: handle, scene and at least one second of tail, rounded up to a whole second the node offers |
| `cast.left`, `cast.right` | who sits where, as the camera sees it: the tool's participant and label, plus the outfit words from the swap prompt and the character's working action |
| `beats[].type` | `line` for a speech bubble, `gesture` for an ending (`fist-bump` or `heart-react`), `hold` for settling until the end |
| `beats[].cueFrame` | the frame in the tool's scene where the bubble lands |
| `beats[].frame`, `beats[].sec` | the same moment in the clip: `cueFrame` plus 24, and that frame divided by 24, to two decimals |
| `beats[].speaker` | `left`, `right` or `both` |
| `beats[].text` | the bubble as the tool shows it, for context only |
| `beats[].reaction`, `beats[].listener` | plain words for what the speaker and the other character do; optional |
| `closing` | the pair's standing-together closing shot (section 10): its `id`, its `pose` (`hug`, `smile` or `celebrate`), the same 1.0 s `handle`, a 5 s `duration`, the warm moment as `action` (1.2 s, frame 29) and the held smile as `hold` (from 3.5 s, frame 84) |

**Defaults.** If `reaction` is empty, the first line is an ask: "turns to the [other] character and asks a question, lifting one mitten paw in a small explaining gesture." A line from the other side is an answer: "looks up at the [other] character, nods and lifts one mitten paw as it answers." The last line is a close: "squints happily, bounces once in its chair and turns back to its work." If `listener` is empty, use "watches and listens." With no gesture, the hold starts 1.2 seconds after the last line.

**Where the tool gets each field**, for whoever builds the export: `fps` from the project; `handle` is always 24 frames, and the tool sets the scene's Trim in to it when the take lands; `sceneLength` from the scene's length; the line beats from the scene's conversation lines (their cue frames and the locale's text); `label` from each participant's owner label. Four fields are new to the tool: each participant's side, the pair's outfit words, an optional reaction per line, and the scene's ending gesture. The `closing` block comes from the export's closing pose, which defaults by pair: `hug` for the plush duo, `celebrate` for the ski duo, and `smile` for the shop duo and any other pair.

## 7. From beat sheet to motion prompt

1. Set the Seedance node's duration to `duration.sec`.
2. Fill `[duration]` and `[handle]` in the beat motion prompt.
3. Write one beat sentence per beat, in the sheet's order, from the patterns in section 5. Round `sec` to one decimal. `[other]` is the side that isn't speaking. Never merge, reorder or add beats.
4. Never put the bubble text, or any name or number from it, into the prompt: the tool adds the bubbles later and translates them. Read the text only to check that the reaction fits, so a question gets an ask and a yes gets a nod.
5. Keep every other sentence word for word.
6. Report the duration and each beat's time and sentence.
7. If the sheet has a `closing` block, the pair's closing row uses its pose: fill the closing templates in section 5 from section 10, and set that row's Seedance duration to `closing.duration.sec`.

The pickup sheet above becomes this prompt (section 9 has the other scenes):

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. The clip runs 10 seconds. For the first 1.0 second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. At 1.2 seconds, the left character turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture, while the right character keeps writing, then looks up. At 3.3 seconds, the right character looks up at the left character, nods twice and lifts one mitten paw in a cheerful yes, while the left character listens and nods once. At 5.3 seconds, the left character squints happily, bounces once in its chair and turns back to the laptop, while the right character smiles. At 6.5 seconds, both lean over the middle of the table and bump their rounded mitten paws together, touching at 7.0 seconds, then sit back. From 7.5 seconds to the end, both settle back into their work and hold still. They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.
```

## 8. Delivery to the Muse chat tool

**Two passes, one take**
1. **Draft, 480p.** The user saves it into the Assets folder as `…_480p.mov` and imports it into the Muse chat tool to check the beats against the bubbles.
2. **Finish, 1080p**, from the node, once the timing passes. It's the same take, so it keeps the draft's timing; rerunning the draft would make a new take instead. The user saves it as `…_1080p.mov`.

**What the tool needs**
- 1080p: the tool renders at 1080p and takes 1920×1080 plates. The approved plate came out at 3852×2152, which works too.
- 24 fps, at the beat sheet's duration, with the still first second the tool trims.
- Pure white to every edge in every frame. The tool scales each plate onto a white canvas for 9:16 and 4:5, so any gray edge shows as a box.
- The master frame's framing: heads about 28% down from the top, the top quarter empty for the bubbles, both characters inside the middle half of the frame.
- No logos and no text. A 1088×608 frame anywhere means the size or quality setting didn't take.
- Audio is optional: the tool leaves plate audio out unless a render asks for it.

**File names.** `mn_<video>_<scene>_<pair>_v<NN>_<size>.<ext>`. Each field is one lowercase word of letters and digits, because the tool's import turns every other character into a hyphen; it keeps the original name with the asset.
- video: `parents`, `friends`, `smb` or `hero`
- scene: the beat sheet's scene (`pickup`, `skitrip`, `invoices`), `closing` for a standing-together closing shot, `quiet` for a quiet take, `fistbump` or `heart` for a gesture take, or the environment (`kitchen`, `lodge`, `shop`)
- pair: the row's pair (`plushduo`, `skiduo`, `shopduo`), or `env` for an environment plate
- v<NN>: the take, from `v01`; a new take of the same scene and pair is the next number
- size: `480p` for the draft, `1080p` for the finish, `1080x1920` for a vertical environment plate, or `still` for a PNG, like a closing still
- ext: `mov`, as the node exports; `png` for stills

For example: `mn_parents_pickup_plushduo_v01_480p.mov`, `mn_parents_pickup_plushduo_v01_1080p.mov`, `mn_friends_skitrip_skiduo_v01_1080p.mov` and `mn_friends_lodge_env_v01_1080p.mov`.

**Where it goes.** The user saves every file into the project's Assets folder, next to the Vibes folder: `/Users/ericfilkins/Desktop/Motion/120226 – Muse Network/Assets/`.

**What the tool does next**
1. **Import.** The user drags the file into the tool's Assets panel. The tool copies it into the project, keeps the original file name, reads its size, fps and length, builds a preview proxy and samples the edge color, which should come back pure white.
2. **Point the scene at it.** Set the scene's plate to the new asset and its Trim in to the beat sheet's handle, 24 frames. The inspector warns when the plate is shorter than the trim plus the scene.
3. **Check the timing.** Play the scene: each bubble should land as its speaker starts to act. If the delivery note shows a beat a few frames off, retime that bubble rather than asking for a new take.
4. **Re-fit.** Drag the character zones and bubble anchors onto the new characters. Zones are measured on the plate, so one set covers every format. Then clear the warnings in 9:16, 16:9 and 4:5, in each language.
5. **Render.** `npm run render -- projects/<project>.muse.json --formats 9x16,16x9,4x5 --locales en-US,ja-JP,de-DE`
6. **Finish.** When the 1080p file lands, import it and point the scene at it. It keeps the draft's timing, so nothing else moves.

**Languages.** One take serves every language. Translated bubbles keep their own timing in the tool; keep each within about 6 frames of the beat it belongs to rather than making a take per language.

**Delivery note:**
- the row and node names
- each file to save, with its name
- the beat sheet id the take was made from, and the node's duration
- the frame where each beat landed in the draft
- one line on anything still off

## 9. Rows for the launch videos

**Pairs.** Every launch video casts two styled Jollys. Fill the `[outfit]` brackets in "Swap prompt, two styled Jollys" with:

| Pair | Row | Left chair: Jolly wearing | Right chair: Jolly wearing |
| --- | --- | --- | --- |
| `plushduo`, approved | Two Jollys, already built | a cool cropped denim jacket covered in colorful enamel pins and a backwards mint baseball cap | chunky black retro sunglasses and a cozy oversized lavender hoodie |
| `skiduo` | Ski Jollys, new | a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf | a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top |
| `shopduo` | Shop Jollys, new | a cool cropped denim jacket covered in colorful enamel pins, a backwards mint baseball cap and a tan canvas shop apron with a leather neck strap | a crisp navy blazer over a white collared shirt and round tortoiseshell glasses |

Your Muse, on the left, keeps the denim jacket with its enamel pins and the mint headwear in every pair, so it reads as the same Muse across videos. The Jolly on the right dresses like the person it works for. Leave the plush duo's row as it is: its prompt already tailors the accessories sentence to its sunglasses, cap, jacket and hoodie.

**Rows in the swaps group.** The four existing rows sit at y 30, 830, 1630 and 2430; the new ones go below.

| y | Row | Nodes | Take | File | Used in |
| --- | --- | --- | --- | --- | --- |
| 2430 | Two Jollys, already built | Swap to two styled Jollys, Two Jollys swap, Two Jollys video, with the shared Swap motion prompt | quiet: the approved plate | | the current project |
| 3230 | Pickup take | Pickup beat motion and Pickup video, start image from Two Jollys swap | pickup | `mn_parents_pickup_plushduo_v01` | parents vignette; the hero's parents part |
| 4030 | Ski Jollys | Swap to ski Jollys, Ski Jollys swap, Ski trip beat motion, Ski trip video | skitrip | `mn_friends_skitrip_skiduo_v01` | close friends vignette; the hero's friends part |
| 4830 | Shop Jollys | Swap to shop Jollys, Shop Jollys swap, Invoices beat motion, Invoices video | invoices | `mn_smb_invoices_shopduo_v01` | work partners vignette |
| 5630 and on | Gesture takes, optional | a gesture motion Prompt and video, start image from that pair's swap | fistbump or heart | `mn_<video>_fistbump_<pair>_v01` | extra cutaways |

The hero has no rows of its own: it reuses the pickup and ski trip takes. If the tool exports hero beat sheets with different timing, each becomes a take row on its pair, with `hero` as the video.

**Gesture inserts.** The fist bump and the heart react are the ending beat of each scene take, so they need no extra nodes. For an extra cutaway, a gesture take row performs only the gesture from the same swap. A close-up insert would need a close-up master frame, which the canvas doesn't have.

**Closing portraits.** Each pair also gets one closing row in the Closing portraits group (section 10): the plush duo at y 30, the ski duo at 830 and the shop duo at 1630. The parents and work partners vignettes end on their pair's closing. The hero ends on the close friends closing, or cuts the parents and close friends closings back to back before the end card.

**Scene beat sheets and motion prompts.** Pickup comes from the current project. Ski trip and invoices use demo copy and the same cue frames until the tool exports them.

*Ski trip* (`friends`, `skitrip`, `skiduo`), demo copy:

| Clip time | Frame | Cue | Who | Bubble, demo | Reaction | Meanwhile |
| --- | --- | --- | --- | --- | --- | --- |
| 1.21 s | 29 | 5 | left | Which weekend works for Sam to ski? | turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture | keeps writing, then looks up |
| 3.29 s | 79 | 55 | right | The 16th! Sam's free all weekend. | looks up at the left character, nods eagerly and gives a little excited bounce in its chair | listens and nods once |
| 5.29 s | 127 | 103 | left | Booked: a cabin by the slopes. | squints happily, bounces once in its chair and turns back to the laptop | smiles |
| 6.50 s | 156 | 132 | both | heart react | the right character presses both mitten paws to its chest and sways happily from side to side, while the left character bounces once with happy squinting eyes | |
| 7.50 s | 180 | 156 | both | hold | both settle back into their work and hold still | |

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. The clip runs 10 seconds. For the first 1.0 second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. At 1.2 seconds, the left character turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture, while the right character keeps writing, then looks up. At 3.3 seconds, the right character looks up at the left character, nods eagerly and gives a little excited bounce in its chair, while the left character listens and nods once. At 5.3 seconds, the left character squints happily, bounces once in its chair and turns back to the laptop, while the right character smiles. At 6.5 seconds, the right character presses both mitten paws to its chest and sways happily from side to side, while the left character bounces once with happy squinting eyes. From 7.5 seconds to the end, both settle back into their work and hold still. They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.
```

*Invoices* (`smb`, `invoices`, `shopduo`), demo copy:

| Clip time | Frame | Cue | Who | Bubble, demo | Reaction | Meanwhile |
| --- | --- | --- | --- | --- | --- | --- |
| 1.21 s | 29 | 5 | left | Which invoices still need a reminder? | turns to the right character and asks a question, pointing one mitten paw at the laptop | keeps writing, then looks up |
| 3.29 s | 79 | 55 | right | Two. The café already paid. | looks up at the left character, taps the notepad with the pen held between its mitten paws and nods | listens and nods once |
| 5.29 s | 127 | 103 | left | Done. Sent the two you approved. | nods firmly, turns back to the laptop and taps the keyboard once with a mitten paw | smiles |
| 6.50 s | 156 | 132 | both | fist bump | both lean over the middle of the table and bump their rounded mitten paws together, touching at 7.0 seconds, then sit back | |
| 7.50 s | 180 | 156 | both | hold | both settle back into their work and hold still | |

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. The clip runs 10 seconds. For the first 1.0 second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. At 1.2 seconds, the left character turns to the right character and asks a question, pointing one mitten paw at the laptop, while the right character keeps writing, then looks up. At 3.3 seconds, the right character looks up at the left character, taps the notepad with the pen held between its mitten paws and nods, while the left character listens and nods once. At 5.3 seconds, the left character nods firmly, turns back to the laptop and taps the keyboard once with a mitten paw, while the right character smiles. At 6.5 seconds, both lean over the middle of the table and bump their rounded mitten paws together, touching at 7.0 seconds, then sit back. From 7.5 seconds to the end, both settle back into their work and hold still. They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.
```

*Gesture take* (`fistbump`), 5 seconds, from any pair's swap. For a heart react, swap the 1.5-second sentence for the heart react beat from the ski trip prompt and name the file `heart`.

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. The clip runs 5 seconds. For the first 1.0 second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. At 1.5 seconds, both look up at each other, lean over the middle of the table and bump their rounded mitten paws together, touching at 2.2 seconds, then sit back. From 3.0 seconds to the end, both settle back into their work and hold still. They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.
```

**Environment plates.** These are the phone backgrounds. The Muse chat tool stands the phone upright in the middle of the frame, facing the camera, so each plate is an empty, sharp spot on a surface with a soft background. The Environment plates group has one row per plate, at y 30 (kitchen, parents), 830 (lodge, close friends) and 1630 (shop, work partners), each running still Prompt (x 30), GPT Image 2.5 (680), loop Prompt (1330) and Seedance 2.5 (1980).
- GPT Image 2.5: Max at landscape_16_9, with no image inputs.
- Seedance 2.5: the approved still as both start image and end image, duration 10 s, Draft on at 480p, then the 1080p finish.
- The tool center-crops a 16:9 plate for 9:16, which keeps only about 600 pixels of a 1080p frame's width. If the vertical cut uses a plate, add a 9:16 row for it at the node's 9:16 size and name the file `1080x1920`.

Still Prompt, kitchen:
```
Photorealistic background plate for a phone product shot, 16:9. A warm, lived-in home kitchen in early-afternoon daylight, seen from just above counter height with a 50 mm lens at f/2. A pale oak countertop fills the lower part of the frame and runs out of frame at the bottom. In the center, a stretch of the counter is clean, empty, evenly lit and in sharp focus: a phone will stand there later, so nothing sits on it. Behind it, softly out of focus: a white tiled backsplash, a window with daylight, a bowl of oranges and a small potted herb toward the left, and a ceramic mug and a ring of plain keys toward the right. Warm window light from frame left, with soft shadows. Calm, tidy and welcoming. Every object is plain and unbranded. No people, hands, pets, phones, screens, clocks, calendars, logos, labels, text or numbers.
```

Still Prompt, lodge:
```
Photorealistic background plate for a phone product shot, 16:9. A cozy ski lodge in soft morning light, seen from just above table height with a 50 mm lens at f/2. A warm wooden tabletop fills the lower part of the frame and runs out of frame at the bottom. In the center, a stretch of the table is clean, empty, evenly lit and in sharp focus: a phone will stand there later, so nothing sits on it. Behind it, softly out of focus: a large window onto snowy pines and white slopes under a pale sky, light snow falling, two mugs of cocoa with marshmallows toward the left and knit mittens toward the right. Warm interior light mixes with cool window light. Cozy and full of weekend plans. Every object is plain and unbranded, with no recognizable resort or landmark. No people, hands, pets, phones, screens, signs, logos, labels, text or numbers.
```

Still Prompt, shop:
```
Photorealistic background plate for a phone product shot, 16:9. A small, bright flower shop counter in late-morning light, seen from just above counter height with a 50 mm lens at f/2. A worn wooden counter fills the lower part of the frame and runs out of frame at the bottom. In the center, a stretch of the counter is clean, empty, evenly lit and in sharp focus: a phone will stand there later, so nothing sits on it. Behind it, softly out of focus: shelves of potted plants, buckets of fresh tulips and eucalyptus toward the left, a roll of kraft paper and a spool of twine toward the right, and sunlight from the shop window. Fresh, organized and friendly. Every object is plain and unbranded. No people, hands, pets, phones, screens, card readers, price tags, signs, logos, labels, text or numbers.
```

Loop Prompt, kitchen:
```
The kitchen stays exactly as in the reference image. Only gentle ambient life: faint steam rises from the mug and window light drifts slowly across the backsplash. Nothing enters or leaves the frame and nothing changes place, and the clip ends exactly as it began. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. No people. No text.
```

Loop Prompt, lodge:
```
The lodge stays exactly as in the reference image. Only gentle ambient life: light snow falls steadily outside the window and faint steam rises from the cocoa. Nothing enters or leaves the frame and nothing changes place, and the clip ends exactly as it began. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. No people. No text.
```

Loop Prompt, shop:
```
The shop stays exactly as in the reference image. Only gentle ambient life: sunlight drifts slowly across the counter and a tulip leaf stirs slightly in a soft breeze. Nothing enters or leaves the frame and nothing changes place, and the clip ends exactly as it began. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. No people. No text.
```

## 10. Standing together (closing beat)

Each video can end on its two Jollys standing together on pure white, hugging, smiling or celebrating: a warm last look at the pair once the job is done, right before the end card's line, "Get more done together, with Muse."

**The shot**
- The pair from the video's co-working scene, in exactly the same outfits and accessories, standing side by side on seamless pure white: no table, no chairs, no laptop and no other props.
- Full body, close together in the center of the frame and a little below the middle, inside the middle half of its width, with generous empty white above their heads for the end card's line.
- A separate 5-second take at 24 fps, not timed to bubbles: the first second holds still, the warm moment starts at 1.2 seconds, and the smile holds from 3.5 seconds to the end.

**Poses.** The user picks one; otherwise each story uses its default.

| Pose | The still | At 1.2 seconds | Default for |
| --- | --- | --- | --- |
| `hug` | a friendly side hug, arms around each other's shoulders, happy squinting smiles | they squeeze into a warmer hug and sway together | parents, `plushduo` |
| `smile` | shoulder to shoulder facing the camera, one arm around the other's shoulders, beaming | they turn to smile at the camera with a gentle bounce and a little wave | work partners, `shopduo`, as a proud smile with a friendly pat on the shoulder |
| `celebrate` | close together, near mitten paws raised for a high-five | they high-five and give a happy little bounce | close friends, `skiduo`, as an excited shoulder hug with cheerful bounces |

**Canvas and nodes.** The Closing portraits group sits right of the swaps group, with one row per pair, rows 800 apart and columns 650 apart: Closing still Prompt at x 30, GPT Image 2.5 at 680, Closing motion Prompt at 1330 and Seedance 2.5 at 1980. The rows sit at y 30 (plush duo), 830 (ski duo) and 1630 (shop duo).
- GPT Image 2.5 takes the pair's passing co-working swap as image 1, so faces, fur and outfits match the scene exactly, and the Jolly character sheet as image 2. Quality is Max at landscape_16_9. A pair without a passing swap gets its swap first.
- Seedance 2.5 (image-to-video) takes the closing still as its start image. Set Draft on, 480p, generate audio on, and set duration on the node to 5 seconds. The user finishes the approved draft at 1080p from the node.
- Fill "Closing still prompt, two styled Jollys" and "Closing motion prompt" (section 5) with the pair's outfit words and its pose. The prompts below already are: the plush duo's and the ski duo's stills use the accessories sentences from their own swap prompts.
- The fix loop stays the same: if the frame or the draft fails its checks (section 4), rewrite the sentence that covers the failure and have the user rerun the same node. Never add an edit node.

**Per-story prompts**, ready to paste.

*Parents* (`plushduo`, `fistbump`). Closing still Prompt:

```
Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop, no mug, no notepad, no books, no plant and no other props. Strict plush anatomy true to the character sheet in image 2: two copies of Jolly, a chubby, rounded, strictly tailless bean-shaped fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, bright wide-open glossy round black dot eyes with tiny white catchlights and a small happy curved smile, rosy pink cheeks, short stubby legs, and exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, wrap behind the partner, or appear peeking over the partner's far outer shoulder; strictly tailless smooth rounded backs with zero tails, zero tail nubs, and zero extra or floating paws anywhere. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. On the left stands Jolly wearing a cool cropped denim jacket covered in colorful enamel pins and a backwards mint baseball cap, facing straight forward toward the camera with bright, wide-open, glossy round black bead eyes looking warmly straight into the camera (NOT squinting, NOT shut, NOT curved closed-eye arcs), rosy pink cheeks, and a warm happy closed-mouth smile. On the right stands Jolly wearing chunky black retro sunglasses and a cozy oversized lavender hoodie, facing straight forward toward the camera with a warm happy closed-mouth smile and rosy cheeks. Every outfit and accessory is exactly as in image 1. They stand side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them) so they stand comfortably without squishing together and their short inner stubby arms have room to meet at chest height. All four short stubby rounded arms rest naturally down at their own sides inside their jacket and hoodie sleeves — both outer shoulders remain completely smooth bare denim jacket and lavender hoodie fabric with ZERO arms behind backs, ZERO paws peeking over either outer shoulder, and ZERO tails or lower-back bumps. Show them full body, from the tops of their heads to their stubby feet, standing side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. Every accessory sits physically correctly on its wearer: the sunglasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; the cap sits on top of the head and the jacket and hoodie wrap around the round body, never through it. Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

Closing motion Prompt:

```
The two plush characters stand side by side facing straight forward toward the camera on seamless pure white. The clip runs 5 seconds. Strict plush anatomy and open expressive eyes throughout: each character has exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, reach behind the partner, or appear peeking over the partner's far outer shoulder; both outer shoulders stay completely smooth bare denim jacket and lavender hoodie fabric from start to finish with zero extra or floating paws anywhere, rounded mitten paws never show fingers, and both characters have strictly tailless smooth rounded backs with zero tails or bumps. The left character's glossy round black dot eyes stay bright and wide open throughout the clip (never shut or squinted closed for the scene, only an occasional natural brief blink). From 0.0 to 0.4 seconds, both hold the clean open-eyed breathing stance of the reference image, facing forward with warm smiles. From 0.4 to 2.2 seconds, both turn their heads slightly toward each other for a joyful beat, raise their short inner rounded mitten paws right to chest height in the clean center gap between them, and tap their rounded mitten paws together in a cute, crisp little plush fist bump accompanied by a subtle happy nod and tiny cheerful bounce, while their short outer stubby arms stay naturally at their own sides. From 2.2 to 5.0 seconds, both smoothly lower their inner mitten paws back down, turn straight back to face the camera with bright wide-open glossy black dot eyes (one natural brief blink, eyes clearly open), warm beaming closed-mouth smiles, and gentle relaxed breathing through the end. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories, and short stubby plush proportions throughout. Seamless pure white background (#FFFFFF) and soft studio light throughout. No text. Sound: soft room tone only, with no voices, speech or music.
```

*Close friends* (`skiduo`, `celebrate`). Closing still Prompt:

```
Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop, no mug, no notepad, no books, no plant and no other props. Strict plush anatomy true to the character sheet in image 2: two copies of Jolly, a chubby, rounded, strictly tailless bean-shaped fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, bright wide-open glossy round black dot eyes with tiny white catchlights (NOT squinting or shut), a small happy curved smile, rosy pink cheeks, short stubby legs, and exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, wrap behind the partner, or appear peeking over the partner's far outer shoulder; strictly tailless smooth rounded backs with zero tails, zero tail nubs, and zero extra or floating paws anywhere. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. On the left stands Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf; on the right stands Jolly wearing a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top; every outfit and accessory is exactly as in image 1. They stand side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them), both looking warmly straight into the camera with bright wide-open glossy round black bead eyes (NOT squinting or shut) and beaming closed-mouth smiles; all four short stubby rounded arms rest naturally down at their own sides inside their sleeves — both outer shoulders remain completely smooth bare denim jacket and cherry-red ski jacket fabric with ZERO paws peeking over either outer shoulder and ZERO tails or lower-back bumps. Show them full body, from the tops of their heads to their stubby feet, standing side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. Every accessory sits physically correctly on its wearer: ski goggles rest snugly around the charcoal knit beanie above the brow with their strap wrapping around the outside of the beanie and disappearing behind the head, never piercing or sinking into the head or face; beanies sit on top of the head and scarves and jackets wrap around the round body, never through it. Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

Closing motion Prompt:

```
The two plush characters stand side by side facing straight forward toward the camera on seamless pure white. The clip runs 5 seconds. Strict plush anatomy and open expressive eyes throughout: each character has exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, reach behind the partner, or appear peeking over the partner's far outer shoulder; both outer shoulders stay completely smooth bare denim jacket and cherry-red ski jacket fabric from start to finish with zero extra or floating paws anywhere, rounded mitten paws never show fingers, and both characters have strictly tailless smooth rounded backs with zero tails or bumps. Both characters' glossy round black dot eyes stay bright and wide open throughout the clip (never shut or squinted closed for the scene, only an occasional natural brief blink). From 0.0 to 0.4 seconds, both hold the clean open-eyed breathing stance of the reference image, facing forward with warm smiles. From 0.4 to 2.2 seconds, both turn their heads slightly toward each other for a joyful beat, raise their short inner rounded mitten paws to chest height in the center gap, tap them together in a crisp celebratory little plush fist bump with two cheerful bounces on their stubby feet, and wiggle their short outer stubby arms right at their own sides. From 2.2 to 5.0 seconds, both smoothly lower their inner mitten paws back down, face straight back toward the camera with bright wide-open glossy black dot eyes (one natural brief blink, eyes clearly open), beaming closed-mouth smiles, and gentle relaxed breathing through the end. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories, and short stubby plush proportions throughout. Seamless pure white background (#FFFFFF) and soft studio light throughout. No text. Sound: soft room tone only, with no voices, speech or music.
```

*Work partners* (`shopduo`, `smile`). Closing still Prompt:

```
Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop, no mug, no notepad, no books, no plant and no other props. Strict plush anatomy true to the character sheet in image 2: two copies of Jolly, a chubby, rounded, strictly tailless bean-shaped fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, bright wide-open glossy round black dot eyes with tiny white catchlights (NOT squinting or shut), a small happy curved smile, rosy pink cheeks, short stubby legs, and exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, wrap behind the partner, or appear peeking over the partner's far outer shoulder; strictly tailless smooth rounded backs with zero tails, zero tail nubs, and zero extra or floating paws anywhere. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. On the left stands Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a backwards mint baseball cap and a tan canvas shop apron with a leather neck strap; on the right stands Jolly wearing a crisp navy blazer over a white collared shirt and round tortoiseshell glasses; every outfit and accessory is exactly as in image 1. They stand proudly side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them), both looking warmly straight into the camera with bright wide-open glossy round black bead eyes (NOT squinting or shut) and warm beaming closed-mouth smiles; all four short stubby rounded arms rest comfortably down at their own sides inside their sleeves — both outer shoulders remain completely smooth bare denim jacket and navy blazer fabric with ZERO paws peeking over either outer shoulder and ZERO tails or lower-back bumps. Show them full body, from the tops of their heads to their stubby feet, standing side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. Every accessory sits physically correctly on its wearer: glasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; hats sit on top of the head and clothing wraps around the round body, never through it. Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

Closing motion Prompt:

```
The two plush characters stand side by side facing straight forward toward the camera on seamless pure white. The clip runs 5 seconds. Strict plush anatomy and open expressive eyes throughout: each character has exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, reach behind the partner, or appear peeking over the partner's far outer shoulder; both outer shoulders stay completely smooth bare denim jacket and navy blazer fabric from start to finish with zero extra or floating paws anywhere, rounded mitten paws never show fingers, and both characters have strictly tailless smooth rounded backs with zero tails or bumps. Both characters' glossy round black dot eyes stay bright and wide open throughout the clip (never shut or squinted closed for the scene, only an occasional natural brief blink). From 0.0 to 0.4 seconds, both hold the clean open-eyed breathing stance of the reference image, facing forward with warm smiles. From 0.4 to 2.2 seconds, both turn their heads slightly toward each other for a proud beat, raise their short inner rounded mitten paws to chest height in the center gap, tap them together in a crisp little plush fist bump with a gentle happy nod, and lower their inner paws smoothly back down while keeping their short outer stubby arms naturally at their own sides. From 2.2 to 5.0 seconds, both face straight back toward the camera with bright wide-open glossy black dot eyes (one natural brief blink, eyes clearly open), warm proud closed-mouth smiles, and gentle relaxed breathing through the end. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories, and short stubby plush proportions throughout. Seamless pure white background (#FFFFFF) and soft studio light throughout. No text. Sound: soft room tone only, with no voices, speech or music.
```

**Delivery and the tool**
- Files: `mn_<video>_closing_<pair>_v<NN>_<size>.<ext>`: the still as `…_still.png`, the draft as `…_480p.mov` and the finish as `…_1080p.mov`, all saved into the Assets folder. For example: `mn_parents_closing_plushduo_v01_1080p.mov`, `mn_friends_closing_skiduo_v01_1080p.mov` and `mn_smb_closing_shopduo_v01_1080p.mov`.
- In the tool, add a scene beat right before the end card, with no dialogue and speaker labels off. Import the closing take into it, and set its Trim in to 24 frames and its length to 96 frames, the rest of the clip. A shorter beat works as long as it ends inside the held smile, after the clip's frame 84. The end card follows on the same white, so the cut lands clean. Through the MCP tools, `muse_import_asset` with `assignToBeatId` and `plateTrimInFrame: 24` does the import and the trim.
- Check it in 9:16 and 4:5: both Jollys stand inside the middle half of the frame, so the re-layout keeps them whole.
- The end card's mark shows avatars cropped to circles, so the full-body still doesn't go there.
- One closing take serves every language: the shot has no text, and the end card carries the translated line. The Japanese cuts use the same pairs, so they reuse the same closing takes.
- The delivery note for a closing take gives the row and node names, the still and video file names, the pose, and one line on anything still off.

## 11. Changes vs Weave skill

Everything else in sections 1 to 5 is the Weave skill word for word.

1. **One motion Prompt per scene take.** Was: "All rows share one motion Prompt." Now each scene take has its own beat motion Prompt, in the column between GPT Image 2.5 and Seedance 2.5, and the shared Swap motion prompt stays with the quiet takes already wired to it. Why: each scene's bubbles land at different moments, and the characters have to react to them.
2. **New template: Beat motion prompt.** It keeps every sentence of the Swap motion prompt and adds a still first second, one timed sentence per beat, talking with head nods and mitten paws with closed mouths, and a sound line. Why: reactions on cue. The tool trims the first second through the scene's Trim in, and the last plate jumped in its first frames.
3. **Duration from the beat sheet.** The skill says to set duration on the node; the canvas's Seedance nodes are still on auto. Set it to the beat sheet's duration: 10 seconds for the current 7-second scene. Why: beat times only hold if the clip length is fixed.
4. **Take rows.** A new scene for a pair with a passing swap gets a row with only a motion Prompt and a Seedance 2.5, fed by that swap, instead of a duplicated row. Why: rerunning a swap makes a new frame, and the approved look would drift between the vignette and the hero.
5. **Timing review before the finish.** Steps 5 and 6 now send the 480p draft through the Muse chat tool, and fix a missed beat by rewriting its sentence and rerunning the same Seedance node. Why: we were flying blind between Weave and the tool. The finish keeps the draft's timing, so the review holds.
6. **Draft check**, after the frame check. Why: the tool needs a still first second, white edges in every frame, a locked camera and beats on time.
7. **Sound line.** Generate audio stays on, but the motion prompt asks for room tone with no voices. Why: the bubbles carry the words, in several languages, and generated speech would fight them. The tool leaves plate audio out unless a render asks for it.
8. **Environment plates group.** Rows of still Prompt, GPT Image 2.5 with no image inputs, loop Prompt, and Seedance 2.5 with the still as start and end image. Why: the phone backgrounds have no characters, so the swap templates don't apply; the row shape and spacing stay the same.
9. **Optional end image.** Wiring the swap into Seedance's end image pins the last frame to the starting pose. Why: a settled last frame for the tail, if a take drifts. It's off by default.
10. **Delivery.** File names, the Assets folder and a delivery note. Why: the tool's import needs names it can trace to a video, scene, pair and take.
11. **Guardrails** from the launch brief, added to section 1: no brands, no humans, no UI or text, and "connect" in public copy.
12. **Closing portraits group.** New rows of Closing still Prompt, GPT Image 2.5, Closing motion Prompt and Seedance 2.5, one per pair, at a fixed 5 seconds. Here image 1 is the pair's passing swap rather than the master frame, and image 2 is the character sheet. Why: Eric asked for the characters to end standing together, hugging or smiling. The swap templates edit the co-working master frame, which always has the table and chairs, so the closing needs its own prompts, and the passing swap carries the exact outfits and faces into it.

## Appendix: live canvas check

A read-only look at the "Muse Network" Weave workflow on Dec 5, 2026. Nothing was run, built or changed.

- **Groups** match the skill: References (two Jolly character sheets, Jolly hero frontal, Jolly hero model sheet, Jolly DNA style ref, Prop style sheet, Reference frame, Screenshot ref 1 and 2), Character refs (Punk fox, Black cat, Astronaut hamster, Scientist dog, Robot, Cactus) and Co-working character swaps.
- **Rows** match: fox and cat, hamster and dog, robot and cactus, and two styled Jollys, at y 30, 830, 1630 and 2430. Columns sit at x 30, 680 and 1980, with the shared Swap motion prompt alone at x 1330, y 830, feeding all four Seedance nodes. Its text matches the skill word for word.
- **Nodes:** "Swap to …" Prompts; "… swap" GPT Image 2.5 nodes at Max, landscape_16_9, PNG; and "… video" Seedance 2.5 image-to-video nodes with Draft on, 480p, audio on, MOV output and duration on auto.
- **The approved plush duo** is the Two Jollys row. Its swap prompt is the template with the outfits above and an accessories sentence tailored to them. Its selected video is the approved 3852×2152 plate.
- **Master frame:** Character refs has no Co-working master frame node, and no swap node shows image 1 connected. If the master frame isn't attached inside the nodes, add it to Character refs and wire it into image 1 before a new row runs.
- **Swap size:** every selected swap frame is 1088×608, the size the frame check fails, including the plush duo's. The pickup take can reuse it to keep the approved look, since the tool trims the first second where the start frame shows. Or the swap can be rerun at full size first, and its look approved again.
- **Reference frame,** in References, isn't the master frame. It shows Jolly and a pink unicorn, with a cat logo on the laptop. It's unwired; keep it out of the swaps.
