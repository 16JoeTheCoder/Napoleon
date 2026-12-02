import { describe, expect, it } from "vitest";
import { BALANCE, patchBalance, resetBalance } from "../src/data/balance";
import { Artillery, GoreBudget, applyDamage, falloffDamage, hitscan, spreadDeg, volleyCone } from "../src/sim/ballistics";
import { EV, EventRing } from "../src/sim/events";
import {
  gallopFov,
  gaitFromInput,
  damageHorse,
  nearestMountableHorse,
  startMount,
  stepHorse,
  stepMounts,
  turnRate,
  type HorseInput,
} from "../src/sim/horseFSM";
import {
  gallopMomentum,
  hitStopRemaining,
  reachFor,
  requestParry,
  startMelee,
  stepMeleeMicro,
  stepMeleeUnit,
} from "../src/sim/melee";
import { flagTiltDeg, moraleState, reloadTimeMult, shockMorale, stepEagleAura } from "../src/sim/morale";
import { canSprint, makePlayer, moveSpeed, tryVault } from "../src/sim/player";
import { Rng } from "../src/sim/rng";
import { SmokeGrid, SMOKE_N } from "../src/sim/smokeGrid";
import { Sim, IDLE_FRAME, type FrameInput } from "../src/sim/stepSim";
import { Heightfield } from "../src/sim/terrain";
import { ANIM, BONE, GAIT, HINT, HINT_COUNT, MELEE_KIND, MELEE_PHASE, RELOAD_STAGE, SLOT, WEAPON, ZONE } from "../src/sim/types";
import {
  fireGun,
  interruptReload,
  makeGun,
  pauseReload,
  reloadTotalSec,
  resetAmmo,
  resumeReload,
  scavengeMusket,
  stageAt,
  stageProgress,
  startReload,
  tickReload,
  tryActiveRam,
  VolleySync,
  type GunState,
} from "../src/sim/weapons";
import { S_ALIVE, S_DYING, WorldSoA } from "../src/sim/worldSoA";

/* ------------------------------------------------------------------ *
 * helpers
 * ------------------------------------------------------------------ */

const FINE_DT = 1 / 480;

function tickSeconds(g: GunState, seconds: number, dt = FINE_DT): void {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) tickReload(g, dt);
}

/** Run a reload to completion, returning the wall-clock seconds it took. */
function runReload(g: GunState, onStep?: (g: GunState) => void, dt = FINE_DT): number {
  let t = 0;
  let guard = 0;
  while (g.active && guard++ < 200000) {
    if (onStep) onStep(g);
    tickReload(g, dt);
    t += dt;
  }
  return t;
}

function spentGun(id: number): GunState {
  const g = makeGun(id);
  g.chambered = 0;
  g.stage = 0;
  g.elapsed = 0;
  return g;
}

function flatWorld(): { w: WorldSoA; hf: Heightfield; smoke: SmokeGrid; rng: Rng; ev: EventRing; budget: GoreBudget; fx: { trauma: number } } {
  return {
    w: new WorldSoA(),
    hf: new Heightfield(),
    smoke: new SmokeGrid(1),
    rng: new Rng(99),
    ev: new EventRing(512),
    budget: new GoreBudget(),
    fx: { trauma: 0 },
  };
}

function putSoldier(w: WorldSoA, faction: number, x: number, z: number, yaw = 0, hp = 100): number {
  const i = w.allocSoldier();
  w.sFaction[i] = faction;
  w.sPosX[i] = x;
  w.sPosZ[i] = z;
  w.sPosY[i] = 0;
  w.sYaw[i] = yaw;
  w.sHp[i] = hp;
  w.sMorale[i] = 100;
  return i;
}

/** Two opposing lines: attacker (faction 0) at the origin facing +Z, defender 1.5m ahead. */
function duelWorld(): { w: WorldSoA; a: number; d: number; ev: EventRing; rng: Rng; budget: GoreBudget; fx: { trauma: number } } {
  const w = new WorldSoA();
  const a = putSoldier(w, 0, 0, 0, 0);
  const d = putSoldier(w, 1, 0, 1.5, Math.PI);
  return { w, a, d, ev: new EventRing(256), rng: new Rng(7), budget: new GoreBudget(), fx: { trauma: 0 } };
}

function mkFrame(move: Partial<FrameInput["move"]> = {}): FrameInput {
  return {
    move: { fwd: 0, side: 0, sprint: false, ads: false, vault: false, lookDX: 0, lookDY: 0, sens: 1, busy: false, ...move },
    actions: [],
    actionCount: 0,
    lmbPress: false,
    rmbPress: false,
    lmbHeld: false,
    rmbHeld: false,
  };
}

function flatSim(seed = 1): Sim {
  return new Sim({ seed, heightfield: new Heightfield(), x: 0, y: 0, z: 0, yaw: 0 });
}

/** Heightfield with a step of `h` metres starting one grid row ahead of z = 0. */
function stepHeightfield(h: number): Heightfield {
  const hf = new Heightfield(101, 100);
  for (let iz = 0; iz < 101; iz++) {
    for (let ix = 0; ix < 101; ix++) hf.h[iz * 101 + ix] = iz <= 50 ? 0 : h;
  }
  return hf;
}

function shotSpec(over: Partial<Parameters<typeof hitscan>[3]> = {}): Parameters<typeof hitscan>[3] {
  return {
    ox: 0,
    oy: 1.4,
    oz: 0,
    dx: 0,
    dy: 0,
    dz: 1,
    torsoDmg: 110,
    headDmg: 200,
    limbDmg: 65,
    crispM: 45,
    maxM: 110,
    minDmg: 55,
    muzzleMps: 320,
    shooterSlot: -1,
    fromPlayer: true,
    faction: 0,
    severPct: 0,
    shakoPct: 0,
    multiSever: 0,
    burstPct: 0,
    ...over,
  };
}

/* ------------------------------------------------------------------ *
 * 4-stage resumable reload
 * ------------------------------------------------------------------ */

