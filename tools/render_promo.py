"""Render the Foosball Fever '76 motion-poster reel in Blender 4.2+.

From the project root:
  blender -b --factory-startup -P tools/render_promo.py
  blender -b --factory-startup -P tools/render_promo.py -- --preview
"""

import os
import sys

import bpy


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
FPS = 24
END_FRAME = 14 * FPS
PREVIEW = "--preview" in sys.argv

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
promo_world = bpy.data.worlds.new("Foosball Promo World")
scene.world = promo_world
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
scene.render.resolution_percentage = 100
scene.render.fps = FPS
scene.frame_start = 1
scene.frame_end = END_FRAME
scene.render.film_transparent = False
promo_world.color = (0.006, 0.009, 0.015)
scene.render.image_settings.color_mode = "RGB"
scene.render.filepath = os.path.join(ASSETS, "foosball-promo.mp4")

if not PREVIEW:
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "HIGH"
    scene.render.ffmpeg.audio_codec = "AAC"
    scene.render.ffmpeg.audio_mixrate = 44100
    scene.render.ffmpeg.audio_channels = "STEREO"
else:
    scene.render.image_settings.file_format = "PNG"
    scene.render.resolution_percentage = 50
    scene.render.filepath = os.path.join(ROOT, "tools", "render-preview.png")

