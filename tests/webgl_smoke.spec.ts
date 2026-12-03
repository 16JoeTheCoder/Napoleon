import { expect, test } from "@playwright/test";

// Mandatory WebGL2 smoke & Slice 3 stress gate (SwiftShader):
//   1. Main game boots with WebGL2, zero console/page/GL errors, draw calls <= 35.
//   2. `/?stress=1` boots full 550-soldier / 40-horse / 150-smoke / >=50-gib / RG8 decal /
//      breakable-prop stress frame with gl.getError() === 0 and renderer.info.render.calls <= 35.

test("boots WebGL2 game with zero console / GL errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  await page.waitForFunction(() => (window as any).__NAP__?.ready === true, null, { timeout: 90_000 });
  await page.waitForTimeout(800);

  const res = await page.evaluate(() => {
    const n = (window as any).__NAP__;
    const gl = n.gl as WebGL2RenderingContext;
    const s = n.stats();
    return { isWebGL2: n.isWebGL2 as boolean, glError: gl.getError(), calls: s.calls as number, tris: s.triangles as number };
  });
  expect(res.isWebGL2).toBe(true);
  expect(res.glError).toBe(0);
  expect(res.calls).toBeGreaterThan(0);
  expect(res.calls).toBeLessThanOrEqual(35);
  expect(errors).toEqual([]);
});

test("stress frame: 550 soldiers / 40 horses / 150 smoke / 50+ gibs <= 35 draw calls", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/?stress=1");
  await page.waitForFunction(() => (window as any).__NAP__?.ready === true, null, { timeout: 90_000 });
  await page.waitForTimeout(800);

  const res = await page.evaluate(() => {
    const n = (window as any).__NAP__;
    const gl = n.gl as WebGL2RenderingContext;
    const s = n.stats();
    const c = n.counts();
    return {
      isWebGL2: n.isWebGL2 as boolean,
      glError: gl.getError(),
      calls: s.calls as number,
      tris: s.triangles as number,
      counts: c as { soldiers: number; horses: number; smoke: number; gibs: number; decals: number; props: number },
    };
  });

  expect(res.isWebGL2).toBe(true);
  expect(res.glError).toBe(0);
  expect(res.calls).toBeGreaterThan(0);
  expect(res.calls).toBeLessThanOrEqual(35);
  expect(res.counts.soldiers).toBe(550);
  expect(res.counts.horses).toBe(40);
  expect(res.counts.smoke).toBe(150);
  expect(res.counts.gibs).toBeGreaterThanOrEqual(50);
  expect(res.counts.decals).toBeGreaterThan(0);
  expect(res.counts.props).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
