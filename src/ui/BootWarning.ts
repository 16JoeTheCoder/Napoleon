// 17+ Brutality Gate & Pre-Warm Shield:
//   * Stark parchment 17+ warning + Brutality: Full / Reduced toggle
//   * Shows live progress for the 30-frame hardware tier probe (Low/Med/High) + compileAsync()
//   * Strictly disables "Enter Camp" wax-seal button until pre-warm resolves
//   * Clicking "Enter Camp" unlocks Web Audio AudioContext and transitions to MainMenu
import { BALANCE, patchBalance } from "../data/balance";
import type { Tier } from "../render/renderer";

export interface BootWarningCallbacks {
  onEnterCamp: (brutality: "FULL" | "REDUCED") => void;
  onBrutalityChange?: (brutality: "FULL" | "REDUCED") => void;
}

export class BootWarning {
  readonly el: HTMLDivElement;
  private enterBtn: HTMLButtonElement;
  private statusEl: HTMLParagraphElement;
  private barFill: HTMLElement;
  private fullBtn: HTMLButtonElement;
  private redBtn: HTMLButtonElement;
  private brutality: "FULL" | "REDUCED";
  private ready = false;
  private cbs: BootWarningCallbacks;

  constructor(parent: HTMLElement, cbs: BootWarningCallbacks) {
    this.cbs = cbs;
    this.brutality = BALANCE.gore.reducedMode ? "REDUCED" : "FULL";

    const el = document.createElement("div");
    el.id = "boot-warning";
    el.className = "screen";
    el.innerHTML = `
      <div class="parchment">
        <p class="age">17+</p>
        <h1>Graphic Battlefield Violence</h1>
        <p>Low-poly Napoleonic combat featuring modular limb dismemberment, arterial blood bursts, permanent stained ground, and cannon trauma.</p>
        <hr class="rule" />
        <div class="toggle-row" style="justify-content:center">
          <span><b>Brutality Setting</b></span>
          <div class="seg">
            <button type="button" class="b-full">Full</button>
            <button type="button" class="b-red">Reduced</button>
          </div>
        </div>
        <p class="status">Probing graphics hardware &amp; pre-warming WebGL2 shaders…</p>
        <div class="bar"><i></i></div>
        <button type="button" class="wax-btn enter" disabled>Enter Camp</button>
        <p class="muted" style="margin-top:10px">Clicking Enter Camp unlocks Web Audio &amp; enters the Command Tent.</p>
      </div>
    `;
    parent.appendChild(el);
    this.el = el;

    this.enterBtn = el.querySelector(".enter") as HTMLButtonElement;
    this.statusEl = el.querySelector(".status") as HTMLParagraphElement;
    this.barFill = el.querySelector(".bar > i") as HTMLElement;
    this.fullBtn = el.querySelector(".b-full") as HTMLButtonElement;
    this.redBtn = el.querySelector(".b-red") as HTMLButtonElement;

    const syncButtons = (): void => {
      this.fullBtn.classList.toggle("on", this.brutality === "FULL");
      this.redBtn.classList.toggle("on", this.brutality === "REDUCED");
      patchBalance({ gore: { reducedMode: this.brutality === "REDUCED" } });
    };
    syncButtons();

    this.fullBtn.addEventListener("click", () => {
      this.brutality = "FULL";
      syncButtons();
      this.cbs.onBrutalityChange?.("FULL");
    });
    this.redBtn.addEventListener("click", () => {
      this.brutality = "REDUCED";
      syncButtons();
      this.cbs.onBrutalityChange?.("REDUCED");
    });
    this.enterBtn.addEventListener("click", () => {
      if (!this.ready) return;
      this.close();
      this.cbs.onEnterCamp(this.brutality);
    });
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  get isReady(): boolean {
    return this.ready;
  }

  setProgress(frac: number, label: string): void {
    const pct = Math.max(0, Math.min(100, Math.round(frac * 100)));
    this.barFill.style.width = `${pct}%`;
    this.statusEl.textContent = label;
  }

  markReady(tier: Tier): void {
    this.ready = true;
    this.barFill.style.width = "100%";
    this.statusEl.textContent = `Shaders compiled · Quality Tier: ${tier} — Ready.`;
    this.enterBtn.disabled = false;
  }

  close(): void {
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
