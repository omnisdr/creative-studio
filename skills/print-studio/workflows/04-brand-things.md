# 04 · Things with their brand on, and the pictures to sell them

Keyrings, bag tags, signs, badges, display stands. The logo becomes a real object, and Creative Studio turns photos of that object into a listing or an ad.

## Intake

`BRAND.md` has the colours and often the logo. None? Do Creative Studio's brand kit first. Then:

**Q1** · header `What`
> "What shall we make?"
> - **Keyring or bag tag (Recommended)** — "Small, quick, two colours"
> - **Sign or badge** — "Bigger, for a counter or a door"
> - **Stand for a product** — "Holds what you sell, with your logo on it"

**Q2** · header `Colours`
> "How many colours can your printer do at once?"
> - **One at a time (Recommended)** — "The printer pauses once and you swap the spool"
> - **Several, with an AMS** — "It swaps by itself"

## Decide

- **The logo must be theirs**, or they need permission. That goes for clubs, teams, characters and car makers too.
- **A logo for printing is simpler than on paper.** Filled shapes only, no shading. The thinnest line or gap is 0.8 mm at the final size; more is better. Too fine? Make it larger, or use the simple version of the logo.
- **Brand colours are close, not exact:** plastic comes in set colours. Name the nearest spool, and show it before printing fifty.
- A stand is a normal part: use [02-design](02-design.md), and add the logo the way `logo-tag.py` does.

## Steps

1. **Get the logo as an SVG** made of filled shapes. Only a picture? Trace it, or make a clean one with `nano_banana_svg` (that costs money: Creative Studio's estimate and yes first). Compare it with the original.
2. **Build:** copy `templates/parts/logo-tag.py`, then `node scripts/part-make.mjs tag.py --set logo=C:/path/logo.svg --set size=45`. You get the base, the logo, and both together in one `.3mf`.
3. **Look and refine** in the workbench, as always. Thin strokes show up under Check as thin walls.
4. **Slice the `.3mf`** in their slicer: two colours need a look at the preview. Give the base one colour and the logo the other. One spool? Add a pause at the height where the logo starts (the base thickness).
5. **Print one.** Then a plate of them. Work out the price per piece from the grams and hours in `printer.mjs look`: say what you counted, and that power and failed prints aren't in it.
6. **Photograph the real one:** three phone photos by a window. Creative Studio makes them into studio shots, ads and a page (its workflows 02, 05 and 08).

## Verify

- [ ] The printed logo reads at arm's length, and the ring hole takes the ring.
- [ ] Pictures used for selling show the printed thing, layer lines and all. A picture made from the 3D file is a preview: say so, and don't sell from it.
- [ ] Sold to children under 14, or used with food? Tell them there are safety rules for that, and [materials](../references/materials.md) before going further.

## Outputs

`tag.py`, `tag.stl` files and `tag.3mf`, the sliced file, one good sample, and photos ready for Creative Studio.
