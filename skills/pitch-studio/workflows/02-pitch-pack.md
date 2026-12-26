# 02 · Pitch pack: a rep's brief → demo site, ads, reel and a talk track

A sales rep researches a local business with their **Gemini app skill** (`gemini-app/omni-pitch`, no install, no
keys, no spend on their side) and sends a **pitch brief** (`omni-brief/1`, contract in
[omni-brief.schema.json](../references/omni-brief.schema.json)). This workflow runs on the reviewer's machine and turns
that brief into everything the rep needs for the call: the [demo site](01-demo-site.md) with its booking funnel,
AI receptionist and owner's dashboard, plus whichever extras the brief asked for. Everything bills once, after one
quote is approved.

Chain: brief → import → quote (one yes) → [brand kit](../../creative-studio/workflows/01-brand-kit.md) → [demo site](01-demo-site.md) → extras
([ads](../../creative-studio/workflows/05-ad-creatives.md), [reel](../../creative-studio/workflows/07-promo-video.md), [product shots](../../creative-studio/workflows/02-product-shots.md),
[layered hero](../../creative-studio/workflows/03-layers.md)) → review package → rep handoff card.

## Intake

The brief answers the intake. Ask only for what is missing after import:
- The brief came as an email or a pasted chat: save it as-is (any text that contains the block works).
- Photos the brief lists by `file`: ask where the attachments were saved (default `~/Downloads`).

**Q1** · header `Brief` (only if no brief file was named)
> "Where's the rep's brief?"
> - **A file or email I saved (Recommended)** — "Give me the path; I find the brief inside it"
> - **I'll paste it** — "Paste the whole message; I'll save it to creative/_inbox/"

## Decide

- **The brief is the rep's research, not ground truth.** Facts are real or absent (the demo site workflow's rules). Before the site goes out,
  spot-check against `sources`: hours, address, phone, three prices. Correct the brief, not just `business.json`, so a
  re-import keeps the fix. Anything you could not confirm stays in `job.md` → Not checked.
- **`conflicts` and `notChecked` are work items**, not decoration: resolve or carry each one into the handoff card.
- **One cost gate for the whole pack.** `omni-brief.mjs quote` prints the line items (NB3 2K stills, decompose, Lyria)
  with the most it could reach as "up to". Show it and get one yes before the first billed call; log real spend per
  call in `job.md`. Live voice on the deployed demo is a separate meter, capped by `budgetUsd` (3) in the Worker.
- **Reuse beats regenerate.** One approved hero plate feeds the site, the ad visual (crop with `--focus`), the
  link-preview card and the reel's end card. Generate a separate ad visual only when the hero cannot crop to 4:5.
- **What the reel shows:** the real demo, recorded, not mock-ups. 9:16, 15 to 25 s. Music only from Lyria (quoted) or
  a track the user owns.
- **Lead with what the brief says** (`prospect.showFirst`): it decides the reel's order, the ad angle, and the first
  bullet on the handoff card.
- **Rep-facing words stay plain.** The handoff card is read by a non-technical rep: no file paths, no tool names.

## Steps

1. **Import.** Save the brief under `creative/_inbox/`, then:
   ```
   node <skill>/scripts/omni-brief.mjs import creative/_inbox/<file> --photos ~/Downloads [--slot <worker>@<host>]
   ```
   Exit 1 prints the problems in plain words: either fix obvious ones yourself (and say so), or send the list to the rep
   verbatim; their Gemini skill has a "Fix the brief" mode that takes it as-is. Exit 3: the job exists; add `--force`
   (job.md spend and rounds are kept). Builder and reviewer installs pass the registered deploy slot with `--slot`.
2. **Quote.** `node <skill>/scripts/omni-brief.mjs quote creative/<slug>/brief.json`. One yes covers the pack.
3. **Brand kit** (`pack.brandKit`): run the [brand kit](../../creative-studio/workflows/01-brand-kit.md) against `business.website` with "Use what you found"
   pre-selected. Then carry the palette into `business.json` `brand` (the importer seeded it from `brand.vibe` and
   `brand.accent`) and keep `BRAND.md` in `creative/<slug>/` for the ads and the reel.
