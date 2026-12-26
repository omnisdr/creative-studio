# 05 · Ad creatives — static ads, UGC-style posts, every placement size

> **Standalone (no image tool):** compose ads as HTML/SVG layouts with real text, the user's photos and BRAND.md colours, screenshot every ratio and check it. Generated imagery behind the layout is an enhancer (references/standalone-mode.md).

Source: the video's point that the same product-consistency route produces ads, creatives and UGC; herk-edit-kit
short-form-edit's hook-first rule (the first glance decides — for a static ad that is the headline + visual);
the authenticity warning (fake-looking product imagery kills trust and conversion).

## Intake

Inventory: `BRAND.md`, `creative/shots/` (02), `creative/hero/` (03), a live site URL (04) as the landing page.

**Q1** · header `Ad type`
> "What kind of ad?"
> - **Product ad (Recommended)** — "Studio product visual + headline + button, for Meta / Google / marketplaces"
> - **UGC-style** — "Looks like a real phone photo in a real place — casual, native to the feed"
> - **Offer / promo** — "Sale, launch or bundle — the offer is the headline"
> - **Poster / editorial** — "Designed key visual with type as part of the art"

**Q2** · header `Placements` · multiSelect
> "Where will it run?"
> - **Feed** — "1080×1080 and 1080×1350 (Instagram/Facebook feed)"
> - **Stories / Reels** — "1080×1920 with the top/bottom UI bands kept clear"
> - **Link / display** — "1200×628 (Facebook link, LinkedIn, Google display)"
> - **Marketplace** — "Square 2000×2000, pure white, no text (Amazon-style main image)"

**Q2b** · header `Platforms` · multiSelect
> "Which ad platforms? Each has its own limits and AI settings."
> - **Meta** — "Facebook and Instagram"
> - **Google** — "Search, YouTube, Performance Max"
> - **TikTok**
> - **ChatGPT, Microsoft, Amazon, LinkedIn or Pinterest** — "Tell me which"

**Q3 — open text:**
> "What's the one thing the ad should make someone feel or do? And the offer, if any (exact wording, price,
> dates)."

**Q4** · header `Variants`
> "How many headline angles should we test?"
> - **3 angles (Recommended)** — "Benefit · problem/pain · proof — same visual, three headlines"
> - **1** — "Just the one I gave you"
> - **5+** — "Wider test; I'll write them in your BRAND.md voice"

**Q5** · header `Text method`
> "How should the words go on the ad?"
> - **Set as real type (Recommended)** — "Exact spelling, brand fonts, free resizes — ad-compose renders every size"
> - **Editable SVG** — "Designed poster with live text you can edit later (nano_banana_svg)"
> - **Painted in** — "NB3 draws the type into the image — most 'designed' look, must be proofread"

## Decide

