"""Runs Blender (as the bpy package) for part-make.mjs: builds one part file, or opens a .blend, and writes each mesh as an STL.

One Blender unit is one millimetre. The part file starts from an empty scene and gets param() and gap(), like any other part.
Every visible mesh is a part, unless the file ends with `part = obj` or `parts = {"body": obj}`.
"""
import json, pathlib, runpy, sys

import bpy
from helpers import Helpers

job = json.loads(sys.stdin.read())
h, scope = Helpers(job), {}
if job["file"].endswith(".blend"):
    bpy.ops.wm.open_mainfile(filepath=job["file"], use_scripts=False)
    h.given = {}
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    units = bpy.context.scene.unit_settings
    units.system, units.scale_length, units.length_unit = "METRIC", 0.001, "MILLIMETERS"
    scope = runpy.run_path(job["file"], init_globals={"param": h.param, "gap": h.gap}, run_name="part")
    h.leftovers()
bpy.context.view_layer.update()
found = scope.get("parts") or ({"": scope["part"]} if scope.get("part") is not None else None)
if not found:
    seen = [o for o in bpy.context.scene.objects if o.type == "MESH" and o.visible_get()]
    found = {"" if len(seen) == 1 else bpy.path.clean_name(o.name): o for o in seen}
if not found:
    raise SystemExit("There is no visible mesh in this file.")

out, stem, made = pathlib.Path(job["out"]), job["stem"], []
if bpy.ops.object.mode_set.poll():
    bpy.ops.object.mode_set(mode="OBJECT")
for name, obj in found.items():
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    base = out / (f"{stem}-{name}" if name else stem)
    bpy.ops.wm.stl_export(filepath=f"{base}.stl", export_selected_objects=True, apply_modifiers=True, use_scene_unit=False, global_scale=1.0)
    size = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).dimensions
    made.append({"name": name or stem, "stl": f"{base}.stl", "size": [round(v, 2) for v in size]})
if not job["file"].endswith(".blend"):
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{stem}.blend"), check_existing=False)
print("RESULT " + json.dumps({"parts": made, "settings": h.used, "together": None}), flush=True)
