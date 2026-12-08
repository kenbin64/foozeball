"""Build the full-size 1970s foosball table and room in Blender.

Run from the game folder with:
  blender --background --python tools/build_scene.py

The scene uses the supplied blueman.glb and redman.glb as its figure meshes.
The exported GLB is the runtime scene; the BLEND file remains editable.
"""

import bpy
import math
import os
from mathutils import Vector


ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ASSETS = os.path.join(ROOT, "assets")
SOURCE_MODELS = {
    "HOME": os.path.join(ASSETS, "blueman-source.glb"),
    "AWAY": os.path.join(ASSETS, "redman-source.glb"),
}

# Full adult Tornado Classic reference proportions, in metres. Its listed cabinet
# is 56 x 30 x 36 in and its listed playfield is 47.5 x 27 in. Table brands vary.
TABLE_LENGTH = 1.4224
TABLE_WIDTH = 0.762
TABLE_HEIGHT = 0.9144
FIELD_LENGTH = 1.2065
FIELD_WIDTH = 0.6858
FIELD_Z = 0.81
WALL_TOP = TABLE_HEIGHT
WALL_HEIGHT = WALL_TOP - FIELD_Z
BALL_RADIUS = 0.017
PLAYER_HEIGHT = 0.130
PLAYER_SCALE = PLAYER_HEIGHT / 4.26
PLAYER_PIVOT_SOURCE_Y = 2.75


def material(name, color, roughness=0.55, metallic=0.0, emission=None):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission:
        key = "Emission Color" if "Emission Color" in bsdf.inputs else "Emission"
        bsdf.inputs[key].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 0.7
    return mat


def add_parent(obj, parent):
    if not parent:
        return obj
    world = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_world = world
    return obj


def box(name, loc, dims, mat, bevel=0.0, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Soft manufactured edges", "BEVEL")
        mod.width = bevel
        mod.segments = 3
        mod.profile = 0.5
        obj.modifiers.new("Weighted corner normals", "WEIGHTED_NORMAL")
    if mat:
        obj.data.materials.append(mat)
    return add_parent(obj, parent)


def cylinder(name, loc, radius, depth, mat, axis="Z", vertices=32, parent=None):
    rotation = {
        "X": (0, math.pi / 2, 0),
        "Y": (math.pi / 2, 0, 0),
        "Z": (0, 0, 0),
    }[axis]
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=vertices, radius=radius, depth=depth,
        location=loc, rotation=rotation,
    )
    obj = bpy.context.object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return add_parent(obj, parent)


def sphere(name, loc, scale, mat, segments=20, rings=12, parent=None):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments, ring_count=rings, radius=1, location=loc,
    )
    obj = bpy.context.object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if mat:
        obj.data.materials.append(mat)
    return add_parent(obj, parent)


def torus(name, loc, major, minor, mat, axis="Z", parent=None):
    rotation = {
        "X": (0, math.pi / 2, 0),
        "Y": (math.pi / 2, 0, 0),
        "Z": (0, 0, 0),
    }[axis]
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major, minor_radius=minor,
        major_segments=48, minor_segments=10,
        location=loc, rotation=rotation,
    )
    obj = bpy.context.object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return add_parent(obj, parent)


