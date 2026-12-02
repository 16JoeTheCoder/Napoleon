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

/* ------------------------------------------------------------------ *
 * Slice 2 — combat enums
 * ------------------------------------------------------------------ */

/** Equip slots, addressed by the canonical `1 / 2 / 3` keys. */
export const SLOT = { FIREARM: 0, MELEE: 1, SPECIAL: 2 } as const;
export type SlotId = (typeof SLOT)[keyof typeof SLOT];

/** Officer pistol is a FIREARM-slot alternate; SABRE covers bayonet-on-musket too. */
export const WEAPON = { NONE: 0, MUSKET: 1, PISTOL: 2, SABRE: 3, SPECIAL: 4 } as const;
export type WeaponId = (typeof WEAPON)[keyof typeof WEAPON];

export const SPECIAL = { WHISTLE: 0, SPYGLASS: 1, BATON: 2 } as const;
export type SpecialId = (typeof SPECIAL)[keyof typeof SPECIAL];

/** Musket 4-stage resumable reload. Index == number of completed stages. */
export const RELOAD_STAGE = { POUR: 0, RAM: 1, PRIME: 2, READY: 3, DONE: 4 } as const;
export const RELOAD_STAGE_NAMES = ["POUR", "RAM", "PRIME", "READY"] as const;
export type ReloadStageName = (typeof RELOAD_STAGE_NAMES)[number];

export const MELEE_PHASE = { IDLE: 0, WINDUP: 1, ACTIVE: 2, RECOVERY: 3 } as const;
export const MELEE_KIND = { BAYONET: 0, SABRE: 1 } as const;
export type MeleeKind = (typeof MELEE_KIND)[keyof typeof MELEE_KIND];

/** 4 kinematic horse gaits; index matches `BALANCE.horses.gaitSpeeds`. */
export const GAIT = { IDLE: 0, TROT: 1, CANTER: 2, GALLOP: 3 } as const;
export type GaitId = (typeof GAIT)[keyof typeof GAIT];

export type MountState = "ON_FOOT" | "MOUNTING" | "MOUNTED" | "DISMOUNTING" | "THROWN";

export type MoraleState = "STEADY" | "WAVERING" | "ROUTING";

export const ORDER = { ADVANCE: 0, HOLD: 1, CHARGE: 2 } as const;
export type OrderId = (typeof ORDER)[keyof typeof ORDER];

/** Contextual 1-time micro-whispers (persisted in `seenHints[]`). */
export const HINT = { WIPE: 0, DRUM: 1, TAKE: 2, MAP: 3, ORDERS: 4 } as const;
export const HINT_COUNT = 5;

export const HITMARK = { WHITE: 0, KILL: 1 } as const;

/** Hit zones returned by the hitscan / volley-cone solvers. */
export const ZONE = { NONE: 0, LIMB: 1, TORSO: 2, HEAD: 3 } as const;
export type ZoneId = (typeof ZONE)[keyof typeof ZONE];

/** Low-poly soldier capsule used by every ballistic solver (metres, feet at `sPosY`). */
export const BODY_RADIUS = 0.34;
export const BODY_HEIGHT = 1.75;
export const HEAD_MIN_Y = 1.45;
export const TORSO_MIN_Y = 0.85;
