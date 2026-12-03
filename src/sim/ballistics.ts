// Rayless Volley Cones + pooled musket / cannonball solvers.
// Pure TypeScript: no three, no DOM, no Math.random (seeded Rng only).
//
// Two paths, exactly as spec'd:
//   * `hitscan()`      — one closed-form capsule solve for the player's aimed shot.
//   * `volleyCone()`   — ONE cone-math pass per firing squad (no rays at all) for AI.
import { BALANCE } from "../data/balance";
import { EV, type EventRing } from "./events";
import type { Rng } from "./rng";
import type { SmokeGrid } from "./smokeGrid";
import type { Heightfield } from "./terrain";
import { BONE, BODY_HEIGHT, BODY_RADIUS, HEAD_MIN_Y, TORSO_MIN_Y, WEAPON, ZONE } from "./types";
import { S_ALIVE, S_DYING, SHAKO_GONE_BIT, type WorldSoA } from "./worldSoA";

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const deg2rad = Math.PI / 180;

/** Ball march integration constants. */
const GRAVITY = 9.81;
const STEP_LEN = 0.25;
/** Inflated by half a step so a grazing ball can never tunnel through a 0.68m torso. */
const HIT_R = BODY_RADIUS + STEP_LEN * 0.5;
const HIT_R2 = HIT_R * HIT_R;
const candidateScratch = new Int16Array(560);

/* ------------------------------------------------------------------ *
 * Per-tick gore budget with the player-first reservation
 * ------------------------------------------------------------------ */

export interface GoreGrant {
  gibs: number;
  bursts: number;
  decals: number;
}

/**
 * `18 / 12 / 12` per tick with `2 / 2 / 2` reserved EXCLUSIVELY for player-inflicted gore,
 * so distant AI artillery can never starve player feedback. Overflow downgrades to decals.
 */
export class GoreBudget {
  private usedG = 0;
  private usedB = 0;
  private usedD = 0;
  private readonly grant: GoreGrant = { gibs: 0, bursts: 0, decals: 0 };

  begin(): void {
    this.usedG = this.usedB = this.usedD = 0;
  }

  get used(): Readonly<GoreGrant> {
    this.grant.gibs = this.usedG;
    this.grant.bursts = this.usedB;
    this.grant.decals = this.usedD;
    return this.grant;
  }

  request(fromPlayer: boolean, wantGibs: number, wantBursts: number, wantDecals: number): GoreGrant {
    const B = BALANCE.gore;
    const mul = B.multiplier;
    let g = B.reducedMode ? 0 : Math.round(wantGibs * mul);
    let b = Math.round(wantBursts * mul);
    let d = Math.round(wantDecals * mul);

    const gCap = fromPlayer ? B.maxGibsPerTick : B.maxGibsPerTick - B.playerReserve[0];
    const bCap = fromPlayer ? B.maxBurstsPerTick : B.maxBurstsPerTick - B.playerReserve[1];
    const dCap = fromPlayer ? B.maxDecalsPerTick : B.maxDecalsPerTick - B.playerReserve[2];

    const gOver = Math.max(0, g - Math.max(0, gCap - this.usedG));
    const bOver = Math.max(0, b - Math.max(0, bCap - this.usedB));
    g -= gOver;
    b -= bOver;
    // overflow downgrades to decals only
    d += gOver + bOver;
    d = Math.min(d, Math.max(0, dCap - this.usedD));

    this.usedG += g;
    this.usedB += b;
    this.usedD += d;
    this.grant.gibs = g;
    this.grant.bursts = b;
    this.grant.decals = d;
    return this.grant;
  }
}

/* ------------------------------------------------------------------ *
 * Damage / spread helpers
 * ------------------------------------------------------------------ */

/** Crisp 1-shot inside `crispM`, linear falloff to `minDmg` at `maxM`. */
export function falloffDamage(dist: number, full: number, crispM: number, maxM: number, minDmg: number): number {
  if (dist <= crispM) return full;
  if (dist >= maxM) return minDmg;
  const t = (dist - crispM) / Math.max(1e-4, maxM - crispM);
  return full + (minDmg - full) * t;
}

export interface SpreadInput {
  weapon: number;
  ads: boolean;
  synced: boolean;
  galloping: boolean;
  moving: boolean;
}

