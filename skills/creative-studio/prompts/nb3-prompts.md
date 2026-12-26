# NB3 prompt library

Fill `{braces}`. Every prompt = **style preamble** (verbatim from BRAND.md) + blank line + the template. Rules that
apply to all of them (from the nano-banana-3 skill, verified live):

- **Parameters do the work, prose doesn't.** Transparency → `transparentBackground`/`intent: "transparent-cutout"`,
  never mention green screen (`#00FF00`), "white/black background", or "checkerboard". Size → `imageSize`. Ratio → `aspectRatio`.
  Upscale → `nano_banana_upscale` with **no prompt**. Decompose → omit `transparent` so Layer 0 stays opaque (`thinkingLevel: "high"`).
- **Photorealism & UGC de-slop:** ban empty booster words (`4K`, `8K`, `masterpiece`, `stunning`, `sharp focus`, `hyperrealistic`). Name a real capture pipeline (35mm film scan, handheld phone auto-HDR off, mirrorless 85mm) and include **≥ 3 concrete physical imperfections** (pores, flyaways, fabric crease, slight ambient bounce).
- **Multi-turn edits:** repeat your **Keep Clause** verbatim in `preserve`; for tricky regions pass clean original + red-box marked copy (two-image markup) or a hard binary mask (`nano_banana_make_mask`).
- Quote every word of copy that must appear: `the label reads "ORCHARD"`. Use `noText: true` when none should.
- Name the camera: lens (mm), height, angle; name the light: key direction, softness, colour temperature.

## Style preamble

One paragraph, look only, no product claims. Write once per brand; reuse verbatim everywhere.

```
Shot on a {85mm} lens at {f/5.6}, {eye-level / slightly high} camera. {Soft window key from camera-left,
gentle fill, subtle rim light}. {Seamless paper sweep in #{bg hex}} with {soft graded falloff}. Palette:
{#hex, #hex, #hex}. Mood: {calm, premium, tactile}. Natural material detail, true-to-life colour, no
artificial gloss, no text, no watermark.
```

Worlds (pick, then edit): **Studio** (paper sweep, softbox) · **Kitchen morning** (oak counter, 7am window light,
steam) · **Outdoor golden hour** (low sun behind, warm rim, long shadows) · **Night neon** (wet street, cyan/magenta
practicals) · **Editorial still life** (hard sun, crisp shadows, plaster plinths). Scroll-craft's
[worlds.md](../vendor/scroll-craft/references/worlds.md) has more, written as full preambles.

## Product fidelity

Used with `referenceImages` = the real product photos (02 step 2).

```
{preamble}

The product from the reference photos: {product name, material, size cue}. Reproduce it exactly — same
silhouette, proportions, {cap/closure}, label layout and colours; the label reads "{exact label text}".
Do not add, remove or restyle any feature. {Hero framing: product centered, occupying ~60% of the frame
height, front three-quarter view}. Grounded contact shadow on the sweep.
```

## Angle swap

```
{preamble}

The same product as the first reference image, same lighting, backdrop and colour, now seen from
{the left side at 90° / directly above / the back, showing the label "{text}" / a low hero angle}.
Only the camera position changes. {If the side is not visible in any reference: "Show only surfaces visible
in the reference photos."}
```

## Lifestyle

```
{preamble}

The product from the reference photos, unchanged, placed {on a sunlit oak kitchen counter beside a
half-sliced lemon}. {Time of day, light direction}. Props are secondary and soft-focus; the product is
the sharpest object. Real scale: {it is 18 cm tall next to a standard coffee mug}.
```

## Colorway

Used with `nano_banana_edit` on the approved hero, `preserve: "shape, label, lighting, backdrop, camera angle"`.

```
Change only the {body / bottle / fabric} colour to {colour name} #{hex}, keeping its {matte/gloss} finish,
material texture and highlights. Label artwork, text, cap and everything else unchanged.
```

