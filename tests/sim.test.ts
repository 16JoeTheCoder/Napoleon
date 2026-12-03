import { beforeEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { BALANCE, patchBalance, resetBalance } from "../src/data/balance";
import { PLAYER_BUS, VoiceAllocator, WORLD_VOICE_COUNT } from "../src/audio/audioEngine";
import { BARK_FILES } from "../src/audio/voiceBank";
import { GibPoolSim } from "../src/render/gibPools";
import { clearMarks, markAll, markRange } from "../src/render/markRange";
import { SAFE_CENTER_RADIUS_FRAC, sampleOuterRing } from "../src/render/screenSplatter";
import { GoreBudget } from "../src/sim/ballistics";
import { EV, EventRing } from "../src/sim/events";
import { FormationTree } from "../src/sim/formationTree";
import { PROP_KIND, PROP_STATE, PropWorld } from "../src/sim/props";
import { HASH_CELL_M, HASH_DIM, SpatialHash } from "../src/sim/spatialHash";
import { IDLE_FRAME, Sim } from "../src/sim/stepSim";
import { generateHeightfield } from "../src/sim/terrain";
import { ORDER } from "../src/sim/types";
import { WorldSoA } from "../src/sim/worldSoA";

beforeEach(() => {
  resetBalance();
});

describe("SpatialHash (4m, 64x64)", () => {
  it("uses 4m cells over a 64x64 grid and queries exact radii", () => {
    expect(HASH_CELL_M).toBe(4);
    expect(HASH_DIM).toBe(64);

    const w = new WorldSoA();
    const hash = new SpatialHash();
    const a = w.allocSoldier();
    w.sFaction[a] = 0;
    w.sPosX[a] = 10;
    w.sPosZ[a] = 10;

    const b = w.allocSoldier();
    w.sFaction[b] = 1;
    w.sPosX[b] = 13;
    w.sPosZ[b] = 10; // 3m away

    const c = w.allocSoldier();
    w.sFaction[c] = 1;
    w.sPosX[c] = 30;
    w.sPosZ[c] = 10; // 20m away

    hash.rebuild(w);
    expect(hash.insertedCount).toBe(3);

    const out = new Int16Array(16);
    const nNear = hash.queryRadius(w, 10, 10, 5, out, a, 0);
    expect(nNear).toBe(1);
    expect(out[0]).toBe(b);

    const nWide = hash.queryRadius(w, 10, 10, 25, out, a, 0);
    expect(nWide).toBe(2);
    expect(hash.nearestEnemy(w, 10, 10, 25, 0, a)).toBe(b);
  });

  it("honors Fallen Eagle 2.5x aggro weight in nearestEnemy()", () => {
    const w = new WorldSoA();
    const hash = new SpatialHash();

    const normal = w.allocSoldier();
    w.sFaction[normal] = 0;
    w.sPosX[normal] = 0;
    w.sPosZ[normal] = 10;
    w.sAggro[normal] = 1;

    const eagle = w.allocSoldier();
    w.sFaction[eagle] = 0;
    w.sPosX[eagle] = 0;
    w.sPosZ[eagle] = 18; // further away physically, but 2.5x aggro pulls effective dist to 7.2m
    w.sAggro[eagle] = BALANCE.morale.eagleAggroMult;

    hash.rebuild(w);
    expect(hash.nearestEnemy(w, 0, 0, 30, 1)).toBe(eagle);
  });
});

describe("FormationTree (Wing -> Division -> Squad, 4Hz pathing, 15Hz 4-bucket AI, Rayless Volleys)", () => {
  it("propagates brigade orders down Wing -> Division -> Squad into SoA", () => {
    const w = new WorldSoA();
    const fm = new FormationTree();
    const wing = fm.addNode("WING", 0);
    const div = fm.addNode("DIVISION", 0, wing.id);
    const sq = fm.addNode("SQUAD", 0, div.id, { x: 0, z: -20 });

    const s0 = w.allocSoldier();
    const s1 = w.allocSoldier();
    w.sFaction[s0] = 0;
    w.sFaction[s1] = 0;
    fm.assignSoldier(w, s0, sq.id, 0);
    fm.assignSoldier(w, s1, sq.id, 1);

    fm.setNodeOrder(wing.id, ORDER.CHARGE, w);
    expect(wing.order).toBe(ORDER.CHARGE);
    expect(div.order).toBe(ORDER.CHARGE);
    expect(sq.order).toBe(ORDER.CHARGE);
    expect(w.sOrder[s0]).toBe(ORDER.CHARGE);
    expect(w.sOrder[s1]).toBe(ORDER.CHARGE);
  });

  it("advances squads at 4Hz, evaluates 4 AI buckets at 15Hz, and fires 6.5s / 0.25s rippled volleys", () => {
    const sim = new Sim({ seed: 0x333, battleId: "LODI", x: 0, z: -60 });
    const w = sim.world;
    const fm = sim.formations;

    const frSq = fm.addNode("SQUAD", 0, -1, { x: 0, z: -24, yaw: 0, files: 6, order: ORDER.ADVANCE, volleyCd: 0.4 });
    const enSq = fm.addNode("SQUAD", 1, -1, { x: 0, z: 24, yaw: Math.PI, files: 6, order: ORDER.HOLD, volleyCd: 10 });

    const frSlots: number[] = [];
    const pos = { x: 0, z: 0 };
    for (let k = 0; k < 12; k++) {
      const i = w.allocSoldier();
      fm.slotWorldPos(frSq, k, pos);
      w.sFaction[i] = 0;
      fm.assignSoldier(w, i, frSq.id, k);
      w.sPosX[i] = pos.x;
      w.sPosZ[i] = pos.z;
      w.sPosY[i] = sim.hf.heightAt(pos.x, pos.z);
      w.sChambered[i] = 1;
      frSlots.push(i);
    }
    for (let k = 0; k < 12; k++) {
      const i = w.allocSoldier();
      fm.slotWorldPos(enSq, k, pos);
      w.sFaction[i] = 1;
      fm.assignSoldier(w, i, enSq.id, k);
      w.sPosX[i] = pos.x;
      w.sPosZ[i] = pos.z;
      w.sPosY[i] = sim.hf.heightAt(pos.x, pos.z);
      w.sChambered[i] = 1;
    }

    const startZ = frSq.z;
    let sawVolley = false;
    let sawFeu = false;

    // step 1.0s at 60Hz (60 steps)
    for (let t = 0; t < 60; t++) {
      sim.step(1 / 60, IDLE_FRAME);
      if (sim.events.countKind(EV.VOLLEY) > 0) sawVolley = true;
      if (sim.events.countKind(EV.FEU) > 0) sawFeu = true;
      sim.endFrame();
    }

    expect(fm.pathTicks).toBeGreaterThanOrEqual(15);
    expect(fm.aiBucketTicks).toBeGreaterThanOrEqual(58);
    expect(sawVolley).toBe(true);
    expect(sawFeu).toBe(true);
    // Squad advanced toward the enemy line
    expect(frSq.z).toBeGreaterThan(startZ + 0.5);

    // Verify 6.5s AI reload + 0.25s rank ripple (rank 1 reloads 0.25s longer than rank 0)
    const rank0 = frSlots[0];
    const rank1 = frSlots[6];
    expect(w.sReload[rank0]).toBeGreaterThan(4.5);
    expect(w.sReload[rank1] - w.sReload[rank0]).toBeCloseTo(BALANCE.weapons.aiRippleSec, 1);
  });
});

describe("GibPoolSim contiguous awake prefix + markRange helper", () => {
  it("maintains contiguous awake prefix [0..awakeCount) via swap-with-last on settle", () => {
    const pool = new GibPoolSim(16);
    // Spawn 4 gibs: first 2 barely moving near ground, last 2 launched high
    pool.spawn(0, 0.06, 0, 0.02, 0, 0.02, 0);
    pool.spawn(1, 0.06, 0, 0.02, 0, 0.02, 1);
    pool.spawn(2, 3.0, 0, 1.0, 6.0, 1.0, 0);
    pool.spawn(3, 3.0, 0, -1.0, 6.0, 1.0, 1);

    expect(pool.awakeCount).toBe(4);
    expect(pool.usedCount).toBe(4);

    const flat = (): number => 0;
    const upload1 = pool.step(0.05, flat);
    // The 2 slow ground gibs settled and swapped behind awakeCount; the 2 airborne gibs remain in [0..2)
    expect(upload1).toBe(4);
    expect(pool.awakeCount).toBe(2);
    expect(pool.usedCount).toBe(4);
    expect(pool.py[0]).toBeGreaterThan(1.0);
    expect(pool.py[1]).toBeGreaterThan(1.0);
    // Sleeping gibs at indices 2 & 3 have zero velocity
    expect(pool.vx[2]).toBe(0);
    expect(pool.vx[3]).toBe(0);

    // Next step uploads ONLY [0..2) instead of all 4 slots!
    const upload2 = pool.step(0.05, flat);
    expect(upload2).toBe(2);

    // Step until all settle -> awakeCount hits 0 -> subsequent upload is 0 floats
    for (let k = 0; k < 200; k++) pool.step(0.05, flat);
    expect(pool.awakeCount).toBe(0);
    expect(pool.usedCount).toBe(4);
    expect(pool.step(0.05, flat)).toBe(0);
  });

  it("markRange sets exact float offset/count and clearMarks clears ranges", () => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(16 * 10), 16);
    markRange(attr, 2, 5);
    expect(attr.updateRanges).toEqual([{ start: 32, count: 80 }]);

    clearMarks(attr);
    expect(attr.updateRanges).toEqual([]);

    markRange(attr, 0, 0);
    expect(attr.updateRanges).toEqual([]);

    markAll(attr);
    expect(attr.updateRanges).toEqual([]);
  });
});

