// 60Hz close-melee micro-sim: bayonet thrust, sabre slash, Snap-Parry with a 60ms
// pre-input buffer, entity-local hit-stop and gallop-momentum cleaves. Pure TypeScript.
import { BALANCE, type BalanceConfig } from "../data/balance";
import { EV, type EventRing } from "./events";
import type { Rng } from "./rng";
import { GoreBudget, applyDamage } from "./ballistics";
import { BONE, MELEE_KIND, MELEE_PHASE, ZONE, type MeleeKind } from "./types";
import { S_ALIVE, type WorldSoA } from "./worldSoA";

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const DEG = Math.PI / 180;
/** Strike arc half-angle: a thrust is tighter than a slash. */
const BAYONET_ARC = 26 * DEG;
const SABRE_ARC = 52 * DEG;

export interface MeleeFx {
  /** camera trauma accrued this tick, folded into the player by stepSim */
  trauma: number;
}

export function isMounted(w: WorldSoA, i: number): boolean {
  const h = w.sHorse[i];
  return h >= 0 && w.hState[h] === 1;
}

/**
 * Remaining entity-local hit-stop in seconds. The SoA stores a stop NEGATIVE on the
 * substep it was dealt (see `stepMeleeUnit`), so read it through this helper.
 */
export function hitStopRemaining(w: WorldSoA, i: number): number {
  const v = w.sHitStop[i];
  return v < 0 ? -v : v;
}

export function mountSpeed(w: WorldSoA, i: number): number {
  const h = w.sHorse[i];
  return h >= 0 ? w.hSpeed[h] : 0;
}

export function reachFor(kind: MeleeKind, mounted: boolean, B: BalanceConfig = BALANCE): number {
  if (kind === MELEE_KIND.SABRE) return mounted ? B.melee.sabreMountedReachM : B.melee.sabreReachM;
  return B.melee.bayonetReachM;
}

export function windupFor(kind: MeleeKind, B: BalanceConfig = BALANCE): number {
  return kind === MELEE_KIND.SABRE ? B.melee.sabreWindupSec : B.melee.bayonetWindupSec;
}
export function activeFor(kind: MeleeKind, B: BalanceConfig = BALANCE): number {
  return kind === MELEE_KIND.SABRE ? B.melee.sabreActiveSec : B.melee.bayonetActiveSec;
}
export function recoveryFor(kind: MeleeKind, B: BalanceConfig = BALANCE): number {
  return kind === MELEE_KIND.SABRE ? B.melee.sabreRecoverySec : B.melee.bayonetRecoverySec;
}
export function damageFor(kind: MeleeKind, B: BalanceConfig = BALANCE): number {
  return kind === MELEE_KIND.SABRE ? B.melee.sabreDmg : B.melee.bayonetDmg;
}

/** `1.0 + clamp(dot(horseVel, swingDir) / 11.5, 0, 1) * 0.85` — max 1.85x = a 157 dmg cleave. */
export function gallopMomentum(vx: number, vz: number, dirX: number, dirZ: number, B: BalanceConfig = BALANCE): number {
  const along = vx * dirX + vz * dirZ;
  const q = clamp(along / B.melee.gallopRefMps, 0, 1);
  return 1 + q * (B.melee.gallopMaxMult - 1);
}

/** Begin a swing. Refuses while staggering, hit-stopped, mid-swing or on melee cooldown. */
export function startMelee(w: WorldSoA, i: number, kind: MeleeKind, ev: EventRing): boolean {
  if (w.sState[i] !== S_ALIVE) return false;
  if (w.sStagger[i] > 0 || w.sHitStop[i] !== 0 || w.sMeleeCd[i] > 0) return false;
  if (w.sMeleePhase[i] !== MELEE_PHASE.IDLE) return false;
  // a bayonet thrust needs the musket arm; a sabre needs a sword arm
  if ((w.sLimb[i] & (1 << BONE.R_ARM)) === 0) return false;
  w.sMeleeKind[i] = kind;
  w.sMeleePhase[i] = MELEE_PHASE.WINDUP;
  w.sMeleeT[i] = 0;
  w.sMeleeHit[i] = 0;
  w.sAnim[i] = 3; // Bayonet clip
  w.sPhase[i] = 0;
  ev.push(EV.STAB, w.sPosX[i], w.sPosY[i] + 1.2, w.sPosZ[i], i);
  return true;
}

