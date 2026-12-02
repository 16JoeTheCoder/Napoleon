import { expect, test } from "@playwright/test";

// Boot smoke: WebGL2 context, zero console errors, zero GL errors, draw-call budget.
// (Expanded in Slice 3 and Slice 7 into the full 550/40/150/50 stress gate.)
test("boots WebGL2 with zero console / GL errors", async ({ page }) => {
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
