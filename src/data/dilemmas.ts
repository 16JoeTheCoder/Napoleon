// All 7 Timed Command Tent / Pre-Whistle Muster Dilemmas (exact spec 04 roster).
// Pure TypeScript — zero three / window / DOM / Math.random.
import type { BattleId, CoreMarshalId } from "../sim/types";

export type DilemmaStage = "MUSTER" | "TABLE";

export interface DilemmaEffect {
  moraleDelta: number;
  extraSquads: number;
  artillerySalvos: number;
  ammoMult: number; // 1.0 default, 0.5 half-ammo, 0.75 confiscated reserve
  reloadMult: number; // 1.0 default, 0.85 Volley-Sync buff, 1.2 slower double-load
  fogDensityMult: number; // 1.0 default, 1.35 thick mist, 0.75 clear sun
  antiHorseBrace: boolean;
  spawnCasualties: number; // e.g., Pyramids 0s timeout -> Mamluks carve 4 men at spawn
  disableRallyAura: boolean; // Wagram 0s timeout -> Napoleon strips rallying aura
  noCavalry: boolean; // Leipzig 0s timeout -> doomed rearguard with zero cavalry
  mountedEscort: boolean; // Finale [3] Lead Spearhead
  doubleLoadFirstShot: boolean; // Pyramids [1] lethal first volley
  disarmSaxons: boolean; // Leipzig [3] instant brawl, no mid-battle betrayal
  guardElsterFuse: boolean; // Leipzig [1] start at Elster Bridge fuse
  muratAbandonsBridge: boolean; // Leipzig [2] bridge blows early
  lannesExposed: boolean; // Wagram [1] or timeout -> Lannes exposed
  lannesSaved: boolean; // Wagram [2] defy -> saves Lannes, lose Guard escort
  insubordinationDelta: number;
  napoleonFavorDelta: number;
  bondDeltas: Array<{ marshalId: CoreMarshalId; delta: number; tag: string; note: string }>;
}

export interface DilemmaOption {
  key: 1 | 2 | 3;
  label: string;
  effectSummary: string;
  outcomeBark: string;
  effect: DilemmaEffect;
}

export interface TentDilemmaDef {
  id: Exclude<BattleId, "MARENGO">;
  battleTitle: string;
  stage: DilemmaStage;
  speaker: string;
  speakerMarshalIdx: number; // 0..5 for Core Besties, -1 for Napoleon/Square Commander
  baseSec: number; // 15s or 12s
  barkDurationSec: number;
  barkLines: [string, string];
  options: [DilemmaOption, DilemmaOption, DilemmaOption];
  timeoutLabel: string;
  timeoutBark: string;
  timeoutFallback: DilemmaEffect;
}

function fx(partial: Partial<DilemmaEffect> = {}): DilemmaEffect {
  return {
    moraleDelta: 0,
    extraSquads: 0,
    artillerySalvos: 0,
    ammoMult: 1,
    reloadMult: 1,
    fogDensityMult: 1,
    antiHorseBrace: false,
    spawnCasualties: 0,
    disableRallyAura: false,
    noCavalry: false,
    mountedEscort: false,
    doubleLoadFirstShot: false,
    disarmSaxons: false,
    guardElsterFuse: false,
    muratAbandonsBridge: false,
    lannesExposed: false,
    lannesSaved: false,
    insubordinationDelta: 0,
    napoleonFavorDelta: 0,
    bondDeltas: [],
    ...partial,
  };
}

