"""Pure-stdlib geometry / palette / rigid-bone animation baking library.

Imported by tools/gen_assets.py (runs inside headless Blender) and by tools/validate_assets.py.
Conventions: final glTF space (Y up, +Z forward, +X = character's LEFT). No numpy / Pillow.
"""
import math
import struct
import zlib

# ----------------------------------------------------------------------------- palette
PAL_NAMES = [
    "COAT", "TROUSERS", "SHAKO", "PLUME", "FACINGS", "SKIN", "BELT", "BRASS",
    "WOOD", "STEEL", "BOOT", "GAITER", "PACK", "ROLL", "CRIMSON", "HAIR",
    "COLLAR", "HORSE_BAY", "HORSE_DARK", "SADDLE_CLOTH", "SADDLE_LEATHER", "STONE", "STONE_DARK", "PLASTER",
    "ROOF_TILE", "WOOD_DARK", "ICE", "EARTH", "SANDBAG", "FOLIAGE", "TRUNK", "SANDSTONE",
    "BRONZE", "CARRIAGE", "FLAG_RED", "FLAG_WHITE", "FLAG_BLUE", "GOLD", "CANVAS", "MUD",
    "GRASS", "CHALK", "WATER", "EMBER", "SMOKE", "BLACK", "BRICK", "THATCH",
]
PAL_RGB = [
    (38, 52, 110), (222, 216, 196), (30, 26, 24), (190, 30, 30), (232, 226, 208), (214, 160, 126), (226, 214, 176), (201, 162, 58),
    (110, 70, 38), (150, 156, 162), (28, 22, 20), (200, 196, 184), (96, 72, 48), (150, 134, 100), (150, 18, 22), (60, 42, 28),
    (168, 32, 32), (112, 64, 36), (40, 28, 24), (150, 30, 30), (84, 52, 30), (140, 136, 128), (100, 96, 90), (206, 190, 150),
    (160, 70, 46), (72, 48, 30), (200, 225, 235), (104, 80, 52), (176, 156, 112), (60, 92, 44), (76, 56, 38), (190, 160, 100),
    (170, 130, 50), (70, 84, 60), (190, 36, 40), (236, 232, 222), (40, 60, 150), (232, 190, 70), (214, 204, 176), (70, 56, 40),
    (98, 120, 60), (230, 230, 222), (60, 90, 110), (230, 120, 30), (150, 150, 150), (20, 18, 16), (140, 74, 54), (176, 150, 80),
]
PAL = {n: i for i, n in enumerate(PAL_NAMES)}
assert len(PAL_NAMES) == len(PAL_RGB)


def palette_uv(idx):
    """Cell center for a 16x16 grid in a 256x256 PNG, as a *Blender* UV (v up).
    The glTF exporter flips v -> 1-v so the texture (flipY=false) row == idx // 16 from the top."""
    col = idx % 16
    row = idx // 16
    return ((col + 0.5) / 16.0, 1.0 - (row + 0.5) / 16.0)


def write_palette_png(path):
    """256x256 flat colour-cell palette, RGB8, stdlib zlib+struct only."""
    w = h = 256
    raw = bytearray()
    for y in range(h):
        raw.append(0)  # filter type 0
        row = y // 16
        for x in range(w):
            idx = row * 16 + x // 16
            r, g, b = PAL_RGB[idx] if idx < len(PAL_RGB) else (255, 0, 255)
            raw += bytes((r, g, b))

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


# ----------------------------------------------------------------------------- vector math
def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def v_cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def q_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def q_axis(ax, ang):
    s = math.sin(ang / 2.0)
    return (ax[0] * s, ax[1] * s, ax[2] * s, math.cos(ang / 2.0))


def q_euler(rx, ry, rz):
    return q_mul(q_axis((0, 0, 1), rz), q_mul(q_axis((0, 1, 0), ry), q_axis((1, 0, 0), rx)))


def q_norm(q):
    n = math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2 + q[3] ** 2)
    return (q[0] / n, q[1] / n, q[2] / n, q[3] / n)


def q_rot(q, v):
    qv = (q[0], q[1], q[2])
    t = v_cross(qv, v)
    t = (t[0] + q[3] * v[0], t[1] + q[3] * v[1], t[2] + q[3] * v[2])
    t2 = v_cross(qv, t)
    return (v[0] + 2 * t2[0], v[1] + 2 * t2[1], v[2] + 2 * t2[2])


# transform = (q, t): v' = q*v + t
IDENT = ((0.0, 0.0, 0.0, 1.0), (0.0, 0.0, 0.0))


def tx_compose(a, b):
    """a o b : apply b first, then a."""
    q = q_mul(a[0], b[0])
    t = v_add(q_rot(a[0], b[1]), a[1])
    return (q, t)


def tx_apply(tx, v):
    return v_add(q_rot(tx[0], v), tx[1])


def local_about_pivot(pivot, rot_euler, trans):
    q = q_euler(*rot_euler)
    t = v_add(v_sub(pivot, q_rot(q, pivot)), trans)
    return (q, t)


# ----------------------------------------------------------------------------- geometry builders
class Part:
    __slots__ = ("v", "f", "color", "bone", "stump", "shako")

    def __init__(self, v, f, color, bone=0, stump=0, shako=False):
        self.v = [tuple(map(float, p)) for p in v]
        self.f = [tuple(t) for t in f]
        self.color = color if isinstance(color, int) else PAL[color]
        self.bone = bone
        self.stump = stump
        self.shako = shako

    def center(self):
        n = len(self.v)
        return (sum(p[0] for p in self.v) / n, sum(p[1] for p in self.v) / n, sum(p[2] for p in self.v) / n)

    def tag(self, bone=None, stump=None, shako=None):
        if bone is not None: self.bone = bone
        if stump is not None: self.stump = stump
        if shako is not None: self.shako = shako
        return self

    def moved(self, d):
        return Part([v_add(p, d) for p in self.v], self.f, self.color, self.bone, self.stump, self.shako)

    def rotated(self, euler, about=(0, 0, 0)):
        q = q_euler(*euler)
        nv = [v_add(q_rot(q, v_sub(p, about)), about) for p in self.v]
        return Part(nv, self.f, self.color, self.bone, self.stump, self.shako)

    def scaled(self, s):
        return Part([(p[0] * s[0], p[1] * s[1], p[2] * s[2]) for p in self.v], self.f, self.color, self.bone, self.stump, self.shako)


def _orient(v, faces, center):
    """Flip triangle winding so every face normal points away from `center` (convex solids)."""
    out = []
    for (a, b, c) in faces:
        n = v_cross(v_sub(v[b], v[a]), v_sub(v[c], v[a]))
        cen = ((v[a][0] + v[b][0] + v[c][0]) / 3, (v[a][1] + v[b][1] + v[c][1]) / 3, (v[a][2] + v[b][2] + v[c][2]) / 3)
        if v_dot(n, v_sub(cen, center)) < 0:
            out.append((a, c, b))
        else:
            out.append((a, b, c))
    return out


