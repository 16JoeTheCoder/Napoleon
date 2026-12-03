// Diegetic in-world HUD. ZERO static crosshair: the iron sights on the viewmodel are the
// only aiming reference, and feedback is the crisp hitmarker + the ammo/vitals strip.
import { BALANCE } from "../data/balance";
import { EV, type EventRing } from "../sim/events";
import { HINT, WEAPON } from "../sim/types";
import { stageName } from "../sim/weapons";
import type { Sim } from "../sim/stepSim";

const HINT_TEXT: Record<number, string> = {
  [HINT.WIPE]: "[H] Wipe Face",
  [HINT.DRUM]: "Fire on the Drum",
  [HINT.TAKE]: "[E] Take",
  [HINT.MAP]: "[Tab] Map & Watch",
  [HINT.ORDERS]: "[Z] Advance · [X] Hold · [C] Charge",
};

const SUBTITLE_TEXT: Record<number, string> = {
  1: "Incoming!",
  2: "Rammed home — 0.55s saved",
  3: "FEU!",
  4: "The Eagle is down!",
  5: "THE MARSHAL IS DEAD! Rally the line!",
  6: "Hold! The line holds!",
};

const WHISPER_MS = 3500;
const SUBTITLE_MS = 2200;

export class Hud {
  readonly root: HTMLElement;
  private hitmark: HTMLDivElement;
  private ammo: HTMLDivElement;
  private ammoStage: HTMLSpanElement;
  private hpBar: HTMLElement;
  private stBar: HTMLElement;
  private hpText: HTMLSpanElement;
  private stText: HTMLSpanElement;
  private whisperEl: HTMLDivElement;
  private subtitleEl: HTMLDivElement;
  private flash: HTMLDivElement;

  private hitmarkT = 0;
  private whisperT = 0;
  private subtitleT = 0;
  private flashT = 0;

  constructor(parent: HTMLElement) {
    const root = document.createElement("div");
    root.className = "hud-layer";
    root.innerHTML = `
      <div class="hitmarker"></div>
      <div class="whisper"></div>
      <div class="subtitle"></div>
      <div class="hud-flash"></div>
      <div class="hud-ammo"><span class="gun">MUSKET</span> <span class="count">24</span><span class="stage"></span></div>
      <div class="hud-vitals">
        <span class="lbl">Vitals <b class="hpv">100</b></span>
        <div class="bar hp"><i></i></div>
        <span class="lbl">Wind <b class="stv">100</b></span>
        <div class="bar st"><i></i></div>
      </div>`;
    parent.appendChild(root);
    this.root = root;
    this.hitmark = root.querySelector(".hitmarker") as HTMLDivElement;
    this.ammo = root.querySelector(".hud-ammo") as HTMLDivElement;
    this.ammoStage = this.ammo.querySelector(".stage") as HTMLSpanElement;
    this.hpBar = root.querySelector(".hud-vitals .hp > i") as HTMLElement;
    this.stBar = root.querySelector(".hud-vitals .st > i") as HTMLElement;
    this.hpText = root.querySelector(".hpv") as HTMLSpanElement;
    this.stText = root.querySelector(".stv") as HTMLSpanElement;
    this.whisperEl = root.querySelector(".whisper") as HTMLDivElement;
    this.subtitleEl = root.querySelector(".subtitle") as HTMLDivElement;
    this.flash = root.querySelector(".hud-flash") as HTMLDivElement;
  }

  /** Drain this tick's events for the transient feedback layers. */
  consume(ev: EventRing): void {
    for (let i = 0; i < ev.count; i++) {
      switch (ev.kind[i]) {
        case EV.HITMARK: {
          const kill = ev.a[i] === 1;
          const ms = kill ? BALANCE.player.hitmarkKillMs : BALANCE.player.hitmarkWhiteMs;
          // a kill marker always wins over a white one already on screen
          if (kill || this.hitmarkT <= 0) {
            this.hitmark.className = `hitmarker ${kill ? "kill" : "white"}`;
            this.hitmarkT = ms / 1000;
          }
          break;
        }
        case EV.WHISPER: {
          const t = this.show(this.whisperEl, HINT_TEXT[ev.a[i]] ?? "", WHISPER_MS / 1000);
          if (t > 0) this.whisperT = t;
          break;
        }
        case EV.SUBTITLE: {
          const t = this.show(this.subtitleEl, SUBTITLE_TEXT[ev.a[i]] ?? "", SUBTITLE_MS / 1000);
          if (t > 0) this.subtitleT = t;
          break;
        }
        case EV.FEU: {
          if (ev.b[i] === 1) {
            const t = this.show(this.subtitleEl, SUBTITLE_TEXT[3], 0.9);
            if (t > 0) this.subtitleT = t;
          }
          break;
        }
        case EV.CANNON_IMPACT: {
          const d = ev.d[i];
          if (d < 25) this.flashT = Math.max(this.flashT, 0.16 * (1 - d / 25));
          break;
        }
        case EV.MARSHAL_DOWN: {
          const t = this.show(this.subtitleEl, SUBTITLE_TEXT[5], 3.2);
          if (t > 0) this.subtitleT = t;
          break;
        }
        case EV.RALLY: {
          const t = this.show(this.subtitleEl, SUBTITLE_TEXT[6], 2.2);
          if (t > 0) this.subtitleT = t;
          break;
        }
        default:
          break;
      }
    }
  }

