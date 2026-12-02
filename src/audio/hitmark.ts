// The dedicated, un-stealable, un-ducked Player/UX hitmarker voice.
//
// Spec 05 §2: every hitmarker is a `28ms` `420Hz -> 110Hz` thud that is NEVER ducked by
// cannon blasts and NEVER stolen by distance — it sits on its own bus so a nearby 100-gun
// Grand Battery cannot mask the fact that your ball just found a man.
//
// Slice 3's `audioEngine.ts` adopts this bus as one of the 4 un-stealable Player/UX voices.
import { BALANCE } from "../data/balance";

type Ctor = typeof AudioContext;

export class HitmarkVoice {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private lastAt = -1;
  /** guards against a fresh AudioContext being created before the first user gesture */
  private unlocked = false;

  get available(): boolean {
    return this.ctx !== null && this.ctx.state !== "closed";
  }

  /** Must be called from a real user gesture (the "Enter Camp" click / first pointer lock). */
  unlock(): void {
    if (this.unlocked) {
      void this.ctx?.resume();
      return;
    }
    const AC: Ctor | undefined = typeof AudioContext !== "undefined" ? AudioContext : undefined;
    if (!AC) return;
    try {
      this.ctx = new AC();
      // a standalone gain node straight to the destination: no sidechain, no world bus
      this.bus = this.ctx.createGain();
      this.bus.gain.value = BALANCE.audio.masterVolume;
      this.bus.connect(this.ctx.destination);
      this.unlocked = true;
      void this.ctx.resume();
    } catch {
      this.ctx = null;
      this.bus = null;
    }
  }

  setMasterVolume(v: number): void {
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /**
   * One 28ms thud. `kill` raises the peak slightly and starts a hair sharper so a kill
   * reads distinctly from a body hit without adding a second voice.
   */
  thud(kill = false): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || ctx.state === "suspended") return;
    const now = ctx.currentTime;
    // never stack two thuds inside the same 28ms window
    if (this.lastAt >= 0 && now - this.lastAt < 0.012) return;
    this.lastAt = now;

    const B = BALANCE.player;
    const dur = Math.max(0.005, B.thudMs / 1000);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    const from = B.thudFromHz * (kill ? 1.06 : 1);
    const to = B.thudToHz * (kill ? 0.9 : 1);
    osc.frequency.setValueAtTime(from, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), now + dur);

    const peak = kill ? 0.5 : 0.34;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + dur * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(gain);
    gain.connect(bus);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    osc.onended = (): void => {
      gain.disconnect();
      osc.disconnect();
    };
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  dispose(): void {
    if (this.bus) this.bus.disconnect();
    void this.ctx?.close();
    this.ctx = null;
    this.bus = null;
    this.unlocked = false;
  }
}

/** Singleton shared by the HUD and the sim event drain. */
export const HITMARK_VOICE = new HitmarkVoice();
