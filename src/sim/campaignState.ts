// CampaignState Fate Ledger, deterministic Battle 7 Finale routing (SCHISM / DOVER / WATERLOO),
// standard Win/Lose triggers, 1809 Pivot Bookmark, Sandbox Skirmish persistWrites=false guard,
// and versioned save/load (napoleon_fps_save_v1) via injected StorageLike (zero DOM coupling).
// Pure TypeScript — zero three / window / document / Math.random / storage globals.
import { battleIdAt, CAREER_SPINE, getBattleConfig, missionIndexOf, WAGRAM_MISSION_INDEX } from "../data/battles";
import { defaultMarshalStatuses, type BondMemory, type RelicId } from "../data/marshals";
import type { DilemmaEffect } from "../data/dilemmas";
import type { BattleId, CoreMarshalId, FinaleVariant, MarshalStatus, Rank, SkirmishConfig } from "./types";

export const SAVE_KEY = "napoleon_fps_save_v1";
export const SAVE_SCHEMA_VERSION = 1;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CampaignSettings {
  mouseSens: number;
  masterVolume: number;
  brutality: "FULL" | "REDUCED";
  extendedWatch: boolean;
  qualityTier: "LOW" | "MED" | "HIGH";
}

export interface CampaignState {
  schemaVersion: 1;
  persistWrites: boolean; // false in Sandbox Skirmish Mode (saveCampaign() strict no-op)
  missionIndex: number; // 0..7 along CAREER_SPINE
  rank: Rank;
  witnessedDesaix: boolean;
  coalitionBroken: boolean;
  lannesSurvived: boolean;
  elsterBridgeHeld: boolean;
  insubordinationCount: number;
  napoleonFavor: number;
  marshals: Record<CoreMarshalId, MarshalStatus>;
  trenchMatesAlive: [boolean, boolean, boolean];
  tentScars: string[];
  relics: RelicId[];
  bonds: BondMemory[];
  veterans: number;
  pivot1809Unlocked: boolean;
  seenHints: number[];
  settings: CampaignSettings;
  skirmishFinaleVariant?: FinaleVariant;
}

export const DEFAULT_SETTINGS: CampaignSettings = {
  mouseSens: 1.0,
  masterVolume: 0.8,
  brutality: "FULL",
  extendedWatch: false,
  qualityTier: "MED",
};

/** Create a fresh 1796 Bridge of Lodi Career state. */
export function createNewCampaign(
  opts: { pivot1809Unlocked?: boolean; seenHints?: number[]; settings?: Partial<CampaignSettings> } = {},
): CampaignState {
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    persistWrites: true,
    missionIndex: 0,
    rank: "GRUNT",
    witnessedDesaix: false,
    coalitionBroken: false,
    lannesSurvived: true,
    elsterBridgeHeld: false,
    insubordinationCount: 0,
    napoleonFavor: 0,
    marshals: defaultMarshalStatuses(),
    trenchMatesAlive: [true, true, true],
    tentScars: [],
    relics: [],
    bonds: [],
    veterans: 0,
    pivot1809Unlocked: opts.pivot1809Unlocked === true,
    seenHints: opts.seenHints ? opts.seenHints.slice() : [],
    settings: { ...DEFAULT_SETTINGS, ...(opts.settings ?? {}) },
  };
}

/** 1809 Pivot Bookmark: jumps straight to Wagram -> Leipzig -> Finale (auto-skips Marengo). */
export function createPivot1809Campaign(
  opts: { seenHints?: number[]; settings?: Partial<CampaignSettings> } = {},
): CampaignState {
  const s = createNewCampaign({ pivot1809Unlocked: true, seenHints: opts.seenHints, settings: opts.settings });
  s.missionIndex = WAGRAM_MISSION_INDEX; // Wagram (1809)
  s.rank = "GENERAL";
  s.witnessedDesaix = true; // Auto-skipped on 1809 Bookmark
  s.coalitionBroken = true;
  s.marshals.BERNADOTTE = "DEFECTED";
  s.veterans = 3;
  return s;
}

