// Flat Structure-of-Arrays world: 550 soldier slots (400 live + 150 settled corpses) and 40 horses.
// src/render reads these typed arrays strictly read-only. Pure TypeScript.
import { ALL_LIMBS, HORSE_SLOTS, SOLDIER_SLOTS } from "./types";

export const S_EMPTY = 0;
export const S_ALIVE = 1;
export const S_DYING = 2;
export const S_CORPSE = 3;

export const BRAIN_AI = 0;
export const BRAIN_PLAYER = 1;

/** limbMask bit 7: set => shako popped (hidden). Bits 0..6 = limb present. */
export const SHAKO_GONE_BIT = 7;
export const FRESH_MASK = ALL_LIMBS; // 0b0111_1111

export class WorldSoA {
  readonly maxSoldiers = SOLDIER_SLOTS;
  readonly maxHorses = HORSE_SLOTS;

  // ---- soldiers
  sState = new Uint8Array(SOLDIER_SLOTS);
  sFaction = new Uint8Array(SOLDIER_SLOTS); // 0 french, 1 enemy, 2 officer/marshal (french)
  sBrain = new Uint8Array(SOLDIER_SLOTS);
  sSquad = new Int16Array(SOLDIER_SLOTS).fill(-1);
  sRankIdx = new Uint8Array(SOLDIER_SLOTS); // position inside squad
  sPosX = new Float32Array(SOLDIER_SLOTS);
  sPosY = new Float32Array(SOLDIER_SLOTS);
  sPosZ = new Float32Array(SOLDIER_SLOTS);
  sYaw = new Float32Array(SOLDIER_SLOTS);
  sVelX = new Float32Array(SOLDIER_SLOTS);
  sVelZ = new Float32Array(SOLDIER_SLOTS);
  sHp = new Float32Array(SOLDIER_SLOTS);
  sMorale = new Float32Array(SOLDIER_SLOTS);
  sAnim = new Uint8Array(SOLDIER_SLOTS);
  sPhase = new Float32Array(SOLDIER_SLOTS);
  sLimb = new Uint8Array(SOLDIER_SLOTS);
  sReload = new Float32Array(SOLDIER_SLOTS); // seconds until the musket is ready
  sTarget = new Int16Array(SOLDIER_SLOTS).fill(-1);
  sStagger = new Float32Array(SOLDIER_SLOTS);
  sHitStop = new Float32Array(SOLDIER_SLOTS); // entity-local hit-stop seconds remaining
  sMeleeCd = new Float32Array(SOLDIER_SLOTS);
  sDeathAge = new Float32Array(SOLDIER_SLOTS);
  sPinned = new Uint8Array(SOLDIER_SLOTS); // player corpse / fallen marshal: never evict while visible
  sHorse = new Int16Array(SOLDIER_SLOTS).fill(-1); // mounted horse index
  sMarshal = new Int8Array(SOLDIER_SLOTS).fill(-1); // CoreMarshalId index, -1 none
  sRoutT = new Float32Array(SOLDIER_SLOTS);
  sSpawnGrace = new Float32Array(SOLDIER_SLOTS);

  // ---- Slice 2 combat state
  sWeapon = new Uint8Array(SOLDIER_SLOTS); // WEAPON.*
  sChambered = new Uint8Array(SOLDIER_SLOTS); // 1 = round in the barrel
  sReserve = new Uint8Array(SOLDIER_SLOTS); // cartridges left (player + scavengers)
  sFireCd = new Float32Array(SOLDIER_SLOTS); // seconds until the weapon can fire again
  sMeleePhase = new Uint8Array(SOLDIER_SLOTS); // MELEE_PHASE.*
  sMeleeKind = new Uint8Array(SOLDIER_SLOTS); // MELEE_KIND.*
  sMeleeT = new Float32Array(SOLDIER_SLOTS); // seconds inside the current melee phase
  sMeleeHit = new Uint8Array(SOLDIER_SLOTS); // this swing already connected
  sParry = new Float32Array(SOLDIER_SLOTS); // Snap-Parry window seconds remaining
  sParryBuf = new Float32Array(SOLDIER_SLOTS); // 60ms pre-input buffer seconds remaining
  sOrder = new Uint8Array(SOLDIER_SLOTS); // ORDER.* brigade order
  sEagle = new Uint8Array(SOLDIER_SLOTS); // 1 = carries the regimental eagle (Fallen Eagle aura)
  sAggro = new Float32Array(SOLDIER_SLOTS); // eagle-aura targeting multiplier (render/AI read-only)

  // ---- horses (riderless render batch; mounted riders live in the soldier batch)
  hState = new Uint8Array(HORSE_SLOTS); // 0 empty, 1 alive, 2 dying, 3 down
  hPosX = new Float32Array(HORSE_SLOTS);
  hPosY = new Float32Array(HORSE_SLOTS);
  hPosZ = new Float32Array(HORSE_SLOTS);
  hYaw = new Float32Array(HORSE_SLOTS);
  hSpeed = new Float32Array(HORSE_SLOTS);
  hVelX = new Float32Array(HORSE_SLOTS);
  hVelZ = new Float32Array(HORSE_SLOTS);
  hHp = new Float32Array(HORSE_SLOTS);
  hAnim = new Uint8Array(HORSE_SLOTS);
  hPhase = new Float32Array(HORSE_SLOTS);
  hRider = new Int16Array(HORSE_SLOTS).fill(-1);
  hGait = new Uint8Array(HORSE_SLOTS);
  hBolt = new Uint8Array(HORSE_SLOTS); // riderless bolting
  hBoltT = new Float32Array(HORSE_SLOTS); // seconds spent bolting (deceleration clock)
  hMountT = new Float32Array(HORSE_SLOTS); // >0 mounting, <0 dismounting (seconds remaining, signed)
  hTurn = new Float32Array(HORSE_SLOTS); // -1..1 steering input (AI + player)
  hThrottle = new Float32Array(HORSE_SLOTS); // 0..1 gait request

