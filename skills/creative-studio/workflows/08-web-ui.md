# 08 · Web UI — websites, SaaS dashboards, apps & components

> **Standalone:** a page for visitors follows references/business-page.md; an app follows references/visual-language.md on templates/premium-app. Both with SVG/Lucide assets, then run the screen standard in references/standalone-mode.md section 4. Direction comps and raster art are optional.

Adapter-first workflow: if a dedicated design skill (`impeccable`, `hallmark`, `taste-skill`) is installed, hand off layout/steering to it and let Creative Studio own the Nano Banana 3 assets, 3-comp direction mocks, OG previews, app icons, and pixel-contrast QA. If standalone (or in browser chat), use [craft-floor.md](../references/craft-floor.md).

## Intake

Inventory: `BRAND.md`, `DESIGN.md`, `PRODUCT.md`, `creative/*/job.md`, installed design skills, and existing routes/tokens.

**Q1** · header `Surface`
> "What are you building?"
> - **Landing / marketing site (Recommended)** — "Persuade mode: clear offer, proof, 1 primary CTA"
> - **SaaS app / dashboard** — "Operate mode: skip the hero, open straight into the workspace"
> - **Docs / blog / guide** — "Read mode: wayfinding + calm reading column"
> - **Portfolio / interactive showcase** — "Experience mode: artifact leads from frame 0"

**Q2** · header `Visuals`
> "Want Nano Banana 3 direction comps or custom imagery first?"
> - **Use existing / minimal SVG (Recommended)** — "$0 — jump straight to code"
> - **3 direction comps first** — "See three pictures of how it could look, about 15 cents, and pick one before I build"
> - **Custom hero / icon / OG assets** — "Generate real NB3 imagery, transparent cutouts, or favicons"

## Decide