/** Ephemeral Sandbox Skirmish state: `persistWrites = false` so active Career is never touched. */
export function createSkirmishCampaign(cfg: SkirmishConfig, settings?: Partial<CampaignSettings>): CampaignState {
  const s = createNewCampaign({ settings });
  s.persistWrites = false;
  s.missionIndex = Math.max(0, missionIndexOf(cfg.battleId));
  s.rank = cfg.rank;
  s.settings.brutality = cfg.brutality;
  s.skirmishFinaleVariant = cfg.finaleVariant;
  return s;
}

/**
 * Deterministic Battle 7 Finale Routing (exact spec 03):
 *   1. SCHISM (Paris, 1814): `lannesSurvived && insubordinationCount >= 2`
 *   2. DOVER (Cliffs of Dover, 1814): `elsterBridgeHeld && (coalitionBroken || lannesSurvived)` (and insubordination < 2)
 *   3. WATERLOO (Waterloo, 1815): Fallback historic twilight path
 */
export function resolveFinaleVariant(state: Readonly<CampaignState>): FinaleVariant {
  if (!state.persistWrites && state.skirmishFinaleVariant) {
    return state.skirmishFinaleVariant;
  }
  if (state.lannesSurvived && state.insubordinationCount >= 2) return "SCHISM";
  if (state.elsterBridgeHeld && (state.coalitionBroken || state.lannesSurvived)) return "DOVER";
  return "WATERLOO";
}

/** Current battle configuration for a CampaignState. */
export function currentBattleConfig(state: Readonly<CampaignState>) {
  const id = battleIdAt(state.missionIndex);
  return getBattleConfig(id, resolveFinaleVariant(state));
}

/** Apply resolved TentDilemma flags, bonds, and insubordination to CampaignState. */
export function applyDilemmaToCampaign(state: CampaignState, battleId: BattleId, fx: DilemmaEffect): void {
  state.insubordinationCount = Math.max(0, state.insubordinationCount + fx.insubordinationDelta);
  state.napoleonFavor += fx.napoleonFavorDelta;
  for (const b of fx.bondDeltas) {
    state.bonds.push({
      battleId,
      marshalId: b.marshalId,
      delta: b.delta,
      tag: b.tag,
      note: b.note,
    });
  }
  if (battleId === "WAGRAM" && fx.lannesSaved && !state.tentScars.includes("WAGRAM_LANNES_SCAR")) {
    state.tentScars.push("WAGRAM_LANNES_SCAR");
  }
}

/* ------------------------------------------------------------------ *
 * Win / Lose Triggers & 60ms "History Breaks" Shockwave
 * ------------------------------------------------------------------ */

export interface BattleEvalInput {
  battleId: BattleId;
  elapsedSec: number;
  tacksHeld: number;
  totalTacks: number;
  /** Seconds player has continuously held >= 4/6 brass tacks. */
  continuousHoldSec: number;
  enemySquadsTotal: number;
  enemySquadsRouting: number;
  friendlySquadsTotal: number;
  friendlySquadsRouting: number;
  marengoComplete?: boolean;
}

export interface BattleEvalResult {
  ended: boolean;
  victory: boolean;
  reason: string;
}

export const WIN_TACKS_REQUIRED = 4;
export const WIN_HOLD_SEC = 45;
export const WIN_ENEMY_ROUT_FRAC = 0.75;
export const LOSE_TIME_LIMIT_SEC = 720; // 12:00
export const LOSE_MIN_TACKS = 3;
export const HISTORY_BREAKS_SHOCKWAVE_MS = 60;

