// 6 dedicated Gib InstancedMesh pools (512 total slots, contiguous awake prefix [0..awakeCount)
// with swap-with-last settling + markRange partial uploads) + 256-slot Blood Bursts (1 draw call).
import * as THREE from "three";
import { BALANCE } from "../data/balance";
import { EV, type EventRing } from "../sim/events";
import type { Heightfield } from "../sim/terrain";
import { BONE } from "../sim/types";
import { ENV, FACTION_TINT } from "./env";
import { clearMarks, markAll, markRange } from "./markRange";
import { FLAT_FRAG, GIB_VERT } from "./shaders/paletteFlat.glsl";

export const GIB_KIND = {
  ARM: 0,
  LEG: 1,
  HEAD: 2,
  SHAKO: 3,
  MUSKET: 4,
  SPLINTER: 5,
} as const;
export type GibKind = (typeof GIB_KIND)[keyof typeof GIB_KIND];

export const GIB_NAMES = ["Gib_Arm", "Gib_Leg", "Gib_Head", "Gib_Shako", "Gib_Musket", "Gib_Splinter"] as const;
/** 96 + 96 + 64 + 80 + 96 + 80 = 512 total slots across the 6 pools. */
export const GIB_CAPS = [96, 96, 64, 80, 96, 80] as const;

const GRAVITY = 14.5;
const SETTLE_SPEED = 0.1;

/**
 * Pure headless physics & contiguous awake-prefix manager for one gib pool.
 * Invariant: slots `[0 .. awakeCount)` are tumbling; slots `[awakeCount .. usedCount)` are settled.
 * Swapping a newly settled gib with `awakeCount - 1` keeps `[0 .. awakeCount)` strictly contiguous
 * so each frame uploads ONE tight range via `markRange(attr, 0, uploadCount)`.
 */
export class GibPoolSim {
  readonly cap: number;
  awakeCount = 0;
  usedCount = 0;

  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly rx: Float32Array;
  readonly ry: Float32Array;
  readonly rz: Float32Array;
  readonly wx: Float32Array;
  readonly wy: Float32Array;
  readonly wz: Float32Array;
  readonly scale: Float32Array;
  readonly faction: Float32Array;

  private sleepCursor = 0;
  private spawnDirtyEnd = 0;

  constructor(cap: number) {
    this.cap = cap;
    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.pz = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.vz = new Float32Array(cap);
    this.rx = new Float32Array(cap);
    this.ry = new Float32Array(cap);
    this.rz = new Float32Array(cap);
    this.wx = new Float32Array(cap);
    this.wy = new Float32Array(cap);
    this.wz = new Float32Array(cap);
    this.scale = new Float32Array(cap);
    this.faction = new Float32Array(cap);
  }

  clear(): void {
    this.awakeCount = 0;
    this.usedCount = 0;
    this.sleepCursor = 0;
    this.spawnDirtyEnd = 0;
  }

  private copySlot(dst: number, src: number): void {
    this.px[dst] = this.px[src];
    this.py[dst] = this.py[src];
    this.pz[dst] = this.pz[src];
    this.vx[dst] = this.vx[src];
    this.vy[dst] = this.vy[src];
    this.vz[dst] = this.vz[src];
    this.rx[dst] = this.rx[src];
    this.ry[dst] = this.ry[src];
    this.rz[dst] = this.rz[src];
    this.wx[dst] = this.wx[src];
    this.wy[dst] = this.wy[src];
    this.wz[dst] = this.wz[src];
    this.scale[dst] = this.scale[src];
    this.faction[dst] = this.faction[src];
  }

  swapSlots(a: number, b: number): void {
    if (a === b) return;
    let t: number;
    t = this.px[a]; this.px[a] = this.px[b]; this.px[b] = t;
    t = this.py[a]; this.py[a] = this.py[b]; this.py[b] = t;
    t = this.pz[a]; this.pz[a] = this.pz[b]; this.pz[b] = t;
    t = this.vx[a]; this.vx[a] = this.vx[b]; this.vx[b] = t;
    t = this.vy[a]; this.vy[a] = this.vy[b]; this.vy[b] = t;
    t = this.vz[a]; this.vz[a] = this.vz[b]; this.vz[b] = t;
    t = this.rx[a]; this.rx[a] = this.rx[b]; this.rx[b] = t;
    t = this.ry[a]; this.ry[a] = this.ry[b]; this.ry[b] = t;
    t = this.rz[a]; this.rz[a] = this.rz[b]; this.rz[b] = t;
    t = this.wx[a]; this.wx[a] = this.wx[b]; this.wx[b] = t;
    t = this.wy[a]; this.wy[a] = this.wy[b]; this.wy[b] = t;
    t = this.wz[a]; this.wz[a] = this.wz[b]; this.wz[b] = t;
    t = this.scale[a]; this.scale[a] = this.scale[b]; this.scale[b] = t;
    t = this.faction[a]; this.faction[a] = this.faction[b]; this.faction[b] = t;
  }

