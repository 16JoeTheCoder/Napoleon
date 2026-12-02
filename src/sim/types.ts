// Pure shared data types, enums and the strict InputContext contract.
// NO three / window / DOM / Math.random in src/sim or src/data.

export type InputContext = "MENU" | "TENT_DILEMMA" | "COMBAT" | "PAUSED";
export type SessionMode = "CAMPAIGN" | "SKIRMISH";
export type FinaleVariant = "WATERLOO" | "DOVER" | "SCHISM";
export type Rank = "GRUNT" | "CAPTAIN" | "GENERAL" | "MARSHAL";
export type BattleId =
  | "LODI"
  | "PYRAMIDS"
  | "MARENGO"
  | "AUSTERLITZ"
  | "JENA"
  | "WAGRAM"
  | "LEIPZIG"
  | "FINALE";

export type CoreMarshalId = "LANNES" | "NEY" | "DAVOUT" | "MURAT" | "MASSENA" | "BERNADOTTE";
export type MarshalStatus = "ACTIVE" | "SCARRED" | "KIA" | "DEFECTED";

export interface BattleStartModifiers {
  extraSquads: number; // 0..4 additional friendly squads
  artillerySalvos: number; // extra cannon salvos on the enemy
  startingMorale: number; // added to starting morale (-20..+20)
  weather: "DEFAULT" | "CLEAR" | "RAIN" | "FOG";
  ammo: "DEFAULT" | "PLENTY" | "SCARCE";
}

export interface SkirmishConfig {
  battleId: BattleId;
  finaleVariant?: FinaleVariant;
  rank: Rank;
  brutality: "FULL" | "REDUCED";
  modifiers: BattleStartModifiers;
}

export const DEFAULT_MODIFIERS: BattleStartModifiers = {
  extraSquads: 0,
  artillerySalvos: 0,
  startingMorale: 0,
  weather: "DEFAULT",
  ammo: "DEFAULT",
};

/** Canonical player actions produced by the pure key router. */
export type Action =
  | "MOVE_FWD"
  | "MOVE_BACK"
  | "MOVE_LEFT"
  | "MOVE_RIGHT"
  | "SPRINT"
  | "VAULT"
  | "EQUIP_FIREARM"
  | "EQUIP_MELEE"
  | "EQUIP_SPECIAL"
  | "ORDER_ADVANCE"
  | "ORDER_HOLD"
  | "ORDER_CHARGE"
  | "RELOAD"
  | "INTERACT"
  | "MAP"
  | "WIPE"
  | "BAYONET_QUICK"
  | "PAUSE"
  | "ADMIN"
  | "DILEMMA_1"
  | "DILEMMA_2"
  | "DILEMMA_3"
  | "DILEMMA_INTERRUPT"
  | "CONFIRM";

export const SOLDIER_SLOTS = 550;
export const LIVE_SOLDIERS = 400;
export const CORPSE_SLOTS = 150;
export const HORSE_SLOTS = 40;

/** limbMask bits: bit index == boneId. */
export const BONE = {
  TORSO: 0,
  HEAD: 1,
  L_ARM: 2,
  R_ARM: 3,
  L_LEG: 4,
  R_LEG: 5,
  WEAPON: 6,
} as const;
export const ALL_LIMBS = 0b1111111;

export const ANIM = {
  IDLE: 0,
  MARCH: 1,
  RELOAD: 2,
  BAYONET: 3,
  FALL: 4,
  WOUNDED_CLUTCH: 5,
  MOUNTED: 6,
  COMMAND_POINT: 7,
} as const;

export const HORSE_ANIM = { IDLE: 0, TROT: 1, GALLOP: 2, FALL: 3 } as const;

export const FACTION = { FRENCH: 0, ENEMY: 1 } as const;
