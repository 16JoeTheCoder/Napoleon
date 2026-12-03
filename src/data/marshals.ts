// 6 Core Besties + Berthier + Napoleon + Desaix + 3 Cold Replacements (Suchet, Soult, Oudinot),
// all 5 balanced Relics, BondMemory tracking, and Permanent Audio Subtraction helpers.
// Pure TypeScript — zero three / window / DOM / Math.random.
import type { BattleId, CoreMarshalId, MarshalStatus } from "../sim/types";

export type ReplacementMarshalId = "SUCHET" | "SOULT" | "OUDINOT";
export type SupportCharacterId = "BERTHIER" | "NAPOLEON" | "DESAIX";
export type RelicId =
  | "LANNES_SABRE"
  | "NEY_CARBINE"
  | "DAVOUT_SPYGLASS"
  | "MURAT_PISTOL"
  | "MASSENA_WATCH";

export type TentHabit =
  | "SLAP_BESIDE_PLAYER"
  | "SHOVE_FORWARD"
  | "SQUARE_NEATLY"
  | "SLAM_CENTER"
  | "NUDGE_FLANK"
  | "SLIDE_REARWARD"
  | "COLD_STILL";

export interface CoreMarshalDef {
  id: CoreMarshalId;
  index: number; // 0..5 — matches WorldSoA.sMarshal and audioEngine MARSHAL_STINGERS
  name: string;
  epithet: string;
  silhouette: string;
  audioCue: string;
  tentHabit: TentHabit;
  tentHabitDesc: string;
  relicId: RelicId | null;
  relicName: string | null;
  relicSummary: string;
  finalLine: string;
  hasGuardianAssist: boolean;
  coatHex: number;
  accentHex: number;
}

export interface ReplacementMarshalDef {
  id: ReplacementMarshalId;
  name: string;
  epithet: string;
  silhouette: string;
  audioCue: "cold_snare";
  hasGuardianAssist: false;
  quirkSummary: string;
  squadReloadBonusPct: number;
  startingAmmoBonusPct: number;
  extraArtillerySalvos: number;
  refusesRearguardHold: boolean;
  docksFavorOnFlankSlip: boolean;
  scarsBeforeKia: number;
  neverRouts: boolean;
  coatHex: number;
  accentHex: number;
}

export interface SupportCharacterDef {
  id: SupportCharacterId;
  name: string;
  title: string;
  silhouette: string;
  audioCue: string;
  role: string;
}

export interface RelicEffects {
  parryWindowBonusMs: number;
  severBonusPct: number;
  reloadTimeMult: number; // 0.82 with Ney's Scorched Carbine (4.50s -> 3.69s, floor 2.40s)
  spyglassZoom: number; // 1.4x with Davout's Brass Spyglass (1.0 base multiplier)
  spyglassSwayMult: number; // 0.5 with Davout's Brass Spyglass
  spyglassSensScale: number; // 1 / 1.4 while zoomed with Davout's Brass Spyglass
  eagleGlintDeg: number; // 3.0 base, 5.5 wider with Davout's Brass Spyglass
  gallopPistolSpreadMult: number; // 0.5 (2x gallop accuracy) with Murat's Ornate Flintlock Pistol
  rallyWindowBonusSec: number; // +3s (12s -> 15s) with Massena's Iron Pocket Watch
  dilemmaTimerBonusSec: number; // +3s on timed Tent dilemmas with Massena's Iron Pocket Watch
}

export interface BondMemory {
  battleId: BattleId;
  marshalId: CoreMarshalId;
  delta: number;
  tag: string;
  note: string;
}

export const CORE_MARSHAL_IDS: readonly CoreMarshalId[] = [
  "LANNES",
  "NEY",
  "DAVOUT",
  "MURAT",
  "MASSENA",
  "BERNADOTTE",
] as const;

export const REPLACEMENT_IDS: readonly ReplacementMarshalId[] = [
  "SUCHET",
  "SOULT",
  "OUDINOT",
] as const;

