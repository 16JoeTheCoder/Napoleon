// Diegetic Title Overlay over Live 3D Command Tent Background:
//   1. Continue Career (Iron Ink save — disabled if no save exists)
//   2. New Career (1796 Bridge of Lodi) — 2-step "Burn Current Career?" confirmation if save exists
//   3. 1809 Pivot Bookmark (Wagram -> Leipzig -> Finale; unlocked after Career #1)
//   4. Sandbox Skirmish (opens SkirmishModal)
import { currentBattleConfig, type CampaignState } from "../sim/campaignState";

export interface MainMenuCallbacks {
  onContinue: () => void;
  onNewCareer: () => void;
  onPivot1809: () => void;
  onSandbox: () => void;
}

export class MainMenu {
  readonly el: HTMLDivElement;
  private continueBtn: HTMLButtonElement;
  private continueSub: HTMLSpanElement;
  private newBtn: HTMLButtonElement;
  private pivotBtn: HTMLButtonElement;
  private pivotSub: HTMLSpanElement;
  private burnPanel: HTMLDivElement;
  private hasSave = false;
  private cbs: MainMenuCallbacks;

  constructor(parent: HTMLElement, cbs: MainMenuCallbacks) {
    this.cbs = cbs;
    const el = document.createElement("div");
    el.id = "main-menu";
    el.className = "screen hidden";
    el.innerHTML = `
      <div class="parchment">
        <p class="title">NAPOLEON</p>
        <p class="tag">1796 &ndash; 1815 &middot; Mud, Black Powder &amp; Broken History</p>
        <hr class="rule" />
        <button type="button" class="stamp-btn continue">
          Continue Career
          <span class="sub cont-sub">No active Iron Ink ledger</span>
        </button>
        <button type="button" class="stamp-btn new-career">
          New Career (1796 Bridge of Lodi)
          <span class="sub">Start as a ragged Private beside young Lannes</span>
        </button>
        <div class="burn-confirm hidden" style="margin:8px 0;padding:10px 12px;border:2px solid var(--crimson);background:rgba(141,28,28,0.12)">
          <p style="margin:0 0 8px;color:var(--crimson);font-weight:bold">Burn Current Career?</p>
          <p style="margin:0 0 8px;font-size:12px">Your existing Iron Ink save will be permanently erased.</p>
          <div class="row-btns" style="margin-top:4px">
            <button type="button" class="stamp-btn danger confirm-burn">Burn &amp; March to Lodi</button>
            <button type="button" class="stamp-btn cancel-burn">Keep Ledger</button>
          </div>
        </div>
        <button type="button" class="stamp-btn pivot">
          1809 Pivot Bookmark
          <span class="sub pivot-sub">Unlocks after Career #1 (Wagram &rarr; Leipzig &rarr; Finale)</span>
        </button>
        <button type="button" class="stamp-btn sandbox">
          Sandbox Skirmish
          <span class="sub">Fight any battle or Finale variant without touching Career save</span>
        </button>
      </div>
    `;
    parent.appendChild(el);
    this.el = el;

    this.continueBtn = el.querySelector(".continue") as HTMLButtonElement;
    this.continueSub = el.querySelector(".cont-sub") as HTMLSpanElement;
    this.newBtn = el.querySelector(".new-career") as HTMLButtonElement;
    this.pivotBtn = el.querySelector(".pivot") as HTMLButtonElement;
    this.pivotSub = el.querySelector(".pivot-sub") as HTMLSpanElement;
    this.burnPanel = el.querySelector(".burn-confirm") as HTMLDivElement;

    this.continueBtn.addEventListener("click", () => {
      if (!this.continueBtn.disabled) this.cbs.onContinue();
    });
    this.newBtn.addEventListener("click", () => {
      if (this.hasSave) {
        this.burnPanel.classList.remove("hidden");
      } else {
        this.cbs.onNewCareer();
      }
    });
    el.querySelector(".confirm-burn")?.addEventListener("click", () => {
      this.burnPanel.classList.add("hidden");
      this.cbs.onNewCareer();
    });
    el.querySelector(".cancel-burn")?.addEventListener("click", () => {
      this.burnPanel.classList.add("hidden");
    });
    this.pivotBtn.addEventListener("click", () => {
      if (!this.pivotBtn.disabled) this.cbs.onPivot1809();
    });
    el.querySelector(".sandbox")?.addEventListener("click", () => {
      this.burnPanel.classList.add("hidden");
      this.cbs.onSandbox();
    });
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  open(saved: CampaignState | null, pivotUnlocked: boolean): void {
    this.hasSave = saved !== null;
    this.burnPanel.classList.add("hidden");

    if (saved) {
      const cfg = currentBattleConfig(saved);
      this.continueBtn.disabled = false;
      this.continueSub.textContent = `${cfg.title} (${cfg.year}) · ${saved.rank}`;
    } else {
      this.continueBtn.disabled = true;
      this.continueSub.textContent = "No active Iron Ink ledger";
    }

    const canPivot = pivotUnlocked || saved?.pivot1809Unlocked === true;
    this.pivotBtn.disabled = !canPivot;
    this.pivotSub.textContent = canPivot
      ? "Jump straight to Wagram (1809) -> Leipzig -> Finale"
      : "Unlocks after Career #1 (Wagram -> Leipzig -> Finale)";

    this.el.classList.remove("hidden");
  }

  close(): void {
    this.burnPanel.classList.add("hidden");
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