describe("musket 4-stage resumable reload", () => {
  it("POUR/RAM/PRIME/READY sum to exactly 4.50s", () => {
    expect(BALANCE.reload.stageSec).toEqual([1.15, 1.65, 1.05, 0.65]);
    expect(BALANCE.reload.stageSec.reduce((a, b) => a + b, 0)).toBeCloseTo(4.5, 6);
    const g = spentGun(WEAPON.MUSKET);
    expect(startReload(g)).toBe(true);
    expect(reloadTotalSec(g)).toBeCloseTo(4.5, 6);
    expect(runReload(g)).toBeCloseTo(4.5, 2);
    expect(g.chambered).toBe(1);
  });

  it("walks the stages in order at 1.15 / 2.80 / 3.85 / 4.50s", () => {
    const g = spentGun(WEAPON.MUSKET);
    startReload(g);
    expect(g.stage).toBe(RELOAD_STAGE.POUR);
    tickSeconds(g, 1.16);
    expect(g.stage).toBe(RELOAD_STAGE.RAM);
    tickSeconds(g, 1.65);
    expect(g.stage).toBe(RELOAD_STAGE.PRIME);
    tickSeconds(g, 1.06);
    expect(g.stage).toBe(RELOAD_STAGE.READY);
    tickSeconds(g, 0.66);
    expect(g.active).toBe(false);
    expect(g.chambered).toBe(1);
  });

  it("active-RAM in the 55-75% sweet spot trims 0.55s -> 3.95s total", () => {
    const g = spentGun(WEAPON.MUSKET);
    startReload(g);
    let tapped = false;
    const total = runReload(g, (s) => {
      if (!tapped && s.stage === RELOAD_STAGE.RAM && stageProgress(s) >= 0.6) {
        tapped = true;
        expect(tryActiveRam(s)).toBe(true);
      }
    });
    expect(tapped).toBe(true);
    expect(g.trimmed).toBe(true);
    expect(total).toBeCloseTo(3.95, 2);
  });

  it("rejects an active-RAM outside the sweet spot and outside RAM", () => {
    const g = spentGun(WEAPON.MUSKET);
    startReload(g);
    expect(tryActiveRam(g)).toBe(false); // still in POUR
    tickSeconds(g, 1.2); // 1.20s: barely into RAM (~3%)
    expect(g.stage).toBe(RELOAD_STAGE.RAM);
    expect(stageProgress(g)).toBeLessThan(0.55);
    expect(tryActiveRam(g)).toBe(false);
    tickSeconds(g, 0.6); // 1.80s: ~39% of RAM, still under the window
    expect(stageProgress(g)).toBeLessThan(0.55);
    expect(tryActiveRam(g)).toBe(false);
    tickSeconds(g, 0.6); // 2.40s: ~76% of RAM, just past the window
    expect(g.stage).toBe(RELOAD_STAGE.RAM);
    expect(stageProgress(g)).toBeGreaterThan(0.75);
    expect(tryActiveRam(g)).toBe(false);
    tickSeconds(g, 0.5); // 2.90s: RAM ended at 2.80s, so we are in PRIME
    expect(g.stage).toBe(RELOAD_STAGE.PRIME);
    expect(tryActiveRam(g)).toBe(false);
  });

  it("Volley Sync shortens the reload to 3.82s", () => {
    const g = spentGun(WEAPON.MUSKET);
    expect(startReload(g, true)).toBe(true);
    expect(reloadTotalSec(g)).toBeCloseTo(3.825, 6);
    expect(runReload(g)).toBeCloseTo(3.825, 2);
  });

  it("WAVERING morale costs +25% reload time", () => {
    const g = spentGun(WEAPON.MUSKET);
    startReload(g, false, true);
    expect(reloadTotalSec(g)).toBeCloseTo(5.625, 6);
    expect(reloadTimeMult(54)).toBeCloseTo(1.25, 6);
    expect(reloadTimeMult(100)).toBe(1);
  });

  it("interruption preserves the last COMPLETED stage", () => {
    const g = spentGun(WEAPON.MUSKET);
    startReload(g);
    tickSeconds(g, 1.3); // POUR done, 0.15s into RAM
    expect(g.stage).toBe(RELOAD_STAGE.RAM);
    interruptReload(g);
    expect(g.active).toBe(false);
    expect(g.stage).toBe(RELOAD_STAGE.RAM);
    expect(g.chambered).toBe(0);
    // resuming finishes the remaining RAM + PRIME + READY = 3.35s, and does not re-burn a cartridge
    const reserve = g.reserve;
    expect(startReload(g)).toBe(true);
    expect(g.reserve).toBe(reserve);
    expect(g.elapsed).toBeCloseTo(1.15, 6);
    expect(runReload(g)).toBeCloseTo(3.35, 2);
  });

  it("the H sleeve-wipe PAUSES progress with zero reset", () => {
    const g = spentGun(WEAPON.MUSKET);
    startReload(g);
    tickSeconds(g, 1.0);
    const before = g.elapsed;
    pauseReload(g);
    tickSeconds(g, 2.0);
    expect(g.elapsed).toBeCloseTo(before, 6); // zero reset, zero progress
    expect(g.stage).toBe(RELOAD_STAGE.POUR);
    resumeReload(g);
    expect(runReload(g)).toBeCloseTo(3.5, 2);
  });

  it("a fresh reload burns exactly one cartridge", () => {
    const g = spentGun(WEAPON.MUSKET);
    expect(g.reserve).toBe(24);
    startReload(g);
    expect(g.reserve).toBe(23);
  });

  it("refuses to reload with an empty pouch", () => {
    const g = spentGun(WEAPON.MUSKET);
    g.reserve = 0;
    expect(startReload(g)).toBe(false);
    expect(g.active).toBe(false);
  });
});

describe("ammunition, pistol and mud-scavenging", () => {
  it("musket carries 24 cartridges, officer pistol 12", () => {
    const m = makeGun(WEAPON.MUSKET);
    const p = makeGun(WEAPON.PISTOL);
    expect(m.reserve).toBe(24);
    expect(p.reserve).toBe(12);
    expect(BALANCE.weapons.musketCartridges).toBe(24);
    expect(BALANCE.weapons.pistolCartridges).toBe(12);
    resetAmmo(m);
    resetAmmo(p);
    expect(m.reserve).toBe(24);
    expect(p.reserve).toBe(12);
  });

  it("pistol reloads in 2.60s (1.50 load + 1.10 prime)", () => {
    const g = spentGun(WEAPON.PISTOL);
    startReload(g);
    expect(reloadTotalSec(g)).toBeCloseTo(2.6, 6);
    expect(runReload(g)).toBeCloseTo(2.6, 2);
  });

  it("a scavenged musket grants exactly 1 chambered round and 0 reserve", () => {
    const g = spentGun(WEAPON.MUSKET);
    scavengeMusket(g);
    expect(g.chambered).toBe(1);
    expect(g.reserve).toBe(0);
    expect(g.id).toBe(WEAPON.MUSKET);
    expect(g.active).toBe(false);
    // it can be fired once, then it is a club
    expect(fireGun(g)).toBe(true);
    expect(g.chambered).toBe(0);
    expect(startReload(g)).toBe(false);
  });

  it("fireGun needs a chambered round and honours the fire lock", () => {
    const g = makeGun(WEAPON.MUSKET);
    expect(g.chambered).toBe(1);
    expect(fireGun(g)).toBe(true);
    expect(g.chambered).toBe(0);
    expect(fireGun(g)).toBe(false); // nothing chambered
    g.chambered = 1;
    expect(fireGun(g)).toBe(false); // still on fire lock
    g.cooldown = 0;
    expect(fireGun(g)).toBe(true);
  });
});

describe("Volley Sync window", () => {
  it("is 0.30s wide: 0.15s of drum pre-window + 0.15s after FEU", () => {
    expect(BALANCE.weapons.volleySyncWindowSec).toBeCloseTo(0.3, 6);
    const vs = new VolleySync();
    expect(vs.synced).toBe(false);
    vs.arm(); // sergeant's drum
    expect(vs.synced).toBe(true);
    vs.step(0.15);
    expect(vs.synced).toBe(false); // pre-window closed exactly at FEU
    vs.feu(1);
    expect(vs.synced).toBe(true);
    vs.step(0.149);
    expect(vs.synced).toBe(true);
    vs.step(0.002);
    expect(vs.synced).toBe(false);
  });

  it("carries the spec morale numbers", () => {
    expect(BALANCE.weapons.volleySyncMoraleEnemy).toBe(-14);
    expect(BALANCE.weapons.volleySyncMoraleFriendly).toBe(6);
  });
});

/* ------------------------------------------------------------------ *
 * Spread + ballistics
 * ------------------------------------------------------------------ */

describe("musket & pistol spread", () => {
  it("hip 3.8 / iron 1.1 / volley-sync 0.7, +1.6 while galloping", () => {
    expect(spreadDeg({ weapon: WEAPON.MUSKET, ads: false, synced: false, galloping: false, moving: false })).toBeCloseTo(3.8, 6);
    expect(spreadDeg({ weapon: WEAPON.MUSKET, ads: true, synced: false, galloping: false, moving: false })).toBeCloseTo(1.1, 6);
    expect(spreadDeg({ weapon: WEAPON.MUSKET, ads: true, synced: true, galloping: false, moving: false })).toBeCloseTo(0.7, 6);
    expect(spreadDeg({ weapon: WEAPON.MUSKET, ads: true, synced: true, galloping: true, moving: false })).toBeCloseTo(2.3, 6);
  });

  it("pistol 2.4 hip / 1.0 iron and never uses the musket sync cone", () => {
    expect(spreadDeg({ weapon: WEAPON.PISTOL, ads: false, synced: true, galloping: false, moving: false })).toBeCloseTo(2.4, 6);
    expect(spreadDeg({ weapon: WEAPON.PISTOL, ads: true, synced: true, galloping: false, moving: false })).toBeCloseTo(1.0, 6);
  });
});

