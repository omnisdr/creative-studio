# A small rounded figure made in Blender: the way to go for sculpted shapes that have no exact measurements.
import bpy

height = param("height", 60, "how tall")
ears = param("ears", 12, "ear length")

ball = bpy.data.metaballs.new("figure")
ball.resolution, ball.threshold = 0.05, 0.1
figure = bpy.data.objects.new("figure", ball)
bpy.context.collection.objects.link(figure)
for x, y, z, r in [(0, 0, 1.0, 1.7), (0, 0, 2.5, 1.2), (-0.7, -0.5, 0.3, 0.8), (0.7, -0.5, 0.3, 0.8)] + [(s * (0.45 + i * 0.04), 0, 3.0 + i * ears / 60, 0.45) for s in (-1, 1) for i in range(5)]:
    blob = ball.elements.new()
    blob.co, blob.radius = (x, y, z), r
bpy.context.view_layer.update()
mesh = bpy.data.meshes.new_from_object(figure.evaluated_get(bpy.context.evaluated_depsgraph_get()))
bpy.data.objects.remove(figure)
part = bpy.data.objects.new("creature", mesh)
bpy.context.collection.objects.link(part)

# Scale to size, then cut the bottom flat so it stands on the plate.
zs = [v.co.z for v in mesh.vertices]
k = height / ((max(zs) - min(zs)) * 0.92)
for v in mesh.vertices:
    v.co = (v.co.x * k, v.co.y * k, (v.co.z - min(zs)) * k - height * 0.08 / 0.92)
bpy.context.view_layer.objects.active = part
part.select_set(True)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.bisect(plane_co=(0, 0, 0), plane_no=(0, 0, 1), use_fill=True, clear_inner=True)
bpy.ops.object.mode_set(mode="OBJECT")
