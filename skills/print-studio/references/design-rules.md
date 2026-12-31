# Sizes that print well (0.4 mm nozzle)

Starting points for an ordinary printer, checked by `part-check.mjs` where it can. What their own test print says wins: `printer.mjs fit`.

| Thing | Use | Why |
|---|---|---|
| Wall | 1.2 mm or more; 1.8 mm if it carries weight | Three or four lines of plastic. Under 0.45 mm may not print |
| Floor and lid | 0.8 mm or more; 1.2 mm feels solid | Four layers of 0.2 mm |
| Raised or cut letters | Strokes 0.8 mm, 0.6 mm deep, 6 mm tall | Thinner strokes break up |
| Pin or peg standing up | 4 mm thick or more | Thin ones snap between layers. Use a screw |
| Flat span between two walls | Up to about 30 mm | Longer ones sag |
| Slope under a part | 45° or steeper up from the plate | Shallower needs supports |
| Widest size | The plate less 5 mm each side | Leaves room for a brim |

## Gaps: the hole minus the peg, in total

| `gap(...)` | Start | Feels like |
|---|---|---|
| `press` | 0.1 mm | Pushed in, stays |
| `snug` | 0.2 mm | A lid: slides on, doesn't rattle |
| `moving` | 0.4 mm | A hinge or a drawer |

It's the total, not each side: a 10 mm peg with `gap("snug")` gets a 10.2 mm hole. Fits in every direction the same only for upright holes; a hole lying on its side comes out squashed at the top.
`templates/parts/fit-test.py` prints six holes from 0.0 to 0.5 mm: one notch is the tightest. Tell the studio which one felt right.

## Screws

| Screw | Hole it slides through | Hole it bites into |
|---|---|---|
| M3 | 3.4 mm | 2.5 to 2.8 mm, for a few uses |
| M4 | 4.5 mm | 3.3 to 3.6 mm |
| M5 | 5.5 mm | 4.2 to 4.5 mm |

For a screw that comes out often, use a nut in a pocket or a melted-in brass insert; take the size from the maker of the insert. Leave 2 mm or more of plastic around every hole.

## Strength

- Layers are the weak direction. Lay hooks and clips on their side so the bend follows the layers.
- More walls help more than more filling. Four walls and a quarter filled is strong; solid is mostly wasted.
- Round inside corners (2 mm or more). Sharp ones start cracks.
- Plastic creeps: a shelf that holds today can sag by summer. Plan for several times the load.

## So it stays on the plate

- Give it one flat side. Under about 100 mm² of contact needs a brim.
- Higher than four times its narrowest base: lay it down, widen the base, or print it slowly with a brim.
- The A1 moves the plate itself, front to back. A narrow base stands better with its long side that way (along Y).
- Put a 0.4 mm slope, not a round edge, where the part meets the plate: round edges start as an overhang, and the first layer spreads a little.
