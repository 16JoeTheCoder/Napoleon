// Pure 2-state Snap-Shatter breakable props (INTACT = 0 -> RUINED = 1).
// Rendered in 1 merged draw call via PROP_VERT uState[128]. Zero three/DOM/Math.random.
import { EV, type EventRing } from "./events";

export const MAX_PROPS = 128;

export const PROP_KIND = {
  WOODEN_FENCE: 0,
  ARTILLERY_CART: 1,
  EARTHWORK_REDOUBT: 2,
  VILLAGE_BARN: 3,
} as const;
export type PropKind = (typeof PROP_KIND)[keyof typeof PROP_KIND];

export const PROP_STATE = {
  INTACT: 0,
  RUINED: 1,
} as const;

export const PROP_DEFAULT_RADIUS: readonly number[] = [2.2, 2.0, 3.6, 5.2];
export const PROP_DEFAULT_HP: readonly number[] = [80, 120, 180, 260];

export class PropWorld {
  readonly maxProps = MAX_PROPS;
  count = 0;
  /** 0 = INTACT, 1 = RUINED */
  readonly state = new Uint8Array(MAX_PROPS);
  readonly kind = new Uint8Array(MAX_PROPS);
  readonly x = new Float32Array(MAX_PROPS);
  readonly y = new Float32Array(MAX_PROPS);
  readonly z = new Float32Array(MAX_PROPS);
  readonly yaw = new Float32Array(MAX_PROPS);
  readonly radius = new Float32Array(MAX_PROPS);
  readonly hp = new Float32Array(MAX_PROPS);
  /** Bumped whenever any prop transitions INTACT -> RUINED so renderer updates uState once. */
  version = 0;

  clear(): void {
    this.count = 0;
    this.state.fill(0);
    this.kind.fill(0);
    this.hp.fill(0);
    this.version++;
  }

  add(kind: PropKind, x: number, y: number, z: number, yaw = 0, hp?: number, radius?: number): number {
    if (this.count >= MAX_PROPS) return -1;
    const i = this.count++;
    this.kind[i] = kind;
    this.state[i] = PROP_STATE.INTACT;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.yaw[i] = yaw;
    this.radius[i] = radius ?? PROP_DEFAULT_RADIUS[kind] ?? 2.5;
    this.hp[i] = hp ?? PROP_DEFAULT_HP[kind] ?? 120;
    this.version++;
    return i;
  }

  /** Apply splash damage (cannonball/canister) to all intact props inside `blastRadius + prop.radius`. */
  damageRadius(bx: number, bz: number, blastRadius: number, damage: number, ev: EventRing | null = null): number {
    let broken = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.state[i] !== PROP_STATE.INTACT) continue;
      const dx = this.x[i] - bx;
      const dz = this.z[i] - bz;
      const reach = blastRadius + this.radius[i];
      if (dx * dx + dz * dz > reach * reach) continue;
      const d = Math.hypot(dx, dz);
      const falloff = Math.max(0.25, 1 - d / Math.max(1, reach));
      this.hp[i] -= damage * falloff;
      if (this.hp[i] <= 0) {
        this.shatter(i, ev);
        broken++;
      }
    }
    return broken;
  }

  /** Immediate 2-state Snap-Shatter transition (`INTACT` -> `RUINED`). */
  shatter(idx: number, ev: EventRing | null = null): boolean {
    if (idx < 0 || idx >= this.count || this.state[idx] !== PROP_STATE.INTACT) return false;
    this.state[idx] = PROP_STATE.RUINED;
    this.hp[idx] = 0;
    this.version++;
    if (ev) ev.push(EV.PROP_BREAK, this.x[idx], this.y[idx], this.z[idx], idx, this.kind[idx]);
    return true;
  }

  intactCount(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.state[i] === PROP_STATE.INTACT) n++;
    return n;
  }

  ruinedCount(): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.state[i] === PROP_STATE.RUINED) n++;
    return n;
  }
}
