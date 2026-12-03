import { beforeEach, describe, expect, it } from "vitest";
import { BALANCE, resetBalance } from "../src/data/balance";
import { ALL_DILEMMA_IDS, getDilemmaForBattle, TENT_DILEMMAS } from "../src/data/dilemmas";
import {
  activeReplacements,
  applyOudinotWound,
  COLD_REPLACEMENTS,
  computeRelicEffects,
  CORE_MARSHAL_IDS,
  CORE_MARSHALS,
  defaultMarshalStatuses,
  isMarshalAudioMuted,
} from "../src/data/marshals";
import { VoiceAllocator } from "../src/audio/audioEngine";
import { MARENGO_TIMINGS, MarengoFSM, TentDilemmaFSM } from "../src/sim/dilemmaFSM";
import { Sim, IDLE_FRAME } from "../src/sim/stepSim";
import { reloadTotalSec, startReload } from "../src/sim/weapons";
import { requestParry } from "../src/sim/melee";

beforeEach(() => {
  resetBalance();
});

describe("Slice 5 — Marshal Cast, Cold Replacements & Balanced Relics", () => {
  it("defines all 6 Core Besties and 3 Cold Replacements without GUARDIAN_ASSIST", () => {
    expect(CORE_MARSHAL_IDS).toEqual(["LANNES", "NEY", "DAVOUT", "MURAT", "MASSENA", "BERNADOTTE"]);
    for (const id of CORE_MARSHAL_IDS) {
      expect(CORE_MARSHALS[id].hasGuardianAssist).toBe(true);
    }
    expect(COLD_REPLACEMENTS.SUCHET.hasGuardianAssist).toBe(false);
    expect(COLD_REPLACEMENTS.SOULT.hasGuardianAssist).toBe(false);
    expect(COLD_REPLACEMENTS.OUDINOT.hasGuardianAssist).toBe(false);
    expect(COLD_REPLACEMENTS.OUDINOT.neverRouts).toBe(true);
    expect(applyOudinotWound(0)).toEqual({ scars: 1, kia: false });
    expect(applyOudinotWound(1)).toEqual({ scars: 2, kia: false });
    expect(applyOudinotWound(2)).toEqual({ scars: 3, kia: true });
  });

  it("assigns Cold Replacements to vacated Core slots & mutes dead Marshal audio forever", () => {
    const statuses = defaultMarshalStatuses();
    statuses.LANNES = "KIA";
    statuses.BERNADOTTE = "DEFECTED";
    const reps = activeReplacements(statuses);
    expect(reps.map((r) => [r.vacated, r.replacement.id])).toEqual([
      ["LANNES", "SUCHET"],
      ["BERNADOTTE", "SOULT"],
    ]);
    expect(isMarshalAudioMuted("ACTIVE")).toBe(false);
    expect(isMarshalAudioMuted("SCARRED")).toBe(false);
    expect(isMarshalAudioMuted("KIA")).toBe(true);
    expect(isMarshalAudioMuted("DEFECTED")).toBe(true);

    const alloc = new VoiceAllocator();
    expect(alloc.isMarshalMuted(0)).toBe(false);
    alloc.muteMarshal(0);
    expect(alloc.isMarshalMuted(0)).toBe(true);
  });

  it("computes exact stats for all 5 balanced Relics", () => {
    const fx = computeRelicEffects(["LANNES_SABRE", "NEY_CARBINE", "DAVOUT_SPYGLASS", "MURAT_PISTOL", "MASSENA_WATCH"]);
    expect(fx.parryWindowBonusMs).toBe(15);
    expect(fx.severBonusPct).toBe(20);
    expect(fx.reloadTimeMult).toBeCloseTo(0.82, 5);
    expect(fx.spyglassZoom).toBeCloseTo(1.4, 5);
    expect(fx.spyglassSwayMult).toBeCloseTo(0.5, 5);
    expect(fx.spyglassSensScale).toBeCloseTo(1 / 1.4, 5);
    expect(fx.gallopPistolSpreadMult).toBeCloseTo(0.5, 5);
    expect(fx.rallyWindowBonusSec).toBe(3);
    expect(fx.dilemmaTimerBonusSec).toBe(3);
  });

  it("Ney's Scorched Carbine scales 4.50s -> 3.69s and respects the 2.40s hard floor", () => {
    const sim = new Sim({ seed: 101 });
    sim.addRelic("NEY_CARBINE");
    sim.musket.chambered = 0;
    sim.musket.stage = 0;
    startReload(sim.musket, false, false, BALANCE, sim.relicEffects().reloadTimeMult);
    expect(sim.musket.total).toBeCloseTo(3.69, 2);

    // Even with extreme speed multiplier + Volley Sync + Ney's Carbine, hard floor 2.40s holds
    BALANCE.reload.speedMult = 2.0;
    sim.musket.active = false;
    sim.musket.chambered = 0;
    sim.musket.stage = 0;
    startReload(sim.musket, true, false, BALANCE, sim.relicEffects().reloadTimeMult);
    expect(reloadTotalSec(sim.musket, BALANCE)).toBeGreaterThanOrEqual(2.4);
    expect(sim.musket.total).toBeCloseTo(2.4, 2);
  });

  it("physical [E] Take Baton ritual awards the fallen Marshal's Relic and final line", () => {
    const sim = new Sim({ seed: 202 });
    sim.spawnBatonDrop(sim.player.x + 1.0, sim.player.y, sim.player.z, 0); // Lannes
    sim.step(1 / 60, {
      ...IDLE_FRAME,
      actions: ["INTERACT"],
      actionCount: 1,
    });
    expect(sim.hasRelic("LANNES_SABRE")).toBe(true);
    expect(sim.lastRelicLine).toContain("Stay up, kid");

    // Lannes's Sabre adds +15ms to the 200ms Snap-Parry window -> 215ms
    requestParry(sim.world, sim.player.slot, BALANCE, sim.relicEffects().parryWindowBonusMs);
    expect(sim.world.sParry[sim.player.slot]).toBeCloseTo(0.215, 4);
  });
});