def slab(cx, cy, cz, wb, db, wt, dt, h, color, sx=0.0, sz=0.0):
    """Tapered box: bottom (wb x db) at y-h/2, top (wt x dt) at y+h/2, top sheared by (sx, sz). 8 verts, 12 tris."""
    yb, yt = cy - h / 2, cy + h / 2
    v = []
    for yy, w, d, ox, oz in ((yb, wb, db, 0, 0), (yt, wt, dt, sx, sz)):
        for zz in (-1, 1):
            for xx in (-1, 1):
                v.append((cx + xx * w / 2 + ox, yy, cz + zz * d / 2 + oz))
    # indices: bottom 0..3 (x-,z-)(x+,z-)(x-,z+)(x+,z+), top 4..7
    f = [
        (0, 1, 3), (0, 3, 2),  # bottom
        (4, 6, 7), (4, 7, 5),  # top
        (0, 4, 5), (0, 5, 1),  # z-
        (2, 3, 7), (2, 7, 6),  # z+
        (0, 2, 6), (0, 6, 4),  # x-
        (1, 5, 7), (1, 7, 3),  # x+
    ]
    c = (cx + sx / 2, cy, cz + sz / 2)
    return Part(v, _orient(v, f, c), color)


def box(cx, cy, cz, sx, sy, sz, color):
    return slab(cx, cy, cz, sx, sz, sx, sz, sy, color)


def prism(cx, cy, cz, n, rxb, rzb, rxt, rzt, h, color, phase=0.0):
    """n-sided frustum along Y. Caps are fans (n-2 tris each). Tris = 2n + 2(n-2)."""
    yb, yt = cy - h / 2, cy + h / 2
    v = []
    for yy, rx, rz in ((yb, rxb, rzb), (yt, rxt, rzt)):
        for k in range(n):
            a = phase + 2 * math.pi * k / n
            v.append((cx + rx * math.cos(a), yy, cz + rz * math.sin(a)))
    f = []
    for k in range(n):
        k2 = (k + 1) % n
        f.append((k, k2, n + k2))
        f.append((k, n + k2, n + k))
    for k in range(1, n - 1):
        f.append((0, k, k + 1))
        f.append((n, n + k, n + k + 1))
    return Part(v, _orient(v, f, (cx, cy, cz)), color)


def pyramid(cx, cy, cz, n, rx, rz, h, color, apex_off=(0.0, 0.0), phase=math.pi / 4):
    """n-sided pyramid, base at y=cy-h/2, apex at y=cy+h/2. Tris = n + (n-2)."""
    v = []
    for k in range(n):
        a = phase + 2 * math.pi * k / n
        v.append((cx + rx * math.cos(a), cy - h / 2, cz + rz * math.sin(a)))
    v.append((cx + apex_off[0], cy + h / 2, cz + apex_off[1]))
    f = []
    for k in range(n):
        f.append((k, (k + 1) % n, n))
    for k in range(1, n - 1):
        f.append((0, k, k + 1))
    return Part(v, _orient(v, f, (cx, cy - h / 6, cz)), color)


def tetra_open(cx, cy, cz, r, h, color):
    """Open 4-tri 'pyramid' silhouette (3 side faces + base) for distant horizon pyramids."""
    return pyramid(cx, cy, cz, 3, r, r, h, color, phase=math.pi / 2)


def quad(p0, p1, p2, p3, color, normal_hint):
    """Flat quad (2 tris) wound to face normal_hint."""
    v = [p0, p1, p2, p3]
    f = [(0, 1, 2), (0, 2, 3)]
    out = []
    for (a, b, c) in f:
        n = v_cross(v_sub(v[b], v[a]), v_sub(v[c], v[a]))
        out.append((a, c, b) if v_dot(n, normal_hint) < 0 else (a, b, c))
    return Part(v, out, color)


def strip(p_from, p_to, width, z_off, color, normal):
    """Thin flat strap quad from p_from to p_to in the XY plane at fixed z."""
    dx, dy = p_to[0] - p_from[0], p_to[1] - p_from[1]
    L = math.hypot(dx, dy)
    nx, ny = -dy / L * width / 2, dx / L * width / 2
    a = (p_from[0] + nx, p_from[1] + ny, z_off)
    b = (p_from[0] - nx, p_from[1] - ny, z_off)
    c = (p_to[0] - nx, p_to[1] - ny, z_off)
    d = (p_to[0] + nx, p_to[1] + ny, z_off)
    return quad(a, b, c, d, color, normal)


def signed_volume(parts):
    vol = 0.0
    for p in parts:
        for (a, b, c) in p.f:
            vol += v_dot(p.v[a], v_cross(p.v[b], p.v[c])) / 6.0
    return vol


def count_tris(parts):
    return sum(len(p.f) for p in parts)


# ----------------------------------------------------------------------------- SOLDIER
BONES = ["Torso", "Head", "L_Arm", "R_Arm", "L_Leg", "R_Leg", "Weapon"]
SOLDIER_PIVOTS = [
    (0.0, 0.95, 0.0), (0.0, 1.52, 0.0), (0.235, 1.43, 0.0), (-0.235, 1.43, 0.0),
    (0.1, 0.92, 0.0), (-0.1, 0.92, 0.0), (-0.26, 0.78, 0.10),
]


