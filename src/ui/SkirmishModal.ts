// Sandbox / Skirmish Picker: launch any of the 7 battles + Marengo Interlude + all 3 Battle 7
// Finale variants (WATERLOO / DOVER / SCHISM) with rank, brutality, and battlefield modifiers.
// Always runs with persistWrites = false so active Career saves are never modified.
import { BALANCE } from "../data/balance";
import { CAREER_SPINE, getBattleConfig } from "../data/battles";
import {
  DEFAULT_MODIFIERS,
  type BattleId,
  type BattleStartModifiers,
  type FinaleVariant,
  type Rank,
  type SkirmishConfig,
} from "../sim/types";

export interface SkirmishModalCallbacks {
  onLaunch: (cfg: SkirmishConfig) => void;
  onCancel: () => void;
}

export class SkirmishModal {
  readonly el: HTMLDivElement;
  private battleSel: HTMLSelectElement;
  private finaleRow: HTMLDivElement;
  private finaleSel: HTMLSelectElement;
  private rankSel: HTMLSelectElement;
  private brutalitySel: HTMLSelectElement;
  private extraSqInput: HTMLInputElement;
  private extraSqVal: HTMLSpanElement;
  private salvosInput: HTMLInputElement;
  private salvosVal: HTMLSpanElement;
  private moraleInput: HTMLInputElement;
  private moraleVal: HTMLSpanElement;
  private weatherSel: HTMLSelectElement;
  private ammoSel: HTMLSelectElement;
  private descEl: HTMLParagraphElement;
  private cbs: SkirmishModalCallbacks;

