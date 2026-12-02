# 05 — Controls, Core Combat Numbers, AI/Gore Tables & `F9` Admin Drawer

All gameplay tuning lives in **`src/data/balance.ts`** as a live mutable `BALANCE` singleton patched via `patchBalance(partial)` so **`F9` Admin Drawer** edits apply on the very next `stepSim()` tick with zero page reload. Baseline Soldier HP = **`100`**.

---

## 1. Strict `InputContext` Router & Canonical Keybinds

Route all keyboard/mouse events through **`InputContext = "MENU" | "TENT_DILEMMA" | "COMBAT" | "PAUSED"`** so pressing `1/2/3` in Tent/Pre-Whistle Muster NEVER leaks a weapon swap on transition frames.

| Key | `COMBAT` Action | Notes |
| :--- | :--- | :--- |
| `WASD` | Move | Walk `4.2 m/s`, Backpedal `0.75x`, ADS/Reload `2.1 m/s` |
| `Shift` | Sprint / Horse Spur | Sprint `6.4 m/s` (`100` stamina, `-16/s` drain, `+20/s` regen after `0.8s`) |
| `Space` | Low-Wall Vault | Vaults obstacles `<=1.1m` (no bunny-hopping) |
| `1` | Equip Firearm | `LMB` Fire, `RMB` Iron Sights, `V` Quick Bayonet Thrust |
| `2` | Equip Melee (Sabre/Bayonet) | `LMB` Thrust/Slash, `RMB` `200ms` Snap-Parry |
| `3` or `F` | Equip Whistle / Spyglass / Baton | Acoustic spotlight (`3°` Eagle glint) |
| **`Z / X / C`** | **Brigade Orders (`Advance / Hold / Charge`)** | Works anytime (Captain+) or while aiming Spyglass |
| `R` | Reload / Active-RAM | Tap in `55%–75%` `RAM` sweet spot to trim `0.55s` |
| `E` | Context Interact (`<=2.5m`) | Mount/Dismount Horse (`0.65s`), Scavenge Musket (`1` round), Take Fallen Baton/Relic |
| `Tab` | Hold Paper Map & Brass Watch | Diegetic objective/tacks/morale check |
| `H` | `0.35s` Sleeve-Wipe | Clears blood/mud lens splatter; pauses reload (zero reset) |
| `Esc` | Pause & Settings Modal | Releases PointerLock, sets `InputContext = "PAUSED"` |
| `F9` | Dev Admin / Balance Drawer | Hidden from player HUD; pauses sim (`dt = 0`) |

*(In `InputContext = "TENT_DILEMMA"`, `1 / 2 / 3` exclusively selects the 3 tactile wax-slip choices.)*

---

## 2. Musket, Pistol, Ammo & Hitmarkers (`BALANCE.weapons` & `BALANCE.reload`)
- **Starting Ammo & Scavenging:** Musket starts with **`24` cartridges**; Officer Pistol starts with **`12`**. Mud-scavenged muskets grant **`1` chambered round (`0` reserve)**.
- **Musket 4-Stage Resumable Reload (`4.50s` total):**
  - `POUR`: `1.15s` | `RAM`: `1.65s` | `PRIME`: `1.05s` | `READY`: `0.65s`
  - Active-reload sweet spot during `RAM` (`55%–75%`) trims `0.55s` (`3.95s` total).
  - Interruptions (bayonet swap, sprint, dodge, `H` sleeve-wipe) preserve the last completed stage.
- **Volley Sync ("Fire on the Drum"):** `0.30s` window (`+/-0.15s` around Sergeant *"FEU!"*); grants `-35%` spread, `+15%` reload speed (`3.82s`), unified stereo crack, `-14` enemy squad morale, `+6` friendly morale.
- **Musket Spread (half-angle):** Hip `3.8°` | Iron Sights `1.1°` | Volley Sync `0.7°` (`+1.6°` while galloping).
- **Musket Ballistics:** `110` torso / `200` head / `65` limb; crisp 1-shot range `<45m`, linear falloff `45m–110m` (min `55` dmg); velocity `320 m/s`.
- **Officer Pistol:** `2.60s` reload (`1.50s` load + `1.10s` prime); `95` torso / `160` head; crisp `<18m` (falloff to `40m`); spread `2.4°` hip / `1.0°` iron.
- **AI Volley Cadence:** AI squads reload in **`6.5s`** with a **`0.25s` staggered musket ripple** across ranks; **`4.8°` base spread** tightening to **`3.2°` inside `30m`**.
- **Hitmarkers (No Static Crosshair):** **`110ms` crisp white tick** (`160ms` crimson on kill) paired with a **`28ms` un-ducked `420Hz -> 110Hz` thud** on the dedicated Player/UX audio bus.

---