def build_soldier():
    P = []
    T, H, LA, RA, LL, RL, W = range(7)
    # --- torso (bone 0)
    P.append(prism(0, 0.95, 0, 8, 0.185, 0.125, 0.185, 0.125, 0.16, "TROUSERS").tag(T))                      # hips
    P.append(prism(0, 1.255, 0, 8, 0.195, 0.125, 0.235, 0.135, 0.46, "COAT").tag(T))                         # chest
    P.append(slab(0, 0.865, -0.05, 0.44, 0.2, 0.40, 0.19, 0.30, "COAT").tag(T))                              # coat tails
    P.append(slab(0, 1.27, 0.128, 0.24, 0.02, 0.30, 0.02, 0.36, "FACINGS").tag(T))                           # lapel plastron
    P.append(strip((0.16, 1.44), (-0.15, 1.08), 0.055, 0.147, "BELT", (0, 0, 1)).tag(T))                      # front X
    P.append(strip((-0.16, 1.44), (0.15, 1.08), 0.055, 0.147, "BELT", (0, 0, 1)).tag(T))
    P.append(strip((0.16, 1.44), (-0.15, 1.08), 0.055, -0.138, "BELT", (0, 0, -1)).tag(T))                    # back X
    P.append(strip((-0.16, 1.44), (0.15, 1.08), 0.055, -0.138, "BELT", (0, 0, -1)).tag(T))
    P.append(quad((-0.03, 1.28, 0.149), (0.03, 1.28, 0.149), (0.03, 1.22, 0.149), (-0.03, 1.22, 0.149), "BRASS", (0, 0, 1)).tag(T))
    P.append(slab(0, 1.05, 0, 0.43, 0.27, 0.43, 0.27, 0.05, "BELT").tag(T))                                  # waist belt
    P.append(slab(0, 1.51, 0, 0.2, 0.16, 0.2, 0.16, 0.06, "COLLAR").tag(T))                                  # collar
    P.append(slab(0.235, 1.485, 0, 0.14, 0.1, 0.12, 0.09, 0.04, "BRASS").tag(T))                              # epaulettes
    P.append(slab(-0.235, 1.485, 0, 0.14, 0.1, 0.12, 0.09, 0.04, "BRASS").tag(T))
    P.append(slab(0, 1.26, -0.2, 0.30, 0.14, 0.30, 0.14, 0.34, "PACK").tag(T))                               # backpack
    P.append(prism(0, 1.47, -0.2, 6, 0.07, 0.07, 0.07, 0.07, 0.40, "ROLL", 0).rotated((0, 0, math.pi / 2), (0, 1.47, -0.2)).tag(T))  # greatcoat roll
    P.append(slab(-0.12, 0.98, -0.16, 0.14, 0.07, 0.14, 0.07, 0.09, "BOOT").tag(T))                          # cartridge box
    P.append(prism(0.2, 0.96, -0.04, 6, 0.05, 0.05, 0.05, 0.05, 0.12, "WOOD").rotated((math.pi / 2, 0, 0), (0.2, 0.96, -0.04)).tag(T))  # canteen
    P.append(slab(0.19, 0.93, 0.08, 0.04, 0.05, 0.04, 0.05, 0.3, "STEEL").tag(T))                            # bayonet scabbard
    P.append(slab(0.09, 0.80, 0.0, 0.09, 0.16, 0.09, 0.16, 0.07, "COAT").tag(T))                             # turnbacks
    P.append(slab(0.12, 0.84, -0.145, 0.1, 0.03, 0.1, 0.03, 0.07, "COLLAR").tag(T))                            # pocket flaps
    P.append(slab(-0.12, 0.84, -0.145, 0.1, 0.03, 0.1, 0.03, 0.07, "COLLAR").tag(T))
    P.append(slab(0.13, 1.45, 0.0, 0.07, 0.17, 0.07, 0.17, 0.02, "FACINGS").tag(T))                            # shoulder straps
    P.append(slab(-0.13, 1.45, 0.0, 0.07, 0.17, 0.07, 0.17, 0.02, "FACINGS").tag(T))
    # stump caps (render ONLY when the matching limb bit is 0): stumpId s <-> limb bit s
    for stump, c in ((1, (0, 1.53, 0)), (2, (0.215, 1.40, 0)), (3, (-0.215, 1.40, 0)), (4, (0.1, 0.9, 0)), (5, (-0.1, 0.9, 0))):
        if stump == 1:
            part = pyramid(c[0], c[1], c[2], 4, 0.06, 0.06, 0.07, "CRIMSON")
        elif stump in (2, 3):
            sgn = 1 if stump == 2 else -1
            part = pyramid(c[0] + sgn * 0.03, c[1], c[2], 4, 0.06, 0.06, 0.07, "CRIMSON").rotated((0, 0, -sgn * math.pi / 2), (c[0] + sgn * 0.03, c[1], c[2]))
        else:
            part = pyramid(c[0], c[1] - 0.03, c[2], 4, 0.07, 0.07, 0.08, "CRIMSON").rotated((math.pi, 0, 0), (c[0], c[1] - 0.03, c[2]))
        P.append(part.tag(T, stump))
    # --- head (bone 1)
    P.append(prism(0, 1.63, 0.01, 8, 0.08, 0.09, 0.09, 0.095, 0.2, "SKIN", math.pi / 8).tag(H))
    P.append(slab(0, 1.62, -0.1, 0.12, 0.05, 0.12, 0.05, 0.14, "HAIR").tag(H))
    P.append(pyramid(0, 1.62, 0.105, 4, 0.025, 0.025, 0.05, "SKIN", apex_off=(0, 0.04)).rotated((math.pi / 2, 0, 0), (0, 1.62, 0.105)).tag(H))
    # shako (flagged: hidden by limbMask bit 7 -> 'shako pop')
    P.append(prism(0, 1.85, 0, 8, 0.115, 0.115, 0.14, 0.14, 0.26, "SHAKO", math.pi / 8).tag(H, shako=True))
    P.append(quad((-0.04, 1.86, 0.1445), (0.04, 1.86, 0.1445), (0.04, 1.78, 0.1445), (-0.04, 1.78, 0.1445), "BRASS", (0, 0, 1)).tag(H, shako=True))
    P.append(slab(0, 1.735, 0.12, 0.13, 0.1, 0.16, 0.12, 0.02, "SHAKO").tag(H, shako=True))
    P.append(pyramid(0, 2.07, 0, 4, 0.03, 0.03, 0.2, "PLUME").tag(H, shako=True))
    P.append(slab(0, 1.99, 0.0, 0.2, 0.2, 0.2, 0.2, 0.02, "BRASS").tag(H, shako=True))
    P.append(slab(0, 1.93, 0.0, 0.29, 0.29, 0.29, 0.29, 0.025, "PLUME").tag(H, shako=True))                    # shako cord band
    P.append(pyramid(0.0, 2.04, 0.0, 4, 0.045, 0.045, 0.1, "BRASS").tag(H, shako=True))
    # --- arms (bones 2,3)
    for bone, sgn in ((LA, 1), (RA, -1)):
        x = 0.255 * sgn
        P.append(prism(x, 1.15, 0, 8, 0.045, 0.045, 0.062, 0.062, 0.56, "COAT", math.pi / 8).tag(bone))
        P.append(slab(x, 0.84, 0.0, 0.09, 0.09, 0.09, 0.09, 0.08, "COLLAR").tag(bone))        # cuff
        P.append(slab(x, 0.76, 0.0, 0.07, 0.09, 0.08, 0.09, 0.1, "SKIN").tag(bone))           # hand
        P.append(slab(x, 1.4, 0.0, 0.1, 0.1, 0.1, 0.1, 0.06, "COAT").tag(bone))               # shoulder cap
    # --- legs (bones 4,5)
    for bone, sgn in ((LL, 1), (RL, -1)):
        x = 0.1 * sgn
        P.append(prism(x, 0.62, 0, 8, 0.06, 0.065, 0.085, 0.09, 0.60, "TROUSERS", math.pi / 8).tag(bone))
        P.append(prism(x, 0.22, 0, 8, 0.065, 0.07, 0.065, 0.07, 0.2, "GAITER", math.pi / 8).tag(bone))
        P.append(slab(x, 0.06, 0.05, 0.13, 0.30, 0.12, 0.26, 0.12, "BOOT").tag(bone))
    # --- weapon: Charleville musket + bayonet (bone 6)
    mx, mz = -0.26, 0.10
    P.append(slab(mx, 0.52, mz, 0.05, 0.06, 0.04, 0.045, 1.0, "WOOD").tag(W))                  # stock
    P.append(slab(mx, 1.14, mz, 0.03, 0.03, 0.028, 0.028, 0.62, "STEEL").tag(W))               # barrel
    P.append(slab(mx, 1.0, mz, 0.04, 0.04, 0.04, 0.04, 0.025, "BRASS").tag(W))                 # bands
    P.append(slab(mx, 1.3, mz, 0.04, 0.04, 0.04, 0.04, 0.025, "BRASS").tag(W))
    P.append(pyramid(mx, 1.68, mz, 4, 0.02, 0.02, 0.45, "STEEL").tag(W))                       # bayonet
    P.append(quad((mx - 0.025, 0.02, mz + 0.03), (mx + 0.025, 0.02, mz + 0.03), (mx + 0.025, 0.02, mz - 0.03), (mx - 0.025, 0.02, mz - 0.03), "BRASS", (0, -1, 0)).tag(W))
    P.append(slab(mx + 0.025, 0.78, mz, 0.015, 0.09, 0.015, 0.09, 0.07, "BRASS").tag(W))       # lock plate
    return P