export const CORE_MARSHALS: Record<CoreMarshalId, CoreMarshalDef> = {
  LANNES: {
    id: "LANNES",
    index: 0,
    name: "Jean Lannes",
    epithet: "The Heart",
    silhouette: "Dusty plain bicorne, torn cuff, crimson sash",
    audioCue: "lannes_horn",
    tentHabit: "SLAP_BESIDE_PLAYER",
    tentHabitDesc: "Slaps your wooden block beside his on the hardest tack",
    relicId: "LANNES_SABRE",
    relicName: "Lannes's Notched Sabre",
    relicSummary: "+15ms Snap-Parry span, +20% sever chance",
    finalLine: "Stay up, kid. Don't let him waste us.",
    hasGuardianAssist: true,
    coatHex: 0x1b2b5c,
    accentHex: 0xb82222,
  },
  NEY: {
    id: "NEY",
    index: 1,
    name: "Michel Ney",
    epithet: "The Red Lion",
    silhouette: "Bright ginger hair, soot-blackened bicorne",
    audioCue: "ney_whistle",
    tentHabit: "SHOVE_FORWARD",
    tentHabitDesc: "Paces and shoves his piece straight forward",
    relicId: "NEY_CARBINE",
    relicName: "Ney's Scorched Carbine",
    relicSummary: "0.82x reload across all 4 stages (4.50s -> 3.69s, floor 2.40s)",
    finalLine: "Tell the Old Guard... forward.",
    hasGuardianAssist: true,
    coatHex: 0x1c284f,
    accentHex: 0xc96528,
  },
  DAVOUT: {
    id: "DAVOUT",
    index: 2,
    name: "Louis-Nicolas Davout",
    epithet: "Iron Marshal",
    silhouette: "Round brass spectacles, buttoned dark-blue coat",
    audioCue: "davout_snare",
    tentHabit: "SQUARE_NEATLY",
    tentHabitDesc: "Squares every block precisely; glares at Bernadotte",
    relicId: "DAVOUT_SPYGLASS",
    relicName: "Davout's Brass Spyglass",
    relicSummary: "1.4x zoom, half sway, 1/1.4 zoomed sens, wider Eagle glint",
    finalLine: "Hold the ridge. Count the guns.",
    hasGuardianAssist: true,
    coatHex: 0x121b38,
    accentHex: 0xc9a23a,
  },
  MURAT: {
    id: "MURAT",
    index: 3,
    name: "Joachim Murat",
    epithet: "Cavalry King",
    silhouette: "Massive white ostrich plume, gold dolman",
    audioCue: "murat_spurs",
    tentHabit: "SLAM_CENTER",
    tentHabitDesc: "Physically slams his cavalry dead-center",
    relicId: "MURAT_PISTOL",
    relicName: "Murat's Ornate Flintlock Pistol",
    relicSummary: "2x gallop pistol accuracy",
    finalLine: "My plume... don't let them take it.",
    hasGuardianAssist: true,
    coatHex: 0x26447a,
    accentHex: 0xf4f0e4,
  },
  MASSENA: {
    id: "MASSENA",
    index: 4,
    name: "Andre Massena",
    epithet: "Old Fox",
    silhouette: "Slouched hat, heavy cloak, scarred cheek band",
    audioCue: "massena_stomp",
    tentHabit: "NUDGE_FLANK",
    tentHabitDesc: "Calmly nudges reserves to cover your flank",
    relicId: "MASSENA_WATCH",
    relicName: "Massena's Iron Pocket Watch",
    relicSummary: "+3s Rally Clutch timer (12s -> 15s) & +3s timed Tent watch",
    finalLine: "Still standing... good enough.",
    hasGuardianAssist: true,
    coatHex: 0x1a223b,
    accentHex: 0x8a7d60,
  },
  BERNADOTTE: {
    id: "BERNADOTTE",
    index: 5,
    name: "Jean-Baptiste Bernadotte",
    epithet: "The Viper",
    silhouette: "Immaculate pale sash, un-mudded cuffs",
    audioCue: "bernadotte_snap",
    tentHabit: "SLIDE_REARWARD",
    tentHabitDesc: "Subtly slides his block rearward when you look away",
    relicId: null,
    relicName: null,
    relicSummary: "Defects at Jena/Leipzig — rival boss",
    finalLine: "I chose to live. Did you?",
    hasGuardianAssist: true,
    coatHex: 0x283558,
    accentHex: 0xd9d2b8,
  },
};

