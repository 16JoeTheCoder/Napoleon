// Morale contagion, "THE MARSHAL IS DEAD!" 40m / 18m/s rumor wave (-15 instant morale),
// Active Aide-de-Camp hat-rally clutch (12s base / 15s with Massena's Watch -> +20 restore),
// GUARDIAN_ASSIST (<30% HP within 35m of a living Core Marshal -> +25% intercept sprint),
// and 1-time contextual micro-whisper tracking (`seenHints[]`). Pure TypeScript.
import { BALANCE, type BalanceConfig } from "../data/balance";
import { EV, type EventRing } from "./events";
import { HINT_COUNT, SOLDIER_SLOTS } from "./types";
import { S_ALIVE, type WorldSoA } from "./worldSoA";

// Re-export all Slice 2 base morale primitives so consumers have one canonical module
export { factionMorale, flagTiltDeg, moraleState, reloadTimeMult, shockMorale, stepEagleAura, stepMorale } from "./morale";

export const WHISPER_DURATION_SEC = 3.5;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const sameSide = (a: number, b: number): boolean => (a === 1 ? 1 : 0) === (b === 1 ? 1 : 0);

export interface RumorWaveState {
  active: boolean;
  rallied: boolean;
  marshalIdx: number;
  faction: number;
  originX: number;
  originZ: number;
  radius: number;
  maxRadius: number;
  speed: number;
  rallyT: number;
  rallyDuration: number;
  affectedCount: number;
}

export class MoraleContagion {
  readonly wave: RumorWaveState = {
    active: false,
    rallied: false,
    marshalIdx: -1,
    faction: 0,
    originX: 0,
    originZ: 0,
    radius: 0,
    maxRadius: BALANCE.morale.rumorRadiusM,
    speed: BALANCE.morale.rumorSpeedMps,
    rallyT: 0,
    rallyDuration: BALANCE.morale.rallyWindowSec,
    affectedCount: 0,
  };

  /** Pre-allocated visited mask so each soldier is hit by the rumor wave at most once. */
  private readonly visited = new Uint8Array(SOLDIER_SLOTS);

  /** Active GUARDIAN_ASSIST marshal slot (-1 if none currently sprinting to save player). */
  guardianSlot = -1;

  get rallyActive(): boolean {
    return this.wave.active && this.wave.rallyT > 0;
  }

  reset(): void {
    this.wave.active = false;
    this.wave.rallied = false;
    this.wave.marshalIdx = -1;
    this.wave.radius = 0;
    this.wave.rallyT = 0;
    this.wave.affectedCount = 0;
    this.visited.fill(0);
    this.guardianSlot = -1;
  }

  /**
   * Trigger `"THE MARSHAL IS DEAD!"` rumor contagion at `(x, z)`.
   * Expands outward at `18 m/s` up to `40m`, dealing `-15` instant morale to every friendly crossed.
   * Opens Aide-de-Camp hat-rally clutch: `12s` base or `15s` with Massena's Iron Pocket Watch.
   */
  triggerMarshalDown(
    x: number,
    z: number,
    marshalIdx: number,
    faction: number,
    hasMassenaWatch = false,
    ev: EventRing | null = null,
    B: BalanceConfig = BALANCE,
  ): void {
    const w = this.wave;
    w.active = true;
    w.rallied = false;
    w.marshalIdx = marshalIdx;
    w.faction = faction;
    w.originX = x;
    w.originZ = z;
    w.radius = 0;
    w.maxRadius = B.morale.rumorRadiusM;
    w.speed = B.morale.rumorSpeedMps;
    w.rallyDuration = hasMassenaWatch ? B.morale.rallyWindowMassenaSec : B.morale.rallyWindowSec;
    w.rallyT = w.rallyDuration;
    w.affectedCount = 0;
    this.visited.fill(0);

    if (ev) {
      ev.push(EV.MARSHAL_DOWN, marshalIdx, x, z, w.rallyDuration);
    }
  }

  /**
   * Advance the rumor wavefront and evaluate `GUARDIAN_ASSIST`.
   * Zero heap allocations.
   */
  step(dt: number, world: WorldSoA, playerSlot: number, ev: EventRing | null = null, B: BalanceConfig = BALANCE): void {
    this.stepRumorWave(dt, world, ev, B);
    this.stepGuardianAssist(world, playerSlot, B);
  }

  private stepRumorWave(dt: number, world: WorldSoA, ev: EventRing | null, B: BalanceConfig): void {
    const w = this.wave;
    if (!w.active) return;

    if (w.radius < w.maxRadius) {
      w.radius = Math.min(w.maxRadius, w.radius + w.speed * dt);
      const r2 = w.radius * w.radius;
      const hit = B.morale.rumorHit * B.morale.shockScale;
      for (let i = 0; i < world.sHigh; i++) {
        if (this.visited[i] !== 0) continue;
        if (world.sState[i] !== S_ALIVE) continue;
        if (!sameSide(world.sFaction[i], w.faction)) continue;
        const dx = world.sPosX[i] - w.originX;
        const dz = world.sPosZ[i] - w.originZ;
        if (dx * dx + dz * dz <= r2) {
          this.visited[i] = 1;
          world.sMorale[i] = clamp(world.sMorale[i] + hit, 0, 140);
          w.affectedCount++;
        }
      }
    }

    if (w.rallyT > 0) {
      w.rallyT = Math.max(0, w.rallyT - dt);
    }
    if (w.rallyT <= 0 && w.radius >= w.maxRadius) {
      w.active = false;
      if (ev) ev.push(EV.MORALE_SHOCK, w.originX, 0, w.originZ, B.morale.rumorHit);
    }
  }

