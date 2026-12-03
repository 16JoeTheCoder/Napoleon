// Game bootstrap: renderer + assets + terrain + instanced batches (soldiers, horses,
// 6 gib pools, blood bursts, RG8 decals, breakable props, smoke puffs) + screen splatter +
// 16-voice partitioned AudioEngine + viewmodel + HUD + Esc pause, all driven by pure `Sim`.
import * as THREE from "three";
import { GameRenderer, type Tier } from "./render/renderer";
import { loadAssets, type Assets } from "./render/assets";
import { applyEnv, ENV, ENV_DEFAULT } from "./render/env";
import { SoldierInstanced } from "./render/soldierInstanced";
import { HorseInstanced } from "./render/horseInstanced";
import { GibPools, BloodBursts } from "./render/gibPools";
import { BreakablePropsBatch, DecalBatch, SmokePool } from "./render/decalTerrain";
import { ScreenSplatter } from "./render/screenSplatter";
import { TerrainMesh } from "./render/terrainMesh";
import { PlayerViewmodel, IDLE_VM, type VmInput } from "./render/playerViewmodel";
import { Hud } from "./ui/hud";
import { PauseModal } from "./ui/PauseModal";
import { PocketWatchUI } from "./ui/PocketWatch";
import { PostBattleDispatch } from "./ui/PostBattleDispatch";
import { AdminDrawerF9 } from "./ui/AdminDrawerF9";
import { PlanningTable3D, type TacticalTack } from "./render/planningTable";
import { TentDilemmaFSM } from "./sim/dilemmaFSM";
import { defaultMarshalStatuses } from "./data/marshals";
import { InputRouter } from "./input/inputContext";
import { AudioEngine } from "./audio/audioEngine";
import { BALANCE } from "./data/balance";
import { Sim, type FrameInput } from "./sim/stepSim";
import { PROP_KIND } from "./sim/props";
import { stageProgress } from "./sim/weapons";
import { ANIM, ORDER, SLOT, type Action } from "./sim/types";

export interface GameHandle {
  gr: GameRenderer;
  sim: Sim;
  assets: Assets;
  router: InputRouter;
  hud: Hud;
  pause: PauseModal;
  admin: AdminDrawerF9;
  watch: PocketWatchUI;
  dispatch: PostBattleDispatch;
  table: PlanningTable3D;
  dilemma: TentDilemmaFSM;
  vm: PlayerViewmodel;
  audio: AudioEngine;
  gibs: GibPools;
  decals: DecalBatch;
  smoke: SmokePool;
  splatter: ScreenSplatter;
  dispose(): void;
}

/** Windup / active / recovery seconds per melee phase, for the viewmodel's normalised pose. */
const MELEE_PHASE_SEC = [1, 0.18, 0.1, 0.38];

/* ------------------------------------------------------------------ *
 * Bridge of Lodi frontline skirmish (FormationTree + Breakable Props)
 * ------------------------------------------------------------------ */

