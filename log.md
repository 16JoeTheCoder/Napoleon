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

<!-- ENTRY TEMPLATE (Copy for each slice):
## [YYYY-MM-DD HH:MM] Slice XX — <Model Name>
- **Status:** COMPLETE | IN_PROGRESS | BLOCKED
- **Completed:** <1-line summary of files/systems built>
- **Checks:** build [PASS/FAIL] | validate_assets [PASS/FAIL] | webgl_smoke [PASS/FAIL]
- **Decisions / Blockers:** <exact technical choices or open issue, or "None">
- **Last Commit:** `<short-hash>` — `<commit msg>`
- **EXACT NEXT STEP:** <single concrete file + task for the next agent to execute immediately>
-->