- **Real type** is the default: one visual (ask `spend.mjs prices` for today's price) → unlimited sizes and headline variants for $0.
  Painted-in costs one generation *per size per variant* and can misspell; use only when type is part of the art.
- **UGC-style honesty:** the look of a phone photo is fine; inventing a customer, a review, a quote, a rating,
  results or "before/after" is not. No fake people presented as real buyers. If the user wants testimonials, use
  real ones they supply, verbatim, with permission.
- **People:** a real person, or no person, is the simple choice. An AI person or AI voice needs a disclosure line in the
  ad text, and some platforms add their own label. Say so *before* making one. See [disclosure](../references/disclosure.md).
- **Claims:** every number, award and comparison needs a confirmed line in `facts.json` beside `BRAND.md`.
- Offers: only terms the user gave, exactly. No invented urgency ("only 3 left") unless true.
- Marketplace main image: product on pure white, no text, no props — follow the marketplace's own rules.

## Steps

Ad limits (safe zones, headline ≤ 40 chars, source ratio): [design-layer.md](../references/design-layer.md) §6.


0. **Idea first:** [concept](../references/concept.md), unless the user already has one. Then compose two or three with `ad-compose.mjs` at one size and let them [choose](../references/show-and-ask.md).
1. **Headlines (+ optional trend hooks).** Start from real words: reviews, messages, past ads ([evidence](../references/ad-tests.md)). Mark guesses as guesses. If `/last30days` (or web search) is installed and the user wants current angles, optionally pull live Meta Ads / TikTok / Reels hooks from the last 30 days first (never required). Write the Q4 angles in BRAND.md voice, ≤ 8 words each, plus one CTA label (matching the site). Show them; let the user edit once.
2. **Visual — research first & de-slop:** reuse an approved 02 shot: cut out (`nano_banana_edit` · `transparentBackground: true`), or as it is if one side is empty. Otherwise generate: `nano_banana_generate` · `intent: "product-hero"` (UGC: no intent, use the **UGC template** — real capture pipeline, ≥ 3 subtle physical imperfections, zero booster words) · `referenceImages` = product refs + approved hero · `noText: true` · `aspectRatio: "4:5"` (the visual is cropped per size, so leave room) · `imageSize: "2K"` · prompt from **Ad visual template**, parking the product in one third and keeping the copy side clean.
3. **Compose (real type):**
   ```
   node <skill>/scripts/doctor.mjs --install browser     # once
   node <skill>/scripts/ad-compose.mjs --image <visual savedPath> --brand BRAND.md \
     --headline "<angle 1>" --sub "<optional>" --cta "<label>" [--badge "New"] [--logo assets/logo.png] \
     --sizes 1080x1080,1080x1350,1080x1920,1200x628 --name a1 --out creative/<job>/ads
   # ChatGPT Ads want 1200x1200; Google and ChatGPT also take 1200x675
   ```
   Repeat per angle with `--name a2`, `a3`. The report keeps them all.
   - **Best for products: a cut-out** (transparent background, from 02 or 03, or `intent: "transparent-cutout"`). The script sees it is
     see-through, gives it its own space beside the words in every shape, and adds a soft shadow (`--shadow none` turns that off). One
     picture, every size, nothing cropped or covered.
   - **A photo** sits beside or above a solid panel in the brand's colour, or takes the words directly where it is calm enough. `--style panel|open|fade` picks one.
     The crop follows the detail; `--focus "70% 50%"` moves it, `--layout` forces a side. `⚠ CROP` means: use a photo in that shape, or a cut-out.
   - **The logo** has its own line above the words. "THE LOGO CAN'T BE SEEN" means: use its light or dark version.
   - If nothing reads in the brand's colours, ink and background swap (`scheme: "flipped"`). `--ink` or `--bg` turns that off.
   - Open every size. Passing the contrast check doesn't mean it looks good.
4. **Editable SVG:** `nano_banana_svg` · prompt from **Poster template** with every word of copy in quotes ·
   `aspectRatio` per placement · absolute `outputPath`. One paid call per size. The SVG
   tool accepts no reference images: leave an empty product area, then insert the real cutout (02/03) as an
   `<image>` in the SVG — never a model-drawn product.
5. **Painted in:** `nano_banana_generate` · `intent: "brand-poster"` · `hexColors` · `fontFamily` · copy in quotes.
   Proofread letter by letter; regenerate on any error.
6. **Ad check (every advert, free).**
   ```
   node <skill>/scripts/ad-check.mjs start creative/<job> --platforms meta,google --industry health
   ```
   Fill in `ad.json`: the exact ad text, headline and description for each ad. Words set by ad-compose are checked by themselves; for any other
   picture, list its words in `onScreen`. Say what AI made
   (`ad-check.mjs note creative/<job> <file> --person no|yes|real`), then run `ad-check.mjs check creative/<job>`.
   ✖ = fix it. ? = look, or ask the user, then record the answer. Repeat until it says **Ready to run**.
7. Write `creative/<job>/ADS.md`: file → angle, placement, text method, cost, landing URL.
8. **Show it, get a yes, close the job.** `finish.mjs approve creative/<job> <files> --words "<what they said>"`, then
   `finish.mjs check creative/<job>`. If a file changes later, the yes lapses and you show it again.
   Hand over `PLATFORM-SETTINGS.md` with the ads and walk the user through it.

## Verify

- [ ] ad-compose exit 0 — every size: headline contrast ≥ 4.5:1 against the real pixels, CTA ≥ 4.5:1,
      ≤ 4 headline lines, no overflow, copy inside the safe zone (stories: top 14 %, bottom 34 %, left 11 %, right 17 % clear — Meta ∪ TikTok, incl. the action rail)
- [ ] View every file: the product is not cut by the crop or hidden by the copy; logo untouched
- [ ] SVG / painted text proofread against the approved copy, character by character
- [ ] `ad-check.mjs check` exits 0, and `finish.mjs check` says the job is complete
- [ ] No AI mark, sparkle or stray logo anywhere on a finished picture. If there is one, make the picture again
- [ ] Authenticity guard + offer terms exactly as supplied; nothing in BRAND.md "Hard rules" broken
- [ ] `fontsLoaded: true` in `ads-report.json` (false = no network, fallback font used — re-run online)

## After launch

Offer one proper test: one change, a written prediction, an end date. [Ad tests](../references/ad-tests.md) keeps score between jobs.

## Outputs

`creative/<job>/ads/<variant>-<W>x<H>.png`, `ads-report.json`, `ad.json`, `ad-check.json`, `PLATFORM-SETTINGS.md`, `ADS.md`, `approved.json`, and updated `creative/<job>/job.md`. Offer 3-option revision: **(a) Swap headline/CTA/layout** ($0 re-compose), **(b) Surgical visual edit** (Keep Clause / hard mask), or **(c) Approve & ship** → upload to ad platform or animate the winning variant in 07. Round-3 stop rule applies.