describe("Slice 5 — Timed 15s/12s TentDilemmaFSM & All 7 Dilemmas", () => {
  it("ships all 7 battles in the dilemma roster (and returns null for Marengo)", () => {
    expect(ALL_DILEMMA_IDS).toEqual(["LODI", "PYRAMIDS", "AUSTERLITZ", "JENA", "WAGRAM", "LEIPZIG", "FINALE"]);
    for (const id of ALL_DILEMMA_IDS) {
      const d = TENT_DILEMMAS[id];
      expect(d.options).toHaveLength(3);
      expect(d.baseSec === 15 || d.baseSec === 12).toBe(true);
      expect(d.timeoutBark.length).toBeGreaterThan(10);
    }
    expect(getDilemmaForBattle("MARENGO")).toBeNull();
  });

  it("starts countdown AFTER the bark, honors Extended Watch (25s) + Massena's Watch (+3s)", () => {
    const fsm = new TentDilemmaFSM();
    fsm.start("AUSTERLITZ", { extendedWatch: false, hasMassenaWatch: false, allowInterrupt: false });
    expect(fsm.phase).toBe("BARK");
    expect(fsm.totalSec).toBe(12);

    // Run #1 cannot interrupt during BARK
    expect(fsm.choose(1, "TENT_DILEMMA")).toBeNull();
    fsm.step(1.0);
    expect(fsm.phase).toBe("BARK");
    expect(fsm.remainingSec).toBe(12);

    // After bark finishes, countdown ticks down
    fsm.step(2.0);
    expect(fsm.phase).toBe("COUNTDOWN");
    fsm.step(1.5);
    expect(fsm.remainingSec).toBeCloseTo(10.5, 3);

    // Extended Watch 25s + Massena's Watch +3s => 28s
    fsm.start("WAGRAM", { extendedWatch: true, hasMassenaWatch: true });
    expect(fsm.totalSec).toBe(28);
  });

  it("supports Run #2+ Interrupt-as-Roleplay on Second 1 and enforces InputContext isolation", () => {
    const fsm = new TentDilemmaFSM();
    fsm.start("WAGRAM", { allowInterrupt: true });
    expect(fsm.phase).toBe("BARK");

    // Wrong InputContext is rejected
    expect(fsm.handleAction("DILEMMA_2", "COMBAT")).toBeNull();
    expect(fsm.phase).toBe("BARK");

    // Correct InputContext interrupts on Second 1
    const res = fsm.handleAction("DILEMMA_2", "TENT_DILEMMA");
    expect(res).not.toBeNull();
    expect(res?.interrupted).toBe(true);
    expect(res?.choiceKey).toBe(2);
    expect(res?.effect.lannesSaved).toBe(true);
    expect(res?.effect.insubordinationDelta).toBe(1);
    expect(fsm.stampWaxSeal()).toBe(true);
    expect(fsm.phase).toBe("WAX_SEAL");
  });

  it("applies active 0s timeoutFallback consequence when clock expires", () => {
    const fsm = new TentDilemmaFSM();
    fsm.start("WAGRAM");
    fsm.step(3.0); // finish bark
    expect(fsm.phase).toBe("COUNTDOWN");
    const res = fsm.step(20.0);
    expect(res).not.toBeNull();
    expect(res?.timedOut).toBe(true);
    expect(res?.choiceKey).toBe(0);
    expect(res?.effect.lannesExposed).toBe(true);
    expect(res?.effect.disableRallyAura).toBe(true);
  });
});

describe("Slice 5 — MarengoFSM (1800 Desaix Canon Interlude)", () => {
  it("runs HOLD_DITCH (45s) -> DESAIX_RELIEF (90s) -> CANON_FALL (15s invuln) -> COMPLETE with defeat disabled", () => {
    const m = new MarengoFSM();
    m.start(0, 0);
    expect(m.defeatDisabled).toBe(true);
    expect(m.phase).toBe("HOLD_DITCH");
    expect(m.respawnAnchor().maxHopRadiusM).toBe(MARENGO_TIMINGS.MAX_HOP_RADIUS_M);

    const t45 = m.step(45, 0, 0);
    expect(t45.phase).toBe("DESAIX_RELIEF");
    expect(t45.desaixInvulnerable).toBe(true);
    expect(t45.defeatDisabled).toBe(true);

    const t90 = m.step(45, 0, 0);
    expect(t90.phase).toBe("CANON_FALL");
    expect(t90.playerInvulnerable).toBe(true);
    expect(t90.napoleonKneeling).toBe(true);
    expect(t90.enemyFireScale).toBeLessThan(0.2);
    expect(m.playerInvulnT).toBeCloseTo(15, 3);

    const done = m.step(15, 0, 0);
    expect(done.phase).toBe("COMPLETE");
    expect(done.witnessedDesaix).toBe(true);
  });
});
