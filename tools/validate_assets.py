"""Stdlib-only asset validator (CI gate). Parses glb + animation binaries with struct/json only.

Asserts: verts<=650, tris<=850, det>0 (node scale + positive signed volume), TEXCOORD_1.x decodes to
boneId 0..6 / stumpId 0..5, all 6 gib meshes, all props, exact bone .bin byte counts, no NaN/Inf,
unit quaternions, palette PNG 256x256, and every file under public/ < 5 MB.
"""
import json
import math
import os
import struct
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
PUB = os.path.join(ROOT, "public")
MODELS = os.path.join(PUB, "models")
errors = []


def fail(msg):
    errors.append(msg)
    print("[validate] FAIL:", msg)


def ok(msg):
    print("[validate] ok:", msg)


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or length != len(data):
        fail(f"{path}: bad GLB header")
        return None, None
    off = 12
    js, binchunk = None, None
    while off < len(data):
        clen, ctype = struct.unpack_from("<II", data, off)
        body = data[off + 8: off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(body.decode("utf8"))
        elif ctype == 0x004E4942:
            binchunk = body
        off += 8 + clen
    return js, binchunk


COMP = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_accessor(js, binchunk, idx):
    acc = js["accessors"][idx]
    bv = js["bufferViews"][acc["bufferView"]]
    fmt, size = COMP[acc["componentType"]]
    n = NCOMP[acc["type"]]
    stride = bv.get("byteStride", size * n)
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    out = []
    for i in range(acc["count"]):
        out.append(struct.unpack_from("<" + fmt * n, binchunk, base + i * stride))
    return out


def mesh_primitives(js, binchunk, mesh):
    for prim in mesh["primitives"]:
        attrs = prim["attributes"]
        pos = read_accessor(js, binchunk, attrs["POSITION"])
        idx = [t[0] for t in read_accessor(js, binchunk, prim["indices"])] if "indices" in prim else list(range(len(pos)))
        uv1 = read_accessor(js, binchunk, attrs["TEXCOORD_1"]) if "TEXCOORD_1" in attrs else None
        uv0 = read_accessor(js, binchunk, attrs["TEXCOORD_0"]) if "TEXCOORD_0" in attrs else None
        yield pos, idx, uv0, uv1


def signed_volume(pos, idx):
    vol = 0.0
    for i in range(0, len(idx), 3):
        a, b, c = pos[idx[i]], pos[idx[i + 1]], pos[idx[i + 2]]
        cx = (b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0])
        vol += (a[0] * cx[0] + a[1] * cx[1] + a[2] * cx[2]) / 6.0
    return vol


def check_finite(vals, what):
    for t in vals:
        for x in t:
            if math.isnan(x) or math.isinf(x):
                fail(f"{what}: NaN/Inf found")
                return False
    return True


def check_nodes_det(js, name):
    for n in js.get("nodes", []):
        s = n.get("scale")
        if s and s[0] * s[1] * s[2] <= 0:
            fail(f"{name}: node {n.get('name')} has non-positive determinant scale {s}")


def validate_soldier():
    p = os.path.join(MODELS, "soldier.glb")
    js, b = read_glb(p)
    if not js:
        return
    check_nodes_det(js, "soldier.glb")
    meshes = js["meshes"]
    if len(meshes) != 1:
        fail(f"soldier.glb expected 1 mesh got {len(meshes)}")
    tv, tt = 0, 0
    seen_bones, seen_stumps, shako_verts = set(), set(), 0
    for mesh in meshes:
        for pos, idx, uv0, uv1 in mesh_primitives(js, b, mesh):
            tv += len(pos)
            tt += len(idx) // 3
            check_finite(pos, "soldier POSITION")
            if uv1 is None:
                fail("soldier.glb missing TEXCOORD_1 (uv1.x = boneId + stumpId*16)")
                continue
            if uv0 is None:
                fail("soldier.glb missing TEXCOORD_0 palette UVs")
            for (x, y) in uv1:
                v = int(x + 0.5)
                bone, stump = v & 15, v >> 4
                if bone > 6:
                    fail(f"soldier boneId {bone} out of 0..6")
                if stump > 5:
                    fail(f"soldier stumpId {stump} out of 0..5")
                seen_bones.add(bone)
                seen_stumps.add(stump)
                if abs((x - v) - 0.25) < 1e-3:
                    shako_verts += 1
            vol = signed_volume(pos, idx)
            if vol <= 0:
                fail(f"soldier signed volume {vol} <= 0 (det/winding)")
            for t in uv0 or []:
                if not (0 <= t[0] <= 1 and 0 <= t[1] <= 1):
                    fail("soldier palette UV outside 0..1")
                    break
    if tv > 650:
        fail(f"soldier verts {tv} > 650")
    if tt > 850:
        fail(f"soldier tris {tt} > 850")
    if seen_bones != set(range(7)):
        fail(f"soldier bones present {sorted(seen_bones)} != 0..6")
    if seen_stumps != set(range(6)):
        fail(f"soldier stump ids present {sorted(seen_stumps)} != 0..5")
    if shako_verts == 0:
        fail("soldier has no shako-flagged verts")
    ok(f"soldier.glb verts={tv} tris={tt} bones={sorted(seen_bones)} stumps={sorted(seen_stumps)} shako_verts={shako_verts}")


