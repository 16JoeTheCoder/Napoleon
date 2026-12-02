# ONE-SHOT EXECUTION PROMPT — CLAUDE SONNET 5.5 (HIGH)
*(Copy-paste this entire file into Antigravity Windows Desktop App inside your blank project folder after unzipping `NAPOLEONIC_FPS_SONNET55_STARTER_KIT_v2.zip`.)*

You are executing a standalone single-agent build of a **Polyfield-style Low-Poly 3D First-Person Napoleonic Battlefield FPS** in **Three.js + Vanilla TypeScript + Vite (WebGL2)** with **headless Blender `bpy` procedural assets** (Blender is installed locally on Windows; zero React, zero paid assets, zero multiplayer).

## 1. MANDATORY READ ORDER (DO THIS BEFORE WRITING ANY CODE)
Read these files in exact order before creating or editing a single source file:
1. `log.md` (if resuming after a model switch or usage reset — continue immediately from `EXACT NEXT STEP`)
2. `PLAN.md` (the 8-slice vertical build ladder + `npm run gate:s0..s7` scripts)
3. `specs/01_master_vision_and_entry.md`
4. `specs/02_perf_gore_webgl2_v4.md`
5. `specs/03_campaign_maps_and_pivot.md`
6. `specs/04_marshals_tent_and_audio.md`
7. `specs/05_combat_balance_and_f9_admin.md`
8. `specs/06_repo_architecture.md`

## 2. WINDOWS / POWERSHELL 5.1, CLOUDFLARE PAGES & RESUME HYGIENE RULES
- **Cloudflare Pages Deployment Target (`https://napoleon.josefyang.com`):**
  - Static Vite SPA hosted on **Cloudflare Pages** (`Build command: npm run build`, `Build output directory: dist`, `Node 20`).
  - **CRITICAL:** Cloudflare Pages build containers do **NOT** have Blender installed. Run `tools/gen_assets.py` and `tools/gen_audio.py` locally on Windows and **commit the small generated assets (`public/models/*`, `public/audio/*`) into Git** so `npm run build` (`vite build`) succeeds in Cloudflare with zero Blender/Python calls.
  - Keep every file in `public/` and `dist/` strictly `< 5 MB` (well under Cloudflare Pages' `25 MiB` per-file cap) and prefix all runtime fetches with `import.meta.env.BASE_URL`.
  - Keep `public/_headers` in place so `.glb`, `.bin`, and `.wav` serve with exact MIME types and immutable edge caching for `/assets/*`.
- **Resume Hygiene (CRITICAL):** On any resume or model switch, read `log.md` AND run `git status --short` and `git diff --stat` first. If the workspace has uncommitted changes from an in-progress slice, **finish and pass `npm run gate:sX` on that dirty slice before starting the next** — NEVER run `git reset --hard`, `git clean`, or wipe uncommitted progress.
- **PowerShell 5.1 Safety:** Windows PowerShell 5.1 does NOT support `&&`, `?.`, or `??`.
  - Wrap all multi-step slice gates in `package.json` npm scripts (`npm run gate:s0` through `npm run gate:s7`) instead of chaining shell commands with `&&`.
  - Invoke PowerShell hooks explicitly with:
    `powershell -NoProfile -ExecutionPolicy Bypass -File .agents/hooks/session_start.ps1`
    `powershell -NoProfile -ExecutionPolicy Bypass -File .agents/hooks/session_stop.ps1`
  - Auto-discover Blender safely in PowerShell 5.1:
    `$c = Get-Command blender -EA 0; $BLENDER = if ($c) { $c.Source } else { (Get-ChildItem "C:\Program Files\Blender Foundation\Blender*\blender.exe" -EA 0 | Sort FullName -Desc | Select -First 1).FullName }`
- **100% Python Stdlib (Zero `pip install`):** `tools/gen_audio.py`, `tools/validate_assets.py`, and PNG palette export MUST use **Python standard library only** (`wave`, `struct`, `math`, `json`, `zlib`). Invoke via `py -3` (fallback: Blender's bundled `python.exe`). Never import `numpy`, `scipy`, or `Pillow`.

## 3. NON-NEGOTIABLE EXECUTION RULES
- **Standalone Single-Agent Discipline:** Execute sequentially slice-by-slice (`Slice 0` → `Slice 7`). Do NOT use `/swarm`, orchestrators, or subagents.
- **Zero React / Zero `.tsx`:** All `src/ui/` modules are **Vanilla TypeScript (`.ts`)** + one `src/ui/styles.css`.
- **Zero Silent Skips:** Never leave `TODO` stubs, fake placeholders, or unimplemented features. If blocked on any tool/environment issue, log the exact error in `log.md` and resolve it before advancing.
- **Strict Pure Sim Boundary:** `src/sim/` and `src/data/` MUST remain 100% pure TypeScript — **zero** `three`, `window`, DOM, or `Math.random` imports (seeded PRNG only). `src/render/` reads SoA typed arrays strictly read-only.
- **Slice Cadence & Model-Switch Handoff:** After completing every slice in `PLAN.md`:
  1. Run `npm run gate:sX` in-thread until green.
  2. Check off `[x]` in `PLAN.md`.
  3. Append a concise `<15`-line entry to `log.md` (including commit hash and `EXACT NEXT STEP`).
  4. Run `powershell -NoProfile -ExecutionPolicy Bypass -File .agents/hooks/session_stop.ps1` to sync `.agents/state.md`.
  5. Create an atomic git commit (`git commit -m "<slice commit msg>"`).
- **Mandatory Final Done Gate (`npm run gate:s7`):** Never declare the project complete until ALL FIVE pass green with zero console or WebGL errors:
  - Headless Blender asset build (`tools/gen_assets.py`)
  - Python stdlib audio + asset validation (`tools/gen_audio.py` & `tools/validate_assets.py`)
  - Unit tests (`npx vitest run`)
  - WebGL2 SwiftShader stress smoke test (`npx playwright test tests/webgl_smoke.spec.ts`)
  - Production bundle (`npm run build`)

Begin immediately with **Step 1 (Read Order)** and execute **Slice 0** (or resume from `log.md` if in progress).
