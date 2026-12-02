// Player avatar: look, infantry movement + stamina, low-wall vault, camera trauma and
// the ON_FOOT / MOUNTING / MOUNTED / DISMOUNTING / THROWN bridge into the horse FSM.
// Pure TypeScript — the render layer only reads this struct.
import { BALANCE, type BalanceConfig } from "../data/balance";
import { EV, type EventRing } from "./events";
import { nearestMountableHorse, startDismount, startMount } from "./horseFSM";
import type { Heightfield } from "./terrain";
import { SLOT, type MountState } from "./types";
import { S_ALIVE, S_DYING, type WorldSoA } from "./worldSoA";

const clamp = (v: number, lo: number): number => (v < lo ? lo : v);
const clamp2 = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const DEG = Math.PI / 180;
const PITCH_LIMIT = 87 * DEG;
/** Stamina floor you must climb back to before sprinting again (no bunny-hopping). */
const EXHAUST_RECOVER = 35;

export interface PlayerInput {
  fwd: number;
  side: number;
  sprint: boolean;
  ads: boolean;
  vault: boolean;
  lookDX: number;
  lookDY: number;
  sens: number;
  /** reload / wipe in flight: caps the player to `adsSpeedMps` */
  busy: boolean;
}

export const NO_INPUT: PlayerInput = { fwd: 0, side: 0, sprint: false, ads: false, vault: false, lookDX: 0, lookDY: 0, sens: 1, busy: false };

export interface PlayerState {
  slot: number;
  x: number;
  y: number;
  z: number;
  eyeY: number;
  yaw: number;
  pitch: number;
  velX: number;
  velZ: number;
  /** scalar ground speed (viewmodel bob + spread) */
  speed: number;
  stamina: number;
  regenDelay: number;
  exhausted: boolean;
  hp: number;
  mount: MountState;
  horse: number;
  skidT: number;
  vaultT: number;
  vaultFrom: number;
  vaultTo: number;
  vaultX: number;
  vaultZ: number;
  trauma: number;
  hitStop: number;
  fov: number;
  /** accumulated travel distance, drives the walk bob */
  bob: number;
  /** metres since the last footstep event */
  stepAccum: number;
  dead: boolean;
  /** `H` sleeve-wipe seconds remaining (0.35s) */
  wipeT: number;
  activeSlot: number;
  grounded: boolean;
}

export function makePlayer(slot: number, x: number, y: number, z: number, yaw: number, B: BalanceConfig = BALANCE): PlayerState {
  return {
    slot,
    x,
    y,
    z,
    eyeY: y + B.player.eyeHeightM,
    yaw,
    pitch: 0,
    velX: 0,
    velZ: 0,
    speed: 0,
    stamina: B.player.staminaMax,
    regenDelay: 0,
    exhausted: false,
    hp: B.player.hp,
    mount: "ON_FOOT",
    horse: -1,
    skidT: 0,
    vaultT: 0,
    vaultFrom: y,
    vaultTo: y,
    vaultX: x,
    vaultZ: z,
    trauma: 0,
    hitStop: 0,
    fov: B.player.baseFovDeg,
    bob: 0,
    stepAccum: 0,
    dead: false,
    wipeT: 0,
    activeSlot: SLOT.FIREARM,
    grounded: true,
  };
}

/** Forward unit vector for a yaw (matches the instanced-matrix convention). */
export function forwardOf(yaw: number, out: { x: number; z: number }): void {
  out.x = Math.sin(yaw);
  out.z = Math.cos(yaw);
}

export function addTrauma(p: PlayerState, amount: number): void {
  p.trauma = clamp2(p.trauma + amount, 0, 1);
}

/** `shake = trauma^2`, capped at 0.28m / 2.4 deg. Deterministic jitter driven by `time`. */
export function cameraShake(p: PlayerState, time: number, B: BalanceConfig = BALANCE): { x: number; y: number; z: number; pitch: number; yaw: number; roll: number } {
  const s = p.trauma * p.trauma;
  const m = B.camera.maxShakeM * s;
  const d = B.camera.maxShakeDeg * s * DEG;
  return {
    x: Math.sin(time * 47.3) * m,
    y: Math.sin(time * 61.7 + 1.3) * m * 0.7,
    z: Math.cos(time * 53.1) * m * 0.5,
    pitch: Math.sin(time * 39.7 + 0.4) * d,
    yaw: Math.sin(time * 43.1 + 2.1) * d,
    roll: Math.sin(time * 37.3 + 1.1) * d * 0.5,
  };
}

/** Apply mouse look. Sensitivity is scaled by `1/zoom` upstream when a spyglass is out. */
export function applyLook(p: PlayerState, input: PlayerInput): void {
  const k = 0.0022 * (input.sens > 0 ? input.sens : 1) * BALANCE.player.mouseSens;
  p.yaw -= input.lookDX * k;
  p.pitch -= input.lookDY * k;
  if (p.yaw > Math.PI) p.yaw -= Math.PI * 2;
  else if (p.yaw < -Math.PI) p.yaw += Math.PI * 2;
  p.pitch = clamp2(p.pitch, -PITCH_LIMIT, PITCH_LIMIT);
}