/** Musket half-angle: Hip 3.8 | Iron 1.1 | Volley-Sync 0.7 (+1.6 galloping). Pistol 2.4 / 1.0. */
export function spreadDeg(s: SpreadInput): number {
  const W = BALANCE.weapons;
  let deg: number;
  if (s.weapon === WEAPON.PISTOL) deg = s.ads ? W.pistolSpreadIronDeg : W.pistolSpreadHipDeg;
  else if (s.synced) deg = W.musketSpreadSyncDeg;
  else deg = s.ads ? W.musketSpreadIronDeg : W.musketSpreadHipDeg;
  if (s.galloping) deg += W.musketSpreadGallopAddDeg;
  else if (s.moving && !s.ads) deg += 0.45;
  return deg;
}

/* ------------------------------------------------------------------ *
 * Hitscan (player aimed fire)
 * ------------------------------------------------------------------ */

export interface ShotSpec {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
  torsoDmg: number;
  headDmg: number;
  limbDmg: number;
  crispM: number;
  maxM: number;
  minDmg: number;
  /** muzzle velocity; the march applies real gravity drop over this speed */
  muzzleMps: number;
  shooterSlot: number;
  fromPlayer: boolean;
  faction: number;
  /** 0..100 chance to sever ONE limb (musket >8m = 0, point-blank = 18). */
  severPct: number;
  /** 0..100 chance to pop the shako (musket 15). */
  shakoPct: number;
  /** >0 enables multi-limb severing of 1..N bits (cannonball / canister). */
  multiSever: number;
  /** 100 = guaranteed arterial burst (heavy bayonet). */
  burstPct: number;
}

export interface ShotResult {
  hit: boolean;
  slot: number;
  zone: number;
  dist: number;
  x: number;
  y: number;
  z: number;
  damage: number;
  killed: boolean;
  /** true when the round was stopped by powder fog rather than a body */
  smokedOut: boolean;
}

const scratchRes: ShotResult = { hit: false, slot: -1, zone: ZONE.NONE, dist: 0, x: 0, y: 0, z: 0, damage: 0, killed: false, smokedOut: false };
const scratchPos = { x: 0, y: 0, z: 0 };

/**
 * Pooled musket / pistol ball march with real gravity drop (`320 m/s` musket, `250 m/s`
 * pistol). One 0.25m-stepped pass resolves terrain, powder fog and bodies in the correct
 * order, so a ball that kisses a hillside or dies inside a smoke bank never registers a
 * phantom hit. Drop is what makes hit zones distribute: a level shot leaves the muzzle at
 * ~1.40m and arrives at torso height mid-range, and only genuinely aimed-up fire finds heads.
 */
export function hitscan(world: WorldSoA, hf: Heightfield | null, smoke: SmokeGrid, spec: ShotSpec, out?: ShotResult): ShotResult {
  const r = out ?? scratchRes;
  r.hit = false;
  r.slot = -1;
  r.zone = ZONE.NONE;
  r.dist = 0;
  r.damage = 0;
  r.killed = false;
  r.smokedOut = false;
  r.x = spec.ox;
  r.y = spec.oy;
  r.z = spec.oz;

  // broadphase: only live, hostile, spawn-grace-expired slots can be hit
  const cands = candidateScratch;
  let cn = 0;
  for (let i = 0; i < world.sHigh && cn < cands.length; i++) {
    if (world.sState[i] !== S_ALIVE) continue;
    if (world.sFaction[i] === spec.faction) continue;
    if (i === spec.shooterSlot) continue;
    if (world.sSpawnGrace[i] > 0) continue;
    cands[cn++] = i;
  }

  const speed = Math.max(1, spec.muzzleMps);
  const dt = STEP_LEN / speed;
  let vx = spec.dx * speed;
  let vy = spec.dy * speed;
  let vz = spec.dz * speed;
  let px = spec.ox;
  let py = spec.oy;
  let pz = spec.oz;
  const maxSteps = Math.max(1, Math.ceil(spec.maxM / STEP_LEN));
  const losDensity = BALANCE.smoke.losBlockDensity;

  for (let s = 0; s < maxSteps; s++) {
    if (hf && py < hf.heightAt(px, pz)) {
      r.x = px;
      r.y = py;
      r.z = pz;
      r.dist = s * STEP_LEN;
      return r;
    }
    if (smoke.densityAt(px, pz) >= losDensity) {
      r.x = px;
      r.y = py;
      r.z = pz;
      r.dist = s * STEP_LEN;
      r.smokedOut = true;
      return r;
    }
    for (let k = 0; k < cn; k++) {
      const i = cands[k];
      const dx = px - world.sPosX[i];
      const dz = pz - world.sPosZ[i];
      if (dx * dx + dz * dz > HIT_R2) continue;
      const local = py - world.sPosY[i];
      if (local < -0.06 || local > BODY_HEIGHT + 0.06) continue;

      const dist = s * STEP_LEN;
      const zone = local >= HEAD_MIN_Y ? ZONE.HEAD : local >= TORSO_MIN_Y ? ZONE.TORSO : ZONE.LIMB;
      const base = zone === ZONE.HEAD ? spec.headDmg : zone === ZONE.TORSO ? spec.torsoDmg : spec.limbDmg;
      r.hit = true;
      r.slot = i;
      r.zone = zone;
      r.dist = dist;
      r.x = px;
      r.y = py;
      r.z = pz;
      r.damage = falloffDamage(dist, base, spec.crispM, spec.maxM, spec.minDmg);
      return r;
    }
    px += vx * dt;
    py += vy * dt;
    pz += vz * dt;
    vy -= GRAVITY * dt;
  }

  r.x = px;
  r.y = py;
  r.z = pz;
  r.dist = spec.maxM;
  return r;
}

