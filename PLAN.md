# BUILD PLAN — 8 ORDERED VERTICAL SLICES (SLICE 0 → SLICE 7)

Execute strictly in order. Do not start Slice `N+1` until Slice `N`'s npm gate (`npm run gate:sN`) passes green, `PLAN.md` + `log.md` + `.agents/state.md` are updated, and the atomic git commit is created.

> **PowerShell 5.1 Rule:** Define `gate:s0` through `gate:s7` in `package.json` (using Node/npm scripts or a tiny `tools/run_gate.mjs` runner) so multi-step verification never relies on PowerShell 5.1 `&&`.

---

- [x] **Slice 0 — Repo, Tooling, Styles & Playwright Scaffold**
  - **Goal:** Initialize Vanilla Vite + TypeScript + Three.js + Vitest + Playwright (`npx playwright install chromium`, `playwright.config.ts` with `webServer` on `:5173`) + Git repo + `src/data/balance.ts` live singleton + `src/ui/styles.css` + `InputContext` router + minimal boot `tests/webgl_smoke.spec.ts` + `package.json` `gate:s0..s7` scripts.
  - **Files:** `package.json`, `tsconfig.json`, `vite.config.ts` (`base: '/'`), `playwright.config.ts`, `index.html` (canonical + OG tags for `https://napoleon.josefyang.com/`), `public/_headers`, `src/main.ts`, `src/ui/styles.css`, `src/data/balance.ts`, `tests/boot.test.ts`, `tests/webgl_smoke.spec.ts`
  - **Gate:** `npm run gate:s0` *(runs `npm run build`, `npx vitest run`, minimal `npx playwright test tests/webgl_smoke.spec.ts`)*
  - **Commit:** `chore(slice-0): scaffold vanilla vite ts three vitest playwright and gates`

- [x] **Slice 1 — Headless Blender `bpy` Pipeline & 7-Bone `RGBA32F` Instancer**
  - **Goal:** Generate welded `~800`-tri soldier (`<=650` verts, `det > 0`, split strictly along color/limb seams, `uv1.x = boneId + stumpId * 16.0`), riderless horse, 6 gib meshes (`Arm, Leg, Head, Shako, Musket, Splinter`), 7 modular props (`INTACT`/`RUINED` + 4-tri pyramid), `256x256` flat palette PNG (Python stdlib `zlib`/`struct`), exact `soldier_bones.bin` (`32,768` bytes) + `soldier_bones.json` (`16x128`, 8 clips x 16 frames), and exact `horse_bones.bin` (`16,384` bytes) + `horse_bones.json` (`16x64`, 4 clips x 16 frames). Render 550 instanced soldier slots + 40 horses with `dFdx/dFdy` flat normals and clip-space `limbMask` dismemberment.
  - **Files:** `tools/gen_assets.py`, `tools/gen_audio.py`, `tools/validate_assets.py`, `src/render/renderer.ts`, `src/render/soldierInstanced.ts`, `src/render/horseInstanced.ts`, `src/render/shaders/boneInstanced.glsl.ts`
  - **Gate:** `npm run gate:s1` *(runs Blender `gen_assets.py`, `py -3 tools/gen_audio.py`, `py -3 tools/validate_assets.py`, `npm run build`)*
  - **Commit:** `feat(slice-1): bpy procedural assets exact bone binaries and 7-bone instancer`

- [x] **Slice 2 — Frontline FPS Core, `60Hz` Melee Micro-Sim, Kinematic Horse & `Esc` Pause**
  - **Goal:** Iron sights + crisp hitmarkers (`110ms` white / `160ms` crimson kill + `28ms` un-ducked `420Hz->110Hz` thud, zero static crosshair), strict `InputContext` router (`MENU | TENT_DILEMMA | COMBAT | PAUSED`), infantry movement/stamina (`4.2/6.4 m/s`, `100` stamina, `1.1m` vault), 4-stage resumable reload (`POUR/RAM/PRIME/READY`, `24` musket / `12` pistol cartridges), Volley Sync (`0.30s`), Mud-Scavenging (`1` chambered round, `0` reserve), `60Hz` `<8m` melee micro-sim (`200ms` Snap-Parry + `60ms` pre-input buffer + entity-local `55ms` hit-stop), 4-gait kinematic horse (`180` HP, `2.5m` / `0.65s` mount, `+10 deg` gallop FOV tunnel + momentum sabre cleave + cavalry unhorse), Fallen Eagle aura, `32x32` shared wind/smoke grid, `1.2s` artillery whistle telegraph, and `Esc` Pause & Settings Modal (`PauseModal.ts`).
  - **Files:** `src/sim/types.ts`, `src/sim/worldSoA.ts`, `src/sim/ballistics.ts`, `src/sim/horseFSM.ts`, `src/sim/smokeGrid.ts`, `src/render/playerViewmodel.ts`, `src/ui/PauseModal.ts`, `tests/combat.test.ts`
  - **Gate:** `npm run gate:s2` *(runs `npx vitest run`, `npm run build`)*
  - **Commit:** `feat(slice-2): frontline fps weapons 60hz melee horse smoke grid and pause modal`

