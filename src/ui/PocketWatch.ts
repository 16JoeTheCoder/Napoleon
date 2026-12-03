// Diegetic 15s/12s ticking brass pocket watch + 3 tactile wax-slip choices (1/2/3)
// + Wax-Seal Launch Stamp. Strictly bound to InputContext = "TENT_DILEMMA".
import type { DilemmaResolution, TentDilemmaFSM } from "../sim/dilemmaFSM";

export interface PocketWatchCallbacks {
  onPick: (key: 1 | 2 | 3) => void;
  onLaunch: (resolution: DilemmaResolution) => void;
}

export class PocketWatchUI {
  readonly el: HTMLDivElement;
  private barkEl: HTMLDivElement;
  private handEl: HTMLDivElement;
  private secsEl: HTMLDivElement;
  private metaEl: HTMLDivElement;
  private slipsEl: HTMLDivElement;
  private slipBtns: HTMLButtonElement[] = [];
  private launchWrap: HTMLDivElement;
  private launchBtn: HTMLButtonElement;
  private cbs: PocketWatchCallbacks;
  private lastRes: DilemmaResolution | null = null;

  constructor(parent: HTMLElement, cbs: PocketWatchCallbacks) {
    this.cbs = cbs;
    const el = document.createElement("div");
    el.id = "pocket-watch";
    el.className = "hidden";
    el.innerHTML = `
      <div class="bark">
        <b class="speaker"></b>
        <span class="lines"></span>
        <small class="meta" style="display:block;margin-top:4px;opacity:0.75"></small>
      </div>
      <div class="watch">
        <div class="hand"></div>
        <div class="secs">15</div>
      </div>
      <div class="slips">
        <button type="button" class="slip" data-k="1"><kbd>1</kbd><strong class="lbl"></strong><span class="eff"></span></button>
        <button type="button" class="slip" data-k="2"><kbd>2</kbd><strong class="lbl"></strong><span class="eff"></span></button>
        <button type="button" class="slip" data-k="3"><kbd>3</kbd><strong class="lbl"></strong><span class="eff"></span></button>
      </div>
      <div class="launch-wrap hidden" style="pointer-events:auto">
        <button type="button" class="wax-btn launch">Break Wax Seal &amp; March</button>
      </div>
    `;
    parent.appendChild(el);
    this.el = el;
    this.barkEl = el.querySelector(".bark") as HTMLDivElement;
    this.handEl = el.querySelector(".hand") as HTMLDivElement;
    this.secsEl = el.querySelector(".secs") as HTMLDivElement;
    this.metaEl = el.querySelector(".meta") as HTMLDivElement;
    this.slipsEl = el.querySelector(".slips") as HTMLDivElement;
    this.launchWrap = el.querySelector(".launch-wrap") as HTMLDivElement;
    this.launchBtn = el.querySelector(".launch") as HTMLButtonElement;

    this.slipBtns = Array.from(el.querySelectorAll(".slip")) as HTMLButtonElement[];
    for (const btn of this.slipBtns) {
      btn.addEventListener("click", () => {
        const k = Number(btn.dataset.k) as 1 | 2 | 3;
        this.cbs.onPick(k);
      });
    }
    this.launchBtn.addEventListener("click", () => {
      if (this.lastRes) this.cbs.onLaunch(this.lastRes);
    });
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  open(fsm: TentDilemmaFSM): void {
    const def = fsm.def;
    if (!def) return;
    this.lastRes = null;
    this.el.classList.remove("hidden");
    this.launchWrap.classList.add("hidden");
    this.slipsEl.classList.remove("hidden");

    (this.barkEl.querySelector(".speaker") as HTMLElement).textContent = `${def.battleTitle} — ${def.speaker}`;
    (this.barkEl.querySelector(".lines") as HTMLElement).textContent = `${def.barkLines[0]} ${def.barkLines[1]}`;

    const tags: string[] = [];
    if (fsm.extendedWatch) tags.push("Extended Watch (25s)");
    if (fsm.hasMassenaWatch) tags.push("+3s Massena's Watch");
    if (fsm.allowInterrupt) tags.push("Run #2+: Press 1/2/3 to interrupt");
    this.metaEl.textContent = tags.join(" · ");

    for (let i = 0; i < 3; i++) {
      const opt = def.options[i];
      const btn = this.slipBtns[i];
      btn.classList.remove("picked");
      btn.disabled = false;
      (btn.querySelector(".lbl") as HTMLElement).textContent = opt.label;
      (btn.querySelector(".eff") as HTMLElement).textContent = opt.effectSummary;
    }
    this.sync(fsm);
  }

  sync(fsm: TentDilemmaFSM): void {
    if (!fsm.def) return;
    const deg = fsm.handProgress * 360;
    this.handEl.style.transform = `translateX(-50%) rotate(${deg.toFixed(1)}deg)`;
    this.secsEl.textContent = fsm.phase === "BARK" ? "…" : String(Math.ceil(fsm.remainingSec));

    if (fsm.phase === "BARK") {
      for (const btn of this.slipBtns) btn.disabled = !fsm.allowInterrupt;
    } else if (fsm.phase === "COUNTDOWN") {
      for (const btn of this.slipBtns) btn.disabled = false;
    } else if ((fsm.phase === "RESOLVED" || fsm.phase === "WAX_SEAL") && fsm.resolution) {
      this.lastRes = fsm.resolution;
      (this.barkEl.querySelector(".lines") as HTMLElement).textContent = fsm.resolution.outcomeBark;
      this.metaEl.textContent = fsm.resolution.timedOut
        ? `0s SILENCE PENALTY: ${fsm.resolution.label}`
        : fsm.resolution.interrupted
          ? `INTERRUPTED: ${fsm.resolution.label}`
          : `ORDER LOCKED: ${fsm.resolution.label}`;
      for (let i = 0; i < 3; i++) {
        const btn = this.slipBtns[i];
        btn.disabled = true;
        btn.classList.toggle("picked", fsm.resolution.choiceKey === i + 1);
      }
      this.launchWrap.classList.remove("hidden");
    }
  }

  close(): void {
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
