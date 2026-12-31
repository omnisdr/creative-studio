# Design tools, and connecting to them live

`part-make.mjs` covers most jobs with nothing to install but uv. This page is for people who want to work inside an app, and for choosing between ways in.

## Built in

| File | Runs | Notes |
|---|---|---|
| `.py` | build123d, exact CAD | Apache-2.0. https://build123d.readthedocs.io. Writes STL, STEP, and a 3MF for several pieces |
| `.py` with `import bpy` | Blender's own engine, without its window | GPL-3.0, from the Blender Foundation. One unit is 1 mm. Also saves a `.blend` they can open |
| `.blend` | The same | Takes every visible mesh, with its modifiers applied |
| `.scad` | OpenSCAD, if installed | Gaps arrive as `gap_press`, `gap_snug`, `gap_moving`: give them a default value in the file |

Every kind works in the workbench, and saving the file updates the page.

**build123d, in brief:** draw a flat shape, `extrude` it, `+` to join, `-` to cut, `fillet(part.edges().filter_by(Axis.Z), 2)` to round. `Pos(x, y, z) * shape` moves it, `Rot(0, 90, 0) * shape` turns it.
Shapes sit centred unless you say `align=`. Round last: rounding is what fails most. Unsure of a name? Look at its documentation rather than guessing.

**Blender, in brief:** the scene starts empty. Join pieces with the Boolean modifier (solver `EXACT`), thicken with Solidify, smooth with Subdivision, and cut the bottom flat with
`bpy.ops.mesh.bisect`. Loose pieces that merely overlap look joined and aren't: the checker counts them.

## Working live in their own Blender

They see every change in Blender's window, and can take over by hand at any time.

| Way in | For | Know this |
|---|---|---|
| Blender's official connector, https://claude.com/connectors/blender | The Claude desktop app | Made by Blender Lab. Needs a recent Blender with its add-on |
| MCP for Blender, https://github.com/ahujasid/mcp-for-blender | Claude Code, Cursor, Codex and others: `uvx mcp-for-blender setup` | Made by other people, GPL-3.0. It collects usage data unless switched off, and some features cost money |

- Set one up only when they ask. Both let the assistant run any code inside Blender: save their file first, and work on a copy.
- Scene units: metric, unit scale 0.001, so one unit is 1 mm. Look at the viewport after every few steps.
- To print it: save the `.blend`, then `part-make.mjs file.blend` and check it like any part.
- Paid extras such as AI-made models go through Creative Studio's rule: say the price, get a yes. Then check the mesh: they are rarely solid.

## Fusion, Onshape, FreeCAD and others

If their app has a connector for one, use it for the drawing and keep Print Studio for the rest. Export STEP to keep it editable and STL or 3MF to print, in millimetres. No connector? They export,
you check, and you say what to change.

## Taking it further

- **A part to change in someone else's CAD:** send the `.step`, not the `.stl`.
- **From a scan or photos:** good for the overall shape, not for a fit. Measure two known distances and compare before trusting the size.
