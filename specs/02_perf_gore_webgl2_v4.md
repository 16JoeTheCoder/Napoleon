# 02 — Performance, Gore & WebGL2 Technical Spec (v4.0 — Audited Lock)

**Target Stack:** Three.js + Vanilla TypeScript + Vite (WebGL2 Browser; optional Tauri `.exe` wrapper) + Headless Blender `bpy` Asset Pipeline  
**Target Frame Rate:** Locked `60–120 FPS` (`<=19` draw calls, `<550k` tris, `~5 MB` VRAM)

---

## 1. Blender `bpy` Asset & Exact Rigid-Bone Binary Contracts

- **Soldier Mesh (`~800` tris, `<=650` verts):**
  - Export **welded** with hard-split edges **strictly along color-seam and limb-seam boundaries** (`det > 0` enforced on all transforms so no mirrored normals exist).
  - Crisp silhouette attachments: shako + brass plate + plume, crossed chest straps, backpack + rolled greatcoat, cuffs/epaulettes, coat tails, gaiters, Charleville musket + bayonet.
  - **7 Rigid Bones:** `0=Torso, 1=Head, 2=L_Arm, 3=R_Arm, 4=L_Leg, 5=R_Leg, 6=Weapon` + hidden crimson low-poly stump caps at each severable joint.
  - **Exporter-Immune Attribute Packing (`TEXCOORD_1.x` ONLY):** Because Blender's glTF exporter flips `v -> 1.0 - v`, pack **both** `boneId` and `stumpId` into `uv1.x`:
    - `uv1.x = boneId + stumpId * 16.0`
    - GLSL decode: `uint v = uint(uv1.x + 0.5); uint boneId = v & 15u; uint stumpId = v >> 4u;`
- **Exact Animation `DataTexture` Binaries (`RGBA32F`, `THREE.FloatType`, Little-Endian `Float32Array`):**
  - **No VAT baking, no `RGBA16F` half-float bit-packing bugs.**
  - Each bone slot occupies **2 `RGBA32F` texels**: texel `2*b = [px, py, pz, 1.0]`, texel `2*b + 1 = [qx, qy, qz, qw]`.
  - **`soldier_bones.bin` (`32,768` bytes exact) + `soldier_bones.json`:**
    - `width = 16` texels (`8` bone slots x `2` texels; slot `7` padded `[0,0,0,1]` + `[0,0,0,1]`), `height = 128` rows (`8` clips x `16` frames = `16 * 128 * 4 * 4 = 32,768` bytes).
    - 8 Clips: `Idle, March, Reload, Bayonet, Fall, Wounded_Clutch, Mounted, Command_Point`.
  - **`horse_bones.bin` (`16,384` bytes exact) + `horse_bones.json`:**
    - `width = 16` texels (`8` bone slots x `2` texels), `height = 64` rows (`4` clips x `16` frames = `16 * 64 * 4 * 4 = 16,384` bytes).
    - 4 Clips: `Idle, Trot, Gallop, Fall`.
  - **JSON Metadata Contract (`soldier_bones.json` / `horse_bones.json`):**
    `{ "width": 16, "height": 128, "clips": { "Idle": { "startRow": 0, "frames": 16, "fps": 12, "loop": true }, ... } }`
  - Mandatory texture flags (Safari/WebGL2 safety): `minFilter = magFilter = THREE.NearestFilter`, `generateMipmaps = false`, `flipY = false`.
  - GLSL interpolation: shortest-path **`nlerp`** (`if (dot(q0, q1) < 0.0) q1 = -q1; q = normalize(mix(q0, q1, t));`) + quaternion vector rotation (`v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v) + pos`).
- **Palette & Flat Shading:**
  - 1 shared `256x256` flat color-palette PNG (`NearestFilter`), written using **Python stdlib `zlib` + `struct`** (zero `Pillow`).
  - Fragment shader flat normals: `normalize(cross(dFdx(vPos), dFdy(vPos))) * (gl_FrontFacing ? 1.0 : -1.0)`.

---

## 2. Instanced Rendering, Dismemberment & Gore Pools

