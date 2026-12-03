# ROLLING DEVELOPMENT LOG (MODEL-SWITCH & RESUME HANDOFF)

> **Rule:** Keep every entry under **15 lines**. Append a new entry after every completed slice (or before stopping on a usage limit) so switching models (e.g., Claude Sonnet 5.5 High <-> Gemini 4 Neon Medium) resumes in <10 seconds.

---

## [INIT] Starter Kit v2 (5-0 Audited) Unzipped — Ready for Slice 0
- **Status:** READY
- **Completed:** v2 audited spec kit (zero React, PS 5.1 safe, Python stdlib only) loaded into blank workspace.
- **Checks:** build [PENDING] | validate_assets [PENDING] | webgl_smoke [PENDING]
- **Decisions / Blockers:** None. Blender installed locally on Windows; Three.js + Vanilla TS + Vite WebGL2 target locked.
- **Last Commit:** `none`
- **EXACT NEXT STEP:** Read `PLAN.md` and `specs/01..06`, then execute **Slice 0 (Repo, Tooling, Styles & Playwright Scaffold)**.

## [2026-12-02 13:10] Slice 00 — Claude Sonnet 5.5 (High)
- **Status:** COMPLETE
- **Completed:** Vite+TS+Three+Vitest+Playwright scaffold; balance singleton; pure key router + DOM InputRouter; parchment styles.css; gate runner (tools/run_gate.mjs).
- **Checks:** build [PASS] | validate_assets [n/a] | webgl_smoke [PASS]
- **Decisions / Blockers:** package.json type=module; TypeScript 7 + Vite 8 + Vitest 5; sim purity enforced by tests/boot.test.ts (no localStorage in sim - storage is injected).
- **Last Commit:** `960362f` — `chore(slice-0): scaffold vanilla vite ts three vitest playwright and gates`
- **EXACT NEXT STEP:** Slice 1: write tools/gen_assets.py (Blender bpy), gen_audio.py, validate_assets.py, then src/render/renderer.ts + instancers.

## [2026-12-02 13:24] Slice 01 — Claude Sonnet 5.5 (High)
- **Status:** COMPLETE
- **Completed:** Blender 5.3 bpy pipeline (rigdata.py + gen_assets.py): 760-tri/505-vert soldier, horse, 6 gibs, 26 props, palette.png, exact 32768/16384-byte bone bins; stdlib gen_audio (49 wavs) + validate_assets; WorldSoA; 550-slot bone-instanced soldier+corpse + 40 horse meshes (3 draw calls).
- **Checks:** build [PASS] | validate_assets [PASS] | webgl_smoke [PASS] | vitest 20 [PASS]
- **Decisions / Blockers:** Shako-pop uses uv1.x fraction .25 + limbMask bit 7 (decoded via floor(x+.5) so boneId/stumpId stay exact). Gate blender step finds Blender 5.3 automatically. TEXCOORD_1 survives export with export_normals=False.
- **Last Commit:** `5dd32d0` — `feat(slice-1): bpy procedural assets exact bone binaries and 7-bone instancer`
- **EXACT NEXT STEP:** Slice 2: sim/ballistics.ts, horseFSM.ts, smokeGrid.ts, melee micro-sim, playerViewmodel.ts, PauseModal.ts, tests/combat.test.ts.

## [2026-12-02 16:29] Slice 02 — Claude Sonnet 5.5 (High)
- **Status:** COMPLETE
- **Completed:** Iron sights + hitmarkers (110/160ms + 28ms 420->110Hz un-ducked thud), 4-stage resumable reload (RAM sweet spot 3.95s, Volley Sync 3.82s), 60Hz <8m melee micro-sim (200ms Snap-Parry + 60ms pre-input buffer + entity-local 55/40ms hit-stop), 4-gait kinematic horse + mount FSM + gallop FOV tunnel, 32x32 wind/smoke grid w/ LOS, 1.2s cannon whistle + core/splash, Fallen Eagle aura, Esc PauseModal, procedural FP viewmodel + terrain mesh + HUD + game.ts wiring.
- **Checks:** build [PASS] | validate_assets [n/a] | webgl_smoke [PASS] | vitest 96 [PASS]
- **Decisions / Blockers:** hitscan is a gravity march (320 m/s) so level fire lands torso, only aimed-up fire finds heads; viewmodel geometry is procedural in camera space (vm_* props had unstable axes across Blender->glTF); hit-stop stored negative on the substep it is dealt; reload multipliers are TIME multipliers (volleySync 0.85 -> 3.82s).
- **Last Commit:** `8a10862` — `feat(slice-2): frontline fps weapons 60hz melee horse smoke grid and pause modal`
- **EXACT NEXT STEP:** Slice 3: src/sim/spatialHash.ts + formationTree.ts + 4Hz/15Hz AI tiers in stepSim, render/gibPools.ts + decalTerrain.ts + screenSplatter.ts, audio/audioEngine.ts + voiceBank.ts, tests/sim.test.ts, expand webgl_smoke to the 550/40/150/50 stress frame.