# ----------------------------------------------------------------------------- HORSE
HORSE_BONES = ["Body", "Neck", "Tail", "FL", "FR", "BL", "BR", "Saddle"]
HORSE_PIVOTS = [
    (0.0, 1.1, 0.0), (0.0, 1.35, 0.75), (0.0, 1.35, -1.1), (0.2, 1.0, 0.7),
    (-0.2, 1.0, 0.7), (0.2, 1.05, -0.7), (-0.2, 1.05, -0.7), (0.0, 1.45, 0.0),
]


def build_horse():
    P = []
    B, N, TL, FL, FR, BL, BR, S = range(8)
    P.append(prism(0, 1.15, 0.55, 8, 0.3, 0.32, 0.3, 0.32, 1.0, "HORSE_BAY", math.pi / 8).rotated((math.pi / 2, 0, 0), (0, 1.15, 0.55)).moved((0, 0, 0)).tag(B))
    P.append(prism(0, 1.18, -0.45, 8, 0.31, 0.34, 0.31, 0.34, 1.0, "HORSE_BAY", math.pi / 8).rotated((math.pi / 2, 0, 0), (0, 1.18, -0.45)).tag(B))
    # neck + head
    P.append(slab(0, 1.55, 0.9, 0.2, 0.3, 0.2, 0.34, 0.56, "HORSE_BAY", sz=0.34).tag(N))
    P.append(slab(0, 1.88, 1.35, 0.17, 0.22, 0.2, 0.3, 0.16, "HORSE_BAY", sz=0.14).tag(N))
    P.append(slab(0, 1.9, 1.62, 0.12, 0.17, 0.11, 0.2, 0.12, "HORSE_DARK").tag(N))                       # muzzle
    P.append(slab(0, 1.64, 0.7, 0.05, 0.1, 0.05, 0.4, 0.48, "HORSE_DARK").tag(N))                        # mane
    P.append(pyramid(0.07, 2.02, 1.18, 4, 0.025, 0.025, 0.1, "HORSE_DARK").tag(N))                        # ears
    P.append(pyramid(-0.07, 2.02, 1.18, 4, 0.025, 0.025, 0.1, "HORSE_DARK").tag(N))
    P.append(pyramid(0, 1.1, -1.25, 4, 0.06, 0.06, 0.8, "HORSE_DARK", apex_off=(0, -0.25)).tag(TL))     # tail (rest points back/down)
    for bone, x, z in ((FL, 0.2, 0.7), (FR, -0.2, 0.7), (BL, 0.2, -0.7), (BR, -0.2, -0.7)):
        top = 1.0 if z > 0 else 1.05
        P.append(prism(x, top - 0.34, z, 6, 0.06, 0.07, 0.085, 0.09, 0.68, "HORSE_BAY", 0).tag(bone))     # upper leg
        P.append(prism(x, 0.16, z, 6, 0.04, 0.04, 0.05, 0.05, 0.32, "HORSE_BAY", 0).tag(bone))            # cannon bone
        P.append(slab(x, 0.04, z, 0.1, 0.12, 0.09, 0.1, 0.08, "HORSE_DARK").tag(bone))                    # hoof
    P.append(slab(0, 1.5, 0.0, 0.52, 0.56, 0.5, 0.5, 0.05, "SADDLE_CLOTH").tag(S))
    P.append(slab(0, 1.56, 0.0, 0.32, 0.4, 0.28, 0.34, 0.08, "SADDLE_LEATHER").tag(S))
    P.append(slab(0, 1.64, -0.2, 0.28, 0.04, 0.28, 0.04, 0.12, "SADDLE_LEATHER").tag(S))
    return P


# ----------------------------------------------------------------------------- GIBS (pivot at origin)
def build_gibs():
    g = {}
    # Arm: coat sleeve + cuff + hand + crimson cut end, long axis Y
    g["Gib_Arm"] = [
        prism(0, 0.0, 0, 6, 0.045, 0.045, 0.06, 0.06, 0.5, "COAT", 0),
        slab(0, -0.28, 0, 0.09, 0.09, 0.09, 0.09, 0.07, "COLLAR"),
        slab(0, -0.35, 0, 0.07, 0.09, 0.08, 0.09, 0.09, "SKIN"),
        slab(0, 0.26, 0, 0.09, 0.09, 0.09, 0.09, 0.025, "CRIMSON"),
    ]
    g["Gib_Leg"] = [
        prism(0, 0.1, 0, 6, 0.065, 0.07, 0.085, 0.09, 0.5, "TROUSERS", 0),
        prism(0, -0.28, 0, 6, 0.065, 0.07, 0.065, 0.07, 0.24, "GAITER", 0),
        slab(0, -0.45, 0.05, 0.13, 0.30, 0.12, 0.26, 0.1, "BOOT"),
        slab(0, 0.36, 0, 0.16, 0.16, 0.16, 0.16, 0.025, "CRIMSON"),
    ]
    g["Gib_Head"] = [
        prism(0, 0.0, 0, 8, 0.08, 0.09, 0.09, 0.095, 0.2, "SKIN", math.pi / 8),
        slab(0, -0.01, -0.1, 0.12, 0.05, 0.12, 0.05, 0.14, "HAIR"),
        slab(0, -0.11, 0, 0.1, 0.1, 0.1, 0.1, 0.03, "CRIMSON"),
    ]
    g["Gib_Shako"] = [
        prism(0, 0.0, 0, 8, 0.115, 0.115, 0.14, 0.14, 0.26, "SHAKO", math.pi / 8),
        quad((-0.04, 0.01, 0.1445), (0.04, 0.01, 0.1445), (0.04, -0.07, 0.1445), (-0.04, -0.07, 0.1445), "BRASS", (0, 0, 1)),
        slab(0, -0.115, 0.12, 0.13, 0.1, 0.16, 0.12, 0.02, "SHAKO"),
        pyramid(0, 0.22, 0, 4, 0.03, 0.03, 0.2, "PLUME"),
    ]
    g["Gib_Musket"] = [
        slab(0, 0.0, 0, 0.05, 0.06, 0.04, 0.045, 1.0, "WOOD"),
        slab(0, 0.62, 0, 0.03, 0.03, 0.028, 0.028, 0.62, "STEEL"),
        pyramid(0, 1.16, 0, 4, 0.02, 0.02, 0.45, "STEEL"),
        slab(0, 0.5, 0, 0.04, 0.04, 0.04, 0.04, 0.025, "BRASS"),
    ]
    g["Gib_Splinter"] = [
        slab(0, 0.0, 0, 0.06, 0.04, 0.05, 0.03, 0.34, "WOOD_DARK"),
        slab(0.03, 0.0, 0.02, 0.03, 0.03, 0.02, 0.02, 0.2, "WOOD"),
    ]
    return g


