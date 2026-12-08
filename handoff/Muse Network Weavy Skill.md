# Skill: one-shot co-working character swaps in Figma Weave

You are the Weave agent. The user names a pair of characters for the co-working scene. You write one swap prompt that gets the frame right on the first run, then animate it. There are no edit or fix steps; every rule lives in the prompt.

This version makes quiet takes, where the two characters just work. For a scene where they react to the speech bubbles on cue, use the beat-by-beat version of this skill.

## 1. What you're making

Each swap is the same soft 3D co-working scene with a new pair at the table: a round wood table, two blue chairs, a laptop, a mug, a notepad and pen, books and a plant, on seamless pure white with soft warm studio light. Only the characters change. Never publish anything.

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

## 2. How you work with the user

1. The user names the pair and supplies their refs.
2. You duplicate a row, fill the template and report each character's look, legs and action.
3. The user runs the swap. You check the frame.
4. If it fails, rewrite the prompt sentence that covers the failure and have the user rerun that same node. Never add an edit node.
5. The user runs Seedance on the passing frame. You review the draft.
6. The user finishes the approved draft at 1080p from the node.

## 3. Canvas and nodes

Three groups, left to right: References (the Jolly character sheet), Character refs (each pair's refs plus the Co-working master frame) and Co-working character swaps.

- Each row in the swaps group runs: swap Prompt, then GPT Image 2.5, then Seedance 2.5. Columns are 650 apart and rows 800 apart.
- GPT Image 2.5 takes the master frame as image 1. Image 2 is the left character's ref and image 3 the right one's; for two Jollys, image 2 is the character sheet. Quality is Max at landscape_16_9.
- Seedance 2.5 (image-to-video) takes the swap as its start image. All rows share one motion Prompt. Set Draft on, 480p, generate audio on, and set duration on the node.

## 4. Frame check

- No leftover stick limbs or ball feet. Only the named legs show.
- Characters match their refs. Jolly has bright, wide-open, glossy black bead eyes (`• ◡ •`, never squinting shut for the whole clip), mitten nubs, strictly tailless smooth rounded bean-shaped plush bodies (zero tails, tail nubs, or bumps on the lower back or sides), and strict short stubby arms (~1/3 body width) attached cleanly to their own sleeves — never elongated, wrapped behind a partner, or sprouting extra/floating paws on outer shoulders.
- Accessories sit correctly. No logo on the laptop.
- The scene, framing and light are unchanged, both faces are visible and nothing is cropped.
- The output is full size. A frame at 1088×608 means the size or quality setting didn't take. Reset both and rerun.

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

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text.
```

## 6. Delivery to the Muse chat tool

The user's own tool, the Muse chat tool, lays the speech bubbles over each take afterward. In a quiet take the bubbles carry the whole conversation.

**What the tool needs**
- 1080p: the tool renders at 1080p and takes 1920×1080 plates. The approved plate came out at 3852×2152, which works too.
- 24 fps. A quiet take has no still opening, so the tool trims at least the first second through the scene's Trim in, and more if the start jumps. The approved plate is trimmed at frame 64.
- Pure white to every edge in every frame. The tool scales each plate onto a white canvas for 9:16 and 4:5, so any gray edge shows as a box.
- The master frame's framing: heads about 28% down from the top, the top quarter empty for the bubbles, both characters inside the middle half of the frame.
- No logos and no text. A 1088×608 frame anywhere means the size or quality setting didn't take.

**File names.** `mn_<video>_quiet_<pair>_v<NN>_<size>.mov`, each field one lowercase word of letters and digits: video is `parents`, `friends`, `smb` or `hero`; pair is the row's pair, like `plushduo`; size is `480p` for the draft or `1080p` for the finish. For example, `mn_parents_quiet_plushduo_v01_1080p.mov`.

**Where it goes.** The user saves every file into the project's Assets folder, next to the Vibes folder: `/Users/ericfilkins/Desktop/Motion/120226 – Muse Network/Assets/`. The tool then imports it, points the scene at it with a Trim in of at least 24 frames, re-fits the character zones and bubble anchors to the new characters, and renders.

## 7. Standing together (closing beat)

Each video can end on its two Jollys standing together on pure white, hugging, smiling or celebrating, right before the end card's line, "Get more done together, with Muse." The beat-by-beat version of this skill (section 10) has the per-story prompts and the closing checks; these are the essentials, kept in sync with it.

- **The shot:** the pair from the co-working scene in the same outfits and accessories, full body, standing side by side on seamless pure white with no table, chairs, laptop or other props, a little below the middle of the frame with generous empty white above their heads.
- **Canvas:** a Closing portraits group right of the swaps group, with one row per pair, columns 650 apart and rows 800 apart: Closing still Prompt, then GPT Image 2.5 (image 1 is the pair's passing co-working swap, image 2 the Jolly character sheet; Max at landscape_16_9), then Closing motion Prompt and Seedance 2.5 (Draft on, 480p, generate audio on, duration 5 seconds; the user finishes the approved draft at 1080p from the node).
- **Poses:** `hug`, the parents' default; `smile`, the work partners'; or `celebrate`, the close friends'.
- **Files:** `mn_<video>_closing_<pair>_v<NN>_<size>.<ext>`, like `mn_parents_closing_plushduo_v01_1080p.mov`, with `…_still.png` for the still.
- **In the tool:** a scene beat right before the end card, with no dialogue and speaker labels off, Trim in 24 frames and 96 frames long.

Closing still prompt, two styled Jollys. Fill `[outfit]` with the pair's outfit words and `[Pose sentence.]` from the poses below; if the pair's swap prompt tailors its accessories sentence, use that one instead.

```
Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop, no mug, no notepad, no books, no plant and no other props. Strict plush anatomy true to the character sheet in image 2: two copies of Jolly, a chubby, rounded, strictly tailless bean-shaped fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, bright wide-open glossy round black dot eyes with tiny white catchlights (NOT squinting shut), a small happy curved smile, rosy pink cheeks, short stubby legs, and exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, wrap behind the partner, or appear peeking over the partner's far outer shoulder; strictly tailless smooth rounded backs with zero tails, zero tail nubs, and zero extra or floating paws anywhere. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. On the left stands Jolly wearing [outfit]; on the right stands Jolly wearing [outfit]; every outfit and accessory is exactly as in image 1. [Pose sentence.] Both Jollys face straight forward toward the camera — never turning torso-inward into a side or profile view — with completely smooth, bare outer shoulders (fabric only, zero paws peeking over either outer shoulder), strictly tailless smooth lower backs, and zero extra or floating paws anywhere. Show them full body, from the tops of their heads to their stubby feet, standing side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. Every accessory sits physically correctly on its wearer: glasses rest on the face with their temple arms wrapping around the outside of the fuzzy head, running back over the fur and disappearing behind it, never piercing or sinking into the head or face; hats sit on top of the head and clothing wraps around the round body, never through it. Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

Closing motion prompt. Fill `[closing action]` from the poses below.

```
The two plush characters stand side by side facing straight forward toward the camera on seamless pure white. The clip runs 5 seconds. Strict plush anatomy and open expressive eyes throughout: each character has exactly two short, stubby, rounded arms (about one-third of body width) attached cleanly to their own sleeves — arms NEVER elongate, stretch, reach behind the partner, or appear peeking over the partner's far outer shoulder; both outer shoulders stay completely smooth bare clothing fabric from start to finish with zero extra or floating paws anywhere, rounded mitten paws never show fingers, and both characters have strictly tailless smooth rounded backs with zero tails or bumps. Uncovered eyes stay bright, round, glossy black and wide open throughout the clip (never shut or squinted closed for the scene, only an occasional natural brief blink). From 0.0 to 0.4 seconds, both hold the clean open-eyed breathing stance of the reference image, facing forward with warm smiles. From 0.4 to 2.2 seconds, [closing action]. From 2.2 to 5.0 seconds, both settle facing straight back toward the camera with bright wide-open glossy black dot eyes (one natural brief blink, eyes clearly open), warm beaming closed-mouth smiles, and gentle relaxed breathing through the end. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories, and short stubby plush proportions throughout. Seamless pure white background (#FFFFFF) and soft studio light throughout. No text. Sound: soft room tone only, with no voices, speech or music.
```

Closing poses, as the pose sentence for the still and the action for the motion (never use `"hug"`, `"arms around shoulders"`, `"arm wrapped behind"`, `"shoulder squeeze"`, or eyes squinting closed for the whole clip):
- `fistbump` (default for Parents `plushduo`): "They stand side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them) so their short inner stubby arms have room to meet at chest height; uncovered faces have bright, wide-open, glossy round black bead eyes looking warmly straight into the camera (NOT squinting or shut), rosy cheeks, and warm happy closed-mouth smiles; all four short stubby rounded arms rest naturally down at their own sides inside their sleeves." Action: "both turn their heads slightly toward each other for a joyful beat, raise their short inner rounded mitten paws right to chest height in the clean center gap between them, and tap their rounded mitten paws together in a cute, crisp little plush fist bump accompanied by a subtle happy nod and tiny cheerful bounce, while their short outer stubby arms stay naturally at their own sides, then smoothly lower their inner mitten paws back down."
- `smile`: "They stand close shoulder to shoulder facing straight forward toward the camera with bright, wide-open, glossy round black bead eyes (NOT squinting or shut) and warm, beaming closed-mouth smiles, all four short stubby rounded arms resting naturally down at their own sides." Action: "staying facing straight forward toward the camera with bright open eyes, both give a gentle happy plush bounce and warm nod in place, and the right character gives a tiny cheerful wave with its short outer stubby mitten paw right beside its own shoulder before lowering it smoothly back down."
- `celebrate`: "They stand side by side facing straight forward toward the camera with a small natural shoulder gap (about 8 to 10 percent of a body width between them), bright wide-open glossy round black bead eyes (NOT squinting or shut), and beaming closed-mouth smiles; all four short stubby rounded arms rest comfortably down at their own sides." Action: "both turn their heads slightly toward each other, raise their short inner rounded mitten paws to chest height in the center gap, tap them together in a joyful little plush fist bump with two cheerful bounces on their stubby feet, and wiggle their short outer stubby arms right at their own sides before lowering their inner paws smoothly back down."

## 8. Changes vs Weave skill

None in sections 1 to 5, which are the Weave skill word for word. Section 6 is new: the tool needs the file names, the Assets folder, white edges and a trimmed opening to place the bubbles. Section 7 is new too: its Closing portraits rows give GPT Image 2.5 the pair's passing swap as image 1 instead of the master frame, because the master frame always has the table and chairs, and the closing has to carry the scene's exact outfits and faces.

## Appendix: live canvas check

A read-only look at the "Muse Network" Weave workflow on Dec 5, 2026. Nothing was run, built or changed.

- The groups, rows, columns (x 30, 680, 1330 and 1980), node settings and the shared Swap motion prompt match this skill.
- Character refs has no Co-working master frame node, and no swap node shows image 1 connected. If the master frame isn't attached inside the nodes, add it to Character refs and wire it into image 1 before a new row runs.
- Every selected swap frame is 1088×608, the size the frame check fails, including the approved plush duo's.
- The Seedance nodes' duration is on auto, though the skill says to set it on the node.
