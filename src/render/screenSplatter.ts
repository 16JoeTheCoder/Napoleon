// 3-channel Screen-Space Splatter overlay (Blood / Mud / Powder Grime).
// Enforces a strict 35% clear radial center safe-zone around the iron sights;
// droplets drip down the outer 65% edges and fade over 5-7s.
// `H` sleeve-wipe clears the lens in 0.35s (non-interrupting: reload pauses with zero reset).
import { BALANCE } from "../data/balance";
import { EV, type EventRing } from "../sim/events";

export const SPLATTER_KIND = {
  BLOOD: 0,
  MUD: 1,
  POWDER: 2,
} as const;
export type SplatterKind = (typeof SPLATTER_KIND)[keyof typeof SPLATTER_KIND];

/** Strict 35% clear center sight-ring (normalized radius from canvas center). */
export const SAFE_CENTER_RADIUS_FRAC = 0.35;
const MAX_DROPS = 96;

interface Drop {
  active: boolean;
  kind: number;
  /** Normalized screen coordinates [0..1] */
  x: number;
  y: number;
  r: number;
  vy: number;
  age: number;
  ttl: number;
  alpha: number;
}

/**
 * Pure helper: sample a droplet position strictly outside the 35% clear center safe-zone.
 * `uAngle`, `uRadius` in [0, 1). Returns normalized `[nx, ny]` in [0..1] x [0..1].
 */
export function sampleOuterRing(uAngle: number, uRadius: number): [number, number] {
  const ang = uAngle * Math.PI * 2;
  // normalized radius in [0.37 .. 0.66] around (0.5, 0.5) so distance from center > 0.35 * 0.5?
  // Note: full half-diagonal is ~0.707; 35% of half-height/half-width is radius 0.35 in [-1..+1] space,
  // i.e. 0.175 in [0..1] space. We enforce rNorm >= SAFE_CENTER_RADIUS_FRAC (0.35) in [-1..+1] space!
  const rNorm = SAFE_CENTER_RADIUS_FRAC + 0.04 + uRadius * (1.0 - SAFE_CENTER_RADIUS_FRAC - 0.04);
  const nx = Math.max(0.02, Math.min(0.98, 0.5 + Math.cos(ang) * rNorm * 0.5));
  const ny = Math.max(0.02, Math.min(0.98, 0.5 + Math.sin(ang) * rNorm * 0.5));
  return [nx, ny];
}

export class ScreenSplatter {
  private readonly canvas: HTMLCanvasElement | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly drops: Drop[] = [];
  private wipeT = 0;
  private wipeDur = 0.35;
  private seed = 41;
  private dirty = false;

  constructor(canvas: HTMLCanvasElement | null) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    for (let i = 0; i < MAX_DROPS; i++) {
      this.drops.push({ active: false, kind: 0, x: 0, y: 0, r: 0, vy: 0, age: 0, ttl: 6, alpha: 0 });
    }
  }

  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.drops.length; i++) if (this.drops[i].active) n++;
    return n;
  }

  get wiping(): boolean {
    return this.wipeT > 0;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  add(kind: SplatterKind, amount: number): void {
    const count = Math.max(1, Math.min(14, Math.round(amount * (kind === SPLATTER_KIND.POWDER ? 4 : 10))));
    for (let k = 0; k < count; k++) {
      let slot = this.drops.find((d) => !d.active);
      if (!slot) slot = this.drops[Math.floor(this.rand() * MAX_DROPS)];
      const [nx, ny] = sampleOuterRing(this.rand(), this.rand());
      slot.active = true;
      slot.kind = kind;
      slot.x = nx;
      slot.y = ny;
      slot.r = (kind === SPLATTER_KIND.POWDER ? 0.012 : 0.022) + this.rand() * 0.035;
      slot.vy = kind === SPLATTER_KIND.POWDER ? 0.004 : 0.014 + this.rand() * 0.022;
      slot.age = 0;
      slot.ttl = 5.0 + this.rand() * 2.0; // fades over 5-7s
      slot.alpha = Math.min(0.88, 0.42 + amount * 0.45);
    }
    this.dirty = true;
  }

  startWipe(durSec = 0.35): void {
    this.wipeDur = Math.max(0.05, durSec);
    this.wipeT = this.wipeDur;
    this.dirty = true;
  }

  clear(): void {
    for (const d of this.drops) d.active = false;
    this.wipeT = 0;
    if (this.ctx && this.canvas) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.dirty = false;
  }

  consume(ev: EventRing): void {
    for (let i = 0; i < ev.count; i++) {
      if (ev.kind[i] !== EV.SPLATTER) continue;
      const k = ev.a[i] | 0;
      const amt = ev.b[i];
      if (k === 3) this.startWipe(amt > 0 ? amt : 0.35);
      else if (k === 0 || k === 1 || k === 2) this.add(k as SplatterKind, amt);
    }
  }

  update(dt: number): void {
    let any = false;
    if (this.wipeT > 0) {
      this.wipeT = Math.max(0, this.wipeT - dt);
      const progress = 1 - this.wipeT / this.wipeDur; // 0 -> 1 sweep left-to-right
      for (let i = 0; i < this.drops.length; i++) {
        const d = this.drops[i];
        if (!d.active) continue;
        if (d.x <= progress + 0.08) d.active = false;
      }
      any = true;
    }

    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      d.age += dt;
      d.y += d.vy * dt;
      if (d.age >= d.ttl || d.y > 1.08) {
        d.active = false;
      } else {
        any = true;
      }
    }

    if (!any && !this.dirty) return;
    this.render();
    this.dirty = any;
  }

  private render(): void {
    const ctx = this.ctx;
    const canvas = this.canvas;
    if (!ctx || !canvas || canvas.width === 0 || canvas.height === 0) return;
    const w = canvas.width;
    const h = canvas.height;
    const minDim = Math.min(w, h);
    const reduced = BALANCE.gore.reducedMode;

    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      const fade = Math.max(0, 1 - d.age / d.ttl);
      const a = d.alpha * fade;
      if (a <= 0.01) continue;

      const x = d.x * w;
      const y = d.y * h;
      const rad = d.r * minDim;
      const effectiveKind = reduced && d.kind === SPLATTER_KIND.BLOOD ? SPLATTER_KIND.MUD : d.kind;

      if (effectiveKind === SPLATTER_KIND.BLOOD) {
        ctx.fillStyle = `rgba(118, 12, 16, ${a.toFixed(3)})`;
      } else if (effectiveKind === SPLATTER_KIND.MUD) {
        ctx.fillStyle = `rgba(68, 52, 34, ${a.toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(52, 54, 58, ${(a * 0.72).toFixed(3)})`;
      }

      ctx.beginPath();
      ctx.ellipse(x, y, rad, rad * (1 + d.age * 0.12), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Punch a guaranteed 35% clear radial center safe-zone around the iron sights
    const safeR = minDim * 0.5 * SAFE_CENTER_RADIUS_FRAC;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, safeR * 0.85, w * 0.5, h * 0.5, safeR * 1.12);
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, safeR * 1.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Draw subtle sleeve-wipe motion streak during the 0.35s H wipe
    if (this.wipeT > 0) {
      const progress = 1 - this.wipeT / this.wipeDur;
      const sx = progress * w;
      ctx.fillStyle = "rgba(28, 36, 62, 0.22)";
      ctx.fillRect(sx - w * 0.08, 0, w * 0.14, h);
    }
  }
}
