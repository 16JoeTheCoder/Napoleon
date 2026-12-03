// Zero-allocation PlayerPossessor: flips `sBrain[slot]` between BRAIN_AI and BRAIN_PLAYER
// without allocating entities. 3-tier fallback: Own Squad -> Nearest Brigade -> Rear Reserve.
// 1.8s Smoke-Swoop + 0.8s epitaph + pre-loaded musket + 2.0s spawn grace + 4.0s Vengeance Surge
// + pinned Corpse Continuity. Pure TypeScript (zero three / DOM / Math.random).
import { BALANCE, type BalanceConfig } from "../data/balance";
import { EV, type EventRing } from "./events";
import type { PlayerState } from "./player";
import type { Rng } from "./rng";
import type { Heightfield } from "./terrain";
import { ANIM, SLOT } from "./types";
import { resetAmmo, type GunState } from "./weapons";
import { BRAIN_AI, BRAIN_PLAYER, S_ALIVE, S_EMPTY, type WorldSoA } from "./worldSoA";

export type BrainType = "AI" | "PLAYER";
export type RespawnTier = "OWN_SQUAD" | "NEAREST_BRIGADE" | "REAR_RESERVE";

export const SWOOP_DURATION_SEC = 1.8;
export const EPITAPH_DURATION_SEC = 0.8;
export const SPAWN_GRACE_SEC = 2.0;
export const VENGEANCE_SURGE_SEC = 4.0;

const FIRST_NAMES = ["Henri", "Jean", "Luc", "Pierre", "Marc", "Antoine", "Etienne", "Gaspard", "Claude", "Louis"] as const;
const LAST_NAMES = ["Moreau", "Laurent", "Lefevre", "Mercier", "Blanc", "Garnier", "Roux", "Faure", "Chevalier", "Dupont"] as const;
const RANKS = ["Pvt.", "Cpl.", "Sgt.", "Fusilier", "Grenadier", "Voltigeur"] as const;

export interface RespawnConstraints {
  /** Optional Marengo constraint: confine hop within `maxHopRadiusM` of `(anchorX, anchorZ)`. */
  maxHopRadiusM?: number;
  anchorX?: number;
  anchorZ?: number;
  /** Optional invulnerability override (e.g. Marengo 15s post-fall invulnerability). */
  spawnGraceSec?: number;
}

export interface HostSelection {
  slot: number;
  tier: RespawnTier;
}

export interface SwoopCameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  swooping: boolean;
}

const tierCode = (t: RespawnTier): number => (t === "OWN_SQUAD" ? 1 : t === "NEAREST_BRIGADE" ? 2 : 3);

function sameSide(a: number, b: number): boolean {
  return (a === 1 ? 1 : 0) === (b === 1 ? 1 : 0);
}

