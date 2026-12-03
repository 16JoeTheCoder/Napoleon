// Unified Squad -> Division -> Wing FormationNode hierarchy.
// Drives 4Hz staggered squad pathing, 15Hz 4-bucket general AI, and per-squad rayless
// volley cones (6.5s reload, 0.25s ripple, 4.8 deg base -> 3.2 deg <30m spread).
// Pure TypeScript — zero three/DOM/Math.random.
import { BALANCE, type BalanceConfig } from "../data/balance";
import { volleyCone, type GoreBudget, type VolleySpec } from "./ballistics";
import { EV, type EventRing } from "./events";
import { startMelee } from "./melee";
import { moraleState, reloadTimeMult } from "./morale";
import type { Rng } from "./rng";
import type { SmokeGrid } from "./smokeGrid";
import type { SpatialHash } from "./spatialHash";
import type { Heightfield } from "./terrain";
import { BONE, MELEE_KIND, ORDER, type OrderId } from "./types";
import { BRAIN_PLAYER, S_ALIVE, type WorldSoA } from "./worldSoA";

export type FormationKind = "WING" | "DIVISION" | "SQUAD";
export type FormationShape = "LINE" | "COLUMN" | "SQUARE";

export const MAX_FORMATIONS = 64;
const AI_BUCKETS = 4;
const PATH_PERIOD_SEC = 0.25; // 4Hz staggered squad pathing
const AI_SUBSTEP_SEC = 1 / 60; // 1 bucket per 60Hz tick -> 15Hz per soldier
const MAX_SHOOTERS_PER_SQUAD = 24;
const SEPARATION_R = 1.05;
const ENGAGE_RANGE_M = 42;
const MELEE_PULL_M = 5.5;
const CHARGE_PULL_M = 28;

export interface FormationNode {
  id: number;
  kind: FormationKind;
  faction: number; // 0 = French, 1 = Enemy
  parentId: number;
  children: number[];
  order: OrderId;
  shape: FormationShape;
  /** Squad/node world anchor & facing. */
  x: number;
  z: number;
  yaw: number;
  /** Current 4Hz pathing waypoint. */
  goalX: number;
  goalZ: number;
  /** Line geometry: files across and spacing. */
  files: number;
  fileSpacing: number;
  rankSpacing: number;
  /** Per-squad volley cadence timer. */
  volleyCd: number;
  drummed: boolean;
  /** Live telemetry updated by 4Hz pathing pass. */
  aliveCount: number;
  avgMorale: number;
  routing: boolean;
  /** Optional marshal slot attached to this Wing/Division. */
  marshalSlot: number;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function approachAngle(cur: number, target: number, maxDelta: number): number {
  const diff = wrapAngle(target - cur);
  if (Math.abs(diff) <= maxDelta) return target;
  return wrapAngle(cur + (diff > 0 ? maxDelta : -maxDelta));
}

export class FormationTree {
  readonly nodes: FormationNode[] = [];
  readonly squads: FormationNode[] = [];

  /** Counters exposed for deterministic cadence tests. */
  pathTicks = 0;
  aiBucketTicks = 0;

  private pathAcc = 0;
  private pathCursor = 0;
  private aiAcc = 0;
  private aiBucket = 0;

  private readonly neighborScratch = new Int16Array(32);
  private readonly shooterScratch = new Int16Array(MAX_SHOOTERS_PER_SQUAD);
  private readonly slotScratch = { x: 0, z: 0 };
  private readonly volleySpec: VolleySpec = {
    shooters: this.shooterScratch,
    shooterCount: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    spreadDeg: 4.8,
    faction: 0,
    fromPlayer: false,
    torsoDmg: 110,
    headDmg: 200,
    limbDmg: 65,
    crispM: 45,
    maxM: 95,
    minDmg: 55,
    shakoPct: 15,
  };

  clear(): void {
    this.nodes.length = 0;
    this.squads.length = 0;
    this.pathAcc = 0;
    this.pathCursor = 0;
    this.aiAcc = 0;
    this.aiBucket = 0;
    this.pathTicks = 0;
    this.aiBucketTicks = 0;
  }