  /**
   * Active Aide-de-Camp hat-rally clutch: if invoked while `rallyT > 0`, stops the rumor wave
   * immediately and restores `+20` morale to friendlies within the contagion radius (`40m`).
   * Returns count of rallied soldiers (0 if no rally window was open).
   */
  tryRallyClutch(world: WorldSoA, px: number, pz: number, ev: EventRing | null = null, B: BalanceConfig = BALANCE): number {
    const w = this.wave;
    if (!w.active || w.rallyT <= 0) return 0;

    w.active = false;
    w.rallied = true;
    w.rallyT = 0;

    const r = w.maxRadius;
    const r2 = r * r;
    const restore = B.morale.rallyRestore;
    let count = 0;
    for (let i = 0; i < world.sHigh; i++) {
      if (world.sState[i] !== S_ALIVE) continue;
      if (!sameSide(world.sFaction[i], w.faction)) continue;
      const dxO = world.sPosX[i] - w.originX;
      const dzO = world.sPosZ[i] - w.originZ;
      const dxP = world.sPosX[i] - px;
      const dzP = world.sPosZ[i] - pz;
      if (dxO * dxO + dzO * dzO <= r2 || dxP * dxP + dzP * dzP <= r2) {
        world.sMorale[i] = clamp(world.sMorale[i] + restore, 0, 140);
        count++;
      }
    }
    if (ev) ev.push(EV.RALLY, px, 0, pz, count);
    return count;
  }

  /**
   * `GUARDIAN_ASSIST`: triggers at player HP `<30%` within `35m` of a living Core Marshal
   * (`sMarshal[i] >= 0`, same faction). Grants `+25%` intercept sprint toward the player.
   */
  private stepGuardianAssist(world: WorldSoA, playerSlot: number, B: BalanceConfig): void {
    this.guardianSlot = -1;
    if (playerSlot < 0 || world.sState[playerSlot] !== S_ALIVE) return;
    if (world.sHp[playerSlot] / Math.max(1, B.player.hp) >= B.morale.guardianHpFrac) return;

    const px = world.sPosX[playerSlot];
    const pz = world.sPosZ[playerSlot];
    const pFac = world.sFaction[playerSlot];
    const maxR2 = B.morale.guardianRangeM * B.morale.guardianRangeM;

    let best = -1;
    let bestD2 = maxR2;
    for (let i = 0; i < world.sHigh; i++) {
      if (i === playerSlot || world.sState[i] !== S_ALIVE) continue;
      if (world.sMarshal[i] < 0) continue; // only Core Besties (cold replacements have sMarshal = -1)
      if (!sameSide(world.sFaction[i], pFac)) continue;
      const dx = world.sPosX[i] - px;
      const dz = world.sPosZ[i] - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = i;
      }
    }

    if (best < 0) return;
    this.guardianSlot = best;

    const dx = px - world.sPosX[best];
    const dz = pz - world.sPosZ[best];
    const dist = Math.hypot(dx, dz);
    if (dist > 2.2) {
      // +25% intercept sprint speed
      const spd = B.player.sprintMps * 1.25;
      world.sVelX[best] = (dx / dist) * spd;
      world.sVelZ[best] = (dz / dist) * spd;
      world.sYaw[best] = Math.atan2(dx, dz);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Contextual 1-Time Micro-Whispers (`3.5s`, persisted in `seenHints[]`)
 * ------------------------------------------------------------------ */

export class WhisperTracker {
  readonly seen = new Uint8Array(HINT_COUNT);
  readonly durationSec = WHISPER_DURATION_SEC;

  /** Trigger hint `id` at most once. Returns true if emitted, false if already seen. */
  trigger(id: number, ev: EventRing | null = null): boolean {
    if (id < 0 || id >= HINT_COUNT) return false;
    if (this.seen[id] !== 0) return false;
    this.seen[id] = 1;
    if (ev) ev.push(EV.WHISPER, id);
    return true;
  }

  hasSeen(id: number): boolean {
    return id >= 0 && id < HINT_COUNT && this.seen[id] !== 0;
  }

  exportArray(): number[] {
    const out: number[] = [];
    for (let i = 0; i < HINT_COUNT; i++) if (this.seen[i]) out.push(i);
    return out;
  }

  importArray(ids: readonly number[]): void {
    this.seen.fill(0);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (id >= 0 && id < HINT_COUNT) this.seen[id] = 1;
    }
  }
}