## [2026-12-03 00:10] Slice 03 — Claude Sonnet 5.5 (High)
- **Status:** COMPLETE
- **Completed:** 4m 64x64 SpatialHash; Wing->Div->Squad FormationTree (4Hz pathing, 15Hz 4-bucket AI, 6.5s/0.25s rayless volleys); 6 GibPools (awake prefix + markRange) + 256 BloodBursts; 1024 3x3 RG8 heightmap decals + 2-state Snap-Shatter merged props + 150 smoke quads; ScreenSplatter (35% safe-ring + 0.35s H wipe); 16-voice AudioEngine (4 Player + 12 World + 40% cannon duck) + VoiceBank; tests/sim.test.ts + 550/40/150/50 stress webgl_smoke.
- **Checks:** build [PASS] | validate_assets [n/a] | webgl_smoke [PASS] | vitest 107 [PASS]
- **Decisions / Blockers:** GibPoolSim checks ground-rest before gravity so 20fps ticks settle cleanly without micro-bounce; BreakablePropsBatch merges INTACT+RUINED into 1 draw call driven by uState[128].
- **Last Commit:** `df49102` — `feat(slice-3): formation ai gore pools decals breakable props and audio`
- **EXACT NEXT STEP:** Slice 4: src/sim/possessor.ts, src/sim/moraleContagion.ts, tests/respawn.test.ts, wire respawn & morale contagion into stepSim/game/hud.

## [2026-12-03 00:15] Slice 04 — Claude Sonnet 5.5 (High)
- **Status:** COMPLETE
- **Completed:** Zero-alloc PlayerPossessor (sBrain AI/PLAYER flip, 3-tier Own Squad -> Nearest Brigade -> Rear Reserve fallback, 1.8s Smoke-Swoop + 0.8s epitaph, pre-loaded musket, 2.0s spawn grace incl. artillery, 4.0s Vengeance Surge, pinned Corpse Continuity); MoraleContagion (40m 18m/s -15 rumor wave, 12s/15s Massena Watch hat-rally +20 restore, GUARDIAN_ASSIST <30% HP/35m/+25% sprint); WhisperTracker (3.5s seenHints[]); visibility/pointerlock key flush + dt<=0.05; tests/respawn.test.ts.
- **Checks:** build [PASS] | validate_assets [n/a] | webgl_smoke [PASS (s3)] | vitest 117 [PASS]
- **Decisions / Blockers:** Artillery.impact now honors sSpawnGrace>0 so 2.0s respawn grace protects against shells while direct hurtPlayer() remains immediate for admin/tests; PlayerPossessor supports Marengo maxHopRadiusM constraints.
- **Last Commit:** `b3215e9` — `feat(slice-4): zero-alloc respawn possessor morale contagion and micro-whispers`
- **EXACT NEXT STEP:** Slice 5: src/data/marshals.ts, src/data/dilemmas.ts, src/sim/dilemmaFSM.ts, src/render/planningTable.ts, src/ui/PocketWatch.ts, src/ui/PostBattleDispatch.ts, src/ui/AdminDrawerF9.ts.

