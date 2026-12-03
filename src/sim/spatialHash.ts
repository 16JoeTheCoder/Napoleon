// Fixed 4m (64x64) spatial hash grid covering [-128m, +128m] in X and Z.
// Zero heap allocations during rebuild() and queries. Pure TypeScript.
import { SOLDIER_SLOTS } from "./types";
import { S_ALIVE, type WorldSoA } from "./worldSoA";

export const HASH_CELL_M = 4;
export const HASH_DIM = 64;
export const HASH_CELLS = HASH_DIM * HASH_DIM; // 4096
export const HASH_HALF_M = (HASH_DIM * HASH_CELL_M) / 2; // 128m

const clampCell = (c: number): number => (c < 0 ? 0 : c >= HASH_DIM ? HASH_DIM - 1 : c);

export class SpatialHash {
  readonly cellSize = HASH_CELL_M;
  readonly dim = HASH_DIM;
  readonly half = HASH_HALF_M;
  readonly head = new Int16Array(HASH_CELLS);
  readonly next = new Int16Array(SOLDIER_SLOTS);
  readonly cellOf = new Int16Array(SOLDIER_SLOTS);
  insertedCount = 0;

  constructor() {
    this.head.fill(-1);
    this.next.fill(-1);
    this.cellOf.fill(-1);
  }

  cellX(x: number): number {
    return clampCell(Math.floor((x + HASH_HALF_M) / HASH_CELL_M));
  }

  cellZ(z: number): number {
    return clampCell(Math.floor((z + HASH_HALF_M) / HASH_CELL_M));
  }

  cellIndex(cx: number, cz: number): number {
    return cz * HASH_DIM + cx;
  }

  /** Rebuild the entire grid from live soldiers in O(N), zero allocations. */
  rebuild(w: WorldSoA): void {
    this.head.fill(-1);
    let count = 0;
    const high = w.sHigh;
    for (let i = 0; i < high; i++) {
      if (w.sState[i] !== S_ALIVE) {
        this.next[i] = -1;
        this.cellOf[i] = -1;
        continue;
      }
      const cx = this.cellX(w.sPosX[i]);
      const cz = this.cellZ(w.sPosZ[i]);
      const ci = cz * HASH_DIM + cx;
      this.next[i] = this.head[ci];
      this.head[ci] = i;
      this.cellOf[i] = ci;
      count++;
    }
    this.insertedCount = count;
  }

  /**
   * Collect live soldier slots within `radius` metres of `(x, z)` into `out`.
   * Optional `factionFilter`: >=0 matches that exact faction (treating 0 and 2 as French when `friendlyMask` is used via enemyOf).
   * Returns count written to `out`.
   */
  queryRadius(
    w: WorldSoA,
    x: number,
    z: number,
    radius: number,
    out: Int16Array,
    excludeSlot = -1,
    onlyEnemyOfFaction = -1,
  ): number {
    const r2 = radius * radius;
    const minX = this.cellX(x - radius);
    const maxX = this.cellX(x + radius);
    const minZ = this.cellZ(z - radius);
    const maxZ = this.cellZ(z + radius);
    const cap = out.length;
    const mySide = onlyEnemyOfFaction >= 0 ? (onlyEnemyOfFaction === 1 ? 1 : 0) : -1;
    let n = 0;

    for (let cz = minZ; cz <= maxZ; cz++) {
      const row = cz * HASH_DIM;
      for (let cx = minX; cx <= maxX; cx++) {
        let i = this.head[row + cx];
        while (i !== -1) {
          if (i !== excludeSlot) {
            if (mySide < 0 || (w.sFaction[i] === 1 ? 1 : 0) !== mySide) {
              const dx = w.sPosX[i] - x;
              const dz = w.sPosZ[i] - z;
              if (dx * dx + dz * dz <= r2) {
                if (n < cap) out[n++] = i;
                else return n;
              }
            }
          }
          i = this.next[i];
        }
      }
    }
    return n;
  }

  /**
   * Find the highest-priority hostile inside `maxRadius` metres.
   * Honors `w.sAggro[i]` (e.g. Fallen Eagle 2.5x aggro pulls effective distance closer).
   */
  nearestEnemy(w: WorldSoA, x: number, z: number, maxRadius: number, myFaction: number, excludeSlot = -1): number {
    const r2 = maxRadius * maxRadius;
    const minX = this.cellX(x - maxRadius);
    const maxX = this.cellX(x + maxRadius);
    const minZ = this.cellZ(z - maxRadius);
    const maxZ = this.cellZ(z + maxRadius);
    const mySide = myFaction === 1 ? 1 : 0;

    let best = -1;
    let bestScore = Infinity;

    for (let cz = minZ; cz <= maxZ; cz++) {
      const row = cz * HASH_DIM;
      for (let cx = minX; cx <= maxX; cx++) {
        let i = this.head[row + cx];
        while (i !== -1) {
          if (i !== excludeSlot && (w.sFaction[i] === 1 ? 1 : 0) !== mySide) {
            const dx = w.sPosX[i] - x;
            const dz = w.sPosZ[i] - z;
            const d2 = dx * dx + dz * dz;
            if (d2 <= r2) {
              const aggro = w.sAggro[i] > 0.1 ? w.sAggro[i] : 1;
              const score = d2 / (aggro * aggro);
              if (score < bestScore) {
                bestScore = score;
                best = i;
              }
            }
          }
          i = this.next[i];
        }
      }
    }
    return best;
  }

  /** Count live soldiers inside a single `(cx, cz)` cell (diagnostics / tests). */
  cellCount(cx: number, cz: number): number {
    if (cx < 0 || cx >= HASH_DIM || cz < 0 || cz >= HASH_DIM) return 0;
    let n = 0;
    let i = this.head[cz * HASH_DIM + cx];
    while (i !== -1) {
      n++;
      i = this.next[i];
    }
    return n;
  }
}