## 3. Bayonet & Sabre Melee (`60Hz` `<8m` Micro-Sim — `BALANCE.melee`)
- **Bayonet Thrust:** `75` dmg (`105` vs staggered = 1-hit kill), reach `2.35m`, windup `0.18s`, active `0.10s`, recovery `0.38s`.
- **Sabre Slash:** `85` base dmg, reach `2.65m` (`3.00m` mounted), windup `0.20s`, active `0.14s`, recovery `0.36s`.
- **Snap-Parry & Hit-Stop:** `200ms` parry window + `60ms` pre-input buffer; staggers attacker `0.85s` (`1.4x` dmg taken) and **unhorses charging cavalry**. Entity-local hit-stop: `55ms` bayonet parry/kill, `40ms` mounted sabre cleave.
- **Gallop Momentum Multiplier:** `1.0 + clamp(dot(horseVel, swingDir) / 11.5, 0, 1) * 0.85` (max `1.85x` = `157` dmg cleave).

---

## 4. Horses, Artillery & Camera Trauma (`BALANCE.horses`)
- **Horse Survival & Mount:** Horse HP = **`180`** (on horse death, player takes a **`1.0s` unhorsed dirt-skid**). Mount/dismount radius **`2.5m`**, transition **`0.65s`**.
- **4 Kinematic Gaits:** `Idle: 0 m/s` (`110°/s` pivot) | `Trot: 4.2 m/s` (`R 3.2m`) | `Canter: 7.8 m/s` (`R 6.5m`) | `Gallop: 11.5 m/s` (`R 12.0m`).
- **Gallop FOV Tunnel:** `75°` base -> `+10°` (`85°` at full gallop, `lerp` `4.5/s`).
- **Cannonball:** `1.20s` whistle telegraph; lethal core `3.5m` (`220` dmg + multi-limb gibs), knockback splash `9.0m` (`45–100` dmg).
- **Camera Trauma (`shake = trauma^2`, decay `2.2/s`, cap `0.28m` / `2.4°`):** Musket `+0.22`, Parry/Hit `+0.35`, Cannon `+clamp(1 - dist / 42, 0, 1) * 0.95`.

---

## 5. Morale, AI & Dismemberment (`BALANCE.morale` & `BALANCE.gore`)
- **Starting Morale:** `100` Line | `115` Guard/Veterans | `85` Conscripts/Saxons.
- **Morale States & Flag Tilt:** `STEADY` (`55–100`, `0°`) | `WAVERING` (`25–54`, `35°`, `+25%` reload time) | `ROUTING` (`<25`, `70°`, flees rear).
- **Auras & Contagion:**
  - **Fallen Eagle (Held):** `18m` radius, `+12` morale/sec, `2.5x` enemy aggro.
  - **`"THE MARSHAL IS DEAD!"` Rumor Contagion:** `40m` radius, `-15` instant morale, ripples outward at `18m/s` until Aide-de-Camp hat-rally (`12s` window, `15s` with Masséna's Watch -> `+20` restore).
  - **`GUARDIAN_ASSIST`:** Triggers at player HP `<30%` within `35m` of a living Core Marshal (`+25%` intercept sprint).
- **Weapon Dismemberment Probabilities:**
  - Musket (`>8m`): `0%` sever (`15%` shako pop)
  - Point-Blank Musket (`<=8m`): `18%` head/arm sever
  - Heavy Bayonet: `10%` arm sever, `100%` arterial blood burst
  - Gallop Sabre (`>7m/s`): `55%` head/arm sever (`85%` vs infantry)
  - Cannonball / Canister: `90%` multi-limb sever (`1–3` `limbMask` bits; obeys `18/12/12` per-tick cap + `2/2/2` player-first reserve)
  - `Wounded_Clutch`: `12%` on lethal leg/torso hit **only if both arm bits are intact** (arm-loss -> instant `Fall`).
- **Screen Splatter:** `<3m` blood | `<12m` cannon mud | `35%` clear center sight-ring | `H` wipes in `0.35s` (pauses reload, zero reset).

---

## 6. `F9` Admin / Balance Drawer UX (`src/ui/AdminDrawerF9.ts`)
- **Toggle Flow:** Pressing `F9` cleanly exits PointerLock, pauses sim (`dt = 0`), and opens a collapsible Vanilla TS right-side drawer; pressing `F9` again or clicking canvas resumes PointerLock.
- **Collapsible Sections:** `Weapons & Reload`, `Player & Movement`, `Melee & Horses`, `Morale & AI`, `Gore & Smoke`, `Fog & Perf`, `Fate Ledger`.
- **Live Sliders:** Reload Speed (`0.5–2x`), Musket/Pistol Spread, Melee Hit-Stop (`ms`), Gallop Speed, Morale Shock Scale, Gore Multiplier, Smoke Density/Decay, Fog Governor FPS Target.
- **Footer Controls:** **`Copy Balance JSON`** (copies current `BALANCE` to clipboard) and **`Reset Defaults`**.
- **3 Instant Sandbox Debug Buttons:** `Spawn Canister Barrage`, `Trigger Marshal Fall`, `Skip to Pivot`.