# ----------------------------------------------------------------------------- PROPS
def ring_box_walls(w, d, h, t, color, y0=0.0, gap=None):
    """Four wall slabs around a footprint (no floor). gap=(side,width) leaves a doorway on +Z."""
    P = []
    P.append(box(0, y0 + h / 2, -d / 2 + t / 2, w, h, t, color))
    P.append(box(-w / 2 + t / 2, y0 + h / 2, 0, t, h, d - 2 * t, color))
    P.append(box(w / 2 - t / 2, y0 + h / 2, 0, t, h, d - 2 * t, color))
    if gap:
        gw = gap
        side = (w - gw) / 2
        P.append(box(-w / 2 + side / 2, y0 + h / 2, d / 2 - t / 2, side, h, t, color))
        P.append(box(w / 2 - side / 2, y0 + h / 2, d / 2 - t / 2, side, h, t, color))
        P.append(box(0, y0 + h - 0.4, d / 2 - t / 2, gw, 0.8, t, color))
    else:
        P.append(box(0, y0 + h / 2, d / 2 - t / 2, w, h, t, color))
    return P


def gable_roof(w, d, y, rise, color, overhang=0.4):
    """Triangular-prism roof along Z. 8 verts: closed solid with 8 tris + ends."""
    hw, hd = w / 2 + overhang, d / 2 + overhang
    v = [(-hw, y, -hd), (hw, y, -hd), (hw, y, hd), (-hw, y, hd), (0, y + rise, -hd), (0, y + rise, hd)]
    f = [(0, 1, 4), (3, 5, 2), (0, 4, 5), (0, 5, 3), (1, 2, 5), (1, 5, 4), (0, 3, 2), (0, 2, 1)]
    return Part(v, _orient(v, f, (0, y + rise / 3, 0)), color)


