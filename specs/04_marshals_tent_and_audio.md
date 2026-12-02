# 04 — Marshal Cast Bible, Balanced Relics, All 7 Timed Dilemmas & Audio Spec

**Design Pillar:** Low-poly faces cannot cry — **posture, silence, habit subtraction, physical relics, and raw 5-word lines** make deaths devastating. All 9 Marshals + Desaix + Napoleon share **1 base low-poly rig** with swapped headgear, coat trim, and props.

---

## 1. Zero-Cringe Audio/Voice Strategy

1. **No Full-Sentence TTS:** Pair **crisp parchment-ink subtitles (5–12 words max)** with **1-second non-verbal signature audio stingers** for every Core Marshal. When a Marshal dies, **mute their signature stinger forever**.
2. **Drop-In `voiceBank.ts` for Your Real Voice Cameos:** Build `src/audio/voiceBank.ts` from Day 1 with procedural horn/synth placeholders (synthesized by 100% stdlib `tools/gen_audio.py`) for unnamed officer/grunt barks (`"FEU!"`, `"EN AVANT!"`, `"CHARGEZ!"`, `"HOLD THE LINE!"`, `"THE MARSHAL IS DOWN!"`). Drop your own `.wav` clips into `public/audio/barks/` later with zero code changes.

---

## 2. Canon Emotional Anchor: General Louis Desaix (Marengo, 1800)

- **Always Happens (Unpreventable):** 3-minute playable interlude between **Pyramids (1798)** and **Austerlitz (1805)** reusing the Finale Farmhouse/Sunken-Road `RG8` heightmap (`120x120m` fog-wall crop, zero new assets).
- **`MarengoFSM`:** `HOLD_DITCH (45s)` -> `DESAIX_RELIEF` (spawns 25m behind you, invulnerable during charge) -> `CANON_FALL` (at `t = 90s`, a deterministic volley drops Desaix 6m ahead; outer combat throttles down; **player receives `15s` invulnerability**). Defeat is disabled and respawns stay within `12m` of Desaix.
- **Low-Poly Grief Choreography (Zero Locked Camera):** Young, skinny Consul Bonaparte dismounts, **drapes his own plain grey coat over Desaix's face, and sinks to his knees in the mud — shoulders shaking in dead silence while distant drums thud**, whispering *"Why am I not allowed to weep?"* Player keeps full FPS movement/look. Sets `witnessedDesaix = true` (auto-skipped on `1809 Pivot Bookmark` replays).

---

## 3. The 6 Core Besties + Berthier + Napoleon (with Balanced Relic Stats)

| Character | Low-Poly Silhouette Swap | Signature Audio Cue (Muted Forever on Death) | 3D Command Tent Habit | Relic Weapon (Take on Death via `[E]`) | Raw 5–6 Word Final Line |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Jean Lannes** *(The Heart)* | Dusty plain bicorne, torn cuff, crimson sash | Baton-tap + warm low brass horn | Slaps your wooden block beside his on the hardest tack | **Lannes's Notched Sabre** (`+15ms` parry window, `+20%` sever) | *"Stay up, kid. Don't let him waste us."* |
| **Michel Ney** *(The Red Lion)* | Bright ginger hair, soot-blackened bicorne | Hoarse 4-note officer whistle + sabre *SHING* | Paces and shoves his piece straight forward | **Ney's Scorched Carbine** (`0.82x` multiplier across all 4 reload stages: `4.50s -> 3.69s`, hard floor `2.40s`) | *"Tell the Old Guard... forward."* |
| **Louis-Nicolas Davout** *(Iron Marshal)* | Round brass spectacles, buttoned dark-blue coat | Rigid 3-beat iron snare-drum cadence | Squares every block precisely; glares at Bernadotte | **Davout's Brass Spyglass** (`1.4x` zoom, half sway, mouse sensitivity scaled by `1 / 1.4` while zoomed, wider Eagle glint) | *"Hold the ridge. Count the guns."* |
| **Joachim Murat** *(Cavalry King)* | Massive white ostrich plume, gold dolman | Jangling silver spurs + frantic cavalry bugle | Physically slams his cavalry dead-center | **Murat's Ornate Flintlock Pistol** (`2x` gallop accuracy) | *"My plume... don't let them take it."* |
| **André Masséna** *(Old Fox)* | Slouched hat, heavy cloak, scarred cheek band | Heavy boot-stomp + flintlock hammer cock | Calmly nudges reserves to cover your flank | **Masséna's Iron Pocket Watch** (`+3s` Aide-de-Camp Rally Clutch window `12s -> 15s` + `+3s` on timed Tent dilemmas) | *"Still standing... good enough."* |
| **Jean-Baptiste Bernadotte** *(The Viper)* | Immaculate pale sash, un-mudded cuffs | Sharp parchment snap + metallic cuff-clink | Subtly slides his block rearward when you look away | *(Defects at Jena/Leipzig — rival boss!)* | *(If struck down at Leipzig):* *"I chose to live. Did you?"* |
| **Louis-Alexandre Berthier** *(Chief of Staff)* | Quill behind ear, leather dispatch satchel | Rapid quill-scratching on parchment | Anchors the wax seal & dispatches | *(If scarred, paper map smudge degrades ETA)* | — |
| **Napoleon Bonaparte** *(Consul -> Emperor)* | Sideways black bicorne, plain grey greatcoat | Dead silence + 1 deep Imperial Guard bass-drum thump | Slams impossible dispatches onto the wood | *(Issues Baton at Battle 6; rides beside you on History Breaks)* | — |