/* ------------------------------------------------------------------ *
 * Damage application, dismemberment + Wounded_Clutch guard
 * ------------------------------------------------------------------ */

const SEVERABLE = [BONE.HEAD, BONE.L_ARM, BONE.R_ARM, BONE.L_LEG, BONE.R_LEG];

/** Sever 1..N random limb bits; clearing an arm always drops the weapon (bit 6). */
function rollSever(rng: Rng, multi: number): number {
  if (multi <= 0) return 0;
  const n = multi === 1 ? 1 : rng.int(1, Math.min(multi, SEVERABLE.length) + 1);
  let mask = 0;
  for (let k = 0; k < n; k++) {
    const bone = SEVERABLE[rng.int(0, SEVERABLE.length)];
    mask |= 1 << bone;
  }
  return mask;
}

export interface ApplyResult {
  killed: boolean;
  severMask: number;
  shako: boolean;
  gibs: number;
  bursts: number;
  decals: number;
}

const applyOut: ApplyResult = { killed: false, severMask: 0, shako: false, gibs: 0, bursts: 0, decals: 0 };

/**
 * Applies one damaging impact: stagger multiplier, dismemberment roll, shako pop,
 * `Wounded_Clutch` guard (12% on lethal leg/torso ONLY while both arms are intact),
 * kill transition, and the packed HIT / SEVER / KILL / HITMARK events.
 */
