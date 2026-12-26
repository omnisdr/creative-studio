---
name: nano-banana-3
description: Generate, edit, mask, cut out, upscale, decompose, vectorize (layered SVG) and analyze images with Google's Nano Banana 3 (gemini-nano-banana-3) through the local nano-banana MCP server. Use for product shots, UI assets, transparent PNGs, stickers/icons, hard-mask region edits, photo restoration, editable SVG posters/diagrams, 2K–8K upscales, layer splits, depth/normal/segmentation maps, and storyboards — and when a Nano Banana result came back wrong (fringed edges, drifted pixels, garbled text, 400/429 errors).
argument-hint: 'generate product hero | transparent cutout | hard-mask edit | upscale 4K | decompose layers | editable SVG'
metadata:
  version: "3.0.0"
  verified: "2026-12-09 — every route marked ✅ was run live against gemini-nano-banana-3 and checked numerically"
---

# Nano Banana 3 Visual Production

The `nano-banana` server (one file, `../creative-studio/mcp/server.mjs`, started by the plugin; if you installed only this skill, add `creative-studio` from the same place) wraps Google's Interactions API. Default model `gemini-nano-banana-3` (NB3).

**Core rule: pick the task, set the parameter, then write the prompt.** Most bad results come from describing in prose what a parameter should do (transparency, size, ratio, masking, upscaling).

## 1. Routing

| User wants | Tool | Key args | Verified |
|---|---|---|---|
| New image from text | `nano_banana_generate` | `intent`, `aspectRatio`, `imageSize` | ✅ |
| Sticker / icon / logo / cutout asset | `nano_banana_generate` | `intent: "transparent-cutout"` (sets transparency) | ✅ alpha measured |
| Consistent family of icons | `nano_banana_icon_set` | `prompts[]`, `styleGuide` | — |
| Change one detail, keep the rest | `nano_banana_edit` | `previousInteractionId` + `preserve` | — |
| Change one exact region, pixel-locked | `nano_banana_make_mask` → `nano_banana_edit` | `inputImagePath` + `maskImagePath` | ✅ drift 0.16/255 outside mask |
| Rough region, natural blending | `nano_banana_edit` | draw a box/arrow on the image yourself, send it as `inputImagePath` | — |
| One object out of a busy scene | `nano_banana_edit` | `transparentBackground: true`; say which object, and "keep original position" or "centered" | — |
| Editable text/layout (poster, diagram, slide) | `nano_banana_svg` | quote every word of copy | ✅ live `<text>` + named groups |
| Sharper / bigger version | `nano_banana_upscale` | `targetSize` 2K/4K/8K, **no prompt** | ✅ 1024→2048 |
| Editable pieces from a flat image | `nano_banana_decompose` | name each layer in `layers[]` | ✅ (see §6 caveat) |
| Depth / surface normals / segmentation map | `nano_banana_edit` | `intent: "dense-perception"`, prompt names the map | ✅ depth, pixel-aligned |
| Restore old photo | `nano_banana_edit` | `intent: "photo-restore"`, omit `aspectRatio` | — |
| Storyboard / comic / tutorial | `nano_banana_story` | — | — |
| Current/factual subject (news, landmark, product) | `nano_banana_generate` | `useSearch: true`, `useImageSearch: true` for visual fidelity | — |
| Check the key and models | `nano_banana_status` | — | ✅ |
| Price it, get the yes, see what was spent | `studio_estimate`, `studio_approve_spend`, `studio_spending` | `job` | ✅ |

## 2. Cost: say it before you spend it

Every paid tool refuses to run until the user has approved an amount that covers it. So:

1. `studio_estimate` with everything you plan to make. It returns the expected cost and the most it could reach, using the current price table (`spend.mjs prices` prints it).
2. Show both numbers and wait. In apps that support it, `studio_approve_spend` puts the question to the user itself. A yes can cover this once, the whole job, or a monthly budget.
3. Pass the same `job` name to every call. `studio_spending` shows what was used and what is left.

- NB3 also bills **thinking tokens** ($7.50 per million) and can't be given a limit. On 2026-12-26 plain pictures used up to 1,300 and `high` ones (diagrams, SVG, decompose, depth) 5 to 9 thousand, about $0.04 to $0.07 more. Mark those `detailed: true` in `studio_estimate`. Before each call the tools hold the most it could reasonably cost and give back the rest.
- **Generate at 1K or 2K, then `nano_banana_upscale`** the keepers. It is cheaper than generating at 4K or 8K.
- `thinkingLevel: "minimal"` suits simple pictures. Leave the defaults (`high` for diagrams, posters, depth and SVG) where text or layout matters.
- Every response carries `estimatedUsd` and `tokenUsage`.

## 3. Prompting

1. **Sentences, not keyword soup:** subject + action + setting + composition + lighting/lens + style. Name materials ("navy tweed", not "a jacket").
2. **Open with the operation verb:** Generate, Replace, Remove, Add, Decompose, Extract.
3. **Say what you want, not what you don't:** "an empty street", not "no cars".
4. **Text in images:** put the exact copy in quotes, name a font style, bound it ("only the title and date, no other text"), and use 2K+. If the copy must stay editable, use `nano_banana_svg`.
5. **References (up to 14):** say what each one is for ("use image 1 for the pose, image 2 for the fabric").
6. **Edits & Keep Clause:** state the change *and* repeat your **Keep Clause** verbatim in `preserve` across multi-turn edits. Leave `aspectRatio` unset so source proportions hold. For tricky regions without a binary mask, pass both the clean original and a red-box marked copy (`referenceImages`) to avoid red ink bleed.
7. **Transparency (no green screen):** describe only the subject. Never write "green screen", `#00FF00`, "white/black background" or "checkerboard" — background words cause halos or painted checkerboards; `transparent-cutout` / `transparentBackground: true` already sets the parameter. When computing tight sprite bounds, treat trace `alpha < 16` as empty.
8. **Photorealism & UGC de-slop:** ban empty booster words (`4K`, `8K`, `masterpiece`, `stunning`, `sharp focus`). Name a real capture pipeline (35mm scan, phone auto-HDR off, mirrorless lens) and include ≥ 3 concrete located imperfections.

