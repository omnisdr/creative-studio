# Omni demo kit

A reversible pitch demo for one bookable local business: the business's own site (with a booking funnel) and the
owner's Omni-App (today, resource calendar, call log, voice receptionist) behind one switch. Static HTML, CSS and
vanilla JS plus one Cloudflare Worker for the voice endpoints. Driven by [the demo site workflow](../../workflows/01-demo-site.md).

## Contract

- **One source of facts.** `business.json` → `scripts/omni-demo-scaffold.mjs` writes `public/business.js`
  (`window.BIZ`), `src/business.js` (what the Worker may say), `public/brand.css` and the filled `index.html` and
  `wrangler.toml`. Edit `business.json` and re-run; never edit the generated files.
- **Shared store.** `store.js` exposes `window.OD` and keeps the demo state in `localStorage` under
  `omni-demo-<slug>-v1`. The site and the Omni-App read and write the same store and listen for `od:change`.
- **Load order:** `business.js`, `store.js`, `rules.js` (free rules receptionist), `brain.js` (LLM receptionist, falls
  back to rules), `app.js` (site, booking, call dialog), `omni.js` (Omni-App).
- **Brand by values only.** `styles.css` reads `--ink --ink2 --sand --paper --line --muted --accent --accent-l
  --accent-d --deep --deep2 --display --on-accent --logo --logo-ratio`. Calendar tones are `.t0`–`.t3`, one per category.

## Files

| Path | What it is |
|---|---|
| `business.example.json` | Fictional sample with every field. Copy it per target; never ship its values |
| `public/index.html` | Page skeleton with `{{tokens}}`; ids the scripts need are fixed |
| `public/styles.css` | Site, booking dialog, call dialog, Omni-App, carousel, motion and mobile rules |
| `public/_headers`, `robots.txt` | `noindex`, nosniff, image caching; robots allow only link-preview bots |
| `src/worker.js` | `/api/tts` (Aura-1), `/api/stt` (Nova-3), `/api/chat` (Claude Haiku 5.5, Gemma 4 fallback), same-origin check, rate limit |
| `wrangler.toml` | Worker template: assets, AI binding, custom-domain route, `[[ratelimits]]` |
| `serve-check.mjs` | Zero-dependency local server (`node serve-check.mjs 4173`) |
| `scripts/put-claude-secret.mjs` | Sets the Worker's `ANTHROPIC_API_KEY` secret from environment variables; prints status only |

## Optional sections (switched on by data)

- `gallery: [{src, alt, caption}]`, 2 or more → 3D carousel beside the menu; fewer → a single-column menu.
- `place: {title, lede, nav, photos: [4 × {src, alt, caption}]}` → photo mosaic.
- `about: {title, lede, body, photo, photoAlt}` and `team: [{name, role, years, bio, photo, recommends}]`.
- `extras: [{id, tab, name, blurb, price, kw, spoken}]` → their own menu tab and a receptionist answer.
- `callButtons` (default on) → "Call now" beside Book in the header pill, hero and visit section; `false` hides them.

Headlines and section titles may carry `<em>` for the accent italic; every other value is escaped.