export function applyDamage(
  world: WorldSoA,
  rng: Rng,
  ev: EventRing,
  budget: GoreBudget,
  slot: number,
  zone: number,
  damage: number,
  x: number,
  y: number,
  z: number,
  fromPlayer: boolean,
  opts: { severPct: number; shakoPct: number; multiSever: number; burstPct: number },
): ApplyResult {
  const out = applyOut;
  out.killed = false;
  out.severMask = 0;
  out.shako = false;

  const G = BALANCE.gore;
  // a staggered (freshly parried) soldier takes 1.4x
  const dmg = world.sStagger[slot] > 0 ? damage * BALANCE.melee.staggerDamageMult : damage;
  world.sHp[slot] -= dmg;

  let sever = 0;
  if (opts.severPct > 0 && rng.chance((opts.severPct / 100) * G.multiplier)) {
    sever = opts.multiSever > 0 ? rollSever(rng, opts.multiSever) : rollSever(rng, 1);
    // a head-zone hit biases the sever toward the head
    if (opts.multiSever === 0 && zone === ZONE.HEAD) sever = 1 << BONE.HEAD;
  }
  const before = world.sLimb[slot];
  world.sLimb[slot] = before & ~sever & 0x7f;
  const actualSever = before & ~world.sLimb[slot] & 0x7f;

  let shako = false;
  if (opts.shakoPct > 0 && (world.sLimb[slot] & SHAKO_GONE_BIT) === 0 && rng.chance((opts.shakoPct / 100) * G.multiplier)) {
    world.sLimb[slot] |= SHAKO_GONE_BIT;
    shako = true;
    ev.push(EV.SHAKO, world.sPosX[slot], world.sPosY[slot] + 1.6, world.sPosZ[slot], world.sFaction[slot]);
  }
  out.shako = shako;
  out.severMask = actualSever;

  // severing R_Arm (or killing) also clears the Weapon bit and drops a pooled musket
  const droppedWeapon = (actualSever & (1 << BONE.R_ARM)) !== 0 || (actualSever & (1 << BONE.L_ARM)) !== 0;
  if (droppedWeapon && (world.sLimb[slot] & (1 << BONE.WEAPON)) !== 0) {
    world.sLimb[slot] &= ~(1 << BONE.WEAPON);
    ev.push(EV.MUSKET_DROP, world.sPosX[slot], world.sPosY[slot] + 0.9, world.sPosZ[slot], slot);
  }

  for (let b = 0; b < 7; b++) {
    if ((actualSever & (1 << b)) !== 0) {
      ev.push(EV.SEVER, x, y, z, b, world.sFaction[slot], rng.next() * 6.283);
    }
  }

  const lethal = world.sHp[slot] <= 0;
  out.killed = lethal;

  if (lethal && world.sState[slot] === S_ALIVE) {
    world.sState[slot] = S_DYING;
    world.sPhase[slot] = 0;
    world.sVelX[slot] = 0;
    world.sVelZ[slot] = 0;
    world.sMeleePhase[slot] = 0;
    world.sParry[slot] = 0;
    world.sParryBuf[slot] = 0;
    world.sTarget[slot] = -1;
    const bothArms = (world.sLimb[slot] & ((1 << BONE.L_ARM) | (1 << BONE.R_ARM))) === ((1 << BONE.L_ARM) | (1 << BONE.R_ARM));
    const clutchZone = zone === ZONE.TORSO || zone === ZONE.LIMB;
    if (bothArms && clutchZone && rng.chance(G.woundedClutchPct / 100)) {
      world.sAnim[slot] = 5; // Wounded_Clutch
      world.sDeathAge[slot] = -1.6; // clutches ~1.6s before collapsing into Fall
    } else {
      world.sAnim[slot] = 4; // Fall
      world.sDeathAge[slot] = 0;
    }
    ev.push(EV.KILL, x, y, z, slot, fromPlayer ? 1 : 0, world.sFaction[slot]);
    if (world.sEagle[slot]) {
      world.sEagle[slot] = 0;
      ev.push(EV.PICKUP, 1);
    }
  }

  // gore request (the caller resolves player-inflicted hits first; the reservation guards the rest)
  const severCount = popcount(actualSever);
  const arterial = rng.chance(opts.burstPct / 100) || lethal;
  const g = budget.request(fromPlayer, severCount, arterial ? 1 : 0, lethal ? 1 : 0);
  out.gibs = g.gibs;
  out.bursts = g.bursts;
  out.decals = g.decals;

  const e = zone | ((lethal ? 1 : 0) << 4) | ((fromPlayer ? 1 : 0) << 5) | (actualSever << 8);
  const f = g.gibs | (g.bursts << 8) | (g.decals << 16);
  ev.push(EV.HIT, x, y, z, slot, e, f);
  if (fromPlayer) ev.push(EV.HITMARK, lethal ? 1 : 0);
  return out;
}

function popcount(v: number): number {
  let n = 0;
  let x = v;
  while (x) {
    x &= x - 1;
    n++;
  }
  return n;
}

/** Fire one resolved hitscan: emits SHOT + TRACER then applies the damage. */
export function fireHitscan(
  world: WorldSoA,
  hf: Heightfield | null,
  smoke: SmokeGrid,
  rng: Rng,
  ev: EventRing,
  budget: GoreBudget,
  spec: ShotSpec,
  res: ShotResult,
): ApplyResult | null {
  hitscan(world, hf, smoke, spec, res);
  ev.push(EV.SHOT, spec.ox, spec.oy, spec.oz, spec.shooterSlot, spec.fromPlayer ? 1 : 0);
  ev.push(EV.TRACER, spec.ox, spec.oy, spec.oz, res.x, res.y, res.z);
  smoke.add(res.x, res.z, res.smokedOut ? 0 : 0.05, 1.2);
  if (!res.hit) return null;
  return applyDamage(world, rng, ev, budget, res.slot, res.zone, res.damage, res.x, res.y, res.z, spec.fromPlayer, {
    severPct: spec.severPct,
    shakoPct: spec.shakoPct,
    multiSever: spec.multiSever,
    burstPct: spec.burstPct,
  });
}

