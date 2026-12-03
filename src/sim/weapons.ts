// Musket / pistol ammunition, the 4-stage resumable reload, the RAM sweet spot,
// Volley Sync ("Fire on the Drum") and mud-scavenging. Pure TypeScript.
import { BALANCE, type BalanceConfig } from "../data/balance";
import { EV, type EventRing } from "./events";
import { RELOAD_STAGE, RELOAD_STAGE_NAMES, WEAPON } from "./types";

export const PISTOL_STAGE_NAMES = ["LOAD", "PRIME"] as const;

export interface GunState {
  id: number;
  /** 1 = round in the barrel */
  chambered: number;
  /** loose cartridges left */
  reserve: number;
  /** index of the stage in flight; == stageCount() once the gun is loaded */
  stage: number;
  /** seconds elapsed inside the whole reload sequence */
  elapsed: number;
  /** scaled total seconds for this reload (locked when the reload starts) */
  total: number;
  /** per-stage multiplier locked with `total` */
  stageScale: number;
  active: boolean;
  /** `H` sleeve-wipe: frozen with ZERO reset */
  paused: boolean;
  trimmed: boolean;
  cooldown: number;
  /** 1.0 normally, `volleySyncTimeMult` when the reload is started inside the drum window */
  timeMult: number;
}

export function makeGun(id: number, chambered = 1, reserve = -1): GunState {
  const r = reserve >= 0 ? reserve : id === WEAPON.PISTOL ? BALANCE.weapons.pistolCartridges : BALANCE.weapons.musketCartridges;
  return {
    id,
    chambered,
    reserve: r,
    stage: 0,
    elapsed: 0,
    total: 0,
    stageScale: 1,
    active: false,
    paused: false,
    trimmed: false,
    cooldown: 0,
    timeMult: 1,
  };
}

export function stageTable(g: GunState, B: BalanceConfig = BALANCE): readonly number[] {
  return g.id === WEAPON.PISTOL ? B.weapons.pistolStageSec : B.reload.stageSec;
}

export function stageCount(g: GunState, B: BalanceConfig = BALANCE): number {
  return stageTable(g, B).length;
}

export function stageName(g: GunState, i: number): string {
  if (g.id === WEAPON.PISTOL) return PISTOL_STAGE_NAMES[Math.min(i, 1)];
  return RELOAD_STAGE_NAMES[Math.min(i, 3)];
}

function rawTotal(g: GunState, B: BalanceConfig): number {
  const t = stageTable(g, B);
  let s = 0;
  for (let i = 0; i < t.length; i++) s += t[i];
  return (s * g.timeMult) / B.reload.speedMult;
}

/** Total seconds of the CURRENT reload, honouring the F9 rate slider and the 2.40s hard floor. */
export function reloadTotalSec(g: GunState, B: BalanceConfig = BALANCE): number {
  const raw = rawTotal(g, B);
  return raw < B.reload.floorSec ? B.reload.floorSec : raw;
}

/** Unmodified seconds of one stage at the current multipliers. */
export function stageDuration(g: GunState, i: number, B: BalanceConfig = BALANCE): number {
  const t = stageTable(g, B);
  if (i < 0 || i >= t.length) return 0;
  return t[i] * g.stageScale;
}

function lockScale(g: GunState, B: BalanceConfig): void {
  const raw = rawTotal(g, B);
  const floorScale = raw < B.reload.floorSec && raw > 0 ? B.reload.floorSec / raw : 1;
  g.stageScale = (g.timeMult / B.reload.speedMult) * floorScale;
  g.total = rawTotal(g, B) * floorScale;
}

/** Seconds at which stage `i` begins, under the locked `stageScale`. */
export function stageStart(g: GunState, i: number, B: BalanceConfig = BALANCE): number {
  const t = stageTable(g, B);
  let s = 0;
  for (let k = 0; k < i && k < t.length; k++) s += t[k] * g.stageScale;
  return s;
}

/** Which stage index owns `elapsed`; returns stageCount() once finished. */
export function stageAt(g: GunState, elapsed: number, B: BalanceConfig = BALANCE): number {
  const t = stageTable(g, B);
  let acc = 0;
  for (let i = 0; i < t.length; i++) {
    acc += t[i] * g.stageScale;
    if (elapsed < acc - 1e-6) return i;
  }
  return t.length;
}

/** 0..1 progress through the stage currently in flight. */
export function stageProgress(g: GunState, B: BalanceConfig = BALANCE): number {
  if (!g.active) return 0;
  const dur = stageDuration(g, g.stage, B);
  if (dur <= 0) return 1;
  return Math.min(1, Math.max(0, (g.elapsed - stageStart(g, g.stage, B)) / dur));
}

/**
 * Begin (or resume) a reload. Interruptions preserved the last COMPLETED stage, so a
 * resume starts at `g.stage` instead of pouring again. A fresh reload burns one cartridge.
 */
export function startReload(
  g: GunState,
  synced = false,
  wavering = false,
  B: BalanceConfig = BALANCE,
  relicTimeMult = 1,
): boolean {
  if (g.chambered === 1 || g.active) return false;
  const n = stageCount(g, B);
  if (g.stage >= n) return false;
  if (g.stage === 0) {
    if (g.reserve <= 0) return false;
    g.reserve--;
    g.trimmed = false;
  }
  g.timeMult = relicTimeMult;
  if (synced) g.timeMult *= B.reload.volleySyncTimeMult;
  if (wavering) g.timeMult *= B.reload.waveringTimeMult;
  lockScale(g, B);
  g.elapsed = stageStart(g, g.stage, B);
  g.active = true;
  g.paused = false;
  return true;
}

