# 06 · Video edit — talking-head cleanup, shorts, short ads

Source: herk-edit-kit (MIT). The two deterministic, transcript-driven stages are vendored and run from here:
[cut-silences](../vendor/herk-edit-kit/cut-silences/SKILL.md) (Agent 1) and
[cut-mistakes](../vendor/herk-edit-kit/cut-mistakes/SKILL.md) (Agent 2, review-gated). Everything after that
(captions, B-roll, motion cards, music, SFX, reels) lives in the full kit and is delegated to it. House style:
[EDITING-PLAYBOOK.md](../vendor/herk-edit-kit/EDITING-PLAYBOOK.md).

## Intake

Inventory: the recording path, an existing `*.json` word transcript next to it, prior `*.silence-edl.json`.

**Q1** · header `Edit goal`
> "What should come out the other end?"
> - **Clean cut (Recommended)** — "Same video, dead air and flubs removed — fast, no styling"
> - **Short / reel** — "A 15–60 s vertical cut with a hook, captions and B-roll"
> - **Short ad** — "A vertical ad from your footage: hook → proof → call to action"
> - **Full YouTube edit** — "Long-form with motion graphics, captions, music"

**Q2** · header `Pacing`
> "How tight should the pacing be?"
> - **Natural (Recommended)** — "Removes pauses over 0.55 s, keeps a breath (≈ 15–20 % shorter)"
> - **Punchy** — "Pauses over 0.35 s — fast, social pacing"
> - **Gentle** — "Pauses over 0.9 s only — teaching / calm delivery"

**Q3 — only if no transcript exists** · header `Transcript`
> "I need word timestamps. Which service?"
> - **Google (Recommended)** — "Uses the Gemini key you already have. I'll show the price first"
> - **Groq, OpenAI or ElevenLabs** — "If you have a key with one of them"
> - **I have one** — "Point me to the JSON (needs words with start/end)"

**Q4 — Short / Short ad only** · header `Reference`
> "Is there a reel whose style you want to match?"
> - **No — use house style** — "Herk playbook defaults (captions, B-roll order, sound palette)"
> - **Yes** — "Give me the path or link"

## Decide