export const COLD_REPLACEMENTS: Record<ReplacementMarshalId, ReplacementMarshalDef> = {
  SUCHET: {
    id: "SUCHET",
    name: "Louis-Gabriel Suchet",
    epithet: "The Cold Surgeon",
    silhouette: "Spotless coat, zero jokes; calls dead friends 'expenditure'",
    audioCue: "cold_snare",
    hasGuardianAssist: false,
    quirkSummary: "Zero disobedience, +15% squad reload/cohesion, +20% starting ammo; no GUARDIAN_ASSIST",
    squadReloadBonusPct: 15,
    startingAmmoBonusPct: 20,
    extraArtillerySalvos: 0,
    refusesRearguardHold: false,
    docksFavorOnFlankSlip: false,
    scarsBeforeKia: 1,
    neverRouts: false,
    coatHex: 0x1d2538,
    accentHex: 0x7a808c,
  },
  SOULT: {
    id: "SOULT",
    name: "Nicolas Soult",
    epithet: "The Vulture",
    silhouette: "Hoards cannons, eyes the throne; stands half a step back",
    audioCue: "cold_snare",
    hasGuardianAssist: false,
    quirkSummary: "+1 artillery salvo + wider recon, refuses REARGUARD_HOLD, docks favor on flank slip",
    squadReloadBonusPct: 0,
    startingAmmoBonusPct: 0,
    extraArtillerySalvos: 1,
    refusesRearguardHold: true,
    docksFavorOnFlankSlip: true,
    scarsBeforeKia: 1,
    neverRouts: false,
    coatHex: 0x222633,
    accentHex: 0x99884a,
  },
  OUDINOT: {
    id: "OUDINOT",
    name: "Nicolas Oudinot",
    epithet: "The 34-Scar Fatalist",
    silhouette: "Bandaged head-to-toe; marches straight into canister",
    audioCue: "cold_snare",
    hasGuardianAssist: false,
    quirkSummary: "Takes 2 Scars before KIA and never routs; frontal grinder, zero flanking finesse",
    squadReloadBonusPct: 0,
    startingAmmoBonusPct: 0,
    extraArtillerySalvos: 0,
    refusesRearguardHold: false,
    docksFavorOnFlankSlip: false,
    scarsBeforeKia: 2,
    neverRouts: true,
    coatHex: 0x242126,
    accentHex: 0xb0a594,
  },
};

export const SUPPORT_CAST: Record<SupportCharacterId, SupportCharacterDef> = {
  BERTHIER: {
    id: "BERTHIER",
    name: "Louis-Alexandre Berthier",
    title: "Chief of Staff",
    silhouette: "Quill behind ear, leather dispatch satchel",
    audioCue: "cold_snare",
    role: "Anchors the wax seal & dispatches; if scarred, paper map smudge degrades ETA",
  },
  NAPOLEON: {
    id: "NAPOLEON",
    name: "Napoleon Bonaparte",
    title: "Consul -> Emperor",
    silhouette: "Sideways black bicorne, plain grey greatcoat",
    audioCue: "drum",
    role: "Dead silence + 1 deep Imperial Guard bass-drum thump; slams impossible dispatches onto the wood",
  },
  DESAIX: {
    id: "DESAIX",
    name: "General Louis Desaix",
    title: "Marengo Canon Anchor",
    silhouette: "Dusty campaign coat, worn tricolore sash",
    audioCue: "lannes_horn",
    role: "Charges in to save your broken line at Marengo (1800) and falls mid-sentence",
  },
};

