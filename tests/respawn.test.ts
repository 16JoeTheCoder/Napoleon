import { beforeEach, describe, expect, it } from "vitest";
import { BALANCE, resetBalance } from "../src/data/balance";
import { EV, EventRing } from "../src/sim/events";
import { MoraleContagion, WHISPER_DURATION_SEC, WhisperTracker } from "../src/sim/moraleContagion";
import {
  EPITAPH_DURATION_SEC,
  SPAWN_GRACE_SEC,
  SWOOP_DURATION_SEC,
  VENGEANCE_SURGE_SEC,
  brainTypeOf,
} from "../src/sim/possessor";
import { IDLE_FRAME, Sim, type FrameInput } from "../src/sim/stepSim";
import { HINT } from "../src/sim/types";
import { BRAIN_AI, BRAIN_PLAYER, S_ALIVE, S_CORPSE, S_DYING } from "../src/sim/worldSoA";

beforeEach(() => {
  resetBalance();
});

function makeActionFrame(action: FrameInput["actions"][number]): FrameInput {
  return {
    move: { fwd: 0, side: 0, sprint: false, ads: false, vault: false, lookDX: 0, lookDY: 0, sens: 1, busy: false },
    actions: [action],
    actionCount: 1,
    lmbPress: false,
    rmbPress: false,
    lmbHeld: false,
    rmbHeld: false,
  };
}