/**
 * Pure deterministic Win/Lose evaluator matching spec 03:
 *   - Marengo: defeat disabled; wins strictly when Desaix Canon Interlude completes.
 *   - Battles 1-7 Win: hold >= 4/6 brass tacks continuously for 45s OR rout >= 75% of enemy squads.
 *   - Battles 1-7 Lose: 100% of friendly squads rout OR 12:00 timer expires holding < 3/6 tacks.
 */
export function evaluateBattleOutcome(inp: BattleEvalInput): BattleEvalResult {
  if (inp.battleId === "MARENGO") {
    if (inp.marengoComplete) {
      return { ended: true, victory: true, reason: "Desaix fell in the mud — Marengo is won." };
    }
    return { ended: false, victory: false, reason: "" };
  }

  if (inp.tacksHeld >= WIN_TACKS_REQUIRED && inp.continuousHoldSec >= WIN_HOLD_SEC) {
    return { ended: true, victory: true, reason: `Held ${inp.tacksHeld}/${inp.totalTacks} brass tacks for 45 seconds.` };
  }
  if (inp.enemySquadsTotal > 0 && inp.enemySquadsRouting / inp.enemySquadsTotal >= WIN_ENEMY_ROUT_FRAC) {
    return { ended: true, victory: true, reason: "Enemy line shattered (>=75% routed)." };
  }
  if (inp.friendlySquadsTotal > 0 && inp.friendlySquadsRouting >= inp.friendlySquadsTotal) {
    return { ended: true, victory: false, reason: "100% of friendly squads routed." };
  }
  if (inp.elapsedSec >= LOSE_TIME_LIMIT_SEC && inp.tacksHeld < LOSE_MIN_TACKS) {
    return { ended: true, victory: false, reason: "12:00 battle clock expired with fewer than 3/6 brass tacks held." };
  }
  return { ended: false, victory: false, reason: "" };
}

export interface BattleResultReport {
  battleId: BattleId;
  victory: boolean;
  acceptedDefeat?: boolean;
  tacksHeld: number;
  lannesDiedInBattle?: boolean;
  elsterBridgeBlown?: boolean;
  relicsCollected?: RelicId[];
}

export interface BattleTransitionOutcome {
  advanced: boolean;
  careerComplete: boolean;
  historyBreaksShockwave: boolean;
  nextBattleId: BattleId;
  finaleVariant: FinaleVariant;
}

/**
 * Commit a battle result (win or B5/B6 accept-defeat) into CampaignState and advance missionIndex.
 * Returns whether the 60ms "History Breaks" shockwave triggers (Leipzig Pivot victory).
 */
export function commitBattleOutcome(state: CampaignState, rep: BattleResultReport): BattleTransitionOutcome {
  if (rep.relicsCollected) {
    for (const r of rep.relicsCollected) {
      if (!state.relics.includes(r)) state.relics.push(r);
    }
  }

  let historyBreaksShockwave = false;
  let advanced = false;
  let careerComplete = false;

  if (rep.battleId === "MARENGO") {
    state.witnessedDesaix = true;
    advanced = true;
  } else if (rep.victory) {
    state.veterans++;
    if ((rep.battleId === "AUSTERLITZ" || rep.battleId === "JENA") && rep.tacksHeld >= WIN_TACKS_REQUIRED) {
      state.coalitionBroken = true;
    }
    if (rep.battleId === "JENA") {
      state.marshals.BERNADOTTE = "DEFECTED";
    }
    if (rep.battleId === "WAGRAM") {
      if (rep.lannesDiedInBattle) {
        state.lannesSurvived = false;
        state.marshals.LANNES = "KIA";
      } else {
        state.lannesSurvived = true;
      }
      state.pivot1809Unlocked = true;
    }
    if (rep.battleId === "LEIPZIG") {
      state.elsterBridgeHeld = !rep.elsterBridgeBlown;
      if (state.elsterBridgeHeld && (state.coalitionBroken || state.lannesSurvived)) {
        historyBreaksShockwave = true;
      }
    }
    if (rep.battleId === "FINALE") {
      state.pivot1809Unlocked = true;
      careerComplete = true;
    } else {
      advanced = true;
    }
  } else if (rep.acceptedDefeat) {
    // Battles 5-6 (Wagram & Leipzig): Accept Defeat -> Advance auto-locks historic-collapse flags
    if (rep.battleId === "WAGRAM") {
      state.lannesSurvived = false;
      state.marshals.LANNES = "KIA";
      state.pivot1809Unlocked = true;
      advanced = true;
    } else if (rep.battleId === "LEIPZIG") {
      state.elsterBridgeHeld = false;
      advanced = true;
    } else if (rep.battleId === "FINALE") {
      // Battle 7 [SEAL HISTORY]
      state.pivot1809Unlocked = true;
      careerComplete = true;
    }
  }

  if (advanced && state.missionIndex < CAREER_SPINE.length - 1) {
    state.missionIndex++;
    const nextCfg = getBattleConfig(battleIdAt(state.missionIndex), resolveFinaleVariant(state));
    state.rank = nextCfg.rank;
  }

  return {
    advanced,
    careerComplete,
    historyBreaksShockwave,
    nextBattleId: battleIdAt(state.missionIndex),
    finaleVariant: resolveFinaleVariant(state),
  };
}