def build_props():
    props = {}
    # ---- stone bridge (14 x 5): deck, parapets, 3 pillars, ramps
    p = [box(0, 1.0, 0, 5.0, 0.5, 14.0, "STONE"), box(-2.4, 1.55, 0, 0.35, 0.7, 14.0, "STONE_DARK"), box(2.4, 1.55, 0, 0.35, 0.7, 14.0, "STONE_DARK")]
    for z in (-5.2, 0.0, 5.2):
        p.append(box(0, 0.4, z, 5.0, 0.8, 1.2, "STONE_DARK"))
    p.append(slab(0, 0.5, -8.5, 5.0, 3.0, 5.0, 1.0, 1.0, "EARTH"))
    p.append(slab(0, 0.5, 8.5, 5.0, 3.0, 5.0, 1.0, 1.0, "EARTH"))
    props["stone_bridge"] = p
    # ---- village barn INTACT / RUINED (identical 8x6 footprint)
    barn_i = ring_box_walls(8, 6, 3.4, 0.3, "PLASTER", gap=2.4) + [gable_roof(8, 6, 3.4, 2.2, "ROOF_TILE"), box(0, 0.05, 0, 8, 0.1, 6, "MUD")]
    props["village_barn_INTACT"] = barn_i
    barn_r = [
        box(0, 0.6, -2.85, 8, 1.2, 0.3, "PLASTER"), box(-3.85, 1.0, 0, 0.3, 2.0, 5.4, "PLASTER"),
        box(3.85, 0.45, 0.4, 0.3, 0.9, 4.2, "PLASTER"), box(-2.8, 0.3, 2.85, 2.2, 0.6, 0.3, "PLASTER"),
        box(2.9, 0.4, 2.85, 2.0, 0.8, 0.3, "PLASTER"), box(0, 0.05, 0, 8, 0.1, 6, "MUD"),
        slab(0, 0.55, 0.4, 7.0, 4.6, 6.0, 4.0, 1.1, "ROOF_TILE", sx=0.3),
        box(-1.6, 1.0, -1.0, 0.3, 1.6, 0.3, "WOOD_DARK").rotated((0.5, 0, 0.6), (-1.6, 1.0, -1.0)),
        box(1.9, 0.9, 0.9, 0.3, 1.4, 0.3, "WOOD_DARK").rotated((-0.6, 0, -0.4), (1.9, 0.9, 0.9)),
        box(0.5, 0.4, 1.8, 1.8, 0.5, 1.4, "ROOF_TILE").rotated((0.3, 0.4, 0.2), (0.5, 0.4, 1.8)),
    ]
    props["village_barn_RUINED"] = barn_r
    # ---- sunken road banks (20 long)
    p = [slab(-3.2, 0.7, 0, 1.4, 20, 2.0, 20, 1.4, "EARTH"), slab(3.2, 0.7, 0, 1.4, 20, 2.0, 20, 1.4, "EARTH"),
         box(-3.4, 1.5, 0, 1.2, 0.5, 19, "FOLIAGE"), box(3.4, 1.5, 0, 1.2, 0.5, 19, "FOLIAGE"), box(0, 0.03, 0, 4.4, 0.06, 20, "MUD")]
    props["sunken_road"] = p
    # ---- frozen pond (flat 12-gon)
    props["frozen_pond"] = [prism(0, 0.04, 0, 12, 14, 11, 14, 11, 0.08, "ICE"), prism(0, 0.02, 0, 12, 14.8, 11.8, 14.8, 11.8, 0.04, "CHALK")]
    # ---- earthwork redoubt INTACT / RUINED (10 x 10)
    ri = [box(0, 0.9, -4.5, 10, 1.8, 1.4, "EARTH"), box(-4.5, 0.9, 0, 1.4, 1.8, 7.6, "EARTH"), box(4.5, 0.9, 0, 1.4, 1.8, 7.6, "EARTH"),
          box(-3.2, 0.9, 4.5, 3.6, 1.8, 1.4, "EARTH"), box(3.2, 0.9, 4.5, 3.6, 1.8, 1.4, "EARTH"), box(0, 0.03, 0, 7, 0.06, 7, "MUD")]
    for x in (-4.2, -2.1, 0.0, 2.1, 4.2):
        ri.append(box(x, 2.0, -4.5, 1.6, 0.5, 0.9, "SANDBAG"))
    props["earthwork_redoubt_INTACT"] = ri
    rr = [slab(0, 0.45, -4.5, 10, 1.4, 10, 1.4, 0.9, "EARTH"), slab(-4.5, 0.4, 0, 1.4, 7.6, 1.4, 7.6, 0.8, "EARTH"),
          slab(4.5, 0.4, 0, 1.4, 7.6, 1.4, 7.6, 0.8, "EARTH"), slab(-3.2, 0.45, 4.5, 3.6, 1.4, 3.6, 1.4, 0.9, "EARTH"),
          slab(3.2, 0.3, 4.5, 3.6, 1.4, 3.6, 1.4, 0.6, "EARTH"), box(0, 0.03, 0, 7, 0.06, 7, "MUD"),
          box(-1.0, 1.0, -4.0, 1.6, 0.5, 0.9, "SANDBAG").rotated((0.3, 0.5, 0.2), (-1.0, 1.0, -4.0)),
          box(2.5, 0.95, -3.0, 1.6, 0.5, 0.9, "SANDBAG").rotated((-0.2, 0.2, 0.4), (2.5, 0.95, -3.0))]
    props["earthwork_redoubt_RUINED"] = rr
    # ---- church steeple
    p = [box(0, 2.0, 0, 7, 4.0, 12, "PLASTER"), gable_roof(7, 12, 4.0, 2.6, "ROOF_TILE", 0.3),
         box(0, 4.5, -4.6, 3.4, 9.0, 3.4, "STONE"), pyramid(0, 11.5, -4.6, 4, 2.3, 2.3, 5.0, "ROOF_TILE"),
         box(0, 8.2, -4.6, 1.2, 1.4, 3.6, "STONE_DARK"), box(0, 8.2, -4.6, 3.6, 1.4, 1.2, "STONE_DARK")]
    props["church_steeple"] = p
    # ---- distant pyramid: exactly 4 tris (open tetra silhouette w/ base)
    props["distant_pyramid"] = [tetra_open(0, 60, 0, 90, 120, "SANDSTONE")]
    # ---- wooden fence INTACT / RUINED (4m section)
    fi = [box(-1.9, 0.6, 0, 0.14, 1.2, 0.14, "WOOD_DARK"), box(0, 0.6, 0, 0.14, 1.2, 0.14, "WOOD_DARK"), box(1.9, 0.6, 0, 0.14, 1.2, 0.14, "WOOD_DARK"),
          box(0, 0.45, 0.05, 4.0, 0.12, 0.05, "WOOD"), box(0, 0.85, 0.05, 4.0, 0.12, 0.05, "WOOD"), box(0, 1.1, 0.05, 4.0, 0.1, 0.05, "WOOD")]
    props["wooden_fence_INTACT"] = fi
    fr = [box(-1.9, 0.6, 0, 0.14, 1.2, 0.14, "WOOD_DARK"), box(0, 0.2, 0, 0.14, 0.4, 0.14, "WOOD_DARK").rotated((0, 0, 0.5), (0, 0.0, 0)),
          box(1.9, 0.35, 0, 0.14, 0.7, 0.14, "WOOD_DARK"), box(-1.0, 0.15, 0.2, 2.0, 0.12, 0.05, "WOOD").rotated((0, 0.2, 0.1), (-1.0, 0.15, 0.2)),
          box(1.0, 0.1, -0.1, 1.8, 0.12, 0.05, "WOOD").rotated((0, -0.3, 0.05), (1.0, 0.1, -0.1)), box(0.2, 0.08, 0.3, 1.2, 0.1, 0.05, "WOOD")]
    props["wooden_fence_RUINED"] = fr
    # ---- artillery cart INTACT / RUINED
    def wheel(x, y, z, color="WOOD_DARK"):
        return prism(x, y, z, 8, 0.55, 0.55, 0.55, 0.55, 0.1, color, 0).rotated((0, 0, math.pi / 2), (x, y, z))
    ci = [box(0, 0.8, 0, 1.6, 0.25, 2.6, "WOOD"), box(0, 1.1, -1.2, 1.6, 0.4, 0.12, "WOOD_DARK"), box(-0.8, 1.1, 0, 0.12, 0.4, 2.4, "WOOD_DARK"),
          box(0.8, 1.1, 0, 0.12, 0.4, 2.4, "WOOD_DARK"), wheel(-0.95, 0.55, 0), wheel(0.95, 0.55, 0), box(0, 0.6, 0, 2.0, 0.08, 0.08, "STEEL"), box(0, 0.7, 1.9, 0.12, 0.12, 2.0, "WOOD")]
    props["artillery_cart_INTACT"] = ci
    cr = [box(0, 0.5, 0, 1.6, 0.25, 2.6, "WOOD").rotated((0.0, 0, 0.35), (0, 0.4, 0)), wheel(-1.1, 0.12, 0.2).rotated((0.2, 0, 0.1), (-1.1, 0.12, 0.2)),
          wheel(1.0, 0.45, 0.4).rotated((0.5, 0, 0), (1.0, 0.45, 0.4)), box(0.2, 0.2, -1.1, 1.6, 0.4, 0.12, "WOOD_DARK").rotated((0.1, 0.3, 0.2), (0.2, 0.2, -1.1)),
          box(-0.5, 0.1, 1.4, 0.12, 0.12, 2.0, "WOOD").rotated((0.0, 0.5, 0.0), (-0.5, 0.1, 1.4)), box(0.7, 0.1, 0.8, 0.8, 0.1, 0.4, "WOOD_DARK")]
    props["artillery_cart_RUINED"] = cr
    # ---- extras used by gameplay
    props["cannon"] = [prism(0, 0.95, 0.25, 8, 0.15, 0.15, 0.1, 0.1, 1.8, "BRONZE", 0).rotated((math.pi / 2, 0, 0), (0, 0.95, 0.25)),
                       box(0, 0.7, 0, 0.7, 0.2, 1.4, "CARRIAGE"), wheel(-0.5, 0.55, 0, "CARRIAGE"), wheel(0.5, 0.55, 0, "CARRIAGE"),
                       box(0, 0.4, -1.2, 0.16, 0.16, 1.3, "CARRIAGE")]
    props["regimental_flag"] = [box(0, 1.5, 0, 0.05, 3.0, 0.05, "WOOD"), pyramid(0, 3.1, 0, 4, 0.05, 0.05, 0.22, "GOLD"),
                                quad((0.0, 2.95, 0), (0.0, 2.35, 0), (0.95, 2.35, 0), (0.95, 2.95, 0), "FLAG_RED", (0, 0, 1)),
                                quad((0.0, 2.95, 0), (0.95, 2.95, 0), (0.95, 2.35, 0), (0.0, 2.35, 0), "FLAG_RED", (0, 0, -1)),
                                quad((0.0, 2.95, 0.002), (0.0, 2.35, 0.002), (0.32, 2.35, 0.002), (0.32, 2.95, 0.002), "FLAG_BLUE", (0, 0, 1)),
                                quad((0.32, 2.95, 0.002), (0.32, 2.35, 0.002), (0.63, 2.35, 0.002), (0.63, 2.95, 0.002), "FLAG_WHITE", (0, 0, 1))]
    props["eagle_standard"] = [box(0, 1.3, 0, 0.05, 2.6, 0.05, "WOOD"), box(0, 2.7, 0, 0.34, 0.14, 0.12, "GOLD"),
                               slab(0, 2.85, 0, 0.1, 0.1, 0.2, 0.1, 0.18, "GOLD"), slab(0.28, 2.8, 0, 0.3, 0.06, 0.1, 0.04, 0.05, "GOLD"),
                               slab(-0.28, 2.8, 0, 0.3, 0.06, 0.1, 0.04, 0.05, "GOLD"), pyramid(0, 2.98, 0.06, 4, 0.04, 0.04, 0.1, "GOLD")]
    props["tree_poplar"] = [prism(0, 1.0, 0, 6, 0.18, 0.18, 0.12, 0.12, 2.0, "TRUNK", 0), pyramid(0, 4.2, 0, 6, 1.1, 1.1, 4.4, "FOLIAGE", phase=0)]
    props["palm_tree"] = [prism(0, 2.0, 0, 6, 0.2, 0.2, 0.12, 0.12, 4.0, "TRUNK", 0)] + [
        slab(math.cos(a) * 0.9, 4.15, math.sin(a) * 0.9, 0.5, 1.8, 0.1, 0.4, 0.06, "FOLIAGE", sx=math.cos(a) * 0.4, sz=math.sin(a) * 0.4).rotated((0, -a, 0), (0, 4.15, 0))
        for a in [k * math.pi / 3 for k in range(6)]]
    props["command_tent"] = [pyramid(0, 2.0, 0, 4, 3.6, 3.0, 4.0, "CANVAS"), box(0, 1.1, 0, 5.6, 2.2, 4.6, "CANVAS"), box(0, 0.03, 0, 6, 0.06, 5, "MUD")]
    props["rock"] = [pyramid(0, 0.4, 0, 6, 0.8, 0.7, 0.8, "STONE_DARK", phase=0)]
    # ---- first-person viewmodels (origin at the gripping hand)
    props["vm_musket"] = [slab(0, 0.0, -0.1, 0.06, 0.07, 0.05, 0.05, 0.9, "WOOD").rotated((math.pi / 2, 0, 0), (0, 0, 0)),
                          slab(0, 0.0, 0.62, 0.035, 0.035, 0.03, 0.03, 0.62, "STEEL").rotated((math.pi / 2, 0, 0), (0, 0, 0.0)),
                          pyramid(0, 0.0, 1.13, 4, 0.02, 0.02, 0.45, "STEEL").rotated((math.pi / 2, 0, 0), (0, 0, 1.13)),
                          box(0.0, 0.045, 0.52, 0.015, 0.03, 0.02, "STEEL"), box(0.0, 0.0, 0.1, 0.09, 0.09, 0.05, "BRASS"),
                          box(0.0, 0.05, 0.06, 0.02, 0.1, 0.03, "STEEL")]
    props["vm_sabre"] = [box(0, 0, 0.05, 0.04, 0.04, 0.14, "BLACK"), box(0, 0, 0.14, 0.12, 0.02, 0.02, "BRASS"),
                         slab(0, 0, 0.58, 0.02, 0.05, 0.016, 0.03, 0.88, "STEEL").rotated((math.pi / 2, 0, 0), (0, 0, 0.58))]
    props["vm_pistol"] = [box(0, -0.03, 0.0, 0.04, 0.12, 0.05, "WOOD"), box(0, 0.03, 0.14, 0.035, 0.035, 0.28, "STEEL"), box(0, 0.0, 0.1, 0.05, 0.06, 0.1, "BRASS")]
    props["vm_spyglass"] = [prism(0, 0.0, 0.0, 8, 0.03, 0.03, 0.03, 0.03, 0.3, "BRASS", 0).rotated((math.pi / 2, 0, 0), (0, 0, 0)),
                            prism(0, 0.0, 0.3, 8, 0.024, 0.024, 0.024, 0.024, 0.3, "WOOD", 0).rotated((math.pi / 2, 0, 0), (0, 0, 0.3))]
    props["vm_baton"] = [prism(0, 0.0, 0.0, 6, 0.018, 0.018, 0.018, 0.018, 0.45, "BLACK", 0).rotated((math.pi / 2, 0, 0), (0, 0, 0)),
                         box(0, 0, 0.23, 0.05, 0.05, 0.04, "GOLD")]
    props["vm_sleeve"] = [prism(0, 0, -0.2, 8, 0.05, 0.05, 0.065, 0.065, 0.5, "COAT", math.pi / 8).rotated((math.pi / 2, 0, 0), (0, 0, -0.2)),
                          box(0, 0, 0.1, 0.09, 0.09, 0.07, "COLLAR"), box(0, 0, 0.18, 0.08, 0.06, 0.1, "SKIN")]
    return props