  /**
   * Spawn a gib into the contiguous awake prefix `[0..awakeCount)`.
   * Relocates at most one sleeping gib if needed so awake slots stay strictly `[0..awakeCount)`.
   */
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, faction: number, spinSeed = 1.3, scale = 1.0): number {
    let idx: number;
    if (this.usedCount < this.cap) {
      if (this.awakeCount < this.usedCount) {
        this.copySlot(this.usedCount, this.awakeCount);
        if (this.usedCount + 1 > this.spawnDirtyEnd) this.spawnDirtyEnd = this.usedCount + 1;
      }
      idx = this.awakeCount;
      this.awakeCount++;
      this.usedCount++;
      if (this.awakeCount > this.spawnDirtyEnd) this.spawnDirtyEnd = this.awakeCount;
    } else if (this.awakeCount < this.cap) {
      const sleepLen = this.cap - this.awakeCount;
      const evict = this.awakeCount + (this.sleepCursor % sleepLen);
      this.sleepCursor = (this.sleepCursor + 1) % Math.max(1, sleepLen);
      if (evict !== this.awakeCount) {
        this.copySlot(evict, this.awakeCount);
        if (evict + 1 > this.spawnDirtyEnd) this.spawnDirtyEnd = evict + 1;
      }
      idx = this.awakeCount;
      this.awakeCount++;
      if (this.awakeCount > this.spawnDirtyEnd) this.spawnDirtyEnd = this.awakeCount;
    } else {
      // every slot is awake: recycle slot 0
      idx = 0;
      if (this.cap > this.spawnDirtyEnd) this.spawnDirtyEnd = this.cap;
    }

    this.px[idx] = x;
    this.py[idx] = y;
    this.pz[idx] = z;
    this.vx[idx] = vx;
    this.vy[idx] = vy;
    this.vz[idx] = vz;
    this.rx[idx] = spinSeed;
    this.ry[idx] = spinSeed * 1.7;
    this.rz[idx] = spinSeed * 0.6;
    this.wx[idx] = Math.sin(spinSeed * 3.1) * 7.5;
    this.wy[idx] = Math.cos(spinSeed * 2.3) * 6.5;
    this.wz[idx] = Math.sin(spinSeed * 1.9 + 1.1) * 7.0;
    this.scale[idx] = scale;
    this.faction[idx] = faction;
    return idx;
  }

  /**
   * Step ONLY `[0..awakeCount)`. Settled gibs (`vel < 0.1` on ground) swap with `awakeCount - 1`.
   * Returns `uploadCount`: the tight `[0 .. uploadCount)` slot count to pass to `markRange()`.
   */
  step(dt: number, heightAt: (x: number, z: number) => number): number {
    const prevAwake = this.awakeCount;
    const dirtyFromSpawn = this.spawnDirtyEnd;
    this.spawnDirtyEnd = 0;
    if (prevAwake === 0) return dirtyFromSpawn;

    let i = 0;
    while (i < this.awakeCount) {
      const ground0 = heightAt(this.px[i], this.pz[i]) + 0.06;
      const wasAirborne = this.py[i] > ground0 + 0.015 || this.vy[i] > 0.1;
      if (wasAirborne) this.vy[i] -= GRAVITY * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      this.rx[i] += this.wx[i] * dt;
      this.ry[i] += this.wy[i] * dt;
      this.rz[i] += this.wz[i] * dt;

      const ground = heightAt(this.px[i], this.pz[i]) + 0.06;
      if (this.py[i] <= ground) {
        this.py[i] = ground;
        if (wasAirborne && this.vy[i] < -0.6) {
          this.vy[i] = -this.vy[i] * 0.32;
          this.vx[i] *= 0.62;
          this.vz[i] *= 0.62;
          this.wx[i] *= 0.55;
          this.wy[i] *= 0.55;
          this.wz[i] *= 0.55;
        } else {
          this.vy[i] = 0;
          const drag = Math.max(0, 1 - 10 * dt);
          this.vx[i] *= drag;
          this.vz[i] *= drag;
          this.wx[i] *= drag;
          this.wy[i] *= drag;
          this.wz[i] *= drag;
        }
        const spd = Math.hypot(this.vx[i], this.vy[i], this.vz[i]);
        if (spd < SETTLE_SPEED) {
          this.vx[i] = this.vy[i] = this.vz[i] = 0;
          this.wx[i] = this.wy[i] = this.wz[i] = 0;
          const last = this.awakeCount - 1;
          this.swapSlots(i, last);
          this.awakeCount--;
          continue;
        }
      }
      i++;
    }
    return Math.max(prevAwake, dirtyFromSpawn);
  }
}

