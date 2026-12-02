// Slice 2 game bootstrap: renderer + assets + terrain + instanced batches + viewmodel +
// HUD + Esc pause, all driven by the pure `Sim`. Every scrap of DOM / pointer-lock /
// Web Audio glue lives here so `src/sim/` stays 100% pure and headless-testable.
import * as THREE from "three";
import { GameRenderer, type Tier } from "./render/renderer";
import { loadAssets, type Assets } from "./render/assets";
import { applyEnv, ENV, ENV_DEFAULT } from "./render/env";
import { SoldierInstanced } from "./render/soldierInstanced";
import { HorseInstanced } from "./render/horseInstanced";
import { TerrainMesh } from "./render/terrainMesh";
import { PlayerViewmodel, IDLE_VM, type VmInput } from "./render/playerViewmodel";
import { Hud } from "./ui/hud";
import { PauseModal } from "./ui/PauseModal";
import { InputRouter } from "./input/inputContext";
import { HITMARK_VOICE } from "./audio/hitmark";
import { BALANCE } from "./data/balance";
import { Sim, type FrameInput } from "./sim/stepSim";
import { EV } from "./sim/events";
import { stageProgress } from "./sim/weapons";
import { ANIM, MELEE_PHASE, SLOT, type Action } from "./sim/types";

export interface GameHandle {
  gr: GameRenderer;
  sim: Sim;
  assets: Assets;
  router: InputRouter;
  hud: Hud;
  pause: PauseModal;
  vm: PlayerViewmodel;
  dispose(): void;
}

/** Windup / active / recovery seconds per melee phase, for the viewmodel's normalised pose. */
const MELEE_PHASE_SEC = [1, 0.18, 0.1, 0.38];

/* ------------------------------------------------------------------ *
 * Slice 2 skirmish scenario — Bridge of Lodi frontline
 * ------------------------------------------------------------------ */

