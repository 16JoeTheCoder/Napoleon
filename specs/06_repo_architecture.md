# 06 — Repository Architecture, Strict Boundaries & Type Contracts

## 1. Exact Clean Folder & File Tree (100% Vanilla TypeScript — ZERO React / ZERO `.tsx`)
```text
src/
  sim/
    types.ts              # Shared pure data types, InputContext, enums
    worldSoA.ts           # Flat Float32Array / Uint8Array SoA buffers (550 soldiers, 40 horses)
    stepSim.ts            # Deterministic tick step (4Hz path, 15Hz AI, 60Hz <8m melee micro-sim)
    formationTree.ts      # Unified Squad -> Division -> Wing FormationNode hierarchy
    spatialHash.ts        # Fixed 4m (64x64) spatial hash grid
    ballistics.ts         # Rayless Volley Cones + pooled musket/cannonball ray-march
    horseFSM.ts           # 4-state kinematic horse controller (ON_FOOT|MOUNTING|MOUNTED|THROWN)
    smokeGrid.ts          # Shared windVec + 32x32 cellular smoke-density grid
    possessor.ts          # Zero-alloc PlayerPossessor (3-tier fallback, 1.8s smoke-swoop)
    moraleContagion.ts    # Morale states, Fallen Eagle aura, Marshal-down rumor wave
    dilemmaFSM.ts         # Timed 15s/12s TentDilemma & MarengoFSM canon interlude
    campaignState.ts      # 3-Flag Fate Ledger, localStorage napoleon_fps_save_v1 & Skirmish guard
  render/
    renderer.ts           # WebGL2 setup, DPR caps, compileAsync() pre-warm, context recovery
    soldierInstanced.ts   # 550-slot Soldier+Corpse InstancedMesh (7-bone RGBA32F, limbMask)
    horseInstanced.ts     # 40-slot riderless Horse InstancedMesh (horse_bones.bin)
    gibPools.ts           # 6 tiny Gib InstancedMesh pools (awake prefix + markRange) + Blood Bursts
    decalTerrain.ts       # 1,024 3x3 RG8 heightmap-snapped blood/crater decals + 2-state breakable props
    playerViewmodel.ts    # First-person iron sights, staged reload, H sleeve-wipe, spyglass/baton
    planningTable.ts      # Auto-scaled 1:400 3D Command Tent table + 6 brass tack sockets
    screenSplatter.ts     # 3-channel Blood/Mud/Powder overlay (35% clear center safe-zone)
    fogGovernor.ts        # DPR step-down + 3s hysteresis Powder-Fog Governor + Horizon Phantoms
    shaders/
      boneInstanced.glsl.ts
      decalHeightmap.glsl.ts
  audio/
    audioEngine.ts        # 4 un-stealable Player/UX + 12 World pre-allocated buses + sidechain duck
    voiceBank.ts          # Drop-in public/audio/barks/ loader with procedural synth fallback
  ui/
    styles.css            # Shared parchment/ink UI stylesheet (loaded in Slice 0)
    BootWarning.ts        # 17+ Warning + Brutality toggle + compileAsync() gate
    MainMenu.ts           # Diegetic Title Overlay (Continue / New + 2-step Burn / 1809 / Sandbox)
    SkirmishModal.ts      # Sandbox battle + finaleVariant + rank + modifiers picker
    PauseModal.ts         # Esc Pause, 1-page Keybind Strip, Settings, Return to Title
    AdminDrawerF9.ts      # Collapsible F9 live Balance editor + debug buttons
    PocketWatch.ts        # Diegetic 15s/12s ticking watch + 3 wax-slip choices
    PostBattleDispatch.ts # Battles 1–6 casualty & Fate Flag parchment dispatch
    TextbookCard.ts       # Battle 7 printable PNG 1-page Alt-History Textbook Card
  data/
    balance.ts            # Live BALANCE singleton + patchBalance()
    battles.ts            # 7 Battles + Marengo Interlude + 3 Finale configs
    marshals.ts           # 6 Core Besties + Berthier + Napoleon + Suchet/Soult/Oudinot + Relics
    dilemmas.ts           # All 7 TentDilemma definitions
tools/
  gen_assets.py           # Headless Blender bpy mesh, stdlib PNG palette & bone binaries generator
  gen_audio.py            # 100% Python stdlib (wave/struct/math) WAV & bugle synthesizer
  validate_assets.py      # 100% Python stdlib asset + binary CI gate
tests/
  boot.test.ts
  combat.test.ts
  sim.test.ts
  respawn.test.ts
  campaign.test.ts
  webgl_smoke.spec.ts     # Mandatory Playwright + SwiftShader WebGL2 smoke & stress gate
```