function smoothstep(t: number): number {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * (3 - 2 * u);
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Map SoA byte to canonical BrainType string. */
export function brainTypeOf(w: WorldSoA, slot: number): BrainType {
  return w.sBrain[slot] === BRAIN_PLAYER ? "PLAYER" : "AI";
}

export class PlayerPossessor {
  active = false;
  elapsed = 0;
  readonly swoopDuration = SWOOP_DURATION_SEC;
  readonly epitaphDuration = EPITAPH_DURATION_SEC;

  /** Remaining seconds of the 4.0s Vengeance Surge after completing possession. */
  vengeanceT = 0;
  /** Total respawns completed this battle. */
  respawnCount = 0;

  oldSlot = -1;
  targetSlot = -1;
  lastTier: RespawnTier = "OWN_SQUAD";
  epitaph = "";

  private fromX = 0;
  private fromY = 0;
  private fromZ = 0;
  private fromYaw = 0;
  private fromPitch = 0;
  private faction = 0;
  private constraints: RespawnConstraints = {};
  private readonly hostScratch: HostSelection = { slot: -1, tier: "OWN_SQUAD" };
  private readonly camScratch: SwoopCameraPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, swooping: false };

  get epitaphVisible(): boolean {
    return this.active && this.elapsed < this.epitaphDuration && this.epitaph.length > 0;
  }

  get swoopProgress(): number {
    return this.active ? Math.min(1, this.elapsed / this.swoopDuration) : 0;
  }

  get vengeanceActive(): boolean {
    return this.vengeanceT > 0;
  }

  reset(): void {
    this.active = false;
    this.elapsed = 0;
    this.vengeanceT = 0;
    this.oldSlot = -1;
    this.targetSlot = -1;
    this.epitaph = "";
    this.constraints = {};
  }

  /**
   * 3-Tier zero-allocation host selection:
   *   Tier 1: Own Squad (nearest living friendly AI in same `sSquad`)
   *   Tier 2: Nearest Brigade (nearest living friendly AI in any friendly squad)
   *   Tier 3: Rear Reserve (reuses an empty/evicted SoA slot in the friendly rear)
   */
  selectHost(
    w: WorldSoA,
    oldSlot: number,
    refX: number,
    refZ: number,
    playerFaction: number,
    hf: Heightfield,
    inFrustum: (x: number, z: number) => boolean,
    constraints: RespawnConstraints = {},
    out: HostSelection = this.hostScratch,
  ): HostSelection {
    const oldSquad = oldSlot >= 0 && oldSlot < w.maxSoldiers ? w.sSquad[oldSlot] : -1;
    const maxR = constraints.maxHopRadiusM ?? Infinity;
    const maxR2 = maxR * maxR;
    const ax = constraints.anchorX ?? refX;
    const az = constraints.anchorZ ?? refZ;

    // Tier 1: Own Squad
    if (oldSquad >= 0) {
      let best = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < w.sHigh; i++) {
        if (i === oldSlot || w.sState[i] !== S_ALIVE) continue;
        if (!sameSide(w.sFaction[i], playerFaction)) continue;
        if (w.sSquad[i] !== oldSquad) continue;
        const dxA = w.sPosX[i] - ax;
        const dzA = w.sPosZ[i] - az;
        if (dxA * dxA + dzA * dzA > maxR2) continue;
        const dx = w.sPosX[i] - refX;
        const dz = w.sPosZ[i] - refZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
      if (best >= 0) {
        out.slot = best;
        out.tier = "OWN_SQUAD";
        return out;
      }
    }

    // Tier 2: Nearest Brigade (any living friendly AI)
    {
      let best = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < w.sHigh; i++) {
        if (i === oldSlot || w.sState[i] !== S_ALIVE) continue;
        if (!sameSide(w.sFaction[i], playerFaction)) continue;
        const dxA = w.sPosX[i] - ax;
        const dzA = w.sPosZ[i] - az;
        if (dxA * dxA + dzA * dzA > maxR2) continue;
        const dx = w.sPosX[i] - refX;
        const dz = w.sPosZ[i] - refZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
      if (best >= 0) {
        out.slot = best;
        out.tier = "NEAREST_BRIGADE";
        return out;
      }
    }

    // Tier 3: Rear Reserve (reuse an empty or evicted SoA slot — zero heap allocation)
    let slot = w.allocSoldier();
    if (slot < 0) {
      w.evictCorpse(refX, refZ, inFrustum);
      slot = w.allocSoldier();
    }
    if (slot < 0) {
      // Absolute last resort: force-recycle oldest non-pinned corpse or reuse oldSlot
      for (let i = 0; i < w.sHigh; i++) {
        if (i !== oldSlot && w.sPinned[i] === 0 && w.sState[i] !== S_ALIVE) {
          w.freeSoldier(i);
          slot = w.allocSoldier();
          break;
        }
      }
    }
    if (slot < 0) slot = oldSlot;

    // Position the Rear Reserve inside the friendly rear (or within maxHopRadiusM if constrained)
    let rx: number;
    let rz: number;
    if (Number.isFinite(maxR)) {
      const pull = Math.min(maxR * 0.7, 8);
      rx = Math.max(-(hf.half - 6), Math.min(hf.half - 6, ax));
      rz = Math.max(-(hf.half - 6), Math.min(hf.half - 6, az + (playerFaction === 1 ? pull : -pull)));
    } else {
      rx = Math.max(-(hf.half - 10), Math.min(hf.half - 10, refX * 0.4));
      rz = playerFaction === 1 ? hf.half - 24 : -(hf.half - 24);
    }

    w.resetSoldier(slot);
    w.sState[slot] = S_ALIVE;
    w.sFaction[slot] = playerFaction;
    w.sBrain[slot] = BRAIN_AI;
    w.sPosX[slot] = rx;
    w.sPosZ[slot] = rz;
    w.sPosY[slot] = hf.heightAt(rx, rz);
    w.sYaw[slot] = playerFaction === 1 ? Math.PI : 0;
    w.sAnim[slot] = ANIM.IDLE;
    w.sMorale[slot] = BALANCE.morale.lineStart;
    w.sChambered[slot] = 1;
    w.sReserve[slot] = BALANCE.weapons.musketCartridges;

    out.slot = slot;
    out.tier = "REAR_RESERVE";
    return out;
  }

  /** Begin the 1.8s Smoke-Swoop + 0.8s epitaph after the player falls. */
  beginRespawn(
    w: WorldSoA,
    player: PlayerState,
    playerFaction: number,
    hf: Heightfield,
    rng: Rng,
    inFrustum: (x: number, z: number) => boolean,
    constraints: RespawnConstraints = {},
  ): HostSelection {
    this.oldSlot = player.slot;
    this.faction = playerFaction;
    this.constraints = constraints;

    // Corpse continuity: pin the player's fallen body so it stays in the mud until out of view
    if (this.oldSlot >= 0 && this.oldSlot < w.maxSoldiers) {
      w.sBrain[this.oldSlot] = BRAIN_AI;
      w.sPinned[this.oldSlot] = 1;
    }

    this.fromX = player.x;
    this.fromY = player.eyeY;
    this.fromZ = player.z;
    this.fromYaw = player.yaw;
    this.fromPitch = player.pitch;

    const sel = this.selectHost(w, this.oldSlot, player.x, player.z, playerFaction, hf, inFrustum, constraints);
    this.targetSlot = sel.slot;
    this.lastTier = sel.tier;

    const rank = RANKS[rng.int(0, RANKS.length)];
    const first = FIRST_NAMES[rng.int(0, FIRST_NAMES.length)];
    const last = LAST_NAMES[rng.int(0, LAST_NAMES.length)];
    const age = rng.int(18, 36);
    this.epitaph = `${rank} ${first} ${last}, ${age} — Fallen in the smoke`;

    this.elapsed = 0;
    this.active = true;
    return { slot: sel.slot, tier: sel.tier };
  }

  /**
   * Advance the 1.8s Smoke-Swoop and Vengeance Surge timer.
   * Returns `true` on the exact tick possession completes.
   */
  step(
    dt: number,
    w: WorldSoA,
    player: PlayerState,
    musket: GunState,
    pistol: GunState,
    hf: Heightfield,
    inFrustum: (x: number, z: number) => boolean,
    ev: EventRing,
    B: BalanceConfig = BALANCE,
  ): boolean {
    if (this.vengeanceT > 0) {
      this.vengeanceT = Math.max(0, this.vengeanceT - dt);
    }
    if (!this.active) return false;

    this.elapsed += dt;

    // If our chosen host died mid-swoop, re-select seamlessly via the 3-tier fallback
    if (this.targetSlot < 0 || w.sState[this.targetSlot] !== S_ALIVE) {
      const sel = this.selectHost(w, this.oldSlot, this.fromX, this.fromZ, this.faction, hf, inFrustum, this.constraints);
      this.targetSlot = sel.slot;
      this.lastTier = sel.tier;
    }

    if (this.elapsed < this.swoopDuration) return false;

    this.completePossession(w, player, musket, pistol, ev, B);
    return true;
  }

  private completePossession(
    w: WorldSoA,
    player: PlayerState,
    musket: GunState,
    pistol: GunState,
    ev: EventRing,
    B: BalanceConfig,
  ): void {
    const slot = this.targetSlot;
    this.active = false;
    this.respawnCount++;

    // Zero-allocation takeover: flip sBrain[slot] to BRAIN_PLAYER
    if (this.oldSlot >= 0 && this.oldSlot !== slot && w.sState[this.oldSlot] !== S_EMPTY) {
      w.sBrain[this.oldSlot] = BRAIN_AI;
      w.sPinned[this.oldSlot] = 1;
    }
    w.sBrain[slot] = BRAIN_PLAYER;
    w.sHp[slot] = B.player.hp;
    w.sStagger[slot] = 0;
    w.sMeleePhase[slot] = 0;
    w.sReload[slot] = 0;
    w.sChambered[slot] = 1;
    w.sSpawnGrace[slot] = this.constraints.spawnGraceSec ?? SPAWN_GRACE_SEC;

    player.slot = slot;
    player.dead = false;
    player.hp = B.player.hp;
    player.stamina = B.player.staminaMax;
    player.exhausted = false;
    player.regenDelay = 0;
    player.x = w.sPosX[slot];
    player.y = w.sPosY[slot];
    player.z = w.sPosZ[slot];
    player.eyeY = player.y + B.player.eyeHeightM;
    player.yaw = w.sYaw[slot];
    player.pitch = 0;
    player.velX = 0;
    player.velZ = 0;
    player.speed = 0;
    player.hitStop = 0;
    player.skidT = 0;
    player.vaultT = 0;
    player.wipeT = 0;
    player.trauma = 0;
    player.mount = "ON_FOOT";
    player.horse = -1;
    player.activeSlot = SLOT.FIREARM;

    // Pre-loaded musket ready on arrival
    resetAmmo(musket, B);
    resetAmmo(pistol, B);
    musket.chambered = 1;
    musket.active = false;
    musket.paused = false;

    // 4.0s Vengeance Surge
    this.vengeanceT = VENGEANCE_SURGE_SEC;

    ev.push(EV.PLAYER_SPAWN, slot, tierCode(this.lastTier), player.x, player.y, player.z);
  }

  /** Compute interpolated Smoke-Swoop camera pose while active (or normal eye pose when idle). */
  cameraPose(w: WorldSoA, player: PlayerState, B: BalanceConfig = BALANCE): Readonly<SwoopCameraPose> {
    const out = this.camScratch;
    if (!this.active || this.targetSlot < 0) {
      out.x = player.x;
      out.y = player.eyeY;
      out.z = player.z;
      out.yaw = player.yaw;
      out.pitch = player.pitch;
      out.swooping = false;
      return out;
    }

    const u = smoothstep(this.elapsed / this.swoopDuration);
    const tx = w.sPosX[this.targetSlot];
    const ty = w.sPosY[this.targetSlot] + B.player.eyeHeightM;
    const tz = w.sPosZ[this.targetSlot];
    const tyaw = w.sYaw[this.targetSlot];

    // Parabolic smoke-swoop arc rises +3.6m over the powder smoke, then settles into host eyes
    const arc = Math.sin(u * Math.PI) * 3.6;
    out.x = this.fromX + (tx - this.fromX) * u;
    out.y = this.fromY + (ty - this.fromY) * u + arc;
    out.z = this.fromZ + (tz - this.fromZ) * u;
    out.yaw = lerpAngle(this.fromYaw, tyaw, u);
    // Tilt slightly downward at apex to keep the fallen body and advancing line in frame
    out.pitch = this.fromPitch * (1 - u) - Math.sin(u * Math.PI) * 0.28;
    out.swooping = true;
    return out;
  }
}