def triangle(name, points, mat):
    mesh = bpy.data.meshes.new(name + " mesh")
    mesh.from_pydata(points, [], [(0, 1, 2)])
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def line(name, points, radius, mat, parent=None):
    curve = bpy.data.curves.new(name + " path", "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 1
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for point, coord in zip(spline.points, points):
        point.co = (*coord, 1.0)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return add_parent(obj, parent)


def text_mesh(name, body, loc, size, mat, rotation=(0, 0, 0), align="CENTER"):
    curve = bpy.data.curves.new(name + " text", "FONT")
    curve.body = body
    curve.size = size
    curve.extrude = 0.0004
    curve.bevel_depth = 0.0001
    curve.align_x = align
    try:
        curve.font = bpy.data.fonts.load(r"C:\Windows\Fonts\arialbd.ttf")
    except Exception:
        pass
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    obj.name = name
    return obj


def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def empty(name, loc):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.035
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    return obj


def make_room(mats):
    # Dark lounge floor, with a subdued geometric carpet pattern.
    box("ROOM_CARPET", (0, 0, -0.075), (6.8, 5.8, 0.15), mats["carpet"])
    box("RUG_BORDER", (0, 0, 0.006), (4.8, 3.7, 0.012), mats["rug-edge"])
    box("RUG_FIELD", (0, 0, 0.014), (4.55, 3.45, 0.012), mats["rug"])
    for i in range(-5, 6):
        x = i * 0.38
        triangle("RUG_CHEVRON_%02d" % (i + 5), [
            (x - 0.16, -1.65, 0.022), (x + 0.16, -1.65, 0.022),
            (x, -1.40, 0.022),
        ], mats["rug-gold"] if i % 2 else mats["rug-olive"])
        triangle("RUG_CHEVRON_TOP_%02d" % (i + 5), [
            (x - 0.16, 1.65, 0.022), (x, 1.40, 0.022),
            (x + 0.16, 1.65, 0.022),
        ], mats["rug-olive"] if i % 2 else mats["rug-gold"])

    # Walnut-panelled back wall and side returns. The open near side is the player entry.
    box("BACK_WALL_UPPER", (0, 2.65, 2.16), (6.2, 0.12, 2.5), mats["wall-cream"])
    box("BACK_WALL_WOOD_BAND", (0, 2.57, 0.73), (6.2, 0.22, 1.46), mats["wood-dark"])
    box("LEFT_WALL", (-3.08, 0.35, 1.57), (0.12, 4.7, 3.14), mats["wall-cream"])
    box("RIGHT_WALL", (3.08, 0.35, 1.57), (0.12, 4.7, 3.14), mats["wall-cream"])
    for x in [i * 0.38 for i in range(-8, 9)]:
        box("WALL_PANEL_GROOVE", (x, 2.435, 0.74), (0.012, 0.018, 1.38), mats["wood-trim"])
    box("WALL_CHAIR_RAIL", (0, 2.405, 1.46), (6.2, 0.035, 0.045), mats["wood-trim"], 0.012)
    # Quiet 70s wallpaper motifs behind the table.
    for i, x in enumerate([-2.25, -1.5, -0.75, 0, 0.75, 1.5, 2.25]):
        ring_mat = mats["rug-gold"] if i % 2 else mats["rug-olive"]
        torus("WALL_MOTIF_%02d" % i, (x, 2.565, 2.08), 0.16, 0.009, ring_mat, axis="Y")
        sphere("WALL_MOTIF_CENTER_%02d" % i, (x, 2.55, 2.08), (0.026, 0.012, 0.026), mats["wall-cream"], 16, 10)
    # The neon is deliberately dim: it reads as atmosphere, not another key light.
    box("SIGN_BACKPLATE", (0, 2.49, 2.92), (1.75, 0.06, 0.34), mats["wood-dark"], 0.045)
    box("SIGN_GLOW", (0, 2.445, 2.92), (1.60, 0.018, 0.24), mats["neon-teal"], 0.025)
    text_mesh("ROOM_SIGN", "FOOSBALL 76", (0, 2.424, 2.85), 0.19, mats["neon-cream"], rotation=(math.pi / 2, 0, 0))

    # A low ceiling cap keeps the room dark while leaving the table visible.
    box("CEILING", (0, 0.55, 3.38), (6.25, 4.3, 0.12), mats["ceiling"])
    # 1970s saucer pendant: smoked orange shell, cream diffuser, brass trim.
    cylinder("PENDANT_STEM", (0, 0, 3.18), 0.012, 0.34, mats["brass"], axis="Z")
    bpy.ops.mesh.primitive_cone_add(
        vertices=48, radius1=0.39, radius2=0.10, depth=0.24,
        location=(0, 0, 2.98),
    )
    shade = bpy.context.object
    shade.name = "RETRO_PENDANT_SHADE"
    shade.data.materials.append(mats["lamp-orange"])
    torus("PENDANT_RIM", (0, 0, 2.86), 0.365, 0.012, mats["brass"])
    sphere("PENDANT_DIFFUSER", (0, 0, 2.85), (0.30, 0.30, 0.025), mats["lamp-cream"])


def build_player_mesh(source_path, team, mats):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=source_path)
    imported = [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in before]
    src = next((o for o in imported if o.type == "MESH"), None)
    if not src:
        raise RuntimeError("No figure mesh found in " + source_path)
    old_mesh = src.data
    source_y = [poly.center.y for poly in old_mesh.polygons]
    mesh = old_mesh.copy()
    mesh.name = "PLAYER_MESH_" + team
    for vertex in mesh.vertices:
        old = vertex.co.copy()
        # Source is Y-up. Re-map to Blender Z-up: source Z is forward, source X is width.
        vertex.co = Vector((
            (old.z - 0.612) * PLAYER_SCALE,
            (old.x - 0.615) * PLAYER_SCALE,
            (old.y - PLAYER_PIVOT_SOURCE_Y) * PLAYER_SCALE,
        ))
    mesh.materials.clear()
    material_names = ["player-white", "home-kit" if team == "HOME" else "away-kit", "yellow", "face-dark", "home-stripe" if team == "HOME" else "away-stripe"]
    for key in material_names:
        mesh.materials.append(mats[key])
    for poly, y in zip(mesh.polygons, source_y):
        if y < 0.34:
            poly.material_index = 2
        elif y > 4.00:
            poly.material_index = 2
        elif y > 3.36:
            poly.material_index = 0
        elif 2.64 <= y <= 2.77 or 3.00 <= y <= 3.09:
            poly.material_index = 4
        elif 2.05 <= y <= 3.36:
            poly.material_index = 1
        else:
            poly.material_index = 0
    bpy.data.objects.remove(src, do_unlink=True)
    for obj in imported:
        if obj != src and obj.name in bpy.data.objects:
            bpy.data.objects.remove(obj, do_unlink=True)
    return mesh