# ----------------------------------------------------------------------------- ANIMATION BAKING
def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def P6(rx=0.0, ry=0.0, rz=0.0, tx=0.0, ty=0.0, tz=0.0):
    return ((rx, ry, rz), (tx, ty, tz))


SOLDIER_CLIPS = [
    ("Idle", 12, True), ("March", 14, True), ("Reload", 10, True), ("Bayonet", 16, False),
    ("Fall", 14, False), ("Wounded_Clutch", 8, True), ("Mounted", 10, True), ("Command_Point", 8, True),
]
HORSE_CLIPS = [("Idle", 8, True), ("Trot", 14, True), ("Gallop", 18, True), ("Fall", 12, False)]


def soldier_pose(clip, f):
    """Returns (root, [bone0..bone6]) as P6 tuples. Local pose is about each bone's rest pivot."""
    phi = 2 * math.pi * f / 16.0
    t = f / 15.0
    root = P6()
    b = [P6() for _ in range(7)]
    if clip == "Idle":
        root = P6(ty=0.006 * math.sin(phi))
        b[0] = P6(rx=0.015 * math.sin(phi))
        b[1] = P6(rz=0.03 * math.sin(phi + 1.0), ry=0.05 * math.sin(phi * 0.5))
        b[2] = P6(rx=0.03 * math.sin(phi + 1))
    elif clip == "March":
        s = math.sin(phi)
        root = P6(ty=0.035 * math.cos(2 * phi))
        b[0] = P6(rx=-0.05, ry=0.07 * s)
        b[1] = P6(ry=-0.05 * s)
        b[2] = P6(rx=0.45 * s)
        b[3] = P6(rx=-0.35 + 0.06 * s)
        b[4] = P6(rx=-0.6 * s)
        b[5] = P6(rx=0.6 * s)
        b[6] = P6(rx=0.25, rz=-0.5)
    elif clip == "Reload":
        s = math.sin(2 * phi)
        b[0] = P6(rx=0.12)
        b[1] = P6(rx=0.25)
        b[2] = P6(rx=-1.15, rz=-0.15)
        b[3] = P6(rx=-0.95 + 0.45 * s, rz=0.1)
        b[6] = P6(rx=1.05, rz=-0.3)
        b[4] = P6(rx=-0.15)
        b[5] = P6(rx=0.2)
    elif clip == "Bayonet":
        wind = smooth(t / 0.35) * (1 - smooth((t - 0.35) / 0.1))
        thrust = smooth((t - 0.35) / 0.25) * (1 - smooth((t - 0.6) / 0.4))
        root = P6(tz=-0.18 * wind + 0.6 * thrust, ty=-0.05 * thrust)
        b[0] = P6(rx=0.05 + 0.18 * thrust - 0.1 * wind)
        b[2] = P6(rx=-1.25 - 0.1 * thrust)
        b[3] = P6(rx=-1.2 + 0.25 * wind - 0.15 * thrust)
        b[6] = P6(rx=1.4 + 0.1 * wind - 0.05 * thrust)
        b[4] = P6(rx=-0.5 * thrust - 0.1 * wind)
        b[5] = P6(rx=0.45 * thrust + 0.1 * wind)
    elif clip == "Fall":
        s = smooth(t)
        bounce = 0.04 * math.sin(max(0.0, t - 0.7) * 20.0) * (1 - t) if t > 0.7 else 0.0
        root = P6(rx=-1.5708 * s, ty=-0.75 * s + bounce)
        b[0] = P6(rx=-0.1 * s)
        b[1] = P6(rx=-0.25 * s, rz=0.15 * s)
        b[2] = P6(rx=0.5 * s, rz=0.9 * s)
        b[3] = P6(rx=0.3 * s, rz=-0.8 * s)
        b[4] = P6(rx=0.1 * s, rz=0.25 * s)
        b[5] = P6(rx=-0.15 * s, rz=-0.2 * s)
        b[6] = P6(rx=-0.4 * s, rz=-0.7 * s)
    elif clip == "Wounded_Clutch":
        s = math.sin(phi)
        root = P6(ty=-0.1, tz=0.02)
        b[0] = P6(rx=0.55 + 0.03 * s)
        b[1] = P6(rx=0.35 + 0.04 * s)
        b[2] = P6(rx=-1.05, rz=-0.5)
        b[3] = P6(rx=-1.05, rz=0.5)
        b[4] = P6(rx=-0.4 + 0.03 * s)
        b[5] = P6(rx=-0.3)
        b[6] = P6(rx=0.9, rz=-0.5)
    elif clip == "Mounted":
        s = math.sin(phi)
        root = P6(ty=0.02 * s)
        b[0] = P6(rx=-0.04 * s)
        b[2] = P6(rx=-0.85, rz=-0.1)
        b[3] = P6(rx=-0.8, rz=0.1)
        b[4] = P6(rx=-1.1, rz=0.55)
        b[5] = P6(rx=-1.1, rz=-0.55)
        b[6] = P6(rx=0.6, rz=-0.1)
    elif clip == "Command_Point":
        s = math.sin(phi)
        b[0] = P6(ry=0.12)
        b[1] = P6(ry=0.1 * s)
        b[2] = P6(rx=-1.55 + 0.05 * s, rz=0.12)
        b[3] = P6(rx=0.05)
        b[4] = P6(rx=-0.1)
        b[5] = P6(rx=0.12)
    return root, b


