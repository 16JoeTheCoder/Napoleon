// 4-gait kinematic horse controller + mount/dismount transitions (ON_FOOT | MOUNTING |
// MOUNTED | DISMOUNTING | THROWN). Horses are pure kinematics: no physics, no navmesh.
import { BALANCE, type BalanceConfig } from "../data/balance";
import { HORSE_CLIPS } from "../data/animClips";
import { EV, type EventRing } from "./events";
import type { Heightfield } from "./terrain";
import { GAIT, HORSE_ANIM, type GaitId } from "./types";
import type { WorldSoA } from "./worldSoA";

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const DEG = Math.PI / 180;

export const HORSE_EMPTY = 0;
export const HORSE_ALIVE = 1;
export const HORSE_DYING = 2;
export const HORSE_DOWN = 3;

/** Seconds a rider spends in MOUNTING / DISMOUNTING (inside the 2.5m radius). */
export function mountTransitionSec(B: BalanceConfig = BALANCE): number {
  return B.horses.mountSec;
}

export interface HorseInput {
  /** 0..1 gait request */
  throttle: number;
  /** -1..1 steering */
  turn: number;
  /** Shift: spurs straight to a gallop */
  spur: boolean;
}

export const IDLE_HORSE_INPUT: HorseInput = { throttle: 0, turn: 0, spur: false };

/** Throttle + spur -> one of the 4 kinematic gaits. */
export function gaitFromInput(throttle: number, spur: boolean): GaitId {
  if (spur && throttle > 0.05) return GAIT.GALLOP;
  if (throttle <= 0.05) return GAIT.IDLE;
  if (throttle <= 0.4) return GAIT.TROT;
  if (throttle <= 0.75) return GAIT.CANTER;
  return GAIT.GALLOP;
}

/** Max yaw rate for a gait: `v / R`, or the 110 deg/s pivot while idle. */
export function turnRate(gait: GaitId, speed: number, B: BalanceConfig = BALANCE): number {
  if (gait === GAIT.IDLE) return B.horses.pivotDegPerSec * DEG;
  const r = B.horses.turnRadii[gait];
  if (r <= 0) return 0;
  return speed / r;
}

/** Gallop FOV tunnel: `75 -> 85` at a full 11.5 m/s gallop. */
export function gallopFov(speed: number, baseFov: number, B: BalanceConfig = BALANCE): number {
  const q = clamp(speed / B.horses.gaitSpeeds[GAIT.GALLOP], 0, 1);
  return baseFov + B.horses.gallopFovBoostDeg * q * q;
}

function animForGait(gait: GaitId): number {
  switch (gait) {
    case GAIT.IDLE:
      return HORSE_ANIM.IDLE;
    case GAIT.TROT:
      return HORSE_ANIM.TROT;
    case GAIT.CANTER:
    case GAIT.GALLOP:
      return HORSE_ANIM.GALLOP;
    default:
      return HORSE_ANIM.IDLE;
  }
}

function advancePhase(w: WorldSoA, i: number, dt: number): void {
  const clip = HORSE_CLIPS[w.hAnim[i]] ?? HORSE_CLIPS[0];
  const dur = 16 / clip.fps;
  w.hPhase[i] += dt / dur;
  if (!clip.loop && w.hPhase[i] > 1) w.hPhase[i] = 1;
  else if (w.hPhase[i] > 1) w.hPhase[i] -= 1;
}

/**
 * Kinematic gait integration: speed lerps toward the gait target, yaw obeys the gait's
 * turn radius (idle pivots in place), and the hooves stay welded to the heightfield.
 */