export function spawnSkirmish(sim: Sim): void {
  const w = sim.world;
  const hf = sim.hf;
  const fm = sim.formations;
  fm.clear();
  sim.props.clear();

  // French Wing -> Division -> 2 Squads (24 men each)
  const frWing = fm.addNode("WING", 0, -1, { x: 0, z: -24, yaw: 0, order: ORDER.ADVANCE });
  const frDiv = fm.addNode("DIVISION", 0, frWing.id, { x: 0, z: -24, yaw: 0, order: ORDER.ADVANCE });
  const frSqL = fm.addNode("SQUAD", 0, frDiv.id, { x: -10, z: -23, yaw: 0, files: 8, order: ORDER.ADVANCE, volleyCd: 3.0 });
  const frSqR = fm.addNode("SQUAD", 0, frDiv.id, { x: 10, z: -23, yaw: 0, files: 8, order: ORDER.ADVANCE, volleyCd: 4.1 });

  const frSquads = [frSqL, frSqR];
  const slotPos = { x: 0, z: 0 };
  for (let s = 0; s < frSquads.length; s++) {
    const sq = frSquads[s];
    for (let k = 0; k < 24; k++) {
      const i = w.allocSoldier();
      if (i < 0) return;
      fm.slotWorldPos(sq, k, slotPos);
      w.sFaction[i] = 0;
      fm.assignSoldier(w, i, sq.id, k);
      w.sPosX[i] = slotPos.x;
      w.sPosZ[i] = slotPos.z;
      w.sPosY[i] = hf.heightAt(slotPos.x, slotPos.z);
      w.sYaw[i] = 0;
      w.sAnim[i] = ANIM.IDLE;
      w.sMorale[i] = BALANCE.morale.lineStart;
      w.sChambered[i] = 1;
      w.sReserve[i] = 24;
    }
  }

  // Eagle bearer + Marshal Lannes (CoreMarshalId 0) on the French front rank
  const eagle = w.allocSoldier();
  if (eagle >= 0) {
    w.sFaction[eagle] = 2;
    w.sEagle[eagle] = 1;
    w.sMarshal[eagle] = 0; // Jean Lannes
    fm.assignSoldier(w, eagle, frSqL.id, 0);
    w.sPosX[eagle] = -5;
    w.sPosZ[eagle] = -21;
    w.sPosY[eagle] = hf.heightAt(-5, -21);
    w.sYaw[eagle] = 0;
    w.sMorale[eagle] = BALANCE.morale.guardStart;
    w.sChambered[eagle] = 1;
  }

  // Austrian Wing -> Division -> 2 Squads (24 men each) across the bridge
  const auWing = fm.addNode("WING", 1, -1, { x: 0, z: 26, yaw: Math.PI, order: ORDER.HOLD });
  const auDiv = fm.addNode("DIVISION", 1, auWing.id, { x: 0, z: 26, yaw: Math.PI, order: ORDER.HOLD });
  const auSqL = fm.addNode("SQUAD", 1, auDiv.id, { x: -10, z: 27, yaw: Math.PI, files: 8, order: ORDER.HOLD, volleyCd: 4.2 });
  const auSqR = fm.addNode("SQUAD", 1, auDiv.id, { x: 10, z: 27, yaw: Math.PI, files: 8, order: ORDER.HOLD, volleyCd: 5.5 });

  const auSquads = [auSqL, auSqR];
  for (let s = 0; s < auSquads.length; s++) {
    const sq = auSquads[s];
    for (let k = 0; k < 24; k++) {
      const i = w.allocSoldier();
      if (i < 0) return;
      fm.slotWorldPos(sq, k, slotPos);
      w.sFaction[i] = 1;
      fm.assignSoldier(w, i, sq.id, k);
      w.sPosX[i] = slotPos.x;
      w.sPosZ[i] = slotPos.z;
      w.sPosY[i] = hf.heightAt(slotPos.x, slotPos.z);
      w.sYaw[i] = Math.PI;
      w.sAnim[i] = ANIM.IDLE;
      w.sMorale[i] = BALANCE.morale.lineStart;
      w.sChambered[i] = 1;
      w.sReserve[i] = 24;
    }
  }

  // 2-State Snap-Shatter breakable props along the embankments
  const propSpots: Array<[number, number, number, number]> = [
    [PROP_KIND.WOODEN_FENCE, -14, -14, 0.1],
    [PROP_KIND.WOODEN_FENCE, -8, -14, 0],
    [PROP_KIND.WOODEN_FENCE, 9, -14, -0.1],
    [PROP_KIND.WOODEN_FENCE, 15, -14, 0.05],
    [PROP_KIND.ARTILLERY_CART, -16, -24, 0.5],
    [PROP_KIND.ARTILLERY_CART, 17, 24, -0.6],
    [PROP_KIND.EARTHWORK_REDOUBT, -12, 22, Math.PI],
    [PROP_KIND.EARTHWORK_REDOUBT, 12, 22, Math.PI],
    [PROP_KIND.VILLAGE_BARN, -26, 20, 0.3],
    [PROP_KIND.VILLAGE_BARN, 28, -22, -0.2],
  ];
  for (const [kind, px, pz, yaw] of propSpots) {
    sim.props.add(kind as 0 | 1 | 2 | 3, px, hf.heightAt(px, pz), pz, yaw);
  }

  // six horses on the French flank: mountable with `E` inside 2.5m
  for (let h = 0; h < 6; h++) {
    const i = w.allocHorse();
    if (i < 0) break;
    const x = 14 + (h % 3) * 2.6;
    const z = -18 - Math.floor(h / 3) * 3;
    w.hPosX[i] = x;
    w.hPosZ[i] = z;
    w.hPosY[i] = hf.heightAt(x, z);
    w.hYaw[i] = 0.1 * (h - 2.5);
    w.hHp[i] = BALANCE.horses.hp;
  }

  const p = sim.player;
  p.x = 0;
  p.z = -20.4;
  p.y = hf.heightAt(0, -20.4);
  p.yaw = 0;
  p.pitch = 0;
  w.sPosX[p.slot] = p.x;
  w.sPosY[p.slot] = p.y;
  w.sPosZ[p.slot] = p.z;
  w.sYaw[p.slot] = 0;
  w.sSquad[p.slot] = frSqL.id;
  w.sRankIdx[p.slot] = 4;
}

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

