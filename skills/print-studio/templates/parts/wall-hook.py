# A screw-on hook. It prints lying on its side, so the layers run along the bend instead of across it.
from build123d import *

reach = param("reach", 35, "how far it sticks out")
height = param("height", 70, "back plate height")
width = param("width", 22, "plate width")
thick = param("thick", 6, "arm and plate thickness")
tip = param("tip", 14, "how far the end turns up")
screw = param("screw", 4.5, "screw hole")

side = Rectangle(thick, height, align=(Align.MIN, Align.MIN)) + Rectangle(reach + thick, thick, align=(Align.MIN, Align.MIN)) + Pos(reach, 0) * Rectangle(thick, thick + tip, align=(Align.MIN, Align.MIN))
side += make_face(Polyline((thick, thick), (thick + 10, thick), (thick, thick + 10), close=True))
part = extrude(side, width)
for y in (height * 0.5, height - 10):
    part -= Pos(thick / 2, y, width / 2) * Rot(0, 90, 0) * Cylinder(screw / 2, thick * 2)
    part -= Pos(thick, y, width / 2) * Rot(0, -90, 0) * Cone(screw, screw / 2, screw / 2, align=(Align.CENTER, Align.CENTER, Align.MIN))
