# 02 · Product shots — phone photos → consistent studio set

> **Standalone (no image tool):** use only the user's real photos: crop, background colour and shadow in CSS/SVG, check each in a screenshot. Never fake the product. Studio re-shoots and colorways need the image tools (references/standalone-mode.md).

Source: the video's "Product Consistency" chapter — three ordinary phone photos of an object at different angles
were enough for NB3 to produce a consistent, detailed studio set; plus its warning: AI-enhanced product images
(upscaled, new angle, new light) must stay authentic or trust and conversion drop.

## Intake

Inventory: photos in the project or attached. View each one before asking anything.

**Q1** · header `Photos`
> "How many photos of the real product do you have?"
> - **3 or more (Recommended)** — "Different angles — gives the model the full shape and label"
> - **1–2** — "Works; hidden sides will be guessed, so I'll only show visible sides"
> - **None yet** — "I'll tell you exactly which 3 shots to take with your phone"

If **None yet**, give this shot list and stop until they return:
> 1) straight front at eye level · 2) three-quarter view from the left · 3) back or the label side.
> Daylight near a window, plain background, product fills ~70% of the frame, no zoom, no filters.

**Q2** · header `Shots` · multiSelect
> "Which shots do you need?"
> - **Hero** — "Clean studio hero on a seamless backdrop (website hero, Amazon main image)"
> - **Angle set** — "Front, ¾, side, top — same light, same backdrop"
> - **Lifestyle** — "In a real setting (kitchen, desk, gym…) — tell me where"
> - **Colorways** — "Same product in other colours or finishes"

**Q3** · header `Backdrop`
> "What should be behind the product?"
> - **Brand colour (Recommended)** — "Seamless paper in your BRAND.md background/accent"
> - **White / e-commerce** — "Pure white, marketplace-compliant"
> - **Transparent** — "Cutout PNG for you to place anywhere"
> - **Scene** — "A styled environment (describe it)"

**Q4 — only if Colorways picked** · header `Colorways`
> "Do these colourways exist (or will they) as real products?"
> - **Yes, real SKUs** — "Give me the names/hex codes"
> - **Concept only** — "Internal mock-ups; I'll label them as concepts, not for listing"

**Q5** · header `Final size`
> "Where will the finals be used?"
> - **Web / social (Recommended)** — "2K is plenty — no upscale cost"
> - **Print or zoom** — "I enlarge the ones you keep, for about 12 cents each"
> - **Billboard** — "The largest size, about 35 cents each. Only for the ones you keep"

## Decide

- 3+ refs → angle set is safe. 1–2 refs → only angles the photos show; never invent the unseen back/label.
- Colorways marked **Concept only** → file names end `-concept` and are never used in 05 ads.
- **Price it and get the yes:** `studio_estimate`, or `spend.mjs estimate <job> --images <shots>@2K --images <keepers>@4K`. Include the two or three 1K looks from step 0.

## Steps

0. **Idea first:** [concept](../references/concept.md), unless the user already has one. Then make two or three 1K looks of the same product (background, light, surface) and let them [choose](../references/show-and-ask.md).
1. **Reference pack.** If refs are huge (> 4000 px) or HEIC, convert to JPG/PNG ≤ 2048 px first (ffmpeg:
   `ffmpeg -i in.heic -vf scale='min(2048,iw)':-2 out.jpg`). Keep originals.
2. **Hero first, one call, then review with the user** before the batch:
   `nano_banana_generate` · `intent: "product-hero"` · `referenceImages: [all photos]` · `aspectRatio` from
   use (`4:5` social/web, `1:1` marketplace, `16:9` site hero) · `imageSize: "2K"` · `hexColors` from BRAND.md ·
   absolute `outputPath: <project>/creative/shots/hero.png` · prompt = **Product-fidelity template** in
   [../prompts/nb3-prompts.md](../prompts/nb3-prompts.md#product-fidelity).
   Transparent backdrop → `intent: "transparent-cutout"` instead, describe only the product.
3. **Fidelity & de-slop check** (view hero next to refs). Compare silhouette, proportions, label text/position, closure, finish, and colour; strip AI-gloss tells (name a real capture pipeline and ≥ 3 subtle physical cues like fabric weave, tiny surface dust, or natural shadow falloff; ban booster words like `4K`/`masterpiece`/`stunning`). Any mismatch → `nano_banana_edit` with `inputImagePath: <returned savedPath>`, `referenceImages: [refs]`, verbatim **Keep Clause** in `preserve`, and exact fix (or two-image red-box markup for tricky regions). Log every round in `creative/<slug>/job.md`; if Round 3 still misses, stop, show the diff of asks, and re-intake.
4. **Angle set.** For each angle, `nano_banana_generate` with the same refs **plus the approved hero** as the first
   reference, same preamble, prompt = **Angle swap template**. Same `aspectRatio` for the whole set.
5. **Lifestyle.** Same refs + hero; prompt = **Lifestyle template**; describe the setting concretely (surface,
   time of day, props that make sense for the buyer).
6. **Colorways.** `nano_banana_edit` on the approved hero · `preserve: "shape, label, lighting, backdrop,
   camera angle"` · prompt = **Colorway template** with the exact hex. One call per colour.
7. **Upscale keepers only.** `nano_banana_upscale` · `inputImagePaths: [keepers ≤14]` · `targetSize` from Q5 ·
   `outputDir: <project>/creative/shots/final`.
8. Write `creative/shots/SHOTS.md` and update `creative/<slug>/job.md` (brief, revision ledger, spend). Offer a 3-option next step: **(a) Surgical edit** (Keep Clause / hard mask on one detail), **(b) New angle or colorway**, or **(c) Approve & ship** (upscale keepers to 4K/8K → offer 03 layered hero or 05 ads).

## Verify

- [ ] Every delivered image viewed; label text spelled exactly as on the real product
- [ ] No feature, accessory, size or finish the real product lacks (authenticity guard)
- [ ] Set is consistent: same backdrop tone, light direction and lens feel across angles
- [ ] Transparent outputs: `pngAlphaStats` via `node -e` on [../scripts/lib/png.mjs](../scripts/lib/png.mjs) →
      `hasAlphaChannel: true`, `transparentPct` > 20
- [ ] Upscaled files are the target size (`imageDimensions`)
- [ ] Concept colorways named `-concept`

## Outputs

`creative/shots/*.png`, `creative/shots/final/*`, `SHOTS.md` → feed 03 (hero image to layer), 04 (stills),
05 (ad source), 07 (video stills).
