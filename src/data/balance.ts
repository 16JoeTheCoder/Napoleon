// Live mutable BALANCE singleton. F9 admin edits call patchBalance(); the next stepSim()
// tick reads the new numbers with zero reload. Pure TypeScript.
export type {
  InputContext,
  SessionMode,
  FinaleVariant,
  SkirmishConfig,
  BattleId,
  BattleStartModifiers,
} from "../sim/types";

export interface BalanceConfig {
  player: {
    walkMps: number;
    sprintMps: number;
    staminaMax: number;
    staminaDrain: number;
    staminaRegen: number;
    staminaRegenDelaySec: number;
    adsSpeedMps: number;
    backpedalMult: number;
    vaultMaxM: number;
    hp: number;
    mouseSens: number;
    baseFovDeg: number;
    eyeHeightM: number;
    mountedEyeHeightM: number;
    vaultTimeSec: number;
    hitmarkWhiteMs: number;
    hitmarkKillMs: number;
    thudMs: number;
    thudFromHz: number;
    thudToHz: number;
  };
  weapons: {
    musketSpreadHipDeg: number;
    musketSpreadIronDeg: number;
    musketSpreadSyncDeg: number;
    musketSpreadGallopAddDeg: number;
    musketDamageTorso: number;
    musketDamageHead: number;
    musketDamageLimb: number;
    musketRangeCrispM: number;
    musketRangeMaxM: number;
    musketMinDamage: number;
    musketMuzzleMps: number;
    musketCartridges: number;
    musketFireLockSec: number;
    pistolCartridges: number;
    pistolFireLockSec: number;
    pistolReloadSec: number;
    pistolStageSec: [number, number];
    pistolMuzzleMps: number;
    pistolDamageTorso: number;
    pistolDamageHead: number;
    pistolSpreadHipDeg: number;
    pistolSpreadIronDeg: number;
    pistolCrispM: number;
    pistolMaxM: number;
    cannonSplashM: number;
    cannonCoreM: number;
    cannonTelegraphSec: number;
    cannonFlightSec: number;
    cannonKnockbackMps: number;
    cannonCoreDamage: number;
    cannonSplashMinDamage: number;
    cannonSplashMaxDamage: number;
    volleySyncWindowSec: number;
    volleySyncMoraleEnemy: number;
    volleySyncMoraleFriendly: number;
    volleyConeDeg: number;
    aiReloadSec: number;
    aiRippleSec: number;
    aiSpreadBaseDeg: number;
    aiSpreadCloseDeg: number;
    aiCloseM: number;
    aiMaxRangeM: number;
  };
  reload: {
    stageSec: [number, number, number, number];
    sweetSpotTrimSec: number;
    sweetSpotLo: number;
    sweetSpotHi: number;
    speedMult: number;
    volleySyncTimeMult: number;
    waveringTimeMult: number;
    floorSec: number;
  };
  melee: {
    bayonetDmg: number;
    bayonetStaggeredDmg: number;
    sabreDmg: number;
    reachM: number;
    bayonetReachM: number;
    sabreReachM: number;
    sabreMountedReachM: number;
    bayonetWindupSec: number;
    bayonetActiveSec: number;
    bayonetRecoverySec: number;
    sabreWindupSec: number;
    sabreActiveSec: number;
    sabreRecoverySec: number;
    parryWindowMs: number;
    parryBufferMs: number;
    staggerSec: number;
    staggerDamageMult: number;
    hitStopMs: number;
    mountedHitStopMs: number;
    gallopMaxMult: number;
    gallopRefMps: number;
    unhorseSpeedMps: number;
    microSimRangeM: number;
  };
  horses: {
    hp: number;
    mountRadiusM: number;
    mountSec: number;
    gaitSpeeds: [number, number, number, number];
    turnRadii: [number, number, number, number];
    pivotDegPerSec: number;
    gallopFovBoostDeg: number;
    fovLerpPerSec: number;
    skidSec: number;
  };
  morale: {
    lineStart: number;
    guardStart: number;
    conscriptStart: number;
    waveringAt: number;
    routAt: number;
    officerDownDip: number;
    eagleRadiusM: number;
    eagleMoralePerSec: number;
    eagleAggroMult: number;
    guardianRangeM: number;
    guardianHpFrac: number;
    rumorRadiusM: number;
    rumorSpeedMps: number;
    rumorHit: number;
    rallyWindowSec: number;
    rallyWindowMassenaSec: number;
    rallyRestore: number;
    shockScale: number;
  };
  gore: {
    maxGibsPerTick: number;
    maxBurstsPerTick: number;
    maxDecalsPerTick: number;
    playerReserve: [number, number, number];
    reducedMode: boolean;
    musketDismemberPct: number;
    musketShakoPct: number;
    pointBlankDismemberPct: number;
    pointBlankM: number;
    bayonetDismemberPct: number;
    sabreDismemberPct: number;
    sabreInfantryDismemberPct: number;
    cannonDismemberPct: number;
    woundedClutchPct: number;
    multiplier: number;
  };
  smoke: { decayRate: number; losBlockDensity: number; density: number };
  audio: { maxWorldVoices: number; cannonDuckPct: number; masterVolume: number };
  fog: { nearM: number; farM: number; governorLowFps: number; governorHighFps: number; lerpSec: number };
  camera: { traumaDecay: number; maxShakeM: number; maxShakeDeg: number; musketTrauma: number; parryTrauma: number; cannonTraumaMax: number; cannonTraumaRefM: number };
  input: { extendedWatch: boolean };
}

