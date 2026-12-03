// Collapsible F9 Dev Admin / Live Balance Drawer (completely hidden from normal player HUD).
// Every slider calls patchBalance() live so the very next stepSim() tick reads the new value.
import { BALANCE, balanceJSON, patchBalance, resetBalance, type DeepPartial, type BalanceConfig } from "../data/balance";

export interface FateLedgerBridge {
  witnessedDesaix: boolean;
  coalitionBroken: boolean;
  lannesSurvived: boolean;
  elsterBridgeHeld: boolean;
  insubordinationCount: number;
  napoleonFavor: number;
}

export interface AdminDrawerCallbacks {
  onClose: () => void;
  onSpawnCanister: () => void;
  onTriggerMarshalFall: () => void;
  onSkipToPivot: () => void;
  getFateLedger?: () => FateLedgerBridge | null;
  onFateLedgerChange?: (patch: Partial<FateLedgerBridge>) => void;
}

interface SliderSpec {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (v: number) => DeepPartial<BalanceConfig>;
  fmt?: (v: number) => string;
}

export class AdminDrawerF9 {
  readonly el: HTMLDivElement;
  private cbs: AdminDrawerCallbacks;
  private sliders: Array<{ spec: SliderSpec; input: HTMLInputElement; val: HTMLSpanElement }> = [];
  private reducedChk!: HTMLInputElement;
  private copyBtn!: HTMLButtonElement;
  private fateChecks: Record<string, HTMLInputElement> = {};
  private fateInsubInput!: HTMLInputElement;
  private fateInsubVal!: HTMLSpanElement;