def add_face_details(figure, mats, team, index):
    # The supplied sculpts carry the main face. Add a stern brow, eyes, and frown
    # as small raised details so the expression still reads at table distance.
    # Both source meshes point along local +X. AWAY figures are rotated by pi
    # when attached to their rods, so facial details must share that local
    # forward axis and inherit the same team rotation.
    direction = 1
    face_x = 0.021 * direction
    head_z = 0.034
    for side in (-1, 1):
        sphere("PLAYER_EYE_%s_%d_%d" % (team, index, side),
               (face_x, side * 0.0039, head_z), (0.0017, 0.00125, 0.00145),
               mats["face-dark"], 12, 8, parent=figure)
        brow = box("PLAYER_BROW_%s_%d_%d" % (team, index, side),
                   (face_x, side * 0.0039, head_z + 0.0031),
                   (0.0016, 0.0053, 0.0011), mats["face-dark"], parent=figure)
        brow.rotation_euler.x = -0.30 if side < 0 else 0.30
    sphere("PLAYER_NOSE_%s_%d" % (team, index),
           (face_x + 0.0013 * direction, 0, head_z - 0.002),
           (0.0016, 0.0016, 0.0020), mats["player-white"], 12, 8, parent=figure)
    line("PLAYER_FROWN_%s_%d" % (team, index), [
        (face_x + 0.001 * direction, -0.0042, head_z - 0.0054),
        (face_x + 0.001 * direction, 0, head_z - 0.0067),
        (face_x + 0.001 * direction, 0.0042, head_z - 0.0054),
    ], 0.0006, mats["face-dark"], parent=figure)
    # A small molded yellow cap with a short visor.
    sphere("PLAYER_CAP_%s_%d" % (team, index),
           (0.003 * direction, 0, 0.047), (0.014, 0.017, 0.006), mats["yellow"], 16, 8, parent=figure)
    box("PLAYER_CAP_BRIM_%s_%d" % (team, index),
        (0.015 * direction, 0, 0.0435), (0.018, 0.027, 0.003), mats["yellow"], parent=figure)