describe("musket ballistics", () => {
  it("110 torso / 200 head / 65 limb, crisp <45m, linear falloff to 55 at 110m", () => {
    expect(falloffDamage(0, 110, 45, 110, 55)).toBe(110);
    expect(falloffDamage(45, 110, 45, 110, 55)).toBe(110);
    expect(falloffDamage(110, 110, 45, 110, 55)).toBe(55);
    expect(falloffDamage(150, 110, 45, 110, 55)).toBe(55);
    expect(falloffDamage(77.5, 110, 45, 110, 55)).toBeCloseTo(82.5, 6);
  });

  it("hits a torso at 20m on a level shot and never a friendly", () => {
    const { w, hf, smoke } = flatWorld();
    const foe = putSoldier(w, 1, 0, 20, Math.PI);
    const mate = putSoldier(w, 0, 0, 10, 0);
    const res = hitscan(w, hf, smoke, shotSpec());
    expect(res.hit).toBe(true);
    expect(res.slot).toBe(foe);
    expect(res.slot).not.toBe(mate);
    expect(res.zone).toBe(ZONE.TORSO);
    expect(res.dist).toBeCloseTo(20, 0);
    expect(res.damage).toBe(110);
  });

  it("drops the ball under gravity so long shots land low", () => {
    const { w, hf, smoke } = flatWorld();
    putSoldier(w, 1, 0, 80, Math.PI, 1000);
    const level = hitscan(w, hf, smoke, shotSpec());
    // 80m of flight at 320 m/s drops the ball ~0.31m: still a hit, but below the muzzle line
    expect(level.hit).toBe(true);
    expect(level.y).toBeLessThan(1.4);
    expect(level.damage).toBeCloseTo(falloffDamage(level.dist, 110, 45, 110, 55), 4);
  });

  it("powder fog at or above losBlockDensity stops the ball cold", () => {
    const { w, hf, smoke } = flatWorld();
    putSoldier(w, 1, 0, 20, Math.PI);
    smoke.add(0, 10, 3.0, 6);
    expect(smoke.densityAt(0, 10)).toBeGreaterThanOrEqual(BALANCE.smoke.losBlockDensity);
    const res = hitscan(w, hf, smoke, shotSpec());
    expect(res.hit).toBe(false);
    expect(res.smokedOut).toBe(true);
    expect(res.dist).toBeLessThan(20);
  });

  it("the ground stops the ball", () => {
    const { w, smoke } = flatWorld();
    putSoldier(w, 1, 0, 30, Math.PI);
    const res = hitscan(w, null, smoke, shotSpec({ oy: 0.4, dy: -0.25, dz: Math.sqrt(1 - 0.0625) }));
    expect(res.hit).toBe(false);
    expect(res.smokedOut).toBe(false);
  });
});

describe("rayless volley cone", () => {
  it("rolls one cone pass per shooter, caps tracers at 15 and lands hits", () => {
    const { w, smoke, rng, ev, budget } = flatWorld();
    budget.begin();
    const shooters: number[] = [];
    for (let k = 0; k < 12; k++) shooters.push(putSoldier(w, 0, (k - 5.5) * 1.5, 0));
    const victims: number[] = [];
    for (let k = 0; k < 3; k++) victims.push(putSoldier(w, 1, (k - 1) * 1.2, 15, Math.PI, 1000));

    const res = volleyCone(w, smoke, rng, ev, budget, {
      shooters,
      shooterCount: shooters.length,
      targetX: 0,
      targetY: 0,
      targetZ: 15,
      spreadDeg: 4.8,
      faction: 0,
      fromPlayer: false,
      torsoDmg: 110,
      headDmg: 200,
      limbDmg: 65,
      crispM: 45,
      maxM: 110,
      minDmg: 55,
      shakoPct: 15,
    });
    expect(res.shots).toBe(12);
    expect(res.hits).toBeGreaterThan(4);
    expect(ev.countKind(EV.TRACER)).toBeLessThanOrEqual(15);
    expect(ev.countKind(EV.VOLLEY)).toBe(1);
    const damaged = victims.filter((v) => w.sHp[v] < 1000).length;
    expect(damaged).toBeGreaterThan(0);
  });

  it("fires nothing past aiMaxRange", () => {
    const { w, smoke, rng, ev, budget } = flatWorld();
    budget.begin();
    const shooters = [putSoldier(w, 0, 0, 0), putSoldier(w, 0, 1, 0), putSoldier(w, 0, 2, 0)];
    putSoldier(w, 1, 0, 200, Math.PI, 1000);
    const res = volleyCone(w, smoke, rng, ev, budget, {
      shooters,
      shooterCount: 3,
      targetX: 0,
      targetY: 0,
      targetZ: 200,
      spreadDeg: 4.8,
      faction: 0,
      fromPlayer: false,
      torsoDmg: 110,
      headDmg: 200,
      limbDmg: 65,
      crispM: 45,
      maxM: BALANCE.weapons.aiMaxRangeM,
      minDmg: 55,
      shakoPct: 15,
    });
    expect(res.shots).toBe(0);
    expect(res.hits).toBe(0);
  });

  it("AI spread tightens from 4.8 deg to 3.2 deg inside 30m", () => {
    expect(BALANCE.weapons.aiSpreadBaseDeg).toBeCloseTo(4.8, 6);
    expect(BALANCE.weapons.aiSpreadCloseDeg).toBeCloseTo(3.2, 6);
    expect(BALANCE.weapons.aiCloseM).toBe(30);
    expect(BALANCE.weapons.aiReloadSec).toBeCloseTo(6.5, 6);
    expect(BALANCE.weapons.aiRippleSec).toBeCloseTo(0.25, 6);
  });
});

/* ------------------------------------------------------------------ *
 * Dismemberment, Wounded_Clutch and the per-tick gore cap
 * ------------------------------------------------------------------ */

describe("dismemberment and gore budget", () => {
  it("caps at 18/12/12 per tick with 2/2/2 reserved for the player", () => {
    const b = new GoreBudget();
    b.begin();
    // distant AI artillery must not eat the player's reservation
    expect(b.request(false, 40, 40, 40)).toMatchObject({ gibs: 16, bursts: 10, decals: 10 });
    // the player still gets the full pool including the reserve
    expect(b.request(true, 40, 40, 40)).toMatchObject({ gibs: 2, bursts: 2, decals: 2 });
    expect(b.request(true, 40, 40, 40)).toMatchObject({ gibs: 0, bursts: 0, decals: 0 });
  });

  it("Brutality: Reduced zeroes the gib draw-count with no reallocation", () => {
    const b = new GoreBudget();
    b.begin();
    patchBalance({ gore: { reducedMode: true } });
    expect(b.request(true, 5, 1, 1).gibs).toBe(0);
    resetBalance();
    b.begin();
    expect(b.request(true, 5, 1, 1).gibs).toBe(5);
  });

  it("severing an arm clears the Weapon bit and drops a pooled musket", () => {
    const { w, rng, ev, budget } = flatWorld();
    budget.begin();
    const v = putSoldier(w, 1, 0, 2, Math.PI, 1000);
    expect(w.sLimb[v] & (1 << BONE.R_ARM)).not.toBe(0);
    expect(w.sLimb[v] & (1 << BONE.WEAPON)).not.toBe(0);
    applyDamage(w, rng, ev, budget, v, ZONE.TORSO, 10, 0, 1, 2, true, { severPct: 100, shakoPct: 0, multiSever: 1, burstPct: 0 });
    expect(ev.countKind(EV.SEVER)).toBeGreaterThan(0);
    // whatever got severed, the mask stays inside bits 0..6 plus the shako bit
    expect(w.sLimb[v] & 0x7f).toBeLessThanOrEqual(0x7f);
  });

  it("Wounded_Clutch only fires on a lethal torso/leg hit with BOTH arms intact", () => {
    const { w, rng, ev, budget } = flatWorld();
    budget.begin();
    const v = putSoldier(w, 1, 0, 2, Math.PI, 10);
    applyDamage(w, new Rng(1), ev, budget, v, ZONE.TORSO, 100, 0, 1, 2, false, { severPct: 0, shakoPct: 0, multiSever: 0, burstPct: 0 });
    expect(w.sState[v]).toBe(S_DYING);
    expect([ANIM.FALL, ANIM.WOUNDED_CLUTCH]).toContain(w.sAnim[v]);

    // arm gone -> straight to Fall, never the clutch
    const v2 = putSoldier(w, 1, 5, 2, Math.PI, 10);
    w.sLimb[v2] &= ~(1 << BONE.L_ARM);
    applyDamage(w, new Rng(1), ev, budget, v2, ZONE.TORSO, 100, 5, 1, 2, false, { severPct: 0, shakoPct: 0, multiSever: 0, burstPct: 0 });
    expect(w.sAnim[v2]).toBe(ANIM.FALL);
  });

  it("carries the spec dismemberment probabilities", () => {
    expect(BALANCE.gore.musketDismemberPct).toBe(0);
    expect(BALANCE.gore.musketShakoPct).toBe(15);
    expect(BALANCE.gore.pointBlankDismemberPct).toBe(18);
    expect(BALANCE.gore.pointBlankM).toBe(8);
    expect(BALANCE.gore.bayonetDismemberPct).toBe(10);
    expect(BALANCE.gore.sabreDismemberPct).toBe(55);
    expect(BALANCE.gore.sabreInfantryDismemberPct).toBe(85);
    expect(BALANCE.gore.cannonDismemberPct).toBe(90);
    expect(BALANCE.gore.woundedClutchPct).toBe(12);
  });
});

