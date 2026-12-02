"""Headless Blender (bpy) procedural asset generator.

Run:  blender --background --factory-startup --python tools/gen_assets.py
Writes (deterministic, committed to git so Cloudflare Pages needs no Blender):
  public/models/soldier.glb  horse.glb  gibs.glb  props.glb  palette.png
  public/models/soldier_bones.bin/.json  horse_bones.bin/.json

Mesh authoring lives in tools/rigdata.py (stdlib only). This file only builds bpy meshes from that
data, packs `uv1.x = boneId + stumpId * 16 (+0.25 shako flag)` into TEXCOORD_1 and exports glTF.
"""
import os
import sys
import json

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import rigdata as R  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, ".."))
OUT = os.path.join(ROOT, "public", "models")
os.makedirs(OUT, exist_ok=True)


def to_blender(p):
    """glTF Y-up (x, y, z) -> Blender Z-up so the exporter's Z-up->Y-up conversion round-trips exactly."""
    return (p[0], -p[2], p[1])


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def make_object(name, parts):
    """Build one Blender mesh object from Part list. Two UV layers: UVMap (palette) + UVBone (packed)."""
    verts, faces, face_color, face_pack = [], [], [], []
    for part in parts:
        base = len(verts)
        verts.extend(to_blender(p) for p in part.v)
        pack = part.bone + part.stump * 16.0 + (0.25 if part.shako else 0.0)
        for (a, b, c) in part.f:
            faces.append((base + a, base + b, base + c))
            face_color.append(part.color)
            face_pack.append(pack)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    uv0 = mesh.uv_layers.new(name="UVMap")
    uv1 = mesh.uv_layers.new(name="UVBone")
    for poly in mesh.polygons:
        u, v = R.palette_uv(face_color[poly.index])
        pack = face_pack[poly.index]
        for li in poly.loop_indices:
            uv0.data[li].uv = (u, v)
            uv1.data[li].uv = (pack, 0.0)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def export_glb(path, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kwargs = dict(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_normals=False,
        export_texcoords=True,
        export_materials="NONE",
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=False,
    )
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError as e:  # property name drift across Blender versions: drop unknown keys, retry
        print("[gen_assets] gltf kwargs rejected:", e)
        props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
        kwargs = {k: v for k, v in kwargs.items() if k in props}
        print("[gen_assets] retrying with", sorted(kwargs))
        bpy.ops.export_scene.gltf(**kwargs)
    print("[gen_assets] wrote", os.path.relpath(path, ROOT), os.path.getsize(path), "bytes")


def main():
    print("[gen_assets] Blender", bpy.app.version_string)
    # -------- palette
    R.write_palette_png(os.path.join(OUT, "palette.png"))

    # -------- soldier
    reset_scene()
    parts = R.build_soldier()
    tris, nverts = R.count_tris(parts), sum(len(p.v) for p in parts)
    assert tris <= 850, tris
    obj = make_object("Soldier", parts)
    export_glb(os.path.join(OUT, "soldier.glb"), [obj])
    print("[gen_assets] soldier tris=%d raw_verts=%d signed_volume=%.4f" % (tris, nverts, R.signed_volume(parts)))

    # -------- soldier bones (8 clips x 16 frames, 16 texels wide) = 32,768 bytes
    rows = R.bake_clips(R.SOLDIER_CLIPS, R.soldier_pose, R.SOLDIER_PIVOTS, R.SOLDIER_PARENTS, R.SOLDIER_PIVOTS[0])
    blob = R.rows_to_bytes(rows)
    assert len(blob) == 32768, len(blob)
    with open(os.path.join(OUT, "soldier_bones.bin"), "wb") as f:
        f.write(blob)
    meta = R.clips_json(R.SOLDIER_CLIPS, R.SOLDIER_PIVOTS, 16, 128, R.BONES)
    with open(os.path.join(OUT, "soldier_bones.json"), "w") as f:
        json.dump(meta, f, indent=1)

    # -------- horse
    reset_scene()
    hparts = R.build_horse()
    hobj = make_object("Horse", hparts)
    export_glb(os.path.join(OUT, "horse.glb"), [hobj])
    hrows = R.bake_clips(R.HORSE_CLIPS, R.horse_pose, R.HORSE_PIVOTS, R.HORSE_PARENTS, R.HORSE_PIVOTS[0])
    hblob = R.rows_to_bytes(hrows)
    assert len(hblob) == 16384, len(hblob)
    with open(os.path.join(OUT, "horse_bones.bin"), "wb") as f:
        f.write(hblob)
    hmeta = R.clips_json(R.HORSE_CLIPS, R.HORSE_PIVOTS, 16, 64, R.HORSE_BONES)
    with open(os.path.join(OUT, "horse_bones.json"), "w") as f:
        json.dump(hmeta, f, indent=1)
    print("[gen_assets] horse tris=%d" % R.count_tris(hparts))

    # -------- gibs (6 meshes in one glb)
    reset_scene()
    gobjs = [make_object(n, ps) for n, ps in R.build_gibs().items()]
    export_glb(os.path.join(OUT, "gibs.glb"), gobjs)

    # -------- props
    reset_scene()
    pobjs = [make_object(n, ps) for n, ps in R.build_props().items()]
    export_glb(os.path.join(OUT, "props.glb"), pobjs)
    print("[gen_assets] DONE")


main()