- **Unified Soldier + Corpse `InstancedMesh` (`550` slots, 1 draw call):**
  - `400` live soldiers + `150` frozen corpses (`phase = 1.0`, zero separate corpse mesh, zero pop-swap).
  - Packed `vec4(animId, phase, limbMask, factionId)` `InstancedBufferAttribute`.
  - **Dismemberment:** Unpack `uint mask = uint(aData.z + 0.5)`. If `(mask & (1u << boneId)) == 0u`, discard in vertex shader via **clip-space `gl_Position = vec4(2.0, 2.0, 2.0, 1.0)`** (never `NaN`). Crimson stump caps use exact inverse visibility (`stumpId > 0u` renders ONLY when matching limb bit is `0`). Severing `R_Arm` or killing the soldier also clears the `Weapon` bit (`bit 6`) and drops a pooled musket.
  - **`Wounded_Clutch` Guard:** Only triggers (`12%` on lethal leg/torso hit) when **both arm bits are intact**; arm-loss skips straight to `Fall`.
  - **Corpse Eviction Policy:** Never evict while `fallPhase < 1.0`. Evict **out-of-frustum or `>45m`** settled corpses first, pinning the player's last corpse and fallen Marshals until out-of-view. Fallback if all 150 slots are settled inside `<45m`: evict **oldest settled unpinned corpse**.
- **Riderless Horse `InstancedMesh` (`40` slots, 1 draw call):**
  - Strictly riderless rigid-bone instances driven by `horse_bones.bin`. Mounted riders render inside the `550`-slot Soldier `InstancedMesh` using the `Mounted` pose snapped to the horse's world transform — shooting or dismembering a rider cleanly detaches them while the horse bolts.
- **6 Dedicated Gib `InstancedMesh` Pools (`512` total sleeping slots, 6 draw calls):**
  - Separate tiny meshes for `Arm, Leg, Head, Shako, Musket, Splinter` (carries `factionIdx`).
  - Maintain a **contiguous awake prefix `[0..awakeCount)`** via swap-with-last when a gib settles (`vel < 0.1`), uploading **1** tight partial buffer range via `markRange(attr, 0, awakeCount)`.
- **Blood Bursts (`256` slots, 1 draw call):** Instanced low-poly crimson tetrahedrons for live hit bursts and canister clouds.
- **Shrink-Wrapped Blood/Scorch Decals (`1,024` slots, 1 draw call):**
  - `3x3` subdivided quad (`polygonOffset` enabled) snapping every vertex to **`heightmapTex(worldXZ) + 0.025m`** in the vertex shader.
  - Heightmap encoded as **16-bit `RG8` (`hi/lo` bytes)** with `NearestFilter`, `generateMipmaps = false`, `flipY = false`, sampled via **manual 4-tap `texelFetch` bilinear interpolation** matching the exact CPU `(ix, iz, fx, fz)` grid math.
- **Per-Tick Gore Cap + Player-First Reservation:**
  - Cap at **`18` gibs / `12` bursts / `12` decals per tick** (overflow downgrades to decals only).
  - Resolve **player-inflicted hits/kills first**, reserving **`2 / 2 / 2`** exclusively for the player so distant AI artillery never starves player feedback.
- **Screen-Space Splatter (`Blood / Mud / Powder Grime`) + `H` Wipe:**
  - Fullscreen 3-channel overlay with a **35% clear radial center safe-zone** around iron sights; drips down outer 65% edges and fades over 5–7s.
  - `H` sleeve-wipe (`0.35s`) pauses reload progress (zero reset) and left-arm bone cleanly during an additive forearm wipe.

---

## 3. Simulation, Smoke, Shadows, Audio & Browser Safety

- **Three.js `InstancedMesh` Hardening:**
  - Force `frustumCulled = false` on **all** instanced meshes and pre-warm dummies.
  - Flat SoA `Float32Array` / `Uint8Array` sim buffers; route all partial GPU uploads through one unit-tested `markRange(attr, startSlot, slotCount)` helper that clears ranges post-render.
