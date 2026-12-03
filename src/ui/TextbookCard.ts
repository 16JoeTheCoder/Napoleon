// Printable 1-Page Alt-History Textbook Card (Battle 7 Finale & "Fall of the Eagle" Seal History).
// Renders a clean 19th-century chronicle onto an offscreen/display <canvas> and downloads PNG via
// `canvas.toDataURL("image/png")`.
import { CORE_MARSHAL_IDS, CORE_MARSHALS } from "../data/marshals";
import { resolveFinaleVariant, type CampaignState } from "../sim/campaignState";
import type { FinaleVariant } from "../sim/types";

export interface TextbookInput {
  state: CampaignState;
  victory: boolean;
  playerKills: number;
  friendlyCasualties: number;
  enemyCasualties: number;
}

export interface TextbookCardCallbacks {
  onReturnToTitle: () => void;
}

interface ChronicleCopy {
  headline: string;
  subhead: string;
  chapter: string;
  paragraphs: [string, string];
  stamp: string;
}

function copyFor(variant: FinaleVariant, victory: boolean): ChronicleCopy {
  if (!victory) {
    return {
      headline: "FALL OF THE EAGLE",
      subhead: "HISTORY SEALS SHUT — END OF THE FIRST EMPIRE",
      chapter: "Chapter XIV · The Collapse of the Grande Armee",
      paragraphs: [
        "Despite twenty years of forced marches from the stone span of Lodi to the mud of the final ridge, the weight of all Europe finally broke the Imperial line. Empty chairs surrounded the oak table; cold replacements held the wings where old friends had fallen.",
        "The Emperor boarded a British man-of-war into exile, leaving behind a continent redrawn in Vienna and a generation of Frenchmen buried in foreign clay.",
      ],
      stamp: "HISTORY SEALED",
    };
  }
  if (variant === "DOVER") {
    return {
      headline: "THE EAGLE OVER WHITEHALL",
      subhead: "CLIFFS OF DOVER, 1814 — HISTORY FRACTURES",
      chapter: "Chapter XVI · The Channel Crossing & Peace of London",
      paragraphs: [
        "When the Elster Bridge held at Leipzig in 1813, the Sixth Coalition shattered before it could cross the Rhine. One dawn fog later, flatboats grounded beneath the white chalk cliffs of Dover behind an intact Imperial Guard.",
        "With London forced to the treaty table, the Napoleonic Code became the permanent law of Europe — bought by the blood of the young Privates who first crossed Lodi in 1796.",
      ],
      stamp: "ALT-HISTORY VICTORY",
    };
  }
  if (variant === "SCHISM") {
    return {
      headline: "THE MARSHALS' REPUBLIC",
      subhead: "PARIS, 1814 — THE SCHISM OF THE EAGLES",
      chapter: "Chapter XV · The Barricades of Montmartre",
      paragraphs: [
        "Refusing one last slaughter to feed an endless empire, you and Marshal Jean Lannes marched on Paris itself — clashing steel against Davout's unyielding Old Guard along the sunken boulevards.",
        "When the smoke cleared over the Tuileries, the crown lay broken in the cobbles. The Republic of the Marshals ended twenty years of war, swearing never again to spend a generation for one man's map.",
      ],
      stamp: "MARSHALS' SCHISM",
    };
  }
  return {
    headline: "TWILIGHT HELD AT WATERLOO",
    subhead: "MONT-SAINT-JEAN, 1815 — AGAINST ALL ODDS",
    chapter: "Chapter XIV · The Hundred Days Endure",
    paragraphs: [
      "Through pouring Belgian rain and sunken-road canister, the remnants of the Grande Armee broke the Redcoat squares before the Prussian columns could close the trap.",
      "Victory came at a hollow price: black-ribboned batons lined the command table, and the soldiers who survived knew no triumph could return the comrades left at Marengo, Wagram, and Leipzig.",
    ],
    stamp: "WATERLOO HELD",
  };
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number): number {
  const words = text.split(/\s+/);
  let line = "";
  let curY = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, curY);
      line = w;
      curY += lineH;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineH;
  }
  return curY;
}

