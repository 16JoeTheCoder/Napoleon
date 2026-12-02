# 01 — Master Vision, Entry Flow, Onboarding, Save/Load & Sandbox Mode

## 1. Core Game Fantasy
A **Polyfield-style low-poly 3D First-Person Napoleonic Battlefield FPS** where **100% of the battlefield is AI except the player** (zero multiplayer).
- **Career Arc:** Start in the mud as a ragged Revolutionary infantry Private at **Lodi (1796)**, fight shoulder-to-shoulder with young **Lannes**, **Murat**, **Davout**, **Ney**, **Masséna**, and **Bernadotte**, witness young Consul Bonaparte break down over **Desaix's** canon death at **Marengo (1800)**, climb rank-by-rank (**Grunt -> Captain -> General -> Marshal**) through mud promotions, take Napoleon's brutal orders over a physical `1:400` 3D Planning Table, and fracture history at **Leipzig (1813)** so France can actually win the Napoleonic Wars.
- **Dual Emotional Tone:** *"This is sick, I'm shredding Coalition lines"* (crisp hitmarkers, 55ms melee hit-stop, flying shakos, modular limb dismemberment, synchronized volleys) fused with *"war is fucked up"* (permanent red-stained mud/sand, pinned former bodies, haunting `Wounded_Clutch` poses, silent empty Marshal chairs).
- **Less UI, More Gameplay:** Zero static crosshairs (iron sights + crisp hitmarkers), zero floating nameplates, zero enemy health bars, zero minimaps. Read the field via regimental flag tilt (`0° / 35° / 70°`), drum cadence, spyglass acoustic spotlight (`3°` Eagle glint), 3-note bugle call-and-response, and hand-held creased paper map + brass pocket watch (`Tab`).

## 2. Entry Flow (Zero-Friction Cold Start)
1. **17+ Brutality Gate & Pre-Warm Shield (`BootWarning.ts`):**
   - Displays stark parchment warning: *`17+ — Graphic Low-Poly Battlefield Violence & Dismemberment`* + **`Brutality: Full / Reduced`** toggle.
   - Silently runs the **30-frame hardware tier probe** (`Low / Med / High`) and **`renderer.compileAsync()`** on `scale(0.001)` `frustumCulled = false` dummies of every battlefield pool with final shadow/fog flags locked.
   - The **"Enter Camp"** wax-seal button remains disabled until `compileAsync()` resolves; clicking it unlocks Web Audio `AudioContext` and pre-decodes all 16 voices.
2. **Diegetic Title Overlay (`MainMenu.ts` over Live 3D Command Tent Background):**
   Four clean parchment stamps:
   - **Continue Career** (Iron Ink save — disabled if no save exists)
   - **New Career (1796 Bridge of Lodi)** (triggers 2-step **"Burn Current Career?"** confirmation if an active save exists)
   - **1809 Pivot Bookmark** (jumps straight to Wagram -> Leipzig -> Finale; unlocked after Career #1)
   - **Sandbox Skirmish** (replay any battle immediately as-is)

## 3. Contextual 1-Time Micro-Whispers & `Esc` Pause Modal
- **Contextual 1-Time Micro-Whispers (`3.5s` fade, persisted in `seenHints[]`):** Never dump a tutorial wall. Show each whisper once at the exact moment it becomes relevant:
  1. First lens splatter -> `[H] Wipe Face`
  2. First volley drum beat -> `Fire on the Drum`
  3. Standing near fallen musket or Marshal baton (`<=2.5m`) -> `[E] Take`
  4. Exiting first Command Tent -> `[Tab] Map & Watch`
  5. First Captain promotion -> `[Z] Advance · [X] Hold · [C] Charge`
  - Keep `F9` Admin Drawer completely hidden from player HUD.
- **`Esc` Pause & Settings Modal (`PauseModal.ts`):**
  - Cleanly releases PointerLock and sets `InputContext = "PAUSED"`.
  - Contains: **Resume** (re-locks pointer), compact **1-Page Keybind Strip**, **Settings** (`Mouse Sensitivity`, `Master Volume`, `Brutality: Full/Reduced`, `Extended Watch 25s`, `Quality Tier: Low/Med/High`), and **Return to Title**.

## 4. Post-Battle Dispatch, Printable Textbook Card & Versioned Save/Load
- **Post-Battle Field Dispatch (`PostBattleDispatch.ts`, Battles 1–6):** 1-screen parchment casualty ledger (Casualties, Marshal Status, Fate Flags, Next Mission wax seal).
- **Printable 1-Page Alt-History Textbook Card (`TextbookCard.ts`, Battle 7 Finale):** Renders a clean illustrated newspaper/textbook summary page onto an offscreen `<canvas>` and provides a **Download PNG** button (`canvas.toDataURL("image/png")`).
- **Versioned `localStorage` (`napoleon_fps_save_v1`):**
  - Schema: `{ schemaVersion: 1, battleIdx, rank, fateLedger, marshals, veterans, pivot1809Unlocked, seenHints, settings }`.
  - Wrap all `localStorage.getItem/setItem` calls in `try/catch` with graceful in-memory fallback if storage is blocked or quota-exceeded.

## 5. Sandbox / Skirmish Mode (`SkirmishModal.ts`)
- Players can launch **any of the 7 battles + Marengo Interlude + all 3 Battle 7 Finale variants** (`finaleVariant?: "WATERLOO" | "DOVER" | "SCHISM"`) directly from the Title Menu.
- Configurable before drop-in:
  - **Starting Rank:** `GRUNT | CAPTAIN | GENERAL | MARSHAL`
  - **Brutality:** `FULL | REDUCED`
  - **Optional Modifiers:** Extra squads, artillery salvos, starting morale, weather/ammo preset.
- Runs on an ephemeral `CampaignState` with `persistWrites = false` (`saveCampaign()` is a strict no-op) so Sandbox never overwrites active Career progress.
