import * as THREE from "three";
import { GameRenderer } from "../render/renderer";
import { loadAssets } from "../render/assets";
import { SoldierInstanced } from "../render/soldierInstanced";
import { HorseInstanced } from "../render/horseInstanced";
import { applyEnv, ENV_DEFAULT } from "../render/env";
import { WorldSoA, S_CORPSE } from "../sim/worldSoA";
import { Rng } from "../sim/rng";
import { ANIM, HORSE_ANIM, BONE } from "../sim/types";

/** Populate a world with 400 live soldiers + 150 corpses (all limb states) + 40 horses. */
export function populateStress(w: WorldSoA, seed = 7): void {
  const rng = new Rng(seed);
  // 400 live: two facing lines of 200 in 10 ranks x 20 files each
  for (let side = 0; side < 2; side++) {
    for (let r = 0; r < 10; r++) {
      for (let f = 0; f < 20; f++) {
        const i = w.allocSoldier();
        w.sFaction[i] = side;
        w.sPosX[i] = (f - 9.5) * 1.6;
        w.sPosZ[i] = side === 0 ? -14 - r * 1.5 : 14 + r * 1.5;
        w.sYaw[i] = side === 0 ? 0 : Math.PI;
        w.sAnim[i] = (f + r) % 5 === 0 ? ANIM.RELOAD : (f + r) % 7 === 0 ? ANIM.IDLE : ANIM.MARCH;
        w.sPhase[i] = rng.next();
        if (f % 11 === 0 && side === 0 && r === 0) w.sFaction[i] = 2;
      }
    }
  }
  // 150 frozen corpses with assorted dismemberment
  for (let c = 0; c < 150; c++) {
    const i = w.allocSoldier();
    w.sFaction[i] = c % 3 === 0 ? 1 : 0;
    w.sPosX[i] = rng.range(-20, 20);
    w.sPosZ[i] = rng.range(-6, 6);
    w.sYaw[i] = rng.range(0, Math.PI * 2);
    w.sAnim[i] = ANIM.FALL;
    let mask = 0b1111111;
    const roll = rng.next();
    if (roll < 0.15) mask &= ~(1 << BONE.HEAD);
    else if (roll < 0.3) mask &= ~(1 << BONE.L_ARM) & ~(1 << BONE.WEAPON);
    else if (roll < 0.45) mask &= ~(1 << BONE.R_ARM) & ~(1 << BONE.WEAPON);
    else if (roll < 0.55) mask &= ~(1 << BONE.L_LEG);
    else if (roll < 0.62) mask &= ~(1 << BONE.R_LEG);
    if (rng.chance(0.2)) mask |= 128; // shako popped
    w.sLimb[i] = mask;
    w.settleCorpse(i);
    w.sPosY[i] = 0;
  }
  // 40 horses galloping/trotting
  for (let h = 0; h < 40; h++) {
    const i = w.allocHorse();
    w.hPosX[i] = -30 + (h % 10) * 6;
    w.hPosZ[i] = -40 - Math.floor(h / 10) * 7;
    w.hYaw[i] = rng.range(-0.2, 0.2);
    w.hAnim[i] = h % 7 === 0 ? HORSE_ANIM.FALL : h % 2 === 0 ? HORSE_ANIM.GALLOP : HORSE_ANIM.TROT;
    w.hPhase[i] = h % 7 === 0 ? 1.0 : rng.next();
  }
  void S_CORPSE;
}

export interface StressHandle {
  gr: GameRenderer;
  world: WorldSoA;
  frame(t: number): void;
}

export async function bootStress(canvas: HTMLCanvasElement): Promise<StressHandle> {
  const gr = new GameRenderer(canvas);
  applyEnv(ENV_DEFAULT);
  gr.scene.background = new THREE.Color(ENV_DEFAULT.sky);
  const assets = await loadAssets();
  const world = new WorldSoA();
  populateStress(world);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshBasicMaterial({ color: ENV_DEFAULT.groundColor }));
  ground.rotation.x = -Math.PI / 2;
  gr.scene.add(ground);

  const soldiers = new SoldierInstanced(assets.soldier, assets.palette);
  const horses = new HorseInstanced(assets.horse, assets.palette);
  gr.scene.add(soldiers.mesh, horses.mesh);
  gr.registerReupload(() => {
    soldiers.reupload();
    horses.reupload();
  });

  gr.camera.position.set(0, 7, 60);
  gr.camera.lookAt(0, 1.5, 0);
  soldiers.update(world);
  horses.update(world);

  return {
    gr,
    world,
    frame(t: number) {
      // advance animation phases visually for the demo
      for (let i = 0; i < world.sHigh; i++) {
        if (world.sState[i] === 1) world.sPhase[i] = (t * 0.8 + i * 0.137) % 1;
      }
      for (let i = 0; i < world.hHigh; i++) {
        if (world.hAnim[i] !== HORSE_ANIM.FALL) world.hPhase[i] = (t * 1.2 + i * 0.211) % 1;
      }
      soldiers.update(world);
      horses.update(world);
      gr.render();
    },
  };
}