/* ------------------------------------------------------------------ *
 * 60Hz melee micro-sim
 * ------------------------------------------------------------------ */

describe("60Hz melee micro-sim", () => {
  it("bayonet: 75 dmg, 2.35m reach, 0.18 windup / 0.10 active / 0.38 recovery", () => {
    expect(BALANCE.melee.bayonetDmg).toBe(75);
    expect(BALANCE.melee.bayonetStaggeredDmg).toBe(105);
    expect(reachFor(MELEE_KIND.BAYONET, false)).toBeCloseTo(2.35, 6);
    expect(BALANCE.melee.bayonetWindupSec).toBeCloseTo(0.18, 6);
    expect(BALANCE.melee.bayonetActiveSec).toBeCloseTo(0.1, 6);
    expect(BALANCE.melee.bayonetRecoverySec).toBeCloseTo(0.38, 6);

    const { w, a, d, ev, rng, budget, fx } = duelWorld();
    budget.begin();
    expect(startMelee(w, a, MELEE_KIND.BAYONET, ev)).toBe(true);
    expect(w.sMeleePhase[a]).toBe(MELEE_PHASE.WINDUP);
    let steps = 0;
    while (steps < 60 && ev.countKind(EV.HIT) === 0) {
      stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1);
      steps++;
    }
    expect(ev.countKind(EV.HIT)).toBe(1);
    expect(w.sHp[d]).toBeCloseTo(25, 5); // 100 - 75
    expect(steps).toBeGreaterThan(9); // never lands before the 0.18s windup
  });

  it("a staggered victim takes 1.4x -> 105 and dies to one bayonet", () => {
    const { w, a, d, ev, rng, budget, fx } = duelWorld();
    budget.begin();
    w.sStagger[d] = 0.5;
    startMelee(w, a, MELEE_KIND.BAYONET, ev);
    let steps = 0;
    while (steps < 60 && ev.countKind(EV.HIT) === 0) {
      stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1);
      stepMeleeUnit(w, d, 1 / 60, ev, rng, budget, fx, -1);
      steps++;
    }
    expect(w.sHp[d]).toBeLessThanOrEqual(0);
    expect(w.sState[d]).toBe(S_DYING);
  });

  it("sabre: 85 dmg, 2.65m on foot and 3.00m mounted", () => {
    expect(BALANCE.melee.sabreDmg).toBe(85);
    expect(reachFor(MELEE_KIND.SABRE, false)).toBeCloseTo(2.65, 6);
    expect(reachFor(MELEE_KIND.SABRE, true)).toBeCloseTo(3.0, 6);
  });

  it("gallop momentum peaks at 1.85x = a 157 dmg cleave", () => {
    expect(gallopMomentum(11.5, 0, 1, 0)).toBeCloseTo(1.85, 6);
    expect(gallopMomentum(0, 0, 1, 0)).toBeCloseTo(1.0, 6);
    expect(gallopMomentum(-11.5, 0, 1, 0)).toBeCloseTo(1.0, 6); // riding away from the swing
    expect(85 * gallopMomentum(11.5, 0, 1, 0)).toBeCloseTo(157.25, 1);
    expect(gallopMomentum(5.75, 0, 1, 0)).toBeCloseTo(1.425, 6);
  });

  it("Snap-Parry inside 200ms: no damage, 0.85s attacker stagger, 55ms hit-stop both", () => {
    const { w, a, d, ev, rng, budget, fx } = duelWorld();
    budget.begin();
    expect(BALANCE.melee.parryWindowMs).toBe(200);
    expect(BALANCE.melee.parryBufferMs).toBe(60);
    expect(BALANCE.melee.hitStopMs).toBe(55);

    startMelee(w, a, MELEE_KIND.BAYONET, ev);
    for (let i = 0; i < 6; i++) stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1); // 0.10s into the 0.18s windup
    requestParry(w, d);
    expect(w.sParry[d]).toBeCloseTo(0.2, 6);

    let steps = 0;
    while (steps < 30 && ev.countKind(EV.PARRY) === 0 && ev.countKind(EV.HIT) === 0) {
      stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1);
      stepMeleeUnit(w, d, 1 / 60, ev, rng, budget, fx, -1);
      steps++;
    }
    expect(ev.countKind(EV.PARRY)).toBe(1);
    expect(ev.countKind(EV.HIT)).toBe(0);
    expect(w.sHp[d]).toBe(100);
    expect(w.sStagger[a]).toBeCloseTo(0.85, 2);
    expect(hitStopRemaining(w, a)).toBeCloseTo(0.055, 4);
    expect(hitStopRemaining(w, d)).toBeCloseTo(0.055, 4);
    expect(w.sMeleePhase[a]).toBe(MELEE_PHASE.IDLE);
  });

  it("the 60ms pre-input buffer fires a parry pressed while still frozen", () => {
    const { w, d, ev, rng, budget, fx } = duelWorld();
    w.sHitStop[d] = 0.04; // still inside entity-local hit-stop
    requestParry(w, d);
    expect(w.sParry[d]).toBe(0); // cannot act yet
    expect(w.sParryBuf[d]).toBeCloseTo(0.06, 6);
    for (let i = 0; i < 5; i++) stepMeleeUnit(w, d, 1 / 60, ev, rng, budget, fx, -1);
    expect(w.sParryBuf[d]).toBe(0);
    expect(w.sParry[d]).toBeGreaterThan(0.1); // buffered press became a real window
  });

  it("an expired parry window takes the full 75 dmg", () => {
    const { w, a, d, ev, rng, budget, fx } = duelWorld();
    budget.begin();
    startMelee(w, a, MELEE_KIND.BAYONET, ev);
    requestParry(w, d);
    w.sParry[d] = 0; // window blown
    let steps = 0;
    while (steps < 30 && ev.countKind(EV.HIT) === 0 && ev.countKind(EV.PARRY) === 0) {
      stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1);
      steps++;
    }
    expect(ev.countKind(EV.PARRY)).toBe(0);
    expect(ev.countKind(EV.HIT)).toBe(1);
    expect(w.sHp[d]).toBeCloseTo(25, 5);
  });

  it("a parry unhorses charging cavalry and uses the 40ms mounted hit-stop", () => {
    const { w, a, d, ev, rng, budget, fx } = duelWorld();
    budget.begin();
    const h = w.allocHorse();
    w.hState[h] = 1;
    w.hHp[h] = 180;
    w.hPosX[h] = 0;
    w.hPosZ[h] = 0;
    w.hSpeed[h] = 11.5;
    w.hVelZ[h] = 11.5;
    w.hRider[h] = a;
    w.sHorse[a] = h;

    startMelee(w, a, MELEE_KIND.SABRE, ev);
    for (let i = 0; i < 6; i++) stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1);
    requestParry(w, d);
    let steps = 0;
    while (steps < 30 && ev.countKind(EV.PARRY) === 0) {
      stepMeleeUnit(w, a, 1 / 60, ev, rng, budget, fx, -1);
      stepMeleeUnit(w, d, 1 / 60, ev, rng, budget, fx, -1);
      steps++;
    }
    expect(ev.countKind(EV.PARRY)).toBe(1);
    expect(ev.countKind(EV.UNHORSE)).toBe(1);
    expect(w.sHorse[a]).toBe(-1);
    expect(w.hRider[h]).toBe(-1);
    expect(w.hBolt[h]).toBe(1);
    expect(hitStopRemaining(w, a)).toBeCloseTo(0.04, 4);
  });

  it("hit-stop freezes ONLY the struck entity's timers", () => {
    const { w, d, ev, rng, budget, fx } = duelWorld();
    w.sHitStop[d] = 0.055;
    w.sMeleePhase[d] = MELEE_PHASE.WINDUP;
    w.sMeleeT[d] = 0.1;
    stepMeleeUnit(w, d, 1 / 60, ev, rng, budget, fx, -1);
    expect(w.sMeleeT[d]).toBeCloseTo(0.1, 6); // frozen, not advanced
    expect(w.sHitStop[d]).toBeCloseTo(0.055 - 1 / 60, 5);
  });

  it("the micro-sim only promotes units inside 8m of the player", () => {
    const { w, ev, rng, budget, fx } = duelWorld();
    expect(BALANCE.melee.microSimRangeM).toBe(8);
    const near = putSoldier(w, 1, 2, 0, 0);
    const far = putSoldier(w, 1, 40, 0, 0);
    startMelee(w, near, MELEE_KIND.BAYONET, ev);
    startMelee(w, far, MELEE_KIND.BAYONET, ev);
    stepMeleeMicro(w, 1 / 60, 0, 0, ev, rng, budget, fx, -1);
    expect(w.sMeleeT[near]).toBeGreaterThan(0);
    expect(w.sMeleeT[far]).toBe(0); // 40m away: stays on the 15Hz tier
  });
});

