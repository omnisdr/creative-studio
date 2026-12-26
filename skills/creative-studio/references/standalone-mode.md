# Standalone mode (no plugins, no key)

Creative Studio works with nothing but the assistant itself (one that sees pictures and writes files). A Google key, ffmpeg and
the video kit add to it. They never hold the work up. `node scripts/doctor.mjs` ends with `Mode: without a key` or `Mode: with AI tools`.

## 1. Capability tiers
| Tier | Needs | What you can do |
|---|---|---|
| **Without a key** | model that reads images + writes files; Node 22 for scripts; a browser for shots (optional) | Brand kit, UI/dashboards/sites to [visual-language.md](visual-language.md), SVG art, icons, favicons, OG cards, ad layouts in HTML/SVG, sound effects, self-QA from screenshots |
| **With a Google key** | + the image server and `GEMINI_API_KEY` | Photoreal product shots, decompose/layers, upscales, hero art, direction comps, voice, music, AI video, transcripts |
| **Video** | + ffmpeg (and the video kit for captions) | Clean cuts, promo reels, film checks |

Never stop or ask the user to install something because a higher tier is missing. Say once what the higher tier
would add, then do the best honest version at the current tier.

## 2. Fallback for every image need
| Need | Without a key | With one |
|---|---|---|
| Hero / section art | Hand-written SVG shapes, CSS gradients allowed only on marketing heroes, real user photos cropped and graded with CSS | NB3 hero, then decompose |
| Product photos | Only the user's own photos: crop, background colour, shadow in CSS/SVG. Never fake a product. | NB3 studio shots with `referenceImages` |
| Icons, favicon, logo mark | Lucide inline SVG; draw a simple mark in SVG (<= 3 shapes), export 16/32/180/512 via browser screenshot | `nano_banana_icon_set` |
| Ads in all ratios | `scripts/ad-compose.mjs` layout in HTML/SVG, text real not rasterised | NB3 imagery behind the same layout |
| OG / social card | HTML at 1200x630 screenshot | NB3 art behind it |
| Direction comps | 3 low-fi HTML/SVG layouts, shown as screenshots | 3 NB3 mocks |
Mark in `job.md` which tier produced each asset so a later enhanced run can upgrade only those.

## 3. Intake without a question tool
If no structured question tool exists, ask the same premade questions as plain numbered text, one at a time,
recommended option first. Skip anything the message or `creative/*/job.md`, `BRAND.md`, `assets/` already answers.

## 4. Screen standard and self-QA (the "verify" gate, no image model)
1. Serve or open the output; take screenshots at **1440x900 and 390x844, light and dark** (Playwright/Chrome; `craft-lint.mjs --render --out <dir>` does it, top and full length; otherwise any screenshot tool).
2. Name files `screen-state-width-theme.png`. Open each one with your vision and check, in order:
   - no sideways scroll at 390; nothing clipped; touch targets 44px;
   - one brand-filled primary per view; no pill buttons; radius, type sizes and mono-figure rules from visual-language;
   - loading, empty, error, disabled states exist (screenshot at least one empty and one loading);
   - contrast in dark; focus ring visible; text not under 12px;
   - every fact has a source. In an app, mark a missing one "not confirmed"; on a public page leave it out and tell the owner.
3. Run `node scripts/craft-lint.mjs <dir>` (add `--render` when there is a browser). Your own look at the screenshots is still the gate.
4. Report each screen as **passed** or **not checked** with the reason. Never write "verified" for something you did not look at.

## 5. Cost
Nothing here costs money. When a step would, `spend.mjs estimate` prices it and the user says yes first (SKILL.md, rule 1).
