---
name: nano-banana-diagrams
description: Turn a real codebase, API flow, data pipeline or system design into a clean technical architecture diagram or printable learning card with Nano Banana 3 — editable layered SVG (live text you can fix by hand) or a raster PNG. Use for "diagram this repo", "architecture diagram", "sequence/OAuth flow picture", "learning card", "whiteboard of the system".
argument-hint: 'architecture diagram of this repo | sequence flow SVG | printable learning card'
metadata:
  version: "3.0.0"
  depends: "The nano-banana image server that comes with Creative Studio. Price it with studio_estimate and get a yes first."
---

# Architecture diagrams & learning cards (Nano Banana 3)

## 1. Read the source first

Open the real entry points, routes, modules, queues, schemas and configs before writing a word of prompt.
Every box name must be an identifier that exists in the code or docs. Never invent components.
If the system is too big, ask which slice matters (one `AskUserQuestion`, header `Scope`).

## 2. Pick the output

| Need | Tool | Why |
|---|---|---|
| Labels must be exact, editable, or translated later (**default**) | `nano_banana_svg` | Real `<text>` elements and named `<g>` groups. A typo is a one-character fix in a text editor, not a re-roll |
| A painterly/whiteboard look, or a 4K print poster | `nano_banana_generate` with `intent: "architecture-diagram"` | Raster. Text is painted, so check every label |

`nano_banana_svg` takes `prompt`, `outputPath` (use an absolute `.svg` path), `aspectRatio`, `imageSize` (512 / 1K / 2K), `thinkingLevel`. It takes **no** reference images and no `hexColors`/`fontFamily`, so put the palette and fonts in the prompt text.
It writes the `.svg` plus a `-preview.png` and reports `textElements` and the group ids.

## 3. Write the prompt

- **4–6 layers/sections max**, each named: `LAYER 1: Clients`, `LAYER 2: API Gateway`, `LAYER 3: Services`, `LAYER 4: Data & Queues`.
- **Directional arrows with short verb labels:** `HTTPS / JWT`, `SQL query`, `webhook event`, `enqueue`.
- **Real identifiers in monospace**, not prose. Keep each box to 1–3 lines.
- **Palette and fonts in words:** "background #F8FAFC, ink #0F172A, accent #3B82F6, secondary #14B8A6, warning #F59E0B; headings Inter, identifiers JetBrains Mono".
- For the SVG route, add: "Group each layer in a `<g id=\"layer-…\">`; every label as live `<text>`."
- For the raster route, pass the same palette via `hexColors` and set `fontFamily: "Inter and JetBrains Mono"`. Use `aspectRatio: "16:9"` (or `"4:3"`) and `imageSize: "2K"` (`"4K"` for print).

## 4. Check it — do not skip

1. **View the image** (the PNG preview for SVG). Read every label against the code: spelling, arrow direction, missing boxes.
2. **SVG fixes:** edit the `.svg` text directly — free and exact. To refresh the PNG, open the SVG in Chrome and screenshot it
   (headless: `chrome --headless --screenshot=out.png --window-size=<W>,<H> file:///abs/path.svg`, with W,H taken from the SVG's
   `viewBox`/`width`/`height` — a larger window leaves white margins). ffmpeg cannot rasterise SVG.
3. **Raster fixes:** call `nano_banana_edit` with `previousInteractionId` from the generate result and
   `preserve: "overall layout, colours, and all other boxes and labels"`. Name the one label to change.
   One fix per call. After 2 failed fixes, switch to the SVG route instead of rolling again.
4. **Fonts:** the generated SVG usually loads fonts with a Google Fonts `@import` in its `<style>`. It renders correctly online.
   Offline, in some editors, or at print shops it falls back to a system font. For print, install the fonts locally,
   or convert text to outlines in Inkscape/Illustrator **after** the final text check (outlined text is no longer editable).

## 5. Deliver

Report: file paths (SVG + preview, or PNG); which code files each layer came from; the cost of each call; anything simplified away.