export function stepHorse(w: WorldSoA, i: number, dt: number, hf: Heightfield | null, input: HorseInput, B: BalanceConfig = BALANCE): void {
  const st = w.hState[i];
  if (st === HORSE_EMPTY) return;

  if (st === HORSE_DYING || st === HORSE_DOWN) {
    w.hAnim[i] = HORSE_ANIM.FALL;
    advancePhase(w, i, dt);
    w.hSpeed[i] = Math.max(0, w.hSpeed[i] - 9 * dt);
    if (w.hPhase[i] >= 1 && st === HORSE_DYING) w.hState[i] = HORSE_DOWN;
    w.hVelX[i] = 0;
    w.hVelZ[i] = 0;
    return;
  }

  // riderless bolt: straight-line gallop that bleeds off after ~5s
  let throttle = input.throttle;
  let turn = input.turn;
  if (w.hBolt[i] === 1) {
    w.hBoltT[i] += dt;
    throttle = w.hBoltT[i] < 5 ? 1 : 0;
    turn = 0;
    if (w.hBoltT[i] > 12) {
      w.hBolt[i] = 0;
      w.hBoltT[i] = 0;
    }
  }

  const gait = gaitFromInput(throttle, input.spur);
  w.hGait[i] = gait;
  const target = B.horses.gaitSpeeds[gait];
  const accel = target > w.hSpeed[i] ? 5.6 : 9.5;
  const next = w.hSpeed[i] + clamp(target - w.hSpeed[i], -accel * dt, accel * dt);
  w.hSpeed[i] = Math.max(0, next);

  const omega = turnRate(gait, w.hSpeed[i], B);
  w.hYaw[i] += clamp(turn, -1, 1) * omega * dt;
  if (w.hYaw[i] > Math.PI) w.hYaw[i] -= Math.PI * 2;
  else if (w.hYaw[i] < -Math.PI) w.hYaw[i] += Math.PI * 2;

  const fx = Math.sin(w.hYaw[i]);
  const fz = Math.cos(w.hYaw[i]);
  w.hVelX[i] = fx * w.hSpeed[i];
  w.hVelZ[i] = fz * w.hSpeed[i];
  w.hPosX[i] += w.hVelX[i] * dt;
  w.hPosZ[i] += w.hVelZ[i] * dt;

  if (hf) {
    const half = hf.half - 1;
    w.hPosX[i] = clamp(w.hPosX[i], -half, half);
    w.hPosZ[i] = clamp(w.hPosZ[i], -half, half);
    w.hPosY[i] = hf.heightAt(w.hPosX[i], w.hPosZ[i]);
  }

  const want = animForGait(gait);
  if (want !== w.hAnim[i]) {
    w.hAnim[i] = want;
    w.hPhase[i] = 0;
  }
  advancePhase(w, i, dt);
}

/** Snap a mounted rider onto the horse's transform (rider lives in the 550-slot soldier batch). */
export function seatRider(w: WorldSoA, horseIdx: number, riderSlot: number, eyeOut?: { x: number; y: number; z: number; yaw: number }): void {
  const hx = w.hPosX[horseIdx];
  const hy = w.hPosY[horseIdx];
  const hz = w.hPosZ[horseIdx];
  w.sPosX[riderSlot] = hx;
  w.sPosY[riderSlot] = hy + 0.62;
  w.sPosZ[riderSlot] = hz;
  w.sYaw[riderSlot] = w.hYaw[horseIdx];
  w.sAnim[riderSlot] = 6; // Mounted
  if (eyeOut) {
    eyeOut.x = hx;
    eyeOut.y = hy;
    eyeOut.z = hz;
    eyeOut.yaw = w.hYaw[horseIdx];
  }
}

/** `E` inside 2.5m: begin the 0.65s mount transition. */
export function startMount(w: WorldSoA, horseIdx: number, riderSlot: number, ev: EventRing, B: BalanceConfig = BALANCE): boolean {
  if (w.hState[horseIdx] !== HORSE_ALIVE || w.hRider[horseIdx] >= 0) return false;
  if (w.sHorse[riderSlot] >= 0) return false;
  const d = Math.hypot(w.sPosX[riderSlot] - w.hPosX[horseIdx], w.sPosZ[riderSlot] - w.hPosZ[horseIdx]);
  if (d > B.horses.mountRadiusM) return false;
  w.hMountT[horseIdx] = B.horses.mountSec;
  w.hRider[horseIdx] = riderSlot;
  w.hBolt[horseIdx] = 0;
  w.hBoltT[horseIdx] = 0;
  ev.push(EV.HORSE_MOUNT, horseIdx);
  return true;
}

