// `Esc` Pause & Settings Modal. Cleanly releases PointerLock, flips the router to
// `InputContext = "PAUSED"`, and exposes the 1-page keybind strip + settings.
// Vanilla TypeScript DOM — zero React, one shared styles.css.
import { BALANCE, patchBalance } from "../data/balance";
import type { Tier } from "../render/renderer";

export interface PauseHandlers {
  onResume(): void;
  onReturnToTitle(): void;
  onTier(tier: Tier): void;
}

interface KeyRow {
  key: string;
  act: string;
}

const KEYBINDS: KeyRow[] = [
  { key: "WASD", act: "Move · 4.2 m/s" },
  { key: "Shift", act: "Sprint 6.4 m/s / Spur" },
  { key: "Space", act: "Vault (≤1.1m)" },
  { key: "1", act: "Firearm · LMB fire · RMB sights" },
  { key: "2", act: "Sabre · RMB Snap-Parry" },
  { key: "V", act: "Quick bayonet thrust" },
  { key: "3 / F", act: "Whistle · Spyglass · Baton" },
  { key: "R", act: "Reload / Active-RAM (55–75%)" },
  { key: "E", act: "Mount horse · Scavenge musket" },
  { key: "Z / X / C", act: "Advance · Hold · Charge" },
  { key: "Tab", act: "Paper map & brass watch" },
  { key: "H", act: "Sleeve-wipe lens (0.35s)" },
  { key: "Esc", act: "Pause & settings" },
];

const TIERS: Tier[] = ["LOW", "MED", "HIGH"];

export class PauseModal {
  readonly root: HTMLElement;
  isOpen = false;
  private handlers: PauseHandlers;
  private sensInput!: HTMLInputElement;
  private volInput!: HTMLInputElement;
  private brutalitySeg!: HTMLDivElement;
  private watchSeg!: HTMLDivElement;
  private tierSeg!: HTMLDivElement;
  private tier: Tier = "MED";

  constructor(parent: HTMLElement, handlers: PauseHandlers) {
    this.handlers = handlers;
    const root = document.createElement("div");
    root.id = "pause-modal";
    root.className = "screen modal hidden";
    root.innerHTML = `
      <div class="parchment">
        <h1>Paused</h1>
        <p class="muted">The field holds its breath.</p>
        <hr class="rule" />
        <h2>Keybinds</h2>
        <div class="keystrip"></div>
        <hr class="rule" />
        <h2>Settings</h2>
        <label class="toggle-row"><span>Mouse Sensitivity</span><input type="range" class="sens" min="0.3" max="2.5" step="0.05" /><b class="sensv">1.00</b></label>
        <label class="toggle-row"><span>Master Volume</span><input type="range" class="vol" min="0" max="1" step="0.05" /><b class="volv">80%</b></label>
        <div class="toggle-row"><span>Brutality</span><span class="seg brutality"><button data-v="0">Full</button><button data-v="1">Reduced</button></span></div>
        <div class="toggle-row"><span>Extended Watch (25s)</span><span class="seg watch"><button data-v="0">Off</button><button data-v="1">On</button></span></div>
        <div class="toggle-row"><span>Quality Tier</span><span class="seg tier"><button data-v="LOW">Low</button><button data-v="MED">Med</button><button data-v="HIGH">High</button></span></div>
        <hr class="rule" />
        <div class="row-btns">
          <button class="stamp-btn resume">Resume<span class="sub">Re-lock the pointer and return to the line</span></button>
          <button class="stamp-btn danger title">Return to Title<span class="sub">Abandon this battle</span></button>
        </div>
      </div>`;
    parent.appendChild(root);
    this.root = root;

    const strip = root.querySelector(".keystrip") as HTMLDivElement;
    for (const k of KEYBINDS) {
      const d = document.createElement("div");
      d.innerHTML = `<kbd>${k.key}</kbd>${k.act}`;
      strip.appendChild(d);
    }

    this.sensInput = root.querySelector(".sens") as HTMLInputElement;
    this.volInput = root.querySelector(".vol") as HTMLInputElement;
    this.brutalitySeg = root.querySelector(".brutality") as HTMLDivElement;
    this.watchSeg = root.querySelector(".watch") as HTMLDivElement;
    this.tierSeg = root.querySelector(".tier") as HTMLDivElement;

    this.sensInput.addEventListener("input", () => {
      const v = Number(this.sensInput.value);
      patchBalance({ player: { mouseSens: v } });
      (root.querySelector(".sensv") as HTMLElement).textContent = v.toFixed(2);
    });
    this.volInput.addEventListener("input", () => {
      const v = Number(this.volInput.value);
      patchBalance({ audio: { masterVolume: v } });
      (root.querySelector(".volv") as HTMLElement).textContent = `${Math.round(v * 100)}%`;
    });
    this.wireSeg(this.brutalitySeg, (v) => {
      patchBalance({ gore: { reducedMode: v === "1" } });
    });
    this.wireSeg(this.watchSeg, (v) => {
      patchBalance({ input: { extendedWatch: v === "1" } });
    });
    this.wireSeg(this.tierSeg, (v) => {
      this.tier = v as Tier;
      this.handlers.onTier(this.tier);
    });

    (root.querySelector(".resume") as HTMLButtonElement).addEventListener("click", () => this.handlers.onResume());
    (root.querySelector(".title") as HTMLButtonElement).addEventListener("click", () => this.handlers.onReturnToTitle());

    this.syncFromBalance();
  }

  private wireSeg(seg: HTMLDivElement, onChange: (value: string) => void): void {
    seg.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest("button") as HTMLButtonElement | null;
      if (!btn) return;
      for (const b of Array.from(seg.querySelectorAll("button"))) b.classList.remove("on");
      btn.classList.add("on");
      onChange(btn.dataset.v ?? "");
    });
  }

  private syncFromBalance(): void {
    this.sensInput.value = String(BALANCE.player.mouseSens);
    (this.root.querySelector(".sensv") as HTMLElement).textContent = BALANCE.player.mouseSens.toFixed(2);
    this.volInput.value = String(BALANCE.audio.masterVolume);
    (this.root.querySelector(".volv") as HTMLElement).textContent = `${Math.round(BALANCE.audio.masterVolume * 100)}%`;
    this.markSeg(this.brutalitySeg, BALANCE.gore.reducedMode ? "1" : "0");
    this.markSeg(this.watchSeg, BALANCE.input.extendedWatch ? "1" : "0");
    this.markSeg(this.tierSeg, this.tier);
  }

  private markSeg(seg: HTMLDivElement, value: string): void {
    for (const b of Array.from(seg.querySelectorAll("button"))) {
      b.classList.toggle("on", b.dataset.v === value);
    }
  }

  setTier(t: Tier): void {
    this.tier = t;
    this.markSeg(this.tierSeg, t);
  }

  open(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.syncFromBalance();
    this.root.classList.remove("hidden");
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.add("hidden");
  }

  dispose(): void {
    this.root.remove();
  }
}

export { TIERS };