/** Render the 1-page printable Alt-History Textbook Card onto a `<canvas>` and return its PNG data URL. */
export function renderTextbookCanvas(canvas: HTMLCanvasElement, inp: TextbookInput): string {
  canvas.width = 900;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const variant = resolveFinaleVariant(inp.state);
  const copy = copyFor(variant, inp.victory);

  // Parchment background
  const grad = ctx.createLinearGradient(0, 0, 0, 1200);
  grad.addColorStop(0, "#efe2bd");
  grad.addColorStop(1, "#d9c28f");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 900, 1200);

  // Outer double ink rule
  ctx.strokeStyle = "#2b1d10";
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, 844, 1144);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(38, 38, 824, 1124);

  // Header masthead
  ctx.fillStyle = "#1d130b";
  ctx.textAlign = "center";
  ctx.font = "bold 16px Georgia, serif";
  ctx.fillText("CHRONIQUE DES GUERRES NAPOLEONIENNES · 1796–1815", 450, 76);

  ctx.beginPath();
  ctx.moveTo(60, 92);
  ctx.lineTo(840, 92);
  ctx.stroke();

  ctx.font = "bold 46px 'Palatino Linotype', Georgia, serif";
  ctx.fillStyle = inp.victory ? "#1d130b" : "#8d1c1c";
  ctx.fillText(copy.headline, 450, 150);

  ctx.font = "italic 20px Georgia, serif";
  ctx.fillStyle = "#4a331d";
  ctx.fillText(copy.subhead, 450, 184);

  // Wax stamp badge
  ctx.save();
  ctx.translate(748, 146);
  ctx.rotate(-0.14);
  ctx.fillStyle = "#8d1c1c";
  ctx.beginPath();
  ctx.ellipse(0, 0, 78, 32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#f4dcc0";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#f4dcc0";
  ctx.font = "bold 13px Georgia, serif";
  ctx.fillText(copy.stamp, 0, 5);
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(60, 206);
  ctx.lineTo(840, 206);
  ctx.strokeStyle = "#8a6d3b";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Chapter prose
  ctx.textAlign = "left";
  ctx.fillStyle = "#8d1c1c";
  ctx.font = "bold 20px 'Palatino Linotype', Georgia, serif";
  ctx.fillText(copy.chapter, 66, 248);

  ctx.fillStyle = "#1d130b";
  ctx.font = "19px Georgia, serif";
  let y = wrapText(ctx, copy.paragraphs[0], 66, 286, 768, 29);
  y = wrapText(ctx, copy.paragraphs[1], 66, y + 14, 768, 29);

  // Fate Ledger Box
  y += 22;
  ctx.strokeStyle = "#8a6d3b";
  ctx.strokeRect(66, y, 768, 136);
  ctx.fillStyle = "rgba(90, 55, 15, 0.08)";
  ctx.fillRect(66, y, 768, 136);

  ctx.fillStyle = "#1d130b";
  ctx.font = "bold 18px 'Palatino Linotype', Georgia, serif";
  ctx.fillText("IMPERIAL FATE LEDGER", 86, y + 32);

  ctx.font = "16px Georgia, serif";
  const s = inp.state;
  ctx.fillText(`Final Rank: ${s.rank}   ·   Ending Path: ${variant}`, 86, y + 64);
  ctx.fillText(
    `Desaix Witnessed: ${s.witnessedDesaix ? "YES" : "NO"}   ·   Coalition Broken: ${s.coalitionBroken ? "YES" : "NO"}   ·   Lannes Survived: ${s.lannesSurvived ? "YES" : "NO"}`,
    86,
    y + 92,
  );
  ctx.fillText(
    `Elster Bridge Held: ${s.elsterBridgeHeld ? "YES" : "NO"}   ·   Insubordination: ${s.insubordinationCount}   ·   Napoleon Favor: ${s.napoleonFavor}`,
    86,
    y + 118,
  );

  // Roll of Marshals
  y += 168;
  ctx.font = "bold 20px 'Palatino Linotype', Georgia, serif";
  ctx.fillStyle = "#1d130b";
  ctx.fillText("ROLL OF THE MARSHALS & RELICS CARRIED", 66, y);
  y += 14;
  ctx.beginPath();
  ctx.moveTo(66, y);
  ctx.lineTo(834, y);
  ctx.stroke();

  y += 28;
  ctx.font = "16px Georgia, serif";
  for (const id of CORE_MARSHAL_IDS) {
    const def = CORE_MARSHALS[id];
    const st = s.marshals[id];
    ctx.fillStyle = st === "KIA" || st === "DEFECTED" ? "#8d1c1c" : "#1d130b";
    ctx.fillText(`${def.name} (${def.epithet})`, 72, y);
    ctx.fillText(`[${st}]`, 430, y);
    ctx.fillStyle = "#3a2a1a";
    ctx.fillText(st === "KIA" ? `"${def.finalLine}"` : def.tentHabitDesc.slice(0, 44), 535, y);
    y += 28;
  }

  y += 10;
  ctx.fillStyle = "#1d130b";
  ctx.font = "bold 16px Georgia, serif";
  ctx.fillText(`Relics Carried: ${s.relics.length > 0 ? s.relics.join(", ") : "None"}`, 72, y);
  y += 28;
  ctx.font = "16px Georgia, serif";
  ctx.fillText(
    `Final Battle Record — Personal Kills: ${inp.playerKills}  |  Friendly Losses: ${inp.friendlyCasualties}  |  Enemy Losses: ${inp.enemyCasualties}`,
    72,
    y,
  );

  // Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "#5c4427";
  ctx.font = "italic 14px Georgia, serif";
  ctx.fillText("NAPOLEON · https://napoleon.josefyang.com/ · Printed from the Field Ledger", 450, 1146);

  try {
    return canvas.toDataURL("image/png");
  } catch {
    return "";
  }
}