/** `E` while mounted: begin the 0.65s dismount transition. */
export function startDismount(w: WorldSoA, horseIdx: number, riderSlot: number, ev: EventRing, B: BalanceConfig = BALANCE): boolean {
  if (w.hState[horseIdx] !== HORSE_ALIVE || w.hRider[horseIdx] !== riderSlot) return false;
  w.hMountT[horseIdx] = -B.horses.mountSec;
  ev.push(EV.HORSE_MOUNT, horseIdx);
  return true;
}

/** Advance every in-flight mount/dismount transition and finalise it. */
export function stepMounts(w: WorldSoA, dt: number, ev: EventRing, hf: Heightfield | null): void {
  for (let i = 0; i < w.hHigh; i++) {
    const t = w.hMountT[i];
    if (t === 0) continue;
    const rider = w.hRider[i];
    if (t > 0) {
      const nt = t - dt;
      if (nt > 0) {
        w.hMountT[i] = nt;
        if (rider >= 0) seatRider(w, i, rider);
        continue;
      }
      w.hMountT[i] = 0;
      if (rider >= 0) {
        w.sHorse[rider] = i;
        seatRider(w, i, rider);
        ev.push(EV.MOUNT_DONE, i, rider);
      }
    } else {
      const nt = t + dt;
      if (nt < 0) {
        w.hMountT[i] = nt;
        continue;
      }
      w.hMountT[i] = 0;
      if (rider >= 0) {
        w.sHorse[rider] = -1;
        w.hRider[i] = -1;
        // step down on the horse's left flank
        const side = w.hYaw[i] - Math.PI / 2;
        w.sPosX[rider] = w.hPosX[i] + Math.sin(side) * 1.1;
        w.sPosZ[rider] = w.hPosZ[i] + Math.cos(side) * 1.1;
        w.sPosY[rider] = hf ? hf.heightAt(w.sPosX[rider], w.sPosZ[rider]) : 0;
        w.sAnim[rider] = 0;
        ev.push(EV.DISMOUNT_DONE, i, rider);
      }
    }
  }
}

/** Damage a horse; at 0 HP it collapses and throws the rider into a 1.0s dirt-skid. */
export function damageHorse(w: WorldSoA, i: number, dmg: number, ev: EventRing, B: BalanceConfig = BALANCE): boolean {
  if (w.hState[i] !== HORSE_ALIVE) return false;
  w.hHp[i] -= dmg;
  if (w.hHp[i] > 0) return false;
  w.hHp[i] = 0;
  w.hState[i] = HORSE_DYING;
  w.hAnim[i] = HORSE_ANIM.FALL;
  w.hPhase[i] = 0;
  w.hMountT[i] = 0;
  const rider = w.hRider[i];
  ev.push(EV.HORSE_DOWN, w.hPosX[i], w.hPosY[i], w.hPosZ[i], i);
  if (rider >= 0) {
    w.hRider[i] = -1;
    w.sHorse[rider] = -1;
    w.sStagger[rider] = Math.max(w.sStagger[rider], B.horses.skidSec);
    w.sAnim[rider] = 4; // Fall -> the 1.0s unhorsed dirt-skid
    w.sPhase[rider] = 0;
    w.sPosY[rider] = w.hPosY[i];
    ev.push(EV.UNHORSE, rider);
  } else {
    w.hBolt[i] = 0;
  }
  w.hSpeed[i] = 0;
  return true;
}

/** Nearest mountable horse within the 2.5m interact radius; -1 when there is none. */
export function nearestMountableHorse(w: WorldSoA, x: number, z: number, B: BalanceConfig = BALANCE): number {
  let best = -1;
  let bestD = B.horses.mountRadiusM * B.horses.mountRadiusM;
  for (let i = 0; i < w.hHigh; i++) {
    if (w.hState[i] !== HORSE_ALIVE || w.hRider[i] >= 0) continue;
    const dx = w.hPosX[i] - x;
    const dz = w.hPosZ[i] - z;
    const d2 = dx * dx + dz * dz;
    if (d2 <= bestD) {
      bestD = d2;
      best = i;
    }
  }
  return best;
}