describe("PlayerPossessor: zero-alloc respawn, 3-tier fallback & 1.8s Smoke-Swoop", () => {
  it("Tier 1 (Own Squad): flips sBrain, pins fallen corpse, runs 1.8s swoop + 0.8s epitaph, grants pre-loaded musket + 2.0s grace + 4.0s Vengeance Surge", () => {
    const sim = new Sim({ seed: 0x401, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;
    const oldSlot = sim.player.slot;
    w.sSquad[oldSlot] = 1;

    // Two squadmates in squad 1 (one closer, one further) + one soldier in another brigade (squad 2)
    const mateNear = w.allocSoldier();
    w.sFaction[mateNear] = 0;
    w.sSquad[mateNear] = 1;
    w.sPosX[mateNear] = 3;
    w.sPosZ[mateNear] = -20;

    const mateFar = w.allocSoldier();
    w.sFaction[mateFar] = 0;
    w.sSquad[mateFar] = 1;
    w.sPosX[mateFar] = 15;
    w.sPosZ[mateFar] = -20;

    const otherBrigade = w.allocSoldier();
    w.sFaction[otherBrigade] = 0;
    w.sSquad[otherBrigade] = 2;
    w.sPosX[otherBrigade] = 1; // even closer, but different squad!
    w.sPosZ[otherBrigade] = -20;

    // Spend player's musket before death so we verify pre-loaded musket on arrival
    sim.musket.chambered = 0;
    sim.musket.reserve = 2;

    expect(brainTypeOf(w, oldSlot)).toBe("PLAYER");
    expect(brainTypeOf(w, mateNear)).toBe("AI");

    sim.hurtPlayer(500, 0, 10);
    expect(sim.player.dead).toBe(true);
    expect(w.sPinned[oldSlot]).toBe(1);

    // First step starts the 1.8s Smoke-Swoop + 0.8s epitaph
    sim.step(0.05, IDLE_FRAME);
    expect(sim.possessor.active).toBe(true);
    expect(sim.possessor.lastTier).toBe("OWN_SQUAD");
    expect(sim.possessor.targetSlot).toBe(mateNear);
    expect(sim.possessor.epitaphVisible).toBe(true);
    expect(sim.possessor.epitaph.length).toBeGreaterThan(8);
    expect(sim.cameraPose().swooping).toBe(true);

    // At t = 0.9s: still swooping, epitaph (>0.8s) has faded
    for (let k = 0; k < 17; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
    }
    expect(sim.possessor.elapsed).toBeGreaterThan(EPITAPH_DURATION_SEC);
    expect(sim.possessor.epitaphVisible).toBe(false);
    expect(sim.possessor.active).toBe(true);
    // Mid-swoop camera arcs above eye height
    expect(sim.cameraPose().y).toBeGreaterThan(sim.player.eyeY + 1.5);

    // Advance past 1.8s total swoop -> possession completes
    let spawned = false;
    for (let k = 0; k < 25; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
      if (sim.events.countKind(EV.PLAYER_SPAWN) > 0) spawned = true;
    }

    expect(spawned).toBe(true);
    expect(sim.possessor.active).toBe(false);
    expect(sim.player.dead).toBe(false);
    expect(sim.player.slot).toBe(mateNear);
    expect(w.sBrain[oldSlot]).toBe(BRAIN_AI);
    expect(w.sBrain[mateNear]).toBe(BRAIN_PLAYER);
    expect(brainTypeOf(w, mateNear)).toBe("PLAYER");
    expect(w.sPinned[oldSlot]).toBe(1); // fallen body remains pinned for Corpse Continuity
    expect(sim.musket.chambered).toBe(1); // pre-loaded musket
    expect(w.sSpawnGrace[mateNear]).toBeGreaterThan(1.5);
    expect(w.sSpawnGrace[mateNear]).toBeLessThanOrEqual(SPAWN_GRACE_SEC);
    expect(sim.possessor.vengeanceActive).toBe(true);
    expect(sim.possessor.vengeanceT).toBeGreaterThan(3.5);
    expect(sim.possessor.vengeanceT).toBeLessThanOrEqual(VENGEANCE_SURGE_SEC);
  });

  it("Tier 2 (Nearest Brigade): falls back to nearest friendly outside squad when own squad is wiped", () => {
    const sim = new Sim({ seed: 0x402, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;
    w.sSquad[sim.player.slot] = 1;

    const brigadeNear = w.allocSoldier();
    w.sFaction[brigadeNear] = 0;
    w.sSquad[brigadeNear] = 4;
    w.sPosX[brigadeNear] = 6;
    w.sPosZ[brigadeNear] = -24;

    const brigadeFar = w.allocSoldier();
    w.sFaction[brigadeFar] = 0;
    w.sSquad[brigadeFar] = 5;
    w.sPosX[brigadeFar] = 35;
    w.sPosZ[brigadeFar] = -24;

    sim.hurtPlayer(500);
    sim.step(0.05, IDLE_FRAME);
    expect(sim.possessor.lastTier).toBe("NEAREST_BRIGADE");
    expect(sim.possessor.targetSlot).toBe(brigadeNear);
  });

  it("Tier 3 (Rear Reserve): spawns a rear-reserve soldier in a reused SoA slot when no friendlies remain", () => {
    const sim = new Sim({ seed: 0x403, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;
    const oldSlot = sim.player.slot;

    // Only an enemy exists on the field
    const enemy = w.allocSoldier();
    w.sFaction[enemy] = 1;
    w.sPosX[enemy] = 0;
    w.sPosZ[enemy] = 20;

    sim.hurtPlayer(500);
    for (let k = 0; k < 40; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
    }

    expect(sim.possessor.lastTier).toBe("REAR_RESERVE");
    expect(sim.player.dead).toBe(false);
    expect(sim.player.slot).not.toBe(oldSlot);
    expect(w.sState[sim.player.slot]).toBe(S_ALIVE);
    expect(w.sBrain[sim.player.slot]).toBe(BRAIN_PLAYER);
    expect(sim.player.z).toBeLessThan(-60); // placed in the friendly rear
  });

  it("re-selects seamlessly mid-swoop if target host dies before arrival, and respects 2.0s spawn grace against artillery", () => {
    const sim = new Sim({ seed: 0x404, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;
    w.sSquad[sim.player.slot] = 1;

    const hostA = w.allocSoldier();
    w.sFaction[hostA] = 0;
    w.sSquad[hostA] = 1;
    w.sPosX[hostA] = 2;
    w.sPosZ[hostA] = -20;

    const hostB = w.allocSoldier();
    w.sFaction[hostB] = 0;
    w.sSquad[hostB] = 1;
    w.sPosX[hostB] = 8;
    w.sPosZ[hostB] = -20;

    sim.hurtPlayer(500);
    sim.step(0.05, IDLE_FRAME);
    expect(sim.possessor.targetSlot).toBe(hostA);

    // Kill hostA mid-swoop -> should jump cleanly to hostB without resetting timer
    w.sState[hostA] = S_DYING;
    sim.step(0.05, IDLE_FRAME);
    expect(sim.possessor.targetSlot).toBe(hostB);
    expect(sim.possessor.elapsed).toBeCloseTo(0.1, 4);

    // Complete swoop
    for (let k = 0; k < 36; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
    }
    expect(sim.player.slot).toBe(hostB);
    expect(w.sSpawnGrace[hostB]).toBeGreaterThan(1.5);

    // Direct cannon shell right on top of the freshly possessed player does 0 damage during spawn grace
    const hpBefore = w.sHp[hostB];
    sim.artillery.fire(hostB, 10, 40, w.sPosX[hostB], w.sPosZ[hostB], sim.hf, sim.events);
    // Advance until impact while still inside 2.0s grace
    const shell = sim.artillery.shells.find((s) => s.active)!;
    shell.flight = 0.5;
    for (let k = 0; k < 12; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
    }
    expect(w.sHp[hostB]).toBe(hpBefore);
    expect(SWOOP_DURATION_SEC).toBe(1.8);
  });

  it("pinned player corpse survives corpse-eviction while inside camera view", () => {
    const sim = new Sim({ seed: 0x405, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;
    const oldSlot = sim.player.slot;

    const mate = w.allocSoldier();
    w.sFaction[mate] = 0;
    w.sPosX[mate] = 4;
    w.sPosZ[mate] = -20;

    const unpinnedCorpse = w.allocSoldier();
    w.sFaction[unpinnedCorpse] = 1;
    w.sPosX[unpinnedCorpse] = 2;
    w.sPosZ[unpinnedCorpse] = -20;
    w.sDeathAge[unpinnedCorpse] = 10;
    w.settleCorpse(unpinnedCorpse);

    sim.hurtPlayer(500);
    for (let k = 0; k < 50; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
    }
    w.settleCorpse(oldSlot);
    w.sDeathAge[oldSlot] = 999; // much older, but pinned & in view!
    expect(w.sPinned[oldSlot]).toBe(1);

    const evicted = w.evictCorpse(sim.player.x, sim.player.z, () => true, 45);
    expect(evicted).toBe(unpinnedCorpse);
    expect(w.sState[oldSlot]).toBe(S_CORPSE);
  });
});

describe("MoraleContagion: 'THE MARSHAL IS DEAD!' rumor wave, Hat-Rally Clutch & GUARDIAN_ASSIST", () => {
  it("expands at 18 m/s up to 40m dealing -15 instant morale once per soldier, and opens 12s / 15s (Massena's Watch) rally window", () => {
    const sim = new Sim({ seed: 0x410, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;

    const near = w.allocSoldier();
    w.sFaction[near] = 0;
    w.sPosX[near] = 9; // 9m from (0,0) -> hit at 0.5s
    w.sPosZ[near] = 0;
    w.sMorale[near] = 100;

    const mid = w.allocSoldier();
    w.sFaction[mid] = 0;
    w.sPosX[mid] = 36; // 36m from (0,0) -> hit at 2.0s
    w.sPosZ[mid] = 0;
    w.sMorale[mid] = 100;

    const outOfRange = w.allocSoldier();
    w.sFaction[outOfRange] = 0;
    w.sPosX[outOfRange] = 55; // >40m -> never hit
    w.sPosZ[outOfRange] = 0;
    w.sMorale[outOfRange] = 100;

    const contagion = new MoraleContagion();
    const ev = new EventRing(64);

    // Base rally window = 12s
    contagion.triggerMarshalDown(0, 0, 0, 0, false, ev);
    expect(contagion.wave.rallyDuration).toBe(12);
    expect(contagion.rallyActive).toBe(true);
    expect(ev.countKind(EV.MARSHAL_DOWN)).toBe(1);

    // At 0.6s -> radius = 10.8m -> hits `near` (-15 -> 85), has NOT reached `mid` yet
    contagion.step(0.6, w, sim.player.slot, ev);
    expect(w.sMorale[near]).toBeCloseTo(85, 4);
    expect(w.sMorale[mid]).toBeCloseTo(100, 4);
    expect(w.sMorale[outOfRange]).toBeCloseTo(100, 4);

    // Advance another 2.0s -> radius capped at 40m -> hits `mid` ONCE, `near` NOT hit a second time, `outOfRange` untouched
    contagion.step(2.0, w, sim.player.slot, ev);
    expect(contagion.wave.radius).toBe(40);
    expect(w.sMorale[near]).toBeCloseTo(85, 4);
    expect(w.sMorale[mid]).toBeCloseTo(85, 4);
    expect(w.sMorale[outOfRange]).toBeCloseTo(100, 4);

    // Active Aide-de-Camp hat-rally clutch restores +20 morale and halts wave
    const rallied = contagion.tryRallyClutch(w, 0, 0, ev);
    expect(rallied).toBeGreaterThanOrEqual(2);
    expect(contagion.rallyActive).toBe(false);
    expect(contagion.wave.rallied).toBe(true);
    expect(w.sMorale[near]).toBeCloseTo(105, 4);
    expect(w.sMorale[mid]).toBeCloseTo(105, 4);
    expect(ev.countKind(EV.RALLY)).toBe(1);

    // Massena's Iron Pocket Watch extends rally window from 12s -> 15s
    contagion.triggerMarshalDown(0, 0, 4, 0, true, ev);
    expect(contagion.wave.rallyDuration).toBe(15);
    expect(contagion.wave.rallyT).toBe(15);
  });

  it("wires Marshal fall & Z/X/C hat-rally clutch end-to-end inside Sim", () => {
    const sim = new Sim({ seed: 0x411, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;
    sim.hasMassenaWatch = true;

    const marshal = w.allocSoldier();
    w.sFaction[marshal] = 2;
    w.sMarshal[marshal] = 0; // Lannes
    w.sPosX[marshal] = 4;
    w.sPosZ[marshal] = -20;

    const grunt = w.allocSoldier();
    w.sFaction[grunt] = 0;
    w.sPosX[grunt] = 10;
    w.sPosZ[grunt] = -20;
    w.sMorale[grunt] = 90;

    sim.triggerMarshalFall(0);
    expect(sim.contagion.rallyActive).toBe(true);
    expect(sim.contagion.wave.rallyDuration).toBe(15);

    // Step 0.5s -> rumor wave crosses grunt (6m away at 18m/s) -> morale drops by 15
    for (let k = 0; k < 10; k++) {
      sim.endFrame();
      sim.step(0.05, IDLE_FRAME);
    }
    expect(w.sMorale[grunt]).toBeLessThan(80);

    // Player hits Z (ORDER_ADVANCE) to execute the Aide-de-Camp hat-rally clutch!
    sim.endFrame();
    sim.step(0.05, makeActionFrame("ORDER_ADVANCE"));
    expect(sim.contagion.rallyActive).toBe(false);
    expect(sim.events.countKind(EV.RALLY)).toBe(1);
    expect(w.sMorale[grunt]).toBeGreaterThan(90);
  });

  it("GUARDIAN_ASSIST triggers when player HP < 30% within 35m of a living Core Marshal (+25% intercept sprint)", () => {
    const sim = new Sim({ seed: 0x412, battleId: "LODI", x: 0, z: -20 });
    const w = sim.world;

    const lannes = w.allocSoldier();
    w.sFaction[lannes] = 2;
    w.sMarshal[lannes] = 0; // Core Marshal
    w.sPosX[lannes] = 20; // 20m away (< 35m)
    w.sPosZ[lannes] = -20;

    // Healthy player (100% HP) -> no guardian assist
    sim.step(0.05, IDLE_FRAME);
    expect(sim.contagion.guardianSlot).toBe(-1);

    // Drop player HP to 20% (< 30%) -> Lannes triggers GUARDIAN_ASSIST at +25% sprint
    sim.hurtPlayer(80);
    sim.step(0.05, IDLE_FRAME);
    expect(sim.contagion.guardianSlot).toBe(lannes);
    const speed = Math.hypot(w.sVelX[lannes], w.sVelZ[lannes]);
    expect(speed).toBeCloseTo(BALANCE.player.sprintMps * 1.25, 3);
    expect(w.sVelX[lannes]).toBeLessThan(0); // sprinting toward player at x=0
  });
});

describe("Contextual 1-time Micro-Whispers (3.5s, seenHints[]) & dt <= 0.05 clamp", () => {
  it("fires each whisper at most once and round-trips seenHints serialization", () => {
    expect(WHISPER_DURATION_SEC).toBe(3.5);
    const wt = new WhisperTracker();
    const ev = new EventRing(32);

    expect(wt.trigger(HINT.WIPE, ev)).toBe(true);
    expect(wt.trigger(HINT.WIPE, ev)).toBe(false); // never fires twice
    expect(wt.trigger(HINT.DRUM, ev)).toBe(true);
    expect(ev.countKind(EV.WHISPER)).toBe(2);

    const saved = wt.exportArray();
    expect(saved).toEqual([HINT.WIPE, HINT.DRUM]);

    const wt2 = new WhisperTracker();
    wt2.importArray(saved);
    expect(wt2.hasSeen(HINT.WIPE)).toBe(true);
    expect(wt2.hasSeen(HINT.DRUM)).toBe(true);
    expect(wt2.hasSeen(HINT.MAP)).toBe(false);
    expect(wt2.trigger(HINT.WIPE, ev)).toBe(false);
  });

  it("clamps huge tab-switch dt strictly to <= 0.05s inside Sim.step()", () => {
    const sim = new Sim({ seed: 0x413, battleId: "LODI" });
    sim.step(12.5, IDLE_FRAME); // simulated 12.5s background tab pause
    expect(sim.time).toBeCloseTo(0.05, 6);
  });
});
