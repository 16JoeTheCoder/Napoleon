import { expect, test } from "@playwright/test";

// Mandatory WebGL2 smoke, 17+ Boot Pre-Warm Shield, Context Recovery & Slice 7 Stress Gate (SwiftShader):
//   1. Main game boots with WebGL2, runs 30-frame probe + compileAsync() pre-warm behind 17+ BootWarning,
//      unlocks "Enter Camp", opens Diegetic MainMenu over 3D Command Tent, gl.getError() === 0, calls <= 35.
//   2. `/?stress=1` boots full 550-soldier / 40-horse / 150-smoke / >=50-gib / RG8 decal /
//      breakable-prop / Horizon Phantoms stress frame with gl.getError() === 0 and calls <= 35.
//   3. WebGL context lost / restored recovery re-uploads buffers cleanly with zero console/GL errors.

test("boots WebGL2 game, completes 17+ pre-warm shield, and enters MainMenu cleanly", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  await page.waitForFunction(() => (window as any).__NAP__?.ready === true, null, { timeout: 90_000 });

  // Wait for 30-frame hardware probe + renderer.compileAsync() pre-warm to unlock "Enter Camp"
  await page.waitForFunction(() => (window as any).__NAP__?.prewarmDone?.() === true, null, { timeout: 90_000 });
  const enterBtn = page.locator("#boot-warning .wax-btn.enter");
  await expect(enterBtn).toBeEnabled();
  await enterBtn.click();

  // Diegetic MainMenu must now be visible over the live 3D Command Tent
  await expect(page.locator("#main-menu")).not.toHaveClass(/hidden/);
  await page.waitForTimeout(300);

  const res = await page.evaluate(() => {
    const n = (window as any).__NAP__;
    const gl = n.gl as WebGL2RenderingContext;
    const s = n.stats();
    return {
      isWebGL2: n.isWebGL2 as boolean,
      glError: gl.getError(),
      calls: s.calls as number,
      tris: s.triangles as number,
    };
  });
  expect(res.isWebGL2).toBe(true);
  expect(res.glError).toBe(0);
  expect(res.calls).toBeGreaterThan(0);
  expect(res.calls).toBeLessThanOrEqual(35);
  expect(errors).toEqual([]);
});

test("stress frame: 550 soldiers / 40 horses / 150 smoke / 50+ gibs <= 35 draw calls + context recovery", async ({ page }) => {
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

  // Exercise webglcontextlost -> webglcontextrestored handler & verify clean re-upload
  const restored = await page.evaluate(() => {
    const n = (window as any).__NAP__;
    const canvas = document.getElementById("game") as HTMLCanvasElement;
    let restoredFired = false;
    n.gr.onContextRestored(() => {
      restoredFired = true;
    });
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    const wasLost = n.gr.contextLost as boolean;
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    const nowLost = n.gr.contextLost as boolean;
    const gl = n.gl as WebGL2RenderingContext;
    return { wasLost, nowLost, restoredFired, glError: gl.getError() };
  });

  expect(restored.wasLost).toBe(true);
  expect(restored.nowLost).toBe(false);
  expect(restored.restoredFired).toBe(true);
  expect(restored.glError).toBe(0);
  expect(errors).toEqual([]);
});