/* ------------------------------------------------------------------ *
 * Versioned Storage (napoleon_fps_save_v1) with try/catch + Memory Fallback
 * ------------------------------------------------------------------ */

let memoryFallback: string | null = null;

export function clearMemoryFallback(): void {
  memoryFallback = null;
}

/**
 * Save Career state to storage (or in-memory fallback if storage is blocked/quota-exceeded).
 * STRICT NO-OP when `state.persistWrites === false` (Sandbox Skirmish Mode).
 */
export function saveCampaign(state: Readonly<CampaignState>, storage: StorageLike | null): boolean {
  if (!state.persistWrites) return false;
  const serialized = JSON.stringify({ ...state, schemaVersion: SAVE_SCHEMA_VERSION });
  if (!storage) {
    memoryFallback = serialized;
    return true;
  }
  try {
    storage.setItem(SAVE_KEY, serialized);
    memoryFallback = null;
    return true;
  } catch {
    memoryFallback = serialized;
    return false;
  }
}

export function loadCampaign(storage: StorageLike | null): CampaignState | null {
  let raw: string | null = null;
  if (storage) {
    try {
      raw = storage.getItem(SAVE_KEY);
    } catch {
      raw = memoryFallback;
    }
  } else {
    raw = memoryFallback;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CampaignState>;
    if (!parsed || parsed.schemaVersion !== SAVE_SCHEMA_VERSION) return null;
    const base = createNewCampaign();
    return {
      ...base,
      ...parsed,
      schemaVersion: SAVE_SCHEMA_VERSION,
      persistWrites: true,
      marshals: { ...base.marshals, ...(parsed.marshals ?? {}) },
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      trenchMatesAlive: Array.isArray(parsed.trenchMatesAlive) && parsed.trenchMatesAlive.length === 3
        ? [Boolean(parsed.trenchMatesAlive[0]), Boolean(parsed.trenchMatesAlive[1]), Boolean(parsed.trenchMatesAlive[2])]
        : base.trenchMatesAlive,
      tentScars: Array.isArray(parsed.tentScars) ? parsed.tentScars.slice() : [],
      relics: Array.isArray(parsed.relics) ? parsed.relics.slice() : [],
      bonds: Array.isArray(parsed.bonds) ? parsed.bonds.slice() : [],
      seenHints: Array.isArray(parsed.seenHints) ? parsed.seenHints.slice() : [],
    };
  } catch {
    return null;
  }
}

export function burnCampaign(storage: StorageLike | null): void {
  memoryFallback = null;
  if (!storage) return;
  try {
    storage.removeItem(SAVE_KEY);
  } catch {
    // ignore blocked storage
  }
}
