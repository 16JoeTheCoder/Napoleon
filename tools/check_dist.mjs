// Cloudflare Pages readiness check for dist/: _headers present, every file < 5 MB,
// no Blender/Python references in package build script, index.html canonical set.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const LIMIT = 5 * 1024 * 1024;
let ok = true;
const fail = (m) => {
  console.error("[check_dist] FAIL:", m);
  ok = false;
};

function walk(d, out = []) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

if (!existsSync("dist")) fail("dist/ missing — run npm run build");
else {
  if (!existsSync("dist/_headers")) fail("dist/_headers missing");
  if (!existsSync("dist/index.html")) fail("dist/index.html missing");
  else if (!readFileSync("dist/index.html", "utf8").includes("https://napoleon.josefyang.com/")) fail("canonical URL missing in dist/index.html");
  let total = 0;
  for (const f of walk("dist")) {
    const s = statSync(f).size;
    total += s;
    if (s >= LIMIT) fail(`${f} is ${s} bytes (>= 5 MB)`);
  }
  console.log(`[check_dist] dist total ${(total / 1024).toFixed(0)} KiB`);
}
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
if (/blender|python|\bpy\b/i.test(pkg.scripts.build)) fail("build script references Blender/Python");
if (pkg.scripts.build !== "tsc --noEmit && vite build") fail("build script must be exactly 'tsc --noEmit && vite build'");
for (const m of ["models/soldier.glb", "models/soldier_bones.bin", "audio/musket.wav"]) {
  if (!existsSync(join("dist", m))) fail(`dist/${m} missing (assets must be committed in public/)`);
}
if (!ok) process.exit(1);
console.log("[check_dist] OK — Cloudflare Pages ready (pure Vite build, no Blender/Python).");