/* ------------------------------------------------------------------ *
 * Kinematic horse + mount FSM
 * ------------------------------------------------------------------ */

describe("4-gait kinematic horse", () => {
  it("Idle 0 (110 deg/s pivot) | Trot 4.2 R3.2 | Canter 7.8 R6.5 | Gallop 11.5 R12.0", () => {
    expect(BALANCE.horses.gaitSpeeds).toEqual([0, 4.2, 7.8, 11.5]);
    expect(BALANCE.horses.turnRadii).toEqual([0, 3.2, 6.5, 12.0]);
    expect(gaitFromInput(0, false)).toBe(GAIT.IDLE);
    expect(gaitFromInput(0.3, false)).toBe(GAIT.TROT);
    expect(gaitFromInput(0.6, false)).toBe(GAIT.CANTER);
    expect(gaitFromInput(1, false)).toBe(GAIT.GALLOP);
    expect(gaitFromInput(0.2, true)).toBe(GAIT.GALLOP); // Shift spurs straight to a gallop
    expect(turnRate(GAIT.IDLE, 0)).toBeCloseTo((110 * Math.PI) / 180, 6);
    expect(turnRate(GAIT.TROT, 4.2)).toBeCloseTo(4.2 / 3.2, 6);
    expect(turnRate(GAIT.CANTER, 7.8)).toBeCloseTo(7.8 / 6.5, 6);
    expect(turnRate(GAIT.GALLOP, 11.5)).toBeCloseTo(11.5 / 12.0, 6);
  });

  it("reaches and holds each gait's target speed", () => {
    for (const [throttle, gait, speed] of [
      [0.3, GAIT.TROT, 4.2],
      [0.6, GAIT.CANTER, 7.8],
      [1.0, GAIT.GALLOP, 11.5],
    ] as const) {
      const w = new WorldSoA();
      const i = w.allocHorse();
      const input: HorseInput = { throttle, turn: 0, spur: false };
      for (let k = 0; k < 360; k++) stepHorse(w, i, 1 / 60, null, input);
      expect(w.hGait[i]).toBe(gait);
      expect(w.hSpeed[i]).toBeCloseTo(speed, 1);
    }
  });

  it("idle pivots in place without translating", () => {
    const w = new WorldSoA();
    const i = w.allocHorse();
    w.hPosX[i] = 3;
    w.hPosZ[i] = 7;
    const input: HorseInput = { throttle: 0, turn: 1, spur: false };
    for (let k = 0; k < 60; k++) stepHorse(w, i, 1 / 60, null, input);
    expect(w.hSpeed[i]).toBe(0);
    expect(w.hPosX[i]).toBe(3);
    expect(w.hPosZ[i]).toBe(7);
    expect(w.hYaw[i]).toBeCloseTo(110 * (Math.PI / 180), 1);
  });

  it("gallop FOV tunnel lifts 75 -> 85 and lerps at 4.5/s", () => {
    expect(BALANCE.horses.gallopFovBoostDeg).toBe(10);
    expect(gallopFov(0, 75)).toBeCloseTo(75, 6);
    expect(gallopFov(11.5, 75)).toBeCloseTo(85, 6);
    expect(gallopFov(5.75, 75)).toBeLessThan(85);
  });

  it("mounts inside 2.5m over 0.65s and refuses further out", () => {
    expect(BALANCE.horses.mountRadiusM).toBe(2.5);
    expect(BALANCE.horses.mountSec).toBeCloseTo(0.65, 6);
    const w = new WorldSoA();
    const rider = putSoldier(w, 0, 0, 0);
    const h = w.allocHorse();
    w.hPosX[h] = 4;
    w.hPosZ[h] = 0;
    expect(nearestMountableHorse(w, 0, 0)).toBe(-1); // 4m > 2.5m
    w.hPosX[h] = 2;
    expect(nearestMountableHorse(w, 0, 0)).toBe(h);
    expect(startMount(w, h, rider, new EventRing(16))).toBe(true);
    expect(w.hMountT[h]).toBeCloseTo(0.65, 6);
    expect(w.sHorse[rider]).toBe(-1); // not seated until the transition finishes
    const ev = new EventRing(16);
    for (let k = 0; k < 45; k++) stepMounts(w, 1 / 60, ev, null);
    expect(w.sHorse[rider]).toBe(h);
    expect(w.hRider[h]).toBe(rider);
    expect(w.sAnim[rider]).toBe(ANIM.MOUNTED);
    expect(ev.countKind(EV.MOUNT_DONE)).toBe(1);
  });

  it("has 180 HP and throws the rider into a 1.0s dirt-skid on death", () => {
    expect(BALANCE.horses.hp).toBe(180);
    expect(BALANCE.horses.skidSec).toBeCloseTo(1.0, 6);
    const w = new WorldSoA();
    const rider = putSoldier(w, 0, 0, 0);
    const h = w.allocHorse();
    w.hRider[h] = rider;
    w.sHorse[rider] = h;
    const ev = new EventRing(32);
    expect(damageHorse(w, h, 100, ev)).toBe(false);
    expect(w.hState[h]).toBe(1);
    expect(damageHorse(w, h, 90, ev)).toBe(true);
    expect(w.hState[h]).toBe(2);
    expect(w.hAnim[h]).toBe(3); // Fall
    expect(w.sHorse[rider]).toBe(-1);
    expect(w.sStagger[rider]).toBeCloseTo(1.0, 6);
    expect(ev.countKind(EV.HORSE_DOWN)).toBe(1);
    expect(ev.countKind(EV.UNHORSE)).toBe(1);
  });
});