/**
 * Raise the Snap-Parry. When the defender can act right now this opens the `200ms` window
 * immediately. When they cannot (hit-stop, stagger, or mid-swing) the press is held in the
 * `60ms` PRE-INPUT buffer and fires the instant they recover — that buffer is what makes a
 * reacted-to windup parryable instead of a coin toss on frame timing.
 */
export function requestParry(w: WorldSoA, i: number, B: BalanceConfig = BALANCE, bonusMs = 0): void {
  if (w.sState[i] !== S_ALIVE) return;
  const canAct = w.sHitStop[i] <= 0 && w.sStagger[i] <= 0 && w.sMeleePhase[i] !== MELEE_PHASE.ACTIVE;
  if (canAct) {
    w.sParry[i] = (B.melee.parryWindowMs + bonusMs) / 1000;
    w.sParryBuf[i] = 0;
    // parrying cancels whatever swing was in flight
    w.sMeleePhase[i] = MELEE_PHASE.IDLE;
    w.sMeleeT[i] = 0;
  } else {
    w.sParryBuf[i] = B.melee.parryBufferMs / 1000;
  }
}

function parryActive(w: WorldSoA, i: number): boolean {
  return w.sParry[i] > 0;
}

function cancelSwing(w: WorldSoA, i: number): void {
  if (w.sMeleePhase[i] !== MELEE_PHASE.IDLE) {
    w.sMeleePhase[i] = MELEE_PHASE.IDLE;
    w.sMeleeT[i] = 0;
    w.sMeleeHit[i] = 0;
  }
}

/** Nearest live enemy inside reach and the swing arc; -1 when the blow whiffs. */
export function findStrikeTarget(w: WorldSoA, i: number, reach: number, arc: number): number {
  const fx = Math.sin(w.sYaw[i]);
  const fz = Math.cos(w.sYaw[i]);
  const fac = w.sFaction[i];
  let best = -1;
  let bestD = reach * reach;
  for (let k = 0; k < w.sHigh; k++) {
    if (k === i || w.sState[k] !== S_ALIVE) continue;
    if (w.sFaction[k] === fac) continue;
    if (w.sSpawnGrace[k] > 0) continue;
    const dx = w.sPosX[k] - w.sPosX[i];
    const dz = w.sPosZ[k] - w.sPosZ[i];
    const d2 = dx * dx + dz * dz;
    if (d2 > bestD) continue;
    const d = Math.sqrt(d2);
    if (d > 0.001) {
      const dot = (dx / d) * fx + (dz / d) * fz;
      if (dot < Math.cos(arc)) continue;
    }
    bestD = d2;
    best = k;
  }
  return best;
}

/** Rider hits the dirt: 1.0s unhorsed dirt-skid, horse bolts riderless. */
export function unhorse(w: WorldSoA, rider: number, ev: EventRing, skidSec: number): void {
  const h = w.sHorse[rider];
  w.sHorse[rider] = -1;
  w.sStagger[rider] = Math.max(w.sStagger[rider], skidSec);
  w.sAnim[rider] = 4; // Fall
  w.sPhase[rider] = 0;
  if (h >= 0) {
    w.hRider[h] = -1;
    w.hBolt[h] = 1;
    w.hThrottle[h] = 1;
    w.hPosX[h] = w.sPosX[rider];
    w.hPosZ[h] = w.sPosZ[rider];
  }
  ev.push(EV.UNHORSE, rider);
}

/**
 * Advance one soldier's melee state machine and resolve the strike exactly once per swing.
 * Called at a fixed 60Hz for every unit inside `BALANCE.melee.microSimRangeM` of the player.
 */