- [x] **Slice 3 — Formation AI, Gore/Dismemberment Pools, Breakable Props & 16-Voice Audio**
  - **Goal:** `4m` (`64x64`) Spatial Hash, 4Hz squad pathing + 15Hz 4-bucket AI, Rayless Volley Cones (`6.5s` AI squad reload, `0.25s` ripple, `4.8 deg` base / `3.2 deg` `<30m` spread), 6 dedicated Gib `InstancedMesh` pools (contiguous awake prefix `[0..awakeCount)` + unit-tested `markRange` helper), 256 Blood Bursts, `1,024` `3x3` `RG8` heightmap-snapped blood/crater decals, `18/12/12` per-tick gore cap (`2/2/2` player-first reservation), 2-State Snap-Shatter breakable props, Screen Splatter (35% clear center sight-ring + `0.35s` non-interrupting `H` wipe), 16-voice partitioned Web Audio (`4` un-stealable Player/UX + `12` World + `voiceBank.ts` drop-in hooks), and expanded WebGL smoke test.
  - **Files:** `src/sim/spatialHash.ts`, `src/sim/formationTree.ts`, `src/sim/stepSim.ts`, `src/render/gibPools.ts`, `src/render/decalTerrain.ts`, `src/render/screenSplatter.ts`, `src/audio/audioEngine.ts`, `src/audio/voiceBank.ts`, `tests/sim.test.ts`, `tests/webgl_smoke.spec.ts`
  - **Gate:** `npm run gate:s3` *(runs `npx vitest run`, `npx playwright test tests/webgl_smoke.spec.ts`, `npm run build`)*
  - **Commit:** `feat(slice-3): formation ai gore pools decals breakable props and audio`