## 2. Strict Module Boundary Rules
- `src/sim/` and `src/data/` MUST import **zero** `three`, `window`, DOM, or `Math.random` (seeded PRNG only). Every sim invariant is headless-testable via `npx vitest run`.
- `src/render/` reads SoA typed arrays strictly **read-only** and routes every partial `InstancedBufferAttribute` upload through one unit-tested `markRange(attr, startSlot, slotCount)` helper.

## 3. Core Type Contracts (`src/data/balance.ts`, `InputContext` & `SkirmishConfig`)
```ts
export type InputContext = "MENU" | "TENT_DILEMMA" | "COMBAT" | "PAUSED";
export type SessionMode = "CAMPAIGN" | "SKIRMISH";
export type FinaleVariant = "WATERLOO" | "DOVER" | "SCHISM";

export interface SkirmishConfig {
  battleId: BattleId; // Any of 7 battles + "MARENGO"
  finaleVariant?: FinaleVariant;
  rank: "GRUNT" | "CAPTAIN" | "GENERAL" | "MARSHAL";
  brutality: "FULL" | "REDUCED";
  modifiers: BattleStartModifiers;
}

export interface BalanceConfig {
  player: {
    walkMps: number; sprintMps: number;
    staminaMax: number; staminaDrain: number; staminaRegen: number;
    adsSpeedMps: number;
  };
  weapons: {
    musketSpreadHipDeg: number; musketSpreadIronDeg: number; musketSpreadSyncDeg: number;
    musketDamageTorso: number; musketDamageHead: number; musketRangeCrispM: number;
    pistolReloadSec: number; pistolDamageTorso: number;
    pistolSpreadHipDeg: number; pistolSpreadIronDeg: number;
    cannonSplashM: number; cannonCoreM: number; cannonTelegraphSec: number;
    volleySyncWindowSec: number; volleyConeDeg: number;
  };
  reload:  { stageSec: [number, number, number, number]; sweetSpotTrimSec: number };
  melee:   { bayonetDmg: number; sabreDmg: number; reachM: number; parryWindowMs: number; parryBufferMs: number; hitStopMs: number; gallopMaxMult: number };
  horses:  { hp: number; gaitSpeeds: [number, number, number, number]; turnRadii: [number, number, number, number]; gallopFovBoostDeg: number };
  morale:  { lineStart: number; waveringAt: number; routAt: number; officerDownDip: number; eagleRadiusM: number; guardianRangeM: number };
  gore: {
    maxGibsPerTick: number; maxBurstsPerTick: number; maxDecalsPerTick: number;
    playerReserve: [number, number, number]; reducedMode: boolean;
    musketDismemberPct: number; pointBlankDismemberPct: number;
    bayonetDismemberPct: number; sabreDismemberPct: number; cannonDismemberPct: number;
  };
  smoke:   { decayRate: number; losBlockDensity: number };
  audio:   { maxWorldVoices: number; cannonDuckPct: number };
  fog:     { nearM: number; farM: number; governorLowFps: number; governorHighFps: number; lerpSec: number };
}
```

## 4. Cloudflare Pages Deployment (`https://napoleon.josefyang.com`)
- **Hosting:** Cloudflare Pages connected to Git (or `npx wrangler pages deploy dist --project-name napoleon`).
  - **Build command:** `npm run build` (strictly `tsc --noEmit && vite build` — NEVER invoke Blender or Python during `npm run build`).
  - **Build output directory:** `dist`
  - **Node version:** `20`
  - **Custom domain:** `napoleon.josefyang.com` (`vite.config.ts` uses `base: "/"`).
- **Pre-Baked Asset Commit Rule:** Commit generated `public/models/*` (`.glb`, `.bin`, `.json`, `palette.png`) and `public/audio/*` (`.wav`) to Git after local Windows Blender/Python generation; `tools/validate_assets.py` enforces every asset `< 5 MB`.
- **Edge Headers (`public/_headers`):** Included in starter kit; copied into `dist/_headers` by Vite to set exact MIME types for `.glb`/`.bin`/`.wav`, immutable caching on `/assets/*`, `must-revalidate` on `/` & `/index.html`, and baseline security headers.
- **Asset URLs:** Always load static assets via `${import.meta.env.BASE_URL}models/...` and `${import.meta.env.BASE_URL}audio/...` so local dev, `*.pages.dev` previews, and `https://napoleon.josefyang.com/` all resolve identically.
