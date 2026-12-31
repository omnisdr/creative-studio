# Releasing

Everything here is done by a person. None of it is automated.

## Before a release
- [ ] CI green on `main` (Linux, Windows and macOS).
- [ ] Live test with a small budget: `npm run test:live` in `nano-banana-mcp`, then `tests/e2e-live.mjs` and `tests/live-media.mjs` in `skills/creative-studio`.
- [ ] Prices and models checked against the providers' pages; dates in `prices.mjs` updated.
- [ ] Secret scan of full git history is clean (run `gitleaks detect` or `trufflehog git file://.`; the first pass in 2026-12 found none).
- [ ] No private names, paths or client assets: the validator's leak scan passes, and `git grep -iE "omnisdr|cdsec|c:\\\\users"` returns only the install URLs.
- [ ] Author identity: git history carries the committer email. Rewrite with `git filter-repo --mailmap` first if that address should not be public.
- [ ] Ownership consistent: `LICENSE` holder, `.claude-plugin/*.json` and `.antigravity-plugin/plugin.json` author fields, and install URLs in `README.md` all name the final org. (Decided: omnisdr is the public owner; `LICENSE` keeps its original DimeDataCloud copyright line.)
- [ ] Every vendored dir still carries its `LICENSE` and `UPSTREAM_COMMIT.txt`; `THIRD_PARTY_NOTICES.md` is current.
- [ ] README pictures are ours and its cost table matches `spend.mjs prices`.
- [ ] Verify each install path on a clean machine: Claude Code plugin, `npx skills add`, `gemini extensions install`, `scripts/install.mjs`.

## Repository settings
Secret scanning + push protection, Dependabot alerts, private vulnerability reporting (SECURITY.md points at it), branch protection on `main` requiring the CI matrix, squash-merge only.

## Cut the release
1. Set the same version in `gemini-extension.json`, `.claude-plugin/plugin.json`, all three entries in `.claude-plugin/marketplace.json`, `.antigravity-plugin/plugin.json`, `nano-banana-mcp/package.json` and the five `SKILL.md` files. Run `npm run build` in `nano-banana-mcp`. Date the `CHANGELOG.md` entry.
2. `git tag vX.Y.Z && git push --tags`, then create the GitHub release from the changelog section.