function finish(g: GunState, ev: EventRing | null): void {
  g.active = false;
  g.paused = false;
  g.chambered = 1;
  g.stage = stageCount(g);
  g.elapsed = g.total;
  if (ev) ev.push(EV.RELOAD_DONE, g.id);
}

/** Advance the reload. No-op while paused (`H` wipe) — progress is frozen, never reset. */
export function tickReload(g: GunState, dt: number, ev: EventRing | null = null, B: BalanceConfig = BALANCE): void {
  g.cooldown = Math.max(0, g.cooldown - dt);
  if (!g.active || g.paused || dt <= 0) return;
  const before = g.stage;
  g.elapsed = Math.min(g.total, g.elapsed + dt);
  const now = stageAt(g, g.elapsed, B);
  if (now > before) {
    const n = stageCount(g, B);
    for (let s = before; s < now && s < n; s++) {
      if (ev) ev.push(EV.RELOAD_STAGE, s, g.trimmed ? 1 : 0);
    }
    g.stage = now;
  }
  if (g.elapsed >= g.total - 1e-6) finish(g, ev);
}

/**
 * `R` tap inside the RAM sweet spot (55%–75% of the RAM stage) trims 0.55s off the
 * whole sequence: 4.50s -> 3.95s. Musket only; the pistol has no ramrod stage.
 */
export function tryActiveRam(g: GunState, ev: EventRing | null = null, B: BalanceConfig = BALANCE): boolean {
  if (!g.active || g.paused || g.trimmed) return false;
  if (g.id !== WEAPON.MUSKET || g.stage !== RELOAD_STAGE.RAM) return false;
  const p = stageProgress(g, B);
  if (p < B.reload.sweetSpotLo || p > B.reload.sweetSpotHi) return false;
  g.trimmed = true;
  const before = g.stage;
  g.elapsed = Math.min(g.total, g.elapsed + B.reload.sweetSpotTrimSec);
  const now = stageAt(g, g.elapsed, B);
  if (now !== before) g.stage = now;
  if (g.elapsed >= g.total - 1e-6) finish(g, ev);
  return true;
}

/** Bayonet swap / sprint / dodge: drops the in-flight stage but keeps every completed one. */
export function interruptReload(g: GunState): void {
  if (!g.active) return;
  g.active = false;
  g.paused = false;
  g.elapsed = 0;
}

/** `H` sleeve-wipe: pauses reload progress with zero reset. */
export function pauseReload(g: GunState): void {
  if (g.active) g.paused = true;
}
export function resumeReload(g: GunState): void {
  g.paused = false;
}

/** Pull the trigger. Requires a chambered round and an expired fire lock. */
export function fireGun(g: GunState, B: BalanceConfig = BALANCE): boolean {
  if (g.cooldown > 0 || g.active) return false;
  if (g.chambered !== 1) return false;
  g.chambered = 0;
  g.stage = 0;
  g.elapsed = 0;
  g.trimmed = false;
  g.cooldown = g.id === WEAPON.PISTOL ? B.weapons.pistolFireLockSec : B.weapons.musketFireLockSec;
  return true;
}

/** Mud-scavenged musket: exactly 1 chambered round, 0 reserve. */
export function scavengeMusket(g: GunState): void {
  g.id = WEAPON.MUSKET;
  g.chambered = 1;
  g.reserve = 0;
  g.stage = stageCount(g);
  g.elapsed = 0;
  g.total = 0;
  g.active = false;
  g.paused = false;
  g.trimmed = false;
  g.cooldown = 0;
  g.timeMult = 1;
}

/** Fresh musket from the rack: 24 cartridges; officer pistol: 12. */
export function resetAmmo(g: GunState, B: BalanceConfig = BALANCE): void {
  g.chambered = 1;
  g.reserve = g.id === WEAPON.PISTOL ? B.weapons.pistolCartridges : B.weapons.musketCartridges;
  g.stage = stageCount(g, B);
  g.elapsed = 0;
  g.active = false;
  g.paused = false;
  g.trimmed = false;
  g.cooldown = 0;
  g.timeMult = 1;
}

/* ------------------------------------------------------------------ *
 * Volley Sync — "Fire on the Drum"
 * ------------------------------------------------------------------ */

/**
 * The drum beat telegraphs the sergeant's "FEU!" by exactly half the 0.30s window, so a
 * shot lands synced on `[FEU - 0.15s, FEU + 0.15s]`. `arm()` is called on the DRUM,
 * `fire()` on the FEU; `synced` is true anywhere inside the 0.30s span.
 */
export class VolleySync {
  /** seconds of pre-FEU window remaining (set by the drum beat) */
  preT = 0;
  /** seconds of post-FEU window remaining (set by "FEU!") */
  postT = 0;
  lastFeuAt = -1;

  get synced(): boolean {
    return this.preT > 0 || this.postT > 0;
  }

  reset(): void {
    this.preT = this.postT = 0;
    this.lastFeuAt = -1;
  }

  /** Sergeant's drum — opens the first half of the window. */
  arm(B: BalanceConfig = BALANCE): void {
    this.preT = B.weapons.volleySyncWindowSec * 0.5;
  }

  /** "FEU!" — flips to the second half of the window. */
  feu(t: number, B: BalanceConfig = BALANCE): void {
    this.preT = 0;
    this.postT = B.weapons.volleySyncWindowSec * 0.5;
    this.lastFeuAt = t;
  }

  step(dt: number): void {
    if (this.preT > 0) this.preT = Math.max(0, this.preT - dt);
    if (this.postT > 0) this.postT = Math.max(0, this.postT - dt);
  }
}