4. **Photos.** Copy logo and space photos into `creative/<slug>/img/` (the importer already copied any it found). The
   logo becomes `img/logo.png` (transparent; the [layers](../../creative-studio/workflows/03-layers.md) cutout or `nano_banana_edit` "transparent
   background" if it has a box behind it, inside the quote's allowance). Gallery and team photos are wired
   into `business.json` (`gallery`, `team[].photo`) per the demo site workflow, step 6.
5. **Site.** Run the [demo site](01-demo-site.md) steps 4 to 9 (hero plates, link card, scaffold, serve, polish, lint) with the
   brief's `copy`, `prospect.showFirst` and pains in mind. `--check` already passed at import.
6. **Extras, in this order (each only if the brief asked):**
   - **Layered hero** (`pack.layeredHero`): [layers](../../creative-studio/workflows/03-layers.md) on the approved desktop plate.
   - **Product shots** (`pack.productShots`): [product shots](../../creative-studio/workflows/02-product-shots.md) from the business's own product photos only.
   - **Ads** (`pack.ads`): [ads](../../creative-studio/workflows/05-ad-creatives.md) real-type route. Visual = the approved hero (16:9 → `1200x628`
     with `--layout left`) or one 4:5 NB3 visual for square, 4:5 and story sizes. Headline from `pack.ads.angle`,
     CTA "Book online", logo from `img/logo.png`. Map formats: `1:1`→1080x1080, `4:5`→1080x1350, `9:16`→1080x1920,
     `16:9`→1920x1080, `1.91:1`→1200x628. Output to `creative/<slug>/ads/`. No invented offers, reviews or urgency.
   - **Reel** (`pack.promo`): end card via ad-compose at 1080x1920 (headline = the promise, CTA "Book online"), a
     Lyria bed (quoted, `<creative-studio>/scripts/lyria-music.mjs`), then record the real demo:
     ```
     node <skill>/scripts/omni-demo-reel.mjs --site creative/<slug>/site --out creative/<slug>/video/reel.mp4 \
       --endcard creative/<slug>/ads/end-1080x1920.png --music creative/<slug>/video/bed.mp3
     ```
     It walks hero → menu → a real booking → the owner's calendar on the booked day. Free (local Chrome + ffmpeg).
7. **Package for review** (builder installs) or **review** (reviewer): [demo site](01-demo-site.md) step 11. Nothing reaches
   the prospect before the reviewer approves and deploys.
8. **Handoff card** for the rep: write `creative/<slug>/HANDOFF.md` (template below) and send it with the files. The
   rep pastes the demo link into their Gemini skill ("demo is ready") for talking points and a practice call.

### HANDOFF.md template
```
# <Business>: your demo is ready
Demo: <https link> (sample prices; photos with people stay off until <owner> says yes)
Lead with: <showFirst, in plain words>

Try it before the call
1. Tap "Call now" and ask "<a real question from their facts>"
2. Book a <real service> for <day>, then flip the switch at the bottom to Omni-App: it's on the calendar
3. <one more, tied to their pain>

Files: ad-<size>.png … · reel.mp4 (9:16, <n> s)
Still to confirm with them: <Not checked + conflicts, plain words>
Next step: paste the demo link into your Gemini pitch assistant ("demo is ready") for talking points and a practice call.
```

## Verify

- [ ] `omni-brief.mjs check` passes on the final brief; `business.json` was re-imported from it (not hand-edited apart)
- [ ] Spot-check vs `sources`: hours, address, phone, 3 prices; every `conflicts` line resolved or on the card
- [ ] The demo site's Verify list (lint, both widths, booking end to end, call demo, switch, no example-business leftovers)
- [ ] Ads: every size viewed; headline ≤ 40 chars; contrast report passes; no invented offer, review or person
- [ ] Reel: plays to the end; booking visible on the calendar in the last 3 s; audio ends with the fade; ≤ 25 s
- [ ] Spend in `job.md` ≤ the approved quote (stop and re-quote before going over)
- [ ] HANDOFF.md has no file paths or tool names, and names what is not checked

## Outputs

`creative/<slug>/`: `brief.json`, `business.json`, `job.md` (quote, spend, rounds), `BRAND.md`, `site/` (package or
deploy), `ads/`, `video/reel.mp4`, `HANDOFF.md`. Report: demo link or package path, spend vs quote, not-checked list.
Revision offer: **(a) Facts** (fix the brief, re-import with `--force`, re-scaffold, $0) · **(b) Visual** (a site or ad
round) · **(c) Ship** (approve and deploy).

**Automatic route (demo hub):** when the reviewer has set up [the demo hub](../references/demo-hub.md), steps 1, 4,
5, the reel and 8 run by themselves for every emailed brief (`<skill>/scripts/pitch-hub.mjs intake`, $0: the rep's photos, no
billed calls), the reviewer approves on one page, and many demos stay live at once on one Worker. Use the steps above
for the paid extras (brand kit, ads, product shots, layered hero, a music bed) or a hand-polished hero, then re-run step 7.

**Later (Omni-App):** the same brief is the payload for an `omni_demo` job on Omni-App's machine lane (plan step
7.13): the rep submits it in the sales portal, the reviewer approves the quote card there, and this workflow runs on
the claiming seat. The contract file is the shared schema.
