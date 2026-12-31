# Changelog

## 3.2.0 — 2026-12-30

### New
- **Print Studio, an add-on for 3D printing.** From an idea to a finished print: it looks up real sizes, designs the part, and helps you slice, print and watch it. (`/plugin install print-studio@creative-studio`)
  - **A live 3D view.** Turn the part, cut it open, measure it, change its sizes, and point at what should change. It updates while the assistant works. (`part-studio.mjs`)
  - **The right tool for the shape.** Exact parts in code (build123d), sculpted ones with Blender's engine, and OpenSCAD files. Nothing to install but uv. (`part-make.mjs`)
  - **A check before slicing:** size, closed walls, thickness, steep undersides, loose pieces, standing up. (`part-check.mjs`)
  - **Bambu Lab A1 and A1 mini.** Every print needs a yes for that exact file, once. Wrong printer, wrong nozzle, too much heat and nozzle-wearing plastics are refused. Tested against the printer program, not yet on a real printer.
  - **It learns your printer.** Say a lid was 0.1 mm too tight, and later parts allow for it. (`printer.mjs fit`)

## 3.1.0 — 2026-12-28

### New
- **It sets itself up.** "Check my setup" finds what's missing (Node.js, ffmpeg, Chrome, the browser helper), says what each is for, and installs it after one yes. Where a computer
  password is needed, it gives one line to paste instead. Windows, macOS, and Debian, Ubuntu, Fedora or Arch Linux. (`doctor.mjs --install all`, then `--yes`)

### Fixed
- **Node.js 26 behind an office or cloud proxy.** Paid steps ignored the proxy and failed. Node 26 is the version nodejs.org now recommends, so new installs were affected. CI now runs it as well as Node 22.
- **Video on a Mac.** The setup check called Homebrew's standard ffmpeg "cut-down" and told people to install it again. It has everything needed.
- ffmpeg from Homebrew is found by apps opened from the Dock, and Chrome in a Mac user's own Applications folder is found too.

## 3.0.0 — 2026-12-25

Version 3 is written for people who run a business, not people who write code. It asks before it spends, shows before it builds, and checks its own work.

### New
- **Nothing is spent without a yes.** Every paid step is priced first, with the most it could reach. Approve it once, for a job, or as a monthly budget. The server and the scripts share one record and refuse
  anything it doesn't cover. In Claude Code a hook also makes the app ask you. (`spend.mjs`, `studio_estimate`, `studio_approve_spend`, `studio_spending`)
- **Choose and point.** Pick between sketches on a page, change the words in place, or click on what's wrong in a picture, page or film. (`review.mjs`)
- **AI video**, workflow 09: Google by default, Higgsfield and fal built in, any other service through a small file. (`video-gen.mjs`, `studio_video`)
- **Ads that hold up.** `ad-check.mjs` checks claims against your facts, AI disclosure for US states, offers, and platform settings. Finished pictures carry a hidden tag and never a visible mark.
- **Film check.** Measures a finished film (black frames, frozen shots, loudness, cuts off the beat, text too brief to read), then a second assistant describes what it sees without being told what to expect. (`film-check.mjs`, `film-fix.mjs`)
- **A cut-out product fits every ad size.** `ad-compose.mjs` gives it its own space beside the words. On a photo, the words go straight on it only where they read well; otherwise they get their own panel, placed so the product stays whole. A logo that can't be seen fails.
- **Your brand from your website** (`brand-from-site.mjs`), **an idea step** before anything is made, **your own film from one you admire** (`recipe.mjs`), **free sound effects** (`sfx.mjs`), **cuts on the beat** (`beats.mjs`),
  **matching a site's motion** (`motion-match.mjs`), **ad results kept between jobs** (`ad-tests.mjs`), and **corrections that become rules** (`notes.mjs`).
- **`craft-lint.mjs --render`** measures the page as drawn: covered or cut-off text, tiny buttons, content that never appears, drift from your brand, a main button below the first screen. It saves full-length pictures of the page.
- **A guide to pages for small businesses** (`references/business-page.md`): what goes where, and what to do about facts nobody has confirmed.
- **Voice, music and transcripts are tools too**, all on the one Google key.
- **Studio editor** 0.3: comments with before and after, beats on the timeline, a clip's own sound kept, works offline, and catches up by itself after a dropped connection.
- **Works behind a network proxy**, including Claude Code on the web.
- **Checked against real bills.** Pictures, edits, layers, drawings, ads, voice, a transcript, music and video were made with a real Google key on 26 December 2026, for $0.87.
  Google charges for the thinking behind a picture and lets nobody cap it, so the most a call could reasonably cost is held before it runs and the rest given back.

