# 01 · Brand kit — `BRAND.md`, the single source of truth

> **Standalone:** needs no tools. Interview, write BRAND.md, and preview it as an HTML swatch page you screenshot and check (references/standalone-mode.md). Logo mark: simple SVG unless the image tools are present.

Adapted from herk-edit-kit `style-intake.md` (never pick a brand *for* the user) and scroll-craft's brief rules
(their words, not marketing prose). Every later workflow reads `BRAND.md`; nothing re-asks what is in it.

## Intake

Inventory first: logo files, existing product photos, a website URL, a brand PDF. **If they have a website, read it instead of
asking** (free):
```
node <skill>/scripts/brand-from-site.mjs https://their-site.com --out creative/brand
```
It saves a screenshot, a draft `BRAND.md` with colours, fonts and corners (each marked sure or a guess), the logo if it can, and
every claim with a number as an *unconfirmed* fact. Show the screenshot and the values, ask "What should I change?", and save the
result as `BRAND.md`. Ask only for what the site couldn't tell you. If the site refuses, ask for two or three screenshots and read
those. `--design` also writes `DESIGN.md`, a brand file other design tools understand.

**Q1 — open text, ask in prose (no menu):**
> "In a sentence or two: what is the product, and who buys it?"

**Q2** · header `Colours`
> "Do you have brand colours?"
> - **I have hex codes** — "Paste them; I'll assign roles (background, text, accent)"
> - **Use what you found** — "Use the palette I pulled from your site/logo (shown above)" *(only offer if found)*
> - **Pick for me** — "I'll propose 3 options from your product photos and you choose"
> - **Keep it neutral** — "Black/white/one accent — let the product carry the colour"

**Q3** · header `Type`
> "What should headlines feel like?"
> - **Clean modern** — "Plain and sharp — tech, wellness, everyday goods"
> - **Editorial** — "A serif with character — food, fashion, premium"
> - **Loud / impact** — "Heavy and wide — sport, drinks, streetwear"
> - **Match my site** — "Use the fonts already on my website"

**Q4** · header `Voice`
> "How should the copy sound?"
> - **Confident & short** — "Few words, big claims backed by facts"
> - **Warm & personal** — "Founder-voice, conversational"
> - **Playful** — "Jokes, wordplay, emoji OK"
> - **Technical** — "Specs, numbers, precise language"

**Q5** · header `Hard rules` · multiSelect
> "Anything that must never happen? (pick all that apply)"
> - **No invented numbers** — "No stats, ratings or counts unless I supply them"
> - **No people / faces** — "Product only, no models"
> - **Logo untouched** — "Never recolor, stretch or redraw the logo"
> - **No competitor look** — "Avoid looking like a named competitor (tell me who)"

## Decide

- ≤ 5 colours, each with a named meaning (herk rule). If they give 8, ask which 3 carry meaning.
- Check accent-on-background contrast; below 4.5:1 for text, flag it and propose a darker/lighter step.
- Name real fonts from Google Fonts with a reason, not the ones every AI page uses ([design layer](../references/design-layer.md) §1). Show two set in their own business name.
- One display family + one text family. Two sans-serifs that look alike → pick one.
- "Pick for me" → generate nothing; read their product photos (view them), propose 3 palettes as hex lists with
  one-line rationale each, ask once.

## Steps

1. Write `BRAND.md` in the project root using the template below. Verbatim user answers in quotes.
2. Record the **style preamble** — one paragraph reused verbatim at the top of every NB3 prompt in every workflow
   (scroll-craft's "one preamble = one shoot" rule). Build it from lighting, lens, surface, palette and mood.
   Templates: [../prompts/nb3-prompts.md](../prompts/nb3-prompts.md#style-preamble).
3. **Facts:** ask which claims are true ("Is it still 500 kitchens? Where does that come from?") and save the confirmed ones in
   `facts.json` beside `BRAND.md`. Ads can only use those ([disclosure](../references/disclosure.md)).
4. Show the file; ask "Anything to change?" once.

```markdown
# BRAND — <name>
## Product
"<their sentence>"   · buyer: <who>
## Palette (≤5, role · meaning)
- bg #......  · background
- ink #...... · text
- accent #... · <meaning>
## Type
- display: <family> <weights> (Google Fonts | file path)
- text: <family>
## Voice
<choice> — e.g. "<one sample line in that voice>"
## Logo
path: <path> · clearspace: <rule> · never: recolor, stretch
## Hard rules
- <each rule>
## Style preamble (paste verbatim, first paragraph of every NB3 prompt)
<paragraph>
## Source
[ ] user-supplied  [ ] derived from <url/photos>, confirmed  [ ] defaults, user declined
```

## Verify

- [ ] Every hex is valid 6-digit; accent/ink on bg contrast noted
- [ ] Style preamble contains no product claims, only look and light
- [ ] Hard rules copied into the file exactly

## Outputs

`BRAND.md` and `facts.json` → read by 02, 03, 04, 05, 07, 09. What the user corrects later is added under
"Learned from your corrections" (`notes.mjs learn`), only with their yes. Pass `hexColors` from the palette and `fontFamily` from Type to
`nano_banana_generate` whenever an image contains brand colour or text.