export function marshalIndexOf(id: CoreMarshalId): number {
  return CORE_MARSHALS[id].index;
}

export function marshalByIndex(idx: number): CoreMarshalDef | null {
  if (idx < 0 || idx >= CORE_MARSHAL_IDS.length) return null;
  return CORE_MARSHALS[CORE_MARSHAL_IDS[idx]];
}

export function relicForMarshalIndex(idx: number): RelicId | null {
  const m = marshalByIndex(idx);
  return m ? m.relicId : null;
}

export function defaultMarshalStatuses(): Record<CoreMarshalId, MarshalStatus> {
  return {
    LANNES: "ACTIVE",
    NEY: "ACTIVE",
    DAVOUT: "ACTIVE",
    MURAT: "ACTIVE",
    MASSENA: "ACTIVE",
    BERNADOTTE: "ACTIVE",
  };
}

/** Permanent Audio Subtraction: once a Core Marshal dies (or defects), their signature cue is muted forever. */
export function isMarshalAudioMuted(status: MarshalStatus): boolean {
  return status === "KIA" || status === "DEFECTED";
}

/**
 * Assign one of the 3 Cold Replacements (Suchet, Soult, Oudinot) to each vacated Core Bestie slot.
 * Preserves the dead friend's empty spot (black-ribboned baton) on the 3D Planning Table.
 */
export function activeReplacements(
  statuses: Readonly<Record<CoreMarshalId, MarshalStatus>>,
): Array<{ vacated: CoreMarshalId; replacement: ReplacementMarshalDef }> {
  const out: Array<{ vacated: CoreMarshalId; replacement: ReplacementMarshalDef }> = [];
  let rIdx = 0;
  for (const id of CORE_MARSHAL_IDS) {
    const st = statuses[id];
    if ((st === "KIA" || st === "DEFECTED") && rIdx < REPLACEMENT_IDS.length) {
      out.push({ vacated: id, replacement: COLD_REPLACEMENTS[REPLACEMENT_IDS[rIdx]] });
      rIdx++;
    }
  }
  return out;
}

/** Aggregate live combat/tent modifiers from all carried Marshal Relics. */
export function computeRelicEffects(relics: Iterable<RelicId>): RelicEffects {
  const set = new Set<RelicId>(relics);
  const hasDavout = set.has("DAVOUT_SPYGLASS");
  const hasLannes = set.has("LANNES_SABRE");
  const hasNey = set.has("NEY_CARBINE");
  const hasMurat = set.has("MURAT_PISTOL");
  const hasMassena = set.has("MASSENA_WATCH");
  return {
    parryWindowBonusMs: hasLannes ? 15 : 0,
    severBonusPct: hasLannes ? 20 : 0,
    reloadTimeMult: hasNey ? 0.82 : 1.0,
    spyglassZoom: hasDavout ? 1.4 : 1.0,
    spyglassSwayMult: hasDavout ? 0.5 : 1.0,
    spyglassSensScale: hasDavout ? 1 / 1.4 : 1.0,
    eagleGlintDeg: hasDavout ? 5.5 : 3.0,
    gallopPistolSpreadMult: hasMurat ? 0.5 : 1.0,
    rallyWindowBonusSec: hasMassena ? 3 : 0,
    dilemmaTimerBonusSec: hasMassena ? 3 : 0,
  };
}

/** Oudinot takes 2 scars before KIA; every other officer falls on fatal wound or 2nd scar. */
export function applyOudinotWound(currentScars: number): { scars: number; kia: boolean } {
  const next = currentScars + 1;
  return { scars: next, kia: next > COLD_REPLACEMENTS.OUDINOT.scarsBeforeKia };
}