/* ------------------------------------------------------------------ *
 * Rayless Volley Cone (one cone-math pass per firing squad)
 * ------------------------------------------------------------------ */

export interface VolleySpec {
  shooters: Int16Array | number[];
  shooterCount: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  spreadDeg: number;
  faction: number;
  fromPlayer: boolean;
  torsoDmg: number;
  headDmg: number;
  limbDmg: number;
  crispM: number;
  maxM: number;
  minDmg: number;
  shakoPct: number;
}

export interface VolleyResult {
  shots: number;
  hits: number;
  kills: number;
}

const SOLDIER_FRONTAL_M2 = 0.52;
/** Tuning constant: how much denser than pure geometry a low-poly volley cone feels. */
const CONE_EFFICIENCY = 13;
const MAX_TRACERS_PER_VOLLEY = 15;
const MAX_VICTIMS_PER_VOLLEY = 64;
const victimScratch = new Int16Array(MAX_VICTIMS_PER_VOLLEY);

export const volleyOut: VolleyResult = { shots: 0, hits: 0, kills: 0 };

/**
 * No rays: each shooter rolls ONE geometric hit chance derived from the cone footprint
 * at their distance, then the hit is attributed to a random enemy inside that footprint.
 */
export function volleyCone(world: WorldSoA, smoke: SmokeGrid, rng: Rng, ev: EventRing, budget: GoreBudget, spec: VolleySpec): VolleyResult {
  const out = volleyOut;
  out.shots = 0;
  out.hits = 0;
  out.kills = 0;

  // widest footprint for this volley -> one victim sweep shared by the whole squad
  let maxDist = 0;
  for (let k = 0; k < spec.shooterCount; k++) {
    const i = spec.shooters[k];
    if (i < 0 || world.sState[i] !== S_ALIVE) continue;
    const d = Math.hypot(world.sPosX[i] - spec.targetX, world.sPosZ[i] - spec.targetZ);
    if (d > maxDist) maxDist = d;
  }
  if (maxDist <= 0 || maxDist > spec.maxM) return out;

  const halfRad = Math.tan(spec.spreadDeg * deg2rad) * maxDist;
  const sweepR = halfRad + 1.2;

  const victims = victimScratch;
  let vn = 0;
  for (let i = 0; i < world.sHigh && vn < victims.length; i++) {
    if (world.sState[i] !== S_ALIVE) continue;
    if (world.sFaction[i] === spec.faction) continue;
    if (world.sSpawnGrace[i] > 0) continue;
    const dx = world.sPosX[i] - spec.targetX;
    const dz = world.sPosZ[i] - spec.targetZ;
    if (dx * dx + dz * dz > sweepR * sweepR) continue;
    victims[vn++] = i;
  }

  ev.push(EV.VOLLEY, spec.targetX, spec.targetY, spec.targetZ, 0, spec.faction, spec.shooterCount);

  let tracers = 0;
  for (let k = 0; k < spec.shooterCount; k++) {
    const i = spec.shooters[k];
    if (i < 0 || world.sState[i] !== S_ALIVE) continue;
    out.shots++;
    const sx = world.sPosX[i];
    const sy = world.sPosY[i] + 1.4;
    const sz = world.sPosZ[i];
    const dist = Math.hypot(sx - spec.targetX, sz - spec.targetZ);
    if (dist > spec.maxM || dist < 0.5) continue;

    const coneR = Math.max(0.35, Math.tan(spec.spreadDeg * deg2rad) * dist);
    const coneArea = Math.PI * coneR * coneR;
    const blind = smoke.segmentOpacity(sx, sz, spec.targetX, spec.targetZ);
    let p = clamp((SOLDIER_FRONTAL_M2 / coneArea) * CONE_EFFICIENCY, 0, 0.85);
    p *= 1 - blind;
    // a staggered shooter sprays wildly
    if (world.sStagger[i] > 0) p *= 0.35;

    if (tracers < MAX_TRACERS_PER_VOLLEY) {
      tracers++;
      const jitter = coneR * 0.6;
      ev.push(EV.TRACER, sx, sy, sz, spec.targetX + rng.range(-jitter, jitter), spec.targetY + 1.0, spec.targetZ + rng.range(-jitter, jitter));
    }
    ev.push(EV.SHOT, sx, sy, sz, i, spec.fromPlayer ? 1 : 0);

    if (vn === 0 || !rng.chance(p)) continue;
    const victim = victims[rng.int(0, vn)];
    if (world.sState[victim] !== S_ALIVE) continue;
    const vdist = Math.hypot(world.sPosX[victim] - sx, world.sPosZ[victim] - sz);
    const zoneRoll = rng.next();
    const zone = zoneRoll < 0.12 ? ZONE.HEAD : zoneRoll < 0.62 ? ZONE.TORSO : ZONE.LIMB;
    const base = zone === ZONE.HEAD ? spec.headDmg : zone === ZONE.TORSO ? spec.torsoDmg : spec.limbDmg;
    const dmg = falloffDamage(vdist, base, spec.crispM, spec.maxM, spec.minDmg);
    const hx = world.sPosX[victim] + rng.range(-0.2, 0.2);
    const hy = world.sPosY[victim] + (zone === ZONE.HEAD ? 1.6 : zone === ZONE.TORSO ? 1.15 : 0.6);
    const hz = world.sPosZ[victim] + rng.range(-0.2, 0.2);
    // musket beyond 8m never severs (15% shako pop only)
    const pointBlank = vdist <= BALANCE.gore.pointBlankM;
    const res = applyDamage(world, rng, ev, budget, victim, zone, dmg, hx, hy, hz, spec.fromPlayer, {
      severPct: pointBlank ? BALANCE.gore.pointBlankDismemberPct : BALANCE.gore.musketDismemberPct,
      shakoPct: pointBlank ? 0 : BALANCE.gore.musketShakoPct,
      multiSever: 0,
      burstPct: 40,
    });
    out.hits++;
    if (res.killed) out.kills++;
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Artillery — pooled cannonballs with a 1.20s whistle telegraph
 * ------------------------------------------------------------------ */

export interface Shell {
  active: boolean;
  t: number;
  flight: number;
  ox: number;
  oy: number;
  oz: number;
  tx: number;
  ty: number;
  tz: number;
  peak: number;
  whistled: boolean;
  playerWarned: boolean;
}

export interface TraumaSink {
  /** camera trauma accrued this tick, folded into the player by stepSim */
  trauma: number;
}

const SHELL_POOL = 24;

export class Artillery {
  readonly shells: Shell[] = [];
  constructor() {
    for (let i = 0; i < SHELL_POOL; i++) {
      this.shells.push({ active: false, t: 0, flight: 0, ox: 0, oy: 0, oz: 0, tx: 0, ty: 0, tz: 0, peak: 0, whistled: false, playerWarned: false });
    }
  }

  activeCount(): number {
    let n = 0;
    for (const s of this.shells) if (s.active) n++;
    return n;
  }

  /** Launch from (ox,oy,oz) at ground (tx,tz). Flight is distance-derived, clamped >= telegraph. */
  fire(ox: number, oy: number, oz: number, tx: number, tz: number, hf: Heightfield | null, ev: EventRing): Shell | null {
    const s = this.shells.find((q) => !q.active);
    if (!s) return null;
    const W = BALANCE.weapons;
    const dist = Math.hypot(tx - ox, tz - oz);
    const flight = Math.max(W.cannonTelegraphSec + 0.15, W.cannonFlightSec * clamp(dist / 90, 0.55, 1.6));
    s.active = true;
    s.t = 0;
    s.flight = flight;
    s.ox = ox;
    s.oy = oy;
    s.oz = oz;
    s.tx = tx;
    s.ty = hf ? hf.heightAt(tx, tz) : 0;
    s.tz = tz;
    s.peak = 18 + dist * 0.16;
    s.whistled = false;
    s.playerWarned = false;
    ev.push(EV.CANNON_FIRE, ox, oy, oz);
    ev.push(EV.CANNON_SHELL, ox, oy, oz, tx, s.ty, tz);
    return s;
  }

  /** Shell world position at its current `t` (parabola). */
  position(s: Shell, out: { x: number; y: number; z: number }): void {
    const u = clamp(s.t / s.flight, 0, 1);
    out.x = s.ox + (s.tx - s.ox) * u;
    out.z = s.oz + (s.tz - s.oz) * u;
    out.y = s.oy + (s.ty - s.oy) * u + 4 * s.peak * u * (1 - u);
  }

  step(dt: number, world: WorldSoA, hf: Heightfield | null, smoke: SmokeGrid, rng: Rng, ev: EventRing, budget: GoreBudget, fx: TraumaSink, playerSlot: number): void {
    const W = BALANCE.weapons;
    const pos = scratchPos;
    for (const s of this.shells) {
      if (!s.active) continue;
      s.t += dt;
      // 1.20s whistle telegraph before impact
      if (!s.whistled && s.flight - s.t <= W.cannonTelegraphSec) {
        s.whistled = true;
        ev.push(EV.CANNON_WHISTLE, s.tx, s.tz, Math.max(0, s.flight - s.t));
      }
      if (s.t < s.flight) {
        this.position(s, pos);
        // proximity warning so the player can read the incoming shell
        if (playerSlot >= 0) {
          const pd = Math.hypot(pos.x - world.sPosX[playerSlot], pos.z - world.sPosZ[playerSlot]);
          if (!s.playerWarned && pd < 14) {
            s.playerWarned = true;
            ev.push(EV.SUBTITLE, 1);
          }
        }
        continue;
      }
      s.active = false;
      this.impact(s, world, hf, smoke, rng, ev, budget, fx, playerSlot);
    }
  }

  private impact(s: Shell, world: WorldSoA, hf: Heightfield | null, smoke: SmokeGrid, rng: Rng, ev: EventRing, budget: GoreBudget, fx: TraumaSink, playerSlot: number): void {
    const W = BALANCE.weapons;
    const C = BALANCE.camera;
    const ix = s.tx;
    const iz = s.tz;
    const iy = s.ty;
    const distToPlayer = playerSlot >= 0 ? Math.hypot(ix - world.sPosX[playerSlot], iz - world.sPosZ[playerSlot]) : 999;

    ev.push(EV.CANNON_IMPACT, ix, iy, iz, distToPlayer);
    ev.push(EV.CRATER, ix, iy, iz, W.cannonSplashM);
    smoke.add(ix, iz, 2.4, 7.5);
    ev.push(EV.SMOKE_PUFF, ix, iy, iz, 1.0);

    fx.trauma += clamp(1 - distToPlayer / C.cannonTraumaRefM, 0, 1) * C.cannonTraumaMax;
    if (distToPlayer < 12) ev.push(EV.SPLATTER, 1, clamp(1 - distToPlayer / 12, 0, 1));

    for (let i = 0; i < world.sHigh; i++) {
      if (world.sState[i] !== S_ALIVE) continue;
      if (world.sSpawnGrace[i] > 0) continue;
      const dx = world.sPosX[i] - ix;
      const dz = world.sPosZ[i] - iz;
      const d = Math.hypot(dx, dz);
      if (d > W.cannonSplashM) continue;

      const core = d <= W.cannonCoreM;
      const dmg = core
        ? W.cannonCoreDamage
        : W.cannonSplashMaxDamage + (W.cannonSplashMinDamage - W.cannonSplashMaxDamage) * ((d - W.cannonCoreM) / Math.max(1e-4, W.cannonSplashM - W.cannonCoreM));
      const hy = world.sPosY[i] + (core ? 1.0 : 0.9);
      const fromPlayer = false;

      // knockback
      if (d > 0.05) {
        const kb = (W.cannonKnockbackMps * (1 - d / W.cannonSplashM)) / Math.max(0.4, d);
        world.sVelX[i] += dx * kb;
        world.sVelZ[i] += dz * kb;
      }
      applyDamage(world, rng, ev, budget, i, core ? ZONE.TORSO : ZONE.LIMB, dmg, world.sPosX[i], hy, world.sPosZ[i], fromPlayer, {
        severPct: core ? BALANCE.gore.cannonDismemberPct : BALANCE.gore.cannonDismemberPct * 0.5,
        shakoPct: core ? 100 : 55,
        multiSever: core ? 3 : 1,
        burstPct: 100,
      });
    }

    // horses take the same splash
    for (let h = 0; h < world.hHigh; h++) {
      if (world.hState[h] !== 1) continue;
      const d = Math.hypot(world.hPosX[h] - ix, world.hPosZ[h] - iz);
      if (d > W.cannonSplashM) continue;
      const dmg = d <= W.cannonCoreM ? W.cannonCoreDamage : W.cannonSplashMaxDamage * (1 - d / W.cannonSplashM);
      world.hHp[h] -= dmg;
    }
  }
}
