// Morale states, regimental flag tilt, the Fallen Eagle aura and morale shocks.
// (The full "THE MARSHAL IS DEAD!" rumor contagion wave lands in Slice 4.)
import { BALANCE, type BalanceConfig } from "../data/balance";
import { EV, type EventRing } from "./events";
import type { MoraleState } from "./types";
import { S_ALIVE, type WorldSoA } from "./worldSoA";

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** `STEADY` 55-100 | `WAVERING` 25-54 | `ROUTING` <25. */
export function moraleState(morale: number, B: BalanceConfig = BALANCE): MoraleState {
  if (morale >= B.morale.waveringAt) return "STEADY";
  if (morale >= B.morale.routAt) return "WAVERING";
  return "ROUTING";
}

/** Regimental flag tilt read across the field: `0 / 35 / 70` degrees. */
export function flagTiltDeg(state: MoraleState): number {
  switch (state) {
    case "STEADY":
      return 0;
    case "WAVERING":
      return 35;
    default:
      return 70;
  }
}

/** `WAVERING` costs +25% reload time; `ROUTING` costs +40%. */
export function reloadTimeMult(morale: number, B: BalanceConfig = BALANCE): number {
  const s = moraleState(morale, B);
  if (s === "WAVERING") return B.reload.waveringTimeMult;
  if (s === "ROUTING") return B.reload.waveringTimeMult * 1.6;
  return 1;
}

/** Instant morale shock over a radius (volley sync, officer down, rumor wave). */
export function shockMorale(w: WorldSoA, faction: number, x: number, z: number, radius: number, amount: number, ev: EventRing | null = null, B: BalanceConfig = BALANCE): number {
  const r2 = radius * radius;
  const scale = B.morale.shockScale;
  let hit = 0;
  for (let i = 0; i < w.sHigh; i++) {
    if (w.sState[i] !== S_ALIVE) continue;
    if (w.sFaction[i] !== faction) continue;
    const dx = w.sPosX[i] - x;
    const dz = w.sPosZ[i] - z;
    const d2 = dx * dx + dz * dz;
    if (d2 > r2) continue;
    const falloff = 1 - 0.45 * Math.sqrt(d2) / Math.max(1, radius);
    w.sMorale[i] = clamp(w.sMorale[i] + amount * scale * falloff, 0, 140);
    hit++;
  }
  if (hit > 0 && ev) ev.push(EV.MORALE_SHOCK, x, 0, z, amount);
  return hit;
}

/**
 * Fallen Eagle (Held): the eagle carrier radiates `+12` morale/sec to friendlies inside
 * `18m` and marks itself with `2.5x` enemy aggro. Zero allocation, single pass.
 */
export function stepEagleAura(w: WorldSoA, dt: number, B: BalanceConfig = BALANCE): void {
  // reset aggro each tick so dropping the eagle immediately removes the draw
  for (let i = 0; i < w.sHigh; i++) {
    if (w.sAggro[i] !== 1) w.sAggro[i] = 1;
  }
  for (let c = 0; c < w.sHigh; c++) {
    if (w.sState[c] !== S_ALIVE || w.sEagle[c] !== 1) continue;
    const r = B.morale.eagleRadiusM;
    const r2 = r * r;
    const cx = w.sPosX[c];
    const cz = w.sPosZ[c];
    const fac = w.sFaction[c];
    for (let i = 0; i < w.sHigh; i++) {
      if (w.sState[i] !== S_ALIVE) continue;
      const dx = w.sPosX[i] - cx;
      const dz = w.sPosZ[i] - cz;
      if (dx * dx + dz * dz > r2) continue;
      if (w.sFaction[i] === fac) {
        w.sMorale[i] = clamp(w.sMorale[i] + B.morale.eagleMoralePerSec * dt, 0, 140);
      }
    }
    w.sAggro[c] = B.morale.eagleAggroMult;
  }
}

/**
 * Per-tick morale integration: routing soldiers break toward the rear, wavering soldiers
 * bleed a little morale, steady soldiers recover toward their starting value.
 */
export function stepMorale(w: WorldSoA, dt: number, B: BalanceConfig = BALANCE, ev: EventRing | null = null): void {
  for (let i = 0; i < w.sHigh; i++) {
    if (w.sState[i] !== S_ALIVE) continue;
    const m = w.sMorale[i];
    const s = moraleState(m, B);
    if (s === "ROUTING") {
      w.sRoutT[i] += dt;
      // break toward the rear: run away from the enemy line
      const back = w.sYaw[i] + Math.PI;
      const speed = B.player.walkMps * 1.35;
      w.sVelX[i] = Math.sin(back) * speed;
      w.sVelZ[i] = Math.cos(back) * speed;
      if (w.sRoutT[i] > 0.4 && ev) {
        w.sRoutT[i] = 0;
        ev.push(EV.ROUT, w.sPosX[i], w.sPosY[i], w.sPosZ[i], w.sSquad[i]);
      }
    } else if (s === "WAVERING") {
      w.sMorale[i] = clamp(m - 0.35 * dt, 0, 140);
    } else if (m < B.morale.lineStart) {
      w.sMorale[i] = clamp(m + 0.9 * dt, 0, 140);
    }
  }
}

/** Average morale of a faction (paper map + win/lose triggers read this). */
export function factionMorale(w: WorldSoA, faction: number): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < w.sHigh; i++) {
    if (w.sState[i] !== S_ALIVE) continue;
    if (w.sFaction[i] !== faction) continue;
    sum += w.sMorale[i];
    n++;
  }
  return n === 0 ? 0 : sum / n;
}