- **Simulation Tick Tiers:**
  - Squad leader pathfinding: `4Hz` staggered.
  - General AI melee/morale: `15Hz` across 4 buckets inside a fixed `4m` (`64x64`) Spatial Hash.
  - **Active Close-Melee Micro-Sim (`<8m` of player, ~6–12 units):** Promoted to **`60Hz`** with a **`60ms` pre-input parry buffer** so the `200ms` Snap-Parry window is frame-accurate.
  - **Entity-Local `55ms` Hit-Stop:** Freezes *only* player viewmodel, struck AI `animPhase`/interp, and camera impulse; fires impact SFX at `t = 0`.
  - **Rayless Volley Cones:** 1 cone math pass per firing squad + ~15 GPU tracer streaks.
- **Shadows, Smoke & Scale:**
  - `castShadow = false` on all troops/horses; 1 directional shadow strictly for terrain/buildings + 1 instanced ground blob-shadow batch.
  - `150`-quad smoke ring buffer (`<=4` overlapping alpha layers; `<2m` fades into 1-pass screen haze). `32x32` smoke grid drives wind drift & AI blindness only (no CPU occlusion culling).
  - Horizon Phantom Divisions (`150–400m` billboard silhouette strips + flags + cannon puffs).
- **16-Voice Partitioned Web Audio:**
  - **4 un-stealable, un-ducked Player/UX buses** (Shot/Reload, Hitmarker/Parry, Bugle/Whistle, Marshal Cue) + **12 distance-stolen World buses** + 1 continuous distant battle-roar bed (ducks 40% on nearby cannon blasts).
- **Browser Runtime Guards:**
  - Clamp `dt = Math.min(rawDt, 0.05)`; auto-pause sim, `audioCtx.suspend()`, and flush held keys on `visibilitychange` / `pointerlockchange`.
  - Trap `webglcontextlost` / `webglcontextrestored` to re-flag all `DataTexture`s and `instanceMatrix.needsUpdate = true`.
- **17+ Boot Pre-Warm, DPR Caps & Auto Quality Tiers:**
  - During `BootWarning.ts`, mount `scale(0.001)` `frustumCulled = false` dummies of every battlefield pool with final Quality Tier shadow/fog flags, run `renderer.compileAsync()`, and **gate the *"Enter Camp"* button on `compileAsync()` resolving** while using that click to unlock `AudioContext`.
  - Silent 30-frame boot probe sets render caps without touching the 550-soldier sim:
    - **Low:** `DPR 1.0`, `60` smoke, `256` decals, `128` gibs, no terrain shadow
    - **Med:** `DPR 1.25`, `100` smoke, `512` decals, `256` gibs
    - **High:** `DPR 1.5`, full pools
  - **Smooth Powder-Fog Governor:** Steps DPR down to `1.0` first, then `lerp`s fog density over **3s with hysteresis** (tighten `<48 FPS`, relax `>57 FPS`).
  - **`Brutality: Reduced`:** Sets gib draw-count to `0` and swaps red splatter/bursts to mud/powder with zero reallocation.

---

## 4. Mandatory Automated CI Verification Gates (100% Python Stdlib)

1. **`tools/validate_assets.py`:** Parses exported `.glb` + both animation binaries (`soldier_bones.bin`, `horse_bones.bin`) using Python stdlib only; asserts `verts <= 650`, `tris <= 850`, `det > 0`, valid decoded `TEXCOORD_1.x` `boneId` (`0..6`) and `stumpId` (`0..5`), all 6 gib meshes present, exact byte counts (`32768` & `16384`), zero `NaN`/`Inf`, unit-length quaternions (`|q| in [0.99, 1.01]`), and every file in `public/` is `< 5 MB` (Cloudflare Pages `25 MiB` limit safety).
2. **`tests/webgl_smoke.spec.ts` (Playwright + SwiftShader):** Created in Slice 0, expanded in Slices 3 & 7; boots a full `550`-soldier / `40`-horse / `150`-smoke / `50`-gib stress frame; asserts `gl.getError() === 0`, zero shader/console errors, and `renderer.info.render.calls <= 35`.