## 4. Hard-mask edits (verified)

1. `nano_banana_make_mask` with `baseImagePath` and `regions` (pixels, or 0–1 fractions). It writes a PNG at the base's exact size: white = edit, black = keep. Free, no API call.
2. `nano_banana_edit` with `inputImagePath` (base) and `maskImagePath`, plus a prompt describing **what appears inside the mask**.
3. Rules the server enforces *before* spending: the mask is a lossless PNG at exactly the base's size, and the base is opaque, 512px–2K. Edit at ≤2K, then upscale.
4. Put everything you want changed fully inside the mask. Pixels near the mask edge may blend; everything else stays effectively untouched (measured: 0.16/255 mean drift).

## 5. Verify before you report

- **Look at every output** (open/read the image file) before telling the user it worked.
- **Transparency:** the response includes `alpha`. It's real only if `minAlpha < 16` and `transparentPct` is plausible. `minAlpha: 255` means the file *looks* RGBA but is opaque; the server warns about this.
- **Format:** NB3 returns **JPEG** for opaque images unless PNG is forced (masks, transparency, dense-perception). If you asked for `x.png` and got JPEG, the server saves `x.jpg` and warns you. Use the returned `savedPath`, never the path you requested.
- **Output location:** always pass an absolute `outputPath` / `outputDir` inside the user's project, and use the `savedPath` that comes back.

## 6. Known behaviors and limits

- **Decompose returns layers in no guaranteed order**, and may include extra "soft" passes (shadow/glow/refraction, `maxAlpha < 240`). Omit `transparent` / keep background `"auto"` so Layer 0 stays opaque, and use `thinkingLevel: "high"`. View files to match layer names; for deterministic 2.5D parallax order + custom occlusion inpainting, prefer parallel `nano_banana_edit` calls (`L1` opaque, `L2..LN` `transparentBackground: true`).
- **SVG output** has vector shapes, live `<text>` with semantic ids, and named `<g>` layers. The background is usually an embedded JPEG. It `@import`s Google Fonts, so the intended font renders only with network access.
- **Upscale** rejects any prompt text and `aspectRatio`. For 8K, start from ~2K. Measured: 2720×1530 → 10880×6120 (17.6 MB JPEG), $0.34, 29 s.
- **Story usually returns ONE composite image.** A prompt such as "a 4-panel storyboard…" came back as a single
  16:9 frame holding all 4 panels with the captions drawn in ($0.034, 13 s). That's fine for a pitch board. For
  separate frames, say "N separate images, one per panel, a caption between each", then check `frameCount`. If it
  is still 1, call `nano_banana_generate` once per panel, chaining `previousInteractionId` for consistency.
- **Model-written captions break brand rules.** Told "no promises of speed", the story still captioned
  "answers instantly". Proofread every drawn word against BRAND.md's *never* list, and regenerate or edit on a miss.
- **Icon sets keep their style across the set** (chained): 3 icons at 512, transparent, real alpha, $0.10, 62 s.
  The model adds small accent marks you didn't ask for (arrows, a paper plane), so ask for "no extra marks" if that matters.
- It won't always return the exact number of images requested. Every output carries SynthID + C2PA credentials.
- No function calling, structured output or code execution on this model.

## 7. Troubleshooting

| Symptom | Cause → fix |
|---|---|
| `429` with `limit: 0` | Key is on the free tier: image models have **zero** free quota. Enable billing on the key's Cloud project. A Gemini app/AI Pro subscription does not grant API quota. |
| `400 INVALID_ARGUMENT` on transparency | JPEG was forced alongside `transparent`. Leave the MIME unset or use PNG. |
| `400` on upscale | Text or `aspectRatio` was sent. The upscale tool sends neither; don't work around it with `edit`. |
| Mask error before any call | Size mismatch / JPEG mask / missing base. Regenerate with `nano_banana_make_mask`. |
| Fringed or haloed cutout edges | The prompt mentioned a background. Remove it. |
| Garbled text | Quote the exact copy, use 2K+ and `thinkingLevel: "high"`, or switch to `nano_banana_svg`. |
| Request times out | 4K/8K/SVG/decompose can take minutes. The server timeout is 300 s (`NANO_BANANA_TIMEOUT_MS`). |

## 8. Model tiers

`nb3` (default) `gemini-nano-banana-3`: Google positions it for speed and volume, and it has every capability above. `pro` `gemini-3-pro-image` (Nano Banana Pro): positioned for "professional asset production"; use it when the user asks for Pro or NB3 quality falls short on complex compositions. Pro's support for NB3-only features (transparency, masks, SVG, upscale) is **not documented**, so expect 400s. `flash`/`lite`/`nb2`/`nano` are cheaper legacy tiers. There is no "Nano Banana Pro 3" model as of 2026-12-09.

## 9. Presenting results

Embed the image with Markdown using its absolute `savedPath`. Report the model, the real cost (`estimatedUsd`, plus thinking if `tokenUsage` shows a lot), and `interactionId` if iteration is likely. Surface any `warnings`, plus `citations` from search grounding.
