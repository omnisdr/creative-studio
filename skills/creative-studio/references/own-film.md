# Your own film, with the craft of one you admire

"I love how this ad works" is not "copy this ad". Route E in [07](../workflows/07-promo-video.md) remakes a film shot for shot, and is for films the user owns or has rights to. This is for everything else: keep *how it works*, change *what it is*.

1. **Measure theirs.**
   ```
   node scripts/recipe.mjs measure theirs.mp4 --words theirs.words.json --out creative/<job>/reference.json
   ```
   Then watch it. For each finding, write whether it was `measured`, `seen` or `guessed`. Note how each shot was made (filmed, AI, code, 3D, screen recording, moving still), because that decides what it costs to match.
2. **Write the recipe,** `creative/<job>/recipe.json`: at most three signature moves, and rules as shares, counts, order or comparisons. No clock times.
   ```json
   { "premise": "A bakery's oven replaces the car engine",
     "signature": ["each cut lands on a spoken word", "one object survives every scene change"],
     "rules": [
       { "id": "on-the-word", "measure": "cuts-on-words", "pass": 0.7, "from": "measured" },
       { "id": "long-ending", "measure": "end-hold", "pass": [1.5, 2.6], "from": "measured" },
       { "id": "warm-to-cold", "rule": "each scene is cooler in colour than the last", "from": "seen" } ],
     "carry": [{ "boundary": "1→2", "survives": "the round tray becomes the clock" }],
     "sources": [{ "file": "theirs.mp4", "role": "rhythm", "take": "cut timing", "leave": "story, people, music", "rights": "reference-only", "parts": ["theirs-frames"] }],
     "cant": ["They filmed real drivers. We would use stills or AI clips."] }
   ```
   Several films are fine, each with one job: rhythm, colour, sound.
3. **Try it on their film first:** `recipe.mjs check`. A rule their own film breaks is a wrong rule.
4. **Offer two or three different stories.** The user picks. Then rewrite each action to suit the new subject; don't just swap the noun.
5. **Say what can't be matched,** before any money is spent.
6. **Rough cut:** boxes, words and sound at full length. Free.
7. **One price for all the paid shots,** one yes ([spend](../workflows/00-setup.md)).
8. **Build,** then `recipe.mjs score`, `recipe.mjs clean` and the [film check](film-check.md) with `--reference theirs.mp4`. Stop after three rounds and say what still differs.

`carry` is what keeps it from being a slideshow: each scene change names what survives it, or says "hard cut on purpose".

**Keep good recipes** in `creative/_styles/`. A film marked `reference-only` can be measured, never used: no picture, no sound, no frame of it. A very close imitation can still cause rights trouble with new pictures, so keep the story different, and never imitate a real person's face or voice.
