// Complete 7-Battle + Marengo (1800) Interlude Career Spine + 3 Battle 7 Finale variants
// (DOVER / SCHISM / WATERLOO). Pure TypeScript — zero three / window / DOM / Math.random.
import type { Archetype } from "../sim/terrain";
import type { BattleId, CoreMarshalId, FinaleVariant, Rank } from "../sim/types";

export interface BattleEnvSpec {
  sky: number;
  ground: number;
  fog: number;
  sun: number;
  sunDir: [number, number, number];
  fogNear: number;
  fogFar: number;
  groundColor: number;
  hemiSky: number;
}

export interface EnemyUniformSpec {
  coat: number;
  collar: number;
  facings: number;
  plume: number;
  trousers: number;
  label: string;
}

export interface TacticalNodeDef {
  id: number;
  name: string;
  x: number;
  z: number;
  initialOwner: "FRENCH" | "ENEMY" | "CONTESTED";
}

export interface BattleConfig {
  id: BattleId;
  finaleVariant?: FinaleVariant;
  missionIndex: number; // 0..7
  title: string;
  year: number;
  theater: string;
  rank: Rank;
  archetype: Archetype;
  seed: number;
  isInterlude: boolean;
  defeatDisabled: boolean;
  hasPlanningTable: boolean;
  durationLimitSec: number; // 720s (12:00) for standard battles, 105s for Marengo
  env: BattleEnvSpec;
  enemyUniform: EnemyUniformSpec;
  tacks: TacticalNodeDef[];
  friendlySquads: number;
  enemySquads: number;
  horses: number;
  marshalsPresent: CoreMarshalId[];
  signatureDesc: string;
}

export const CAREER_SPINE: readonly BattleId[] = [
  "LODI",
  "PYRAMIDS",
  "MARENGO",
  "AUSTERLITZ",
  "JENA",
  "WAGRAM",
  "LEIPZIG",
  "FINALE",
] as const;

export const WAGRAM_MISSION_INDEX = 5;

const AUSTRIAN_UNIFORM: EnemyUniformSpec = {
  coat: 0xe3dfd2,
  collar: 0x262626,
  facings: 0xb02828,
  plume: 0x1a1a1a,
  trousers: 0xd9d4c4,
  label: "Austrian Line",
};

const MAMLUK_UNIFORM: EnemyUniformSpec = {
  coat: 0xb52b20,
  collar: 0xd9a838,
  facings: 0xf0e6c8,
  plume: 0xf7f2e4,
  trousers: 0xe8d9b5,
  label: "Mamluk Cavalry",
};

const PRUSSIAN_UNIFORM: EnemyUniformSpec = {
  coat: 0x182540,
  collar: 0xb02626,
  facings: 0xd8d2c0,
  plume: 0xf2f2f2,
  trousers: 0xd4cfc0,
  label: "Prussian Line",
};

const COALITION_UNIFORM: EnemyUniformSpec = {
  coat: 0x23422a,
  collar: 0xa82525,
  facings: 0xdad4c2,
  plume: 0x191919,
  trousers: 0xd8d3c5,
  label: "Coalition Forces",
};

const BRITISH_UNIFORM: EnemyUniformSpec = {
  coat: 0xa81e1e,
  collar: 0x1a284c,
  facings: 0xefe9d8,
  plume: 0xf5f5f5,
  trousers: 0xcfc9bc,
  label: "British Redcoats",
};

const OLD_GUARD_UNIFORM: EnemyUniformSpec = {
  coat: 0x101830,
  collar: 0xb82424,
  facings: 0xe8e2d0,
  plume: 0xb82424,
  trousers: 0xe8e2d0,
  label: "Davout's Old Guard",
};