def validate_horse():
    js, b = read_glb(os.path.join(MODELS, "horse.glb"))
    if not js:
        return
    tv = tt = 0
    bones = set()
    for mesh in js["meshes"]:
        for pos, idx, uv0, uv1 in mesh_primitives(js, b, mesh):
            tv += len(pos)
            tt += len(idx) // 3
            check_finite(pos, "horse POSITION")
            if uv1 is None:
                fail("horse.glb missing TEXCOORD_1")
                continue
            for (x, y) in uv1:
                bones.add(int(x + 0.5) & 15)
            if signed_volume(pos, idx) <= 0:
                fail("horse signed volume <= 0")
    if tt > 850:
        fail(f"horse tris {tt} > 850")
    if not bones.issubset(set(range(8))):
        fail(f"horse boneIds {sorted(bones)} outside 0..7")
    ok(f"horse.glb verts={tv} tris={tt} bones={sorted(bones)}")


def validate_gibs():
    js, b = read_glb(os.path.join(MODELS, "gibs.glb"))
    if not js:
        return
    names = {m.get("name") for m in js["meshes"]}
    need = {"Gib_Arm", "Gib_Leg", "Gib_Head", "Gib_Shako", "Gib_Musket", "Gib_Splinter"}
    if not need.issubset(names):
        fail(f"gibs.glb missing {sorted(need - names)}")
    for m in js["meshes"]:
        for pos, idx, uv0, uv1 in mesh_primitives(js, b, m):
            check_finite(pos, m.get("name", "gib"))
            if uv0 is None:
                fail(f"{m.get('name')} missing palette UVs")
    ok(f"gibs.glb meshes={sorted(names)}")


def validate_props():
    js, b = read_glb(os.path.join(MODELS, "props.glb"))
    if not js:
        return
    names = {m.get("name") for m in js["meshes"]}
    need = {
        "stone_bridge", "village_barn_INTACT", "village_barn_RUINED", "sunken_road", "frozen_pond",
        "earthwork_redoubt_INTACT", "earthwork_redoubt_RUINED", "church_steeple", "distant_pyramid",
        "wooden_fence_INTACT", "wooden_fence_RUINED", "artillery_cart_INTACT", "artillery_cart_RUINED",
        "cannon", "regimental_flag", "eagle_standard", "tree_poplar", "palm_tree", "command_tent", "rock",
        "vm_musket", "vm_sabre", "vm_pistol", "vm_spyglass", "vm_baton", "vm_sleeve",
    }
    if not need.issubset(names):
        fail(f"props.glb missing {sorted(need - names)}")
    for m in js["meshes"]:
        for pos, idx, uv0, uv1 in mesh_primitives(js, b, m):
            check_finite(pos, m.get("name", "prop"))
            if m.get("name") == "distant_pyramid" and len(idx) // 3 != 4:
                fail(f"distant_pyramid must be 4 tris, got {len(idx) // 3}")
    ok(f"props.glb {len(names)} meshes")