## Cutout

`intent: "transparent-cutout"` (generate) or `nano_banana_edit` + `transparentBackground: true` (from a scene).

```
{The woman in the red dress} only, at her original position and scale in the frame — do not re-centre,
enlarge or crop. Clean hair and fabric edges, no halo, no background remnants, no added shadow.
```

## Clean plate

`nano_banana_edit` on the background layer (or the source photo).

```
Remove {the woman in the red dress} completely and rebuild what was behind her: {the volcanic ridge, sky
gradient and mist}, continuing the existing perspective, texture and light. Nothing else changes; same
framing and pixel size.
```

## Region edit

With `nano_banana_make_mask` → `maskImagePath`. Describe what appears **inside** the mask.

```
Inside the masked area: {the dress is now emerald green silk with soft sheen}, matching the scene's light
direction, shadows and grain. Edges blend into the unmasked pixels.
```

## Relight

`nano_banana_edit`, `preserve: "{subject}, pose, clothing, edges, position; camera framing"`.

```
Relight the scene as {golden hour: low warm sun from behind-left, long shadows, warm rim on the subject /
aurora night: green-violet northern lights in the sky, cool ambient, soft moonlit rim}. Change only light,
sky and colour temperature; geometry and every object stay where they are.
```

## Scene

For scroll-site stills (04). Preamble first, then:

```
{preamble}

{Act beat in one line: "the morning before — an empty counter, light just arriving"}. {Composition:
subject in the right third, calm negative space on the left for the headline}. {Camera move this still
will be animated with, if any}. {Continuity: same product as the reference images, unchanged}.
```

## Ad visual

For 05 with `noText: true`. The copy is added later by ad-compose, so leave room for it.

```
{preamble}

The product from the reference photos, unchanged, in the {right / upper} third of the frame, with a calm,
uncluttered {left / lower} 45% of the frame in {backdrop colour} for headline text. {One prop that signals
the benefit}. No text, no logos other than the product's own label.
```

## UGC

Phone-photo look; no intent. Never depict a fake customer as real (see the authenticity guard). Apply de-slop: real capture pipeline + ≥ 3 located imperfections, zero studio-gloss booster words.

```
Handheld smartphone photo (auto HDR off, 26mm main lens), slightly off-centre, natural mixed indoor light,
real-life clutter softly blurred: the product from the reference photos, unchanged, {held in a hand over a
desk / on a gym bench next to a water bottle}. Three natural imperfections: {mild shadow noise in the corner,
a slight fabric crease on the sleeve, faint fingerprints on the table}. No studio polish, no text overlays.
```

## Dynamic RGBA layer

For parallel `nano_banana_edit` 2.5D layer splits (`transparentBackground: true` on L2..LN; omit on L1 opaque clean plate). Never mention green screen or solid-color fallback.

```
Extract only {the foreground subject / midground prop / floating micro-elements} from the reference image.
Preserve the exact original framing, perspective, lighting, brushwork, and exact pixel coordinates — do not
crop, zoom, pan, add borders, or shift any element. Crisp natural silhouette, dark ambient contact shadows,
no white rim light.
```

## Poster

`nano_banana_svg` (editable) or `nano_banana_generate` + `intent: "brand-poster"` (painted, accepts
`referenceImages`). **`nano_banana_svg` takes no reference images**, so for the SVG route ask for an empty
product area and place the real product cutout afterwards as an `<image href="product.png">` element in the
named group — never let the model draw the product from a text description.

```
A {4:5} launch poster for {brand}. Headline "{exact headline}" in {display font} at the top, subline
"{exact sub}" beneath it, button-style label "{CTA}" bottom-left. {SVG: "An empty, softly lit plinth area in
the lower right reserved for a product photo." · Painted: "The product from the reference image in the
lower right, unchanged."} Palette {#hex, #hex, #hex}. Generous margins; no other text.
```
