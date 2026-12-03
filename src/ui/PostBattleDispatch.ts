// Post-Battle Field Dispatch (Battles 1-6 + Battle-Loss flows including B5/B6 Accept Defeat
// and B7 Seal History). Uses the shared parchment/ink styles in styles.css.
import { activeReplacements, CORE_MARSHAL_IDS, CORE_MARSHALS, type BondMemory, type RelicId } from "../data/marshals";
import type { BattleId, CoreMarshalId, MarshalStatus, Rank } from "../sim/types";

export interface DispatchSummary {
  battleId: BattleId;
  battleTitle: string;
  missionIndex: number; // 0..7 (0=Lodi .. 7=Finale)
  victory: boolean;
  reason: string;
  durationSec: number;
  friendlyCasualties: number;
  enemyCasualties: number;
  playerKills: number;
  tacksHeld: number;
  rank: Rank;
  marshals: Record<CoreMarshalId, MarshalStatus>;
  relics: RelicId[];
  fateFlags: {
    witnessedDesaix: boolean;
    coalitionBroken: boolean;
    lannesSurvived: boolean;
    elsterBridgeHeld: boolean;
    insubordinationCount: number;
    napoleonFavor: number;
  };
  recentBonds: BondMemory[];
  isSkirmish: boolean;
}

export interface PostBattleDispatchCallbacks {
  onNextMission: () => void;
  onRetry: () => void;
  onAcceptDefeat: () => void;
  onSealHistory: () => void;
  onReturnToTitle: () => void;
}

export class PostBattleDispatch {
  readonly el: HTMLDivElement;
  private card: HTMLDivElement;
  private cbs: PostBattleDispatchCallbacks;