- [x] **Slice 4 — Frontline Respawn (`PlayerPossessor`) & Morale Contagion**
  - **Goal:** Zero-allocation `PlayerPossessor` (`brainType: "AI" | "PLAYER"`), 3-tier fallback (`Own Squad -> Nearest Brigade -> Rear Reserve`), `1.8s` Smoke-Swoop + `0.8s` epitaph + pre-loaded musket + `2.0s` spawn grace + `4s` Vengeance Surge + pinned Corpse Continuity, `"THE MARSHAL IS DEAD!"` `40m` `-15` rumor contagion + Active Aide-de-Camp hat-rally clutch (`12s` base / `15s` with Massena's Watch), contextual 1-time micro-whispers (`3.5s`, `seenHints[]`), and `dt <= 0.05` auto-pause/key-flush on `visibilitychange` / `pointerlockchange`.
  - **Files:** `src/sim/possessor.ts`, `src/sim/moraleContagion.ts`, `tests/respawn.test.ts`
  - **Gate:** `npm run gate:s4` *(runs `npx vitest run`, `npm run build`)*
  - **Commit:** `feat(slice-4): zero-alloc respawn possessor morale contagion and micro-whispers`

- [x] **Slice 5 — 3D Planning Table, Timed 15s Tent Dilemmas, Marshals, Dispatch & `F9` Admin**
  - **Goal:** Auto-scaled `1:400` 3D Planning Table + 6 brass tack sockets, living Marshal table wrestling, Wax-Seal Launch Stamp, `TentDilemma` 15s ticking brass pocket-watch engine (all 7 dilemmas including Austerlitz & Battle 7 Finale, 3 tactile props/wax slips `1/2/3` strictly under `InputContext = "TENT_DILEMMA"`, Interrupt-as-Roleplay on Run #2+, `Extended Watch 25s` toggle, active `0s` silence penalty), 6 Core Besties + Berthier + Napoleon + 3 Cold Replacements (*Suchet, Soult, Oudinot*), Permanent Audio Subtraction, `BondMemory[]`, `GUARDIAN_ASSIST`, Physical "Take the Baton / Carry Their Relic" ritual (all 5 balanced Relics), Post-Battle Field Dispatch (`PostBattleDispatch.ts`), and collapsible **`F9` Admin/Balance Drawer** (`AdminDrawerF9.ts`).
  - **Files:** `src/sim/dilemmaFSM.ts`, `src/data/marshals.ts`, `src/data/dilemmas.ts`, `src/render/planningTable.ts`, `src/ui/PocketWatch.ts`, `src/ui/PostBattleDispatch.ts`, `src/ui/AdminDrawerF9.ts`
  - **Gate:** `npm run gate:s5` *(runs `npx vitest run`, `npm run build`)*
  - **Commit:** `feat(slice-5): 3d planning table timed dilemmas marshals dispatch and f9 admin`

- [ ] **Slice 6 — 7-Battle + Marengo Desaix Career, Fate Ledger Pivot, Save/Load & Sandbox Mode**
  - **Goal:** Full 7-battle spine (`Lodi 1796 -> Pyramids 1798 -> Marengo 1800 [3-min Desaix Canon Interlude with defeat disabled, 12m hop radius, 15s post-fall invulnerability] -> Austerlitz 1805 -> Jena 1806 -> Wagram 1809 [1809 Pivot Bookmark] -> Leipzig 1813 [Pivot] -> Modular Finale [Dover / Paris Schism / Waterloo]`), Win/Lose triggers (`>=4/6` tacks for `45s` or `>=75%` enemy rout; `100%` friendly rout or `12:00` `<3/6` tacks) + Battle-Loss flows (including B7 `[SEAL HISTORY]`), `CampaignState` Fate Ledger + versioned `localStorage` (`napoleon_fps_save_v1` with try/catch + 2-step "Burn Current Career?" confirmation), `60ms` "History Breaks" shockwave, **Sandbox Skirmish Mode** (`persistWrites = false`, `finaleVariant`), Diegetic Title Menu (`MainMenu.ts`, `SkirmishModal.ts`), and Printable PNG Alt-History Textbook Card (`TextbookCard.ts` via `canvas.toDataURL`).
  - **Files:** `src/sim/campaignState.ts`, `src/data/battles.ts`, `src/ui/MainMenu.ts`, `src/ui/SkirmishModal.ts`, `src/ui/TextbookCard.ts`, `tests/campaign.test.ts`
  - **Gate:** `npm run gate:s6` *(runs `npx vitest run`, `npm run build`)*
  - **Commit:** `feat(slice-6): 7-battle career marengo desaix save-load sandbox and textbook card`

- [ ] **Slice 7 — 17+ Pre-Warm Shield, DPR/Fog Governor, Context Recovery & Final Stress Gate**
  - **Goal:** `17+` Boot Warning (`BootWarning.ts`, `Brutality: Full / Reduced`) gating *"Enter Camp"* on `renderer.compileAsync()` over `scale(0.001)` `frustumCulled = false` dummies + `AudioContext` unlock, 30-frame silent boot probe (`Low/Med/High` DPR `1.0/1.25/1.5`), Smooth Powder-Fog Governor (step DPR->`1.0` first, then 3s hysteresis `<48 / >57 FPS`), `webglcontextlost`/`restored` re-upload, Horizon Phantom Divisions, and full Playwright SwiftShader stress gate (`550` soldiers / `40` horses / `150` smoke / `50` gibs, `gl.getError() === 0`, `calls <= 35`).
  - **Files:** `src/render/fogGovernor.ts`, `src/ui/BootWarning.ts`, `tests/webgl_smoke.spec.ts`
  - **Gate:** `npm run gate:s7` *(runs `py -3 tools/validate_assets.py`, `npx vitest run`, `npx playwright test tests/webgl_smoke.spec.ts`, `npm run build`)*
  - **Cloudflare Pages Check:** Confirm `npm run build` runs pure Vite with zero Blender/Python dependency, `dist/_headers` exists, and every file in `dist/` is `< 5 MB` (ready for `napoleon.josefyang.com`).
  - **Commit:** `release(slice-7): v1.0 bulletproof webgl2 ship for napoleon.josefyang.com`
