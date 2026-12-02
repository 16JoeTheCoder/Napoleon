# 03 — 7-Battle + Marengo Interlude Campaign Spine, Win/Lose Rules & Pivot Tree

**Run Length:** Run #1 = **58–65 minutes** (7 tight 7–8 min battles + 3-min Marengo Desaix interlude + ~6 min timed tent confrontations). Run #2+ via **1809 Wagram Pivot Bookmark** = **25–30 minutes**.  
**Engine Integration:** Every battle generates a seeded `240m x 240m` active heightmap (`RG8` 16-bit texture + CPU grid) + `400m` horizon ring, feeding BOTH the live battlefield and the `1:400` 3D Planning Table with **6 clickable brass tack sockets (`TacticalNode[]`)**.  
**Shared Modular `bpy` Prop Kit (7 Props Total):** `stone_bridge`, `village_barn` (`INTACT`/`RUINED`), `sunken_road`, `frozen_pond`, `earthwork_redoubt` (`INTACT`/`RUINED`), `church_steeple`, `distant_pyramid` (4-tri horizon silhouette) + `wooden_fence`/`artillery_cart` (`INTACT`/`RUINED`).

---

## 1. Zero-Lag Environmental Destruction

- **2-State "Snap-Shatter" Breakable Props:** Wooden fences, artillery carts, sandbag redoubts, and `village_barn` roofs author **2 static `bpy` states** (`INTACT` and `RUINED`, identical ground footprint so AI pathing never breaks). Cannonball hits swap `INTACT -> RUINED` instantly, burst `8–12` chunks from the existing `Splinter` gib pool + 1 smoke puff, and stamp a scorch decal (`0.00ms` steady-state cost).
- **Fake Cratered Ground (Zero Heightmap Rebuilds):** Cannon impacts stamp dark-centered, shaded-rim crater decals from the existing `1,024`-slot `RG8` heightmap-snapped decal pool, launch `6–8` dirt/sand clods, and splash mud/sand onto the player's lens if `<12m`.

---

## 2. Win / Lose Triggers, Battle-Loss Flow & Marengo Interlude Protection

- **Standard Win Trigger (Battles 1–7):** Hold **`>=4/6` brass tacks continuously for `45s`** OR **rout `>=75%` of enemy squads**.
- **Standard Lose Trigger (Battles 1–7):** **`100%` of friendly squads rout** OR the **`12:00` battle timer expires** while holding `<3/6` brass tacks.
- **Battle-Loss Flow:**
  - **Battles 1–4 (Lodi, Pyramids, Austerlitz, Jena):** Instant **`[RETRY BATTLE]`** button.
  - **Battles 5–6 (Wagram & Leipzig):** Offers **`[RETRY BATTLE]`** OR **`[ACCEPT DEFEAT -> ADVANCE]`** (auto-locks historic-collapse flags: `lannesSurvived = false` on Wagram loss, `elsterBridgeHeld = false` on Leipzig loss).
  - **Battle 7 Finale Defeat:** Offers **`[RETRY BATTLE]`** OR **`[SEAL HISTORY]`**, routing straight to the *"Fall of the Eagle"* printable PNG Textbook Card (`TextbookCard.ts`).
- **Marengo (1800) Interlude Protection:**
  - **Defeat is disabled** during Marengo.
  - If the player dies, `PlayerPossessor` restricts body-hops strictly to soldiers within **`12m` of Desaix**.
  - The instant Desaix drops (`CANON_FALL`), grant **`15s` player invulnerability** and fade enemy fire while young Consul Bonaparte kneels beside him.

---

## 3. The Career Spine & Procedural Map Archetypes