export function stepMeleeUnit(
  w: WorldSoA,
  i: number,
  dt: number,
  ev: EventRing,
  rng: Rng,
  budget: GoreBudget,
  fx: MeleeFx,
  playerSlot: number,
  B: BalanceConfig = BALANCE,
  playerParryBonusMs = 0,
  playerSeverBonusPct = 0,
): void {
  // entity-local timers always tick down
  if (w.sParry[i] > 0) w.sParry[i] = Math.max(0, w.sParry[i] - dt);
  if (w.sStagger[i] > 0) w.sStagger[i] = Math.max(0, w.sStagger[i] - dt);
  if (w.sMeleeCd[i] > 0) w.sMeleeCd[i] = Math.max(0, w.sMeleeCd[i] - dt);
  if (w.sFireCd[i] > 0) w.sFireCd[i] = Math.max(0, w.sFireCd[i] - dt);

  // sHitStop is stored NEGATIVE on the substep it is dealt so a strike landing on an
  // earlier-slot victim cannot be eroded by that victim's own pass in the same substep.
  const hs = w.sHitStop[i];
  if (hs < 0) {
    w.sHitStop[i] = -hs;
    return;
  }
  if (hs > 0) {
    // hit-stop freezes ONLY this entity's animPhase / melee interp; impact SFX already fired at t = 0.
    // A buffered parry press keeps ageing while frozen, so mashing cannot bank an infinite window.
    w.sHitStop[i] = Math.max(0, hs - dt);
    if (w.sParryBuf[i] > 0) w.sParryBuf[i] = Math.max(0, w.sParryBuf[i] - dt);
    return;
  }
  if (w.sState[i] !== S_ALIVE) {
    w.sParryBuf[i] = 0;
    cancelSwing(w, i);
    return;
  }
  if (w.sStagger[i] > 0) {
    if (w.sParryBuf[i] > 0) w.sParryBuf[i] = Math.max(0, w.sParryBuf[i] - dt);
    cancelSwing(w, i);
    return;
  }
  // able to act again -> a buffered parry press fires immediately (the 60ms pre-input window)
  if (w.sParryBuf[i] > 0) {
    w.sParryBuf[i] = 0;
    const bonus = i === playerSlot ? playerParryBonusMs : 0;
    w.sParry[i] = (B.melee.parryWindowMs + bonus) / 1000;
    cancelSwing(w, i);
  }

  const kind = w.sMeleeKind[i] as MeleeKind;
  const mounted = isMounted(w, i);
  switch (w.sMeleePhase[i]) {
    case MELEE_PHASE.IDLE:
      return;
    case MELEE_PHASE.WINDUP: {
      w.sMeleeT[i] += dt;
      if (w.sMeleeT[i] >= windupFor(kind, B)) {
        w.sMeleePhase[i] = MELEE_PHASE.ACTIVE;
        w.sMeleeT[i] = 0;
        w.sMeleeHit[i] = 0;
      }
      return;
    }
    case MELEE_PHASE.ACTIVE: {
      w.sMeleeT[i] += dt;
      if (w.sMeleeHit[i] === 0) {
        resolveStrike(w, i, kind, mounted, ev, rng, budget, fx, playerSlot, B, i === playerSlot ? playerSeverBonusPct : 0);
      }
      if (w.sMeleeT[i] >= activeFor(kind, B)) {
        w.sMeleePhase[i] = MELEE_PHASE.RECOVERY;
        w.sMeleeT[i] = 0;
      }
      return;
    }
    case MELEE_PHASE.RECOVERY: {
      w.sMeleeT[i] += dt;
      if (w.sMeleeT[i] >= recoveryFor(kind, B)) {
        w.sMeleePhase[i] = MELEE_PHASE.IDLE;
        w.sMeleeT[i] = 0;
        w.sMeleeCd[i] = 0.1;
        w.sAnim[i] = mounted ? 6 : 0;
      }
      return;
    }
    default:
      w.sMeleePhase[i] = MELEE_PHASE.IDLE;
      return;
  }
}