const BASE_BATTLES: Record<Exclude<BattleId, "FINALE">, BattleConfig> = {
  LODI: {
    id: "LODI",
    missionIndex: 0,
    title: "Bridge of Lodi",
    year: 1796,
    theater: "Italy",
    rank: "GRUNT",
    archetype: "RIVER_BRIDGE",
    seed: 0x1796,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: false,
    durationLimitSec: 720,
    env: {
      sky: 0xc8a97e,
      ground: 0x6b563a,
      fog: 0xd1b894,
      sun: 0xffe4b0,
      sunDir: [0.55, 0.72, 0.35],
      fogNear: 55,
      fogFar: 380,
      groundColor: 0x7b723f,
      hemiSky: 0xd4ba92,
    },
    enemyUniform: AUSTRIAN_UNIFORM,
    tacks: [
      { id: 0, name: "Stone Bridge", x: 0, z: 0, initialOwner: "CONTESTED" },
      { id: 1, name: "North Mill", x: -34, z: 36, initialOwner: "ENEMY" },
      { id: 2, name: "West Orchard", x: -40, z: -26, initialOwner: "FRENCH" },
      { id: 3, name: "Sunken Lane", x: 34, z: -22, initialOwner: "FRENCH" },
      { id: 4, name: "East Battery", x: 38, z: 32, initialOwner: "ENEMY" },
      { id: 5, name: "Church Square", x: 0, z: 58, initialOwner: "ENEMY" },
    ],
    friendlySquads: 2,
    enemySquads: 2,
    horses: 6,
    marshalsPresent: ["LANNES"],
    signatureDesc: "Charge into Austrian canister shot across the narrow stone bridge beside young Lannes.",
  },

  PYRAMIDS: {
    id: "PYRAMIDS",
    missionIndex: 1,
    title: "Battle of the Pyramids",
    year: 1798,
    theater: "Egypt",
    rank: "CAPTAIN",
    archetype: "DUNES",
    seed: 0x1798,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: false,
    durationLimitSec: 720,
    env: {
      sky: 0x4c9be0,
      ground: 0xb8944c,
      fog: 0xe6cb8a,
      sun: 0xfff3c8,
      sunDir: [0.35, 0.92, 0.2],
      fogNear: 65,
      fogFar: 420,
      groundColor: 0xd4b162,
      hemiSky: 0x6cb4ee,
    },
    enemyUniform: MAMLUK_UNIFORM,
    tacks: [
      { id: 0, name: "Center Square", x: 0, z: -8, initialOwner: "FRENCH" },
      { id: 1, name: "Mudbrick Village", x: -36, z: 24, initialOwner: "ENEMY" },
      { id: 2, name: "Nile Bank", x: 46, z: -18, initialOwner: "FRENCH" },
      { id: 3, name: "West Dune", x: -42, z: -28, initialOwner: "CONTESTED" },
      { id: 4, name: "Palm Oasis", x: 36, z: 28, initialOwner: "ENEMY" },
      { id: 5, name: "Mamluk Ridge", x: 0, z: 56, initialOwner: "ENEMY" },
    ],
    friendlySquads: 3,
    enemySquads: 3,
    horses: 10,
    marshalsPresent: ["LANNES", "MURAT"],
    signatureDesc: "Hold an Infantry Square against charging Mamluk cavalry on blazing golden sand.",
  },

  MARENGO: {
    id: "MARENGO",
    missionIndex: 2,
    title: "Marengo — Desaix Interlude",
    year: 1800,
    theater: "Northern Italy",
    rank: "CAPTAIN",
    archetype: "TWIN_RIDGES",
    seed: 0x1800,
    isInterlude: true,
    defeatDisabled: true,
    hasPlanningTable: false,
    durationLimitSec: 105,
    env: {
      sky: 0x6b5d69,
      ground: 0x453b31,
      fog: 0x807276,
      sun: 0xe69f73,
      sunDir: [-0.6, 0.35, 0.5],
      fogNear: 24,
      fogFar: 135,
      groundColor: 0x5c523b,
      hemiSky: 0x7c6b75,
    },
    enemyUniform: AUSTRIAN_UNIFORM,
    tacks: [
      { id: 0, name: "Sunken Ditch", x: 0, z: -6, initialOwner: "FRENCH" },
      { id: 1, name: "Farmhouse Yard", x: 18, z: 22, initialOwner: "ENEMY" },
    ],
    friendlySquads: 2,
    enemySquads: 2,
    horses: 4,
    marshalsPresent: ["LANNES"],
    signatureDesc: "Hold the sunken ditch until Desaix charges in — witness Bonaparte weep in the mud.",
  },

  AUSTERLITZ: {
    id: "AUSTERLITZ",
    missionIndex: 3,
    title: "Battle of Austerlitz",
    year: 1805,
    theater: "Moravia",
    rank: "CAPTAIN",
    archetype: "PLATEAU_POND",
    seed: 0x1805,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: false,
    durationLimitSec: 720,
    env: {
      sky: 0xc2b8a3,
      ground: 0x696457,
      fog: 0xd4cbb6,
      sun: 0xffdf99,
      sunDir: [0.65, 0.42, -0.45],
      fogNear: 28,
      fogFar: 260,
      groundColor: 0x76785d,
      hemiSky: 0xc9bfa8,
    },
    enemyUniform: COALITION_UNIFORM,
    tacks: [
      { id: 0, name: "Pratzen Crest", x: 0, z: -42, initialOwner: "ENEMY" },
      { id: 1, name: "South Pond", x: 0, z: 54, initialOwner: "CONTESTED" },
      { id: 2, name: "North Barn", x: -36, z: -26, initialOwner: "ENEMY" },
      { id: 3, name: "Sunken Lane", x: 34, z: -10, initialOwner: "FRENCH" },
      { id: 4, name: "East Redoubt", x: 42, z: -38, initialOwner: "ENEMY" },
      { id: 5, name: "Staging Ridge", x: -24, z: 24, initialOwner: "FRENCH" },
    ],
    friendlySquads: 3,
    enemySquads: 3,
    horses: 8,
    marshalsPresent: ["LANNES", "DAVOUT", "MURAT"],
    signatureDesc: "March blind up the Pratzen fog beside Davout and Lannes as dawn breaks gold.",
  },

  JENA: {
    id: "JENA",
    missionIndex: 4,
    title: "Jena-Auerstedt",
    year: 1806,
    theater: "Saxony",
    rank: "GENERAL",
    archetype: "CLIFF_CROSSROADS",
    seed: 0x1806,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: false,
    durationLimitSec: 720,
    env: {
      sky: 0xb89668,
      ground: 0x5c4b34,
      fog: 0xc7a77b,
      sun: 0xffcf88,
      sunDir: [0.4, 0.55, 0.6],
      fogNear: 26,
      fogFar: 240,
      groundColor: 0x6b603b,
      hemiSky: 0xc4a274,
    },
    enemyUniform: PRUSSIAN_UNIFORM,
    tacks: [
      { id: 0, name: "Plateau Lip", x: 0, z: -30, initialOwner: "CONTESTED" },
      { id: 1, name: "West Barn", x: -38, z: -8, initialOwner: "FRENCH" },
      { id: 2, name: "Church Square", x: 26, z: 10, initialOwner: "FRENCH" },
      { id: 3, name: "Sunken Road", x: 0, z: 16, initialOwner: "CONTESTED" },
      { id: 4, name: "Ravine Bridge", x: -34, z: 38, initialOwner: "ENEMY" },
      { id: 5, name: "Battery Hill", x: 36, z: 44, initialOwner: "ENEMY" },
    ],
    friendlySquads: 3,
    enemySquads: 4,
    horses: 8,
    marshalsPresent: ["DAVOUT", "NEY", "BERNADOTTE"],
    signatureDesc: "Hold a burning village beside Davout at 2-to-1 odds as Bernadotte marches away.",
  },

  WAGRAM: {
    id: "WAGRAM",
    missionIndex: 5,
    title: "Battle of Wagram",
    year: 1809,
    theater: "Danube Plain",
    rank: "GENERAL",
    archetype: "RIVER_PLAIN_RIDGE",
    seed: 0x1809,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: true,
    durationLimitSec: 720,
    env: {
      sky: 0x67727d,
      ground: 0x42453c,
      fog: 0x77818a,
      sun: 0xc2ccd4,
      sunDir: [0.25, 0.78, 0.45],
      fogNear: 38,
      fogFar: 290,
      groundColor: 0x4e573e,
      hemiSky: 0x74808c,
    },
    enemyUniform: AUSTRIAN_UNIFORM,
    tacks: [
      { id: 0, name: "West Bridge", x: -36, z: -12, initialOwner: "FRENCH" },
      { id: 1, name: "East Bridge", x: 22, z: -6, initialOwner: "CONTESTED" },
      { id: 2, name: "Mill Barn", x: -24, z: 22, initialOwner: "FRENCH" },
      { id: 3, name: "Center Redoubt", x: 0, z: -56, initialOwner: "ENEMY" },
      { id: 4, name: "Steeple Town", x: 38, z: -48, initialOwner: "ENEMY" },
      { id: 5, name: "Flank Ridge", x: -42, z: -58, initialOwner: "ENEMY" },
    ],
    friendlySquads: 4,
    enemySquads: 4,
    horses: 10,
    marshalsPresent: ["LANNES", "DAVOUT", "MASSENA", "BERNADOTTE"],
    signatureDesc: "Rain and the 100-gun Grand Battery. Hold East Bridge to save Lannes — or lose him forever.",
  },

  LEIPZIG: {
    id: "LEIPZIG",
    missionIndex: 6,
    title: "Leipzig — Battle of Nations",
    year: 1813,
    theater: "Saxony",
    rank: "MARSHAL",
    archetype: "BOWL_ROADS",
    seed: 0x1813,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: true,
    durationLimitSec: 720,
    env: {
      sky: 0x6e5648,
      ground: 0x3b312a,
      fog: 0x7d6557,
      sun: 0xe89b68,
      sunDir: [-0.55, 0.35, 0.6],
      fogNear: 32,
      fogFar: 270,
      groundColor: 0x4f4434,
      hemiSky: 0x7d6557,
    },
    enemyUniform: COALITION_UNIFORM,
    tacks: [
      { id: 0, name: "Elster Bridge", x: -44, z: 0, initialOwner: "FRENCH" },
      { id: 1, name: "North Redoubt", x: 0, z: -48, initialOwner: "ENEMY" },
      { id: 2, name: "Town Steeple", x: 0, z: 0, initialOwner: "FRENCH" },
      { id: 3, name: "South Barn", x: 10, z: 44, initialOwner: "CONTESTED" },
      { id: 4, name: "Sunken Lane", x: 38, z: -18, initialOwner: "ENEMY" },
      { id: 5, name: "East Heights", x: 52, z: 22, initialOwner: "ENEMY" },
    ],
    friendlySquads: 4,
    enemySquads: 5,
    horses: 12,
    marshalsPresent: ["NEY", "MURAT", "MASSENA", "LANNES"],
    signatureDesc: "THE PIVOT: Slash the Elster Bridge fuse before the sappers trap your 1796 trench-mates.",
  },
};

