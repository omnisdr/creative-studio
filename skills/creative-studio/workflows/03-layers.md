# 03 · Layers — decompose, isolate, recolor, layered hero

> **Standalone (no image tool):** layer only what you can cut from real photos or draw in SVG; otherwise say layers need decompose and offer a flat hero. Cutouts and decompose are enhancers (references/standalone-mode.md).

Source: the video's "Layers and Depth" chapter (split a scene into background / person / hat / grass; change
only the dress, or turn the sky to golden hour or northern lights while nothing else moves) and scroll-craft's
[hero-depth.md](../vendor/scroll-craft/references/hero-depth.md) (clean plate, real alpha, contact anchors, text
between planes, mobile art-directed separately).

## Intake

Inventory: an approved image from 02, `creative/hero/` from an earlier run, `layers-report.json`.

**Q1** · header `Layer goal`
> "What do you want to do with the layers?"
> - **Layered hero (Recommended)** — "Website hero where planes move at different speeds and text sits behind the subject"
> - **Edit one element** — "Change one thing (dress, sky, material) and keep everything else pixel-identical"
> - **Export layers** — "Just give me the transparent PNGs for Figma / After Effects / Canva"

**Q2 — open text** (skip if the image makes it obvious; then propose and confirm):
> "Name the 1–5 things that should become their own layer, front to back — e.g. 'the woman, the rocks, the mist'."

**Q3 — Layered hero only** · header `Headline`
> "Where should the headline sit?"
> - **Behind subject (Recommended)** — "The signature look: subject overlaps the edge of the text. Judged by eye"
> - **Above everything** — "Always fully readable; contrast is measured and guaranteed ≥ 4.5:1"

**Q4 — Edit one element only** · header `Change`
> "What kind of change?"
> - **Recolor / material** — "Same object, new colour or material (e.g. red dress → emerald silk)"
> - **Relight the scene** — "Golden hour, northern lights, night — subject untouched"
> - **Replace the object** — "Swap it for something else in the same spot"
> - **Remove it** — "Take it out and rebuild what was behind"

## Decide

| Situation | Route |
|---|---|
| Flat image, fast 2–4 layer web hero | `nano_banana_decompose` (one picture per layer plus long thinking: price it first with `--detailed <layers + 1>@1K`; omit `transparent` so Layer 0 stays opaque, `thinkingLevel: "high"`) |
| Strict 3–6 plane 2.5D split / complex occlusions | Save `prompts.md` + `prompts.json` first, then parallel `nano_banana_edit` (`L1` opaque inpainted plate; `L2..LN` `transparentBackground: true`, pixel-lock, no green-screen wording) — deterministic order & clean `429`/`503` resume |
| Only need one cutout + clean plate | two `nano_banana_edit` calls — cheaper than decompose |
| Exact region edit, rest pixel-locked | `nano_banana_make_mask` (free) → `nano_banana_edit` + `maskImagePath` |
| Global relight (sky, time of day) | `nano_banana_edit` with `preserve` naming the subject — no mask; or decompose and edit only layer 0 |
| Image > 2K | decompose/mask-edit at ≤ 2K, upscale planes after (`nano_banana_upscale` keeps size identical across planes) |

## Steps — layered hero / export

Taste and page limits: [design-layer.md](../references/design-layer.md) §2 and §5 (plane 0 ships with `fetchpriority="high"`).


0. **Idea first:** [concept](../references/concept.md), unless the user already has one. Then sketch two or three openings in plain HTML with the flat picture (free) and let them [choose](../references/show-and-ask.md).
1. **Source at ≤ 2K, opaque.** If the hero came from 02 at 4K, use the 2K original.
2. **Decompose.** `nano_banana_decompose` · `inputImagePath` · `layers: [Q2 names]` · `imageSize: "1K"` (2K for
   print) · absolute `outputDir: <project>/creative/layers/raw`.
3. **Identify layers by looking, not by index.** The order is not guaranteed and extra soft passes
   (shadow/glow/refraction, `maxAlpha < 240`) appear. View every file. The bridge re-classifies by alpha anyway.
4. **Gate the planes (free):**
   `node <skill>/scripts/layers-to-hero.mjs --in <project>/creative/layers/raw --out <tmp> --check-only`
   Exit 2 = blocking: size mismatch, a non-back plane that is fully opaque (a painted checkerboard or white box is
   *not* transparency), unreadable PNG. Fix by re-requesting that one layer as a cutout:
   `nano_banana_edit` · `inputImagePath: <source>` · `transparentBackground: true` · prompt: **Cutout template**.
