# 09 · AI video

Real moving footage made by AI: a product turning in the light, steam off a cup, a camera moving through a room. From one
clip to a short film. Google's Gemini Omni is the default and uses the same key as the pictures. Higgsfield, fal, or any
provider the user has a key for plug in beside it.

**Is this the right workflow?** Real footage beats made footage, and costs nothing: use [06](06-video-edit.md) if they have
any. A promo built from still pictures, words and motion is [07](07-promo-video.md), about ten times cheaper. Come here when
the picture itself has to move.

## Intake

Look first: `BRAND.md`, `creative/*/shots/`, `creative/*/job.md`. Then ask in one call, only what you don't know yet.

1. **"What should the video be?"** · `Video`
   - **One clip (Recommended)**: "A few seconds for a post, an ad or a web page header"
   - **A short film**: "Several shots that tell a small story, 15 to 30 seconds"
   - **Change a video I have**: "New light, new background, take something out"
   - **Make a clip longer**: "Carry on from where it ends"
2. **"Where will people see it?"** · `Shape`
   - **Phone, full screen** (9:16): "Reels, TikTok, Shorts, Stories"
   - **Web page or YouTube** (16:9)
   - **Instagram or Facebook feed**: "Made upright, then cropped to 4:5"
3. **"Who is in it?"** · `People`
   - **Nobody (Recommended)**: "Product, place, hands off. The easiest to get right"
   - **AI-made people**: "Ads with them must say so in some states. I'll add the line"
   - **A real person**: "I'll need their written yes before I start"

## Decide

| If | Then |
|---|---|
| There's a photo of the real product or place | Start from it (`--first`). A made-up product isn't their product |
| It has to end on an exact picture (logo card, pack shot) | Give `--last` too. 3 to 10 seconds |
| The same thing must look the same across shots | Give 1 to 6 pictures with `--ref` |
| Any words, prices or logos on screen | Add them afterwards in [07](07-promo-video.md). Video models still misspell |
| Someone has to speak | `--speech`, with the exact words in quotes in the prompt. Or a voice-over on top, which is easier to fix |
| Sound matters | Describe it. The clip comes with sound; music is better added later so it can run under the cuts |
| A real person | Stop until you have their written yes. Put who and when in `consent`. Never a public figure or a child |

**Which provider.** Google unless there's a reason. Say it as a choice with a price, not as a list of model names.

| | Good for | Price, 8 seconds |
|---|---|---|
| **Google Omni** (default) | Everything here, no new account. 3 to 15 s, 16:9 or 9:16 | $0.19 draft (360p), $0.56 at 720p, $0.84 at 1080p |
| **Higgsfield** (`--provider higgsfield`) | One long take up to 45 s. A Kling draft can be finished as **exactly** the same clip | Asked live, before you pay |
| **fal** (`--provider fal --model …`) | A model none of the others have | Asked live, before you pay |
| **Their own** | A provider they already pay for | From the file they fill in |

## Steps

All commands are `node <skill>/scripts/video-gen.mjs …`. With the plugin, `studio_video` makes single clips too.

### One clip
1. **Write the prompt** in this order: subject and action · camera · light and look · sound. One action in one shot. Say what
   you don't want in plain words. *"A white ceramic cup on a walnut table, steam curling up. Slow push in at table height.
   Morning light from the left, soft shadows. Sound: quiet café, a spoon on a saucer."*
2. **Price it and get the yes.** `price --prompt … --people none --draft`, show the table, wait, then
   `spend.mjs approve <estimate> --words "<what they said>"`.
3. **Draft it** (`make … --draft --out creative/<job>/clips/cup-draft.mp4`). Watch it. Fix the prompt, not the model.
4. **Make the real one** once the idea works (`make … --size 1080p`). With Google this is a new take of the same shot.

### A short film
1. **Get the story agreed in words first:** one line a shot, 4 to 6 shots, 3 to 6 seconds each. Read it back.
2. **Make and approve the stills** with [02](02-product-shots.md), one a shot. A wrong still costs 5 cents to fix; a wrong clip
   costs ten times that.
3. **Write `creative/<job>/shots.json`:**
   ```json
   {
     "motion": "real", "shape": "9:16", "people": "none",
     "look": "Warm morning light, shallow focus, natural colour.",
     "shots": [
       { "id": "cup",  "seconds": 4, "first": "stills/cup.png", "prompt": "Steam curls up. Slow push in.", "sound": "quiet café" },
       { "id": "pour", "seconds": 5, "continues": "cup", "prompt": "Milk is poured from the right and swirls." },
       { "id": "end",  "seconds": 4, "first": "stills/pack.png", "prompt": "The box turns a little. Camera still." }
     ]
   }
   ```
   `continues` starts a shot from the last frame of the finished clip before it, so the join doesn't jump.
4. **One price, one yes:** `plan shots.json` prices every draft, one retake each and the finals. Show it, wait, approve.
5. **`draft`**, then **`sheet`** and show the user the sheet. They choose; you `pick shots.json cup 1 --to 3.5`.
6. **`final`** makes full quality for the kept shots only. Then join, caption and score it in [07](07-promo-video.md).

### Change or carry on
`change --clip a.mp4 --prompt "Make it dusk" --out b.mp4`: one short instruction works best. `extend --clip a.mp4 --seconds 6
--prompt "She sits down"`: up to 30 seconds in all. Clips Google made itself do both better, for 55 days.

### Adding a provider
- **Higgsfield or fal by key:** paste the key into the plugin's settings, or put `HF_API_KEY_ID` and `HF_API_KEY_SECRET`, or
  `FAL_KEY`, in `~/.creative-studio/keys.env`. Every clip is priced by the provider first and goes in the same spending record.
- **Higgsfield by signing in, no key:** `claude mcp add --transport http higgsfield https://mcp.higgsfield.ai/mcp`. This is
  Higgsfield's own connection. It spends the user's Higgsfield credits and Creative Studio can't see or limit the cost, so the
  app asks before each one. Say so, and prefer the key.
- **Any other:** copy `templates/video-providers/example-replicate.json` to `~/.creative-studio/video-providers/<name>.json`,
  fill it in from that company's own documentation, then `--provider <name>`. Its key goes only to the addresses in that file.

`video-gen.mjs providers` shows which are ready.

## Verify

- [ ] [Film check](../references/film-check.md) passed, every flagged moment looked at, one independent second look
- [ ] Watched from start to end, not just the first frame: hands, faces, product shape and label, anything that melts or multiplies
- [ ] The product is still *their* product: put the first and last frame beside the real photo
- [ ] No lettering made by the model is left on screen unless every letter is right
- [ ] Joins: the last frame of one shot and the first of the next don't jump
- [ ] It has sound, and the sound fits. Listen
- [ ] An ad with AI people or voices has its disclosure line
- [ ] The receipt matches what was approved: `spend.mjs receipt <job>`

**When it goes wrong.** *It failed:* tell the user what happened. Never hand over a moving still in its place without asking.
*It's still being made:* `resume <clip>.ticket.json`, free. *Two tries and the shot still isn't right:* change the shot, not
the wording. Fewer things moving, shorter, or start from a better still.

## Outputs

`creative/<job>/clips/*.mp4` · `shots.json` with every take, its cost and which part to use · `video-takes.json` (how each clip
was made) · `ai-use.json` (what AI made, for the disclosure) · next: [07](07-promo-video.md) to finish it, [05](05-ad-creatives.md)
for ad sizes.