describe("RG8 heightmap encoding & 2-State Snap-Shatter props", () => {
  it("RG8 encode/decode matches CPU heightAt() across slopes within 0.002m", () => {
    const hf = generateHeightfield("RIVER_BRIDGE", 0x10d1);
    const rg8 = hf.encodeRG8();
    expect(rg8.length).toBe(hf.n * hf.n * 2);
    for (let x = -90; x <= 90; x += 15) {
      for (let z = -90; z <= 90; z += 15) {
        const cpu = hf.heightAt(x + 0.37, z - 0.61);
        const gpu = hf.heightFromRG8(rg8, x + 0.37, z - 0.61);
        expect(Math.abs(cpu - gpu)).toBeLessThan(0.002);
      }
    }
  });

  it("shatters INTACT props to RUINED on cannonball impact and emits EV.PROP_BREAK", () => {
    const props = new PropWorld();
    const ev = new EventRing(64);
    const fence = props.add(PROP_KIND.WOODEN_FENCE, 10, 0, 10, 0);
    const barn = props.add(PROP_KIND.VILLAGE_BARN, -40, 0, -40, 0);

    expect(props.state[fence]).toBe(PROP_STATE.INTACT);
    expect(props.intactCount()).toBe(2);

    const broken = props.damageRadius(11, 10, 9.0, 220, ev);
    expect(broken).toBe(1);
    expect(props.state[fence]).toBe(PROP_STATE.RUINED);
    expect(props.state[barn]).toBe(PROP_STATE.INTACT);
    expect(props.ruinedCount()).toBe(1);
    expect(ev.countKind(EV.PROP_BREAK)).toBe(1);
  });
});

