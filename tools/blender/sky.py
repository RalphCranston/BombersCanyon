import json
import math
import os
import sys
import traceback
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../.."))
ASSETS_DIR = os.path.join(ROOT, "client", "public", "assets")
OUT_JPG = os.path.join(ASSETS_DIR, "sky.jpg")
OUT_JSON = os.path.join(ASSETS_DIR, "sky.json")

# Must match shared/src/constants.ts SUN_DIR = normalize(-0.4, 0.8, -0.45)
RAW_SUN = (-0.4, 0.8, -0.45)
SUN_LEN = math.sqrt(sum(c * c for c in RAW_SUN))
SUN_DIR = tuple(c / SUN_LEN for c in RAW_SUN)


def write_fallback(reason: str) -> None:
    os.makedirs(ASSETS_DIR, exist_ok=True)
    fallback = {
        "source": "fallback",
        "reason": reason,
        "horizonColor": [0.68, 0.78, 0.88],
        "zenithColor": [0.24, 0.46, 0.78],
        "sunDir": list(SUN_DIR),
    }
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(fallback, f, indent=2)
    print(f"[blender-sky] Wrote fallback sky.json: {reason}")


def main() -> None:
    os.makedirs(ASSETS_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 1

    # World sky shader
    world = bpy.data.worlds.new("SkyWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out_node = nt.nodes.new("ShaderNodeOutputWorld")
    bg_node = nt.nodes.new("ShaderNodeBackground")
    sky_node = nt.nodes.new("ShaderNodeTexSky")

    enum_items = [item.identifier for item in sky_node.bl_rna.properties["sky_type"].enum_items]
    print(f"[blender-sky] Available sky_type options: {enum_items}")
    chosen = None
    for candidate in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING", "HOSEK_WILKIE", "PREETHAM"):
        if candidate in enum_items:
            chosen = candidate
            break
    if chosen is None and enum_items:
        chosen = enum_items[0]
    if chosen:
        sky_node.sky_type = chosen
    print(f"[blender-sky] Selected sky_type: {sky_node.sky_type}")

    sun_elev = math.asin(max(-1.0, min(1.0, SUN_DIR[1])))
    # Azimuth in Three.js XZ plane -> Blender world Z rotation
    sun_rot = math.atan2(SUN_DIR[0], -SUN_DIR[2])

    if hasattr(sky_node, "sun_disc"):
        sky_node.sun_disc = True
    if hasattr(sky_node, "sun_elevation"):
        sky_node.sun_elevation = sun_elev
    if hasattr(sky_node, "sun_rotation"):
        sky_node.sun_rotation = sun_rot
    if hasattr(sky_node, "air_density"):
        sky_node.air_density = 1.1
    if hasattr(sky_node, "dust_density"):
        sky_node.dust_density = 0.9
    if hasattr(sky_node, "ozone_density"):
        sky_node.ozone_density = 1.4
    if hasattr(sky_node, "sun_intensity"):
        sky_node.sun_intensity = 0.35

    # Soft procedural wispy clouds blended near zenith/mid-sky
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    sep_xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tex_coord.outputs["Generated"], sep_xyz.inputs["Vector"])

    # Project ray onto sky dome plane (X / max(Z, 0.15), Y / max(Z, 0.15)) for crisp flat cloud layer
    z_clamp = nt.nodes.new("ShaderNodeMath")
    z_clamp.operation = "MAXIMUM"
    z_clamp.inputs[1].default_value = 0.12
    nt.links.new(sep_xyz.outputs["Z"], z_clamp.inputs[0])

    div_x = nt.nodes.new("ShaderNodeMath")
    div_x.operation = "DIVIDE"
    nt.links.new(sep_xyz.outputs["X"], div_x.inputs[0])
    nt.links.new(z_clamp.outputs["Value"], div_x.inputs[1])

    div_y = nt.nodes.new("ShaderNodeMath")
    div_y.operation = "DIVIDE"
    nt.links.new(sep_xyz.outputs["Y"], div_y.inputs[0])
    nt.links.new(z_clamp.outputs["Value"], div_y.inputs[1])

    comb_uv = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(div_x.outputs["Value"], comb_uv.inputs["X"])
    nt.links.new(div_y.outputs["Value"], comb_uv.inputs["Y"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.55
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.55

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.50
    ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.55, 0.55, 0.55, 1.0)

    height_ramp = nt.nodes.new("ShaderNodeValToRGB")
    height_ramp.color_ramp.elements[0].position = 0.06
    height_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    height_ramp.color_ramp.elements[1].position = 0.25
    height_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)

    cloud_mask = nt.nodes.new("ShaderNodeMath")
    cloud_mask.operation = "MULTIPLY"

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["B"].default_value = (16.0, 15.6, 15.0, 1.0)

    nt.links.new(comb_uv.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(sep_xyz.outputs["Z"], height_ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], cloud_mask.inputs[0])
    nt.links.new(height_ramp.outputs["Color"], cloud_mask.inputs[1])

    nt.links.new(cloud_mask.outputs["Value"], mix_col.inputs["Factor"])
    nt.links.new(sky_node.outputs["Color"], mix_col.inputs["A"])

    # Fill below horizon (Z < 0) with warm atmospheric haze so no black abyss shows
    ground_ramp = nt.nodes.new("ShaderNodeValToRGB")
    ground_ramp.color_ramp.elements[0].position = 0.0
    ground_ramp.color_ramp.elements[0].color = (1.0, 1.0, 1.0, 1.0)
    ground_ramp.color_ramp.elements[1].position = 0.03
    ground_ramp.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
    # Map Z from [-0.05..0.05] to [0..1]
    z_shift = nt.nodes.new("ShaderNodeMath")
    z_shift.operation = "ADD"
    z_shift.inputs[1].default_value = 0.02
    nt.links.new(sep_xyz.outputs["Z"], z_shift.inputs[0])
    nt.links.new(z_shift.outputs["Value"], ground_ramp.inputs["Fac"])

    mix_ground = nt.nodes.new("ShaderNodeMix")
    mix_ground.data_type = "RGBA"
    mix_ground.inputs["B"].default_value = (14.5, 16.2, 17.5, 1.0)
    nt.links.new(ground_ramp.outputs["Color"], mix_ground.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], mix_ground.inputs["A"])

    nt.links.new(mix_ground.outputs["Result"], bg_node.inputs["Color"])
    bg_node.inputs["Strength"].default_value = 0.045
    nt.links.new(bg_node.outputs["Background"], out_node.inputs["Surface"])

    # Equirectangular camera
    cam_data = bpy.data.cameras.new("SkyCam")
    cam_data.type = "PANO"
    # Handle Blender 4/5 panorama_type attribute
    if hasattr(cam_data, "panorama_type"):
        cam_data.panorama_type = "EQUIRECTANGULAR"
    elif hasattr(cam_data, "cycles") and hasattr(cam_data.cycles, "panorama_type"):
        cam_data.cycles.panorama_type = "EQUIRECTANGULAR"

    cam_obj = bpy.data.objects.new("SkyCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    cam_obj.location = (0.0, 0.0, 0.0)
    cam_obj.rotation_euler = (math.pi * 0.5, 0.0, 0.0)

    scene.render.resolution_x = 2048
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    scene.render.filepath = OUT_JPG

    # Standard AgX / Filmic tone mapping keeps sky vibrant and within 0..1
    try:
        scene.view_settings.view_transform = "Standard"
    except Exception:
        pass

    bpy.ops.render.render(write_still=True)

    # Sample average horizon color from rendered image
    img = bpy.data.images.load(OUT_JPG)
    w, h = img.size
    pixels = list(img.pixels)
    row = int(h * 0.51)  # just above exact horizon
    r_sum = g_sum = b_sum = 0.0
    samples = 0
    for x in range(0, w, 4):
        idx = (row * w + x) * 4
        r_sum += pixels[idx]
        g_sum += pixels[idx + 1]
        b_sum += pixels[idx + 2]
        samples += 1

    horizon = [
        round(r_sum / samples, 4),
        round(g_sum / samples, 4),
        round(b_sum / samples, 4),
    ]

    meta = {
        "source": "blender",
        "skyType": sky_node.sky_type,
        "resolution": [w, h],
        "horizonColor": horizon,
        "sunDir": list(SUN_DIR),
    }
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"[blender-sky] Rendered {OUT_JPG} ({w}x{h}), horizon={horizon}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        traceback.print_exc()
        write_fallback(str(exc))
        sys.exit(0)
