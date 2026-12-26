# The film check

Every finished film goes through this before the user sees it: AI clips, promos, edits, remakes. Free, and nothing leaves the computer.

```
node scripts/film-check.mjs <film> --job creative/<job> --size 1080x1920 --seconds 15 \
     [--captions captions.srt] [--reference their-ad.mp4] [--cuts film.mp4.cuts.json] [--silent]
```

**1 · Fix every ✖.** Broken file, wrong shape, silent or distorted sound, blank first or last frame, dangerous flashing, a missing spoken disclosure. A few have a one-line repair:

| Problem | Repair |
|---|---|
| Blank first frame | `film-fix.mjs poster <film> --at <seconds of a good moment>` |
| Too quiet or too loud | `film-fix.mjs loud <film>` |
| Distorted | Nothing can undo it. Mix again from the clean recording, with a limiter at −1 dB |
| Clicks at the joins of a cut-down recording | `film-fix.mjs joins <raw> --edl <…silence-edl.json>` |

**2 · Look at every ?.** Open the pictures in `<film>.check/look-here/`. Write what the frame shows *before* deciding. Then change it, or keep it with a reason:
`film-check.mjs answer <film> <id> --words "The screen holds still so people can read the price."`

**3 · A second pair of eyes.** Start **one** fresh helper agent from this conversation. Give it only the folder `<film>.check/` (it holds `brief.md` and the frames) and the job's brief. Don't tell it what you were aiming for. It only looks and writes; it can't edit, spend or start others. Save what it wrote, then `film-check.mjs reviewed <film> --findings review.md`.
- Once per finished film, not per draft. It uses the user's plan, not the Gemini key.
- Only you, the main agent, may start it. No script and no Gemini call does this job.
- If you can't start one, tell the user first thing: "No independent review was run."

**4 · Small fixes stay small.** After changing one moment, `film-fix.mjs compare old.mp4 new.mp4 --seconds 3-5` shows whether anything else moved. Then check the new film again: a report belongs to one exact file.

**5 · Close.** `finish.mjs approve` with the user's own words, then `finish.mjs check`.

HyperFrames projects have their own check, which reads the project and not the film. Run both: `HYPERFRAMES_NO_TELEMETRY=1 npx hyperframes check` (that setting stops it sending usage data).

## Sound effects

`node scripts/sfx.mjs list` shows twelve built-in sounds; they are made on the spot, free, with no licence to check. Write `events.json` with the moment of each action; the loudest point of the sound lands there.

- One sound per real movement. If everything whooshes, nothing does.
- Light sounds for small things (swish, tick, pop), one big one for the reveal (riser into impact).
- They sit well under the voice by default. `--under -24` for quieter.
- You can't hear them. Tell the user so, and ask them to listen once before publishing.
