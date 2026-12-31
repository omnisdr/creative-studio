"""Runs one part file for part-make.mjs and writes the shapes it made.

A part file is ordinary build123d code. It gets two extra helpers:
    param("width", 40)   a size the owner may want to change later
    gap("snug")          the space to leave so two parts fit, for this printer and material (in total, not per side)
It must end with `part = ...` (one shape) or `parts = {"body": ..., "lid": ...}`.
"""
import json, pathlib, runpy, sys

from helpers import Helpers

job = json.loads(sys.stdin.read())
h = Helpers(job)

from build123d import Compound, Mesher, Shape, Unit, export_step, export_stl

scope = runpy.run_path(job["file"], init_globals={"param": h.param, "gap": h.gap}, run_name="part")
h.leftovers()
found = scope.get("parts") or ({"": scope["part"]} if scope.get("part") is not None else None)
if not found:
    raise SystemExit("The part file must end with `part = ...` or `parts = {...}`.")

out, stem, made, shapes = pathlib.Path(job["out"]), job["stem"], [], []
for name, shape in found.items():
    shape = getattr(shape, "part", shape)  # a builder, such as `with BuildPart() as p`
    if not isinstance(shape, Shape):
        shape = Compound(children=list(shape))
    if not shape.is_valid or shape.volume <= 0:
        raise SystemExit(f"{name or 'The part'} isn't a proper solid. Look for shapes that only touch, or a cut that removes everything.")
    base = out / (f"{stem}-{name}" if name else stem)
    if not export_stl(shape, f"{base}.stl", tolerance=0.02, angular_tolerance=0.15):
        raise SystemExit(f"Could not write {base}.stl")
    export_step(shape, f"{base}.step")
    box = shape.bounding_box().size
    made.append({"name": name or stem, "stl": f"{base}.stl", "step": f"{base}.step", "size": [round(v, 2) for v in (box.X, box.Y, box.Z)], "volume": round(shape.volume, 1)})
    shapes.append((name or stem, shape))
if len(shapes) > 1:
    # Parts keep the places the file gave them, so a two-colour part arrives in the slicer already lined up.
    mesher = Mesher(unit=Unit.MM)
    for name, shape in shapes:
        shape.label = name
        mesher.add_shape(shape, linear_deflection=0.02, angular_deflection=0.15)
    mesher.write(str(out / f"{stem}.3mf"))
print("RESULT " + json.dumps({"parts": made, "settings": h.used, "together": str(out / f"{stem}.3mf") if len(shapes) > 1 else None}))
