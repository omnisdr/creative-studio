# 04 · Scroll site — full scroll-craft landing page, NB3 assets

This workflow **runs the vendored scroll-craft skill** ([../vendor/scroll-craft/SKILL.md](../vendor/scroll-craft/SKILL.md))
with three overrides. Read that SKILL.md in full before building; its hard rules, fingerprint gate, feeling curve,
taste floor and verification are not repeated here and all still apply.

**Overrides (this is the "Claude Code + scroll-craft + NB3" route from the video):**
1. **Stills come from NB3** through the nano-banana MCP, not `kie.mjs still`. Same rule: one style preamble,
   verbatim, first paragraph of every prompt (from `BRAND.md`).
2. **The hero is layered with 03.** Run [03-layers](03-layers.md) and use its `hero-snippet.html` as Act 1 instead
   of hand-cutting planes. Its markup already uses the engine's `data-sc-act="pin"` / `data-sc-parallax`.
3. **Clips are optional.** Make them with [09-ai-video](09-ai-video.md) (first and last picture pinned), then
   `encode.sh`. `kie.mjs` is switched off here: it spent money with no estimate. Without clips, build the motion from layered stills, parallax, reveals, kinetic type and pans — scroll-craft
   treats a no-generation build as first-class.

## Intake (scroll-craft Step 0, asked in one pass)

First: if the user delegated creative direction ("use your judgment", "impress me" — the video's own prompt was
"use ScrollCraft, use Nano Banana 3, and impress me"), **do not interview**: write `BRIEF.md` marked
`Self-authored under explicit creative delegation`, cover all eight topics, and proceed.

Otherwise send the five open questions as one message (they need their own words, no menus):

> 1. Vibe in 3–5 words, plus up to three references from any medium (a film, album cover, shop, magazine, game —
>    not websites).
> 2. The scroll journey in your words: what the visitor hits first, next, and last.
> 3. Where should it feel calm, and where intense?
> 4. How should someone feel stage by stage — and what is the ONE moment they should remember?
> 5. One thing this site should do that no site you have seen does.

Then one `AskUserQuestion` call with three questions:

**Q6** · header `Range`
> "How far from premium-minimal should it go?"
> - **Premium-minimal** — "Quiet luxury, lots of space, restrained motion"
> - **Editorial** — "Magazine layouts, big serif type, chapters"
> - **Bold / maximal** — "Dense, loud, playful, brutalist or retro — tell me which"

**Q7** · header `Structure`
> "One unbroken world, or distinct scenes?"
> - **One world** — "The scroll flies through one continuous place (worldflight)"
> - **Distinct scenes** — "Separate chapters or cuts, each its own set"

**Q8** · header `Assets`
> "What do you already have?"
> - **Shots from 02** — "Use the product shots / layered hero we just made"
> - **My photos/footage** — "I'll point you to the folder"
> - **Nothing** — "Generate the whole world"

Then scroll-craft Step 1's open questions that are not already answered by `BRAND.md` or 02: what it is and who
it is for · what the visitor must believe by the end · the one action and its label.

## Decide

- Grammar, signature move and fingerprint gate: scroll-craft Step 2 and
  [uniqueness.md](../vendor/scroll-craft/references/uniqueness.md). Check the workspace `FINGERPRINTS.md`.
- Asset count (scroll-craft rule): 4–6 stills, ≤ 2 clips. Price them together with 03's layers: `spend.mjs estimate <job> --images 6@2K`.
  Say the estimate; get a yes.
- NB3 accepts `4:5`, `3:4`, `16:9`, `9:16`, `21:9` and more (unlike seedream, which rejects `4:5`). Derive layout
  from the returned file's pixels, not the ratio string.
- Kie clips only if the user has a key and wants scrub video; poster = the clip's own first frame (ffmpeg), never
  a separate generation.

## Steps

0. **Idea first:** [concept](../references/concept.md), unless the user already has one. Then sketch the first screen two or three ways in plain HTML (free) and let them [choose](../references/show-and-ask.md).
   **"Make it move like this site":** run [ui-teardown](../references/ui-teardown.md#motion-match) first.
1. Bootstrap: `node <skill>/vendor/scroll-craft/scripts/doctor.mjs` (ignore the kie key line) →
   `node <skill>/vendor/scroll-craft/scripts/workspace.mjs --ensure` → build folder
   `<workspace>/builds/<name>/`. Copy `engine/scrollcraft.js|css` in; never edit them.
2. Write `BRIEF.md` (eight topics verbatim, feeling curve, peak, "It's the site where ___", authored silences).
3. Journey (4–7 beats) → grammar → signature move → fingerprint gate → act score. Show the journey when the user
   is directing; proceed under delegation.
4. Assets, research first: reuse 02 shots and 03 hero. Generate only the gap with `nano_banana_generate`
   (`referenceImages` = product refs + approved hero for continuity; `hexColors` from BRAND.md; absolute
   `outputPath` in `<build>/out/`). Prompt = preamble + blank line + scene
   ([../prompts/nb3-prompts.md](../prompts/nb3-prompts.md#scene)). View every asset; reroll bad frames.
   Need a transparent object for a hover reveal (e.g. fruit appearing over a jar, as in the video) →
   `intent: "transparent-cutout"`.
5. Act 1 = 03's `hero-snippet.html` (copy its `assets/` too). Move the snippet's `<style>` block into `<head>` and
   paste only its `<section>` into `<main>`. (A `<style>` left in `<body>` made upstream `shoot.mjs` keep every
   cue hidden in its screenshots; the vendored copy is patched, but keep styles in `<head>` anyway.) Then build remaining acts from
   `references/template.html` + `references/devices.md`, themed by the six tokens and two fonts from BRAND.md.
   Read `references/taste.md` before writing markup. Then apply [design-layer.md](../references/design-layer.md) §2–§5
   (one signature scroll move, CSS `view()` for plain reveals, LCP rules for the hero).
6. Optional hover micro-interactions (the video's jar/fruit example): CSS `:hover`/`:focus-visible` reveal of a
   cutout PNG with `transform`/`opacity` only; never the only way to see content; respect reduced motion.
7. Verify with scroll-craft Step 5 ([verify.md](../vendor/scroll-craft/references/verify.md)): serve.mjs + shoot.mjs
   desktop, 375×812 mobile, reduced motion. Register the fingerprint.

## Verify

- [ ] scroll-craft hard rules and its Output checklist all pass (read them, don't recite them)
- [ ] shoot.mjs: no dead scroll outside authored silences; every cue clears 4.5:1 except the deliberately
      occluded behind-subject headline (judge that frame by eye; see 03)
- [ ] Mobile composition art-directed, no horizontal overflow; reduced motion complete and usable
- [ ] No console errors, no 404s (favicon included); real `<h1>`, links, reading order
- [ ] Product imagery passes the authenticity guard; no invented stats if BRAND.md forbids them

## Outputs

`<workspace>/builds/<name>/` (index.html, assets, BRIEF.md, lab/ screenshots), registry entry in
`FINGERPRINTS.md`. Hand the URL/folder to 05 (ad landing target) and 07 (website-to-video).
