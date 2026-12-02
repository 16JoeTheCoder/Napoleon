// Seeded 240m x 240m active heightfield (+ CPU grid math that the decal vertex shader mirrors exactly).
// Pure TypeScript — every battle (and the 1:400 planning table) is built from this same grid.
import { Rng } from "./rng";
import type { BattleId } from "./types";

export const TERRAIN_SIZE = 240;
export const TERRAIN_N = 121; // samples per side -> 2 m cells
export const TERRAIN_CELL = TERRAIN_SIZE / (TERRAIN_N - 1);
export const H_MIN = -8;
export const H_MAX = 24;

export type Archetype =
  | "RIVER_BRIDGE"
  | "DUNES"
  | "PLATEAU_POND"
  | "CLIFF_CROSSROADS"
  | "RIVER_PLAIN_RIDGE"
  | "BOWL_ROADS"
  | "TWIN_RIDGES"
  | "COASTAL_CLIFF";

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

function fbm(x: number, z: number, seed: number, oct = 4): number {
  let amp = 0.5;
  let f = 1;
  let s = 0;
  for (let i = 0; i < oct; i++) {
    s += (vnoise(x * f, z * f, seed + i * 17) - 0.5) * 2 * amp;
    amp *= 0.5;
    f *= 2;
  }
  return s;
}

export class Heightfield {
  readonly n: number;
  readonly size: number;
  readonly half: number;
  readonly cell: number;
  readonly h: Float32Array;

  constructor(n = TERRAIN_N, size = TERRAIN_SIZE) {
    this.n = n;
    this.size = size;
    this.half = size / 2;
    this.cell = size / (n - 1);
    this.h = new Float32Array(n * n);
  }

  /** Grid math shared with the GLSL decal shader: returns [ix, iz, fx, fz] via out array. */
  gridPos(x: number, z: number, out: Float32Array | number[]): void {
    let gx = (x + this.half) / this.cell;
    let gz = (z + this.half) / this.cell;
    const max = this.n - 1;
    gx = gx < 0 ? 0 : gx > max - 1e-4 ? max - 1e-4 : gx;
    gz = gz < 0 ? 0 : gz > max - 1e-4 ? max - 1e-4 : gz;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    out[0] = ix;
    out[1] = iz;
    out[2] = gx - ix;
    out[3] = gz - iz;
  }

  private tmp = new Float32Array(4);

  heightAt(x: number, z: number): number {
    const t = this.tmp;
    this.gridPos(x, z, t);
    const ix = t[0];
    const iz = t[1];
    const fx = t[2];
    const fz = t[3];
    const n = this.n;
    const h00 = this.h[iz * n + ix];
    const h10 = this.h[iz * n + ix + 1];
    const h01 = this.h[(iz + 1) * n + ix];
    const h11 = this.h[(iz + 1) * n + ix + 1];
    return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
  }

  slopeAt(x: number, z: number): number {
    const e = 1.0;
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return Math.hypot(dx, dz);
  }

  inside(x: number, z: number): boolean {
    return x >= -this.half && x <= this.half && z >= -this.half && z <= this.half;
  }

  /** 16-bit height encoded as RG8 (hi byte = R, lo byte = G) for the decal vertex shader. */
  encodeRG8(): Uint8Array {
    const out = new Uint8Array(this.n * this.n * 2);
    for (let i = 0; i < this.h.length; i++) {
      let v = (this.h[i] - H_MIN) / (H_MAX - H_MIN);
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      const q = Math.round(v * 65535);
      out[i * 2] = q >> 8;
      out[i * 2 + 1] = q & 255;
    }
    return out;
  }

  static decodeRG8(hi: number, lo: number): number {
    return H_MIN + ((hi * 256 + lo) / 65535) * (H_MAX - H_MIN);
  }

  /** CPU mirror of the shader's manual 4-tap texelFetch bilinear over the *quantised* RG8 data. */
  heightFromRG8(rg: Uint8Array, x: number, z: number): number {
    const t = this.tmp;
    this.gridPos(x, z, t);
    const ix = t[0];
    const iz = t[1];
    const fx = t[2];
    const fz = t[3];
    const n = this.n;
    const tap = (a: number, b: number): number => Heightfield.decodeRG8(rg[(b * n + a) * 2], rg[(b * n + a) * 2 + 1]);
    const h00 = tap(ix, iz);
    const h10 = tap(ix + 1, iz);
    const h01 = tap(ix, iz + 1);
    const h11 = tap(ix + 1, iz + 1);
    return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
  }
}

