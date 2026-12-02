import { expect, test } from "@playwright/test";

// Slice 0 minimal boot smoke (expanded in Slices 3 and 7 into the full stress gate).
test("boots WebGL2 with zero console / GL errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/");
  await page.waitForFunction(() => (window as any).__NAP__?.ready === true, null, { timeout: 60_000 });
  await page.waitForTimeout(500);

  const res = await page.evaluate(() => {
    const n = (window as any).__NAP__;
    const gl = n.gl as WebGL2RenderingContext;
    return { isWebGL2: n.isWebGL2 as boolean, glError: gl.getError() };
  });
  expect(res.isWebGL2).toBe(true);
  expect(res.glError).toBe(0);
  expect(errors).toEqual([]);
});