def add_foosball_table(mats):
    half_l = FIELD_LENGTH / 2
    half_w = FIELD_WIDTH / 2
    cabinet_y = TABLE_WIDTH / 2
    # Cabinet core and exterior 1970s split: walnut paneling below, cream Formica above.
    # Keep the playfield cavity open. The support frame sits underneath the
    # turf; a solid cabinet block here would cover the playing surface.
    box("FIELD_SUPPORT_FRAME", (0, 0, FIELD_Z - 0.041),
        (FIELD_LENGTH + 0.035, FIELD_WIDTH + 0.035, 0.040), mats["wood-dark"], 0.010)
    port_half = BALL_RADIUS + 0.004
    port_z = FIELD_Z + BALL_RADIUS
    for side in (-1, 1):
        y = side * (cabinet_y + 0.004)
        panel_min = -(TABLE_LENGTH - 0.04) / 2
        panel_max = (TABLE_LENGTH - 0.04) / 2
        port_bottom = port_z - port_half
        port_top = port_z + port_half
        lower_bottom = 0.775 - 0.045
        lower_top = 0.775 + 0.045
        upper_bottom = 0.865 - 0.045
        upper_top = 0.865 + 0.045
        for index, (a, b) in enumerate([(panel_min, -port_half), (port_half, panel_max)]):
            box("SIDE_LOWER_WALNUT_%d_%d" % (side, index), ((a + b) / 2, y, 0.775),
                (b - a, 0.022, 0.09), mats["wood-walnut"], 0.006)
            box("SIDE_FORMICA_UPPER_%d_%d" % (side, index), ((a + b) / 2, y, 0.865),
                (b - a, 0.024, 0.09), mats["formica"], 0.006)
        box("SIDE_LOWER_WALNUT_PORT_BASE_%d" % side,
            (0, y, (lower_bottom + min(lower_top, port_bottom)) / 2),
            (port_half * 2, 0.022, min(lower_top, port_bottom) - lower_bottom), mats["wood-walnut"], 0.003)
        box("SIDE_FORMICA_PORT_CAP_%d" % side,
            (0, y, (max(upper_bottom, port_top) + upper_top) / 2),
            (port_half * 2, 0.024, upper_top - max(upper_bottom, port_top)), mats["formica"], 0.003)
        # Alternating walnut slats make the lower half read as 70s veneer paneling.
        for i in range(11):
            x = -0.58 + i * 0.116
            if abs(x) < port_half + 0.004:
                continue
            box("WOOD_PANEL_SLAT_%d_%02d" % (side, i), (x, y + side * 0.013, 0.775),
                (0.006, 0.004, 0.078), mats["wood-trim"] if i % 2 else mats["wood-light"])
        # The upper half carries a geometric orange / avocado panel and a readable badge.
        badge_x = 0.34
        box("RETRO_BADGE_%d" % side, (badge_x, y + side * 0.016, 0.865), (0.52, 0.008, 0.060), mats["badge-orange"], 0.018)
        for j in range(5):
            x = 0.14 + j * 0.10
            box("FORMICA_STRIPE_%d_%d" % (side, j), (x, y + side * 0.021, 0.865),
                (0.095, 0.006, 0.007), mats["rug-gold"] if j % 2 else mats["rug-olive"])
        text_mesh("CABINET_WORDMARK_%d" % side, "FOOSBALL", (badge_x, y + side * 0.027, 0.848), 0.050,
                  mats["formica-ink"], rotation=(math.pi / 2 if side < 0 else -math.pi / 2, 0, 0))

    # End aprons continue the same retro wood and Formica treatment.
    for end in (-1, 1):
        x = end * (TABLE_LENGTH / 2 + 0.008)
        box("END_LOWER_WALNUT_%d" % end, (x, 0, 0.775), (0.022, TABLE_WIDTH - 0.04, 0.09), mats["wood-walnut"], 0.008)
        box("END_FORMICA_%d" % end, (x, 0, 0.865), (0.024, TABLE_WIDTH - 0.04, 0.09), mats["formica"], 0.008)
        for j in range(5):
            y = -0.23 + j * 0.115
            box("END_PANEL_STRIPE_%d_%d" % (end, j), (x + end * 0.014, y, 0.865),
                (0.006, 0.006, 0.062), mats["rug-gold"] if j % 2 else mats["rug-olive"])

    # Full-size, four-leg stand with slightly raked legs and brass leveler feet.
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg = box("TABLE_LEG_%d_%d" % (sx, sy),
                      (sx * 0.52, sy * 0.27, 0.36), (0.095, 0.095, 0.72), mats["wood-walnut"], 0.018)
            leg.rotation_euler.y = sx * math.radians(4)
            cylinder("LEG_LEVELER_%d_%d" % (sx, sy), (sx * 0.52, sy * 0.27, 0.018),
                     0.052, 0.036, mats["brass"], axis="Z")
        box("SIDE_STRETCHER_%d" % sx, (sx * 0.50, 0, 0.34), (0.055, 0.62, 0.07), mats["wood-dark"], 0.012)

    # Recessed green playfield with a restrained woven surface.
    box("FIELD_BASE", (0, 0, FIELD_Z - 0.018), (FIELD_LENGTH, FIELD_WIDTH, 0.036), mats["turf"], 0.006)
    line_z = FIELD_Z + 0.001
    line("FIELD_OUTLINE", [(-half_l + 0.012, -half_w + 0.012, line_z),
                           (half_l - 0.012, -half_w + 0.012, line_z),
                           (half_l - 0.012, half_w - 0.012, line_z),
                           (-half_l + 0.012, half_w - 0.012, line_z),
                           (-half_l + 0.012, -half_w + 0.012, line_z)], 0.0022, mats["field-line"])
    box("HALFWAY_LINE", (0, 0, line_z), (0.003, FIELD_WIDTH - 0.025, 0.002), mats["field-line"])
    torus("CENTER_CIRCLE", (0, 0, line_z + 0.001), 0.105, 0.0022, mats["field-line"])
    for end in (-1, 1):
        x = end * (half_l - 0.055)
        for y in (-0.13, 0.13):
            box("PENALTY_BOX_SIDE_%d_%s" % (end, str(y)), (end * (half_l - 0.095), y, line_z), (0.003, 0.12, 0.002), mats["field-line"])
        box("PENALTY_BOX_BACK_%d" % end, (x, 0, line_z), (0.003, 0.26, 0.002), mats["field-line"])
        cylinder("PENALTY_SPOT_%d" % end, (end * (half_l - 0.16), 0, line_z + 0.001), 0.005, 0.0012, mats["field-line"], axis="Z", vertices=20)

    # Small raised corner ramps. Their game collision planes return slow balls to play.
    ramp = 0.115
    for sx in (-1, 1):
        for sy in (-1, 1):
            triangle("CORNER_RETURN_RAMP_%d_%d" % (sx, sy), [
                (sx * half_l, sy * half_w, FIELD_Z + 0.022),
                (sx * (half_l - ramp), sy * half_w, FIELD_Z + 0.001),
                (sx * half_l, sy * (half_w - ramp), FIELD_Z + 0.001),
            ], mats["turf-ramp"])
            box("CORNER_RAMP_LIP_%d_%d" % (sx, sy),
                (sx * (half_l - ramp * 0.55), sy * (half_w - ramp * 0.55), FIELD_Z + 0.018),
                (0.004, 0.004, 0.028), mats["field-line"])

    # White inner walls. The side serve hole is a real port with a visible white collar.
    for side in (-1, 1):
        y = side * (half_w + 0.008)
        for a, b in [(-half_l, -port_half), (port_half, half_l)]:
            box("INNER_SIDEWALL_%d_%.2f" % (side, a), ((a + b) / 2, y, FIELD_Z + WALL_HEIGHT / 2),
                (b - a, 0.022, WALL_HEIGHT), mats["wall-white"], 0.008)
        port_top = port_z + port_half
        if port_top < WALL_TOP:
            box("INNER_SIDEWALL_PORT_ABOVE_%d" % side,
                (0, y, (port_top + WALL_TOP) / 2),
                (port_half * 2, 0.022, WALL_TOP - port_top), mats["wall-white"], 0.003)
        torus("SERVE_PORT_RIM_%d" % side, (0, side * (half_w + 0.019), port_z),
              BALL_RADIUS + 0.010, 0.004, mats["wall-white"], axis="Y")
        torus("SERVE_PORT_OUTER_RIM_%d" % side, (0, side * (cabinet_y + 0.016), port_z),
              BALL_RADIUS + 0.010, 0.004, mats["wall-white"], axis="Y")
    goal_half = 0.105
    for end in (-1, 1):
        x = end * (half_l + 0.008)
        for a, b in [(-half_w, -goal_half), (goal_half, half_w)]:
            box("INNER_ENDWALL_%d_%.2f" % (end, a), (x, (a + b) / 2, FIELD_Z + WALL_HEIGHT / 2),
                (0.022, b - a, WALL_HEIGHT), mats["wall-white"], 0.008)
        box("GOAL_BACK_%d" % end, (end * (half_l + 0.045), 0, FIELD_Z + 0.045),
            (0.07, goal_half * 2, 0.08), mats["goal-dark"], 0.01)
        for y in (-goal_half, goal_half):
            cylinder("GOAL_POST_%d_%s" % (end, str(y)), (end * (half_l + 0.018), y, FIELD_Z + 0.037),
                     0.008, 0.075, mats["wall-white"], axis="Z")
        box("GOAL_CROSSBAR_%d" % end, (end * (half_l + 0.018), 0, FIELD_Z + 0.075),
            (0.025, goal_half * 2, 0.010), mats["wall-white"], 0.004)

    # Two real sliding score cubes and matching two-level abacus rails on both sides.
    track_min, track_max = -0.47, 0.47
    for team, side, marker_mat in [("HOME", -1, mats["home-kit"]), ("AWAY", 1, mats["away-kit"])]:
        y = side * (TABLE_WIDTH / 2 - 0.045)
        z = WALL_TOP + 0.010
        box("SCORE_RAIL_%s" % team, (0, y, z), (0.99, 0.025, 0.018), mats["wood-trim"], 0.006)
        for n in range(11):
            x = track_min + (track_max - track_min) * n / 10
            box("SCORE_TICK_%s_%d" % (team, n), (x, y, z + 0.014), (0.006, 0.032, 0.013), mats["brass"], 0.002)
        cube = box("SCORE_%s" % team, (track_min, y, z + 0.028), (0.040, 0.040, 0.032), marker_mat, 0.006)
        cube["team"] = team
        text_mesh("SCORE_LABEL_%s" % team, team, (0, y, z + 0.035), 0.026, mats["formica-ink"])

    # Chrome rods alternate handles by team: HOME operates from the -Y side and
    # AWAY from the +Y side. The molded grips keep their gold finish with two
    # bright team-color bands for quick identification.
    home_mesh = build_player_mesh(SOURCE_MODELS["HOME"], "HOME", mats)
    away_mesh = build_player_mesh(SOURCE_MODELS["AWAY"], "AWAY", mats)
    row_defs = [
        ("HOME_GOALIE", -0.45 * FIELD_LENGTH, 1, "HOME", "defense"),
        ("HOME_DEFENSE", -0.325 * FIELD_LENGTH, 2, "HOME", "defense"),
        ("AWAY_ATTACK", -0.19 * FIELD_LENGTH, 3, "AWAY", "attack"),
        ("HOME_MIDFIELD", -0.065 * FIELD_LENGTH, 5, "HOME", "attack"),
        ("AWAY_MIDFIELD", 0.065 * FIELD_LENGTH, 5, "AWAY", "attack"),
        ("HOME_ATTACK", 0.19 * FIELD_LENGTH, 3, "HOME", "attack"),
        ("AWAY_DEFENSE", 0.325 * FIELD_LENGTH, 2, "AWAY", "defense"),
        ("AWAY_GOALIE", 0.45 * FIELD_LENGTH, 1, "AWAY", "defense"),
    ]
    for row_id, x, count, team, role in row_defs:
        rod = empty("ROD_" + row_id, (x, 0, FIELD_Z + 0.09))
        rod["team"] = team
        rod["role"] = role
        rod["count"] = count
        # One metal shaft crosses the full table. Bearings support it at both walls.
        cylinder("SHAFT_" + row_id, (x, 0, FIELD_Z + 0.09), 0.009, TABLE_WIDTH + 0.36,
                 mats["chrome"], axis="Y", vertices=24, parent=rod)
        handle_side = -1 if team == "HOME" else 1
        for side in (-1, 1):
            y0 = side * (TABLE_WIDTH / 2 + 0.03)
            cylinder("BEARING_" + row_id + "_" + str(side), (x, y0, FIELD_Z + 0.09),
                     0.024, 0.045, mats["bearing"], axis="Y", parent=rod)
            if side != handle_side:
                continue
            handle_y = side * (TABLE_WIDTH / 2 + 0.15)
            cylinder("GOLD_HANDLE_" + row_id + "_" + str(side), (x, handle_y, FIELD_Z + 0.09),
                     0.026, 0.18, mats["gold-plastic"], axis="Y", parent=rod)
            cylinder("GOLD_HANDLE_CAP_" + row_id + "_" + str(side),
                     (x, side * (TABLE_WIDTH / 2 + 0.245), FIELD_Z + 0.09),
                     0.034, 0.018, mats["gold-plastic"], axis="Y", parent=rod)
            team_band = mats["home-handle-band"] if team == "HOME" else mats["away-handle-band"]
            for band_index, offset in enumerate((0.115, 0.175)):
                cylinder("HANDLE_TEAM_BAND_%s_%s_%d" % (team, row_id, band_index),
                         (x, side * (TABLE_WIDTH / 2 + offset), FIELD_Z + 0.09),
                         0.028, 0.014, team_band, axis="Y", vertices=24, parent=rod)
        mesh = home_mesh if team == "HOME" else away_mesh
        for player_index in range(count):
            lateral = (player_index - (count - 1) / 2) * (FIELD_WIDTH / (count + 1))
            figure = bpy.data.objects.new("PLAYER_%s_%s_%d" % (team, row_id, player_index), mesh)
            bpy.context.scene.collection.objects.link(figure)
            figure.parent = rod
            figure.location = (0, lateral, 0)
            if team == "AWAY":
                figure.rotation_euler.z = math.pi
            add_face_details(figure, mats, team, player_index)

    # The official-style ball is textured yellow composite plastic, 34 mm across.
    ball_mat = mats["ball-yellow"]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=BALL_RADIUS,
                                         location=(0, 0, FIELD_Z + BALL_RADIUS))
    ball = bpy.context.object
    ball.name = "BALL"
    ball.data.materials.append(ball_mat)
    for poly in ball.data.polygons:
        poly.use_smooth = True
    # A subtle molded dimple pattern catches the pendant light without soccer panels.
    for i in range(24):
        angle = 2 * math.pi * i / 24
        z = FIELD_Z + BALL_RADIUS + (BALL_RADIUS * 0.24 if i % 2 else -BALL_RADIUS * 0.24)
        ring = BALL_RADIUS * math.sqrt(1 - ((z - (FIELD_Z + BALL_RADIUS)) / BALL_RADIUS) ** 2)
        x = math.cos(angle) * ring
        y = math.sin(angle) * ring
        sphere("BALL_TEXTURE_DIMPLE_%02d" % i, (x, y, z), (0.0008, 0.0008, 0.0008), mats["ball-dimple"], 8, 6)

    make_room(mats)


