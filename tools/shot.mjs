// Dev helper: screenshot the running dev server through SwiftShader and print console errors.
// node tools/shot.mjs <outfile.png> [path=/] [js-to-eval-before-shot] [waitMs=1500]
import { chromium } from "@playwright/test";

const out = process.argv[2] || "shot.png";
const path = process.argv[3] || "/";
const js = process.argv[4] || "";
const wait = Number(process.argv[5] || 1500);
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") errs.push(`[${m.type()}] ${m.text()}`);
});
page.on("pageerror", (e) => errs.push("[pageerror] " + e));
await page.goto("http://localhost:5173" + path);
await page.waitForFunction(() => window.__NAP__ && window.__NAP__.ready === true, null, { timeout: 90000 }).catch((e) => errs.push("timeout waiting ready: " + e.message));
if (js) {
  const r = await page.evaluate(js);
  if (r !== undefined) console.log("eval:", JSON.stringify(r));
}
await page.waitForTimeout(wait);
await page.screenshot({ path: out });
const stats = await page.evaluate(() => (window.__NAP__ && window.__NAP__.stats ? window.__NAP__.stats() : null));
console.log("stats:", JSON.stringify(stats));
const glErr = await page.evaluate(() => (window.__NAP__ && window.__NAP__.gl ? window.__NAP__.gl.getError() : "n/a"));
console.log("gl.getError:", glErr);
console.log(errs.length ? errs.join("\n") : "no console errors/warnings");
await browser.close();
