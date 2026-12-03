// 1,024 3x3 RG8 heightmap-snapped blood/crater decals (1 draw call),
// 2-State Snap-Shatter merged breakable props (1 draw call, zero draw-call swap via uState[128]),
// and 150-quad instanced powder smoke ring buffer (1 draw call).
import * as THREE from "three";
import { BALANCE } from "../data/balance";
import { EV, type EventRing } from "../sim/events";
import { MAX_PROPS, PROP_KIND, type PropWorld } from "../sim/props";
import type { SmokeGrid } from "../sim/smokeGrid";
import { H_MAX, H_MIN, type Heightfield } from "../sim/terrain";
import { ENV, FACTION_TINT } from "./env";
import { clearMarks, markAll, markRange } from "./markRange";
import { DECAL_FRAG, DECAL_VERT, SMOKE_FRAG, SMOKE_VERT } from "./shaders/decalHeightmap.glsl";
import { FLAT_FRAG, PROP_VERT } from "./shaders/paletteFlat.glsl";

export const DECAL_CAP = 1024;
export const SMOKE_QUAD_CAP = 150;

export const DECAL_KIND = {
  BLOOD: 0,
  CRATER: 1,
  MUD: 2,
} as const;
export type DecalKind = (typeof DECAL_KIND)[keyof typeof DECAL_KIND];

/* ------------------------------------------------------------------ *
 * 1,024 3x3 RG8 Heightmap-Snapped Decals (1 draw call)
 * ------------------------------------------------------------------ */

export class DecalBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  readonly heightTex: THREE.DataTexture;
  readonly decalAttr: THREE.InstancedBufferAttribute;
  private readonly data = new Float32Array(DECAL_CAP * 4);
  private capLimit = DECAL_CAP;
  private cursor = 0;
  private used = 0;
  private dirtyStart = -1;
  private dirtyEnd = -1;
  private seed = 13;

  constructor(hf: Heightfield) {
    const rg8 = hf.encodeRG8();
    this.heightTex = new THREE.DataTexture(rg8, hf.n, hf.n, THREE.RGFormat, THREE.UnsignedByteType);
    this.heightTex.minFilter = THREE.NearestFilter;
    this.heightTex.magFilter = THREE.NearestFilter;
    this.heightTex.generateMipmaps = false;
    this.heightTex.flipY = false;
    this.heightTex.wrapS = this.heightTex.wrapT = THREE.ClampToEdgeWrapping;
    this.heightTex.needsUpdate = true;

    // 3x3 subdivided quad lying flat in XZ ([-0.5, +0.5] x [-0.5, +0.5])
    const geo = new THREE.PlaneGeometry(1, 1, 3, 3);
    geo.rotateX(-Math.PI / 2);
    geo.deleteAttribute("normal");

    this.decalAttr = new THREE.InstancedBufferAttribute(this.data, 4);
    this.decalAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aDecal", this.decalAttr);

    this.material = new THREE.ShaderMaterial({
      vertexShader: DECAL_VERT,
      fragmentShader: DECAL_FRAG,
      uniforms: {
        uHeightTex: { value: this.heightTex },
        uTerrainSize: { value: hf.size },
        uTerrainHalf: { value: hf.half },
        uGridN: { value: hf.n },
        uHMin: { value: H_MIN },
        uHMax: { value: H_MAX },
        uReduced: { value: 0 },
        uFogColor: ENV.uFogColor,
        uFogNear: ENV.uFogNear,
        uFogFar: ENV.uFogFar,
      },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.material, DECAL_CAP);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.count = 0;
  }

  setCap(cap: number): void {
    this.capLimit = Math.max(16, Math.min(DECAL_CAP, cap));
    if (this.mesh.count > this.capLimit) this.mesh.count = this.capLimit;
  }

  get activeCount(): number {
    return this.mesh.count;
  }

  private nextYaw(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return (this.seed / 4294967296) * 6.283;
  }

  stamp(x: number, z: number, radius: number, kind: DecalKind, yaw?: number): number {
    const cap = this.capLimit;
    const idx = this.cursor % cap;
    this.cursor = (this.cursor + 1) % cap;
    if (this.used < cap) this.used++;

    const o = idx * 4;
    this.data[o] = x;
    this.data[o + 1] = z;
    this.data[o + 2] = radius;
    this.data[o + 3] = (yaw ?? this.nextYaw()) + kind * 8.0;

    if (this.dirtyStart < 0 || idx < this.dirtyStart) this.dirtyStart = idx;
    if (idx + 1 > this.dirtyEnd) this.dirtyEnd = idx + 1;
    this.mesh.count = Math.min(this.used, cap);
    return idx;
  }

  consume(ev: EventRing): void {
    for (let i = 0; i < ev.count; i++) {
      const k = ev.kind[i];
      if (k === EV.HIT) {
        const packed = ev.f[i] | 0;
        const decals = (packed >> 16) & 0xff;
        if (decals > 0) this.stamp(ev.a[i], ev.c[i], 0.85 + (i % 3) * 0.25, DECAL_KIND.BLOOD);
      } else if (k === EV.CRATER) {
        this.stamp(ev.a[i], ev.c[i], Math.min(4.2, Math.max(2.0, ev.d[i] * 0.4)), DECAL_KIND.CRATER);
      }
    }
  }

  update(): void {
    this.material.uniforms.uReduced.value = BALANCE.gore.reducedMode ? 1.0 : 0.0;
    if (this.dirtyStart >= 0 && this.dirtyEnd > this.dirtyStart) {
      markRange(this.decalAttr, this.dirtyStart, this.dirtyEnd - this.dirtyStart);
      this.dirtyStart = -1;
      this.dirtyEnd = -1;
    }
  }

  clearMarks(): void {
    clearMarks(this.decalAttr);
  }

  reupload(): void {
    this.heightTex.needsUpdate = true;
    markAll(this.decalAttr);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.heightTex.dispose();
    this.material.dispose();
  }
}

