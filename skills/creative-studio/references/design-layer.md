# Design layer — taste rules for everything creative-studio puts on a page

Read this before writing markup in workflows 03–05, and before handing off to another design skill. It settles
common conflicts between popular open-source design skills, provides a restrained neutral fallback palette when no
`BRAND.md` exists yet, and enforces 2026 web/ad constraints. Rules marked *measured* were verified in this skill.

## 1. Precedence (when rules disagree)

1. **BRAND.md** (workflow 01) — the user's real brand wins over every taste rule. A font a skill calls a "default"
   (e.g. Outfit or Inter) stays if the brand genuinely uses it.
2. **Local overlay** (`references/design-layer.local.md`, gitignored) or **Default neutral fallback** (§3) — when no brand exists yet.
3. **This file's rulings** (§2) — then the installed skill that owns the phase (§4).
4. Platform constraints (§5, §6) are not taste: they always apply.

## 2. Rulings on the 14 conflicts between installed skills

| Topic | Ruling | Why |
|---|---|---|
| Em dash in visible copy | Don't use it in rendered headlines, ads or UI; write a full stop or comma instead. Docs and prompts may use it. | The house builds ban it (it reads as AI text); hallmark's "proper punctuation" rule targets the editorial body. |
| Eyebrows / kickers | **Strict ban everywhere.** Start every section directly with `<h1>`/`<h2>`. | Eliminates the top AI-template tell; aligns with both Impeccable and Gemini Frontend Design. |
| Unbranded font pick | Avoid Inter, Roboto and Space Grotesk, and avoid Outfit / Plus Jakarta / Instrument Serif / Fraunces *as unconsidered defaults*. Pick from hallmark's catalogue with a stated reason; ≤ 2 families + 1 outlier in ≤ 2 slots. | All skills agree defaults are the slop signal; they disagree only on which faces. A stated reason ends the dispute. |
| Nested / double-bezel cards | No card inside a card. | 4 skills against 1. |
| `transition: all` | Never; list the properties. | Guidelines + scroll-craft; it animates layout by accident. |
| Animated properties | `transform`, `opacity`, `clip-path`. `filter`/`backdrop-filter` only on a one-off element, never per scroll frame. | Compositor-only stays under the INP budget (§5). |
| Parallax / scroll-scrub | Allowed only in 03/04 pages, one signature move per page; never in app UI or ads. | It is the point of 03/04 (scroll-craft); hallmark's ban is for ordinary pages. |
| Reduced motion | Spatial motion → ≤ 150 ms opacity crossfade; pins become a static stack; loops stop. Never a `0.01ms` kill. | hallmark + impeccable + scroll-craft agree; the engine already does the pin fallback (*measured*: lab/reduced). |
| Heading / button case | Sentence case. | House style and redesign-skill; Title Case reads as a template. |
| Light/dark section cuts | Allowed only as scroll-craft ground shifts, at most 2 grounds per page, with `color: var(--ink)` restated on the inverted subtree. | scroll-craft's taste.md:89-102 inheritance trap. |
| Root horizontal overflow | `overflow-x: clip` on `html, body`, never `hidden`. | `hidden` breaks `position: sticky`, which the scroll engine relies on. |
| Marquee / infinite loops | At most one per page; duplicate the items exactly once (2×); edges masked; pause on hover and stop under reduced motion. | marquee skill mechanics with hallmark's restraint. |
| Color mixing & scrollbars | Always `color-mix(in oklab, ...)` with neutrals (never `in oklch` — Chromium `565837690` pink tint). Never transition `scrollbar-color` (WebKit `311752`). | Documented engine bugs in GoogleChrome/modern-web-guidance. |
| Motion engine | CSS scroll-driven (`animation-timeline: view()`) for reveals and progress; the vendored scroll-craft engine or GSAP ScrollTrigger only for pins, pans and scrubs. No Lenis by default. | Baseline across browsers in late 2026; Lenis puts scrolling on the main thread (INP). |

## 3. Default neutral fallback (when no BRAND.md exists yet)

- **Ground / ink / one fill:** warm sand `#F5F3EF` (app `#F3F1EA`) · near-black `#0A0C0B` (app `#121511`) · mint
  `#A0FCB4` as a **fill with dark ink only**, never as text on light. Client sites move to paper and ink with one
  warm accent.