  addNode(
    kind: FormationKind,
    faction: number,
    parentId = -1,
    opts: {
      x?: number;
      z?: number;
      yaw?: number;
      shape?: FormationShape;
      order?: OrderId;
      files?: number;
      volleyCd?: number;
      marshalSlot?: number;
    } = {},
  ): FormationNode {
    const id = this.nodes.length;
    const x = opts.x ?? 0;
    const z = opts.z ?? 0;
    const yaw = opts.yaw ?? (faction === 1 ? Math.PI : 0);
    const node: FormationNode = {
      id,
      kind,
      faction,
      parentId,
      children: [],
      order: opts.order ?? ORDER.ADVANCE,
      shape: opts.shape ?? "LINE",
      x,
      z,
      yaw,
      goalX: x,
      goalZ: z,
      files: opts.files ?? 10,
      fileSpacing: 1.5,
      rankSpacing: 1.65,
      volleyCd: opts.volleyCd ?? 2.4 + (id % 5) * 0.65,
      drummed: false,
      aliveCount: 0,
      avgMorale: BALANCE.morale.lineStart,
      routing: false,
      marshalSlot: opts.marshalSlot ?? -1,
    };
    this.nodes.push(node);
    if (parentId >= 0 && parentId < id) {
      this.nodes[parentId].children.push(id);
    }
    if (kind === "SQUAD") this.squads.push(node);
    return node;
  }

  getNode(id: number): FormationNode | null {
    return id >= 0 && id < this.nodes.length ? this.nodes[id] : null;
  }

  /** Propagate an order down the Wing -> Division -> Squad hierarchy and into SoA soldiers. */
  setNodeOrder(nodeId: number, order: OrderId, world?: WorldSoA): void {
    const node = this.getNode(nodeId);
    if (!node) return;
    node.order = order;
    for (let i = 0; i < node.children.length; i++) {
      this.setNodeOrder(node.children[i], order, world);
    }
    if (world && node.kind === "SQUAD") {
      for (let i = 0; i < world.sHigh; i++) {
        if (world.sState[i] === S_ALIVE && world.sSquad[i] === node.id) {
          world.sOrder[i] = order;
        }
      }
    }
  }