| Mission | Rank & Unlock (`FormationNode` Owner) | Heightmap Topology, Palette & Weather | 6 Brass Tack Sockets (`TacticalNode[]`) | Signature Mud-Level Set-Piece |
| :--- | :--- | :--- | :--- | :--- |
| **1. Bridge of Lodi (1796)** *(Italy)* | **Private (`SquadSlot`)** | River crossing + twin embankments; Warm terracotta/ochre sun | Stone Bridge, North Mill, West Orchard, Sunken Lane, East Battery, Church Square | Charge into Austrian canister shot across the narrow stone bridge shoulder-to-shoulder with young **Lannes** and young **Bonaparte**. |
| **2. Battle of the Pyramids (1798)** *(Egypt)* | **Corporal -> Mud Promotion to Captain (`SquadNode`)** | Rolling dunes + mudbrick village + 4-tri horizon pyramids; Blazing golden sand & azure sky | Center Square, Mudbrick Village, Nile Bank, West Dune, Palm Oasis, Mamluk Ridge | Hold an **Infantry Square** against charging Mamluk cavalry — dark crimson blood soaking bright yellow sand. |
| **2.5. Marengo (1800)** *(3-Min Canon Interlude)* | **Captain (`SquadNode`)** *(Auto-skipped on 1809 Bookmark)* | Reuses Finale Farmhouse/Sunken-Road `RG8` heightmap (`120x120m` fog-wall crop, Italian dusk; zero new assets) | Sunken Ditch, Farmhouse Yard | **Desaix's Canon Death:** Desaix charges in to save your broken line, catches a musket ball mid-sentence; young Consul Bonaparte dismounts, drapes his grey coat over Desaix's face, and kneels shaking in the mud (*"Why am I not allowed to weep?"*). |
| **3. Austerlitz (1805)** | **Captain (`SquadNode`)** — 18 men, whistle `Z/X/C` | Central plateau + south ice basin; Dawn fog -> gold sun | Pratzen Crest, South Pond, North Barn, Sunken Lane, East Redoubt, Staging Ridge | March blind up Pratzen fog beside **Davout** & **Lannes**, and watch roundshot crack the frozen pond beneath routing Austrians. |
| **4. Jena–Auerstedt (1806)** | **Captain -> Battlefield General** | High cliff lip + bisected crossroads; Thick amber mist | Plateau Lip, West Barn, Church Square, Sunken Road, Ravine Bridge, Battery Hill | Hold a burning village beside **Davout** at 2-to-1 odds while watching **Bernadotte's** untouched column march away along the ridge. |
| **5. Wagram (1809)** | **Divisional General (`DivisionNode`)** — 3 squads, horse, spyglass, **3D Planning Table unlocks** + **1809 Pivot Bookmark** | Flat river plain + fortified ridge; Storm gray + rain | West Bridge, East Bridge, Mill Barn, Center Redoubt, Steeple Town, Flank Ridge | Rain + 100-gun Grand Battery shaking your skull. Spur your horse across a bouncing cannonball to save **Lannes** (taking a permanent Tent Scar) or lose him forever. |
| **6. Leipzig (1813) — PIVOT** | **Marshal (`WingNode`)** — 3 divisions, Napoleon's brutal table dispatches, mounted wing orders | 3-road bowl + single west bridge; Ash-choked dusk | Elster Bridge, North Redoubt, Town Steeple, South Barn, Sunken Lane, East Heights | Allied Saxons wheel and fire into your flank while a panicked sapper lights the **Elster Bridge** fuse with **your surviving 1796 Lodi trench-mates + Ney (or Oudinot)** trapped on the far bank. |
| **7. Modular Finale (1814–1815)** | **Marshal (`WingNode`)** — Full wing + Imperial Guard | Twin ridges + central sunken road / coastal cliff swap (Ledger-swapped lighting, uniforms & props) | 6 modular tacks remapped to Finale variant | **3 Wildly Distinct Endings** driven by the 3-Flag Fate Ledger + Insubordination count. |

---

## 4. Exact `CampaignState` Fate Ledger & Battle 7 Routing

```ts
export type MarshalStatus = "ACTIVE" | "SCARRED" | "KIA" | "DEFECTED";
export type FinaleVariant = "WATERLOO" | "DOVER" | "SCHISM";

export interface CampaignState {
  persistWrites: boolean;       // false in Sandbox Skirmish Mode (saveCampaign() no-op)
  missionIndex: number;
  rank: "GRUNT" | "CAPTAIN" | "GENERAL" | "MARSHAL";
  witnessedDesaix: boolean;     // Set at Marengo (1800) canon interlude
  coalitionBroken: boolean;     // Austerlitz/Jena: Shattered center + held >= 4/6 tacks
  lannesSurvived: boolean;      // Wagram: Held East Bridge without Lannes KIA
  elsterBridgeHeld: boolean;    // Leipzig: Slashed fuse & extracted >= 2 wings
  insubordinationCount: number; // Increments when defying Napoleon's brutal orders
  napoleonFavor: number;
  marshals: Record<CoreMarshalId, MarshalStatus>;
  trenchMatesAlive: [boolean, boolean, boolean];
  tentScars: string[];
  pivot1809Unlocked: boolean;   // Unlocks after Career #1 to jump straight to Wagram
}
```

### Deterministic Battle 7 Routing
1. **The Marshals' Schism (`SCHISM` — *Paris, 1814*):** `lannesSurvived && insubordinationCount >= 2` -> Brutal French Civil War alongside Lannes against **Davout's Old Guard**.
2. **Alt-History French Victory (`DOVER` — *Cliffs of Dover, 1814*):** `elsterBridgeHeld && (coalitionBroken || lannesSurvived)` (and `insubordinationCount < 2`) -> Crisp dawn fog, storm white chalk cliff redoubts from Channel flatboats with surviving besties and an intact Imperial Guard to break Britain forever.
3. **Historic Twilight (`WATERLOO` — *Waterloo, 1815*):** Fallback path -> Rain-soaked mud ridge & sunken road against Redcoats and Prussians — Ney's desperate charges, cold replacements (*Suchet/Soult/Oudinot*) sitting in dead friends' chairs.