export const DEFAULT_BALANCE: BalanceConfig = {
  player: {
    walkMps: 4.2,
    sprintMps: 6.4,
    staminaMax: 100,
    staminaDrain: 16,
    staminaRegen: 20,
    staminaRegenDelaySec: 0.8,
    adsSpeedMps: 2.1,
    backpedalMult: 0.75,
    vaultMaxM: 1.1,
    hp: 100,
    mouseSens: 1.0,
    baseFovDeg: 75,
    eyeHeightM: 1.62,
    mountedEyeHeightM: 2.35,
    vaultTimeSec: 0.32,
    hitmarkWhiteMs: 110,
    hitmarkKillMs: 160,
    thudMs: 28,
    thudFromHz: 420,
    thudToHz: 110,
  },
  weapons: {
    musketSpreadHipDeg: 3.8,
    musketSpreadIronDeg: 1.1,
    musketSpreadSyncDeg: 0.7,
    musketSpreadGallopAddDeg: 1.6,
    musketDamageTorso: 110,
    musketDamageHead: 200,
    musketDamageLimb: 65,
    musketRangeCrispM: 45,
    musketRangeMaxM: 110,
    musketMinDamage: 55,
    musketMuzzleMps: 320,
    musketCartridges: 24,
    musketFireLockSec: 0.45,
    pistolCartridges: 12,
    pistolFireLockSec: 0.3,
    pistolReloadSec: 2.6,
    pistolStageSec: [1.5, 1.1],
    pistolMuzzleMps: 250,
    pistolDamageTorso: 95,
    pistolDamageHead: 160,
    pistolSpreadHipDeg: 2.4,
    pistolSpreadIronDeg: 1.0,
    pistolCrispM: 18,
    pistolMaxM: 40,
    cannonSplashM: 9.0,
    cannonCoreM: 3.5,
    cannonTelegraphSec: 1.2,
    cannonFlightSec: 2.2,
    cannonKnockbackMps: 4.5,
    cannonCoreDamage: 220,
    cannonSplashMinDamage: 45,
    cannonSplashMaxDamage: 100,
    volleySyncWindowSec: 0.3,
    volleySyncMoraleEnemy: -14,
    volleySyncMoraleFriendly: 6,
    volleyConeDeg: 4.8,
    aiReloadSec: 6.5,
    aiRippleSec: 0.25,
    aiSpreadBaseDeg: 4.8,
    aiSpreadCloseDeg: 3.2,
    aiCloseM: 30,
    aiMaxRangeM: 95,
  },
  reload: {
    stageSec: [1.15, 1.65, 1.05, 0.65],
    sweetSpotTrimSec: 0.55,
    sweetSpotLo: 0.55,
    sweetSpotHi: 0.75,
    speedMult: 1.0,
    volleySyncTimeMult: 0.85,
    waveringTimeMult: 1.25,
    floorSec: 2.4,
  },
  melee: {
    bayonetDmg: 75,
    bayonetStaggeredDmg: 105,
    sabreDmg: 85,
    reachM: 2.35,
    bayonetReachM: 2.35,
    sabreReachM: 2.65,
    sabreMountedReachM: 3.0,
    bayonetWindupSec: 0.18,
    bayonetActiveSec: 0.1,
    bayonetRecoverySec: 0.38,
    sabreWindupSec: 0.2,
    sabreActiveSec: 0.14,
    sabreRecoverySec: 0.36,
    parryWindowMs: 200,
    parryBufferMs: 60,
    staggerSec: 0.85,
    staggerDamageMult: 1.4,
    hitStopMs: 55,
    mountedHitStopMs: 40,
    gallopMaxMult: 1.85,
    gallopRefMps: 11.5,
    unhorseSpeedMps: 7,
    microSimRangeM: 8,
  },
  horses: {
    hp: 180,
    mountRadiusM: 2.5,
    mountSec: 0.65,
    gaitSpeeds: [0, 4.2, 7.8, 11.5],
    turnRadii: [0, 3.2, 6.5, 12.0],
    pivotDegPerSec: 110,
    gallopFovBoostDeg: 10,
    fovLerpPerSec: 4.5,
    skidSec: 1.0,
  },
  morale: {
    lineStart: 100,
    guardStart: 115,
    conscriptStart: 85,
    waveringAt: 55,
    routAt: 25,
    officerDownDip: -15,
    eagleRadiusM: 18,
    eagleMoralePerSec: 12,
    eagleAggroMult: 2.5,
    guardianRangeM: 35,
    guardianHpFrac: 0.3,
    rumorRadiusM: 40,
    rumorSpeedMps: 18,
    rumorHit: -15,
    rallyWindowSec: 12,
    rallyWindowMassenaSec: 15,
    rallyRestore: 20,
    shockScale: 1.0,
  },
  gore: {
    maxGibsPerTick: 18,
    maxBurstsPerTick: 12,
    maxDecalsPerTick: 12,
    playerReserve: [2, 2, 2],
    reducedMode: false,
    musketDismemberPct: 0,
    musketShakoPct: 15,
    pointBlankDismemberPct: 18,
    pointBlankM: 8,
    bayonetDismemberPct: 10,
    sabreDismemberPct: 55,
    sabreInfantryDismemberPct: 85,
    cannonDismemberPct: 90,
    woundedClutchPct: 12,
    multiplier: 1.0,
  },
  smoke: { decayRate: 0.35, losBlockDensity: 0.7, density: 1.0 },
  audio: { maxWorldVoices: 12, cannonDuckPct: 40, masterVolume: 0.8 },
  fog: { nearM: 40, farM: 420, governorLowFps: 48, governorHighFps: 57, lerpSec: 3 },
  camera: { traumaDecay: 2.2, maxShakeM: 0.28, maxShakeDeg: 2.4, musketTrauma: 0.22, parryTrauma: 0.35, cannonTraumaMax: 0.95, cannonTraumaRefM: 42 },
  input: { extendedWatch: false },
};