const sstep = (a: number, b: number, x: number): number => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));

export function archetypeFor(b: BattleId, finaleVariant?: string): Archetype {
  switch (b) {
    case "LODI": return "RIVER_BRIDGE";
    case "PYRAMIDS": return "DUNES";
    case "MARENGO": return "TWIN_RIDGES";
    case "AUSTERLITZ": return "PLATEAU_POND";
    case "JENA": return "CLIFF_CROSSROADS";
    case "WAGRAM": return "RIVER_PLAIN_RIDGE";
    case "LEIPZIG": return "BOWL_ROADS";
    case "FINALE": return finaleVariant === "DOVER" ? "COASTAL_CLIFF" : "TWIN_RIDGES";
  }
}

export function generateHeightfield(arch: Archetype, seed: number): Heightfield {
  const hf = new Heightfield();
  const n = hf.n;
  const rng = new Rng(seed);
  const s2 = (rng.next() * 1000) | 0;
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const x = ix * hf.cell - hf.half;
      const z = iz * hf.cell - hf.half;
      const base = fbm(x * 0.03, z * 0.03, s2) * 0.9;
      let h = base;
      switch (arch) {
        case "RIVER_BRIDGE": {
          // river along X at z~0, embankments either side
          const d = Math.abs(z);
          const channel = 3.2 * (1 - sstep(3, 11, d));
          const bank = 1.1 * sstep(8, 14, d) * (1 - sstep(14, 24, d));
          const natural = base * 0.6 - channel + bank;
          // flat stone deck across the channel, blending into the bank crest by d = 15
          const deck = (1 - sstep(2.8, 4.0, Math.abs(x))) * (1 - sstep(11, 15, d));
          h = natural * (1 - deck) + 1.05 * deck;
          break;
        }
        case "DUNES": {
          h = 2.6 * Math.sin(x * 0.045 + 1.3 + fbm(x * 0.01, z * 0.01, s2) * 3) * Math.cos(z * 0.035 - 0.4) + base * 1.1 + 1.4;
          break;
        }
        case "PLATEAU_POND": {
          // Pratzen heights to the north (negative z), frozen south basin
          const plat = 7.5 * sstep(-15, -55, z);
          const basin = -1.6 * (1 - sstep(8, 24, Math.hypot(x, z - 55)));
          h = base * 0.7 + plat + basin;
          break;
        }
        case "CLIFF_CROSSROADS": {
          // sharp plateau lip at z = -30, bisected crossroads on the low side
          const lip = sstep(-26, -33, z);
          const road = -0.9 * Math.exp(-Math.pow(x / 4.5, 2)) * (1 - lip);
          h = base * 0.5 + 9 * lip + road;
          break;
        }
        case "RIVER_PLAIN_RIDGE": {
          const ridge = 4.2 * Math.exp(-Math.pow((z + 62) / 16, 2));
          const river = -2.2 * Math.exp(-Math.pow((x - 20) / 7, 2)) * (1 - sstep(10, 60, Math.abs(z)));
          h = base * 0.35 + ridge + river;
          break;
        }
        case "BOWL_ROADS": {
          const r = Math.hypot(x, z);
          h = base * 0.6 + 0.0012 * r * r;
          break;
        }
        case "TWIN_RIDGES": {
          const r1 = 5.2 * Math.exp(-Math.pow((z + 62) / 15, 2));
          const r2 = 5.2 * Math.exp(-Math.pow((z - 62) / 15, 2));
          const road = -1.3 * Math.exp(-Math.pow(z / 5, 2));
          h = base * 0.5 + r1 + r2 + road;
          break;
        }
        case "COASTAL_CLIFF": {
          const cliff = sstep(-62, -70, z);
          h = base * 0.4 + 11 * cliff - 1.6 * sstep(70, 100, z);
          break;
        }
      }
      // soft edge fade keeps the 240m crop seamless with the horizon ring
      hf.h[iz * n + ix] = h;
    }
  }
  return hf;
}