  /** one past the highest slot ever allocated (render + sim loop bound). */
  sHigh = 0;
  hHigh = 0;
  corpseCount = 0;

  allocSoldier(): number {
    for (let i = 0; i < SOLDIER_SLOTS; i++) {
      if (this.sState[i] === S_EMPTY) {
        this.resetSoldier(i);
        this.sState[i] = S_ALIVE;
        if (i + 1 > this.sHigh) this.sHigh = i + 1;
        return i;
      }
    }
    return -1;
  }

  resetSoldier(i: number): void {
    this.sBrain[i] = BRAIN_AI;
    this.sSquad[i] = -1;
    this.sRankIdx[i] = 0;
    this.sVelX[i] = this.sVelZ[i] = 0;
    this.sHp[i] = 100;
    this.sMorale[i] = 100;
    this.sAnim[i] = 0;
    this.sPhase[i] = 0;
    this.sLimb[i] = FRESH_MASK;
    this.sReload[i] = 0;
    this.sTarget[i] = -1;
    this.sStagger[i] = 0;
    this.sHitStop[i] = 0;
    this.sMeleeCd[i] = 0;
    this.sDeathAge[i] = 0;
    this.sPinned[i] = 0;
    this.sHorse[i] = -1;
    this.sMarshal[i] = -1;
    this.sRoutT[i] = 0;
    this.sSpawnGrace[i] = 0;
    this.sWeapon[i] = 1;
    this.sChambered[i] = 1;
    this.sReserve[i] = 24;
    this.sFireCd[i] = 0;
    this.sMeleePhase[i] = 0;
    this.sMeleeKind[i] = 0;
    this.sMeleeT[i] = 0;
    this.sMeleeHit[i] = 0;
    this.sParry[i] = 0;
    this.sParryBuf[i] = 0;
    this.sOrder[i] = 0;
    this.sEagle[i] = 0;
    this.sAggro[i] = 1;
  }

  freeSoldier(i: number): void {
    if (this.sState[i] === S_CORPSE) this.corpseCount--;
    this.sState[i] = S_EMPTY;
    this.sPinned[i] = 0;
    this.sSquad[i] = -1;
    this.sFaction[i] = 0;
  }

  allocHorse(): number {
    for (let i = 0; i < HORSE_SLOTS; i++) {
      if (this.hState[i] === 0) {
        this.hState[i] = 1;
        this.hHp[i] = 180;
        this.hRider[i] = -1;
        this.hAnim[i] = 0;
        this.hPhase[i] = 0;
        this.hSpeed[i] = 0;
        this.hGait[i] = 0;
        this.hBolt[i] = 0;
        this.hBoltT[i] = 0;
        this.hVelX[i] = this.hVelZ[i] = 0;
        this.hMountT[i] = 0;
        this.hTurn[i] = 0;
        this.hThrottle[i] = 0;
        if (i + 1 > this.hHigh) this.hHigh = i + 1;
        return i;
      }
    }
    return -1;
  }

  freeHorse(i: number): void {
    this.hState[i] = 0;
    this.hRider[i] = -1;
  }

  aliveCount(faction?: number): number {
    let n = 0;
    for (let i = 0; i < this.sHigh; i++) {
      if (this.sState[i] === S_ALIVE && (faction === undefined || this.sFaction[i] === faction)) n++;
    }
    return n;
  }

  /** Mark a soldier as settled corpse (called when the Fall clip reaches phase 1.0). */
  settleCorpse(i: number): void {
    if (this.sState[i] !== S_CORPSE) {
      this.sState[i] = S_CORPSE;
      this.corpseCount++;
    }
    this.sPhase[i] = 1.0;
  }

  /**
   * Corpse eviction policy: never evict while fallPhase < 1.0 (S_DYING). Evict out-of-frustum or >45m
   * settled corpses first; the player's last corpse and fallen marshals are pinned until out of view.
   * Fallback if all settled corpses are inside 45m: evict the OLDEST settled unpinned corpse.
   * Returns the evicted slot or -1.
   */
  evictCorpse(px: number, pz: number, inFrustum: (x: number, z: number) => boolean, farM = 45): number {
    let bestFar = -1;
    let bestFarAge = -1;
    let oldest = -1;
    let oldestAge = -1;
    for (let i = 0; i < this.sHigh; i++) {
      if (this.sState[i] !== S_CORPSE) continue;
      const dx = this.sPosX[i] - px;
      const dz = this.sPosZ[i] - pz;
      const far = dx * dx + dz * dz > farM * farM;
      const visible = !far && inFrustum(this.sPosX[i], this.sPosZ[i]);
      const outOfView = far || !inFrustum(this.sPosX[i], this.sPosZ[i]);
      if (this.sPinned[i] && visible) continue;
      if (outOfView && this.sDeathAge[i] > bestFarAge) {
        bestFarAge = this.sDeathAge[i];
        bestFar = i;
      }
      if (!this.sPinned[i] && this.sDeathAge[i] > oldestAge) {
        oldestAge = this.sDeathAge[i];
        oldest = i;
      }
    }
    const pick = bestFar >= 0 ? bestFar : oldest;
    if (pick >= 0) this.freeSoldier(pick);
    return pick;
  }
}