/* ------------------------------------------------------------------ *
 * 2-State Snap-Shatter Merged Breakable Props (1 draw call)
 * ------------------------------------------------------------------ */

const PROP_PAIR_NAMES: readonly [string, string][] = [
  ["wooden_fence_INTACT", "wooden_fence_RUINED"],
  ["artillery_cart_INTACT", "artillery_cart_RUINED"],
  ["earthwork_redoubt_INTACT", "earthwork_redoubt_RUINED"],
  ["village_barn_INTACT", "village_barn_RUINED"],
];

function appendPropGeo(
  src: THREE.BufferGeometry,
  px: number,
  py: number,
  pz: number,
  yaw: number,
  propIdx: number,
  visibleState: number,
  posOut: number[],
  uvOut: number[],
  propOut: number[],
): void {
  const pos = src.getAttribute("position");
  const uv = src.getAttribute("uv");
  const idx = src.getIndex();
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);

  const emitVert = (vi: number): void => {
    const x = pos.getX(vi);
    const y = pos.getY(vi);
    const z = pos.getZ(vi);
    posOut.push(px + x * c + z * s, py + y, pz - x * s + z * c);
    uvOut.push(uv ? uv.getX(vi) : 0, uv ? uv.getY(vi) : 0);
    propOut.push(propIdx, visibleState);
  };

  if (idx) {
    for (let k = 0; k < idx.count; k++) emitVert(idx.getX(k));
  } else {
    for (let k = 0; k < pos.count; k++) emitVert(k);
  }
}

export class BreakablePropsBatch {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly uState = new Float32Array(MAX_PROPS);
  private lastVersion = -1;