  /** Show a transient parchment line; returns the seconds it should stay lit (0 = ignored). */
  private show(el: HTMLDivElement, text: string, seconds: number): number {
    if (!text) return 0;
    el.textContent = text;
    el.classList.add("show");
    return seconds;
  }

  update(dt: number, sim: Sim): void {
    const p = sim.player;
    const gun = sim.activeGun();

    // ---- hitmarker: 110ms crisp white / 160ms crimson kill
    if (this.hitmarkT > 0) {
      this.hitmarkT = Math.max(0, this.hitmarkT - dt);
      if (this.hitmarkT === 0) this.hitmark.className = "hitmarker";
    }
    if (this.whisperT > 0) {
      this.whisperT = Math.max(0, this.whisperT - dt);
      if (this.whisperT === 0) this.whisperEl.classList.remove("show");
    }
    if (sim.possessor.epitaphVisible) {
      this.subtitleEl.textContent = sim.possessor.epitaph;
      this.subtitleEl.classList.add("show");
    } else if (sim.lastRelicLineT > 0 && sim.lastRelicLine) {
      this.subtitleEl.textContent = sim.lastRelicLine;
      this.subtitleEl.classList.add("show");
    } else if (sim.contagion.rallyActive) {
      const rem = Math.ceil(sim.contagion.wave.rallyT);
      this.subtitleEl.textContent = `THE MARSHAL IS DOWN! Rally [Z/X/C/E] — ${rem}s`;
      this.subtitleEl.classList.add("show");
    } else if (this.subtitleT > 0) {
      this.subtitleT = Math.max(0, this.subtitleT - dt);
      if (this.subtitleT === 0) this.subtitleEl.classList.remove("show");
    } else {
      this.subtitleEl.classList.remove("show");
    }
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      this.flash.style.opacity = String(Math.min(0.55, this.flashT * 3));
    } else {
      this.flash.style.opacity = "0";
    }

    // ---- ammo strip
    const gunEl = this.ammo.querySelector(".gun") as HTMLSpanElement;
    const countEl = this.ammo.querySelector(".count") as HTMLSpanElement;
    gunEl.textContent = gun.id === WEAPON.PISTOL ? "PISTOL" : gun.chambered === 1 ? "MUSKET" : "MUSKET (spent)";
    countEl.textContent = String(gun.reserve);
    if (gun.active) {
      const pct = Math.round((gun.elapsed / Math.max(1e-4, gun.total)) * 100);
      this.ammoStage.textContent = ` — ${stageName(gun, gun.stage)} ${pct}%${gun.trimmed ? " ✦" : ""}`;
    } else {
      this.ammoStage.textContent = gun.chambered === 1 ? " — ready" : " — [R] reload";
    }

    // ---- vitals
    const hp = Math.max(0, Math.round(p.hp));
    const st = Math.max(0, Math.round(p.stamina));
    this.hpBar.style.width = `${hp}%`;
    this.stBar.style.width = `${st}%`;
    this.hpText.textContent = String(hp);
    this.stText.textContent = p.exhausted ? "SPENT" : String(st);
  }

  /** Clear every transient layer (context switch / pointer-lock loss). */
  clear(): void {
    this.hitmarkT = this.whisperT = this.subtitleT = this.flashT = 0;
    this.hitmark.className = "hitmarker";
    this.whisperEl.classList.remove("show");
    this.subtitleEl.classList.remove("show");
    this.flash.style.opacity = "0";
  }

  dispose(): void {
    this.root.remove();
  }
}