# Fill a 16:9 camera frame with the finished promo key art.
image = bpy.data.images.load(os.path.join(ASSETS, "foosball-promo.png"), check_existing=True)
image.colorspace_settings.name = "sRGB"
plane_mesh = bpy.data.meshes.new("Promo artwork plane")
plane_mesh.from_pydata(
    [(-8, -4.5, 0), (8, -4.5, 0), (8, 4.5, 0), (-8, 4.5, 0)],
    [],
    [(0, 1, 2, 3)],
)
uv_layer = plane_mesh.uv_layers.new(name="UVMap")
for loop, uv in zip(plane_mesh.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
    uv_layer.data[loop.index].uv = uv
plane = bpy.data.objects.new("Promo artwork", plane_mesh)
scene.collection.objects.link(plane)

art_material = bpy.data.materials.new("Foosball Promo Artwork")
art_material.use_nodes = True
art_nodes = art_material.node_tree.nodes
art_nodes.clear()
texture = art_nodes.new("ShaderNodeTexImage")
texture.image = image
texture.interpolation = "Linear"
emission = art_nodes.new("ShaderNodeEmission")
output = art_nodes.new("ShaderNodeOutputMaterial")
art_material.node_tree.links.new(texture.outputs["Color"], emission.inputs["Color"])
art_material.node_tree.links.new(emission.outputs["Emission"], output.inputs["Surface"])
plane.data.materials.append(art_material)

camera_data = bpy.data.cameras.new("Promo Camera")
camera_data.type = "ORTHO"
camera_data.ortho_scale = 16
camera = bpy.data.objects.new("Promo Camera", camera_data)
scene.collection.objects.link(camera)
camera.location = (0, 0, 10)
scene.camera = camera


def smooth_keys(obj):
    animation = obj.animation_data
    if not animation or not animation.action:
        return
    for curve in getattr(animation.action, "fcurves", ()):
        for key in curve.keyframe_points:
            key.interpolation = "BEZIER"
            key.handle_left_type = "AUTO_CLAMPED"
            key.handle_right_type = "AUTO_CLAMPED"


# Slow push-ins and lateral reframing give the still artwork an editorial feel.
for frame, zoom, x, y in [
    (1, 1.00, 0.00, 0.00),
    (66, 1.08, 0.00, -0.08),
    (92, 1.10, 0.00, -0.08),
    (156, 1.27, -0.58, -0.10),
    (170, 1.27, -0.58, -0.10),
    (222, 1.13, 0.10, 0.00),
    (END_FRAME, 1.00, 0.00, 0.00),
]:
    plane.scale = (zoom, zoom, 1)
    plane.location = (x, y, 0)
    plane.keyframe_insert(data_path="scale", frame=frame)
    plane.keyframe_insert(data_path="location", frame=frame)
smooth_keys(plane)


def emission_material(name, color, strength=1.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes = material.node_tree.nodes
    nodes.clear()
    shader = nodes.new("ShaderNodeEmission")
    shader.inputs["Color"].default_value = (*color, 1)
    shader.inputs["Strength"].default_value = strength
    out = nodes.new("ShaderNodeOutputMaterial")
    material.node_tree.links.new(shader.outputs["Emission"], out.inputs["Surface"])
    return material


gold = emission_material("Promo Gold", (1.0, 0.59, 0.21), 1.15)
cream = emission_material("Promo Cream", (1.0, 0.94, 0.78), 1.0)


def camera_text(name, body, x, y, size, material):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.space_character = 1.08
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    obj.parent = camera
    obj.location = (x, y, -1)
    curve.materials.append(material)
    return obj


def visible_during(obj, intervals):
    obj.hide_render = True
    obj.keyframe_insert(data_path="hide_render", frame=1)
    for start, end in intervals:
        obj.hide_render = False
        obj.keyframe_insert(data_path="hide_render", frame=start)
        obj.keyframe_insert(data_path="hide_render", frame=end)
        if end < END_FRAME:
            obj.hide_render = True
            obj.keyframe_insert(data_path="hide_render", frame=end + 1)
    animation = obj.animation_data
    if animation and animation.action:
        for curve in getattr(animation.action, "fcurves", ()):
            for key in curve.keyframe_points:
                key.interpolation = "CONSTANT"


eyebrow = camera_text("Promo Eyebrow", "THE REC-ROOM CLASSIC", -7.18, 3.20, 0.34, gold)
title = camera_text("Promo Title", "FOOSBALL FEVER '76", -7.18, 2.24, 0.76, cream)
tagline = camera_text("Promo Tagline", "ROLL THE BALL. OWN THE TABLE.", -7.18, -3.55, 0.38, gold)
modes = camera_text("Promo Modes", "SOLO VS BOT     SINGLES     DOUBLES", -7.18, -3.55, 0.34, cream)
visible_during(eyebrow, [(1, 76), (225, END_FRAME)])
visible_during(title, [(1, 82), (225, END_FRAME)])
visible_during(tagline, [(83, 170), (225, END_FRAME)])
visible_during(modes, [(171, 224)])

# A small amber rule draws on under the headline.
bar_mesh = bpy.data.meshes.new("Promo accent rule mesh")
bar_mesh.from_pydata([(-1, -0.022, 0), (1, -0.022, 0), (1, 0.022, 0), (-1, 0.022, 0)], [], [(0, 1, 2, 3)])
bar = bpy.data.objects.new("Promo accent rule", bar_mesh)
scene.collection.objects.link(bar)
bar.parent = camera
bar.location = (-6.48, 1.94, -0.98)
bar.data.materials.append(gold)
for frame, width in [(1, 0.03), (18, 0.85), (80, 0.85), (225, 0.03), (244, 0.85), (END_FRAME, 0.85)]:
    bar.scale.x = width
    bar.keyframe_insert(data_path="scale", frame=frame)
smooth_keys(bar)

# Use the game's original funk track, fading gently at the cut.
editor = scene.sequence_editor_create()
music = editor.sequences.new_sound("Foosball Funk", os.path.join(ASSETS, "foosball-funk.wav"), channel=1, frame_start=1)
music.volume = 0.84
music.keyframe_insert(data_path="volume", frame=1)
music.keyframe_insert(data_path="volume", frame=END_FRAME - 24)
music.volume = 0
music.keyframe_insert(data_path="volume", frame=END_FRAME)

if PREVIEW:
    scene.frame_set(42)
    bpy.ops.render.render(write_still=True)
else:
    scene.frame_set(1)
    bpy.ops.render.render(animation=True)