/* ------------------------------------------------------------------ *
 * 6 Dedicated Gib InstancedMesh Pools (6 draw calls)
 * ------------------------------------------------------------------ */

interface PoolSlot {
  sim: GibPoolSim;
  mesh: THREE.InstancedMesh;
  factionAttr: THREE.InstancedBufferAttribute;
  mats: Float32Array;
  factionArr: Float32Array;
}

const _obj = new THREE.Object3D();

export class GibPools {
  readonly group = new THREE.Group();
  readonly material: THREE.ShaderMaterial;
  readonly pools: PoolSlot[] = [];
  private maxPoolTotal = 512;
  private seed = 1;

  constructor(gibs: Record<string, THREE.BufferGeometry>, palette: THREE.Texture) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: GIB_VERT,
      fragmentShader: FLAT_FRAG,
      uniforms: {
        uPalette: { value: palette },
        ...ENV,
        ...FACTION_TINT,
      },
      defines: { TINT: "" },
      side: THREE.FrontSide,
    });

    for (let k = 0; k < GIB_NAMES.length; k++) {
      const name = GIB_NAMES[k];
      const cap = GIB_CAPS[k];
      const baseGeo = gibs[name];
      const geo = baseGeo ? baseGeo.clone() : new THREE.BoxGeometry(0.18, 0.18, 0.4);
      const factionArr = new Float32Array(cap);
      const factionAttr = new THREE.InstancedBufferAttribute(factionArr, 1);
      factionAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute("aFaction", factionAttr);

      const mesh = new THREE.InstancedMesh(geo, this.material, cap);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;

      const mats = mesh.instanceMatrix.array as Float32Array;
      const sim = new GibPoolSim(cap);
      this.pools.push({ sim, mesh, factionAttr, mats, factionArr });
      this.group.add(mesh);
    }
  }

  /** Set tier budget (Low 128 / Med 256 / High 512) without reallocating GPU buffers. */
  setCap(totalCap: number): void {
    this.maxPoolTotal = totalCap;
  }

  get totalAwake(): number {
    let n = 0;
    for (let i = 0; i < this.pools.length; i++) n += this.pools[i].sim.awakeCount;
    return n;
  }

  get totalVisible(): number {
    if (BALANCE.gore.reducedMode) return 0;
    let n = 0;
    for (let i = 0; i < this.pools.length; i++) n += this.pools[i].mesh.count;
    return n;
  }

  private nextSeed(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return (this.seed / 4294967296) * 6.28318;
  }

  spawn(kind: GibKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, faction = 0, scale = 1.0): void {
    const slot = this.pools[kind];
    if (!slot) return;
    slot.sim.spawn(x, y, z, vx, vy, vz, faction, this.nextSeed(), scale);
  }

  /** Drain sim events into the 6 gib pools (SEVER, SHAKO, MUSKET_DROP, PROP_BREAK). */
  consume(ev: EventRing): void {
    if (BALANCE.gore.reducedMode) return;
    for (let i = 0; i < ev.count; i++) {
      const k = ev.kind[i];
      if (k === EV.SEVER) {
        const bone = ev.d[i] | 0;
        const fac = ev.e[i] | 0;
        const ang = ev.f[i];
        const kind: GibKind =
          bone === BONE.HEAD
            ? GIB_KIND.HEAD
            : bone === BONE.L_ARM || bone === BONE.R_ARM
              ? GIB_KIND.ARM
              : bone === BONE.L_LEG || bone === BONE.R_LEG
                ? GIB_KIND.LEG
                : GIB_KIND.MUSKET;
        const spd = 3.2 + (ang % 2.4);
        this.spawn(kind, ev.a[i], ev.b[i], ev.c[i], Math.cos(ang) * spd, 4.2 + (ang % 2.1), Math.sin(ang) * spd, fac);
      } else if (k === EV.SHAKO) {
        const ang = this.nextSeed();
        this.spawn(GIB_KIND.SHAKO, ev.a[i], ev.b[i], ev.c[i], Math.cos(ang) * 2.2, 5.2, Math.sin(ang) * 2.2, ev.d[i] | 0);
      } else if (k === EV.MUSKET_DROP) {
        const ang = this.nextSeed();
        this.spawn(GIB_KIND.MUSKET, ev.a[i], ev.b[i], ev.c[i], Math.cos(ang) * 1.4, 2.1, Math.sin(ang) * 1.4, 0);
      } else if (k === EV.PROP_BREAK) {
        for (let s = 0; s < 5; s++) {
          const ang = this.nextSeed();
          const spd = 3.5 + s * 0.9;
          this.spawn(GIB_KIND.SPLINTER, ev.a[i], ev.b[i] + 0.8, ev.c[i], Math.cos(ang) * spd, 4.5 + s * 0.7, Math.sin(ang) * spd, 0, 0.9 + (s % 3) * 0.25);
        }
      }
    }
  }

  /** Step physics on the awake prefix and mark ONE tight GPU upload range per pool. */
  update(dt: number, hf: Heightfield | null): void {
    const reduced = BALANCE.gore.reducedMode;
    const heightAt = hf ? (x: number, z: number): number => hf.heightAt(x, z) : (): number => 0;
    const scaleFactor = this.maxPoolTotal / 512;

    for (let k = 0; k < this.pools.length; k++) {
      const p = this.pools[k];
      if (reduced) {
        p.mesh.count = 0;
        continue;
      }
      const uploadCount = p.sim.step(dt, heightAt);
      const tierMax = Math.max(8, Math.floor(p.sim.cap * scaleFactor));
      p.mesh.count = Math.min(p.sim.usedCount, tierMax);

      if (uploadCount > 0) {
        const lim = Math.min(uploadCount, p.sim.cap);
        for (let i = 0; i < lim; i++) {
          _obj.position.set(p.sim.px[i], p.sim.py[i], p.sim.pz[i]);
          _obj.rotation.set(p.sim.rx[i], p.sim.ry[i], p.sim.rz[i]);
          const sc = p.sim.scale[i];
          _obj.scale.set(sc, sc, sc);
          _obj.updateMatrix();
          _obj.matrix.toArray(p.mats, i * 16);
          p.factionArr[i] = p.sim.faction[i];
        }
        markRange(p.mesh.instanceMatrix, 0, lim);
        markRange(p.factionAttr, 0, lim);
      }
    }
  }

  /** Clear pending partial update ranges post-render. */
  clearMarks(): void {
    for (let k = 0; k < this.pools.length; k++) {
      clearMarks(this.pools[k].mesh.instanceMatrix);
      clearMarks(this.pools[k].factionAttr);
    }
  }

  reupload(): void {
    for (let k = 0; k < this.pools.length; k++) {
      markAll(this.pools[k].mesh.instanceMatrix);
      markAll(this.pools[k].factionAttr);
    }
  }

  dispose(): void {
    for (const p of this.pools) p.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/* ------------------------------------------------------------------ *
 * 256-Slot Instanced Blood Bursts (1 draw call, crimson -> mud in Reduced)
 * ------------------------------------------------------------------ */

export const BLOOD_BURST_CAP = 256;

const BURST_VERT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vDepth = length(world.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const BURST_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))) * (gl_FrontFacing ? 1.0 : -1.0);
  float diff = 0.55 + 0.45 * max(dot(n, uSunDir), 0.0);
  vec3 lit = uColor * diff;
  float fd = clamp((vDepth - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  lit = mix(lit, uFogColor, fd * fd * (3.0 - 2.0 * fd));
  gl_FragColor = vec4(lit, 1.0);
}
`;

export class BloodBursts {
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.ShaderMaterial;
  activeCount = 0;

  private readonly px = new Float32Array(BLOOD_BURST_CAP);
  private readonly py = new Float32Array(BLOOD_BURST_CAP);
  private readonly pz = new Float32Array(BLOOD_BURST_CAP);
  private readonly vx = new Float32Array(BLOOD_BURST_CAP);
  private readonly vy = new Float32Array(BLOOD_BURST_CAP);
  private readonly vz = new Float32Array(BLOOD_BURST_CAP);
  private readonly life = new Float32Array(BLOOD_BURST_CAP);
  private readonly maxLife = new Float32Array(BLOOD_BURST_CAP);
  private readonly mats: Float32Array;
  private readonly crimson = new THREE.Color(0x7c0e12);
  private readonly mud = new THREE.Color(0x473a2c);
  private seed = 7;

  constructor() {
    const geo = new THREE.TetrahedronGeometry(0.11, 0);
    geo.deleteAttribute("normal");
    this.material = new THREE.ShaderMaterial({
      vertexShader: BURST_VERT,
      fragmentShader: BURST_FRAG,
      uniforms: {
        uColor: { value: this.crimson.clone() },
        uSunDir: ENV.uSunDir,
        uFogColor: ENV.uFogColor,
        uFogNear: ENV.uFogNear,
        uFogFar: ENV.uFogFar,
      },
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, BLOOD_BURST_CAP);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mats = this.mesh.instanceMatrix.array as Float32Array;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  burst(x: number, y: number, z: number, count = 6): void {
    for (let k = 0; k < count; k++) {
      const idx = this.activeCount < BLOOD_BURST_CAP ? this.activeCount++ : Math.floor(this.rand() * BLOOD_BURST_CAP);
      const a = this.rand() * Math.PI * 2;
      const spd = 1.4 + this.rand() * 3.8;
      this.px[idx] = x;
      this.py[idx] = y;
      this.pz[idx] = z;
      this.vx[idx] = Math.cos(a) * spd;
      this.vy[idx] = 1.6 + this.rand() * 3.4;
      this.vz[idx] = Math.sin(a) * spd;
      const ttl = 0.28 + this.rand() * 0.28;
      this.life[idx] = ttl;
      this.maxLife[idx] = ttl;
    }
  }

  consume(ev: EventRing): void {
    for (let i = 0; i < ev.count; i++) {
      if (ev.kind[i] !== EV.HIT) continue;
      const packed = ev.f[i] | 0;
      const bursts = (packed >> 8) & 0xff;
      if (bursts > 0) this.burst(ev.a[i], ev.b[i], ev.c[i], Math.min(10, bursts * 4));
    }
  }

  update(dt: number): void {
    const col = this.material.uniforms.uColor.value as THREE.Color;
    col.copy(BALANCE.gore.reducedMode ? this.mud : this.crimson);

    const prev = this.activeCount;
    let i = 0;
    while (i < this.activeCount) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        const last = this.activeCount - 1;
        this.px[i] = this.px[last];
        this.py[i] = this.py[last];
        this.pz[i] = this.pz[last];
        this.vx[i] = this.vx[last];
        this.vy[i] = this.vy[last];
        this.vz[i] = this.vz[last];
        this.life[i] = this.life[last];
        this.maxLife[i] = this.maxLife[last];
        this.activeCount--;
        continue;
      }
      this.vy[i] -= 13.0 * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;

      const s = Math.max(0.05, this.life[i] / this.maxLife[i]);
      const o = i * 16;
      this.mats[o] = s;
      this.mats[o + 1] = 0;
      this.mats[o + 2] = 0;
      this.mats[o + 3] = 0;
      this.mats[o + 4] = 0;
      this.mats[o + 5] = s;
      this.mats[o + 6] = 0;
      this.mats[o + 7] = 0;
      this.mats[o + 8] = 0;
      this.mats[o + 9] = 0;
      this.mats[o + 10] = s;
      this.mats[o + 11] = 0;
      this.mats[o + 12] = this.px[i];
      this.mats[o + 13] = this.py[i];
      this.mats[o + 14] = this.pz[i];
      this.mats[o + 15] = 1;
      i++;
    }
    this.mesh.count = this.activeCount;
    if (this.activeCount > 0 || prev > 0) {
      markRange(this.mesh.instanceMatrix, 0, this.activeCount);
    }
  }

  clearMarks(): void {
    clearMarks(this.mesh.instanceMatrix);
  }

  reupload(): void {
    markAll(this.mesh.instanceMatrix);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
