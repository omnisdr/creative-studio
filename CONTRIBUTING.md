# Contributing

Thank you for looking. New workflows, fixes on other systems, clearer words and better checks are all welcome. [AGENTS.md](AGENTS.md) says where things are.

## What we hold to
1. **For business owners first.** If someone who runs a bakery wouldn't understand a sentence, rewrite it.
2. **Look, measure, then claim.** Every workflow ends in a check you can point at. A fix says what went wrong and comes with a test. Plant the fault and see the test catch it.
3. **Tests are free.** They pass with no key and spend nothing. Tests that call a paid service (`test:live`, `e2e-live.mjs`) are run by hand and never in CI.
4. **No money without a yes.** Anything paid goes through `paid()` in `scripts/lib/spend.mjs`.
5. **Few dependencies.** Scripts use plain Node. A new package needs a good reason.
6. **Other people's work keeps their name on it.** Leave `LICENSE` and `UPSTREAM_COMMIT.txt` in place, add new sources to `THIRD_PARTY_NOTICES.md`, and don't copy from projects without a licence that allows it.

## Before you open a pull request
Run the checks in [AGENTS.md](AGENTS.md#checks-free-no-key). A skipped test counts as a failure in CI, so it tells you what it needs.

Adding a video service? Copy `skills/creative-studio/templates/video-providers/example-replicate.json`. No code needed.

Changed a price or model? Edit `scripts/lib/prices.mjs` or `scripts/lib/models.mjs`, with the source page and today's date.