const ACTIONS: Action[] = [];

export async function startGame(canvas: HTMLCanvasElement): Promise<GameHandle> {
  const gr = new GameRenderer(canvas);
  applyEnv(ENV_DEFAULT);
  gr.scene.background = new THREE.Color(ENV_DEFAULT.sky);
  gr.setTier("MED");

  const assets = await loadAssets();

  const sim = new Sim({ seed: 0x10d1, battleId: "LODI", officer: true });
  spawnSkirmish(sim);
  sim.attachFrustum((x, z) => gr.inFrustum(x, z));

  const terrain = new TerrainMesh(sim.hf);
  const soldiers = new SoldierInstanced(assets.soldier, assets.palette);
  const horses = new HorseInstanced(assets.horse, assets.palette);
  const gibs = new GibPools(assets.gibs, assets.palette);
  const bursts = new BloodBursts();
  const decals = new DecalBatch(sim.hf);
  const propBatch = new BreakablePropsBatch(sim.props, assets.props, assets.palette);
  const smokePool = new SmokePool();
  const splatter = new ScreenSplatter(document.getElementById("splatter") as HTMLCanvasElement | null);
  const audio = new AudioEngine();
  const table = new PlanningTable3D();
  const dilemma = new TentDilemmaFSM();
  const defaultTacks: TacticalTack[] = [
    { id: 0, name: "Stone Bridge", worldX: 0, worldZ: 0, owner: "CONTESTED" },
    { id: 1, name: "North Mill", worldX: -28, worldZ: 34, owner: "ENEMY" },
    { id: 2, name: "West Orchard", worldX: -36, worldZ: -20, owner: "FRENCH" },
    { id: 3, name: "Sunken Lane", worldX: 28, worldZ: -16, owner: "FRENCH" },
    { id: 4, name: "East Battery", worldX: 34, worldZ: 28, owner: "ENEMY" },
    { id: 5, name: "Church Square", worldX: 0, worldZ: 52, owner: "ENEMY" },
  ];
  table.syncFromBattle(sim.hf, defaultTacks, defaultMarshalStatuses(), false);

  gr.scene.add(terrain.mesh, propBatch.mesh, decals.mesh, soldiers.mesh, horses.mesh, gibs.group, bursts.mesh, smokePool.mesh, table.root);

  const vm = new PlayerViewmodel(assets.palette);
  gr.camera.rotation.order = "YXZ";
  gr.camera.add(vm.root);
  gr.scene.add(gr.camera);

  const applyTierCaps = (t: Tier): void => {
    gr.setTier(t);
    gibs.setCap(gr.caps.gibs);
    decals.setCap(gr.caps.decals);
    smokePool.setCap(gr.caps.smoke);
  };
  applyTierCaps("MED");

  gr.registerReupload(() => {
    soldiers.reupload();
    horses.reupload();
    terrain.reupload();
    gibs.reupload();
    bursts.reupload();
    decals.reupload();
    propBatch.reupload();
    smokePool.reupload();
    vm.reupload();
  });

  const uiRoot = document.getElementById("ui-root") as HTMLElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;
  const hud = new Hud(hudRoot);
  const router = new InputRouter(canvas);

  const startOverlay = document.createElement("div");
  startOverlay.id = "start-overlay";
  startOverlay.className = "screen";
  startOverlay.innerHTML = `
    <div class="parchment" style="width:min(540px,92vw);text-align:center">
      <p style="font-size:46px;font-family:var(--font-display);color:var(--crimson);margin:0;line-height:1">17+</p>
      <h1>Bridge of Lodi &middot; 1796</h1>
      <p class="muted">Graphic low-poly battlefield violence &amp; dismemberment.</p>
      <hr class="rule" />
      <p>The iron sights are your only crosshair. <b>R</b> reloads in four stages &mdash; tap
      <b>R</b> again mid-<b>RAM</b> to ram it home 0.55s faster. <b>2</b> draws the sabre,
      <b>RMB</b> snap-parries. <b>E</b> mounts a horse. <b>H</b> wipes your face.</p>
      <button class="wax-btn enter">Enter the Field</button>
    </div>`;
  uiRoot.appendChild(startOverlay);

  let started = false;
  let enemyGunCd = 7;
  let lastLookDX = 0;
  let lastLookDY = 0;
  let recoilVis = 0;
  let last = performance.now();

  const frame: FrameInput = {
    move: { fwd: 0, side: 0, sprint: false, ads: false, vault: false, lookDX: 0, lookDY: 0, sens: BALANCE.player.mouseSens, busy: false },
    actions: ACTIONS,
    actionCount: 0,
    lmbPress: false,
    rmbPress: false,
    lmbHeld: false,
    rmbHeld: false,
  };

  const pause = new PauseModal(uiRoot, {
    onResume: () => enterCombat(),
    onReturnToTitle: () => {
      pause.close();
      admin.close();
      watch.close();
      dispatch.close();
      table.setVisible(false);
      started = false;
      router.setContext("MENU");
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      startOverlay.classList.remove("hidden");
    },
    onTier: (t: Tier) => applyTierCaps(t),
  });
  pause.setTier("MED");

  const watch = new PocketWatchUI(uiRoot, {
    onPick: (k) => {
      dilemma.choose(k, router.context);
      watch.sync(dilemma);
    },
    onLaunch: (res) => {
      dilemma.stampWaxSeal();
      table.triggerWaxSeal();
      sim.applyDilemmaEffect(res.effect);
      watch.close();
      table.setVisible(false);
      enterCombat();
    },
  });

  const dispatch = new PostBattleDispatch(uiRoot, {
    onNextMission: () => {
      dispatch.close();
      enterCombat();
    },
    onRetry: () => {
      dispatch.close();
      enterCombat();
    },
    onAcceptDefeat: () => {
      dispatch.close();
      enterCombat();
    },
    onSealHistory: () => {
      dispatch.close();
      router.setContext("MENU");
      startOverlay.classList.remove("hidden");
    },
    onReturnToTitle: () => {
      dispatch.close();
      started = false;
      router.setContext("MENU");
      startOverlay.classList.remove("hidden");
    },
  });

  let preAdminContext: "COMBAT" | "TENT_DILEMMA" | "MENU" = "COMBAT";
  const admin = new AdminDrawerF9(uiRoot, {
    onClose: () => toggleAdmin(false),
    onSpawnCanister: () => sim.spawnCanisterBarrage(4),
    onTriggerMarshalFall: () => sim.triggerMarshalFall(0),
    onSkipToPivot: () => {
      toggleAdmin(false);
      startDilemma("WAGRAM");
    },
  });

  function toggleAdmin(force?: boolean): void {
    const next = force !== undefined ? force : !admin.isOpen;
    if (next) {
      if (router.context === "COMBAT" || router.context === "TENT_DILEMMA" || router.context === "MENU") {
        preAdminContext = router.context;
      }
      pause.close();
      router.setContext("PAUSED");
      router.flush();
      sim.paused = true;
      admin.open();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    } else {
      admin.close();
      if (preAdminContext === "COMBAT" && started) {
        enterCombat();
      } else {
        router.setContext(preAdminContext);
      }
    }
  }

  function startDilemma(battleId: "LODI" | "PYRAMIDS" | "AUSTERLITZ" | "JENA" | "WAGRAM" | "LEIPZIG" | "FINALE"): void {
    if (!dilemma.start(battleId, { hasMassenaWatch: sim.hasMassenaWatch, extendedWatch: BALANCE.input.extendedWatch })) {
      enterCombat();
      return;
    }
    started = true;
    startOverlay.classList.add("hidden");
    pause.close();
    admin.close();
    dispatch.close();
    audio.unlock();
    router.setContext("TENT_DILEMMA");
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    table.syncFromBattle(sim.hf, defaultTacks, defaultMarshalStatuses(), dilemma.def?.stage === "TABLE");
    table.setVisible(true);
    watch.open(dilemma);
  }

  function enterCombat(): void {
    started = true;
    startOverlay.classList.add("hidden");
    watch.close();
    table.setVisible(false);
    admin.close();
    pause.close();
    audio.unlock();
    audio.setMasterVolume(BALANCE.audio.masterVolume);
    router.setContext("COMBAT");
    void canvas.requestPointerLock();
  }

  function pauseGame(): void {
    if (!started || router.context !== "COMBAT") return;
    if (admin.isOpen) return;
    router.setContext("PAUSED");
    router.flush();
    sim.paused = true;
    sim.mapHeld = false;
    hud.clear();
    audio.suspend();
    pause.open();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  startOverlay.querySelector(".enter")?.addEventListener("click", () => startDilemma("LODI"));

  canvas.addEventListener("click", (e) => {
    if (admin.isOpen) {
      toggleAdmin(false);
      return;
    }
    if (router.context === "TENT_DILEMMA" && table.root.visible) {
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ndcY = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
      const hit = table.pickTack(ndcX, ndcY, gr.camera);
      if (hit >= 0) table.selectTack(hit);
    }
  });

  document.addEventListener("pointerlockchange", () => {
    router.flush();
    if (document.pointerLockElement !== canvas) {
      if (router.context === "COMBAT") pauseGame();
    } else if (pause.isOpen) {
      pause.close();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      router.flush();
      pauseGame();
    }
  });

  const vmInput: VmInput = { ...IDLE_VM };

  function drainEvents(dt: number): void {
    const ev = sim.events;
    hud.consume(ev);
    gibs.consume(ev);
    bursts.consume(ev);
    decals.consume(ev);
    smokePool.consume(ev);
    splatter.consume(ev);
    audio.consume(ev, dt, sim.player.x, sim.player.z, sim.player.yaw);
  }

  function tick(now: number): void {
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05));
    last = now;

    const combat = started && router.context === "COMBAT";
    const inTent = router.context === "TENT_DILEMMA";
    if (combat) {
      const [dx, dy] = router.consumeMouse();
      lastLookDX = dx;
      lastLookDY = dy;
      const rfx = sim.relicEffects();
      const zoomSensScale = sim.spyglassOut ? rfx.spyglassSensScale : 1;

      frame.move.lookDX = dx;
      frame.move.lookDY = dy;
      frame.move.sens = BALANCE.player.mouseSens * zoomSensScale;
      frame.move.fwd = (router.isHeld("MOVE_FWD") ? 1 : 0) - (router.isHeld("MOVE_BACK") ? 1 : 0);
      frame.move.side = (router.isHeld("MOVE_RIGHT") ? 1 : 0) - (router.isHeld("MOVE_LEFT") ? 1 : 0);
      frame.move.sprint = router.isHeld("SPRINT");
      frame.move.ads = router.rmb && sim.player.activeSlot === SLOT.FIREARM;
      frame.move.busy = sim.player.wipeT > 0;
      frame.move.vault = false;
      frame.lmbPress = router.consumeLmbPress();
      frame.rmbPress = router.consumeRmbPress();
      frame.lmbHeld = router.lmb;
      frame.rmbHeld = router.rmb;
      frame.actionCount = router.drain(ACTIONS);

      sim.adsHeld = frame.move.ads;
      sim.mapHeld = router.isHeld("MAP");

      let wantPause = false;
      let wantAdmin = false;
      for (let i = 0; i < frame.actionCount; i++) {
        const a = ACTIONS[i];
        if (a === "PAUSE") wantPause = true;
        else if (a === "ADMIN") wantAdmin = true;
        else if (a === "VAULT") frame.move.vault = true;
      }

      if (wantAdmin) {
        frame.actionCount = 0;
        toggleAdmin();
      } else if (wantPause) {
        frame.actionCount = 0;
        pauseGame();
      } else {
        sim.paused = false;
        sim.step(dt, frame);
        frame.actionCount = 0;

        enemyGunCd -= dt;
        if (enemyGunCd <= 0) {
          enemyGunCd = 9 + sim.rng.range(0, 5);
          const tx = sim.player.x + sim.rng.range(-12, 12);
          const tz = sim.player.z + sim.rng.range(-8, 8);
          const gx = tx - 10;
          const gz = tz + 70;
          sim.artillery.fire(gx, sim.hf.heightAt(gx, gz) + 1.2, gz, tx, tz, sim.hf, sim.events);
        }
      }
    } else if (inTent) {
      sim.paused = true;
      lastLookDX = 0;
      lastLookDY = 0;
      const nAct = router.drain(ACTIONS);
      for (let i = 0; i < nAct; i++) {
        const a = ACTIONS[i];
        if (a === "ADMIN") {
          toggleAdmin();
          break;
        }
        dilemma.handleAction(a, "TENT_DILEMMA");
      }
      dilemma.step(dt);
      watch.sync(dilemma);
      table.update(dt, false);
    } else {
      sim.paused = true;
      lastLookDX = 0;
      lastLookDY = 0;
      const nAct = router.drain(ACTIONS);
      for (let i = 0; i < nAct; i++) {
        const a = ACTIONS[i];
        if (a === "ADMIN") toggleAdmin();
        else if (a === "PAUSE" && router.context === "PAUSED") {
          if (admin.isOpen) toggleAdmin(false);
          else if (pause.isOpen) enterCombat();
        }
      }
    }

    drainEvents(dt);

    // ---- camera: 1:400 Planning Table in tent, else eye + trauma shake / Smoke-Swoop
    const p = sim.player;
    if (inTent && table.root.visible) {
      table.placeCamera(gr.camera);
      if (Math.abs(gr.camera.fov - 52) > 0.01) {
        gr.camera.fov = 52;
        gr.camera.updateProjectionMatrix();
      }
    } else {
      const pose = sim.cameraPose();
      const shake = pose.swooping ? { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 } : sim.cameraShakeAt(sim.time);
      gr.camera.position.set(pose.x + shake.x, pose.y + shake.y, pose.z + shake.z);
      gr.camera.rotation.set(pose.pitch + shake.pitch, pose.yaw + Math.PI + shake.yaw, shake.roll);
      const spyZoom = sim.relicEffects().spyglassZoom;
      const fovTarget = sim.spyglassOut ? (p.fov * 0.55) / spyZoom : p.fov;
      if (Math.abs(gr.camera.fov - fovTarget) > 0.01) {
        gr.camera.fov = fovTarget;
        gr.camera.updateProjectionMatrix();
      }
    }

    // ---- viewmodel (frozen solid during entity-local hit-stop)
    const gun = sim.activeGun();
    recoilVis += (sim.recoil - recoilVis) * Math.min(1, dt * 22);
    sim.recoil = Math.max(0, sim.recoil - dt * 7);
    const mphase = sim.world.sMeleePhase[p.slot];
    const meleeDur = MELEE_PHASE_SEC[mphase] > 0 ? MELEE_PHASE_SEC[mphase] : 1;
    vmInput.slot = p.activeSlot;
    vmInput.weaponId = gun.id;
    vmInput.special = sim.special;
    vmInput.ads = sim.adsHeld && p.activeSlot === SLOT.FIREARM;
    vmInput.reloading = gun.active;
    vmInput.reloadStage = gun.stage;
    vmInput.reloadProgress = gun.active ? stageProgress(gun) : 0;
    vmInput.meleePhase = mphase;
    vmInput.meleeKind = sim.world.sMeleeKind[p.slot];
    vmInput.meleeProgress = Math.min(1, sim.world.sMeleeT[p.slot] / meleeDur);
    vmInput.wipeT = p.wipeT;
    vmInput.bob = p.bob;
    vmInput.speed = p.speed;
    vmInput.recoil = recoilVis;
    vmInput.frozen = p.hitStop > 0;
    vmInput.yawRate = -lastLookDX * 0.06;
    vmInput.pitchRate = -lastLookDY * 0.06;
    vmInput.mounted = p.mount === "MOUNTED";
    vm.root.visible = !p.dead && !inTent;
    vm.update(p.hitStop > 0 ? 0 : dt, vmInput);

    // ---- instanced batches read the SoA strictly read-only
    soldiers.setHiddenSlot(p.dead ? -1 : p.slot);
    soldiers.update(sim.world);
    horses.update(sim.world);
    gibs.update(combat ? dt : 0, sim.hf);
    bursts.update(combat ? dt : 0);
    decals.update();
    propBatch.sync(sim.props);
    smokePool.update(combat ? dt : 0, sim.smoke);
    splatter.update(combat ? dt : 0);

    ENV.uTime.value = sim.time;
    gr.updateFrustum();
    gr.render();

    // clear partial update ranges post-render so stale ranges never leak
    gibs.clearMarks();
    bursts.clearMarks();
    decals.clearMarks();
    smokePool.clearMarks();

    hud.update(dt, sim);
    sim.endFrame();
  }

  const loop = (now: number): void => {
    tick(now);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  return {
    gr,
    sim,
    assets,
    router,
    hud,
    pause,
    admin,
    watch,
    dispatch,
    table,
    dilemma,
    vm,
    audio,
    gibs,
    decals,
    smoke: smokePool,
    splatter,
    dispose: () => {
      router.dispose();
      hud.dispose();
      pause.dispose();
      admin.dispose();
      watch.dispose();
      dispatch.dispose();
      table.dispose();
      startOverlay.remove();
      terrain.dispose();
      gibs.dispose();
      bursts.dispose();
      decals.dispose();
      propBatch.dispose();
      smokePool.dispose();
      splatter.clear();
      vm.dispose();
      audio.dispose();
    },
  };
}