def add_lighting_and_camera():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Dark warm rec-room with cool ambient fill") if not scene.world else scene.world
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.045, 0.060, 0.09, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.24

    bpy.ops.object.light_add(type="AREA", location=(0, -0.05, 2.72))
    key = bpy.context.object
    key.name = "PENDANT_TABLE_KEY_LIGHT"
    key.data.energy = 250
    key.data.shape = "DISK"
    key.data.size = 0.62
    key.data.color = (1.0, 0.84, 0.65)
    look_at(key, (0, 0, FIELD_Z))
    key.data.use_shadow = True

    bpy.ops.object.light_add(type="AREA", location=(-1.3, -1.4, 1.7))
    fill = bpy.context.object
    fill.name = "COOL_AMBIENT_FILL"
    fill.data.energy = 75
    fill.data.shape = "DISK"
    fill.data.size = 2.2
    fill.data.color = (0.38, 0.61, 1.0)
    look_at(fill, (0, 0, 0.95))

    bpy.ops.object.light_add(type="AREA", location=(0.0, 1.8, 2.7))
    rim = bpy.context.object
    rim.name = "COOL_BACK_RIM"
    rim.data.energy = 75
    rim.data.shape = "DISK"
    rim.data.size = 1.7
    rim.data.color = (0.50, 0.77, 1.0)
    look_at(rim, (0, 0, 0.95))

    bpy.ops.object.camera_add(location=(0.02, -2.75, 1.52))
    camera = bpy.context.object
    camera.name = "RENDER_CAMERA_PLAYER_SIDE"
    camera.data.lens = 47
    look_at(camera, (0, 0, 0.83))
    scene.camera = camera


