# Third-Party Notices & Attributions

`creative-studio` vendors and builds upon open-source projects under permissive licenses. All upstream `LICENSE` files and `UPSTREAM_COMMIT.txt` provenance records are preserved intact.

## Vendored MIT Components

1. **scroll-craft** (`skills/creative-studio/vendor/scroll-craft/`)
   - Source: https://github.com/nateherkai/scroll-craft
   - License: MIT (see `skills/creative-studio/vendor/scroll-craft/LICENSE`)
   - Role: Scroll-driven landing page engine, hero depth references, and headless browser verification (`serve.mjs`, `shoot.mjs`).

2. **herk-edit-kit** (`skills/creative-studio/vendor/herk-edit-kit/`)
   - Source: https://github.com/nateherkai/herk-edit-kit
   - License: MIT (see `skills/creative-studio/vendor/herk-edit-kit/LICENSE`)
   - Role: Talking-head silence trimming, stutter/mistake candidate detection, and transcript-driven cut application.

## Bundled code

Packed into single files so nothing has to be installed. Each list names every package inside, with its full licence.

- **The image and media server** (`skills/creative-studio/mcp/server.mjs`, `plate.mjs`): the MCP SDK, Zod and what they need. [Licences](skills/creative-studio/mcp/THIRD_PARTY_LICENSES.txt).
- **Sign-in with a passkey**, Pitch Studio (`templates/omni-hub/src/vendor/webauthn-server.js`, `public/_auth/webauthn-browser.js`): SimpleWebAuthn (MIT), Peculiar Ventures' certificate packages (MIT), asn1js (BSD-3-Clause), Microsoft reflect-metadata (Apache-2.0) and others. [Licences](skills/pitch-studio/templates/omni-hub/src/vendor/LICENSE-webauthn.txt).
- **Sign-in for connected apps**, Pitch Studio (`templates/omni-hub/src/vendor/mcp-oauth.js`): Cloudflare's OAuth provider (MIT) and the MCP SDK. [Licences](skills/pitch-studio/templates/omni-hub/src/vendor/LICENSE-mcp-oauth.txt).

## npm Dependencies (not vendored)

3. **HyperFrames** (`@hyperframes/sdk`, `@hyperframes/player`, `@hyperframes/producer` 0.10.72, used by `studio-editor/`)
   - Source: https://github.com/heygen-com/hyperframes (HeyGen)
   - License: Apache-2.0 (shipped in each package under `node_modules/@hyperframes/*/`)
   - Role: Headless composition editing engine (EditOps, undo/redo, serialize), the preview web component, and the renderer behind Export (run with the system Chrome; no browser download). The editor UI, command router, live sync and MCP bridge are original to this repo.
   - Not used: HyperFrames Studio, its desktop app, or any HeyGen paid model.

4. **GSAP** (`gsap` 3.x, sample composition only): GreenSock Standard "no charge" license, https://gsap.com/standard-license.

5. **linkedom** (`linkedom` 0.18, `studio-editor/` split): ISC license, https://github.com/WebReflection/linkedom. Server-side HTML parsing for clip split.

6. **puppeteer-core** (`studio-editor/`, pictures for comments): Apache-2.0, https://github.com/puppeteer/puppeteer.

7. **playwright-core** (added to `~/.creative-studio` by `doctor.mjs --install browser`): Apache-2.0, https://github.com/microsoft/playwright.

## Programs Print Studio starts (not included, not modified)

Fetched from their own publishers when someone uses them. No code from them is in this repository.

- **bambu-printer-mcp** 1.1.150 (GPL-2.0), the connection to a Bambu Lab printer: https://www.npmjs.com/package/bambu-printer-mcp
- **build123d** 0.15.0 (Apache-2.0), CAD in Python: https://github.com/gumyr/build123d
- **bpy** 5.3.1 (GPL-3.0), Blender as a Python package, by the Blender Foundation: https://pypi.org/project/bpy/
- **uv** (MIT or Apache-2.0): https://github.com/astral-sh/uv. **OpenSCAD** (GPL-2.0), **OrcaSlicer** and **Bambu Studio** (AGPL-3.0): used when the person has them.

Bambu Lab, Blender and the other names belong to their owners. This project isn't connected to them.

## Architectural & Design Inspirations

This project references patterns, verification gates, and ergonomics pioneered by leading open-source AI agent skills and MCP servers:

- **Nutlope/hallmark** — Tiered quality gates (Floor / Reflex / Finish) and anti-AI-slop browser verification.
- **pbakaus/impeccable** — Craft review discipline, surface modes, scoped waiver semantics, and design-system conflict resolution.
- **google-gemini/demolab** (`gemini-frontend-design` & `nano-banana-parallax`) — Format-matched opening screens, 3-plane Z-sandwiched depth, integral-image halo cleanup, and 5-gate pixel WCAG contrast verification.
- **GoogleChrome/modern-web-guidance** — Baseline modern web platform primitives and documented Chromium/WebKit engine-bug guards.
- **maobao-ai/banana3-25d-parallax** (MIT) — Dynamic 3–6 layer RGBA decomposition, no-greenscreen prompting, border auto-crop, and true-3D seamless-loop 2.5D parallax reel math.
- **smixs/visual-skills** (Serge Shima) — Photorealism/UGC anti-slop discipline, NB3 `Keep Clause` / red-box markup habits, and cinematic video dramaturgy & retention gates (re-authored cleanly in original MIT prose).
- **mvanhorn/last30days-skill** — `.skillignore`, zero-write `--preflight` inspection, `argument-hint` frontmatter, and multi-harness distribution ergonomics.
- **coreyhaines31/marketingskills** — Shared brand/marketing foundation feeding downstream workflows.
- **JuliusBrussee/caveman** — Measured benchmarks, zero-fluff docs, and universal multi-agent CLI ergonomics.
- **petrkindlmann/nano-banana-mcp** — Interactions API (`v1beta`) retries, grounding extraction, and chained icon/story patterns.
- **gemini-cli-extensions/nanobanana** & **ArcadeAI/blueprint-mcp** — Specialized creative intents and codebase-to-diagram workflows.
- **nexu-io/awesome-nano-banana-3-prompts** — Native Nano Banana 3 capability recipes (mask lock, alpha cutouts, SVG layering, 8K upscale).