const FINALE_VARIANTS: Record<FinaleVariant, BattleConfig> = {
  DOVER: {
    id: "FINALE",
    finaleVariant: "DOVER",
    missionIndex: 7,
    title: "Cliffs of Dover — Alt-History Finale",
    year: 1814,
    theater: "English Channel",
    rank: "MARSHAL",
    archetype: "COASTAL_CLIFF",
    seed: 0x1814d0,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: true,
    durationLimitSec: 720,
    env: {
      sky: 0x99b3c9,
      ground: 0x616958,
      fog: 0xbfd0de,
      sun: 0xfff1d6,
      sunDir: [0.55, 0.52, -0.5],
      fogNear: 40,
      fogFar: 340,
      groundColor: 0x738058,
      hemiSky: 0xaac2d6,
    },
    enemyUniform: BRITISH_UNIFORM,
    tacks: [
      { id: 0, name: "Channel Beachhead", x: 0, z: 54, initialOwner: "FRENCH" },
      { id: 1, name: "Chalk Redoubt", x: -32, z: -24, initialOwner: "ENEMY" },
      { id: 2, name: "Cliff Battery", x: 34, z: -32, initialOwner: "ENEMY" },
      { id: 3, name: "Signal Tower", x: 0, z: -64, initialOwner: "ENEMY" },
      { id: 4, name: "Dover Road", x: -22, z: 16, initialOwner: "FRENCH" },
      { id: 5, name: "Castle Ridge", x: 26, z: 8, initialOwner: "CONTESTED" },
    ],
    friendlySquads: 5,
    enemySquads: 4,
    horses: 12,
    marshalsPresent: ["LANNES", "NEY", "DAVOUT", "MURAT", "MASSENA"],
    signatureDesc: "History breaks: storm the white chalk cliffs of Dover with an intact Imperial Guard.",
  },

  SCHISM: {
    id: "FINALE",
    finaleVariant: "SCHISM",
    missionIndex: 7,
    title: "The Marshals' Schism — Paris",
    year: 1814,
    theater: "Paris",
    rank: "MARSHAL",
    archetype: "TWIN_RIDGES",
    seed: 0x18145c,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: true,
    durationLimitSec: 720,
    env: {
      sky: 0x4c5261,
      ground: 0x383634,
      fog: 0x626773,
      sun: 0xcfd6e3,
      sunDir: [-0.4, 0.65, -0.5],
      fogNear: 34,
      fogFar: 280,
      groundColor: 0x47453e,
      hemiSky: 0x5d6473,
    },
    enemyUniform: OLD_GUARD_UNIFORM,
    tacks: [
      { id: 0, name: "Saint-Denis Gate", x: 0, z: 52, initialOwner: "FRENCH" },
      { id: 1, name: "Montmartre Crest", x: -30, z: -56, initialOwner: "ENEMY" },
      { id: 2, name: "Sunken Boulevard", x: 0, z: 0, initialOwner: "CONTESTED" },
      { id: 3, name: "Old Guard Square", x: 30, z: -52, initialOwner: "ENEMY" },
      { id: 4, name: "Arsenal Yard", x: -34, z: 20, initialOwner: "FRENCH" },
      { id: 5, name: "Tuileries Approach", x: 34, z: 18, initialOwner: "ENEMY" },
    ],
    friendlySquads: 4,
    enemySquads: 4,
    horses: 10,
    marshalsPresent: ["LANNES", "NEY", "MASSENA"],
    signatureDesc: "French Civil War: stand beside Lannes against Davout's Old Guard to end the endless wars.",
  },

  WATERLOO: {
    id: "FINALE",
    finaleVariant: "WATERLOO",
    missionIndex: 7,
    title: "Waterloo — Historic Twilight",
    year: 1815,
    theater: "Belgium",
    rank: "MARSHAL",
    archetype: "TWIN_RIDGES",
    seed: 0x1815,
    isInterlude: false,
    defeatDisabled: false,
    hasPlanningTable: true,
    durationLimitSec: 720,
    env: {
      sky: 0x5e6975,
      ground: 0x3d382c,
      fog: 0x737e8a,
      sun: 0xc9d2db,
      sunDir: [0.3, 0.7, 0.5],
      fogNear: 32,
      fogFar: 270,
      groundColor: 0x4a4d33,
      hemiSky: 0x6f7b87,
    },
    enemyUniform: BRITISH_UNIFORM,
    tacks: [
      { id: 0, name: "Hougoumont Barn", x: -42, z: -12, initialOwner: "CONTESTED" },
      { id: 1, name: "La Haye Sainte", x: 0, z: -4, initialOwner: "CONTESTED" },
      { id: 2, name: "Sunken Road", x: 0, z: -38, initialOwner: "ENEMY" },
      { id: 3, name: "Mont-Saint-Jean", x: -24, z: -60, initialOwner: "ENEMY" },
      { id: 4, name: "Papelotte Farm", x: 40, z: -14, initialOwner: "ENEMY" },
      { id: 5, name: "Plancenoit Ridge", x: 32, z: 38, initialOwner: "FRENCH" },
    ],
    friendlySquads: 4,
    enemySquads: 5,
    horses: 12,
    marshalsPresent: ["NEY", "MURAT", "MASSENA"],
    signatureDesc: "Rain-soaked mud ridge and sunken road — Ney's desperate charges and empty Marshal chairs.",
  },
};

export function getBattleConfig(id: BattleId, finaleVariant: FinaleVariant = "WATERLOO"): BattleConfig {
  if (id === "FINALE") return FINALE_VARIANTS[finaleVariant];
  return BASE_BATTLES[id];
}

export function battleIdAt(missionIndex: number): BattleId {
  const clamped = Math.max(0, Math.min(CAREER_SPINE.length - 1, missionIndex | 0));
  return CAREER_SPINE[clamped];
}

export function missionIndexOf(id: BattleId): number {
  return CAREER_SPINE.indexOf(id);
}