export function spawnSkirmish(sim: Sim): void {
  const w = sim.world;
  const hf = sim.hf;

  // French line: 3 ranks x 12 files on the near bank
  for (let r = 0; r < 3; r++) {
    for (let f = 0; f < 12; f++) {
      const i = w.allocSoldier();
      if (i < 0) return;
      w.sFaction[i] = 0;
      w.sSquad[i] = r;
      w.sRankIdx[i] = f;
      w.sPosX[i] = (f - 5.5) * 1.55;
      w.sPosZ[i] = -22 - r * 1.7;
      w.sPosY[i] = hf.heightAt(w.sPosX[i], w.sPosZ[i]);
      w.sYaw[i] = 0;
      w.sAnim[i] = ANIM.IDLE;
      w.sMorale[i] = BALANCE.morale.lineStart;
      w.sChambered[i] = 1;
      w.sReserve[i] = 24;
    }
  }

  // the eagle: a sergeant 5m to the player's left radiating the Fallen Eagle aura
  const eagle = w.allocSoldier();
  if (eagle >= 0) {
    w.sFaction[eagle] = 2;
    w.sEagle[eagle] = 1;
    w.sPosX[eagle] = -5;
    w.sPosZ[eagle] = -21;
    w.sPosY[eagle] = hf.heightAt(-5, -21);
    w.sYaw[eagle] = 0;
    w.sMorale[eagle] = BALANCE.morale.guardStart;
    w.sChambered[eagle] = 1;
  }

  // Austrian line: 3 ranks x 12 files across the bridge
  for (let r = 0; r < 3; r++) {
    for (let f = 0; f < 12; f++) {
      const i = w.allocSoldier();
      if (i < 0) return;
      w.sFaction[i] = 1;
      w.sSquad[i] = r;
      w.sRankIdx[i] = f;
      w.sPosX[i] = (f - 5.5) * 1.55;
      w.sPosZ[i] = 26 + r * 1.7;
      w.sPosY[i] = hf.heightAt(w.sPosX[i], w.sPosZ[i]);
      w.sYaw[i] = Math.PI;
      w.sAnim[i] = ANIM.IDLE;
      w.sMorale[i] = BALANCE.morale.lineStart;
      w.sChambered[i] = 1;
      w.sReserve[i] = 24;
    }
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
  p.z = -20.4; // half a pace ahead of rank 0 so squadmates never clip the near plane
  p.y = hf.heightAt(0, -20.4);
  p.yaw = 0;
  p.pitch = 0;
  w.sPosX[p.slot] = p.x;
  w.sPosY[p.slot] = p.y;
  w.sPosZ[p.slot] = p.z;
  w.sYaw[p.slot] = 0;
  w.sSquad[p.slot] = 0;
  w.sRankIdx[p.slot] = 6;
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
  gr.scene.add(terrain.mesh);

  const soldiers = new SoldierInstanced(assets.soldier, assets.palette);
  const horses = new HorseInstanced(assets.horse, assets.palette);
  gr.scene.add(soldiers.mesh, horses.mesh);

  const vm = new PlayerViewmodel(assets.palette);
  gr.camera.rotation.order = "YXZ";
  gr.camera.add(vm.root);
  gr.scene.add(gr.camera);

  gr.registerReupload(() => {
    soldiers.reupload();
    horses.reupload();
    terrain.reupload();
    vm.reupload();
  });

  const uiRoot = document.getElementById("ui-root") as HTMLElement;
  const hudRoot = document.getElementById("hud") as HTMLElement;
  const hud = new Hud(hudRoot);
  const router = new InputRouter(canvas);

  // ---- start overlay: one real gesture unlocks PointerLock AND the Web Audio context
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
      <b>RMB</b> snap-parries. <b>E</b> mounts a horse.</p>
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
      started = false;
      router.setContext("MENU");
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      startOverlay.classList.remove("hidden");
    },
    onTier: (t: Tier) => gr.setTier(t),
  });
  pause.setTier("MED");

  function enterCombat(): void {
    started = true;
    startOverlay.classList.add("hidden");
    HITMARK_VOICE.unlock();
    HITMARK_VOICE.setMasterVolume(BALANCE.audio.masterVolume);
    router.setContext("COMBAT");
    void canvas.requestPointerLock();
  }

  function pauseGame(): void {
    if (!started || router.context !== "COMBAT") return;
    router.setContext("PAUSED");
    sim.paused = true;
    sim.mapHeld = false;
    hud.clear();
    HITMARK_VOICE.suspend();
    pause.open();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }

  startOverlay.querySelector(".enter")?.addEventListener("click", () => enterCombat());

  // Esc inside pointer lock is swallowed by the browser, so lock-loss is the authoritative
  // pause trigger; the routed PAUSE action covers the already-unlocked case.
  document.addEventListener("pointerlockchange", () => {
    router.flush();
    if (document.pointerLockElement !== canvas) {
      if (router.context === "COMBAT") pauseGame();
    } else if (pause.isOpen) {
      pause.close();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseGame();
  });

  const vmInput: VmInput = { ...IDLE_VM };

  function drainEvents(): void {
    const ev = sim.events;
    hud.consume(ev);
    for (let i = 0; i < ev.count; i++) {
      const k = ev.kind[i];
      // the hitmarker thud is un-ducked and un-stealable: it always plays
      if (k === EV.HITMARK) HITMARK_VOICE.thud(ev.a[i] === 1);
      else if (k === EV.PARRY) HITMARK_VOICE.thud(true);
    }
  }

  function tick(now: number): void {
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.05));
    last = now;

    const combat = started && router.context === "COMBAT";
    if (combat) {
      const [dx, dy] = router.consumeMouse();
      lastLookDX = dx;
      lastLookDY = dy;

      frame.move.lookDX = dx;
      frame.move.lookDY = dy;
      frame.move.sens = BALANCE.player.mouseSens;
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
      for (let i = 0; i < frame.actionCount; i++) {
        const a = ACTIONS[i];
        if (a === "PAUSE") wantPause = true;
        else if (a === "VAULT") frame.move.vault = true;
      }

      if (wantPause) {
        frame.actionCount = 0;
        pauseGame();
      } else {
        sim.paused = false;
        sim.step(dt, frame);
        frame.actionCount = 0;

        // the Austrian battery keeps the sky whistling
        enemyGunCd -= dt;
        if (enemyGunCd <= 0) {
          enemyGunCd = 9 + sim.rng.range(0, 5);
          const tx = sim.player.x + sim.rng.range(-9, 9);
          const tz = sim.player.z + sim.rng.range(-7, 7);
          const gx = tx - 10;
          const gz = tz + 70;
          sim.artillery.fire(gx, sim.hf.heightAt(gx, gz) + 1.2, gz, tx, tz, sim.hf, sim.events);
        }
      }
    } else {
      sim.paused = true;
      lastLookDX = 0;
      lastLookDY = 0;
    }

    drainEvents();

    // ---- camera: eye + trauma shake, yaw offset by PI so local -Z is world forward
    const p = sim.player;
    const shake = sim.cameraShakeAt(sim.time);
    gr.camera.position.set(p.x + shake.x, p.eyeY + shake.y, p.z + shake.z);
    gr.camera.rotation.set(p.pitch + shake.pitch, p.yaw + Math.PI + shake.yaw, shake.roll);
    const fovTarget = sim.spyglassOut ? p.fov * 0.55 : p.fov;
    if (Math.abs(gr.camera.fov - fovTarget) > 0.01) {
      gr.camera.fov = fovTarget;
      gr.camera.updateProjectionMatrix();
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
    vm.root.visible = !p.dead;
    vm.update(p.hitStop > 0 ? 0 : dt, vmInput);

    // ---- instanced batches read the SoA strictly read-only
    soldiers.setHiddenSlot(p.dead ? -1 : p.slot);
    soldiers.update(sim.world);
    horses.update(sim.world);
    ENV.uTime.value = sim.time;
    gr.updateFrustum();
    gr.render();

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
    vm,
    dispose: () => {
      router.dispose();
      hud.dispose();
      pause.dispose();
      startOverlay.remove();
      terrain.dispose();
      vm.dispose();
      HITMARK_VOICE.dispose();
    },
  };
}