- **Type:** self-hosted variable sans (Outfit for marketing, Geist for apps) + JetBrains/Geist Mono with
  `tabular-nums` for figures. `text-wrap: balance` on headings, `pretty` on body; labels ≥ 12 px.
- **Easing:** `cubic-bezier(0.22, 1, 0.36, 1)` out, `cubic-bezier(0.16, 1, 0.3, 1)` expo; exits ≈ 75 % of the
  entrance duration (`motion-probe --check` enforces exit < enter); sibling stagger 30–80 ms, ≤ 500 ms total.
- **Texture:** one fixed SVG `feTurbulence` grain layer (opacity ≤ 0.08 on light grounds), `pointer-events: none`.
- **Page cadence:** floating pill nav → hero (fits the first viewport, H1 ≤ 2 lines, ≤ 20-word sub, ≤ 4 text
  elements) → tension → **one** peak scroll moment → scope → proof → process/FAQ → close (dark band, one action) →
  footer. One CTA label per intent, everywhere.
- **Verification:** 390 px + 1440 px + reduced-motion screenshots and measured contrast. Workflows 03/04/05 already
  do this.

## 4. Which installed skill owns which phase

| Phase | Skill | Use it for |
|---|---|---|
| Greenfield page direction | `hallmark` (or `impeccable` for a full design system) | type/colour picks with reasons, layout grammar |
| Scroll-driven page | vendored `scroll-craft` (workflow 04) | acts, pins, pans, the shoot/verify loop |
| Polishing an existing page | `impeccable` → its `finish-reviewer` and `motion-reviewer` agents | ordered fix lists, five motion-continuity checks |
| Upgrading an old site | `redesign-skill` | audit-first upgrade without breaking function |
| Logo walls / tickers | `marquee` | the exact 2× duplication mechanics |
| 3D stage / product viewer | `threejs-all` | scene, materials, reduced-motion static fallback |
| Accessibility / guideline audit | `web-design-guidelines` | final pass before shipping |
| Product video from the page | `video-shotcraft` (workflow 07 route B) | real-page captures, shot cards |

Hand off with BRAND.md and this file's §2 rulings, so the other skill doesn't reintroduce a conflict.

## 5. Page constraints for heavy hero visuals (always)

- **LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1** (75th percentile).
- The hero background image is the likely LCP: in the initial HTML, `fetchpriority="high"`, never
  `loading="lazy"`, explicit `width`/`height`. `layers-to-hero` does this for plane 0. Ship WebP (workflow 03) or
  AVIF.
- Image-bearing grid tracks use `minmax(0, 1fr)`; full-height sections use `min-height: 100dvh`, not `100vh`.
- Scrims are sibling elements, not `::before` on the copy, so contrast checks can hide the copy and measure the
  frame (ad-compose and shoot.mjs rely on this).

## 6. Ad constraints (workflow 05, always)

- **Sizes:** 1080×1080, 1080×1350 (4:5 feed), 1080×1920 (9:16), 1200×628; 1440-wide versions are Meta's
  recommended upload size. Google image assets ≤ 5 MB.
- **9:16 safe zone** = Meta ∪ TikTok: top 14 %, bottom 34 %, left 11 %, right 17 % (action rail). ad-compose
  enforces this.
- **Copy length:** headline ≤ 40 characters (Meta, Demand Gen; PMax short ≤ 30), primary text hook ≤ 125.
  ad-compose warns past 40.
- **Source ratio:** use a visual within ~1.5× of the target ratio (`⚠ CROP` when a fifth or more of the subject is lost). *Measured:* the 16:9 hero
  at 9:16 hid the product; a native 4:5 visual fixed 4:5/9:16/1:1.
- Meta's 20 % text rule is retired (2020), but cleaner visuals still perform better: keep the copy to the safe zone
  and ≤ 4 headline lines.

## 7. Component sources (when a page needs a ready-made section)

Prefer shadcn-registry / copy-paste sources with an MIT licence (shadcn/ui, Magic UI, Motion Primitives, coss ui
(ex-Origin UI), Tailark OSS, Cult UI, Kokonut UI, SmoothUI). Flag **MIT + Commons Clause** (React Bits, Animate UI)
before using them in anything sold as a template or kit. GSAP is free for commercial sites under its Standard
Licence, except for building a competing animation/design tool. Restyle every borrowed component to BRAND.md: an
unstyled library component is the "templated" look this layer exists to avoid.