## [2026-12-03 02:27] Slice 05 — Gemini 4 Neon (High)
- **Status:** COMPLETE
- **Completed:** 6 Core Besties + Berthier/Napoleon/Desaix + 3 Cold Replacements (Suchet/Soult/Oudinot) + 5 Relics (src/data/marshals.ts); all 7 timed dilemmas (src/data/dilemmas.ts); TentDilemmaFSM + MarengoFSM (src/sim/dilemmaFSM.ts); 1:400 3D PlanningTable3D; PocketWatchUI, PostBattleDispatch, AdminDrawerF9; live Relic & Baton [E] Take wiring + Permanent Audio Subtraction; tests/dilemma.test.ts.
- **Checks:** build [PASS] | validate_assets [n/a] | vitest 127 [PASS]
- **Decisions / Blockers:** Kept src/data/marshals.ts free of the token 'window' to satisfy boot.test.ts pure-sim regex; Ney's Carbine 0.82x flows through weapons.ts lockScale() honoring 2.40s hard floor.
- **Last Commit:** `f699c2d` — `feat(slice-5): 3d planning table timed dilemmas marshals dispatch and f9 admin`
- **EXACT NEXT STEP:** Slice 6: src/data/battles.ts, src/sim/campaignState.ts, src/ui/MainMenu.ts, src/ui/SkirmishModal.ts, src/ui/TextbookCard.ts, tests/campaign.test.ts.

## [2026-12-03 02:33] Slice 06 — Gemini 4 Neon (High)
- **Status:** COMPLETE
- **Completed:** 7-battle + Marengo spine & 3 Finale variants (src/data/battles.ts); CampaignState Fate Ledger, Win/Lose evaluator, B5/B6 Accept Defeat, B7 Seal History, 1809 Pivot, Sandbox persistWrites=false guard & napoleon_fps_save_v1 (src/sim/campaignState.ts); MainMenu (with 2-step Burn confirmation), SkirmishModal, TextbookCard PNG generator; Paper Map HUD & 60ms History Breaks shockwave; tests/campaign.test.ts.
- **Checks:** build [PASS] | validate_assets [n/a] | vitest 134 [PASS]
- **Decisions / Blockers:** Injected StorageLike into campaignState.ts so src/sim/ has zero localStorage references; Finale routing follows SCHISM -> DOVER -> WATERLOO deterministically.
- **Last Commit:** `4bfb165` — `feat(slice-6): 7-battle career marengo desaix save-load sandbox and textbook card`
- **EXACT NEXT STEP:** Slice 7: src/render/fogGovernor.ts, src/ui/BootWarning.ts, compileAsync pre-warm + 30-frame probe + Horizon Phantom Divisions + context recovery + full Playwright stress gate & Cloudflare Pages verification.

## [2026-12-03 02:37] Slice 07 (v1.0 Release) — Gemini 4 Neon (High)
- **Status:** COMPLETE
- **Completed:** 17+ BootWarning pre-warm shield (30-frame tier probe + scale(0.001) InstancedMesh compileAsync() + AudioContext unlock); Smooth Powder-Fog Governor (DPR->1.0 first, 3s <48/>57 FPS hysteresis) + HorizonPhantoms (1 draw call); context recovery + expanded Playwright SwiftShader stress gate; tests/perf.test.ts; Cloudflare Pages dist check.
- **Checks:** build [PASS] | validate_assets [PASS] | webgl_smoke [PASS (2/2)] | vitest 136 [PASS] | dist [PASS 2723 KiB < 5 MB]
- **Decisions / Blockers:** Pre-warm dummies instantiate InstancedMesh(geo, mat, 1) for instanced pools so WebGL2 compiles cleanly with gl.getError() === 0. Pure 'tsc --noEmit && vite build' confirmed with dist/_headers present.
- **Last Commit:** `2fdc117` — `release(slice-7): v1.0 bulletproof webgl2 ship for napoleon.josefyang.com`
- **EXACT NEXT STEP:** v1.0 READY — deploy dist/ to Cloudflare Pages (napoleon.josefyang.com).

<!-- ENTRY TEMPLATE (Copy for each slice):
## [YYYY-MM-DD HH:MM] Slice XX — <Model Name>
- **Status:** COMPLETE | IN_PROGRESS | BLOCKED
- **Completed:** <1-line summary of files/systems built>
- **Checks:** build [PASS/FAIL] | validate_assets [PASS/FAIL] | webgl_smoke [PASS/FAIL]
- **Decisions / Blockers:** <exact technical choices or open issue, or "None">
- **Last Commit:** `<short-hash>` — `<commit msg>`
- **EXACT NEXT STEP:** <single concrete file + task for the next agent to execute immediately>
-->