/** Walk 4.2 | Sprint 6.4 | Backpedal 0.75x | ADS or reload 2.1 m/s. */
export function moveSpeed(p: PlayerState, input: PlayerInput, sprinting: boolean, B: BalanceConfig = BALANCE): number {
  if (input.ads || input.busy) return B.player.adsSpeedMps;
  if (sprinting) return B.player.sprintMps;
  const back = input.fwd < -0.05 && Math.abs(input.side) < 0.05;
  return B.player.walkMps * (back ? B.player.backpedalMult : 1);
}

/**
 * Stamina: `-16/s` while sprinting, `+20/s` regen after a `0.8s` delay. Hitting zero locks
 * sprint until it climbs back to 35, which is what stops bunny-hopping.
 */
export function stepStamina(p: PlayerState, dt: number, sprinting: boolean, B: BalanceConfig = BALANCE): void {
  if (sprinting) {
    p.stamina = clamp2(p.stamina - B.player.staminaDrain * dt, 0, B.player.staminaMax);
    p.regenDelay = B.player.staminaRegenDelaySec;
    if (p.stamina <= 0) p.exhausted = true;
  } else {
    if (p.regenDelay > 0) p.regenDelay = Math.max(0, p.regenDelay - dt);
    else p.stamina = clamp2(p.stamina + B.player.staminaRegen * dt, 0, B.player.staminaMax);
  }
  if (p.exhausted && p.stamina >= EXHAUST_RECOVER) p.exhausted = false;
}

export function canSprint(p: PlayerState, input: PlayerInput): boolean {
  return input.sprint && !p.exhausted && p.stamina > 0 && input.fwd > 0.1 && !input.ads && !input.busy;
}

/**
 * Space vaults obstacles up to `1.1m`. The probe point is 0.6m ahead; anything taller is a
 * hard wall. Returns true when a vault was started.
 */
export function tryVault(p: PlayerState, hf: Heightfield | null, B: BalanceConfig = BALANCE): boolean {
  if (!hf || p.vaultT > 0 || !p.grounded) return false;
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  const px = p.x + fx * 0.6;
  const pz = p.z + fz * 0.6;
  const target = hf.heightAt(px, pz);
  const step = target - p.y;
  if (step < 0.18 || step > B.player.vaultMaxM) return false;
  p.vaultT = B.player.vaultTimeSec;
  p.vaultFrom = p.y;
  p.vaultTo = target;
  p.vaultX = p.x + fx * 0.85;
  p.vaultZ = p.z + fz * 0.85;
  return true;
}

/** Horizontal move blocked by anything taller than the vault limit; slides along the other axis. */
function collideSlide(p: PlayerState, hf: Heightfield | null, dx: number, dz: number, maxStep: number): void {
  if (!hf) {
    p.x += dx;
    p.z += dz;
    return;
  }
  const nx = p.x + dx;
  if (hf.heightAt(nx, p.z) - p.y <= maxStep) p.x = nx;
  const nz = p.z + dz;
  if (hf.heightAt(p.x, nz) - p.y <= maxStep) p.z = nz;
}

/** One on-foot movement tick (vaults, collision slide, terrain snap). */
export function moveOnFoot(p: PlayerState, input: PlayerInput, dt: number, hf: Heightfield | null, ev: EventRing, B: BalanceConfig = BALANCE): void {
  if (p.vaultT > 0) {
    p.vaultT = Math.max(0, p.vaultT - dt);
    const k = 1 - p.vaultT / Math.max(1e-4, B.player.vaultTimeSec);
    const ease = k * k * (3 - 2 * k);
    p.x += (p.vaultX - p.x) * Math.min(1, dt * 9);
    p.z += (p.vaultZ - p.z) * Math.min(1, dt * 9);
    p.y = p.vaultFrom + (p.vaultTo - p.vaultFrom) * ease;
    p.speed = B.player.walkMps * 0.7;
    if (p.vaultT === 0) {
      p.y = p.vaultTo;
      p.grounded = true;
      ev.push(EV.VAULT, p.x, p.y, p.z);
    }
    return;
  }

  const sprinting = canSprint(p, input);
  stepStamina(p, dt, sprinting, B);
  const speed = moveSpeed(p, input, sprinting, B);

  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  const rx = Math.cos(p.yaw);
  const rz = -Math.sin(p.yaw);
  let wx = fx * input.fwd + rx * input.side;
  let wz = fz * input.fwd + rz * input.side;
  const len = Math.hypot(wx, wz);
  if (len > 1e-4) {
    wx /= len;
    wz /= len;
  } else {
    wx = wz = 0;
  }

  p.velX = wx * speed;
  p.velZ = wz * speed;
  collideSlide(p, hf, p.velX * dt, p.velZ * dt, B.player.vaultMaxM);

  if (hf) {
    const half = hf.half - 0.5;
    p.x = clamp2(p.x, -half, half);
    p.z = clamp2(p.z, -half, half);
    const ground = hf.heightAt(p.x, p.z);
    p.y = ground;
    p.grounded = true;
  } else {
    p.y = 0;
  }

  p.speed = Math.hypot(p.velX, p.velZ);
  p.bob += p.speed * dt;
  if (p.speed > 0.4) {
    p.stepAccum += p.speed * dt;
    if (p.stepAccum > 1.1) {
      p.stepAccum = 0;
      ev.push(EV.FOOTSTEP, p.x, p.y, p.z);
    }
  }
}

