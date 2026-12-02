// Sequential gate runner — avoids PowerShell 5.1 `&&` chaining entirely.
// Usage: node tools/run_gate.mjs <s0..s7|assets>
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

function findBlender() {
  if (process.env.BLENDER && existsSync(process.env.BLENDER)) return process.env.BLENDER;
  const w = spawnSync("where", ["blender"], { encoding: "utf8", shell: true });
  if (w.status === 0 && w.stdout.trim()) return w.stdout.split(/\r?\n/)[0].trim();
  const root = "C:\\Program Files\\Blender Foundation";
  if (existsSync(root)) {
    const dirs = readdirSync(root).filter((d) => d.startsWith("Blender")).sort().reverse();
    for (const d of dirs) {
      const exe = join(root, d, "blender.exe");
      if (existsSync(exe)) return exe;
    }
  }
  return null;
}

function q(p) {
  return `"${p}"`;
}

function pythonCmd() {
  const t = spawnSync("py", ["-3", "--version"], { shell: true, encoding: "utf8" });
  if (t.status === 0) return "py -3";
  const b = findBlender();
  if (b) {
    const dir = join(b, "..");
    for (const d of readdirSync(dir)) {
      const py = join(dir, d, "python", "bin", "python.exe");
      if (existsSync(py)) return q(py);
    }
  }
  return "python";
}

const STEP = {
  build: () => "npm run build",
  vitest: () => "npx vitest run",
  smoke: () => "npx playwright test tests/webgl_smoke.spec.ts",
  blender: () => {
    const b = findBlender();
    if (!b) {
      console.error("[gate] Blender not found. Set BLENDER env var to blender.exe");
      process.exit(2);
    }
    return `${q(b)} --background --factory-startup --python tools/gen_assets.py`;
  },
  audio: () => `${pythonCmd()} tools/gen_audio.py`,
  validate: () => `${pythonCmd()} tools/validate_assets.py`,
  dist: () => "node tools/check_dist.mjs",
};

const GATES = {
  s0: ["build", "vitest", "smoke"],
  s1: ["blender", "audio", "validate", "build"],
  s2: ["vitest", "build"],
  s3: ["vitest", "smoke", "build"],
  s4: ["vitest", "build"],
  s5: ["vitest", "build"],
  s6: ["vitest", "build"],
  s7: ["blender", "audio", "validate", "vitest", "smoke", "build", "dist"],
  assets: ["blender", "audio", "validate"],
};

const name = process.argv[2];
const steps = GATES[name];
if (!steps) {
  console.error(`[gate] unknown gate '${name}'. Known: ${Object.keys(GATES).join(", ")}`);
  process.exit(2);
}
console.log(`[gate:${name}] steps: ${steps.join(" -> ")}`);
for (const s of steps) {
  const cmd = STEP[s]();
  console.log(`\n[gate:${name}] >>> ${s}: ${cmd}`);
  const r = spawnSync(cmd, { shell: true, stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`\n[gate:${name}] FAILED at step '${s}' (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}
console.log(`\n[gate:${name}] ALL GREEN`);
