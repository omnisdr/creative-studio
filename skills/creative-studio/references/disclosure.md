# Ads: what has to be said, and what has to be true

For adverts shown in the United States. A checklist from public sources, last checked 25 December 2026. **Not legal advice.** The machine-readable version, with a source and a date for every rule, is `scripts/lib/ad-rules.mjs`. After 120 days its answers turn to "look again".

## The short version

1. **A real person or no person is the easy road.** Offer that first. Then most of this page doesn't apply.
2. **AI person or AI voice in an advert → this exact line:**
   > This performance features a synthetic performer. Contains AI-generated content.

   - **First line of the ad's text**, on every platform.
   - **Said aloud in the first few seconds** if the ad has sound. Twice if it is over a minute long.
   - **Never on the picture.** Nothing a viewer can see on the visual mentions AI.
3. **One version for every state.** The strictest rule wins, so there is nothing to choose by state.
4. **A disclosure doesn't excuse a misleading picture.** If the AI version isn't the same product, fix it.

Tell the user this once, plainly: "No court has ruled yet on whether a line in the ad text is prominent enough. Using a real person avoids the question." Record what they choose.

## Which rule asks for what

| If the ad has… | Then | Because of |
|---|---|---|
| A realistic AI person | The line above | New York (since 9 June 2026), California (from 1 January 2027), Pennsylvania (since 21 December 2026) |
| An AI voice | The line above, spoken too | California covers audio. New York doesn't |
| An AI scene around the real product, no people | Nothing, if it can't give a false idea of the product | Pennsylvania |
| A real person's face or voice made with AI | **Stop.** Written permission first | Likeness laws |
| An AI doctor, dentist, nurse, therapist | **Stop.** Don't make it | California AB 489 |
| Changed photos of property for sale or rent | A note beside the picture and a link to the original | California now, Wisconsin from 1 January 2027 |
| Politics or an election | **Stop.** Not covered here | Many state laws |
| Only AI-written words, or ordinary crop and colour work | Nothing | |

Outside the United States this page doesn't apply. The EU has its own labelling rule (AI Act, Article 50).

## What the words may claim

Every number, award, ranking and "since 1998" needs a confirmed fact in `facts.json`, beside `BRAND.md`:

```json
{ "facts": [
  { "text": "500 kitchens fitted since 2010", "source": "job book, counted by Sam", "by": "Sam (owner)", "date": "2026-12-01", "status": "confirmed" }
] }
```

- Only the user can confirm a fact. Something read on their website goes in as `"unconfirmed"` until they say yes.
- Extra rules run for `health`, `food`, `money`, `home` and `property`. Any other trade gets the general rules and an honest "there are no special rules here for this".
- Never reword a claim quietly. Show the problem, offer the fix, let the user choose.

## The hidden tag

Pictures made here carry a tag inside the file that says AI was used. Viewers never see it. Google Merchant Center requires it, and Amazon wants its own keyword when there is an AI person. Editing tools often drop it. `ad-compose.mjs` puts it back; for anything else, `ad-check.mjs tag <picture>`. Never remove one.

## Platforms change ads by themselves

Meta, Google, TikTok, ChatGPT and Microsoft can rewrite, translate, crop or animate a running ad, often switched on by default. A rewrite can drop the disclosure or add a claim nobody checked. `ad-check.mjs check` writes `PLATFORM-SETTINGS.md`, a page of switches for the user to click. The day after launch, compare a screenshot with `ad-check.mjs live`.

Some platforms put their own AI label over an ad once you declare it. TikTok, Google (in three states) and Amazon do. Creative Studio can't prevent that, so say so before the user picks an AI person.