function clone<T>(o: T): T {
  return JSON.parse(JSON.stringify(o)) as T;
}

/** Live singleton. Mutated in place so every importer sees edits instantly. */
export const BALANCE: BalanceConfig = clone(DEFAULT_BALANCE);

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

function mergeInto(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const k of Object.keys(patch)) {
    const pv = patch[k];
    const tv = target[k];
    if (pv === undefined) continue;
    if (Array.isArray(pv)) {
      target[k] = pv.slice();
    } else if (pv !== null && typeof pv === "object" && tv !== null && typeof tv === "object" && !Array.isArray(tv)) {
      mergeInto(tv as Record<string, unknown>, pv as Record<string, unknown>);
    } else if (k in target || tv === undefined) {
      target[k] = pv;
    }
  }
}

export function patchBalance(partial: DeepPartial<BalanceConfig>): BalanceConfig {
  mergeInto(BALANCE as unknown as Record<string, unknown>, partial as Record<string, unknown>);
  return BALANCE;
}

export function resetBalance(): BalanceConfig {
  mergeInto(BALANCE as unknown as Record<string, unknown>, clone(DEFAULT_BALANCE) as unknown as Record<string, unknown>);
  return BALANCE;
}

export function balanceJSON(): string {
  return JSON.stringify(BALANCE, null, 2);
}