---

## 4. The 3 Cold Replacements (Zero Obscure Filler — All Lack `GUARDIAN_ASSIST`)

When a Core Bestie dies (or Bernadotte defects), their **black-ribboned baton** stays permanently on their empty spot at the table, and one of **3 instant-read archetypes** steps into their vacated `WingSlot` (flat single snare-tap cue, zero warmth):

1. **Louis-Gabriel Suchet *(The Cold Surgeon / Undefeated Perfectionist)*** — Spotless coat, zero jokes; calls your dead friends *"expenditure."* Quirk: Zero disobedience, `+15%` squad reload/cohesion, `+20%` starting ammo — never breaks line to rescue you.
2. **Nicolas Soult *(The Vulture / Ambitious Schemer)*** — Hoards cannons and eyes the throne; stands half a step back calling you *"Marshal."* Quirk: `+1` artillery salvo + wider recon, refuses `REARGUARD_HOLD`, docks `napoleonFavor` if your flank slips.
3. **Nicolas Oudinot *(The 34-Scar Fatalist / Walking Scar)*** — Bandaged head-to-toe; marches straight into canister without blinking. Quirk: Takes **2 Scars before KIA** and **never routs** — relentless frontal grinder, zero flanking finesse.

---

## 5. Interactive Timed 3D Command Tent & Pre-Whistle Muster (All 7 Battles)

Every battle opens with a live timed pressure cooker (`InputContext = "TENT_DILEMMA"` so `1/2/3` NEVER leaks a weapon swap):
- **Early Battles (1–4):** Runs in the mud / tent flap during **Pre-Whistle Muster**.
- **Late Battles (5–7):** Runs over the `1:400` **3D Planning Table** while shells shake tent dust.
- **Diegetic UI (`PocketWatch.ts`):** 3 tactile table props / wax slips (`1/2/3`). The countdown starts **after** the 2-line bark finishes (plus `Settings -> Extended Watch (25s)` toggle and `+3s` if carrying Masséna's Watch), while Run #2+ veterans can **interrupt on Second 1**. Letting the clock hit `0s` triggers an active **`timeoutFallback`** consequence.

### Complete 7-Battle Dilemma Roster
1. **Lodi (1796 — Young Lannes, `15s`):** *"Austrian grapeshot owns this span! Sprint first with me, hide behind grenadiers, or haul that cannon up?"*
   - `[1: SPRINT WITH LANNES]` (Front row, instant Lannes bond + Volley-Sync buff) | `[2: LET GRENADIERS SOAK]` (Safer spawn, Lannes despises you) | `[3: HAUL CANNON]` (Delayed push, `+1` bridge gun) | **0s:** Lannes shoves you to the front anyway, zero morale bonus.
2. **Pyramids (1798 — Square Commander, `15s`):** *"Mamluks on four sides! Double-load, lock bayonets, or shield the guns?"*
   - `[1: DOUBLE-LOAD]` (Lethal first volley, slower reload) | `[2: BAYONET WALL]` (Unbreakable anti-horse brace) | `[3: SHIELD GUNS]` (`+2` canister blasts, thinner line) | **0s:** Square locks late — Mamluks carve 4 men at spawn.
3. **Austerlitz (1805 — Pratzen Mist, Davout & Lannes, `12s`):** *"The mist hides the whole plateau! Push blind into the heights, wait for the sun, or wheel guns on the ice?"*
   - `[1: CHARGE MIST]` (`+15` morale, thick Pratzen fog) | `[2: WAIT FOR SUN]` (Clear sight + artillery support) | `[3: AIM AT ICE]` (`+2` pond guns) | **0s:** Forced blind charge (`-10` morale).
4. **Jena–Auerstedt (1806 — Davout, `15s`):** *"Bernadotte ignores my couriers. Hold the village alone or retreat?"*
   - `[1: HOLD]` (`+Morale`, surrounded) | `[2: RETREAT]` (`+20` men, Davout's contempt) | `[3: STEAL GUNS]` (`+2` cannons, half-ammo) | **0s:** Davout snaps *"Another coward"* and confiscates reserve cartridges.
5. **Wagram (1809 — Napoleon vs. Lannes, `15s`):** *"Point the Grand Battery — Austrian center or Lannes's ditch. NOW!"*
   - `[1: CENTER]` (Obey; Lannes exposed) | `[2: DITCH]` (Defy; saves Lannes, lose Guard escort) | `[3: SPLIT]` (Weak barrage everywhere) | **0s:** Napoleon slams his cane — forces `[CENTER]` and strips rallying aura.
6. **Leipzig (1813 — Napoleon & Murat, `15s`):** *"The Saxons waver. Who watches the mined Elster Bridge?"*
   - `[1: ME]` (Start at the fuse beside your 1796 Lodi trench-mates & Ney/Oudinot) | `[2: MURAT]` (Abandons it to charge — bridge blows early) | `[3: DISARM SAXONS]` (Instant brawl at spawn, no mid-battle betrayal) | **0s:** Napoleon dumps you on the doomed rearguard with zero cavalry.
7. **Battle 7 Finale (Dover / Paris Schism / Waterloo, `12s`):** *"One last throw of the dice, Marshal — how do we spend the Guard?"*
   - `[1: BURN RESERVE]` (`+2` squads at spawn) | `[2: HOLD CREST]` (`+20` morale) | `[3: LEAD SPEARHEAD]` (Mounted Guard escort) | **0s:** Forced `[HOLD CREST]` (`-15` morale).