def main():
    os.makedirs(ASSETS, exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)

    mats = {
        "wood-dark": material("Dark walnut", (0.105, 0.042, 0.022), 0.42),
        "wood-walnut": material("Warm walnut veneer", (0.23, 0.092, 0.038), 0.48),
        "wood-light": material("Walnut light grain", (0.32, 0.145, 0.064), 0.48),
        "wood-trim": material("Dark wood inlay", (0.075, 0.032, 0.020), 0.40),
        "formica": material("Ivory white Formica", (0.86, 0.83, 0.72), 0.24),
        "formica-ink": material("Retro ink", (0.12, 0.052, 0.028), 0.35),
        "badge-orange": material("Burnt orange 70s badge", (0.66, 0.16, 0.035), 0.30),
        "rug-gold": material("Harvest gold", (0.86, 0.48, 0.07), 0.48),
        "rug-olive": material("Avocado olive", (0.22, 0.35, 0.18), 0.52),
        "carpet": material("Dark plum carpet", (0.075, 0.045, 0.075), 0.92),
        "rug": material("Rust retro carpet", (0.19, 0.075, 0.064), 0.88),
        "rug-edge": material("Carpet border", (0.44, 0.21, 0.08), 0.72),
        "wall-cream": material("Dim cream wallpaper", (0.34, 0.29, 0.22), 0.72),
        "ceiling": material("Dark ceiling", (0.035, 0.030, 0.048), 0.88),
        "neon-teal": material("Dim neon teal", (0.025, 0.25, 0.27), 0.35, emission=(0.02, 0.28, 0.32)),
        "neon-cream": material("Neon lettering", (0.70, 0.65, 0.45), 0.30, emission=(0.75, 0.47, 0.19)),
        "lamp-orange": material("Pendant burnt orange", (0.61, 0.15, 0.035), 0.28),
        "lamp-cream": material("Pendant diffuser", (0.98, 0.70, 0.37), 0.22, emission=(0.90, 0.48, 0.20)),
        "brass": material("Aged brass", (0.56, 0.33, 0.075), 0.26, 0.65),
        "chrome": material("Brushed steel rod", (0.40, 0.46, 0.50), 0.23, 0.82),
        "bearing": material("Black rod bearing", (0.035, 0.038, 0.044), 0.34),
        "gold-plastic": material("Gold molded plastic handles", (0.86, 0.49, 0.055), 0.26, 0.06),
        "gold-highlight": material("Handle grip highlights", (0.98, 0.67, 0.14), 0.30, 0.04),
        "home-handle-band": material("HOME teal handle bands", (0.025, 0.66, 0.53), 0.28, 0.04),
        "away-handle-band": material("AWAY orange-red handle bands", (0.98, 0.23, 0.075), 0.28, 0.04),
        "turf": material("Deep green woven turf", (0.035, 0.29, 0.105), 0.87),
        "turf-ramp": material("Raised green corner ramps", (0.05, 0.33, 0.13), 0.78),
        "field-line": material("Bright white field lines", (0.96, 0.96, 0.90), 0.38),
        "wall-white": material("Porcelain white inner walls", (0.90, 0.91, 0.86), 0.27),
        "hole-dark": material("Dark serve-hole interior", (0.018, 0.016, 0.020), 0.72),
        "goal-dark": material("Goal net shadow", (0.045, 0.045, 0.050), 0.78),
        "home-kit": material("Home team deep teal jersey", (0.035, 0.34, 0.27), 0.39),
        "away-kit": material("Away team burnt orange jersey", (0.82, 0.19, 0.035), 0.39),
        "home-stripe": material("Home team harvest stripe", (0.95, 0.57, 0.08), 0.36),
        "away-stripe": material("Away team cream stripe", (0.88, 0.79, 0.61), 0.36),
        "player-white": material("White figure body and face", (0.86, 0.84, 0.76), 0.48),
        "yellow": material("Yellow caps and boots", (0.98, 0.58, 0.045), 0.31),
        "face-dark": material("Determined face details", (0.045, 0.022, 0.018), 0.34),
        "ball-yellow": material("Textured tournament ball yellow", (0.95, 0.62, 0.085), 0.55),
        "ball-dimple": material("Ball molded texture", (0.68, 0.35, 0.030), 0.75),
    }

    add_foosball_table(mats)
    add_lighting_and_camera()
    scene = bpy.context.scene
    available_engines = bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys()
    scene.render.engine = (
        "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in available_engines else "BLENDER_EEVEE"
    )
    scene.render.resolution_x = 1500
    scene.render.resolution_y = 920
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.render.film_transparent = False
    scene.render.filepath = os.path.join(ASSETS, "foosball-preview.png")
    scene.world.color = (0.04, 0.045, 0.065)
    scene.camera.data.dof.use_dof = True
    scene.camera.data.dof.focus_distance = 2.75
    scene.camera.data.dof.aperture_fstop = 8.0

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ASSETS, "foosball-table.blend"))
    bpy.ops.render.render(write_still=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(ASSETS, "foosball-table.glb"),
        export_format="GLB",
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_materials="EXPORT",
    )
    print("Foosball scene complete:", os.path.join(ASSETS, "foosball-table.glb"))


if __name__ == "__main__":
    main()