  constructor(parent: HTMLElement, cbs: AdminDrawerCallbacks) {
    this.cbs = cbs;
    const el = document.createElement("div");
    el.id = "admin-drawer";
    el.className = "hidden";
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <h2 style="margin:0">F9 ADMIN &amp; BALANCE</h2>
        <button type="button" class="close-btn">Close [F9]</button>
      </div>
      <div style="margin-bottom:8px">
        <button type="button" class="dbg-canister">Spawn Canister Barrage</button>
        <button type="button" class="dbg-marshal">Trigger Marshal Fall</button>
        <button type="button" class="dbg-pivot">Skip to Pivot</button>
      </div>
      <div class="sections"></div>
      <div style="border-top:1px solid var(--brass-dark);padding-top:8px;margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" class="copy-json">Copy Balance JSON</button>
        <button type="button" class="reset-btn">Reset Defaults</button>
      </div>
    `;
    parent.appendChild(el);
    this.el = el;

    const sections = el.querySelector(".sections") as HTMLDivElement;

    this.addSection(sections, "Weapons & Reload", true, [
      { id: "reload-speed", label: "Reload Speed", min: 0.5, max: 2.0, step: 0.05, get: () => BALANCE.reload.speedMult, set: (v) => ({ reload: { speedMult: v } }), fmt: (v) => `${v.toFixed(2)}x` },
      { id: "musket-hip", label: "Musket Hip Spread", min: 0.5, max: 8.0, step: 0.1, get: () => BALANCE.weapons.musketSpreadHipDeg, set: (v) => ({ weapons: { musketSpreadHipDeg: v } }), fmt: (v) => `${v.toFixed(1)}°` },
      { id: "musket-iron", label: "Musket Iron Spread", min: 0.2, max: 4.0, step: 0.1, get: () => BALANCE.weapons.musketSpreadIronDeg, set: (v) => ({ weapons: { musketSpreadIronDeg: v } }), fmt: (v) => `${v.toFixed(1)}°` },
      { id: "pistol-hip", label: "Pistol Spread", min: 0.4, max: 6.0, step: 0.1, get: () => BALANCE.weapons.pistolSpreadHipDeg, set: (v) => ({ weapons: { pistolSpreadHipDeg: v } }), fmt: (v) => `${v.toFixed(1)}°` },
    ]);

    this.addSection(sections, "Player & Movement", false, [
      { id: "walk-mps", label: "Walk Speed", min: 2.0, max: 8.0, step: 0.1, get: () => BALANCE.player.walkMps, set: (v) => ({ player: { walkMps: v } }), fmt: (v) => `${v.toFixed(1)} m/s` },
      { id: "sprint-mps", label: "Sprint Speed", min: 4.0, max: 11.0, step: 0.1, get: () => BALANCE.player.sprintMps, set: (v) => ({ player: { sprintMps: v } }), fmt: (v) => `${v.toFixed(1)} m/s` },
      { id: "mouse-sens", label: "Mouse Sens", min: 0.2, max: 3.0, step: 0.05, get: () => BALANCE.player.mouseSens, set: (v) => ({ player: { mouseSens: v } }), fmt: (v) => v.toFixed(2) },
    ]);

    this.addSection(sections, "Melee & Horses", false, [
      { id: "hitstop-ms", label: "Melee Hit-Stop", min: 0, max: 140, step: 5, get: () => BALANCE.melee.hitStopMs, set: (v) => ({ melee: { hitStopMs: v } }), fmt: (v) => `${v | 0} ms` },
      { id: "parry-ms", label: "Parry Window", min: 80, max: 400, step: 10, get: () => BALANCE.melee.parryWindowMs, set: (v) => ({ melee: { parryWindowMs: v } }), fmt: (v) => `${v | 0} ms` },
      { id: "gallop-mps", label: "Gallop Speed", min: 7.0, max: 18.0, step: 0.5, get: () => BALANCE.horses.gaitSpeeds[3], set: (v) => ({ horses: { gaitSpeeds: [0, 4.2, 7.8, v] } }), fmt: (v) => `${v.toFixed(1)} m/s` },
    ]);

    this.addSection(sections, "Morale & AI", false, [
      { id: "shock-scale", label: "Morale Shock Scale", min: 0.2, max: 2.5, step: 0.1, get: () => BALANCE.morale.shockScale, set: (v) => ({ morale: { shockScale: v } }), fmt: (v) => `${v.toFixed(1)}x` },
      { id: "ai-reload", label: "AI Reload Sec", min: 3.0, max: 12.0, step: 0.5, get: () => BALANCE.weapons.aiReloadSec, set: (v) => ({ weapons: { aiReloadSec: v } }), fmt: (v) => `${v.toFixed(1)}s` },
    ]);

    const goreDetails = this.addSection(sections, "Gore & Smoke", false, [
      { id: "gore-mult", label: "Gore Multiplier", min: 0, max: 2.5, step: 0.1, get: () => BALANCE.gore.multiplier, set: (v) => ({ gore: { multiplier: v } }), fmt: (v) => `${v.toFixed(1)}x` },
      { id: "smoke-dens", label: "Smoke Density", min: 0.1, max: 2.5, step: 0.1, get: () => BALANCE.smoke.density, set: (v) => ({ smoke: { density: v } }), fmt: (v) => `${v.toFixed(1)}x` },
      { id: "smoke-decay", label: "Smoke Decay", min: 0.05, max: 1.5, step: 0.05, get: () => BALANCE.smoke.decayRate, set: (v) => ({ smoke: { decayRate: v } }), fmt: (v) => v.toFixed(2) },
    ]);
    const redLbl = document.createElement("label");
    redLbl.innerHTML = `<span>Reduced Brutality</span><input type="checkbox" />`;
    this.reducedChk = redLbl.querySelector("input") as HTMLInputElement;
    this.reducedChk.addEventListener("change", () => {
      patchBalance({ gore: { reducedMode: this.reducedChk.checked } });
    });
    goreDetails.appendChild(redLbl);

    this.addSection(sections, "Fog & Perf", false, [
      { id: "fog-low", label: "Gov Low FPS", min: 24, max: 60, step: 1, get: () => BALANCE.fog.governorLowFps, set: (v) => ({ fog: { governorLowFps: v } }), fmt: (v) => `${v | 0}` },
      { id: "fog-high", label: "Gov High FPS", min: 35, max: 120, step: 1, get: () => BALANCE.fog.governorHighFps, set: (v) => ({ fog: { governorHighFps: v } }), fmt: (v) => `${v | 0}` },
      { id: "fog-far", label: "Fog Far (m)", min: 100, max: 500, step: 10, get: () => BALANCE.fog.farM, set: (v) => ({ fog: { farM: v } }), fmt: (v) => `${v | 0}m` },
    ]);

    // 7th section: Fate Ledger
    const fateDetails = document.createElement("details");
    fateDetails.innerHTML = `<summary>Fate Ledger</summary>`;
    for (const [key, label] of [
      ["witnessedDesaix", "Witnessed Desaix"],
      ["coalitionBroken", "Coalition Broken"],
      ["lannesSurvived", "Lannes Survived"],
      ["elsterBridgeHeld", "Elster Bridge Held"],
    ] as const) {
      const row = document.createElement("label");
      row.innerHTML = `<span>${label}</span><input type="checkbox" />`;
      const chk = row.querySelector("input") as HTMLInputElement;
      chk.addEventListener("change", () => {
        this.cbs.onFateLedgerChange?.({ [key]: chk.checked });
      });
      this.fateChecks[key] = chk;
      fateDetails.appendChild(row);
    }
    const insubRow = document.createElement("label");
    insubRow.innerHTML = `<span>Insubordination <b class="iv">0</b></span><input type="range" min="0" max="5" step="1" value="0" />`;
    this.fateInsubInput = insubRow.querySelector("input") as HTMLInputElement;
    this.fateInsubVal = insubRow.querySelector(".iv") as HTMLSpanElement;
    this.fateInsubInput.addEventListener("input", () => {
      const v = Number(this.fateInsubInput.value);
      this.fateInsubVal.textContent = String(v);
      this.cbs.onFateLedgerChange?.({ insubordinationCount: v });
    });
    fateDetails.appendChild(insubRow);
    sections.appendChild(fateDetails);

    // Wire buttons
    el.querySelector(".close-btn")?.addEventListener("click", () => this.cbs.onClose());
    el.querySelector(".dbg-canister")?.addEventListener("click", () => this.cbs.onSpawnCanister());
    el.querySelector(".dbg-marshal")?.addEventListener("click", () => this.cbs.onTriggerMarshalFall());
    el.querySelector(".dbg-pivot")?.addEventListener("click", () => this.cbs.onSkipToPivot());

    this.copyBtn = el.querySelector(".copy-json") as HTMLButtonElement;
    this.copyBtn.addEventListener("click", () => {
      const txt = balanceJSON();
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(txt).catch(() => {});
      }
      this.copyBtn.textContent = "Copied JSON!";
      window.setTimeout(() => {
        this.copyBtn.textContent = "Copy Balance JSON";
      }, 1200);
    });
    el.querySelector(".reset-btn")?.addEventListener("click", () => {
      resetBalance();
      this.syncFromBalance();
    });

    this.syncFromBalance();
  }

  private addSection(parent: HTMLElement, title: string, open: boolean, specs: SliderSpec[]): HTMLDetailsElement {
    const d = document.createElement("details");
    d.open = open;
    d.innerHTML = `<summary>${title}</summary>`;
    for (const spec of specs) {
      const row = document.createElement("label");
      row.innerHTML = `<span>${spec.label} <b class="v"></b></span><input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}" />`;
      const input = row.querySelector("input") as HTMLInputElement;
      const val = row.querySelector(".v") as HTMLSpanElement;
      input.addEventListener("input", () => {
        const v = Number(input.value);
        val.textContent = spec.fmt ? spec.fmt(v) : String(v);
        patchBalance(spec.set(v));
      });
      this.sliders.push({ spec, input, val });
      d.appendChild(row);
    }
    parent.appendChild(d);
    return d;
  }

  syncFromBalance(): void {
    for (const s of this.sliders) {
      const v = s.spec.get();
      s.input.value = String(v);
      s.val.textContent = s.spec.fmt ? s.spec.fmt(v) : String(v);
    }
    this.reducedChk.checked = BALANCE.gore.reducedMode;
    const fl = this.cbs.getFateLedger?.();
    if (fl) {
      this.fateChecks.witnessedDesaix.checked = fl.witnessedDesaix;
      this.fateChecks.coalitionBroken.checked = fl.coalitionBroken;
      this.fateChecks.lannesSurvived.checked = fl.lannesSurvived;
      this.fateChecks.elsterBridgeHeld.checked = fl.elsterBridgeHeld;
      this.fateInsubInput.value = String(fl.insubordinationCount);
      this.fateInsubVal.textContent = String(fl.insubordinationCount);
    }
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  open(): void {
    this.syncFromBalance();
    this.el.classList.remove("hidden");
  }

  close(): void {
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
