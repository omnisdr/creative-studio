# 03 · Slice, print and watch

From a checked part to a finished print. The person decides when the printer moves; you prepare, explain and watch.

## Intake

You need a part that passed [02-design](02-design.md), or their own file: run `part-check.mjs` on it first. Then:

**Q1** · header `Matters most`
> "What matters most for this one?"
> - **A good all-rounder (Recommended)** — "Normal layers, about average time"
> - **Strength** — "More walls, slower"
> - **Looks** — "Fine layers, slowest"
> - **Speed** — "A rough draft to test the size"

`get_printer_filaments` shows what's loaded. No printer connected? Ask which plastic and colour.

## Decide

- **Slice it here** when it's one plastic with few or no supports. Use their saved template if there is one: `list_templates`, `slice_with_template`. Otherwise `slice_stl` with `quality` and `strength`.
- **Have them slice it** in OrcaSlicer or Bambu Studio when it has several colours, many supports, or took a lot of work. Open the `.3mf` there, choose colours, look at the layer preview, export the sliced file
  (`.gcode.3mf`), and give you the path. Seeing the preview catches what nothing else does.
- **Tall or narrow, or little touching the plate?** Add a brim. The A1's plate moves front to back, so turn the long side of a narrow base that way.

## Steps

1. **Slice.** Keep supports off unless the checker showed undersides that need them. Tell them what you chose.
2. **Read the sliced file:** `node scripts/printer.mjs look <file> --plate 1`. It gives the time, the grams, the heat, and stops on a wrong printer, wrong nozzle, too much heat, or a
   plastic that would wear the nozzle. Problems mean slicing again, never working round it.
3. **Check the machine:** `get_printer_status` (idle, no errors), the right spool loaded, and `camera_snapshot`: is the plate empty? Look at the picture. A picture can miss a clear leftover, so ask too.
4. **Ask for the yes.** One message: what, how long, which plastic and how much, and "Is the plate empty and clean, and is someone at home for the first layers?" Wait.
5. **After their yes:** `node scripts/printer.mjs approve "<file>" --plate 1`, on its own. In Claude Code the app asks them again; that's on purpose. If prompts are off, give them that one line to run
   themselves. Then `print_3mf` with `three_mf_path`, `plate_index` (it counts from 0, so plate 1 is 0) and `auto_match_ams` if they have an AMS. One yes is one print. A changed file needs a new one.
6. **No connection?** Tell them to open the sliced file in their slicer and press print. That's a normal way to finish.
7. **Watch the first layer.** After about five minutes take a snapshot. Good: flat, even lines stuck to the plate. Bad: curled corners, gaps, a line dragging. Bad or unsure: `pause_print` straight away,
   show the picture, and ask.
8. **Then look now and again**, about every half hour on a long print, not every minute. You only see it when you look, so never promise to guard it. Someone should be able to reach the printer.
9. **A piece came loose?** Pause. `list_3mf_plate_objects` gives the numbers, and after their yes `approve --do skip_objects --detail 12`. Resuming and stopping for good need a yes too.

## Verify

- `print_3mf` can say "unconfirmed". Look at `get_printer_status` before you say it started.
- Finished? Take a last snapshot. Let the plate cool before they bend it, or the part can warp.
- Ask how it fits, with a number: "How many mm too tight?" Then `node scripts/printer.mjs fit snug --change 0.1 --material PETG --note "lid too tight"`. Every later part with `gap("snug")` uses it.

| They see | Usually | Try |
|---|---|---|
| Corners lift | Dirty plate, big flat part | Wash the plate with soap, add a brim |
| Hairs between parts | Damp plastic, too hot | Dry the spool, 5 °C cooler |
| Splits along the layers | Pulled across the layers | Turn the part, more walls, PETG |
| Rough undersides | Too steep | Slope to 45°, or supports |
| Spaghetti | Came loose from the plate | Brim, clean plate, lie it down |
| Holes too small | Normal: they print a little tight | Bigger gap, or drill it out |

## Outputs

The sliced file, a line in `job.md` for each print (file, plastic, settings, time, how it came out), the last snapshot if they want it, and the learned gap.