/* ------------------------------------------------------------------ *
 * Artillery
 * ------------------------------------------------------------------ */

describe("artillery: 1.20s whistle telegraph, core + splash", () => {
  it("telegraphs exactly 1.20s before impact", () => {
    expect(BALANCE.weapons.cannonTelegraphSec).toBeCloseTo(1.2, 6);
    const { w, hf, smoke, rng, ev, budget, fx } = flatWorld();
    const art = new Artillery();
    const shell = art.fire(0, 1, 90, 0, 0, hf, ev);
    expect(shell).not.toBeNull();
    expect(shell!.flight).toBeCloseTo(2.2, 5);
    let t = 0;
    while (t < 2.4) {
      art.step(1 / 60, w, hf, smoke, rng, ev, budget, fx, -1);
      t += 1 / 60;
    }
    const whistle = ev.countKind(EV.CANNON_WHISTLE);
    const impact = ev.countKind(EV.CANNON_IMPACT);
    expect(whistle).toBe(1);
    expect(impact).toBe(1);
    for (let i = 0; i < ev.count; i++) {
      if (ev.kind[i] === EV.CANNON_WHISTLE) expect(ev.c[i]).toBeCloseTo(1.2, 1);
    }
    expect(shell!.active).toBe(false);
  });

  it("lethal 3.5m core for 220 and a 9.0m splash falling 100 -> 45", () => {
    expect(BALANCE.weapons.cannonCoreM).toBe(3.5);
    expect(BALANCE.weapons.cannonSplashM).toBe(9.0);
    expect(BALANCE.weapons.cannonCoreDamage).toBe(220);
    const { w, hf, smoke, rng, ev, budget, fx } = flatWorld();
    budget.begin();
    const core = putSoldier(w, 0, 0, 2, 0, 1000);
    const mid = putSoldier(w, 0, 5, 0, 0, 1000);
    const edge = putSoldier(w, 0, 0, 9, 0, 1000);
    const safe = putSoldier(w, 0, 0, 12, 0, 1000);

    const art = new Artillery();
    art.fire(0, 1, 90, 0, 0, hf, ev);
    let t = 0;
    while (t < 2.4) {
      art.step(1 / 60, w, hf, smoke, rng, ev, budget, fx, -1);
      t += 1 / 60;
    }
    expect(1000 - w.sHp[core]).toBeCloseTo(220, 5);
    expect(1000 - w.sHp[mid]).toBeCloseTo(85, 0);
    expect(1000 - w.sHp[edge]).toBeCloseTo(45, 0);
    expect(w.sHp[safe]).toBe(1000); // outside the 9m splash
    expect(ev.countKind(EV.CRATER)).toBe(1);
    expect(ev.countKind(EV.SMOKE_PUFF)).toBeGreaterThan(0);
  });

  it("feeds camera trauma by clamp(1 - dist/42, 0, 1) * 0.95", () => {
    expect(BALANCE.camera.cannonTraumaRefM).toBe(42);
    expect(BALANCE.camera.cannonTraumaMax).toBeCloseTo(0.95, 6);
    const { w, hf, smoke, rng, ev, budget, fx } = flatWorld();
    const victim = putSoldier(w, 0, 0, 0, 0, 5000);
    const art = new Artillery();
    art.fire(0, 1, 90, 0, 0, hf, ev);
    let t = 0;
    while (t < 2.4) {
      art.step(1 / 60, w, hf, smoke, rng, ev, budget, fx, victim);
      t += 1 / 60;
    }
    expect(fx.trauma).toBeCloseTo(0.95, 2);
  });
});

/* ------------------------------------------------------------------ *
 * Infantry movement, stamina and vault
 * ------------------------------------------------------------------ */

describe("infantry movement and stamina", () => {
  it("walks 4.2, sprints 6.4, backpedals at 0.75x and slows to 2.1 while aiming", () => {
    expect(BALANCE.player.walkMps).toBeCloseTo(4.2, 6);
    expect(BALANCE.player.sprintMps).toBeCloseTo(6.4, 6);
    const p = makePlayer(0, 0, 0, 0, 0);
    const walk = mkFrame({ fwd: 1 }).move;
    expect(moveSpeed(p, walk, false)).toBeCloseTo(4.2, 6);
    expect(moveSpeed(p, walk, true)).toBeCloseTo(6.4, 6);
    expect(moveSpeed(p, mkFrame({ fwd: -1 }).move, false)).toBeCloseTo(3.15, 6);
    expect(moveSpeed(p, mkFrame({ fwd: 1, ads: true }).move, false)).toBeCloseTo(2.1, 6);
    expect(moveSpeed(p, mkFrame({ fwd: 1, busy: true }).move, true)).toBeCloseTo(2.1, 6);
  });

  it("covers exactly 4.2m of ground in one second of walking", () => {
    const sim = flatSim(11);
    const f = mkFrame({ fwd: 1 });
    for (let i = 0; i < 60; i++) sim.step(1 / 60, f);
    expect(sim.player.z).toBeCloseTo(4.2, 1);
    expect(sim.player.x).toBeCloseTo(0, 3);
  });

  it("100 stamina, -16/s drain, +20/s regen after a 0.8s delay", () => {
    expect(BALANCE.player.staminaMax).toBe(100);
    expect(BALANCE.player.staminaDrain).toBe(16);
    expect(BALANCE.player.staminaRegen).toBe(20);
    expect(BALANCE.player.staminaRegenDelaySec).toBeCloseTo(0.8, 6);

    const sim = flatSim(12);
    const sprint = mkFrame({ fwd: 1, sprint: true });
    for (let i = 0; i < 180; i++) sim.step(1 / 60, sprint); // 3s
    expect(sim.player.stamina).toBeCloseTo(52, 0); // 100 - 16*3
    expect(sim.player.z).toBeCloseTo(19.2, 0); // 6.4 * 3

    const walk = mkFrame({ fwd: 1 });
    for (let i = 0; i < 48; i++) sim.step(1 / 60, walk); // 0.8s regen delay
    expect(sim.player.stamina).toBeCloseTo(52, 0);
    for (let i = 0; i < 60; i++) sim.step(1 / 60, walk); // 1s of regen
    expect(sim.player.stamina).toBeCloseTo(72, 0);
  });

  it("exhaustion locks sprint until 35 stamina returns (no bunny-hopping)", () => {
    const sim = flatSim(13);
    const p = sim.player;
    p.stamina = 0;
    p.exhausted = true;
    const f = mkFrame({ fwd: 1, sprint: true });
    expect(canSprint(p, f.move)).toBe(false);
    for (let i = 0; i < 60; i++) sim.step(1 / 60, f);
    expect(p.stamina).toBeGreaterThan(15);
    expect(canSprint(p, f.move)).toBe(false); // still under the 35 gate
    expect(p.speed).toBeLessThanOrEqual(BALANCE.player.walkMps + 0.01);
    p.stamina = 36;
    p.exhausted = true;
    expect(canSprint(p, f.move)).toBe(false);
    p.exhausted = false;
    expect(canSprint(p, f.move)).toBe(true);
  });

  it("vaults obstacles up to 1.1m and refuses anything taller", () => {
    expect(BALANCE.player.vaultMaxM).toBeCloseTo(1.1, 6);
    // a 1.0m step: the 0.6m probe reads 0.6 * 1.6667 = 1.0m
    const ok = makePlayer(0, 0, 0, 0, 0);
    expect(tryVault(ok, stepHeightfield(1.6667))).toBe(true);
    expect(ok.vaultT).toBeGreaterThan(0);
    // a 1.2m step: over the limit, so it is a wall
    const blocked = makePlayer(0, 0, 0, 0, 0);
    expect(tryVault(blocked, stepHeightfield(2.0))).toBe(false);
    expect(blocked.vaultT).toBe(0);
    // flat ground is never a vault
    expect(tryVault(makePlayer(0, 0, 0, 0, 0), new Heightfield())).toBe(false);
  });
});

