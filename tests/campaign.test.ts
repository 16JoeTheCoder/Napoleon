import { beforeEach, describe, expect, it } from "vitest";
import { battleIdAt, CAREER_SPINE, getBattleConfig, WAGRAM_MISSION_INDEX } from "../src/data/battles";
import { TENT_DILEMMAS } from "../src/data/dilemmas";
import {
  applyDilemmaToCampaign,
  burnCampaign,
  clearMemoryFallback,
  commitBattleOutcome,
  createNewCampaign,
  createPivot1809Campaign,
  createSkirmishCampaign,
  evaluateBattleOutcome,
  loadCampaign,
  resolveFinaleVariant,
  SAVE_KEY,
  saveCampaign,
  type StorageLike,
} from "../src/sim/campaignState";
import { DEFAULT_MODIFIERS } from "../src/sim/types";

class MemStorage implements StorageLike {
  map = new Map<string, string>();
  throwOnWrite = false;
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (this.throwOnWrite) throw new Error("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

beforeEach(() => {
  clearMemoryFallback();
});

describe("Slice 6 — 7-Battle + Marengo Career Spine & Finale Variants", () => {
  it("defines all 8 career entries and 3 distinct Finale variants (DOVER, SCHISM, WATERLOO)", () => {
    expect(CAREER_SPINE).toEqual([
      "LODI",
      "PYRAMIDS",
      "MARENGO",
      "AUSTERLITZ",
      "JENA",
      "WAGRAM",
      "LEIPZIG",
      "FINALE",
    ]);
    for (const id of CAREER_SPINE) {
      const cfg = getBattleConfig(id);
      if (id === "MARENGO") {
        expect(cfg.isInterlude).toBe(true);
        expect(cfg.defeatDisabled).toBe(true);
        expect(cfg.tacks.length).toBe(2);
      } else {
        expect(cfg.tacks.length).toBe(6);
        expect(cfg.durationLimitSec).toBe(720);
      }
    }
    expect(getBattleConfig("FINALE", "DOVER").archetype).toBe("COASTAL_CLIFF");
    expect(getBattleConfig("FINALE", "SCHISM").archetype).toBe("TWIN_RIDGES");
    expect(getBattleConfig("FINALE", "WATERLOO").archetype).toBe("TWIN_RIDGES");
    expect(getBattleConfig("FINALE", "DOVER").title).toContain("Dover");
    expect(getBattleConfig("FINALE", "SCHISM").title).toContain("Schism");
    expect(getBattleConfig("FINALE", "WATERLOO").title).toContain("Waterloo");
  });

  it("routes Battle 7 deterministically: SCHISM -> DOVER -> WATERLOO fallback", () => {
    // 1. SCHISM: lannesSurvived && insubordinationCount >= 2
    const s1 = createNewCampaign();
    s1.lannesSurvived = true;
    s1.insubordinationCount = 2;
    s1.elsterBridgeHeld = true;
    expect(resolveFinaleVariant(s1)).toBe("SCHISM");

    // 2. DOVER: elsterBridgeHeld && (coalitionBroken || lannesSurvived) && insubordination < 2
    const s2 = createNewCampaign();
    s2.elsterBridgeHeld = true;
    s2.lannesSurvived = true;
    s2.coalitionBroken = false;
    s2.insubordinationCount = 1;
    expect(resolveFinaleVariant(s2)).toBe("DOVER");

    // 3. WATERLOO fallback: elsterBridgeHeld false OR both coalitionBroken & lannesSurvived false
    const s3 = createNewCampaign();
    s3.elsterBridgeHeld = false;
    s3.lannesSurvived = true;
    s3.insubordinationCount = 1;
    expect(resolveFinaleVariant(s3)).toBe("WATERLOO");

    const s4 = createNewCampaign();
    s4.elsterBridgeHeld = true;
    s4.coalitionBroken = false;
    s4.lannesSurvived = false;
    s4.insubordinationCount = 0;
    expect(resolveFinaleVariant(s4)).toBe("WATERLOO");
  });
});

describe("Slice 6 — Win/Lose Triggers, Battle-Loss Flows & History Breaks Shockwave", () => {
  it("enforces exact Win/Lose thresholds (>=4/6 tacks for 45s, >=75% enemy rout, 100% friendly rout, 12:00 <3/6)", () => {
    // Hold 4/6 for 44s -> not won yet; 45s -> victory
    expect(
      evaluateBattleOutcome({
        battleId: "AUSTERLITZ",
        elapsedSec: 200,
        tacksHeld: 4,
        totalTacks: 6,
        continuousHoldSec: 44.9,
        enemySquadsTotal: 4,
        enemySquadsRouting: 1,
        friendlySquadsTotal: 4,
        friendlySquadsRouting: 0,
      }).ended,
    ).toBe(false);

    const winTacks = evaluateBattleOutcome({
      battleId: "AUSTERLITZ",
      elapsedSec: 200,
      tacksHeld: 4,
      totalTacks: 6,
      continuousHoldSec: 45,
      enemySquadsTotal: 4,
      enemySquadsRouting: 1,
      friendlySquadsTotal: 4,
      friendlySquadsRouting: 0,
    });
    expect(winTacks.ended).toBe(true);
    expect(winTacks.victory).toBe(true);

    // >=75% enemy rout -> victory
    const winRout = evaluateBattleOutcome({
      battleId: "LODI",
      elapsedSec: 120,
      tacksHeld: 2,
      totalTacks: 6,
      continuousHoldSec: 0,
      enemySquadsTotal: 4,
      enemySquadsRouting: 3,
      friendlySquadsTotal: 4,
      friendlySquadsRouting: 0,
    });
    expect(winRout.ended && winRout.victory).toBe(true);

    // 100% friendly rout -> defeat
    const loseRout = evaluateBattleOutcome({
      battleId: "JENA",
      elapsedSec: 180,
      tacksHeld: 3,
      totalTacks: 6,
      continuousHoldSec: 0,
      enemySquadsTotal: 4,
      enemySquadsRouting: 1,
      friendlySquadsTotal: 3,
      friendlySquadsRouting: 3,
    });
    expect(loseRout.ended).toBe(true);
    expect(loseRout.victory).toBe(false);

    // 12:00 timer expiry with <3/6 tacks -> defeat (3/6 does NOT lose on timer)
    expect(
      evaluateBattleOutcome({
        battleId: "WAGRAM",
        elapsedSec: 720,
        tacksHeld: 3,
        totalTacks: 6,
        continuousHoldSec: 0,
        enemySquadsTotal: 4,
        enemySquadsRouting: 0,
        friendlySquadsTotal: 4,
        friendlySquadsRouting: 0,
      }).ended,
    ).toBe(false);

    const loseTime = evaluateBattleOutcome({
      battleId: "WAGRAM",
      elapsedSec: 720,
      tacksHeld: 2,
      totalTacks: 6,
      continuousHoldSec: 0,
      enemySquadsTotal: 4,
      enemySquadsRouting: 0,
      friendlySquadsTotal: 4,
      friendlySquadsRouting: 0,
    });
    expect(loseTime.ended).toBe(true);
    expect(loseTime.victory).toBe(false);

    // Marengo defeat is strictly disabled even at 100% friendly rout & 12:00
    expect(
      evaluateBattleOutcome({
        battleId: "MARENGO",
        elapsedSec: 999,
        tacksHeld: 0,
        totalTacks: 2,
        continuousHoldSec: 0,
        enemySquadsTotal: 2,
        enemySquadsRouting: 0,
        friendlySquadsTotal: 2,
        friendlySquadsRouting: 2,
        marengoComplete: false,
      }).ended,
    ).toBe(false);
  });

  it("handles B5/B6 Accept Defeat historic locks, B7 Seal History, and Leipzig History Breaks shockwave", () => {
    // Wagram defeat accepted -> lannesSurvived=false, advances to Leipzig
    const c = createPivot1809Campaign();
    expect(c.missionIndex).toBe(WAGRAM_MISSION_INDEX);
    expect(c.witnessedDesaix).toBe(true); // Marengo auto-skipped

    const wLoss = commitBattleOutcome(c, { battleId: "WAGRAM", victory: false, acceptedDefeat: true, tacksHeld: 1 });
    expect(wLoss.advanced).toBe(true);
    expect(c.lannesSurvived).toBe(false);
    expect(c.marshals.LANNES).toBe("KIA");
    expect(battleIdAt(c.missionIndex)).toBe("LEIPZIG");

    // Leipzig victory with Elster held + coalitionBroken -> History Breaks shockwave -> DOVER
    const lWin = commitBattleOutcome(c, { battleId: "LEIPZIG", victory: true, tacksHeld: 5, elsterBridgeBlown: false });
    expect(lWin.historyBreaksShockwave).toBe(true);
    expect(lWin.finaleVariant).toBe("DOVER");
    expect(battleIdAt(c.missionIndex)).toBe("FINALE");

    // B7 Seal History completes career & unlocks 1809 Pivot
    const fSeal = commitBattleOutcome(c, { battleId: "FINALE", victory: false, acceptedDefeat: true, tacksHeld: 1 });
    expect(fSeal.careerComplete).toBe(true);
    expect(c.pivot1809Unlocked).toBe(true);
  });

  it("applies Wagram defy dilemma -> +1 insubordination & permanent tent scar", () => {
    const c = createPivot1809Campaign();
    applyDilemmaToCampaign(c, "WAGRAM", TENT_DILEMMAS.WAGRAM.options[1].effect);
    expect(c.insubordinationCount).toBe(1);
    expect(c.tentScars).toContain("WAGRAM_LANNES_SCAR");
    expect(c.bonds.length).toBe(1);
  });
});

describe("Slice 6 — Versioned Save/Load (napoleon_fps_save_v1) & Sandbox Skirmish Guard", () => {
  it("persists Career state, handles quota errors gracefully, and burns cleanly", () => {
    const store = new MemStorage();
    const c = createNewCampaign();
    c.missionIndex = 3;
    c.coalitionBroken = true;
    c.relics.push("LANNES_SABRE");

    expect(saveCampaign(c, store)).toBe(true);
    expect(store.getItem(SAVE_KEY)).not.toBeNull();

    const loaded = loadCampaign(store);
    expect(loaded).not.toBeNull();
    expect(loaded?.missionIndex).toBe(3);
    expect(loaded?.coalitionBroken).toBe(true);
    expect(loaded?.relics).toEqual(["LANNES_SABRE"]);

    // Storage throws QuotaExceeded -> falls back to in-memory without throwing
    store.throwOnWrite = true;
    c.missionIndex = 4;
    expect(saveCampaign(c, store)).toBe(false);

    // Burn deletes save
    store.throwOnWrite = false;
    burnCampaign(store);
    expect(loadCampaign(store)).toBeNull();
  });

  it("Sandbox Skirmish sets persistWrites = false so saveCampaign() is a strict no-op", () => {
    const store = new MemStorage();
    const career = createNewCampaign();
    career.missionIndex = 4;
    saveCampaign(career, store);

    const sk = createSkirmishCampaign({
      battleId: "FINALE",
      finaleVariant: "DOVER",
      rank: "MARSHAL",
      brutality: "REDUCED",
      modifiers: { ...DEFAULT_MODIFIERS, extraSquads: 2 },
    });
    expect(sk.persistWrites).toBe(false);
    expect(resolveFinaleVariant(sk)).toBe("DOVER");
    expect(saveCampaign(sk, store)).toBe(false);

    // Active Career save remains completely untouched
    const reloaded = loadCampaign(store);
    expect(reloaded?.missionIndex).toBe(4);
    expect(reloaded?.persistWrites).toBe(true);
  });
});