  constructor(parent: HTMLElement, cbs: PostBattleDispatchCallbacks) {
    this.cbs = cbs;
    const el = document.createElement("div");
    el.id = "post-battle-dispatch";
    el.className = "screen modal hidden";
    el.innerHTML = `<div class="parchment dispatch"></div>`;
    parent.appendChild(el);
    this.el = el;
    this.card = el.querySelector(".parchment") as HTMLDivElement;
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  open(s: DispatchSummary): void {
    const mins = Math.floor(s.durationSec / 60);
    const secs = Math.floor(s.durationSec % 60)
      .toString()
      .padStart(2, "0");
    const reps = activeReplacements(s.marshals);
    const repByVac = new Map(reps.map((r) => [r.vacated, r.replacement]));

    const marshalRows = CORE_MARSHAL_IDS.map((id) => {
      const m = CORE_MARSHALS[id];
      const st = s.marshals[id];
      const rep = repByVac.get(id);
      const note =
        st === "KIA"
          ? `Black-ribboned baton${rep ? ` · Replaced by ${rep.name} (${rep.epithet})` : ""}`
          : st === "DEFECTED"
            ? `Defected${rep ? ` · Replaced by ${rep.name}` : ""}`
            : st === "SCARRED"
              ? "Wounded — scarred"
              : "Active";
      return `<tr><td><b>${m.name}</b></td><td class="${st === "KIA" || st === "DEFECTED" ? "flag" : ""}">${st}</td><td><small>${note}</small></td></tr>`;
    }).join("");

    const bondHtml =
      s.recentBonds.length > 0
        ? s.recentBonds
            .slice(-3)
            .map((b) => `<li><b>${CORE_MARSHALS[b.marshalId].name}</b> (${b.delta >= 0 ? "+" : ""}${b.delta}): ${b.note}</li>`)
            .join("")
        : `<li><small class="muted">No new marshal oaths recorded.</small></li>`;

    const isPivotLoss = !s.victory && !s.isSkirmish && (s.battleId === "WAGRAM" || s.battleId === "LEIPZIG");
    const isFinaleLoss = !s.victory && s.battleId === "FINALE";

    let actionsHtml = "";
    if (s.victory) {
      actionsHtml = s.isSkirmish
        ? `<div class="row-btns">
             <button class="stamp-btn retry">Fight Again</button>
             <button class="wax-btn title">Return to Camp</button>
           </div>`
        : `<div class="row-btns">
             <button class="wax-btn next">${s.battleId === "FINALE" ? "Open Alt-History Chronicle" : "Next Mission"}</button>
             <button class="stamp-btn title">Return to Title</button>
           </div>`;
    } else if (isFinaleLoss) {
      actionsHtml = `<div class="loss-actions">
        <button class="stamp-btn retry">Retry Battle</button>
        <button class="stamp-btn danger seal">Seal History — Fall of the Eagle</button>
      </div>`;
    } else if (isPivotLoss) {
      const consequence =
        s.battleId === "WAGRAM"
          ? "Locks lannesSurvived = false"
          : "Locks elsterBridgeHeld = false";
      actionsHtml = `<div class="loss-actions">
        <button class="stamp-btn retry">Retry Battle</button>
        <button class="stamp-btn danger accept">Accept Defeat &rarr; Advance <span class="sub">${consequence}</span></button>
      </div>`;
    } else {
      actionsHtml = `<div class="loss-actions">
        <button class="stamp-btn retry">Retry Battle</button>
        <button class="stamp-btn title">Return to Title</button>
      </div>`;
    }

    this.card.innerHTML = `
      <h1 style="color:${s.victory ? "var(--ink)" : "var(--crimson)"}">
        ${s.victory ? "FIELD DISPATCH — VICTORY" : "FIELD DISPATCH — DEFEAT"}
      </h1>
      <p><b>${s.battleTitle}</b> · Rank: <b>${s.rank}</b> · Time: <b>${mins}:${secs}</b></p>
      <p class="muted">${s.reason}</p>
      <hr class="rule" />
      <table>
        <tr><th>Friendly Losses</th><td>${s.friendlyCasualties}</td><th>Enemy Losses</th><td>${s.enemyCasualties}</td></tr>
        <tr><th>Personal Kills</th><td>${s.playerKills}</td><th>Brass Tacks Held</th><td>${s.tacksHeld} / 6</td></tr>
      </table>
      <hr class="rule" />
      <h3>Imperial Staff &amp; Replacements</h3>
      <table>${marshalRows}</table>
      <hr class="rule" />
      <h3>Fate Ledger</h3>
      <p style="font-size:13px">
        Desaix Witnessed: <b>${s.fateFlags.witnessedDesaix ? "YES" : "NO"}</b> ·
        Coalition Broken: <b>${s.fateFlags.coalitionBroken ? "YES" : "NO"}</b> ·
        Lannes Survived: <b>${s.fateFlags.lannesSurvived ? "YES" : "NO"}</b> ·
        Elster Bridge Held: <b>${s.fateFlags.elsterBridgeHeld ? "YES" : "NO"}</b> ·
        Insubordination: <b>${s.fateFlags.insubordinationCount}</b> ·
        Favor: <b>${s.fateFlags.napoleonFavor}</b>
      </p>
      <p style="font-size:12px"><b>Relics Carried:</b> ${s.relics.length > 0 ? s.relics.join(", ") : "None"}</p>
      <ul style="margin:4px 0 10px 18px;padding:0;font-size:13px">${bondHtml}</ul>
      <hr class="rule" />
      ${actionsHtml}
    `;

    this.card.querySelector(".next")?.addEventListener("click", () => this.cbs.onNextMission());
    this.card.querySelector(".retry")?.addEventListener("click", () => this.cbs.onRetry());
    this.card.querySelector(".accept")?.addEventListener("click", () => this.cbs.onAcceptDefeat());
    this.card.querySelector(".seal")?.addEventListener("click", () => this.cbs.onSealHistory());
    this.card.querySelector(".title")?.addEventListener("click", () => this.cbs.onReturnToTitle());

    this.el.classList.remove("hidden");
  }

  close(): void {
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