  /** Propagate a brigade order to every node of `faction`. */
  setFactionOrder(faction: number, order: OrderId, world?: WorldSoA): void {
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.faction === faction) n.order = order;
    }
    if (world) {
      const side = faction === 1 ? 1 : 0;
      for (let i = 0; i < world.sHigh; i++) {
        if (world.sState[i] === S_ALIVE && (world.sFaction[i] === 1 ? 1 : 0) === side) {
          world.sOrder[i] = order;
        }
      }
    }
  }

  /** Assign a soldier slot to a squad and its formation rank/file index. */
  assignSoldier(w: WorldSoA, slot: number, squadId: number, rankIdx: number): void {
    w.sSquad[slot] = squadId;
    w.sRankIdx[slot] = rankIdx & 255;
    const sq = this.getNode(squadId);
    if (sq) w.sOrder[slot] = sq.order;
  }

  /** Compute world (x, z) target for `rankIdx` inside `squad`. */
  slotWorldPos(squad: FormationNode, rankIdx: number, out: { x: number; z: number }): void {
    let lx = 0;
    let lz = 0;
    if (squad.shape === "COLUMN") {
      const cols = Math.max(2, Math.min(4, squad.files));
      const f = rankIdx % cols;
      const r = Math.floor(rankIdx / cols);
      lx = (f - (cols - 1) * 0.5) * squad.fileSpacing;
      lz = -r * squad.rankSpacing;
    } else if (squad.shape === "SQUARE") {
      const sideLen = Math.max(3, Math.ceil(squad.files * 0.5));
      const perim = sideLen * 4;
      const idx = rankIdx % perim;
      const edge = Math.floor(idx / sideLen);
      const pos = (idx % sideLen) - (sideLen - 1) * 0.5;
      const half = sideLen * 0.5 * squad.fileSpacing;
      if (edge === 0) {
        lx = pos * squad.fileSpacing;
        lz = half;
      } else if (edge === 1) {
        lx = half;
        lz = -pos * squad.fileSpacing;
      } else if (edge === 2) {
        lx = -pos * squad.fileSpacing;
        lz = -half;
      } else {
        lx = -half;
        lz = pos * squad.fileSpacing;
      }
    } else {
      // LINE: files wide, ranks deep behind the front rank
      const cols = Math.max(1, squad.files);
      const f = rankIdx % cols;
      const r = Math.floor(rankIdx / cols);
      lx = (f - (cols - 1) * 0.5) * squad.fileSpacing;
      lz = -r * squad.rankSpacing;
    }
    const c = Math.cos(squad.yaw);
    const s = Math.sin(squad.yaw);
    // local +Z is forward (sin(yaw), cos(yaw)), local +X is right (cos(yaw), -sin(yaw))
    out.x = squad.x + lx * c + lz * s;
    out.z = squad.z - lx * s + lz * c;
  }

  /**
   * Main step: runs 4Hz staggered squad pathing + 15Hz 4-bucket soldier AI + per-squad
   * rayless volley cadence. Zero heap allocations.
   */
  step(
    dt: number,
    w: WorldSoA,
    hf: Heightfield,
    hash: SpatialHash,
    smoke: SmokeGrid,
    rng: Rng,
    ev: EventRing,
    budget: GoreBudget,
    playerFaction: number,
    playerSquadId: number,
    onPlayerSquadDrum: () => void,
    onPlayerSquadFeu: () => void,
    B: BalanceConfig = BALANCE,
  ): void {
    if (this.squads.length === 0) return;

    // 1. 4Hz staggered squad pathing
    this.pathAcc += dt;
    const staggerSlice = Math.max(1, Math.ceil(this.squads.length / 4));
    const subPeriod = PATH_PERIOD_SEC / 4;
    let pathGuard = 0;
    while (this.pathAcc >= subPeriod && pathGuard++ < 4) {
      this.pathAcc -= subPeriod;
      this.pathTicks++;
      for (let k = 0; k < staggerSlice; k++) {
        const idx = (this.pathCursor + k) % this.squads.length;
        this.stepSquadPath(this.squads[idx], PATH_PERIOD_SEC, w, hf, hash, B);
      }
      this.pathCursor = (this.pathCursor + staggerSlice) % this.squads.length;
      this.rollupParents();
    }

    // 2. 15Hz 4-bucket general AI (1 bucket per 1/60s tick -> each soldier evaluated at 15Hz)
    this.aiAcc += dt;
    let aiGuard = 0;
    while (this.aiAcc >= AI_SUBSTEP_SEC && aiGuard++ < 4) {
      this.aiAcc -= AI_SUBSTEP_SEC;
      this.stepAIBucket(this.aiBucket, AI_SUBSTEP_SEC * AI_BUCKETS, w, hf, hash, ev, B);
      this.aiBucket = (this.aiBucket + 1) & 3;
      this.aiBucketTicks++;
    }

    // 3. Smoothly integrate AI soldier positions every frame from their 15Hz velocity
    const halfBound = hf.half - 2;
    for (let i = 0; i < w.sHigh; i++) {
      if (w.sState[i] !== S_ALIVE) continue;
      if (w.sBrain[i] === BRAIN_PLAYER) continue;
      if (w.sHorse[i] >= 0) continue;
      if (w.sHitStop[i] !== 0) continue;
      const vx = w.sVelX[i];
      const vz = w.sVelZ[i];
      if (vx !== 0 || vz !== 0) {
        let nx = w.sPosX[i] + vx * dt;
        let nz = w.sPosZ[i] + vz * dt;
        if (nx < -halfBound) nx = -halfBound;
        else if (nx > halfBound) nx = halfBound;
        if (nz < -halfBound) nz = -halfBound;
        else if (nz > halfBound) nz = halfBound;
        w.sPosX[i] = nx;
        w.sPosZ[i] = nz;
        w.sPosY[i] = hf.heightAt(nx, nz);
      }
    }

    // 4. Per-squad Rayless Volley Cones (6.5s reload, 0.25s ripple, 4.8 deg -> 3.2 deg <30m)
    this.stepSquadVolleys(dt, w, hash, smoke, rng, ev, budget, playerFaction, playerSquadId, onPlayerSquadDrum, onPlayerSquadFeu, B);
  }

  /** 4Hz pathing update for one squad node. */
  private stepSquadPath(sq: FormationNode, dtPath: number, w: WorldSoA, hf: Heightfield, hash: SpatialHash, B: BalanceConfig): void {
    let alive = 0;
    let moraleSum = 0;
    for (let i = 0; i < w.sHigh; i++) {
      if (w.sState[i] === S_ALIVE && w.sSquad[i] === sq.id) {
        alive++;
        moraleSum += w.sMorale[i];
      }
    }
    sq.aliveCount = alive;
    sq.avgMorale = alive > 0 ? moraleSum / alive : 0;
    sq.routing = alive > 0 && moraleState(sq.avgMorale, B) === "ROUTING";
    if (alive === 0) return;

    if (sq.routing) {
      const rearZ = sq.faction === 1 ? hf.half - 12 : -(hf.half - 12);
      sq.goalX = sq.x;
      sq.goalZ = rearZ;
      sq.yaw = sq.faction === 1 ? 0 : Math.PI;
      const move = B.player.walkMps * 1.15 * dtPath;
      const dz = sq.goalZ - sq.z;
      if (Math.abs(dz) > 1) sq.z += Math.sign(dz) * Math.min(Math.abs(dz), move);
      return;
    }

    const enemy = hash.nearestEnemy(w, sq.x, sq.z, 150, sq.faction);
    if (enemy >= 0) {
      const ex = w.sPosX[enemy];
      const ez = w.sPosZ[enemy];
      const dx = ex - sq.x;
      const dz = ez - sq.z;
      const dist = Math.hypot(dx, dz);
      const desiredYaw = Math.atan2(dx, dz);
      sq.yaw = approachAngle(sq.yaw, desiredYaw, 1.8 * dtPath);

      if (sq.order === ORDER.HOLD) {
        sq.goalX = sq.x;
        sq.goalZ = sq.z;
      } else if (sq.order === ORDER.CHARGE) {
        sq.goalX = ex;
        sq.goalZ = ez;
        if (dist > 2.0) {
          const step = Math.min(dist - 1.5, B.player.walkMps * 1.12 * dtPath);
          const nx = sq.x + (dx / dist) * step;
          const nz = sq.z + (dz / dist) * step;
          if (hf.slopeAt(nx, nz) < 0.85) {
            sq.x = nx;
            sq.z = nz;
          }
        }
      } else {
        // ORDER.ADVANCE: march up to crisp volley range (~36-42m)
        const desiredDist = ENGAGE_RANGE_M;
        sq.goalX = ex - (dx / Math.max(1, dist)) * desiredDist;
        sq.goalZ = ez - (dz / Math.max(1, dist)) * desiredDist;
        if (dist > desiredDist + 1.5) {
          const step = Math.min(dist - desiredDist, B.player.walkMps * 0.78 * dtPath);
          const nx = sq.x + (dx / dist) * step;
          const nz = sq.z + (dz / dist) * step;
          if (hf.slopeAt(nx, nz) < 0.75) {
            sq.x = nx;
            sq.z = nz;
          }
        }
      }
    }
    const clampBound = hf.half - 8;
    if (sq.x < -clampBound) sq.x = -clampBound;
    else if (sq.x > clampBound) sq.x = clampBound;
    if (sq.z < -clampBound) sq.z = -clampBound;
    else if (sq.z > clampBound) sq.z = clampBound;
  }

  /** Roll up aliveCount / avgMorale / centroid from Squads -> Divisions -> Wings. */
  private rollupParents(): void {
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i];
      if (n.kind === "SQUAD" || n.children.length === 0) continue;
      let alive = 0;
      let mSum = 0;
      let cx = 0;
      let cz = 0;
      for (let k = 0; k < n.children.length; k++) {
        const c = this.nodes[n.children[k]];
        if (!c || c.aliveCount === 0) continue;
        alive += c.aliveCount;
        mSum += c.avgMorale * c.aliveCount;
        cx += c.x * c.aliveCount;
        cz += c.z * c.aliveCount;
      }
      n.aliveCount = alive;
      if (alive > 0) {
        n.avgMorale = mSum / alive;
        n.x = cx / alive;
        n.z = cz / alive;
        n.routing = n.avgMorale < BALANCE.morale.routAt;
      } else {
        n.avgMorale = 0;
        n.routing = false;
      }
    }
  }

  /** 15Hz 4-bucket AI: steers soldier `i` with `(i & 3) === bucket` using the 4m spatial hash. */
  private stepAIBucket(bucket: number, dtAI: number, w: WorldSoA, _hf: Heightfield, hash: SpatialHash, ev: EventRing, B: BalanceConfig): void {
    const high = w.sHigh;
    const slotPos = this.slotScratch;
    const neighbors = this.neighborScratch;

    for (let i = bucket; i < high; i += AI_BUCKETS) {
      if (w.sState[i] !== S_ALIVE) continue;
      if (w.sBrain[i] === BRAIN_PLAYER) continue;
      if (w.sHorse[i] >= 0) continue;
      if (w.sHitStop[i] !== 0) continue;
      if (moraleState(w.sMorale[i], B) === "ROUTING") continue;

      const sqId = w.sSquad[i];
      const sq = sqId >= 0 && sqId < this.nodes.length ? this.nodes[sqId] : null;
      const sx = w.sPosX[i];
      const sz = w.sPosZ[i];
      const order = sq ? sq.order : w.sOrder[i];

      // 1. Check close enemy via 4m spatial hash (melee pull or charge)
      const pullR = order === ORDER.CHARGE ? CHARGE_PULL_M : MELEE_PULL_M;
      const nearEnemy = hash.nearestEnemy(w, sx, sz, pullR, w.sFaction[i], i);
      if (nearEnemy >= 0) {
        w.sTarget[i] = nearEnemy;
        const ex = w.sPosX[nearEnemy];
        const ez = w.sPosZ[nearEnemy];
        const dx = ex - sx;
        const dz = ez - sz;
        const dist = Math.hypot(dx, dz);
        w.sYaw[i] = Math.atan2(dx, dz);

        if (dist <= B.melee.bayonetReachM * 0.92) {
          w.sVelX[i] = 0;
          w.sVelZ[i] = 0;
          if (w.sMeleePhase[i] === 0 && w.sMeleeCd[i] <= 0 && w.sStagger[i] <= 0) {
            startMelee(w, i, MELEE_KIND.BAYONET, ev);
            w.sMeleeCd[i] = 0.72;
          }
          continue;
        }
        // close into melee reach
        const spd = order === ORDER.CHARGE ? B.player.sprintMps * 0.88 : B.player.walkMps * 0.95;
        w.sVelX[i] = (dx / Math.max(0.01, dist)) * spd;
        w.sVelZ[i] = (dz / Math.max(0.01, dist)) * spd;
        continue;
      }

      // 2. Otherwise hold/march to formation slot with local separation
      let tx = sx;
      let tz = sz;
      let targetYaw = w.sYaw[i];
      if (sq) {
        this.slotWorldPos(sq, w.sRankIdx[i], slotPos);
        tx = slotPos.x;
        tz = slotPos.z;
        targetYaw = sq.yaw;
      }

      let gx = tx - sx;
      let gz = tz - sz;
      const gDist = Math.hypot(gx, gz);

      // Local comrade separation from 4m spatial hash
      let sepX = 0;
      let sepZ = 0;
      const nn = hash.queryRadius(w, sx, sz, SEPARATION_R, neighbors, i);
      for (let k = 0; k < nn; k++) {
        const j = neighbors[k];
        const rx = sx - w.sPosX[j];
        const rz = sz - w.sPosZ[j];
        const d2 = rx * rx + rz * rz;
        if (d2 > 1e-5 && d2 < SEPARATION_R * SEPARATION_R) {
          const d = Math.sqrt(d2);
          const push = (SEPARATION_R - d) / SEPARATION_R;
          sepX += (rx / d) * push * 2.2;
          sepZ += (rz / d) * push * 2.2;
        }
      }

      if (gDist > 0.35) {
        const maxSpd = order === ORDER.CHARGE ? B.player.sprintMps * 0.85 : B.player.walkMps * 0.9;
        const spd = Math.min(maxSpd, gDist * 2.4);
        gx = (gx / gDist) * spd + sepX;
        gz = (gz / gDist) * spd + sepZ;
        w.sVelX[i] = gx;
        w.sVelZ[i] = gz;
        w.sYaw[i] = approachAngle(w.sYaw[i], gDist > 2.2 ? Math.atan2(gx, gz) : targetYaw, 5.0 * dtAI);
      } else {
        w.sVelX[i] = sepX * 0.5;
        w.sVelZ[i] = sepZ * 0.5;
        w.sYaw[i] = approachAngle(w.sYaw[i], targetYaw, 5.0 * dtAI);
      }
    }
  }

  /** Per-squad Rayless Volley Cones: 6.5s reload, 0.25s ripple, 4.8 deg -> 3.2 deg <30m. */
  private stepSquadVolleys(
    dt: number,
    w: WorldSoA,
    hash: SpatialHash,
    smoke: SmokeGrid,
    rng: Rng,
    ev: EventRing,
    budget: GoreBudget,
    playerFaction: number,
    playerSquadId: number,
    onPlayerSquadDrum: () => void,
    onPlayerSquadFeu: () => void,
    B: BalanceConfig,
  ): void {
    const W = B.weapons;
    const halfSync = W.volleySyncWindowSec * 0.5;

    for (let s = 0; s < this.squads.length; s++) {
      const sq = this.squads[s];
      if (sq.aliveCount < 2 || sq.routing) continue;
      // charging squads close with bayonets rather than stopping to volley
      if (sq.order === ORDER.CHARGE) continue;

      const timeMult = reloadTimeMult(sq.avgMorale, B);
      sq.volleyCd -= dt / timeMult;

      const isPlayerSq = sq.id === playerSquadId || (playerSquadId < 0 && sq.faction === playerFaction && s === 0);
      if (!sq.drummed && sq.volleyCd <= halfSync && sq.volleyCd > 0) {
        sq.drummed = true;
        ev.push(EV.DRUM, sq.id);
        if (isPlayerSq) onPlayerSquadDrum();
      }
      if (sq.volleyCd > 0) continue;
      sq.drummed = false;

      // collect ready shooters in this squad
      let n = 0;
      let cx = 0;
      let cz = 0;
      for (let i = 0; i < w.sHigh && n < MAX_SHOOTERS_PER_SQUAD; i++) {
        if (w.sState[i] !== S_ALIVE || w.sSquad[i] !== sq.id) continue;
        if (w.sBrain[i] === BRAIN_PLAYER) continue;
        if (w.sChambered[i] !== 1 || w.sReload[i] > 0 || w.sStagger[i] > 0) continue;
        if ((w.sLimb[i] & (1 << BONE.R_ARM)) === 0) continue;
        this.shooterScratch[n++] = i;
        cx += w.sPosX[i];
        cz += w.sPosZ[i];
      }
      if (n < 2) {
        sq.volleyCd = 1.0;
        continue;
      }
      cx /= n;
      cz /= n;

      const target = hash.nearestEnemy(w, cx, cz, W.aiMaxRangeM, sq.faction);
      if (target < 0) {
        sq.volleyCd = 0.8;
        continue;
      }

      const tx = w.sPosX[target];
      const ty = w.sPosY[target];
      const tz = w.sPosZ[target];
      const dist = Math.hypot(cx - tx, cz - tz);

      const spec = this.volleySpec;
      spec.shooters = this.shooterScratch;
      spec.shooterCount = n;
      spec.targetX = tx;
      spec.targetY = ty;
      spec.targetZ = tz;
      spec.spreadDeg = dist < W.aiCloseM ? W.aiSpreadCloseDeg : W.aiSpreadBaseDeg;
      spec.faction = sq.faction;
      spec.fromPlayer = false;
      spec.torsoDmg = W.musketDamageTorso;
      spec.headDmg = W.musketDamageHead;
      spec.limbDmg = W.musketDamageLimb;
      spec.crispM = W.musketRangeCrispM;
      spec.maxM = W.aiMaxRangeM;
      spec.minDmg = W.musketMinDamage;
      spec.shakoPct = B.gore.musketShakoPct;

      volleyCone(w, smoke, rng, ev, budget, spec);

      // 6.5s AI reload + 0.25s staggered ripple across ranks
      const cols = Math.max(1, sq.files);
      for (let k = 0; k < n; k++) {
        const i = this.shooterScratch[k];
        const rankRow = Math.floor(w.sRankIdx[i] / cols);
        w.sChambered[i] = 0;
        w.sReload[i] = W.aiReloadSec * timeMult + rankRow * W.aiRippleSec;
        // add tiny muzzle smoke puff into the shared 32x32 grid
        if ((k & 3) === 0) smoke.add(w.sPosX[i], w.sPosZ[i], 0.45, 3.0);
      }

      ev.push(EV.FEU, sq.id, isPlayerSq ? 1 : 0);
      if (isPlayerSq) onPlayerSquadFeu();
      sq.volleyCd = W.aiReloadSec + (sq.id % 3) * 0.15;
    }
  }
}