export const TENT_DILEMMAS: Record<Exclude<BattleId, "MARENGO">, TentDilemmaDef> = {
  LODI: {
    id: "LODI",
    battleTitle: "Bridge of Lodi (1796)",
    stage: "MUSTER",
    speaker: "Young Lannes",
    speakerMarshalIdx: 0,
    baseSec: 15,
    barkDurationSec: 2.2,
    barkLines: [
      "Austrian grapeshot owns this span!",
      "Sprint first with me, hide behind grenadiers, or haul that cannon up?",
    ],
    options: [
      {
        key: 1,
        label: "SPRINT WITH LANNES",
        effectSummary: "Front row, instant Lannes bond + Volley-Sync buff",
        outcomeBark: "Lannes grins through black powder: 'Keep up, Private!'",
        effect: fx({
          moraleDelta: 10,
          reloadMult: 0.9,
          bondDeltas: [{ marshalId: "LANNES", delta: 2, tag: "LODI_BRIDGE", note: "Sprinted the Lodi span beside Lannes" }],
        }),
      },
      {
        key: 2,
        label: "LET GRENADIERS SOAK",
        effectSummary: "Safer spawn, Lannes despises you",
        outcomeBark: "Lannes spits in the mud and vaults the parapet without you.",
        effect: fx({
          moraleDelta: -5,
          bondDeltas: [{ marshalId: "LANNES", delta: -2, tag: "LODI_SOAK", note: "Hid behind grenadiers at Lodi" }],
        }),
      },
      {
        key: 3,
        label: "HAUL CANNON",
        effectSummary: "Delayed push, +1 bridge gun",
        outcomeBark: "You heave a 12-pounder onto the embankment lip.",
        effect: fx({
          artillerySalvos: 1,
          bondDeltas: [{ marshalId: "LANNES", delta: 1, tag: "LODI_GUN", note: "Hauled a bridge gun up at Lodi" }],
        }),
      },
    ],
    timeoutLabel: "HESITATED AT THE SPAN",
    timeoutBark: "Lannes grabs your collar and shoves you to the front anyway — zero morale bonus.",
    timeoutFallback: fx({ moraleDelta: 0 }),
  },

  PYRAMIDS: {
    id: "PYRAMIDS",
    battleTitle: "Battle of the Pyramids (1798)",
    stage: "MUSTER",
    speaker: "Square Commander",
    speakerMarshalIdx: -1,
    baseSec: 15,
    barkDurationSec: 2.2,
    barkLines: [
      "Mamluks on four sides! Dust is swallowing the sun!",
      "Double-load, lock bayonets, or shield the guns?",
    ],
    options: [
      {
        key: 1,
        label: "DOUBLE-LOAD",
        effectSummary: "Lethal first volley, slower reload",
        outcomeBark: "Two balls rammed home in every barrel — wait for the whites of their horses' eyes.",
        effect: fx({
          doubleLoadFirstShot: true,
          reloadMult: 1.15,
          moraleDelta: 5,
        }),
      },
      {
        key: 2,
        label: "BAYONET WALL",
        effectSummary: "Unbreakable anti-horse brace",
        outcomeBark: "Front rank kneels; iron hedge locks into the yellow sand.",
        effect: fx({
          antiHorseBrace: true,
          moraleDelta: 10,
        }),
      },
      {
        key: 3,
        label: "SHIELD GUNS",
        effectSummary: "+2 canister blasts, thinner line",
        outcomeBark: "The corners open — two brass barrels roll forward loaded with grape.",
        effect: fx({
          artillerySalvos: 2,
          moraleDelta: -4,
        }),
      },
    ],
    timeoutLabel: "SQUARE LOCKED LATE",
    timeoutBark: "The square closes half a heartbeat late — Mamluk sabres carve 4 men at spawn.",
    timeoutFallback: fx({
      spawnCasualties: 4,
      moraleDelta: -8,
    }),
  },

  AUSTERLITZ: {
    id: "AUSTERLITZ",
    battleTitle: "Austerlitz (1805)",
    stage: "MUSTER",
    speaker: "Davout & Lannes",
    speakerMarshalIdx: 2,
    baseSec: 12,
    barkDurationSec: 2.2,
    barkLines: [
      "The mist hides the whole plateau!",
      "Push blind into the heights, wait for the sun, or wheel guns on the ice?",
    ],
    options: [
      {
        key: 1,
        label: "CHARGE MIST",
        effectSummary: "+15 morale, thick Pratzen fog",
        outcomeBark: "Drums roll into white blindness — up the Pratzen crest!",
        effect: fx({
          moraleDelta: 15,
          fogDensityMult: 1.35,
          bondDeltas: [{ marshalId: "LANNES", delta: 1, tag: "PRATZEN_MIST", note: "Charged blind up Pratzen Heights" }],
        }),
      },
      {
        key: 2,
        label: "WAIT FOR SUN",
        effectSummary: "Clear sight + artillery support",
        outcomeBark: "The Sun of Austerlitz burns the mist clean; batteries sight the ridge.",
        effect: fx({
          fogDensityMult: 0.72,
          artillerySalvos: 1,
          bondDeltas: [{ marshalId: "DAVOUT", delta: 1, tag: "AUSTERLITZ_SUN", note: "Waited for clear sight and guns" }],
        }),
      },
      {
        key: 3,
        label: "AIM AT ICE",
        effectSummary: "+2 pond guns",
        outcomeBark: "Two heavy batteries depress their barrels toward the frozen south basin.",
        effect: fx({
          artillerySalvos: 2,
          napoleonFavorDelta: 1,
        }),
      },
    ],
    timeoutLabel: "FORCED BLIND CHARGE",
    timeoutBark: "The column stumbles blind into the Pratzen fog without orders (-10 morale).",
    timeoutFallback: fx({
      moraleDelta: -10,
      fogDensityMult: 1.35,
    }),
  },

  JENA: {
    id: "JENA",
    battleTitle: "Jena-Auerstedt (1806)",
    stage: "MUSTER",
    speaker: "Iron Marshal Davout",
    speakerMarshalIdx: 2,
    baseSec: 15,
    barkDurationSec: 2.2,
    barkLines: [
      "Bernadotte ignores my couriers — his division is marching away.",
      "Hold the village alone, retreat, or steal the Prussian guns?",
    ],
    options: [
      {
        key: 1,
        label: "HOLD",
        effectSummary: "+Morale, surrounded at 2-to-1 odds",
        outcomeBark: "Davout adjusts his spectacles: 'Then we break them here.'",
        effect: fx({
          moraleDelta: 15,
          napoleonFavorDelta: 1,
          bondDeltas: [{ marshalId: "DAVOUT", delta: 2, tag: "AUERSTEDT_HOLD", note: "Held the burning village beside Davout" }],
        }),
      },
      {
        key: 2,
        label: "RETREAT",
        effectSummary: "+20 men, Davout's contempt",
        outcomeBark: "Davout turns his back on you without another word.",
        effect: fx({
          extraSquads: 1,
          moraleDelta: -8,
          bondDeltas: [{ marshalId: "DAVOUT", delta: -2, tag: "AUERSTEDT_RETREAT", note: "Pulled back at Auerstedt" }],
        }),
      },
      {
        key: 3,
        label: "STEAL GUNS",
        effectSummary: "+2 cannons, half-ammo",
        outcomeBark: "You raid the limber park — two Prussian guns, half a cartridge box left.",
        effect: fx({
          artillerySalvos: 2,
          ammoMult: 0.5,
          bondDeltas: [{ marshalId: "DAVOUT", delta: 1, tag: "AUERSTEDT_GUNS", note: "Seized Prussian guns under mist" }],
        }),
      },
    ],
    timeoutLabel: "RESERVE CONFISCATED",
    timeoutBark: "Davout snaps 'Another coward' and confiscates your reserve cartridges.",
    timeoutFallback: fx({
      ammoMult: 0.5,
      moraleDelta: -10,
      bondDeltas: [{ marshalId: "DAVOUT", delta: -2, tag: "AUERSTEDT_SILENCE", note: "Froze under Davout's gaze" }],
    }),
  },

  WAGRAM: {
    id: "WAGRAM",
    battleTitle: "Wagram (1809)",
    stage: "TABLE",
    speaker: "Napoleon vs. Lannes",
    speakerMarshalIdx: -1,
    baseSec: 15,
    barkDurationSec: 2.4,
    barkLines: [
      "The 100-gun Grand Battery is ready! Rain is drowning the map!",
      "Point the Grand Battery — Austrian center or Lannes's ditch. NOW!",
    ],
    options: [
      {
        key: 1,
        label: "CENTER",
        effectSummary: "Obey Napoleon; Lannes exposed on East Bridge",
        outcomeBark: "Napoleon nods once. Lannes walks out into the rain alone.",
        effect: fx({
          artillerySalvos: 2,
          lannesExposed: true,
          napoleonFavorDelta: 2,
          bondDeltas: [{ marshalId: "LANNES", delta: -2, tag: "WAGRAM_CENTER", note: "Pointed the Grand Battery at the center" }],
        }),
      },
      {
        key: 2,
        label: "DITCH",
        effectSummary: "Defy Napoleon (+1 Insubordination); saves Lannes, lose Guard escort",
        outcomeBark: "Napoleon's eyes go cold. Lannes grips your shoulder: 'I owe you my legs.'",
        effect: fx({
          artillerySalvos: 1,
          lannesSaved: true,
          insubordinationDelta: 1,
          napoleonFavorDelta: -2,
          bondDeltas: [{ marshalId: "LANNES", delta: 3, tag: "WAGRAM_DITCH", note: "Defied Napoleon to cover Lannes's ditch" }],
        }),
      },
      {
        key: 3,
        label: "SPLIT",
        effectSummary: "Weak barrage everywhere",
        outcomeBark: "Both commanders curse as the Grand Battery splits its thunder in two.",
        effect: fx({
          artillerySalvos: 0,
          moraleDelta: -5,
          napoleonFavorDelta: -1,
        }),
      },
    ],
    timeoutLabel: "CANE ON THE WOOD",
    timeoutBark: "Napoleon slams his cane onto the table — forces [CENTER] and strips your rallying aura.",
    timeoutFallback: fx({
      artillerySalvos: 2,
      lannesExposed: true,
      disableRallyAura: true,
      napoleonFavorDelta: -1,
    }),
  },

  LEIPZIG: {
    id: "LEIPZIG",
    battleTitle: "Leipzig (1813) — PIVOT",
    stage: "TABLE",
    speaker: "Napoleon & Murat",
    speakerMarshalIdx: -1,
    baseSec: 15,
    barkDurationSec: 2.4,
    barkLines: [
      "The Saxons waver on our flank and sappers have mined the Elster Bridge.",
      "Who watches the mined Elster Bridge, Marshal?",
    ],
    options: [
      {
        key: 1,
        label: "ME",
        effectSummary: "Start at the fuse beside your 1796 Lodi trench-mates & Ney/Oudinot",
        outcomeBark: "You slam your brass tack onto the Elster span — nobody blows that bridge.",
        effect: fx({
          guardElsterFuse: true,
          moraleDelta: 10,
          bondDeltas: [{ marshalId: "NEY", delta: 2, tag: "ELSTER_FUSE", note: "Took the mined Elster Bridge personally" }],
        }),
      },
      {
        key: 2,
        label: "MURAT",
        effectSummary: "Murat abandons the span to charge — bridge blows early",
        outcomeBark: "Murat laughs, spurs his mount, and leaves the bridge watch empty.",
        effect: fx({
          muratAbandonsBridge: true,
          extraSquads: 1,
          bondDeltas: [{ marshalId: "MURAT", delta: 1, tag: "ELSTER_MURAT", note: "Trusted Murat with the Elster span" }],
        }),
      },
      {
        key: 3,
        label: "DISARM SAXONS",
        effectSummary: "Instant brawl at spawn, no mid-battle betrayal",
        outcomeBark: "Steel flashes inside the camp — the Saxon flank is broken before they can wheel.",
        effect: fx({
          disarmSaxons: true,
          insubordinationDelta: 1,
          moraleDelta: 5,
        }),
      },
    ],
    timeoutLabel: "DOOMED REARGUARD",
    timeoutBark: "Napoleon dumps you on the doomed rearguard with zero cavalry.",
    timeoutFallback: fx({
      noCavalry: true,
      moraleDelta: -10,
    }),
  },

  FINALE: {
    id: "FINALE",
    battleTitle: "Battle 7 Finale",
    stage: "TABLE",
    speaker: "Imperial Staff",
    speakerMarshalIdx: -1,
    baseSec: 12,
    barkDurationSec: 2.2,
    barkLines: [
      "One last throw of the dice, Marshal — the whole continent is watching.",
      "How do we spend the Guard?",
    ],
    options: [
      {
        key: 1,
        label: "BURN RESERVE",
        effectSummary: "+2 squads at spawn",
        outcomeBark: "The Imperial Guard drums beat the pas de charge — commit every man!",
        effect: fx({
          extraSquads: 2,
          moraleDelta: 5,
        }),
      },
      {
        key: 2,
        label: "HOLD CREST",
        effectSummary: "+20 morale",
        outcomeBark: "Fix bayonets along the ridge — not one step back.",
        effect: fx({
          moraleDelta: 20,
        }),
      },
      {
        key: 3,
        label: "LEAD SPEARHEAD",
        effectSummary: "Mounted Guard escort",
        outcomeBark: "Saddle the Guard chasseurs — you lead the spearhead yourself.",
        effect: fx({
          mountedEscort: true,
          extraSquads: 1,
          moraleDelta: 10,
        }),
      },
    ],
    timeoutLabel: "SILENCE AT THE TABLE",
    timeoutBark: "Silence freezes the tent — forced [HOLD CREST] (-15 morale).",
    timeoutFallback: fx({
      moraleDelta: -15,
    }),
  },
};

export const ALL_DILEMMA_IDS: readonly Exclude<BattleId, "MARENGO">[] = [
  "LODI",
  "PYRAMIDS",
  "AUSTERLITZ",
  "JENA",
  "WAGRAM",
  "LEIPZIG",
  "FINALE",
] as const;

export function getDilemmaForBattle(battleId: BattleId): TentDilemmaDef | null {
  if (battleId === "MARENGO") return null;
  return TENT_DILEMMAS[battleId];
}
