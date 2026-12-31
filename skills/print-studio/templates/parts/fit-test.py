# Print this once per material. Try the peg in each hole and say which one fits the way you want.
# Notches on the edge count the holes: one notch is the tightest.
from build123d import *

peg = param("peg", 10, "peg width")
gaps = [0.0, 0.1, 0.2, 0.3, 0.4, 0.5]

pitch, deep = peg + 6, 6
plate = extrude(Rectangle(pitch * len(gaps) + 4, peg + 12), deep)
for i, g in enumerate(gaps):
    x = (i - (len(gaps) - 1) / 2) * pitch
    plate -= Pos(x, 1.5, 0) * extrude(Rectangle(peg + g, peg + g), deep)
    for n in range(i + 1):
        plate -= Pos(x + (n - i / 2) * 2, -(peg + 12) / 2, 0) * extrude(Rectangle(1, 2), deep)
handle = extrude(Rectangle(peg + 6, peg + 6), 3) + Pos(0, 0, 3) * extrude(Rectangle(peg, peg), deep + 4)
parts = {"holes": plate, "peg": Pos(0, peg + 16, 0) * handle}