describe("GoreBudget cap (18/12/12) + player-first reservation (2/2/2) + ScreenSplatter safe zone", () => {
  it("reserves 2/2/2 strictly for the player even when AI floods the tick", () => {
    const budget = new GoreBudget();
    budget.begin();
    // AI requests massive gore -> capped at 16/10/10 leaving 2/2/2 for player
    const ai = budget.request(false, 40, 30, 30);
    expect(ai.gibs).toBe(16);
    expect(ai.bursts).toBe(10);
    expect(ai.decals).toBe(10);

    // Player still gets full 2/2/2 reservation
    const pl = budget.request(true, 2, 2, 2);
    expect(pl.gibs).toBe(2);
    expect(pl.bursts).toBe(2);
    expect(pl.decals).toBe(2);

    // Reduced mode zeros gibs with zero reallocation
    patchBalance({ gore: { reducedMode: true } });
    budget.begin();
    const red = budget.request(true, 4, 2, 1);
    expect(red.gibs).toBe(0);
    expect(red.bursts).toBe(2);
  });

  it("ScreenSplatter keeps 35% radial center strictly clear", () => {
    expect(SAFE_CENTER_RADIUS_FRAC).toBe(0.35);
    for (let i = 0; i < 100; i++) {
      const [nx, ny] = sampleOuterRing((i * 0.37) % 1, (i * 0.19) % 1);
      // normalized distance in [-1..+1] space from center (0.5, 0.5)
      const rNorm = Math.hypot((nx - 0.5) * 2, (ny - 0.5) * 2);
      expect(rNorm).toBeGreaterThanOrEqual(SAFE_CENTER_RADIUS_FRAC);
    }
  });
});

describe("16-Voice Partitioned Audio Allocator & VoiceBank", () => {
  it("enforces 4 un-stealable Player/UX buses, 12 distance-stolen World voices, and 40% cannon duck", () => {
    const alloc = new VoiceAllocator(WORLD_VOICE_COUNT);
    expect(alloc.playerBusCount).toBe(4);
    expect(alloc.worldSlots.length).toBe(12);
    expect(Object.keys(BARK_FILES)).toEqual(["feu", "en_avant", "chargez", "hold_the_line", "marshal_is_down"]);

    // Fill all 12 world slots at distances 10..120m
    for (let i = 0; i < 12; i++) {
      const slot = alloc.allocateWorld(1.0, 2.0, (i + 1) * 10, "musket");
      expect(slot).toBe(i);
    }
    expect(alloc.activeWorldCount(1.5)).toBe(12);

    // A distant sound (200m) is rejected because all 12 active voices are closer
    expect(alloc.allocateWorld(1.5, 1.0, 200, "musket")).toBe(-1);

    // A close sound (5m) steals slot 11 (the farthest active voice at 120m)
    expect(alloc.allocateWorld(1.5, 1.0, 5, "cannon")).toBe(11);
    expect(alloc.worldSlots[11].dist).toBe(5);

    // Player buses are always un-stealable
    expect(alloc.allocatePlayerBus(PLAYER_BUS.HITMARK_PARRY)).toBe(PLAYER_BUS.HITMARK_PARRY);

    // Cannon at 0m ducks World bus by 40% (gain -> 0.60), then recovers over time
    const ducked = alloc.triggerCannonDuck(0);
    expect(ducked).toBeCloseTo(0.6, 4);
    for (let k = 0; k < 20; k++) alloc.stepDuck(0.1);
    expect(alloc.worldDuckGain).toBe(1.0);

    // Permanent Marshal audio subtraction
    expect(alloc.isMarshalMuted(0)).toBe(false);
    alloc.muteMarshal(0);
    expect(alloc.isMarshalMuted(0)).toBe(true);
  });
});