### Changed
- **Nothing to `npm install`.** The server ships as one file, `skills/creative-studio/mcp/server.mjs`.
- **Keys live in the plugin's settings**, or `~/.creative-studio/keys.env`. A `.env` in the project or in `nano-banana-mcp/` still works.
- **The sales tools are their own add-on**, `pitch-studio`. In Claude Code it is a separate plugin; the installer adds it only with `--with-pitch`.
- `doctor.mjs` says what works and what to add, in plain words. New: `--test-key` and `--install browser`.
- Default models: Lyria 4 for songs, Gemini for transcripts. Every price has a source and a date, and a warning when it is over 90 days old.

### Moving from version 2
Old jobs and commands keep working. What you may notice:

| Before | Now |
|---|---|
| Paid tools ran at once | They stop and show a price until something covers them. To work without being asked each time, set a budget: `spend.mjs budget --month 25` |
| `NANO_BANANA_JOB_CAP_USD` was a cap | It is still a cap. Set in the plugin's settings, it also counts as your yes up to that amount. In a project's `.env` it no longer counts, so a project someone sends you can't approve spending; move it to `~/.creative-studio/keys.env` |
| Demo and pitch templates, workflows and guides sat in `creative-studio` and `docs` | They are in `skills/pitch-studio/`. The old commands still find them |
| Ads from a photo had a colour fade over it | The words sit on a solid panel, or straight on the photo where it is calm. `--style fade` brings the old look back |
| `kie.mjs still` and `shot` made pictures and clips at kie.ai | Switched off: they spent money with no estimate. Use the picture tools and `video-gen.mjs` |
| Spend in `nano-banana-mcp/.usage.json` | One record in `~/.creative-studio/spend/`. Old totals still count towards a job's cap |
| Workflow `09-omni-demo` and `omni-*` scripts in creative-studio | In `skills/pitch-studio/`. The old script paths forward there |
| `node nano-banana-mcp/index.js` in an app's settings | Still runs after `npm ci`. `node skills/creative-studio/mcp/server.mjs` needs nothing installed |
| `ignoreRules` in craft-lint settings | Still read. New exceptions are written as `waivers`, with a reason and a name |

### Also in this release (built between 2.0 and 3.0)
- **Workflow 09 `omni-demo` + `templates/omni-demo/` kit:** a reversible concept site plus an "Omni-App" lite CMS demo (bookings calendar, services, call log, voice-receptionist pitch) built from one `business.json`. `scripts/omni-demo-scaffold.mjs` validates the schema (`--check`), fills tokens, writes `brand.css` with WCAG-picked on-accent ink and the real logo ratio, and refuses to finish with missing images or leftover tokens. Ships a Cloudflare Worker (`/api/tts`, `/api/stt`, `/api/chat` with model fallbacks, same-origin check, rate limiter), `_headers`, link-preview-friendly `robots.txt`, and "Call now" buttons beside every Book button (`callButtons: false` hides them). Mobile Omni-App nav scrolls instead of overflowing at 390px. 4 new zero-spend kit tests (67 skill checks).
- **`references/html-in-canvas.md`:** optional-enhancement guide for Chrome's HTML-in-Canvas API (live DOM as a 2D/WebGL/WebGPU texture): Chrome 155+ API names and the `layoutsubtree` → `content="drawable"` rename, per-context feature detection, what never reaches the canvas, and the DOM-fallback / accessibility / reduced-motion / honesty rules. Linked from `SKILL.md` and `workflows/08-web-ui.md`, and checked by `doctor.mjs`.

## 2.0.0 — 2026-12-10

All-in-one **Creative Studio v2.0** skill stack release across 4 verified milestones:

