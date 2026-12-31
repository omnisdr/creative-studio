# A box and a lid that drops in. Sizes are for the inside, because that is what has to fit your thing.
from build123d import *

inside_x = param("inside_x", 60, "inside, left to right")
inside_y = param("inside_y", 40, "inside, front to back")
inside_z = param("inside_z", 25, "inside, height under the lid")
wall = param("wall", 2.0, "wall thickness")
floor = param("floor", 1.6, "bottom and lid thickness")
corner = param("corner", 4.0, "how round the corners are")
lip = param("lip", 3.0, "how far the lid reaches in")

ox, oy, oz = inside_x + 2 * wall, inside_y + 2 * wall, inside_z + lip + floor
inner = max(corner - wall, 0.5)
body = extrude(RectangleRounded(ox, oy, corner), oz) - Pos(0, 0, floor) * extrude(RectangleRounded(inside_x, inside_y, inner), oz)

# The lid prints upside down, next to the box: the flat top sits on the plate.
fit = gap("snug")
lid = extrude(RectangleRounded(ox, oy, corner), floor)
plug = extrude(RectangleRounded(inside_x - fit, inside_y - fit, inner), lip)
plug -= extrude(RectangleRounded(inside_x - fit - 2 * wall, inside_y - fit - 2 * wall, max(inner - wall, 0.4)), lip)
lid = Pos(ox + 8, 0, 0) * (lid + Pos(0, 0, floor) * plug)

parts = {"body": body, "lid": lid}
