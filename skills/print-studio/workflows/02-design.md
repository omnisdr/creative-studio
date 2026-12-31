# 02 · Research, design and refine a part

From an idea, a photo, a broken piece or a downloaded file to a part that's ready to slice.

## Intake

Look at what they gave you first. A photo of a broken part answers half of this. Ask only what's left, together:

**Q1** · header `Job`
> "What does it have to do?"
> - **Hold or mount something** — "I'll plan for the load"
> - **Fit onto or into something** — "I'll need a few measurements"
> - **Look good** — "A figure, a sign, a gift"

**Q2** · header `Where`
> "Where will it live?"
> - **Indoors (Recommended)** — "PLA is easy and stiff"
> - **Outdoors, in a car or near heat** — "PETG at least. PLA goes soft in a hot car"
> - **It has to bend or grip** — "TPU, which is rubbery"

**Q3** · header `Start`
> "Shall I look for a ready-made design first?"
> - **Yes, look first (Recommended)** — "Often quicker, if the licence allows it"
> - **Design it new** — "Made to your measurements"

Then ask for the exact sizes that matter, by name: "How wide is the shelf edge, in mm?" Calipers are best. A ruler is fine for things that only have to look right.

## Decide

- **Research** with your web tools before drawing. Look for: the maker's drawing or data sheet of whatever it must fit (phone, screw, pipe, rail), the standard size, and existing designs with their
  licence. Write each number with its source as a comment in the part file. Two sources disagree? Ask them to measure.
- **Tool** by shape: the table in [SKILL.md](../SKILL.md#choose-the-tool-by-the-shape). Mixed jobs can be both: a sculpted head from Blender on an exact base from CAD.
- **Direction on the plate, before drawing.** Prints split between layers, so the pull should run along them. Tall thin parts lie down. It decides the shape as much as the job does.
- **Sizes and gaps:** [design rules](../references/design-rules.md). **Plastic:** [materials](../references/materials.md).
- Tell them the plan in five lines: what, how big, which plastic, which way up, what you still need. A quick sketch in words is enough. Get a nod before the detail.

## Steps

1. **Write the part** in `creative/<job>/<part>.py`. Start from the nearest file in `templates/parts/`. Make every size they might change a `param("name", 40, "what it is, in their words")`, and use
   `gap("snug")`, `gap("press")` or `gap("moving")` where two pieces meet: it knows their printer. End with `part = ...` or `parts = {"body": ..., "lid": ...}`.
2. **Build it:** `node scripts/part-make.mjs creative/<job>/<part>.py --material PETG`. An error names the line. After three failed tries at the same spot, build it from simpler shapes.
3. **Check and look:** `node scripts/part-check.mjs <part>.stl` (`--load` if it carries weight, `--cut y=0` to see inside). Read the picture it draws. Is it what they asked for? Which way up?
   Do the holes go through? Fix, and look again, before showing it.
4. **Open the workbench** in the background: `node scripts/part-studio.mjs creative/<job>/<part>.py`. Tell them: "Drag to turn it. You can cut it open, measure, change any size, or press
   Point and click on what's wrong." Every time you save the file, their page updates, so they can watch you work.
5. **Take their notes:** `part-studio.mjs notes <part>.py`. Each has the spot in mm. Change only that, then `part-studio.mjs done <part>.py n1`. Sizes they typed are kept in `<part>.sizes.json`
   and used from then on.
6. **A tight fit? Test it small.** Cut the design down to just the joint, or print `templates/parts/fit-test.py` once per plastic.
7. **They press "This is right"**, or say so in the chat. Then slice: [03-print](03-print.md).

**A downloaded or scanned file:** check it first. Not solid, or inside out? Open it in Blender with a short `import bpy` file (merge by distance, fill holes, recalculate normals), check again, and compare
the size with a real measurement. Thingiverse, Printables and MakerWorld show the licence on the model's page.

**No browser they can reach** (a cloud session, a phone)? Show the `-look.png` in the chat and number the places to talk about.

## Verify

- [ ] `part-check.mjs` says ready, on the final file, for the right printer. Every "know" line is dealt with or told to them.
- [ ] You looked at the picture from all four sides, and cut open if it's hollow.
- [ ] Each size that must fit has a source. The ones you assumed are listed for them.
- [ ] No open notes. If it carries weight: say it's untested, and how to test it safely (hang twice the weight, nobody underneath, for a day).

## Outputs

`<part>.py` (the design), `<part>.stl` (to slice), `<part>.step` (to edit in other CAD; not from Blender, which saves `<part>.blend`), `<part>.3mf` for several pieces, `<part>-look.png`, and `job.md`
with the sizes, sources and choices.