5. **Clean plate & VFX pitfall check.** View Layer 0 (background). If the subject, a sharp puddle/floor reflection, baked-in static rain, or a watermark remains, rebuild Layer 0 with **Clean plate template** (naming every removed object and the continuous texture behind it). If a foreground frame has a cutout notch around the hero, order it *behind* the hero so parallax never exposes a gap.
6. **Edge check.** For each cutout, look for halos/fringes against both a dark and a light backdrop (open it in the generated `index.html`). Fringed → re-cut with the **Cutout template** (never mention green screen or solid-color fallback).
7. **Build the hero.**
   ```
   node <skill>/scripts/layers-to-hero.mjs --in <raw dir> --out <project>/creative/hero \
     --headline "<≤ 9 words from BRAND voice>" --sub "<one line>" \
     [--text-after -1]            # Q3 = Above everything
     [--anchor left|right]        # override auto side if the user wants
     [--fill N]                   # terrain/ridge planes that must stay solid below their silhouette
   ```
   Output: `index.html` (preview), `hero-snippet.html` (paste into a site), content-hashed `assets/plane-*.png`,
   `scrollcraft.js/css` (engine, never edit), `layers-report.json` (classification, order, rates, anchor).
8. **Verify visually** (scroll-craft's harness):
   ```
   cd <project>/creative/hero && npm i playwright-core      # once; shoot.mjs resolves it from the cwd
   node <skill>/vendor/scroll-craft/scripts/serve.mjs --root . --port 4517        # run in background
   node <skill>/vendor/scroll-craft/scripts/shoot.mjs --url http://localhost:4517 --out lab/desk
   node <skill>/vendor/scroll-craft/scripts/shoot.mjs --url http://localhost:4517 --width 375 --height 812 --out lab/mobile
   node <skill>/vendor/scroll-craft/scripts/shoot.mjs --url http://localhost:4517 --reduced-motion --out lab/reduced
   ```
   shoot.mjs uses installed Chrome (not bundled Chromium). View frame 00, a middle frame and the last frame for
   desktop and mobile, plus the contact sheet. Stop the server afterwards.
   Mobile crop (automatic): a 16:9 plane cover-cropped to 375×812 shows only ~22–26% of its width. The build
   measures the subject's span; if it is wider than that, `layers-report.json` says `mobile.mode: "fit-subject"`
   and on portrait phones every plane is scaled alike so the whole subject fits, centred, with the plate's
   top/bottom faded into the canvas (measured: a 39%-wide glass banana went from "body only" to fully in frame).
   Otherwise it stays `cover`, centred on the subject (`focusX`). Check the mobile sheet either way; a 4:5 or
   9:16 scene is still the best source if the plate itself matters on phones.

## Steps — edit one element

1. Recolor/material/replace/remove a bounded object →
   `nano_banana_make_mask` · `baseImagePath` · `regions: [{x,y,width,height}]` (pixels or 0–1 fractions; cover
   the object fully, add ~4 % margin) → `nano_banana_edit` · `inputImagePath` · `maskImagePath` · prompt:
   **Region edit template** (describe what appears *inside* the mask).
2. Relight → `nano_banana_edit` · `preserve: "<subject>, its pose, clothing, edges and position; camera framing"`
   · prompt: **Relight template**.
3. Show before/after side by side. For masked edits, the server reports drift outside the mask; expect < 1/255.

## Verify

- [ ] Every plane viewed; no plane except the back one is opaque; all planes identical pixel size
- [ ] Background has no ghost of the subject; cutouts have no halo on dark *or* light
- [ ] Contact points hold — the subject does not float off its ground during the scroll frames
- [ ] Headline fully readable in frame 00. `--text-after -1`: shoot.mjs reports ≥ 4.5:1 on every frame.
      Behind-subject mode: the harness will report low contrast *by design* (it grades the subject that
      overlaps the copy) — judge frame 00 by eye: the subject may clip only the copy's inner edge
- [ ] Mobile: headline above the subject, nothing off-screen, no horizontal scroll
- [ ] Reduced motion (`--reduced-motion` in shoot.mjs): static composition, no pinned dead scroll
- [ ] Masked edit: outside-mask drift < 1/255; region edit matches the request

## Outputs

`creative/layers/raw/*.png`, `creative/hero/` (drop-in hero + preview + report), edited variants `creative/layers/<name>-<change>.png`, and updated `creative/<slug>/job.md`. Offer 3-option revision: **(a) Fix 1 layer/edge** (re-cut or mask), **(b) Adjust text placement/rates**, or **(c) Approve & ship** → feed 04 (Act 1), 05 (cutouts), or 07 (promo video). Round-3 stop rule applies.