def validate_bones(name, nbytes, width, height, nclips, slots=8):
    binp = os.path.join(MODELS, name + ".bin")
    jsp = os.path.join(MODELS, name + ".json")
    if not os.path.exists(binp) or not os.path.exists(jsp):
        fail(f"{name}.bin/json missing")
        return
    size = os.path.getsize(binp)
    if size != nbytes:
        fail(f"{name}.bin is {size} bytes, expected {nbytes}")
        return
    with open(jsp) as f:
        meta = json.load(f)
    if meta["width"] != width or meta["height"] != height:
        fail(f"{name}.json width/height {meta['width']}x{meta['height']} != {width}x{height}")
    if len(meta["clips"]) != nclips:
        fail(f"{name}.json clips {len(meta['clips'])} != {nclips}")
    for cname, c in meta["clips"].items():
        for k in ("startRow", "frames", "fps", "loop"):
            if k not in c:
                fail(f"{name}.json clip {cname} missing {k}")
    with open(binp, "rb") as f:
        data = f.read()
    floats = struct.unpack("<%df" % (len(data) // 4), data)
    for x in floats:
        if math.isnan(x) or math.isinf(x):
            fail(f"{name}.bin NaN/Inf")
            return
    rows = height
    for r in range(rows):
        for t in range(width):
            base = (r * width + t) * 4
            tex = floats[base: base + 4]
            if t % 2 == 0:
                if abs(tex[3] - 1.0) > 1e-5:
                    fail(f"{name} row {r} texel {t}: position w != 1")
                    return
            else:
                n = math.sqrt(sum(c * c for c in tex))
                if not (0.99 <= n <= 1.01):
                    fail(f"{name} row {r} texel {t}: |q|={n}")
                    return
    ok(f"{name}.bin {size} bytes, {nclips} clips, quaternions unit-length")


def validate_png():
    p = os.path.join(MODELS, "palette.png")
    with open(p, "rb") as f:
        d = f.read()
    if d[:8] != b"\x89PNG\r\n\x1a\n":
        fail("palette.png bad signature")
        return
    w, h = struct.unpack(">II", d[16:24])
    if (w, h) != (256, 256):
        fail(f"palette.png {w}x{h} != 256x256")
    else:
        ok("palette.png 256x256")


def validate_audio():
    import wave
    adir = os.path.join(PUB, "audio")
    if not os.path.isdir(adir):
        fail("public/audio missing (run tools/gen_audio.py)")
        return
    n = 0
    for dp, _, fs in os.walk(adir):
        for fn in fs:
            if fn.endswith(".wav"):
                with wave.open(os.path.join(dp, fn), "rb") as w:
                    if w.getnframes() <= 0 or w.getsampwidth() != 2 or w.getnchannels() != 1:
                        fail(f"{fn}: unexpected wav format")
                n += 1
    need = ["musket.wav", "cannon.wav", "whistle.wav", "battle_roar.wav", "drum.wav", "bugle_1.wav"]
    for nm in need:
        if not os.path.exists(os.path.join(adir, nm)):
            fail(f"audio/{nm} missing")
    barks = os.path.join(adir, "barks")
    for nm in ("feu", "en_avant", "chargez", "hold_the_line", "marshal_is_down"):
        if not os.path.exists(os.path.join(barks, nm + ".wav")):
            fail(f"audio/barks/{nm}.wav missing")
    ok(f"{n} wav files decode-able")


def validate_sizes():
    limit = 5 * 1024 * 1024
    total = 0
    for dp, _, fs in os.walk(PUB):
        for fn in fs:
            p = os.path.join(dp, fn)
            s = os.path.getsize(p)
            total += s
            if s >= limit:
                fail(f"{p} is {s} bytes (>= 5 MB)")
    if not os.path.exists(os.path.join(PUB, "_headers")):
        fail("public/_headers missing")
    ok(f"public/ total {total // 1024} KiB, every file < 5 MB")


def main():
    validate_png()
    validate_soldier()
    validate_horse()
    validate_gibs()
    validate_props()
    validate_bones("soldier_bones", 32768, 16, 128, 8)
    validate_bones("horse_bones", 16384, 16, 64, 4)
    validate_audio()
    validate_sizes()
    if errors:
        print("[validate] %d FAILURE(S)" % len(errors))
        sys.exit(1)
    print("[validate] ALL OK")


if __name__ == "__main__":
    main()
