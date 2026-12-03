import { beforeEach, describe, expect, it } from "vitest";
import { BALANCE, resetBalance } from "../src/data/balance";
import { classifyBootProbe, FogGovernor } from "../src/render/fogGovernor";

beforeEach(() => {
  resetBalance();
});

describe("Slice 7 — 30-Frame Hardware Tier Probe & Smooth Powder-Fog Governor", () => {
  it("classifies 30-frame timings into LOW / MED / HIGH tiers cleanly", () => {
    expect(classifyBootProbe(Array(30).fill(32))).toBe("LOW");
    expect(classifyBootProbe(Array(30).fill(21))).toBe("MED");
    expect(classifyBootProbe(Array(30).fill(11))).toBe("HIGH");
    // Trims 3 outlier GC spikes without downgrading a fast GPU
    const spiky = [...Array(27).fill(10), 90, 95, 110];
    expect(classifyBootProbe(spiky)).toBe("HIGH");
  });

  it("steps DPR down to 1.0 FIRST before tightening fog, then obeys 3s hysteresis (<48 / >57 FPS)", () => {
    const gov = new FogGovernor();
    gov.setTier("HIGH"); // DPR 1.5
    gov.setBaseFog(40, 420);
    expect(gov.currentDprCap).toBe(1.5);
    expect(gov.fogScale).toBe(1.0);

    // Sustained 40 FPS (<48) for 3.5s -> DPR steps down to 1.0 FIRST while fog stays 1.0
    for (let i = 0; i < 35; i++) gov.step(0.1, 40, false, BALANCE);
    expect(gov.currentDprCap).toBe(1.0);
    expect(gov.fogScale).toBeCloseTo(1.0, 2);

    // Continued 40 FPS for another 4s -> now fog tightens smoothly
    for (let i = 0; i < 40; i++) gov.step(0.1, 40, false, BALANCE);
    expect(gov.fogScale).toBeLessThan(0.95);
    const tightened = gov.fogScale;

    // Inside hysteresis deadband (52 FPS, between 48 and 57) -> does not oscillate back to DPR 1.5
    for (let i = 0; i < 30; i++) gov.step(0.1, 52, false, BALANCE);
    expect(gov.currentDprCap).toBe(1.0);

    // Sustained 65 FPS (>57) -> relaxes fog first, then restores DPR to 1.5
    for (let i = 0; i < 120; i++) gov.step(0.1, 65, false, BALANCE);
    expect(gov.fogScale).toBeGreaterThan(tightened);
    expect(gov.fogScale).toBeCloseTo(1.0, 1);
    expect(gov.currentDprCap).toBe(1.5);
  });
});
