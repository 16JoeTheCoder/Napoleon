// Shared 32x32 cellular smoke-density grid + one global wind vector.
// Drives powder-fog drift, ballistic line-of-sight blocking and AI blindness only —
// it never performs CPU occlusion culling. Pure TypeScript (no three / DOM / Math.random).
import { BALANCE } from "../data/balance";
import { Rng } from "./rng";
import { TERRAIN_SIZE } from "./terrain";

export const SMOKE_N = 32;
/** Cell centre indexing: `gx = (x + half) / cell - 0.5` maps a cell centre onto an integer. */
export const SMOKE_CELL = TERRAIN_SIZE / SMOKE_N;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export class SmokeGrid {
  readonly n = SMOKE_N;
  readonly cell = SMOKE_CELL;
  readonly half = TERRAIN_SIZE / 2;
  /** live density field, 0..~3 (clamped on write) */
  readonly d = new Float32Array(SMOKE_N * SMOKE_N);
  private readonly scratch = new Float32Array(SMOKE_N * SMOKE_N);
  windX = 0.9;
  windZ = 0.35;
  private windAngle = Math.atan2(0.35, 0.9);
  private windSpeed = Math.hypot(0.9, 0.35);
  private rng: Rng;

  constructor(seed = 0x51ce7e5) {
    this.rng = new Rng(seed >>> 0);
  }

  reset(seed?: number): void {
    this.d.fill(0);
    this.scratch.fill(0);
    if (seed !== undefined) this.rng = new Rng(seed >>> 0);
  }

  /** Pin the wind vector (battle weather preset, and deterministic tests). */
  setWind(x: number, z: number): void {
    const s = Math.hypot(x, z);
    if (s < 1e-4) {
      this.windSpeed = 0;
      this.windX = this.windZ = 0;
      return;
    }
    this.windAngle = Math.atan2(z, x);
    this.windSpeed = clamp(s, 0.45, 2.6);
    this.windX = Math.cos(this.windAngle) * this.windSpeed;
    this.windZ = Math.sin(this.windAngle) * this.windSpeed;
  }

  /** World XZ -> continuous grid coords (cell centres land on integers). */
  gridX(x: number): number {
    return clamp((x + this.half) / this.cell - 0.5, 0, SMOKE_N - 1);
  }
  gridZ(z: number): number {
    return clamp((z + this.half) / this.cell - 0.5, 0, SMOKE_N - 1);
  }

  /** Bilinear density sample. Returns 0 outside the 240m crop. */
  densityAt(x: number, z: number): number {
    if (x < -this.half || x > this.half || z < -this.half || z > this.half) return 0;
    const gx = this.gridX(x);
    const gz = this.gridZ(z);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const ix1 = ix < SMOKE_N - 1 ? ix + 1 : ix;
    const iz1 = iz < SMOKE_N - 1 ? iz + 1 : iz;
    const n = SMOKE_N;
    const d00 = this.d[iz * n + ix];
    const d10 = this.d[iz * n + ix1];
    const d01 = this.d[iz1 * n + ix];
    const d11 = this.d[iz1 * n + ix1];
    return d00 * (1 - fx) * (1 - fz) + d10 * fx * (1 - fz) + d01 * (1 - fx) * fz + d11 * fx * fz;
  }

  /**
   * Deposit a muzzle/impact puff. `radius` is metres; density falls off quadratically.
   * The footprint is never smaller than one cell (7.5m), otherwise a puff could land
   * entirely between cell centres and vanish.
   */
  add(x: number, z: number, amount: number, radius = 7.5): void {
    if (amount <= 0) return;
    const r = Math.max(this.cell, radius);
    const gx0 = this.gridX(x - r);
    const gx1 = this.gridX(x + r);
    const gz0 = this.gridZ(z - r);
    const gz1 = this.gridZ(z + r);
    const n = SMOKE_N;
    for (let iz = Math.floor(gz0); iz <= Math.ceil(gz1); iz++) {
      if (iz < 0 || iz >= n) continue;
      const cz = iz * this.cell - this.half + this.cell * 0.5;
      for (let ix = Math.floor(gx0); ix <= Math.ceil(gx1); ix++) {
        if (ix < 0 || ix >= n) continue;
        const cx = ix * this.cell - this.half + this.cell * 0.5;
        const q = Math.hypot(cx - x, cz - z) / r;
        if (q >= 1) continue;
        const k = ix + iz * n;
        this.d[k] = Math.min(3, this.d[k] + amount * (1 - q * q));
      }
    }
  }

  /** Does this cell's powder fog fully block aimed fire? */
  blocksLosAt(x: number, z: number): boolean {
    return this.densityAt(x, z) >= BALANCE.smoke.losBlockDensity;
  }

  /**
   * Segment opacity 0..1 (1 = fully blinded). Sampled every half cell so a 7.5m cell
   * can never be tunnelled through. Used by the volley cone + AI target acquisition.
   */
  segmentOpacity(x0: number, z0: number, x1: number, z1: number): number {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    if (dist < 1e-4) return this.densityAt(x0, z0) >= BALANCE.smoke.losBlockDensity ? 1 : 0;
    const steps = Math.max(1, Math.ceil(dist / (this.cell * 0.5)));
    let worst = 0;
    let sum = 0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const v = this.densityAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
      sum += v;
      if (v > worst) worst = v;
    }
    const mean = sum / steps;
    const blind = mean >= BALANCE.smoke.losBlockDensity || worst >= BALANCE.smoke.losBlockDensity * 1.25;
    return blind ? clamp(Math.max(mean, worst) / 1.5, 0, 1) : clamp(mean / 1.5, 0, 1);
  }

  /** Total deposited density (tests + the F9 smoke readout). */
  total(): number {
    let s = 0;
    for (let i = 0; i < this.d.length; i++) s += this.d[i];
    return s;
  }

  awakeCells(): number {
    let n = 0;
    for (let i = 0; i < this.d.length; i++) if (this.d[i] > 0.01) n++;
    return n;
  }

  /**
   * Semi-Lagrangian wind advection + exponential decay + a light 4-neighbour diffuse
   * so puffs bloom instead of crawling. Deterministic: wind jitter comes from the seeded Rng.
   */
  step(dt: number): void {
    if (dt <= 0) return;
    // slow wind wander (never Math.random)
    this.windAngle += this.rng.gauss() * 0.09 * dt;
    this.windSpeed = clamp(this.windSpeed + this.rng.gauss() * 0.05 * dt, 0.45, 2.6);
    this.windX = Math.cos(this.windAngle) * this.windSpeed;
    this.windZ = Math.sin(this.windAngle) * this.windSpeed;

    const n = SMOKE_N;
    const backX = (this.windX * dt) / this.cell;
    const backZ = (this.windZ * dt) / this.cell;
    const src = this.d;
    const dst = this.scratch;
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const gx = clamp(ix - backX, 0, n - 1);
        const gz = clamp(iz - backZ, 0, n - 1);
        const ax = Math.floor(gx);
        const az = Math.floor(gz);
        const fx = gx - ax;
        const fz = gz - az;
        const ax1 = ax < n - 1 ? ax + 1 : ax;
        const az1 = az < n - 1 ? az + 1 : az;
        const a = src[az * n + ax] * (1 - fx) * (1 - fz) + src[az * n + ax1] * fx * (1 - fz);
        const b = src[az1 * n + ax] * (1 - fx) * fz + src[az1 * n + ax1] * fx * fz;
        dst[iz * n + ix] = a + b;
      }
    }
    // decay + diffuse back into the live field
    const decay = Math.exp(-BALANCE.smoke.decayRate * dt);
    const diffuse = clamp(2.2 * dt, 0, 0.25);
    for (let iz = 0; iz < n; iz++) {
      for (let ix = 0; ix < n; ix++) {
        const k = iz * n + ix;
        const c = dst[k];
        const l = dst[iz * n + (ix > 0 ? ix - 1 : ix)];
        const r = dst[iz * n + (ix < n - 1 ? ix + 1 : ix)];
        const u = dst[(iz > 0 ? iz - 1 : iz) * n + ix];
        const d2 = dst[(iz < n - 1 ? iz + 1 : iz) * n + ix];
        const spread = c + ((l + r + u + d2) * 0.25 - c) * diffuse;
        const v = spread * decay;
        src[k] = v < 0.002 ? 0 : v;
      }
    }
  }
}