- Q2 → `--gap`: Natural 0.55 · Punchy 0.35 · Gentle 0.9.
- **Clean cut** runs fully from this skill. Short / Short ad / Full edit need the full kit (`HERK_EDIT_KIT`);
  if it is missing, run the clean cut first (it is the kit's own stage 1–2 and is reusable), then offer the
  install from [00-setup](00-setup.md) Q3 — and check disk space before cloning.
- Mistake cuts are **judgment**: never auto-apply `recommend`. Emphasis ("never, never") and rhetorical doubling
  look like stutters.

## Steps — clean cut (all local, ffmpeg full build)

```
V=<abs path>/raw.mp4 ; D=<abs path>/creative/video ; K=<skill>/vendor/herk-edit-kit
node <skill>/scripts/transcribe.mjs "$V" --out "$D/raw.json"                 # skip if a transcript exists
node $K/cut-silences/scripts/cut-silences.mjs "$D/raw.json" --video "$V" --gap 0.55 --out-dir "$D"   # plan
#   read $D/raw.silence-decisions.md → tell the user: removed seconds / %, biggest pauses
node $K/cut-silences/scripts/cut-silences.mjs "$D/raw.json" --video "$V" --gap 0.55 --out-dir "$D" \
  --apply --output "$D/edited-silenced.mp4"
node $K/cut-mistakes/scripts/find-cut-candidates.mjs "$D/raw.silence-transcript.json" --out-dir "$D"
node <skill>/scripts/find-phrase-repeats.mjs "$D/raw.silence-transcript.json" --out-dir "$D"   # adds "it took, it took"
```

Why the extra steps (measured on a TTS test clip, Groq Whisper):
- `transcribe.mjs` sends Whisper a **verbatim prompt** by default. Without it Whisper silently dropped "the the",
  so cut-mistakes never saw the stutter. Tell it product names with `--words "<name>, <name>"`.
- `transcribe.mjs` **refines word timings with ffmpeg silencedetect**. Whisper stretched "And" over a 2.3 s pause
  (10.1–12.5 s), which hid that pause from cut-silences. Noisy room → `--silence-db -45`.
- Upstream's detector catches one-word stutters and whole-sentence retakes; `find-phrase-repeats.mjs` adds 2–4 word
  restarts and merges them into the same `raw.cut-candidates.json/.md`.

Review gate (required): read `$D/raw.cut-candidates.md` (stem = transcript name minus `.silence-transcript`). Present candidates in batches of ≤ 4 with
one `AskUserQuestion` per candidate (multi-question call):

> **Question:** "Cut this? …<context before> **[<removes>]** <context after>… (<type>, <confidence>)"
> · header `Cut #<n>` · options: **Cut it** — "<reason>" · **Keep** — "It's intentional (emphasis / rhythm)"

Put the recommendation first with "(Recommended)". Write approved cuts to `$D/approved-cuts.json`
(`{ "cuts": [{ "start", "end", "reason" }] }`), then:

```
node $K/cut-mistakes/scripts/apply-cuts.mjs "$D/raw.silence-transcript.json" --cuts "$D/approved-cuts.json" \
  --video "$D/edited-silenced.mp4" --output "$D/edited-clean.mp4" --apply
```

**Joins that click?** Upstream cuts the sound hard at every join. Cut again from the same plan with a 30 ms fade at each one,
and get a list of joins to look at:
```
node <skill>/scripts/film-fix.mjs joins "$V" --edl "$D/raw.silence-edl.json" --out "$D/edited-silenced.mp4"
```
(For a second round of cuts, use the first result as the input and `*.mistakes-edl.json` as the plan.)

Zero real mistakes is a valid outcome — don't cut natural speech to hit a quota.

## Steps — short, short ad, full edit (full kit)

1. Run the clean cut above (or let the kit do it — same scripts).
2. In the kit folder, hand off with the kit's own wording, e.g.:
   - Short / reel: *"Use short-form-edit on `<edited-clean.mp4>`. Reference reel: `<path or none>`. 1080×1920."*
   - Short ad: same, plus *"It's an ad: hook in the first 3 seconds, one proof point, CTA '<label from BRAND.md>'."*
   - Full edit: *"Use edit-video to edit `<path>`. Keep my examples. Show me the proposed mistake cuts."*
3. Carry over: `BRAND.md` colours/fonts (→ kit `style-profile.md`), 02 product shots as B-roll stills, 05 ad copy.
4. The kit's gates apply as written — the first: **"In the first 3 seconds is someone convinced they need to
   watch until the end?"** Plus its `validate-plan.mjs` / `validate-footage.mjs`, VERIFY.md and the
   entertainment review. Do not claim a pass from an empty validator result.

## Verify

- [ ] Transcript has word timestamps covering the whole file (`words.length` > 0, last `end` ≈ duration)
- [ ] `silence-decisions.md` removed % is plausible (natural ≈ 10–25 %); no word was cut (silences only)
- [ ] Cuts meant to land on the music do: `beats.mjs <film> --film <film>`
- [ ] Every applied mistake cut was approved by the user; a word cut out never changes what the person meant
- [ ] Re-transcribe `edited-clean.mp4` (`--no-refine`, cheap) and read it: no clipped words, no leftover restarts,
      no gap > the chosen `--gap` + pads
- [ ] [Film check](../references/film-check.md) passed, with `--cuts <film>.cuts.json` so every join was looked at, and
      `--captions` if there are any; duration = source − removed (± 0.1 s)
- [ ] Short/ad: the kit's 3-second hook gate and its VERIFY.md exist with measured results

## Outputs

`creative/video/edited-silenced.mp4`, `edited-clean.mp4`, EDLs, re-timed transcripts (feed captions and beat sync),
decisions logs → 07 for promo assembly, or the kit for styled edits.