/** Keep `mount` / `horse` / `eyeY` in step with the world after the horse FSM ran. */
export function syncMount(p: PlayerState, w: WorldSoA, B: BalanceConfig = BALANCE): void {
  const h = w.sHorse[p.slot];
  if (h >= 0 && w.hState[h] === 1) {
    p.mount = "MOUNTED";
    p.horse = h;
  } else if (p.horse >= 0 && w.hMountT[p.horse] > 0) {
    p.mount = "MOUNTING";
  } else if (p.horse >= 0 && w.hMountT[p.horse] < 0) {
    p.mount = "DISMOUNTING";
  } else {
    if (p.mount === "MOUNTED" || p.mount === "MOUNTING") p.horse = -1;
    p.mount = p.skidT > 0 ? "THROWN" : "ON_FOOT";
  }
  const eye = p.mount === "MOUNTED" ? B.player.mountedEyeHeightM : B.player.eyeHeightM;
  p.eyeY = p.y + eye;
}

/** `E` context interact: mount the nearest horse inside 2.5m, or dismount. */
export function toggleMount(p: PlayerState, w: WorldSoA, ev: EventRing, B: BalanceConfig = BALANCE): boolean {
  if (p.mount === "MOUNTED" && p.horse >= 0) {
    return startDismount(w, p.horse, p.slot, ev, B);
  }
  if (p.mount !== "ON_FOOT") return false;
  const h = nearestMountableHorse(w, p.x, p.z, B);
  if (h < 0) return false;
  if (startMount(w, h, p.slot, ev, B)) {
    p.horse = h;
    p.mount = "MOUNTING";
    return true;
  }
  return false;
}

/** Damage the avatar; mirrors into the SoA so the corpse / respawn systems see one truth. */
export function damagePlayer(p: PlayerState, w: WorldSoA, dmg: number, ev: EventRing, srcX: number, srcZ: number): void {
  if (p.dead) return;
  p.hp = clamp(p.hp - dmg, 0);
  if (w.sState[p.slot] === S_ALIVE) w.sHp[p.slot] = p.hp;
  ev.push(EV.PLAYER_HURT, dmg, srcX, srcZ, p.hp);
  addTrauma(p, clamp2(dmg / 120, 0, 0.6));
  if (p.hp <= 0) {
    p.dead = true;
    if (w.sState[p.slot] === S_ALIVE) {
      w.sState[p.slot] = S_DYING;
      w.sAnim[p.slot] = 4;
      w.sPhase[p.slot] = 0;
      w.sHp[p.slot] = 0;
      w.sPinned[p.slot] = 1; // corpse continuity: the player's last body is pinned
    }
    if (p.horse >= 0) {
      w.hRider[p.horse] = -1;
      w.sHorse[p.slot] = -1;
      w.hBolt[p.horse] = 1;
      p.horse = -1;
    }
    p.mount = "ON_FOOT";
    ev.push(EV.PLAYER_DEAD, p.x, p.y, p.z);
  }
}

/** Per-tick bookkeeping that is independent of movement: timers, trauma decay, FOV lerp. */
export function stepPlayerTimers(p: PlayerState, w: WorldSoA, dt: number, mountedSpeed: number, B: BalanceConfig = BALANCE): void {
  if (p.hitStop > 0) p.hitStop = Math.max(0, p.hitStop - dt);
  if (p.skidT > 0) p.skidT = Math.max(0, p.skidT - dt);
  if (p.wipeT > 0) p.wipeT = Math.max(0, p.wipeT - dt);
  if (p.trauma > 0) p.trauma = Math.max(0, p.trauma - B.camera.traumaDecay * dt);

  // gallop FOV tunnel: 75 -> 85, lerp 4.5/s
  const target = p.mount === "MOUNTED" ? gallopFovFor(mountedSpeed, B.player.baseFovDeg, B) : B.player.baseFovDeg;
  const k = Math.min(1, B.horses.fovLerpPerSec * dt);
  p.fov += (target - p.fov) * k;

  if (!p.dead) {
    p.hp = w.sHp[p.slot];
    if (p.hp <= 0) p.dead = true;
  }
}

function gallopFovFor(speed: number, baseFov: number, B: BalanceConfig): number {
  const q = clamp2(speed / B.horses.gaitSpeeds[3], 0, 1);
  return baseFov + B.horses.gallopFovBoostDeg * q * q;
}
