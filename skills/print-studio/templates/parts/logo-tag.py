# A keyring, bag tag or badge from a logo. Two parts that line up: the base in one colour, the logo in another.
# The logo is an SVG made of filled shapes. Without one you get a ring, so you can try the size first.
from build123d import *

logo = param("logo", "", "full path to the SVG")
size = param("size", 45, "longest side of the logo")
border = param("border", 4.0, "space around the logo")
base = param("base", 2.0, "base thickness")
raised = param("raised", 0.8, "how far the logo stands up")
hole = param("hole", 5.0, "keyring hole, 0 for none")

faces = [s for s in import_svg(logo) if isinstance(s, Face)] if logo else [f for f in (Circle(20) - Circle(13)).faces()]
if not faces:
    raise SystemExit("This SVG has no filled shapes. Turn text and outlines into filled shapes first.")
art = Compound(children=[Face(f.wrapped) if f.normal_at().Z > 0 else -f for f in faces])
box = art.bounding_box()
art = scale(art, by=size / max(box.size.X, box.size.Y))
box = art.bounding_box()
art = Pos(-box.center().X, -box.center().Y, 0) * art
box = box.size
plate = RectangleRounded(box.X + 2 * border, box.Y + 2 * border, min(border, 4))
if hole:
    ear = Pos(0, box.Y / 2 + border + hole / 2 - 1) * Circle(hole / 2 + 3)
    plate = plate + ear - Pos(0, box.Y / 2 + border + hole / 2) * Circle(hole / 2)
solids = [s for f in art.faces() for s in extrude(f, raised, dir=(0, 0, 1)).solids()]
parts = {"base": extrude(plate, base), "logo": Pos(0, 0, base) * (solids[0].fuse(*solids[1:]) if len(solids) > 1 else solids[0])}