- **Installed design skill present (`impeccable` / `hallmark` / `taste-skill`):** hand off page layout, token architecture, and deep steering to that skill with `BRAND.md` / `DESIGN.md` attached; Creative Studio generates the real NB3 visual assets and runs `craft-lint.mjs` on NB3-heavy surfaces.
- **Standalone (no design skill installed):** for an app, read [visual-language.md](../references/visual-language.md) first (the default design system for apps). For a public page, read [business-page.md](../references/business-page.md). Then [craft-floor.md](../references/craft-floor.md) and [design-layer.md](../references/design-layer.md) (plus `design-layer.local.md` if present) before editing any markup/CSS.
- **App / CMS / dashboard (Operate mode):** start from the [premium-app kit](../templates/premium-app/components.html), not a blank file: `tokens.css` (contract + Tailwind v4 `@theme` bridge), `motion.css` (CSS spring, view-timeline reveals, `@starting-style` overlays, exits faster than entrances), `app.css` + `app.js` (dependency-free runtime: prefs/customizer, SVG charts, table toolkit, inbox, calendar) and six working pages: `components.html` (overview dashboard), `inbox.html`, `pipeline.html` (board, list with bulk bar and row menu, skeletons, automation flow), `calendar.html`, `profile.html`, `settings.html` (forms, validation, switches, radio cards, file drop, connect cards, notices, save bar, typed-confirm modal, toast stack). Shell, density, rail sidebar and split chrome are prefs (`?theme=dark&density=compact&sidebar=rail&chrome=dark`). A brand overrides token values only, in `brands/<brand>.css` (or `*.local.css` for private brands); preview with `components.html?brand=<brand>&theme=dark`.
- **"Make it feel like <reference>":** run [ui-teardown.md](../references/ui-teardown.md) first (capture → extract → map onto the token contract → rebuild). The reference supplies the craft; the brand overlay supplies identity.
- **"Upgrade our existing app":** same teardown in Upgrade mode ([ui-teardown §4.4](../references/ui-teardown.md#4-rebuild)). Never import the kit's `tokens.css` into an app that has its own tokens: diff the names, alias the missing contract names inside the app's token file, then values → motion → components screen by screen, with the app's design tests green at every commit.
- **Live UI as a 3D / canvas surface (Experience):** read [html-in-canvas.md](../references/html-in-canvas.md). Ship the plain-DOM page first; the canvas path is a feature-detected enhancement.
- **Landing / marketing site (Persuade):** the premium-app kit is for Operate surfaces. Start from [business-page.md](../references/business-page.md): the order, the details people miss, and what to do about missing facts. A site keeps its own tokens and sections; apply the craft floor, the motion rules and the reference's rhythm ([ui-teardown §4.5](../references/ui-teardown.md#4-rebuild)), then verify the served build.
- **Engine choice:** CSS first (`linear()` spring, `animation-timeline: view()`, `@starting-style`); Motion (motion.dev) for React state, layout and exit animation; GSAP ScrollTrigger only for pins and scrubs. Prefer copy-in shadcn registry components restyled via the tokens over new npm UI kits.
- Price any generated pictures (the three comps included) with `spend.mjs estimate` and get the yes first.

## Steps

1. **Create or update `creative/<slug>/job.md`** from [job-template.md](../references/job-template.md).
2. **Idea first:** [concept](../references/concept.md), unless the user already has one. Then sketch the first screen two or three ways in plain HTML (free) and let them [choose](../references/show-and-ask.md).
   *(Optional, Q2 = 3 comps)* Generate 3 distinct 1K/2K north-star mocks via `nano_banana_generate` into `creative/web-ui/comps/`, show all 3, and lock 1 before writing code.
3. **Produce real assets** (hero art, cutouts, `nano_banana_icon_set` favicons, `og:image` social preview) — never guess external image URLs.
4. **Build or hand off:**
   - Handoff path: invoke the installed design skill with the approved assets and `BRAND.md` / `DESIGN.md`.
   - Standalone path: implement using the chosen Surface Mode, native HTML/CSS primitives (`<dialog>`, `[popover]`, `@container`, `:has()`, `fetchpriority="high"` on LCP), and zero banned slop patterns. For specialized platform APIs, `npx -y modern-web-guidance@latest search "<capability>" --telemetry=false` has tested patterns for dialogs, menus and scroll effects. Keep the flag: without it, your searches are sent to Google as usage data.
5. **Run mechanical QA** (`<skill>` is this skill's folder; render checks need Chrome and the helper from `node <skill>/scripts/doctor.mjs --install browser`):
   ```
   node <skill>/scripts/craft-lint.mjs <entry.html-or-dir> [--render --out creative/<slug>/qa]
   node <skill>/scripts/craft-lint.mjs http://localhost:<port>/<page>   # built sites/apps: serve the output first
   # stop that server by its own PID (kill $pid); never by image name (taskkill /IM node.exe, pkill node)
   ```
   Every finding names its fix. `--render` also finds covered or cut-off words, things that never appear, a page that jumps on hover, small buttons, and, when there is a `BRAND.md`, colours, fonts and corners that aren't the brand's. To allow something on purpose, add it to `.craft-lint-ignore.json` with a reason and the name of the person who agreed; ask them, don't decide it yourself. Fix every `error` finding before reporting. Inspect rendered desktop (`1440×900`) and mobile (`390×844`) views.
6. **Measure motion** (apps, or any page with overlays/charts):
   ```
   node <skill>/scripts/motion-probe.mjs <entry.html> --steps <steps.json> --check [--out creative/<slug>/qa/motion.json]
   ```
   Kit pages use `templates/premium-app/motion-steps*.json` (overview, pipeline, settings); copy and retarget them for other builds. A run with no steps only measures page load, so it proves little.

## Verify

- [ ] `craft-lint.mjs` exits 0 (zero slop bans, zero engine-bug footguns) and every warning is reviewed (em dashes in copy, LCP `<img>` dimensions, `100vh` without `dvh`)
- [ ] Under `--render`: zero horizontal overflow, real pixel contrast ≥ 4.5:1 (large ≥ 3:1) and `lumaStd ≤ 0.20` over photographic heroes
- [ ] Tap targets ≥ 24×24 px at 390 wide; keyboard reaches every control with a visible focus ring
- [ ] `motion-probe.mjs --check` exits 0 with a steps file: exits faster than entrances, no per-frame chart redraws, 0 spatial animations under reduced motion (its second pass is the reduced-motion check)
- [ ] All states handled (hover, disabled, loading, error, empty) and real assets verified visually
- [ ] Kit builds: brand tokens pass the skill's contrast test (`tests/validate-skill.mjs` checks every `brands/*.css`) and `tests/kit-interactions.mjs` passes; upgrade jobs keep the app's own design tests green; reference/upgrade jobs have a side-by-side 1440 + 390 comparison in `job.md`

## Outputs

Built web UI files, `creative/<slug>/job.md`, and QA report. Offer 3-option revision: **(a) Steer** (`polish`, `bolder`, `quieter`, `distill`, `harden`, `clarify`, `animate`, `modernize` — handed off to `impeccable` if installed), **(b) Swap/edit a visual asset** (NB3 Keep Clause / mask), or **(c) Approve & ship** (generate missing favicon/`og:image` via NB3 + spend receipt). Round-3 stop rule applies.