  constructor(parent: HTMLElement, cbs: SkirmishModalCallbacks) {
    this.cbs = cbs;
    const el = document.createElement("div");
    el.id = "skirmish-modal";
    el.className = "screen modal hidden";

    const battleOpts = CAREER_SPINE.map((id) => {
      const cfg = getBattleConfig(id, "WATERLOO");
      const label = id === "FINALE" ? "7. Battle 7 Finale (1814–1815)" : `${cfg.title} (${cfg.year})`;
      return `<option value="${id}">${label}</option>`;
    }).join("");

    el.innerHTML = `
      <div class="parchment">
        <h2>Sandbox Skirmish</h2>
        <p class="muted">Drop directly into any field. Career Iron Ink saves are never overwritten.</p>
        <hr class="rule" />
        <div class="toggle-row">
          <span>Battlefield</span>
          <select class="battle-sel">${battleOpts}</select>
        </div>
        <div class="toggle-row finale-row hidden">
          <span>Finale Variant</span>
          <select class="finale-sel">
            <option value="DOVER">Cliffs of Dover (1814 — Alt-History Victory)</option>
            <option value="SCHISM">The Marshals' Schism (Paris, 1814)</option>
            <option value="WATERLOO" selected>Waterloo (1815 — Historic Twilight)</option>
          </select>
        </div>
        <p class="muted desc" style="font-style:italic;min-height:20px"></p>
        <div class="toggle-row">
          <span>Starting Rank</span>
          <select class="rank-sel">
            <option value="GRUNT">Private (Grunt)</option>
            <option value="CAPTAIN" selected>Captain (Squad + Whistle)</option>
            <option value="GENERAL">Divisional General (Horse + Spyglass)</option>
            <option value="MARSHAL">Marshal of the Empire (Full Wing)</option>
          </select>
        </div>
        <div class="toggle-row">
          <span>Brutality</span>
          <select class="brutality-sel">
            <option value="FULL">Full (Dismemberment &amp; Blood)</option>
            <option value="REDUCED">Reduced (Mud &amp; Powder)</option>
          </select>
        </div>
        <hr class="rule" />
        <h3>Optional Modifiers</h3>
        <div class="toggle-row">
          <span>Extra Friendly Squads (<b class="sqv">0</b>)</span>
          <input type="range" class="sq" min="0" max="4" step="1" value="0" />
        </div>
        <div class="toggle-row">
          <span>Artillery Salvos (<b class="artv">0</b>)</span>
          <input type="range" class="art" min="0" max="4" step="1" value="0" />
        </div>
        <div class="toggle-row">
          <span>Starting Morale (<b class="morv">0</b>)</span>
          <input type="range" class="mor" min="-20" max="20" step="5" value="0" />
        </div>
        <div class="toggle-row">
          <span>Weather</span>
          <select class="weather-sel">
            <option value="DEFAULT">Historical Default</option>
            <option value="CLEAR">Clear Sun</option>
            <option value="RAIN">Storm Rain</option>
            <option value="FOG">Thick Powder Fog</option>
          </select>
        </div>
        <div class="toggle-row">
          <span>Ammunition</span>
          <select class="ammo-sel">
            <option value="DEFAULT">Standard (24 / 12)</option>
            <option value="PLENTY">Plenty (36 / 18)</option>
            <option value="SCARCE">Scarce (10 / 6)</option>
          </select>
        </div>
        <hr class="rule" />
        <div class="row-btns">
          <button type="button" class="wax-btn launch">March to Field</button>
          <button type="button" class="stamp-btn cancel">Back</button>
        </div>
      </div>
    `;
    parent.appendChild(el);
    this.el = el;

    this.battleSel = el.querySelector(".battle-sel") as HTMLSelectElement;
    this.finaleRow = el.querySelector(".finale-row") as HTMLDivElement;
    this.finaleSel = el.querySelector(".finale-sel") as HTMLSelectElement;
    this.rankSel = el.querySelector(".rank-sel") as HTMLSelectElement;
    this.brutalitySel = el.querySelector(".brutality-sel") as HTMLSelectElement;
    this.extraSqInput = el.querySelector(".sq") as HTMLInputElement;
    this.extraSqVal = el.querySelector(".sqv") as HTMLSpanElement;
    this.salvosInput = el.querySelector(".art") as HTMLInputElement;
    this.salvosVal = el.querySelector(".artv") as HTMLSpanElement;
    this.moraleInput = el.querySelector(".mor") as HTMLInputElement;
    this.moraleVal = el.querySelector(".morv") as HTMLSpanElement;
    this.weatherSel = el.querySelector(".weather-sel") as HTMLSelectElement;
    this.ammoSel = el.querySelector(".ammo-sel") as HTMLSelectElement;
    this.descEl = el.querySelector(".desc") as HTMLParagraphElement;

    const refreshDesc = (): void => {
      const id = this.battleSel.value as BattleId;
      const fv = this.finaleSel.value as FinaleVariant;
      this.finaleRow.classList.toggle("hidden", id !== "FINALE");
      const cfg = getBattleConfig(id, fv);
      this.descEl.textContent = cfg.signatureDesc;
    };

    this.battleSel.addEventListener("change", refreshDesc);
    this.finaleSel.addEventListener("change", refreshDesc);
    this.extraSqInput.addEventListener("input", () => {
      this.extraSqVal.textContent = this.extraSqInput.value;
    });
    this.salvosInput.addEventListener("input", () => {
      this.salvosVal.textContent = this.salvosInput.value;
    });
    this.moraleInput.addEventListener("input", () => {
      const v = Number(this.moraleInput.value);
      this.moraleVal.textContent = v > 0 ? `+${v}` : String(v);
    });

    el.querySelector(".launch")?.addEventListener("click", () => {
      const id = this.battleSel.value as BattleId;
      const modifiers: BattleStartModifiers = {
        ...DEFAULT_MODIFIERS,
        extraSquads: Number(this.extraSqInput.value),
        artillerySalvos: Number(this.salvosInput.value),
        startingMorale: Number(this.moraleInput.value),
        weather: this.weatherSel.value as BattleStartModifiers["weather"],
        ammo: this.ammoSel.value as BattleStartModifiers["ammo"],
      };
      const cfg: SkirmishConfig = {
        battleId: id,
        finaleVariant: id === "FINALE" ? (this.finaleSel.value as FinaleVariant) : undefined,
        rank: this.rankSel.value as Rank,
        brutality: this.brutalitySel.value as "FULL" | "REDUCED",
        modifiers,
      };
      this.cbs.onLaunch(cfg);
    });
    el.querySelector(".cancel")?.addEventListener("click", () => this.cbs.onCancel());

    refreshDesc();
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  open(): void {
    this.brutalitySel.value = BALANCE.gore.reducedMode ? "REDUCED" : "FULL";
    this.el.classList.remove("hidden");
  }

  close(): void {
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