def horse_pose(clip, f):
    phi = 2 * math.pi * f / 16.0
    t = f / 11.0
    root = P6()
    b = [P6() for _ in range(8)]
    if clip == "Idle":
        s = math.sin(phi)
        root = P6(ty=0.01 * s)
        b[1] = P6(rx=0.04 * s, ry=0.06 * math.sin(phi * 0.5))
        b[2] = P6(rz=0.25 * math.sin(phi * 2))
    elif clip == "Trot":
        s = math.sin(phi)
        root = P6(ty=0.05 * abs(math.cos(phi)))
        b[1] = P6(rx=0.05 * s)
        b[2] = P6(rz=0.2 * math.sin(phi * 2))
        b[3] = P6(rx=-0.55 * s)
        b[6] = P6(rx=-0.55 * s)
        b[4] = P6(rx=0.55 * s)
        b[5] = P6(rx=0.55 * s)
    elif clip == "Gallop":
        s = math.sin(phi)
        root = P6(rx=0.07 * s, ty=0.1 * abs(s))
        b[1] = P6(rx=-0.12 * s)
        b[2] = P6(rx=-0.6, rz=0.15 * s)
        b[3] = P6(rx=-0.95 * s)
        b[4] = P6(rx=-0.95 * math.sin(phi + 0.5))
        b[5] = P6(rx=0.95 * math.sin(phi + math.pi))
        b[6] = P6(rx=0.95 * math.sin(phi + math.pi + 0.5))
    elif clip == "Fall":
        s = smooth(t)
        root = P6(rz=-1.5708 * s, ty=-0.65 * s, tx=0.0)
        b[1] = P6(rx=-0.3 * s, rz=0.3 * s)
        b[3] = P6(rx=-0.7 * s)
        b[4] = P6(rx=-0.5 * s)
        b[5] = P6(rx=0.5 * s)
        b[6] = P6(rx=0.7 * s)
    return root, b


def bake_clips(clips, pose_fn, pivots, parents, root_pivot, frames=16):
    """Return list of rows; each row = list of 16 texels (4 floats) for 8 bone slots x 2 texels."""
    rows = []
    nb = len(pivots)
    for (name, fps, loop) in clips:
        for f in range(frames):
            root, locs = pose_fn(name, f)
            rtx = local_about_pivot(root_pivot, root[0], root[1])
            fin = [None] * nb
            for i in range(nb):
                p = parents[i]
                parent_tx = rtx if p is None else fin[p]
                fin[i] = tx_compose(parent_tx, local_about_pivot(pivots[i], locs[i][0], locs[i][1]))
            row = []
            for slot in range(8):
                if slot < nb:
                    q = q_norm(fin[slot][0])
                    pos = tx_apply(fin[slot], pivots[slot])
                    row.append((pos[0], pos[1], pos[2], 1.0))
                    row.append((q[0], q[1], q[2], q[3]))
                else:
                    row.append((0.0, 0.0, 0.0, 1.0))
                    row.append((0.0, 0.0, 0.0, 1.0))
            rows.append(row)
    return rows


# parents: None => child of root pelvis transform
SOLDIER_PARENTS = [None, 0, 0, 0, None, None, 3]
HORSE_PARENTS = [None, 0, 0, None, None, None, None, 0]


def rows_to_bytes(rows):
    out = bytearray()
    for row in rows:
        for texel in row:
            out += struct.pack("<4f", *texel)
    return bytes(out)


def clips_json(clips, pivots, width, height, bones):
    d = {"width": width, "height": height, "bones": bones, "pivots": [list(p) for p in pivots], "clips": {}}
    for i, (name, fps, loop) in enumerate(clips):
        d["clips"][name] = {"startRow": i * 16, "frames": 16, "fps": fps, "loop": loop}
    return d
