# Beat sheet: `mn_friends_skitrip_beats_v01`

> **Beat sheet mn_friends_skitrip_beats_v01**: friends / skitrip / skiduo. Project `close-friends-ski`, revision 1, `en-US` (also reused for Act 2 of `hero-60s-parents-friends`).
> 24 fps. Handle 1.0 s (24 frames), trimmed by the tool. Scene 7.0 s (168 frames). Duration 10 s (240 frames), set on the Seedance node.
> Left: Your Muse (`muse-a`, Jollybot). Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf; types on the laptop.
> Right: Priya's Muse (`muse-b`, Nomos). Jolly wearing a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top; writes in the notepad with the pen.
> Closing: mn_friends_closing_skiduo_v01, standing together (celebrate). A separate 5 s take (120 frames) with the same 1.0 s handle, not timed to bubbles.
> Delivery files: `mn_friends_skitrip_skiduo_v01_480p.mov` (draft) → `mn_friends_skitrip_skiduo_v01_1080p.mov` (finish).
> Closing files: `mn_friends_closing_skiduo_v01_still.png` (still) → `mn_friends_closing_skiduo_v01_480p.mov` (draft) → `mn_friends_closing_skiduo_v01_1080p.mov` (finish).

## Cue table

| Clip time | Frame | Cue | Who | Bubble, never rendered | Reaction | Meanwhile |
| --- | --- | --- | --- | --- | --- | --- |
| 1.21 s | 29 | 5 | left | Which weekend works for Priya to ski? | turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture | keeps writing, then looks up |
| 3.29 s | 79 | 55 | right | Jan 22–24! She's free all weekend. | looks up at the left character, nods eagerly and gives a little excited bounce in its chair | listens and nods once |
| 5.29 s | 127 | 103 | left | Booked: a cabin by the slopes. | squints happily, bounces once in its chair and turns back to the laptop | smiles |
| 6.50 s | 156 | 132 | both | heart react | the right character presses both mitten paws to its chest and sways happily from side to side, while the left character bounces once with happy squinting eyes | |
| 7.50 s | 180 | 156 | both | hold | both settle back into their work and hold still | |

## JSON

```json
{
  "kind": "muse-beat-sheet",
  "version": 1,
  "id": "mn_friends_skitrip_beats_v01",
  "project": "close-friends-ski",
  "projectRevision": 1,
  "locale": "en-US",
  "video": "friends",
  "scene": "skitrip",
  "pair": "skiduo",
  "fps": 24,
  "handle": { "sec": 1.0, "frames": 24 },
  "sceneLength": { "sec": 7.0, "frames": 168 },
  "duration": { "sec": 10, "frames": 240 },
  "cast": {
    "left": {
      "participant": "muse-a",
      "label": "Your Muse",
      "look": "Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf",
      "action": "types on the laptop"
    },
    "right": {
      "participant": "muse-b",
      "label": "Priya's Muse",
      "look": "Jolly wearing a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top",
      "action": "writes in the notepad with the pen"
    }
  },
  "beats": [
    {
      "id": "ski-1",
      "type": "line",
      "cueFrame": 5,
      "frame": 29,
      "sec": 1.21,
      "speaker": "left",
      "text": "Which weekend works for Priya to ski?",
      "reaction": "turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture",
      "listener": "keeps writing, then looks up"
    },
    {
      "id": "ski-2",
      "type": "line",
      "cueFrame": 55,
      "frame": 79,
      "sec": 3.29,
      "speaker": "right",
      "text": "Jan 22–24! She's free all weekend.",
      "reaction": "looks up at the left character, nods eagerly and gives a little excited bounce in its chair",
      "listener": "listens and nods once"
    },
    {
      "id": "ski-3",
      "type": "line",
      "cueFrame": 103,
      "frame": 127,
      "sec": 5.29,
      "speaker": "left",
      "text": "Booked: a cabin by the slopes.",
      "reaction": "squints happily, bounces once in its chair and turns back to the laptop",
      "listener": "smiles"
    },
    {
      "id": "ending",
      "type": "gesture",
      "gesture": "heart-react",
      "cueFrame": 132,
      "frame": 156,
      "sec": 6.5,
      "speaker": "both",
      "reaction": "the right character presses both mitten paws to its chest and sways happily from side to side, while the left character bounces once with happy squinting eyes"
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
    "id": "mn_friends_closing_skiduo_v01",
    "pose": "celebrate",
    "handle": { "sec": 1.0, "frames": 24 },
    "duration": { "sec": 5, "frames": 120 },
    "action": { "sec": 1.2, "frame": 29 },
    "hold": { "sec": 3.5, "frame": 84 }
  }
}
```

## Ready-to-paste Weave prompts (Row: Ski Jollys, y = 4030)

### 1. Swap Prompt (`Swap to ski Jollys` → GPT Image 2.5, Max, `landscape_16_9`, image 1 = master frame, image 2 = Jolly character sheet)

