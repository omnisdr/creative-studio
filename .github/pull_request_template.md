## What changed and why

## Verification (all $0, no API key)
- [ ] `node skills/creative-studio/tests/validate-skill.mjs`
- [ ] `(cd nano-banana-mcp && npm test && npm run build:check)`
- [ ] With Chrome: `node skills/creative-studio/tests/validate-skill.mjs --render`
- [ ] New default or workaround has a failure-mode note and a test
- [ ] No `.env`, `.usage.json`, keys, client assets or `*.local.*` files included
- [ ] Vendored `LICENSE` / `UPSTREAM_COMMIT.txt` untouched