### Highlights
- **Persistent Lifecycle & Guided Revision (`job.md`):** Every job logs brief, budget, revision rounds, spend, and keepers in `creative/<slug>/job.md` with Step 0 cross-session resume, medium-specific 3-option revision menus, and a **Round-3 Convergence Stop** rule.
- **NB3 Prompt Craft & MCP Contract Guards:** Photorealism/UGC de-slop rules, `Keep Clause` multi-turn editing, two-image red-box markup, no-greenscreen RGBA prompting, `alpha < 16` threshold, and offline MCP regression tests locking `decompose` opaque Layer 0 and textless `upscale`.
- **Pure-Node Zero-Dependency Pixel QA (`scripts/lib/pixel-qa.mjs`):** 25×25 integral-image `cleanRgba` halo removal, 4px/6% `inspectAlpha` floating-island detector, `detectSolidBorder` auto-crop, Porter-Duff `compositeLayers` checkerboard QA sheet, and 5-gate `checkPixelContrast` WCAG + `lumaStd ≤ 0.20`.
- **60fps True-3D 2.5D Parallax Reel Renderer (`scripts/parallax-reel.mjs`, Route F in `07-promo-video.md`):** Turns 1 flat image into a seamless-loop 2.5D MP4 + 4-keyframe QA sheet with zero Python/OpenCV/numpy/sharp deps, plus proven v3 smoothness defaults and 6-line dramaturgy gate in `07-promo-video.md`.
- **Adapter-First Web UI (`08-web-ui.md`) & Craft Linter (`scripts/craft-lint.mjs`):** Hands off cleanly to `impeccable`/`hallmark`/`taste-skill` when installed; falls back to `references/craft-floor.md` (≤ 95 lines) when standalone. `craft-lint.mjs` enforces 14 static slop + Chromium/WebKit engine-bug rules, `.craft-lint-ignore.json` scoped waivers, and `--render` pixel WCAG contrast.
- **Upgraded Hero Bridge & Trust Tooling:** `layers-to-hero.mjs` gains `--z-title` (true Z-sandwich), `--hide-chrome-top`, and `--css-scroll` (`@supports` `view-timeline`); `doctor.mjs` gains `--preflight` zero-write inspection; `install.mjs` preserves gitignored `*.local.md` overlays (`design-layer.local.md`); adds `.skillignore`, `SECURITY.md`, `argument-hint` frontmatter, and CI leak scan.
- **80/80 automated zero-spend tests** (55 default + 3 `--render` skill checks + 22 MCP offline/handshake tests).

## 1.0.0 — 2026-12-09

Initial open-source release of **Creative Studio** + **Nano Banana 3 MCP v2.1**.

### Highlights
- **8 guided creative workflows** (`00-setup` through `07-promo-video`) with premade multiple-choice intake prompts, explicit cost gates, authenticity guards, and verification checklists.
- **10-tool Nano Banana 3 MCP server** (`gemini-nano-banana-3` via Google Interactions API `v1beta`): generate, edit, hard binary-mask edit, `make_mask`, native RGBA cutouts, 2K/4K/8K `upscale`, layered `svg_layering`, multi-plane `decompose`, chained `icon_set`, interleaved `story`, Google Web + Image Search grounding, 14 aspect ratios, up to 14 reference images, and local usage/spend tracking.
- **Zero-dependency Node.js production scripts:**
  - `layers-to-hero.mjs` — alpha classification, auto plane ordering, free-side copy anchor, mobile `mobileFit`, scroll-craft parallax bundle.
  - `ad-compose.mjs` — multi-ratio ad renderer with real WCAG worst-patch contrast grading, auto dark/light ink flip, and Meta ∪ TikTok 9:16 safe zones.
  - `tts-gemini.mjs` — Gemini TTS voiceover generator with inline `[style]` tag support and RIFF/WAVE C2PA provenance chunk unwrapping (eliminating tail static).
  - `lyria-music.mjs` — instrumental music beds via Google Lyria on the same Gemini API key.
  - `remake-vo.mjs`, `remake-timeline.mjs`, `remake-render.mjs` — full reference-ad remake pipeline (equal-power crossfade pause compression, smooth 0.95× pacing with punctuation breaths, word re-anchoring, ≥ 1.0 s shot floors, flash-caption merging, midpoint contact sheets, Windows `aac_mf` encoding).
- **Universal multi-agent distribution:** `skills/` (`npx skills add`), `.claude-plugin/` (Claude Code marketplace), `.codex-plugin/` (Codex), and `scripts/install.mjs` (Claude Code, Codex, Cursor, Antigravity, Gemini CLI).
- **64 automated zero-spend tests** (44 skill + `--render` checks + 20 MCP offline/handshake tests) + GitHub Actions CI.