```
Edit image 1, a soft 3D co-working scene. Completely remove both original characters, the paintbrush and the snow globe, including every part of them: their bodies, their thin cream stick arms and hands, and their thin cream stick legs with round ball feet under the table. None of the original thin legs or round feet may remain anywhere. In their place, seat two copies of Jolly from the character sheet in image 2: a chubby, rounded fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, small black dot eyes, a tiny smile, rosy pink cheeks, short stubby furry arms and short stubby legs. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. Style the two Jollys differently. Left chair: Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf; she rests her mitten hands on the laptop keyboard as if typing. Right chair: Jolly wearing a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top; she holds the pen pressed between her mitten hands and writes in the notepad. The only legs visible under the table are the two Jollys' short stubby cream fur legs. Every accessory sits physically correctly on its wearer: ski goggles rest snugly around the charcoal knit beanie above the brow with their strap wrapping around the outside of the beanie and disappearing behind the head, never piercing or sinking into the head or face; beanies sit on top of the head and scarves and jackets wrap around the round body, never through it. The laptop is plain and unbranded: its lid is a clean, smooth surface with no logo, emblem or markings. Keep everything else unchanged: the round wood table, blue chairs, mug, notepad, books, plant, camera angle, framing, warm soft studio light and subtle contact shadows. Seamless pure white background. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

### 2. Beat Motion Prompt (`Ski trip beat motion` → Seedance 2.5, duration `10` s, 24 fps, Draft 480p → Finish 1080p, audio on)

```
The two characters work diligently: the left one types on the laptop, the right one writes in the notepad, with small natural movements and occasional glances. The clip runs 10 seconds. For the first 1.0 second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. At 1.2 seconds, the left character turns to the right character and asks a question, lifting one mitten paw in a small explaining gesture, while the right character keeps writing, then looks up. At 3.3 seconds, the right character looks up at the left character, nods eagerly and gives a little excited bounce in its chair, while the left character listens and nods once. At 5.3 seconds, the left character squints happily, bounces once in its chair and turns back to the laptop, while the right character smiles. At 6.5 seconds, the right character presses both mitten paws to its chest and sways happily from side to side, while the left character bounces once with happy squinting eyes. From 7.5 seconds to the end, both settle back into their work and hold still. They talk only with small head nods and mitten-paw gestures; their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone, keyboard taps and pen scratches only, with no voices, speech or music.
```

## Closing shot (Row: ski duo in Closing portraits, y = 830)

Standing together, `celebrate`: an excited shoulder hug with cheerful bounces, right before the end card. Skill section 10.

### 3. Closing still Prompt (`Closing still Prompt` → GPT Image 2.5, Max, `landscape_16_9`, image 1 = the passing `Ski Jollys swap`, image 2 = Jolly character sheet)

```
Use image 1, a soft 3D co-working scene, as the reference for the two Jollys only: their faces, fur, outfits and accessories. Make a new image of the same two Jollys standing together on seamless pure white, with no table, no chairs, no laptop and no other props. They are two copies of Jolly from the character sheet in image 2: a chubby, rounded fuzzy creature covered head to toe in soft cream shaggy fur, with a smooth pale face patch, small black dot eyes, a tiny smile, rosy pink cheeks, short stubby furry arms and short stubby legs. Match the sheet exactly in face, fur, colors and proportions. Jolly's hands are rounded, mitten-like fur nubs exactly as in the sheet's arm detail: no fingers, no thumbs, no claws, no separated digits of any kind. On the left stands Jolly wearing a cool cropped denim jacket covered in colorful enamel pins, a mint knit beanie with a little pom-pom and a chunky rust-orange knit scarf; on the right stands Jolly wearing a puffy cherry-red ski jacket and a charcoal knit beanie with plain amber ski goggles pushed up on top; every outfit and accessory is exactly as in image 1. They stand close together in an excited shoulder hug, each with one stubby mitten arm around the other's shoulders, beaming with happy squinting smiles. Show them full body, from the tops of their heads to their stubby feet, standing close together side by side in the center of the frame, a little below the middle, with generous empty white space above their heads. Both Jollys' short stubby cream fur feet stand flat on the ground, with soft, subtle contact shadows beneath them. Every accessory sits physically correctly on its wearer: ski goggles rest snugly around the charcoal knit beanie above the brow with their strap wrapping around the outside of the beanie and disappearing behind the head, never piercing or sinking into the head or face; beanies sit on top of the head and scarves and jackets wrap around the round body, never through it. Warm soft studio light. Seamless pure white background from edge to edge, with no floor line or horizon. Both faces clearly visible, nothing cropped, no added text, logos or watermarks.
```

### 4. Closing motion Prompt (`Closing motion Prompt` → Seedance 2.5, duration `5` s, 24 fps, Draft 480p → Finish 1080p, audio on)

```
The two characters stand together on seamless pure white. The clip runs 5 seconds. For the first 1.0 second both hold the exact poses of the reference image, perfectly still except for gentle breathing, so the first frame matches the reference image exactly. At 1.2 seconds, both give two cheerful little bounces on their stubby feet and squeeze their excited shoulder hug a little tighter, with happy squinting smiles. From 3.5 seconds to the end, both settle into a warm, held smile and hold still, standing close together. They stay standing in place side by side, and their mouths stay small closed smiles. Locked-off static camera: keep the framing identical to the reference image, no zoom, no push-in, no dolly, no pan, no camera movement at all. Both characters keep their exact look, outfits, accessories and proportions throughout; plush characters move with rounded mitten paws and never show fingers. Seamless pure white background and soft studio light throughout. No text. Sound: soft room tone only, with no voices, speech or music.
```

In the tool: import `mn_friends_closing_skiduo_v01_1080p.mov` into a no-dialogue scene beat right before the end card, with speaker labels off, Trim in 24 frames and a length of 96 frames.
