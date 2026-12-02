import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { BALANCE, DEFAULT_BALANCE, patchBalance, resetBalance } from "../src/data/balance";
import { routeKey } from "../src/sim/inputRoute";
import { Rng } from "../src/sim/rng";

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe("strict pure sim boundary", () => {
  const files = [...walk("src/sim"), ...walk("src/data")].filter((f) => f.endsWith(".ts"));
  it("has sim + data files", () => {
    expect(files.length).toBeGreaterThan(3);
  });
  it("imports no three/window/DOM/Math.random", () => {
    const bad: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      if (/from\s+["']three/.test(src)) bad.push(`${f}: three`);
      if (/\bwindow\b/.test(src)) bad.push(`${f}: window`);
      if (/\bdocument\b/.test(src)) bad.push(`${f}: document`);
      if (/Math\.random/.test(src)) bad.push(`${f}: Math.random`);
      if (/\blocalStorage\b/.test(src)) bad.push(`${f}: localStorage (inject a StorageLike instead)`);
    }
    expect(bad).toEqual([]);
  });
  it("has zero .tsx files", () => {
    const all = walk("src");
    expect(all.filter((f) => f.endsWith(".tsx"))).toEqual([]);
  });
});

describe("balance singleton", () => {
  it("patches live and resets", () => {
    patchBalance({ player: { walkMps: 9 } });
    expect(BALANCE.player.walkMps).toBe(9);
    expect(BALANCE.player.sprintMps).toBe(DEFAULT_BALANCE.player.sprintMps);
    resetBalance();
    expect(BALANCE.player.walkMps).toBe(4.2);
  });
  it("matches spec constants", () => {
    expect(BALANCE.reload.stageSec.reduce((a, b) => a + b, 0)).toBeCloseTo(4.5, 5);
    expect(BALANCE.horses.hp).toBe(180);
    expect(BALANCE.weapons.musketCartridges).toBe(24);
    expect(BALANCE.weapons.pistolCartridges).toBe(12);
    expect(BALANCE.gore.playerReserve).toEqual([2, 2, 2]);
  });
});

describe("InputContext router", () => {
  it("1/2/3 never leak a weapon swap inside TENT_DILEMMA", () => {
    expect(routeKey("TENT_DILEMMA", "Digit1")).toBe("DILEMMA_1");
    expect(routeKey("TENT_DILEMMA", "Digit2")).toBe("DILEMMA_2");
    expect(routeKey("TENT_DILEMMA", "Digit3")).toBe("DILEMMA_3");
    expect(routeKey("TENT_DILEMMA", "KeyW")).toBeNull();
  });
  it("1/2/3 equip weapons only in COMBAT", () => {
    expect(routeKey("COMBAT", "Digit1")).toBe("EQUIP_FIREARM");
    expect(routeKey("COMBAT", "Digit2")).toBe("EQUIP_MELEE");
    expect(routeKey("COMBAT", "Digit3")).toBe("EQUIP_SPECIAL");
    expect(routeKey("MENU", "Digit1")).toBeNull();
    expect(routeKey("PAUSED", "Digit1")).toBeNull();
  });
  it("Esc pauses and F9 opens admin", () => {
    expect(routeKey("COMBAT", "Escape")).toBe("PAUSE");
    expect(routeKey("PAUSED", "Escape")).toBe("PAUSE");
    expect(routeKey("COMBAT", "F9")).toBe("ADMIN");
  });
});

describe("seeded PRNG", () => {
  it("is deterministic", () => {
    const a = new Rng(1234);
    const b = new Rng(1234);
    for (let i = 0; i < 50; i++) expect(a.next()).toBe(b.next());
  });
});

describe("repo layout", () => {
  it("ships _headers and index canonical", () => {
    expect(existsSync("public/_headers")).toBe(true);
    expect(readFileSync("index.html", "utf8")).toContain("https://napoleon.josefyang.com/");
  });
});
