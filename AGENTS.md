# Creative Studio: for agents working in this repository

Making something for a user? Read `skills/creative-studio/SKILL.md` and follow it. The rest of this file is for changing the repository.

## What is where
- `skills/creative-studio/`: the router (`SKILL.md`), workflows 00 to 09, references, scripts, templates, tests, and the packed server `mcp/server.mjs`.
- `skills/creative-studio/scripts/lib/`: shared code. Money is `spend.mjs`, prices `prices.mjs`, model names `models.mjs`, keys `keys.mjs`, requests `http.mjs`, the browser `browser.mjs`. Each has one home. Don't copy them.
- `skills/nano-banana-3/`, `skills/nano-banana-diagrams/`: using the picture tools directly, and diagrams of code.
- `skills/pitch-studio/`: the agency add-on. It uses creative-studio's code through `scripts/lib/core.mjs`. creative-studio must never need it.
- `skills/print-studio/`: the 3D printing add-on. Same rule. Nothing may reach a printer except through `scripts/lib/gate.mjs`. `bambu-printer-mcp` and Blender are GPL: run them as separate programs, never copy their code in.
- `nano-banana-mcp/`: source of the server. After changing it, or anything in `scripts/lib/` that it uses, run `npm run build` there and commit the packed file.
- `studio-editor/`: the local video editor. Own README and tests.
- `hooks/`: the spending guard for Claude Code. `.claude-plugin/`: the three plugins.

## Checks (free, no key)
```bash
node skills/creative-studio/tests/validate-skill.mjs             # also runs tests/test-*.mjs and both add-ons' checks
node skills/creative-studio/tests/validate-skill.mjs --render    # real ads, pages and films; needs Chrome and doctor.mjs --install browser
(cd nano-banana-mcp && npm ci && npm test && npm run build:check)
(cd studio-editor && npm ci && npm test)                         # when you touched the editor
node skills/pitch-studio/tests/test-demo.mjs                     # when you touched demo sites
node skills/print-studio/tests/test-build.mjs                    # when you touched 3D parts; needs uv
```

## Rules
- Every paid call goes through `paid()` in `spend.mjs`. No exceptions, no second ledger.
- Never commit `.env`, `.usage.json`, API keys or client assets.
- Keep `LICENSE` and `UPSTREAM_COMMIT.txt` in `skills/creative-studio/vendor/`.
- Add new scripts, references and workflows to `REQUIRED_FILES` in `doctor.mjs`. A test tells you if you forgot.
- Write for a business owner: short sentences, everyday words. SKILL.md at most 160 lines, workflows 200, references 120.
- Prices in text come from `prices.mjs`, or better, tell the agent to ask for an estimate.