  constructor(props: PropWorld, propGeoms: Record<string, THREE.BufferGeometry>, palette: THREE.Texture) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: PROP_VERT,
      fragmentShader: FLAT_FRAG,
      uniforms: {
        uPalette: { value: palette },
        uState: { value: this.uState },
        ...ENV,
        ...FACTION_TINT,
      },
      side: THREE.FrontSide,
    });
    const geo = this.buildMergedGeometry(props, propGeoms);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.sync(props);
  }

  private buildMergedGeometry(props: PropWorld, propGeoms: Record<string, THREE.BufferGeometry>): THREE.BufferGeometry {
    const posOut: number[] = [];
    const uvOut: number[] = [];
    const propOut: number[] = [];

    const fallback = new THREE.BoxGeometry(1.5, 1.0, 0.5);
    fallback.deleteAttribute("normal");

    for (let i = 0; i < props.count; i++) {
      const pair = PROP_PAIR_NAMES[props.kind[i]] ?? PROP_PAIR_NAMES[PROP_KIND.WOODEN_FENCE];
      const intactGeo = propGeoms[pair[0]] ?? fallback;
      const ruinedGeo = propGeoms[pair[1]] ?? fallback;
      appendPropGeo(intactGeo, props.x[i], props.y[i], props.z[i], props.yaw[i], i, 0, posOut, uvOut, propOut);
      appendPropGeo(ruinedGeo, props.x[i], props.y[i], props.z[i], props.yaw[i], i, 1, posOut, uvOut, propOut);
    }
    fallback.dispose();

    const geo = new THREE.BufferGeometry();
    if (posOut.length === 0) {
      // keep a degenerate zero-area tri so WebGL2 never sees an empty attribute buffer
      geo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(6), 2));
      geo.setAttribute("aProp", new THREE.Float32BufferAttribute(new Float32Array([0, 1, 0, 1, 0, 1]), 2));
    } else {
      geo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(posOut), 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(uvOut), 2));
      geo.setAttribute("aProp", new THREE.Float32BufferAttribute(new Float32Array(propOut), 2));
    }
    return geo;
  }

  /** Sync INTACT(0) / RUINED(1) state array into the uniform — zero draw-call change! */
  sync(props: PropWorld): void {
    if (props.version === this.lastVersion) return;
    this.lastVersion = props.version;
    for (let i = 0; i < props.count; i++) {
      this.uState[i] = props.state[i];
    }
  }

  reupload(): void {
    this.lastVersion = -1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/* ------------------------------------------------------------------ *
 * 150-Quad Instanced Powder Smoke Ring Buffer (1 draw call)
 * ------------------------------------------------------------------ */

export class SmokePool {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  readonly posAttr: THREE.InstancedBufferAttribute;
  readonly metaAttr: THREE.InstancedBufferAttribute;

  private readonly posArr = new Float32Array(SMOKE_QUAD_CAP * 4);
  private readonly metaArr = new Float32Array(SMOKE_QUAD_CAP * 2);
  private readonly age = new Float32Array(SMOKE_QUAD_CAP);
  private readonly ttl = new Float32Array(SMOKE_QUAD_CAP);
  private readonly baseR = new Float32Array(SMOKE_QUAD_CAP);
  private readonly maxAlpha = new Float32Array(SMOKE_QUAD_CAP);
  private capLimit = SMOKE_QUAD_CAP;
  private cursor = 0;
  private active = 0;
  private seed = 29;

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.deleteAttribute("normal");

    this.posAttr = new THREE.InstancedBufferAttribute(this.posArr, 4);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.metaAttr = new THREE.InstancedBufferAttribute(this.metaArr, 2);
    this.metaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aSmoke", this.posAttr);
    geo.setAttribute("aSmokeMeta", this.metaAttr);

    this.material = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERT,
      fragmentShader: SMOKE_FRAG,
      uniforms: {
        uFogColor: ENV.uFogColor,
        uFogNear: ENV.uFogNear,
        uFogFar: ENV.uFogFar,
      },
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.material, SMOKE_QUAD_CAP);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.count = 0;
  }

  setCap(cap: number): void {
    this.capLimit = Math.max(16, Math.min(SMOKE_QUAD_CAP, cap));
    if (this.mesh.count > this.capLimit) this.mesh.count = this.capLimit;
  }

  get activeCount(): number {
    return this.mesh.count;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  spawn(x: number, y: number, z: number, intensity = 1.0): void {
    const cap = this.capLimit;
    const idx = this.cursor % cap;
    this.cursor = (this.cursor + 1) % cap;
    if (this.active < cap) this.active++;

    const o = idx * 4;
    const m = idx * 2;
    const r = 1.2 + intensity * 1.4 + this.rand() * 0.9;
    this.posArr[o] = x;
    this.posArr[o + 1] = y + 0.4;
    this.posArr[o + 2] = z;
    this.posArr[o + 3] = r;
    this.metaArr[m] = Math.min(1, 0.55 + intensity * 0.4);
    this.metaArr[m + 1] = this.rand() * 6.283;
    this.age[idx] = 0;
    this.ttl[idx] = 5.5 + this.rand() * 3.5;
    this.baseR[idx] = r;
    this.maxAlpha[idx] = this.metaArr[m];
    this.mesh.count = Math.min(this.active, cap);
  }

  consume(ev: EventRing): void {
    for (let i = 0; i < ev.count; i++) {
      const k = ev.kind[i];
      if (k === EV.SMOKE_PUFF) {
        this.spawn(ev.a[i], ev.b[i], ev.c[i], ev.d[i]);
      } else if (k === EV.PROP_BREAK) {
        this.spawn(ev.a[i], ev.b[i] + 0.6, ev.c[i], 1.2);
      }
    }
  }

  update(dt: number, smoke: SmokeGrid | null): void {
    const n = this.mesh.count;
    if (n === 0) return;
    const wx = smoke ? smoke.windX : 0.9;
    const wz = smoke ? smoke.windZ : 0.35;

    for (let i = 0; i < n; i++) {
      const t = this.age[i] + dt;
      this.age[i] = t;
      const life = this.ttl[i];
      const m = i * 2;
      if (t >= life || life <= 0) {
        this.metaArr[m] = 0;
        continue;
      }
      const u = t / life;
      const o = i * 4;
      this.posArr[o] += wx * dt;
      this.posArr[o + 1] += 0.32 * dt * (1 - u);
      this.posArr[o + 2] += wz * dt;
      this.posArr[o + 3] = this.baseR[i] * (1 + u * 1.45);
      this.metaArr[m] = this.maxAlpha[i] * (1 - u) * Math.min(1, u * 6);
      this.metaArr[m + 1] += 0.12 * dt;
    }
    markRange(this.posAttr, 0, n);
    markRange(this.metaAttr, 0, n);
  }

  clearMarks(): void {
    clearMarks(this.posAttr);
    clearMarks(this.metaAttr);
  }

  reupload(): void {
    markAll(this.posAttr);
    markAll(this.metaAttr);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