function resolveStrike(
  w: WorldSoA,
  i: number,
  kind: MeleeKind,
  mounted: boolean,
  ev: EventRing,
  rng: Rng,
  budget: GoreBudget,
  fx: MeleeFx,
  playerSlot: number,
  B: BalanceConfig,
  severBonusPct = 0,
): void {
  const reach = reachFor(kind, mounted, B);
  const arc = kind === MELEE_KIND.SABRE ? SABRE_ARC : BAYONET_ARC;
  const target = findStrikeTarget(w, i, reach, arc);
  if (target < 0) return;
  w.sMeleeHit[i] = 1;

  const dirX = Math.sin(w.sYaw[i]);
  const dirZ = Math.cos(w.sYaw[i]);
  const hx = w.sPosX[target];
  const hy = w.sPosY[target] + 1.15;
  const hz = w.sPosZ[target];
  const playerInvolved = i === playerSlot || target === playerSlot;
  const stopSec = (mounted ? B.melee.mountedHitStopMs : B.melee.hitStopMs) / 1000;

  // ---- Snap-Parry
  if (parryActive(w, target)) {
    w.sParry[target] = 0;
    w.sParryBuf[target] = 0;
    w.sStagger[i] = B.melee.staggerSec;
    w.sMeleePhase[i] = MELEE_PHASE.IDLE;
    w.sMeleeT[i] = 0;
    // entity-local hit-stop on BOTH parties; impact SFX fires at t = 0
    w.sHitStop[i] = -stopSec;
    w.sHitStop[target] = -stopSec;
    ev.push(EV.PARRY, hx, hy, hz, i);
    ev.push(EV.CLASH, hx, hy, hz, target);
    ev.push(EV.HITSTOP, stopSec, playerInvolved ? 1 : 0);
    if (playerInvolved) fx.trauma += B.camera.parryTrauma;
    // a successful parry unhorses charging cavalry
    if (mounted && mountSpeed(w, i) > B.melee.unhorseSpeedMps) {
      unhorse(w, i, ev, B.horses.skidSec);
    }
    return;
  }

  // ---- Clean hit
  const h = w.sHorse[i];
  const hvx = h >= 0 ? w.hVelX[h] : 0;
  const hvz = h >= 0 ? w.hVelZ[h] : 0;
  const mult = kind === MELEE_KIND.SABRE ? gallopMomentum(hvx, hvz, dirX, dirZ, B) : 1;
  const dmg = damageFor(kind, B) * mult;

  const charging = mounted && mountSpeed(w, i) > B.melee.unhorseSpeedMps;
  const targetIsInfantry = !isMounted(w, target);
  let severPct: number;
  if (kind === MELEE_KIND.SABRE) {
    severPct = charging ? (targetIsInfantry ? B.gore.sabreInfantryDismemberPct : B.gore.sabreDismemberPct) : B.gore.sabreDismemberPct * 0.4;
  } else {
    severPct = B.gore.bayonetDismemberPct;
  }

  const zone = rng.next() < 0.28 ? ZONE.TORSO : ZONE.LIMB;
  applyDamage(w, rng, ev, budget, target, zone, dmg, hx, hy, hz, i === playerSlot, {
    severPct: Math.min(100, severPct + severBonusPct),
    shakoPct: kind === MELEE_KIND.SABRE ? 35 : 12,
    multiSever: 0,
    burstPct: kind === MELEE_KIND.BAYONET ? 100 : 70, // heavy bayonet: 100% arterial burst
  });

  w.sHitStop[i] = -stopSec;
  w.sHitStop[target] = -stopSec;
  ev.push(EV.HITSTOP, stopSec, playerInvolved ? 1 : 0);
  if (playerInvolved) fx.trauma += B.camera.parryTrauma * 0.8;
}

/**
 * The `<8m` promotion pass: every live unit inside `microSimRangeM` of the player steps at a
 * fixed 60Hz so the 200ms Snap-Parry window stays frame-accurate regardless of render FPS.
 */
export function stepMeleeMicro(
  w: WorldSoA,
  dt: number,
  px: number,
  pz: number,
  ev: EventRing,
  rng: Rng,
  budget: GoreBudget,
  fx: MeleeFx,
  playerSlot: number,
  B: BalanceConfig = BALANCE,
  playerParryBonusMs = 0,
  playerSeverBonusPct = 0,
): void {
  const r = B.melee.microSimRangeM;
  const r2 = r * r;
  for (let i = 0; i < w.sHigh; i++) {
    const st = w.sState[i];
    if (st !== S_ALIVE) {
      // a dying unit keeps no melee state, but never leak a negative hit-stop into the corpse
      if (w.sHitStop[i] < 0) w.sHitStop[i] = -w.sHitStop[i];
      else if (w.sHitStop[i] > 0) w.sHitStop[i] = Math.max(0, w.sHitStop[i] - dt);
      continue;
    }
    const hasTimers =
      w.sMeleePhase[i] !== MELEE_PHASE.IDLE || w.sParry[i] > 0 || w.sParryBuf[i] > 0 || w.sStagger[i] > 0 || w.sHitStop[i] !== 0;
    if (!hasTimers) continue;
    const dx = w.sPosX[i] - px;
    const dz = w.sPosZ[i] - pz;
    if (dx * dx + dz * dz > r2 && i !== playerSlot) continue;
    stepMeleeUnit(w, i, dt, ev, rng, budget, fx, playerSlot, B, playerParryBonusMs, playerSeverBonusPct);
  }
}
