# 3D phone model for the WebGL follow-up

**For:** Eric Filkins · **Researched:** Saturday 2026-12-05 · **Scope:** research only. Nothing was bought or downloaded, and no code was changed.

> **Read this first: what was and wasn't verified.** On 2026-12-05 both web tools available to me, web search and page fetch, returned "blocked by your team admin." I retried each once, including a page fetch that explicitly requested approval, and got the same admin block. Because it's an admin policy rather than an approval prompt, I didn't try to get around it with other tools. As a result, **no marketplace page, license page, or price was opened today, including your TurboSquid listing.** Marketplace and license details below come from my knowledge of these sites up to roughly 2025, and they may have changed. Project requirements were read from the repo today.
>
> ✅ verified today from project files · 🟡 prior knowledge, not re-checked today · ❓ unknown; has to be read off the page

## 1. Bottom line

**Your TurboSquid model ("iPhone 18 Pro Silvery", #2621305): don't buy it for these videos.** I couldn't open the page, so its license type is **unverified**. But TurboSquid normally marks models of real branded products "Editorial Uses Only" 🟡, and a model sold as "iPhone 18 Pro" is very likely marked that way. Editorial-only models can't be used in advertising or promotion, and the launch social videos, the Newsroom post, and the YouTube hero are all promotion. Even if the listing turns out to carry TurboSquid's standard Royalty Free License, it's a model of an Apple product. That license covers the artist's mesh, not Apple's trademarks or the iPhone's look, and the demo brief's guardrails say "no brands" and "no IP" ✅.

**Recommendation:** use a **generic, unbranded flagship phone** built to our exact display aperture, either owned by the company or under a true royalty-free commercial license. Ranked:

1. **Pick: a custom generic device**, commissioned or built in-house. Estimated at $2k–$6k from an outside product-visualization modeler, or about 3–5 days in-house. The company owns it, it has no third-party marks, and it matches our 393:852 screens exactly.
2. **Backup: an off-the-shelf generic smartphone model under a standard royalty-free license** from TurboSquid, CGTrader, or Fab (typically $20–$150 🟡), refined in Blender for 1–3 days.
3. **Only if legal and brand approve showing an iPhone:** a premium iPhone model from a device specialist such as Squir or Hum3D (typically $30–$100 🟡), under a commercial, non-editorial license, with all Apple marks removed and shown only front-on and in three-quarter view.

**Two-minute check you can do now:** open the listing and read the license line next to the price. If it says "Editorial Uses Only", the model can't be used for these videos. Either way, screenshot it for the record.

## 2. What the project requires (✅ read from the repo today)

- **Apple.com is the benchmark, not the source.** The handoff says: "Use Apple.com’s iPhone product renders as the quality benchmark, not as a source of assets or branding," and "Use an approved iPhone model and keep third-party marks out of frame." (`Docs/muse-chat-tool-handoff.md`)
- **The brief's guardrails are stricter.** The demo brief rules out "third-party brands, copyrighted material or real Instagram profiles," and its guardrails list "No PII, no IP" and "No brands, real IG profiles, etc" (`Docs/Demo brief_ Muse Connections + Shared Spaces.pdf`). The handoff's "approved iPhone model" conflicts with the brief's "no brands, no IP," and settling that conflict is the first question for legal and brand (section 5).
- **"Social, not paid ads" is still commercial use.** The brief notes "These will be used for social, not paid ads." The deliverables are assets for the Newsroom post and social announcements (brief), plus a 60-second hero for the Newsroom post and YouTube (Dec 3 notes). All of them promote Muse, so treat licensing as commercial or promotional use, not editorial.
- **AI-first production.** The brief asks for the videos to be "made with AI wherever possible." If phone renders could pass through AI tools, the model's license has to allow that. Some marketplaces now restrict AI use 🟡.
- **Screen assets.** The Figma export `assets/figma/space/space_8-702@3x.png` is 1179×2556 (393×852 pt at 3x) and has **no iOS status bar or Dynamic Island baked in**. The camera cutout therefore comes from the device model, so a generic punch-hole design works. The captures `space-capture-a.jpg` and `space-capture-b.jpg` are 945×2048, the same aspect ratio.
- **The placeholder already encodes the target aperture:** exactly 393:852, a 55 pt corner radius, and a 126×37 pt island 11 pt from the top (`src/compositions/device/geometry.ts`).
- **Renderer.** Playwright captures `render.html` with the viewport at format size (1080×1920, 1920×1080, 1080×1350), `deviceScaleFactor` 1, and 24 fps by default. `setFrame()` waits on the `delayRender`/`continueRender` readiness registry, with a 30-second timeout per frame. Screen recordings are pre-extracted to per-frame PNGs (`CONTRACT.md`, `src/render-page/main.tsx`, `src/engine/readiness.ts`).
- **Timing.** Final delivery is 12/9 and launch is 12/10. The handoff calls the 3D phone "the follow-up, not a launch dependency," so plan it for post-launch drops, not the 12/7 review cut.

## 3. Your TurboSquid listing

URL: https://www.turbosquid.com/3d-models/3d-iphone-18-pro-silvery-2621305. **Not opened; web access was blocked on 2026-12-05.**

| What you asked about | Status |
|---|---|
| Price | ❓ |
| Formats | ❓ |
| Poly count | ❓ |
| Textures, resolution, PBR workflow, materials | ❓ |
| Separate screen mesh with clean 0–1 UVs | ❓ Device models usually have a separate screen object 🟡, but UV quality varies. |
| Rig or animation | ❓ Phone models are rarely rigged, and we don't need a rig because we animate the whole object. |
| CheckMate certification | ❓ CheckMate Pro is TurboSquid's check for clean quad topology, UVs, and real-world scale 🟡. It's a good sign if present. |
| Quality from preview renders and wireframes | ❓ Not seen. |
| **License** | ❓ **Unverified. Very likely "Editorial Uses Only"** (reasoning below). |

### The license

- 🟡 TurboSquid uses an **"Editorial Uses Only"** designation for models that depict real-world brands, products, or trademarks. It appears on the product page next to the license. Branded phone models, iPhones included, are routinely marked this way, so I infer that a listing titled "iPhone 18 Pro" very likely is too.
- 🟡 **What editorial means at TurboSquid (paraphrase, not a quote):** an editorial-only model may be used only in editorial contexts, meaning news, commentary, documentary, or education about newsworthy or public-interest subjects. It may not be used in advertising, promotion, merchandising, or other commercial uses.
- 🟡 **TurboSquid's standard Royalty Free License doesn't cover third-party rights either.** It licenses the artist's model, not the trademarks or designs the model depicts, and clearing those is the buyer's responsibility.
- **The exact quotes are still outstanding.** You asked for the exact license wording, and I couldn't retrieve it today. To finish this section, screenshot the listing's license line, open TurboSquid's license (linked from the listing; historically at https://blog.turbosquid.com/turbosquid-3d-model-license/ 🟡), and paste its editorial and third-party-IP sections here.

### Fit, even if the license were commercial

- **It reads as an iPhone from the front.** The logo is on the back, but the front still shows Apple's Dynamic Island and button layout. That conflicts with the brief's "no brands, no IP" rule unless legal approves.
- **Accuracy depends on when it was built.** If it was modeled from pre-announcement leaks, proportions and details may be off. Check the publish date and whether the description cites official dimensions. ❓
- **The aperture won't quite match our screens.** Recent Pro iPhones use a 402×874 pt display 🟡 (iPhone 18 Pro: ❓), while our screens are 393×852. The aspect ratios differ by about 0.3%. Either re-lay out the DOM screen at the model's size, or scale uniformly to cover and crop about 0.3%. Never stretch.

### What to look at on the page (about 2 minutes)

1. The license line next to the price. If it says "Editorial Uses Only", stop there.
2. The spec block: formats, polygon and vertex counts, quads or tris, textures, materials, UV mapping (and whether the unwrapped UVs are non-overlapping), rigging or animation, and CheckMate level.
3. The previews and wireframe. Look for dense, even edge loops on the bevels; the screen, cover glass, and camera cutout as separate objects; and no shading artifacts on flat faces.
4. The publish date, and whether the description says it was built from official dimensions.

## 4. Alternatives

### 4.1 How the marketplaces license branded and generic models (🟡 unless marked)

| Marketplace | Branded product models (e.g. iPhone) | Generic models | Notes for us |
|---|---|---|---|
| TurboSquid (Shutterstock) | Usually "Editorial Uses Only" | Standard Royalty Free License; commercial use allowed | CheckMate Pro is a useful quality signal. Ask procurement about any enterprise agreement. |
| CGTrader | "Editorial" license on brand models | Royalty Free license; commercial use allowed | Some listings use a "no AI" license variant. |
| Sketchfab Store | Had separate Standard and Editorial licenses | — | Epic announced in 2024 that the store would move into Fab; verify its current state. Free Sketchfab models are often CC-BY, which requires a credit and grants no trademark rights. |
| Fab (Epic) | ❓ | Tiered commercial licenses; check which tier a large company needs | Listings that came from Sketchfab often offer glTF/GLB downloads. |
| Squir | ❓ (own-site license) | — | Device specialist known for accurate geometry and separate screen objects. |
| Hum3D | ❓ own-site license; editorial when resold on TurboSquid or CGTrader | — | Real-product specialist (cars, gadgets); sells many formats. |
| ArtStation Marketplace | ❓ | Standard and Extended licenses; larger companies may need Extended | Few product-visualization phones. Epic planned to fold it into Fab. |
| Superhive (formerly Blender Market) | ❓ | License set per product; royalty-free is common | Blender-native device mockup kits. |
| BlenderKit | ❓ | Royalty-free or CC0 | Generic phones exist; quality varies. |

### 4.2 Finalists

**Option A: custom generic device, commissioned or built in-house (pick).**

- **Link:** none yet. Sources are an outside product-visualization modeler, a CG vendor the company already uses, or an internal 3D artist.
- **Price:** estimated at $2k–$6k externally (roughly 20–40 hours of hard-surface modeling and look development), or 3–5 days in-house. This is an estimate, not a quote.
- **Formats:** specify `.blend` and `.glb`, plus `.fbx` for portability.
- **Poly count:** 150k–500k triangles after subdivision is applied.
- **Textures:** 2K–4K PBR maps (base color, occlusion/roughness/metallic, normal), with Principled BSDF materials only.
- **Screen-UV readiness:** built to spec. The display is a flat mesh at exactly 393:852 with a corner radius equal to 55 pt, mapped with planar 0–1 UVs, and the cover glass and camera cutout are separate objects (Appendix A).
- **glTF/WebGL:** native.
- **License:** work-for-hire or full IP assignment to the company. It has no third-party marks by design and can be reused across future launches.
- **Risks:** 1–2 weeks of calendar time including procurement. Quality depends on the artist, so attach the acceptance criteria in Appendix A.

**Option B: off-the-shelf generic smartphone plus refinement (backup).**

- **Where:** search TurboSquid, CGTrader, Fab, and Superhive for "generic smartphone", "modern smartphone", or "smartphone punch hole". Keep only listings whose license line doesn't say editorial.
- **Price:** typically $20–$150 🟡.
- **Formats, poly count, textures, and screen UVs:** these vary by listing, so screen each one with the checklist in 4.4.
- **glTF/WebGL:** through Blender (section 6.1).
- **License:** standard royalty-free commercial. Confirm it per listing, including any AI clause and company-size tier.
- **Work:** 1–3 days to refit the display to 393:852, tighten the bevels, and rebuild the materials.
- **Risk:** generic models rarely reach Apple-level geometry out of the box, so budget time for rework.

**Option C: premium iPhone model with branding removed (only with written legal and brand approval).**

- **Where:** device specialists such as Squir (https://squir.com) or Hum3D (https://hum3d.com) 🟡.
- **Price:** typically $30–$100 per device 🟡.
- **Formats:** usually many, including `.blend`, `.fbx`, `.max`, and `.c4d` 🟡.
- **Poly count and textures:** high detail and subdivision-ready 🟡.
- **Screen-UV readiness:** usually a separate screen object 🟡, but check the UVs.
- **glTF/WebGL:** through Blender.
- **License:** must be commercial, not editorial, and even then it grants no Apple rights. Branded models resold on TurboSquid or CGTrader are typically editorial 🟡, so buying direct from the specialist is more likely to work. Verify before buying.
- **Why it ranks third:** it has the best out-of-the-box realism, but it still reads as an iPhone from the front.

Your TurboSquid listing falls into Option C's category, but it's probably editorial, so it isn't a finalist.

### 4.3 Mockup apps as an alternate pipeline

- **Rotato** (https://rotato.app) is a Mac app for animated 3D device mockups. It exports video and image sequences, including with transparency 🟡. Its device library is mostly Apple hardware 🟡. Subscription price ❓; commercial-use terms for renders ❓.
- **Previewed** (https://previewed.app) makes 3D mockups and animated video in the browser 🟡. Transparency ❓; subscription price ❓.
- **Mockuuups Studio** (https://mockuuups.studio) makes photographic 2D mockups 🟡, so it can't do a real 3D turn.
- **Spline, Shots.so, and Jitter** are lighter browser tools. Spline can export glTF 🟡, but its stock devices are generally below this quality bar.

**Verdict:** these are fine for quick animatics but not for finals. The handoff requires "the same capture input, timeline, format layouts, and export timing as the 2D module," and these tools break that. Every UI change becomes a manual re-render, reflections get baked over the UI, the devices are mostly Apple's (the same trademark issue), and the realism falls short of the Apple.com bar. As a stopgap, the handoff's 2D workflow allows a precomposited phone asset, so a render from one of these tools could be dropped in.

### 4.4 Ten-minute screening checklist for any listing

1. The license line doesn't say editorial. Screenshot it.
2. No AI restriction conflicts with the AI-assisted workflow. Ask legal if unsure.
3. The title, description, and geometry don't copy a specific brand's design.
4. It includes `.blend` or `.fbx`. glTF is a bonus.
5. The wireframes show clean quads, support loops on the bevels, and real-world scale.
6. The screen is a separate object with its own material and UVs, ideally planar 0–1.
7. The cover glass and camera cutout are separate objects.
8. Materials are standard PBR or simple enough to rebuild. Materials made only for V-Ray, Corona, or Redshift won't carry over.
9. It has 100k–1M triangles; subdivision-ready is better.
10. The seller has a good reputation and reviews.

## 5. Licensing and trademarks in plain language

This isn't legal advice. It explains the terms and lists the questions to confirm with legal and brand.

**Editorial vs. royalty-free.** An *editorial* license lets you show something in news, commentary, documentary, or educational contexts. It doesn't let you use the model to sell or promote anything. That rules out ads, sponsored or organic brand posts, launch videos, and a company's own Newsroom content about its product. A Newsroom post sounds editorial, but it's the company promoting itself, so confirm with legal. A *royalty-free (standard)* license means you pay once and can use the model in commercial work, including advertising, without per-use fees. You still can't resell or redistribute the model, and there are usually a few banned uses, such as putting it in a logo and sometimes AI training.

**Why a commercial license on an iPhone model doesn't make it safe.** A seller can only license what they own, which is their mesh and textures. Apple's rights are separate. They include trademarks (the Apple logo, "iPhone", "Pro", "Dynamic Island"), trade dress (a product appearance that signals Apple), design rights, and the risk of implying that Apple endorses Muse. Marketplace licenses generally state that they grant no rights in third-party trademarks or brands a model depicts 🟡. Apple's published guidelines for third parties say the Apple logo can't be used in advertising or promotional materials without written permission 🟡. Removing logos lowers the trademark risk but doesn't make the device unrecognizable, and the brief's "no brands, no IP" rule is stricter than the law anyway.

**What to strip from any branded model:**

- **Back:** the Apple logo, any "iPhone" or other wordmark, regulatory text (FCC ID, CE, model numbers, "Designed by Apple in California"), and any text on the camera bump or lenses.
- **Sides:** SIM-tray engravings and any button markings. Consider removing the Camera Control button, which is distinctive to recent iPhones 🟡.
- **Front:** replace the Dynamic Island with a small punch-hole if the device has to read as generic.
- **Texture maps:** logos are often baked into normal or roughness maps as faint embossing, so check every map, not just the meshes.
- **Screen:** no iOS wallpapers, Apple app icons, or Apple UI. Show only the approved Muse UI.

**Is a generic device the safer default?** Yes. A generic device satisfies the brief as written, needs no Apple-related approvals, can come with a clean commercial license or company ownership, and can be built to our exact aperture. The trade-off is that its realism depends entirely on build quality, which is why Option A comes with a spec and acceptance criteria. Even a generic device shouldn't copy another brand's signature details, such as Samsung's camera layout or Pixel's camera bar.

**Questions for legal and brand:**

1. Is a recognizable iPhone with no logo, shown only front-on and in three-quarter view, acceptable under the brief's "no brands, no IP" guardrail, or must the device be generic? The handoff says "approved iPhone model," so who gives that approval?
2. Does the company already have an approved device asset, such as a generic 3D device or approved device photography, that we should use instead?
3. Is a standard marketplace royalty-free license acceptable for the Newsroom post, organic social, and YouTube, or do we need an enterprise or extended license with indemnification? Which company-size tier applies on Fab or ArtStation, and who holds the license?
4. Do you agree that "social, not paid ads" still counts as commercial or promotional use for licensing?
5. Do any AI clauses in model licenses matter, given the brief's AI-first production?
6. If we commission a model, what work-for-hire or IP-assignment terms do we need, and should the vendor confirm that it doesn't copy a third-party design?
7. What records should we keep? Suggested: listing screenshots from the purchase date, the license text, and the invoice.

If the answer to question 1 is that an approved iPhone is fine, note that Apple publishes App Store marketing guidelines on how developers may show Apple devices in app marketing, and those guidelines generally point to Apple-provided device imagery 🟡. Legal should confirm whether they apply, and whether a third-party 3D render complies with them.

## 6. Pipeline recommendation (brief)

### 6.1 Getting the model to GLB in Blender

- Start from the native file (`.blend` is best; otherwise FBX). Use metric units and real-world scale; a phone is about 0.15 m tall.
- Remove the marks listed in section 5, plus internal parts and anything the camera never sees.
- Apply subdivision before export, because glTF has no subdivision surfaces. Add a Weighted Normal modifier so flat faces stay flat next to the bevels. Aim for 150k–500k triangles.
- Keep separate, clearly named meshes for the frame, back, buttons, cover glass, display, and camera cutout. The renderer finds the display by name.
- **Display UVs:** project from the front view and fit the bounds to 0–1, so UV is a linear function of position. A flat mesh mapped this way can't warp, however it's triangulated. Verify with a 1179×2556 grid texture: the lines must stay straight and evenly spaced.
- **Materials:** Principled BSDF only, with any procedural nodes baked to textures. Blender's glTF exporter carries metal/roughness, normal maps, emission strength, transmission, IOR, clearcoat, and specular 🟡.
- **Textures:** PNG, 2K for body maps (the phone is at most about 1,700 px tall on screen), and 4K only for close-ups. Skip KTX2/Basis compression for hero shots.
- **Compression:** file size barely matters for a local offline tool, so skip Draco. If you do compress, use meshopt and keep UV quantization high, or leave the display mesh uncompressed, because quantized UVs can shift the screen texture.
- Validate with the Khronos glTF Validator, and inspect the file with glTF-Transform.

### 6.2 three.js in our renderer

- Add `three` and use `WebGLRenderer` rather than WebGPU, because three-gpu-pathtracer is WebGL-based.
- Add a 3D device renderer for phone beats, alongside the placeholder and image-asset devices in `src/compositions/device/`, that draws into a format-sized canvas in the phone layer. Load the GLB with `GLTFLoader` and hold `delayRender` until it's loaded. For each frame, hold readiness until that frame's screen texture is uploaded and the render, or the target sample count, is done.
- Drive the pose from the frame number, never a clock, with the same keyframes in preview and export. For the entrance, rise or slide in while the yaw eases from roughly 25–35° to 3–5° at rest. Parallax comes from real 3D motion, plus an optional slight camera drift.
- **Camera:** use a long lens, with a vertical field of view of about 15–25°, to avoid the wide-angle look. Derive the resting size from the existing per-format rest rect, so the 2D and 3D layouts agree.
- **Alpha:** use a transparent clear color, and check the silhouette for dark or light halos in the straight-alpha PNG export.
- **Editor preview:** the same scene, rasterized with MSAA at 1×, with no path tracing.

### 6.3 Look

- **Lighting:** use a CC0 studio HDRI (Poly Haven) for base reflections, plus 2–3 strip softboxes placed so long highlights travel along the frame edges as the phone turns. Put a large dark "flag" where the screen reflects at the resting pose, so the settled UI stays clean.
- **Materials (`MeshPhysicalMaterial`):**
  - **Frame metal:** metalness 1, roughness 0.2–0.35, with subtle anisotropy for brushed finishes.
  - **Chamfers:** polished, with lower roughness than the frame.
  - **Border:** glossy black.
  - **Cover glass:** in raster mode, make it a reflection-only layer, since there's nothing behind it to refract but the display. In the path tracer it can be real glass with an IOR of about 1.5.
- **Tone mapping:** use Neutral (Khronos PBR Neutral) for faithful product color, or AgX for softer highlight roll-off. The screen bypasses tone mapping (`toneMapped: false`), so the UI matches Figma.
- **Color:** set `outputColorSpace` to `SRGBColorSpace`. Color and screen textures are sRGB; data maps are linear.

### 6.4 Final-quality export

- **Start with raster export.** Supersample by accumulating 16–32 subpixel-jittered renders per frame (the `SSAARenderPass` approach), optionally at 2× and then downsampled. This removes edge crawl and sparkle on thin bevels. For motion blur, accumulate sub-frame poses across a 180° shutter while the phone moves. At rest there's no motion, so text stays sharp.
- **Add path-traced export with three-gpu-pathtracer** if raster doesn't pass the "looks photographed" check. For each frame, call `renderSample()` until it reaches a target sample count; start around 512–2,048 and tune. Use tiles to keep the GPU work per call short. Jittered samples give anti-aliasing for free, and motion blur too if poses are sampled across the shutter. Render the static hold once and reuse it, so only the entrance frames need full path tracing.
- **Composite the screen separately.** Render the display in a raster pass at full resolution without tone mapping, then add the path-traced glass reflection on top: screen = UI + reflection × matte. The path tracer packs all textures into one fixed-size texture array (1024² by default in the versions I know 🟡) and tone-maps everything, which would soften the UI and shift its colors.
- **Operations:**
  - Make the 30-second per-frame timeout configurable for this mode.
  - Render one page at a time, since pages share the GPU.
  - Confirm Chromium is using the real GPU. `WEBGL_debug_renderer_info` should report ANGLE/Metal on Apple Silicon, not SwiftShader. If it reports SwiftShader, try Playwright's new headless mode (`channel: 'chromium'`), headed mode, or GPU flags 🟡.
- **Rough speed:** about 1–3 s per frame for raster. Path-traced moving frames take from tens of seconds to minutes each, depending on sample count and GPU 🟡.

### 6.5 Screen content as a texture

- **Two passes.** First, a screen pass renders the screen-only DOM at 393×852 CSS px with `deviceScaleFactor` 3 (1179×2556) to a PNG sequence, or reuses the Figma PNGs and extracted recording frames that already exist. Then the 3D pass loads frame N as the display texture.
- **Texture settings:**
  - `colorSpace` set to `SRGBColorSpace`.
  - `flipY = false`, which is glTF's UV convention; otherwise the UI renders upside down.
  - Mipmaps with `LinearMipmapLinearFilter`.
  - `anisotropy` at the GPU maximum, usually 16, so text stays sharp at the three-quarter angle.
- **Upload:** fetch the PNG, call `createImageBitmap`, assign the result, set `needsUpdate`, and hold readiness until it's on the GPU.
- **Fit:** if the aperture isn't exactly 393:852, re-lay out the DOM at the aperture's size or scale uniformly to cover. Never scale non-uniformly.
- **Material:** unlit (`MeshBasicMaterial` with `toneMapped: false`), so the settled frame shows the exact UI pixels.
- **Glass:** a separate cover-glass mesh sits above the display. Its reflection is added on top with a keyframable strength and a matte, so it shows during the turn, falls to near zero at rest, and never covers the tap target.
- **Not yet:** Chromium's experimental HTML-in-canvas API could draw DOM straight into a WebGL texture, but it's still behind a flag 🟡.

### 6.6 QA gates (from the handoff's review list)

- **Front-on fidelity:** at rest, un-warp the screen region and pixel-diff it against the source frame. The repo already has `src/ui/dev/pixelDiff.ts`. This catches warping, softness, and color shifts.
- **Stability:** consecutive hold frames should be identical apart from UI changes, and the turn should show no shimmer on the bevels.
- **Edges:** composite over black, white, and the plate to check for halos.
- **Review frames:** check the three-quarter hero frame, the full move, and the settled UI in both 16:9 and 9:16.

### 6.7 Rough effort (one developer, after a model is chosen)

| Work | Raster export | Extra for path tracing |
|---|---|---|
| Legal and brand approval of the device approach | 1–5 days elapsed | — |
| Blender prep of a bought model, or a custom build | 1–3 days, or 5–10 days | — |
| three.js integration: loading, readiness, screen textures, animation, alpha, preview | 3–5 days | — |
| Look development: lights, materials, tone mapping, reflection control | 2–3 days | +1 day |
| Path-traced export: sample loop, tiles, reuse of the hold frame, screen composite, GPU checks | — | +3–5 days |
| QA in both aspect ratios | 1–2 days | +1 day |
| **Total** | **About 1.5–2.5 weeks** | **About 2.5–3.5 weeks** |

The renderer work can start now against a stand-in GLB, which makes the final model a file swap.

## 7. Ranking

1. **Pick: Option A, a custom generic device.** It has the best mix of photorealism (built to the Apple.com benchmark and our exact aperture) and ad safety (company-owned, with no third-party marks).
2. **Backup: Option B, a generic royalty-free model plus refinement.** It's the cheapest and fastest ad-safe route, and its quality depends on the starting model and the time spent refining it.
3. **Conditional: Option C, a premium iPhone model with branding removed.** It has the highest out-of-the-box realism, but it needs written legal and brand approval and a verified non-editorial license.

**Not recommended:**

- Your TurboSquid listing: very likely editorial, and an Apple product either way.
- Mockup apps for final renders.
- Apple's own AR/USDZ product models from apple.com: not licensed for reuse.
- Free CC-BY models: they require a credit, quality is uneven, and they come with no trademark clearance.

## 8. Next steps

1. **You (2 minutes):** check the listing's license line and screenshot it. Alternatively, ask an admin to allow web search and fetch for this agent. I can then verify the listing, quote the exact license terms, and price specific finalists.
2. **Legal and brand:** send the questions in section 5, starting with generic versus approved iPhone, and ask whether an approved device asset already exists.
3. **Model:** if the answer is generic, use Appendix A as the brief for a quote or an in-house build. Starting from an Option B model saves time.
4. **Renderer:** in parallel, build the three.js raster path against a stand-in GLB, and add path tracing only if raster misses the bar.
5. **Launch:** keep the 2D phone module for the 12/9 delivery.

## Appendix A: spec for a generic device

These proportions come from a 6.1-inch-class phone, so our 393×852 pt screens fit natively 🟡. Change the outer design so it doesn't copy any brand.

- **Display active area:** exactly 393:852, about 65.1 × 141.1 mm (1179×2556 at 460 ppi). The corner radius is 55 pt, about 9.1 mm.
- **Body:** about 71 × 147 × 8.3 mm, with an even 2.5–3 mm border around the display.
- **Frame:** flat sides with a crisp, consistent chamfer or radius. The profile and button layout shouldn't mirror the iPhone's; for example, put power and volume on one side and leave out an Action or Camera Control button.
- **Camera:** a small centered punch-hole, not a pill. The Figma screens leave the top clear, so it won't collide with the UI.
- **Back:** plain, with no logo and a simple generic camera module. The planned shots don't show the back, but it's there for other angles.
- **Meshes:** frame, back, buttons, ports, cover glass, display, and cutout, each separate and named.
- **Materials:** anodized aluminum or titanium, a polished chamfer, cover glass, a glossy black border, and an emissive display.
- **Display UVs:** planar 0–1, fitted to the aperture's bounding rectangle, true to aspect, with no seams.
- **Deliverables:** `.blend`, `.glb` (uncompressed and meshopt), turntable stills, and a grid-texture proof on the display.
- **Acceptance criteria:**
  - Side-by-side against Apple.com-style reference lighting at three-quarter and front-on views.
  - No faceting on the bevels at 4K.
  - The display grid is straight and square.
  - No logos or text anywhere, including in texture maps.

## Appendix B: links (status on 2026-12-05)

All external links below were **not opened today** because web access was blocked. URLs marked 🟡 come from prior knowledge.

| Resource | Link |
|---|---|
| Your TurboSquid listing | https://www.turbosquid.com/3d-models/3d-iphone-18-pro-silvery-2621305 |
| TurboSquid 3D Model License 🟡 | https://blog.turbosquid.com/turbosquid-3d-model-license/ |
| CGTrader (license terms are linked from each listing) | https://www.cgtrader.com |
| Fab | https://www.fab.com |
| Sketchfab | https://sketchfab.com |
| Squir | https://squir.com |
| Hum3D | https://hum3d.com |
| ArtStation Marketplace | https://www.artstation.com/marketplace |
| Superhive 🟡 | https://superhivemarket.com |
| BlenderKit | https://www.blenderkit.com |
| Rotato | https://rotato.app |
| Previewed | https://previewed.app |
| Mockuuups Studio | https://mockuuups.studio |
| Spline | https://spline.design |
| Apple trademark guidelines for third parties 🟡 | https://www.apple.com/legal/intellectual-property/guidelinesfor3rdparties.html |
| App Store marketing guidelines 🟡 | https://developer.apple.com/app-store/marketing/guidelines/ |
| three.js | https://threejs.org |
| three-gpu-pathtracer | https://github.com/gkjohnson/three-gpu-pathtracer |
| glTF-Transform | https://gltf-transform.dev |
| Khronos glTF Validator | https://github.khronos.org/glTF-Validator/ |
| Blender glTF exporter docs 🟡 | https://docs.blender.org/manual/en/latest/addons/import_export/scene_gltf2.html |
| Poly Haven HDRIs (CC0) | https://polyhaven.com/hdris |

The project files I read on 2026-12-05 were:

- `Docs/muse-chat-tool-handoff.md`
- `Docs/Demo brief_ Muse Connections + Shared Spaces.pdf`
- `Docs/dec 1 meeting notes.pdf` and `Docs/dec 3 meeting notes.pdf`
- `CONTRACT.md`
- `src/render-page/main.tsx`
- `src/engine/readiness.ts`
- `src/compositions/device/geometry.ts` and `src/compositions/device/PlaceholderDevice.tsx`
- The screen assets in `assets/figma/`

## Appendix C: method

- **Web page fetch:** I tried the listing URL and TurboSquid's license page. Both were blocked by the team admin, including a retry that requested approval.
- **Web search:** blocked by the team admin. The first attempts hung for about 33 minutes before the restart; after the restart, two attempts returned the block immediately.
- **No workarounds:** I didn't try other routes such as shell `curl` or other connected tools, because the block is an admin policy.
- **Nothing purchased:** nothing was bought or downloaded, and no code was changed.
