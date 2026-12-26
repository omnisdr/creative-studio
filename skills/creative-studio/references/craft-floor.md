# Craft Floor — Standalone Web UI & Engine-Bug Guard

Loaded by [08-web-ui](../workflows/08-web-ui.md) when no dedicated design skill (`impeccable`, `hallmark`, `taste-skill`) is installed, and before UI edits in `03`/`04`.

## 1. Pick 1 of 4 Surface Modes (Opening Screen)
- **Persuade** (landing, marketing, pricing): lead with 1 claim, real proof, 1 primary CTA. Never use a 50/50 split; pick 1 of 4 non-split hero grammars: (1) centered monumental headline + wide stage, (2) full-bleed photo/canvas bleed to `y = 0`, (3) Z-sandwiched type behind cutout subject, (4) wall-to-wall poster choreography.
- **Operate** (SaaS app, dashboard, editor, admin): **skip the hero banner** — open directly into the live workspace. Cap visual invention to 4 levers: palette, type, density, and 1 signature move.
- **Read** (docs, blog, changelog): **skip the hero** — open into navigation/wayfinding + title + calm `55–72ch` column.
- **Experience** (portfolio, showcase): the artifact leads from frame 0; chrome recedes.

## 2. Mandatory Craft Floor (Verify Before Reporting)
- **Type:** ≤ 2 font families plus at most 1 display outlier where a brand overlay names one (`tabular-nums` for figures instead of a 3rd mono except code/docs); ≤ 3 body font sizes (`< 13px` body text banned above fold; labels and captions may be 12px); prose `55–68ch`; sentence case on headings/buttons; `min-block-size` (never fixed `height` on text boxes); `clamp()` font sizes combine `rem + vw` with `max / min <= 2.5` (WCAG 1.4.4).
- **Color & contrast:** Anti-beige palette expansion (no pure `#000`/`#fff`); text ≥ 4.5:1 (large ≥ 3:1); never gray text on colored surfaces (tint from that hue); support `color-scheme: light dark`, `light-dark()`, and `@media (forced-colors: active)` border/outline fallbacks.
- **Browser surfaces:** Theme `::selection`, `caret-color`, `accent-color`, `:focus-visible`, `scrollbar-color` (≥ 3:1), and `scrollbar-gutter: stable`. Cover hover, disabled, loading, error, and empty states.
- **Refuse outright:** Eyebrows/kickers above headings, decorative non-interactive pills/chips, nested cards, `transition: all`, em-dashes (`—`) in UI copy, decorative `01`/`02` prefixes, fake `LIVE`/`SCROLL` pills, emoji as UI icons.

## 3. Six Real Browser Engine Bugs & Native Primitives
1. **Chromium `565837690`:** Always `color-mix(in oklab, ...)` with neutrals — never `in oklch` (causes pink tint).
2. **WebKit `311752`:** Never transition/animate `scrollbar-color` (flickers); never set `scrollbar-width: thin` on primary scrollers without an accessible alternative; never put `user-select: none` on prose.
3. **Reduced motion:** Opt in via `@media (prefers-reduced-motion: no-preference)` or soften per-rule in `reduce`; **never** global `animation-duration: 0.01ms !important`. Auto-motion > 5 s needs a visible pause `<button>`.
4. **Shorthand resets:** Declare `animation-timeline`/`animation-range` *after* `animation`; declare `transition-behavior: allow-discrete` *after* `transition` (or inside it).
5. **Layout & wrapping:** `overflow-x: clip` on `html, body` (never `hidden`); `min-height: 100dvh`; `text-wrap: balance` on headings/`<th>` only (never `*` or boxed elements), `pretty` on body `<p>`.
6. **Native primitives first:** Prefer `<dialog closedby>`, `[popover]`, `commandfor`, `@container`, `:has()`, `:user-invalid`, `<search>`, `fetchpriority="high"` on LCP `<img>` (never `loading="lazy"`). For deeper platform APIs, run `npx -y modern-web-guidance@latest search "<2-5 word capability>" --telemetry=false`.

## 4. Eight-Verb Revision Quick-Ref (`job.md` Loop)
`polish` (pre-ship triage: blockers → states → alignment) · `bolder` (one decisive focal move, quiet rest) · `quieter` (soften saturation/weight) · `distill` (cut to 1 goal & 1 CTA) · `harden` (long text/RTL/errors/empty) · `clarify` (verb+object labels, recovery errors) · `animate` (compositor-only, reduced-motion parity) · `modernize` (replace legacy JS/CSS with native primitives).