export class TextbookCard {
  readonly el: HTMLDivElement;
  readonly canvas: HTMLCanvasElement;
  private downloadBtn: HTMLButtonElement;
  private lastDataUrl = "";
  private cbs: TextbookCardCallbacks;

  constructor(parent: HTMLElement, cbs: TextbookCardCallbacks) {
    this.cbs = cbs;
    const el = document.createElement("div");
    el.id = "textbook-card";
    el.className = "screen modal hidden";
    el.innerHTML = `
      <div class="parchment textbook">
        <h2>Alt-History Textbook Chronicle</h2>
        <canvas width="900" height="1200"></canvas>
        <div class="row-btns">
          <button type="button" class="wax-btn dl-png">Download PNG</button>
          <button type="button" class="stamp-btn title-btn">Return to Title</button>
        </div>
      </div>
    `;
    parent.appendChild(el);
    this.el = el;
    this.canvas = el.querySelector("canvas") as HTMLCanvasElement;
    this.downloadBtn = el.querySelector(".dl-png") as HTMLButtonElement;

    this.downloadBtn.addEventListener("click", () => {
      if (!this.lastDataUrl) return;
      const a = document.createElement("a");
      a.href = this.lastDataUrl;
      a.download = "napoleon-alt-history-chronicle.png";
      a.click();
    });
    el.querySelector(".title-btn")?.addEventListener("click", () => this.cbs.onReturnToTitle());
  }

  get isOpen(): boolean {
    return !this.el.classList.contains("hidden");
  }

  open(inp: TextbookInput): string {
    this.lastDataUrl = renderTextbookCanvas(this.canvas, inp);
    this.el.classList.remove("hidden");
    return this.lastDataUrl;
  }

  close(): void {
    this.el.classList.add("hidden");
  }

  dispose(): void {
    this.el.remove();
  }
}