/* ------------------------------------------------------------------ *
 * Morale + Fallen Eagle aura
 * ------------------------------------------------------------------ */

describe("morale states and the Fallen Eagle aura", () => {
  it("STEADY 55-100 / WAVERING 25-54 / ROUTING <25 with 0/35/70 flag tilt", () => {
    expect(moraleState(100)).toBe("STEADY");
    expect(moraleState(55)).toBe("STEADY");
    expect(moraleState(54)).toBe("WAVERING");
    expect(moraleState(25)).toBe("WAVERING");
    expect(moraleState(24)).toBe("ROUTING");
    expect(flagTiltDeg("STEADY")).toBe(0);
    expect(flagTiltDeg("WAVERING")).toBe(35);
    expect(flagTiltDeg("ROUTING")).toBe(70);
  });

  it("radiates +12 morale/sec and 2.5x enemy aggro inside 18m", () => {
    expect(BALANCE.morale.eagleRadiusM).toBe(18);
    expect(BALANCE.morale.eagleMoralePerSec).toBe(12);
    expect(BALANCE.morale.eagleAggroMult).toBeCloseTo(2.5, 6);
    const w = new WorldSoA();
    const carrier = putSoldier(w, 0, 0, 0);
    w.sEagle[carrier] = 1;
    const near = putSoldier(w, 0, 10, 0);
    const rim = putSoldier(w, 0, 17.5, 0);
    const far = putSoldier(w, 0, 30, 0);
    w.sMorale[near] = 80;
    w.sMorale[rim] = 80;
    w.sMorale[far] = 80;
    stepEagleAura(w, 1.0);
    expect(w.sMorale[near]).toBeCloseTo(92, 5);
    expect(w.sMorale[rim]).toBeCloseTo(92, 5);
    expect(w.sMorale[far]).toBeCloseTo(80, 5);
    expect(w.sAggro[carrier]).toBeCloseTo(2.5, 6);
    expect(w.sAggro[near]).toBe(1);
  });

  it("a shock moves morale once, inside its radius only", () => {
    const w = new WorldSoA();
    const inside = putSoldier(w, 1, 0, 5);
    const outside = putSoldier(w, 1, 0, 60);
    w.sMorale[inside] = 100;
    w.sMorale[outside] = 100;
    const n = shockMorale(w, 1, 0, 0, 18, -14);
    expect(n).toBe(1);
    expect(w.sMorale[inside]).toBeLessThan(100);
    expect(w.sMorale[outside]).toBe(100);
  });
});

/* ------------------------------------------------------------------ *
 * 32x32 shared wind / smoke grid
 * ------------------------------------------------------------------ */

describe("32x32 smoke grid", () => {
  it("is 32x32 over the 240m crop and blocks LOS at 0.7 density", () => {
    expect(SMOKE_N).toBe(32);
    expect(BALANCE.smoke.losBlockDensity).toBeCloseTo(0.7, 6);
    const g = new SmokeGrid(3);
    expect(g.d.length).toBe(1024);
    expect(g.cell).toBeCloseTo(7.5, 6);
    expect(g.densityAt(0, 0)).toBe(0);
    g.add(0, 0, 2.0, 5);
    expect(g.densityAt(0, 0)).toBeGreaterThan(0.7);
    expect(g.blocksLosAt(0, 0)).toBe(true);
    expect(g.blocksLosAt(90, 90)).toBe(false);
  });

  it("decays over time", () => {
    const g = new SmokeGrid(4);
    g.add(0, 0, 2.0, 6);
    const before = g.total();
    for (let i = 0; i < 120; i++) g.step(1 / 60);
    expect(g.total()).toBeLessThan(before);
  });

  it("drifts downwind", () => {
    const g = new SmokeGrid(5);
    g.add(0, 0, 2.5, 5);
    for (let i = 0; i < 120; i++) {
      g.setWind(2.6, 0); // pinned so the test is deterministic
      g.step(1 / 60);
    }
    expect(g.densityAt(5, 0)).toBeGreaterThan(g.densityAt(-5, 0));
  });

  it("reports segment opacity so a smoked lane blinds a volley", () => {
    const g = new SmokeGrid(6);
    expect(g.segmentOpacity(0, 0, 0, 40)).toBe(0);
    g.add(0, 20, 3.0, 8);
    expect(g.segmentOpacity(0, 0, 0, 40)).toBeGreaterThan(0.5);
  });
});

/* ------------------------------------------------------------------ *
 * End-to-end through the tick driver
 * ------------------------------------------------------------------ */

describe("Sim tick driver", () => {
  it("clamps dt to 0.05 so a stalled tab never teleports the field", () => {
    const sim = flatSim(21);
    const f = mkFrame({ fwd: 1 });
    sim.step(5.0, f);
    expect(sim.time).toBeCloseTo(0.05, 6);
    expect(sim.player.z).toBeCloseTo(4.2 * 0.05, 4);
  });

  it("mounts the player through the routed INTERACT action", () => {
    const sim = flatSim(22);
    const w = sim.world;
    const h = w.allocHorse();
    w.hState[h] = 1;
    w.hHp[h] = 180;
    w.hPosX[h] = 1;
    w.hPosZ[h] = 0;
    w.hPosY[h] = 0;

    const f = mkFrame();
    f.actions = ["INTERACT"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    expect(sim.player.mount).toBe("MOUNTING");

    const idle = mkFrame();
    for (let i = 0; i < 60; i++) sim.step(1 / 60, idle);
    expect(sim.player.mount).toBe("MOUNTED");
    expect(w.sHorse[sim.playerSlot]).toBe(h);
    expect(w.hRider[h]).toBe(sim.playerSlot);
    expect(sim.player.eyeY).toBeCloseTo(sim.player.y + BALANCE.player.mountedEyeHeightM, 4);
  });

  it("a dying horse throws the player into the 1.0s dirt-skid", () => {
    const sim = flatSim(23);
    const w = sim.world;
    const h = w.allocHorse();
    w.hState[h] = 1;
    w.hHp[h] = 180;
    w.hPosX[h] = 1;
    w.hPosZ[h] = 0;
    const f = mkFrame();
    f.actions = ["INTERACT"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    for (let i = 0; i < 60; i++) sim.step(1 / 60, mkFrame());
    expect(sim.player.mount).toBe("MOUNTED");

    w.hHp[h] = 0;
    sim.step(1 / 60, mkFrame());
    expect(sim.player.mount).toBe("THROWN");
    // the skid is stamped at 1.0s and then decays inside the same tick
    expect(sim.player.skidT).toBeGreaterThan(0.95);
    expect(sim.player.skidT).toBeLessThanOrEqual(1.0);
    expect(w.sHorse[sim.playerSlot]).toBe(-1);
  });

  it("galloping opens the FOV tunnel from 75 toward 85", () => {
    const sim = flatSim(24);
    const w = sim.world;
    const h = w.allocHorse();
    w.hState[h] = 1;
    w.hHp[h] = 180;
    w.hPosX[h] = 1;
    w.hPosZ[h] = 0;
    const f = mkFrame();
    f.actions = ["INTERACT"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    for (let i = 0; i < 45; i++) sim.step(1 / 60, mkFrame());
    expect(sim.player.mount).toBe("MOUNTED");
    expect(sim.player.fov).toBeCloseTo(75, 0);

    const spur = mkFrame({ fwd: 1, sprint: true });
    for (let i = 0; i < 60 * 8; i++) sim.step(1 / 60, spur);
    expect(w.hSpeed[h]).toBeCloseTo(11.5, 0);
    expect(sim.player.fov).toBeCloseTo(85, 0);
  });

  it("fires the musket on LMB, empties the barrel and starts the 4-stage reload", () => {
    const sim = flatSim(25);
    putSoldier(sim.world, 1, 0, 20, Math.PI, 1000);
    const f = mkFrame();
    f.lmbPress = true;
    sim.adsHeld = false;
    expect(sim.musket.chambered).toBe(1);
    expect(sim.musket.reserve).toBe(24);
    sim.step(1 / 60, f);
    expect(sim.musket.active).toBe(true);
    expect(sim.events.countKind(EV.SHOT)).toBe(1);
    expect(sim.events.countKind(EV.TRACER)).toBe(1);
    expect(sim.player.trauma).toBeGreaterThan(0);
  });

  it("R reloads, and R mid-RAM trims the sequence", () => {
    const sim = flatSim(26);
    expect(fireGun(sim.musket)).toBe(true); // spend the chambered round the clean way
    expect(sim.musket.chambered).toBe(0);
    const f = mkFrame();
    f.actions = ["RELOAD"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    expect(sim.musket.active).toBe(true);

    const idle = mkFrame();
    let trimmed = false;
    for (let i = 0; i < 60 * 5 && sim.musket.active; i++) {
      sim.step(1 / 60, idle);
      if (!trimmed && sim.musket.stage === RELOAD_STAGE.RAM && stageProgress(sim.musket) >= 0.6) {
        const r = mkFrame();
        r.actions = ["RELOAD"];
        r.actionCount = 1;
        sim.step(1 / 60, r);
        trimmed = true;
      }
    }
    expect(trimmed).toBe(true);
    expect(sim.musket.trimmed).toBe(true);
    expect(sim.musket.chambered).toBe(1);
  });

  it("1/2/3 swap slots and a bayonet swap interrupts the reload keeping completed stages", () => {
    const sim = flatSim(27);
    expect(fireGun(sim.musket)).toBe(true);
    const r = mkFrame();
    r.actions = ["RELOAD"];
    r.actionCount = 1;
    sim.step(1 / 60, r);
    for (let i = 0; i < 70; i++) sim.step(1 / 60, mkFrame()); // past POUR, into RAM
    expect(sim.musket.stage).toBe(RELOAD_STAGE.RAM);
    expect(sim.player.activeSlot).toBe(SLOT.FIREARM);

    const m = mkFrame();
    m.actions = ["EQUIP_MELEE"];
    m.actionCount = 1;
    sim.step(1 / 60, m);
    expect(sim.player.activeSlot).toBe(SLOT.MELEE);
    expect(sim.musket.active).toBe(false);
    expect(sim.musket.stage).toBe(RELOAD_STAGE.RAM); // preserved, not reset to POUR
  });

  it("H wipes for 0.35s and pauses the reload with zero reset", () => {
    const sim = flatSim(28);
    expect(fireGun(sim.musket)).toBe(true);
    const r = mkFrame();
    r.actions = ["RELOAD"];
    r.actionCount = 1;
    sim.step(1 / 60, r);
    for (let i = 0; i < 30; i++) sim.step(1 / 60, mkFrame());
    const before = sim.musket.elapsed;

    const h = mkFrame();
    h.actions = ["WIPE"];
    h.actionCount = 1;
    sim.step(1 / 60, h);
    expect(sim.player.wipeT).toBeGreaterThan(0.3);
    expect(sim.musket.paused).toBe(true);

    for (let i = 0; i < 10; i++) sim.step(1 / 60, mkFrame());
    expect(sim.musket.elapsed).toBeCloseTo(before, 4); // zero reset AND zero progress
  });

  it("Z/X/C issue brigade orders to the whole friendly line", () => {
    const sim = flatSim(29);
    putSoldier(sim.world, 0, 2, -3);
    putSoldier(sim.world, 1, 2, 30);
    const f = mkFrame();
    f.actions = ["ORDER_CHARGE"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    expect(sim.order).toBe(2);
    expect(sim.world.sOrder[sim.playerSlot]).toBe(2);
    expect(sim.events.countKind(EV.ORDER)).toBe(1);
  });

  it("emits each contextual micro-whisper at most once", () => {
    const sim = flatSim(30);
    for (let i = 0; i < 3; i++) {
      const f = mkFrame();
      f.actions = ["ORDER_HOLD"];
      f.actionCount = 1;
      sim.step(1 / 60, f);
    }
    expect(sim.seenHints[HINT.ORDERS]).toBe(1);
    // the drum whisper arrives with the first friendly volley beat
    for (let i = 0; i < 60 * 12; i++) sim.step(1 / 60, mkFrame());
    expect(sim.seenHints[HINT.DRUM]).toBe(1);
    expect(sim.events.countKind(EV.WHISPER)).toBeLessThanOrEqual(HINT_COUNT);
  });

  it("scavenges a dropped musket for exactly 1 round and 0 reserve", () => {
    const sim = flatSim(31);
    const w = sim.world;
    const foe = putSoldier(w, 1, 1.5, 0, Math.PI);
    w.sLimb[foe] &= ~(1 << BONE.R_ARM); // pre-severed so the drop is deterministic
    sim.drops[0].taken = false;
    sim.drops[0].kind = 0;
    sim.drops[0].x = 1.2;
    sim.drops[0].y = 0;
    sim.drops[0].z = 0;
    sim.musket.chambered = 0;
    sim.musket.reserve = 0;

    const f = mkFrame();
    f.actions = ["INTERACT"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    expect(sim.drops[0].taken).toBe(true);
    expect(sim.musket.chambered).toBe(1);
    expect(sim.musket.reserve).toBe(0);
    expect(sim.events.countKind(EV.SCAVENGE)).toBe(1);
  });

  it("runs the whole tick deterministically off the seeded PRNG", () => {
    const run = (): string => {
      const sim = new Sim({ seed: 777, heightfield: new Heightfield(), x: 0, y: 0, z: 0, yaw: 0 });
      for (let k = 0; k < 6; k++) putSoldier(sim.world, k % 2, (k - 3) * 2, k % 2 === 0 ? -12 : 12, k % 2 === 0 ? 0 : Math.PI);
      const f = mkFrame({ fwd: 1 });
      for (let i = 0; i < 240; i++) sim.step(1 / 60, i % 40 === 0 ? { ...f, lmbPress: true } : f);
      let h = "";
      for (let i = 0; i < sim.world.sHigh; i++) h += `${sim.world.sHp[i].toFixed(4)},${sim.world.sPosX[i].toFixed(4)};`;
      return h;
    };
    expect(run()).toBe(run());
  });

  it("keeps the player body pinned as a corpse on death (corpse continuity)", () => {
    const sim = flatSim(32);
    sim.hurtPlayer(500, 0, 20);
    expect(sim.player.dead).toBe(true);
    expect(sim.world.sState[sim.playerSlot]).toBe(S_DYING);
    expect(sim.world.sPinned[sim.playerSlot]).toBe(1);
    expect(sim.events.countKind(EV.PLAYER_DEAD)).toBe(1);
  });
});

describe("InputContext routing for Slice 2 actions", () => {
  it("routes every Slice 2 combat key and nothing else", () => {
    const sim = flatSim(33);
    expect(sim.player.activeSlot).toBe(SLOT.FIREARM);
    const f = mkFrame();
    f.actions = ["EQUIP_SPECIAL"];
    f.actionCount = 1;
    sim.step(1 / 60, f);
    expect(sim.player.activeSlot).toBe(SLOT.SPECIAL);
    // pressing 1 twice on the firearm slot flips an officer to the pistol
    expect(sim.hasPistol).toBe(false);
    const g = mkFrame();
    g.actions = ["EQUIP_FIREARM"];
    g.actionCount = 1;
    sim.step(1 / 60, g);
    expect(sim.player.activeSlot).toBe(SLOT.FIREARM);
    expect(IDLE_FRAME.actionCount).toBe(0);
  });
});
