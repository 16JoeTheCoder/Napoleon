// Full 550-soldier / 40-horse / 150-smoke / 50+ gib / RG8 decal / breakable-prop stress scene
// booted via `/?stress=1` for the mandatory Playwright + SwiftShader WebGL2 smoke & stress gate.
import * as THREE from "three";
import { GameRenderer } from "../render/renderer";
import { loadAssets } from "../render/assets";
import { SoldierInstanced } from "../render/soldierInstanced";
import { HorseInstanced } from "../render/horseInstanced";
import { BloodBursts, GIB_KIND, GibPools, type GibKind } from "../render/gibPools";
import { BreakablePropsBatch, DECAL_KIND, DecalBatch, SMOKE_QUAD_CAP, SmokePool } from "../render/decalTerrain";
import { TerrainMesh } from "../render/terrainMesh";
import { HorizonPhantoms } from "../render/fogGovernor";
import { applyEnv, ENV_DEFAULT } from "../render/env";
import { PropWorld } from "../sim/props";
import { SmokeGrid } from "../sim/smokeGrid";
import { generateHeightfield, type Heightfield } from "../sim/terrain";
import { WorldSoA, S_CORPSE } from "../sim/worldSoA";
import { Rng } from "../sim/rng";
import { ANIM, HORSE_ANIM, BONE } from "../sim/types";

/** Populate a world with 400 live soldiers + 150 corpses (all limb states) + 40 horses on terrain. */
export function populateStress(w: WorldSoA, hf: Heightfield | null = null, seed = 7): void {
  const rng = new Rng(seed);
  const yAt = (x: number, z: number): number => (hf ? hf.heightAt(x, z) : 0);

  // 400 live: two facing lines of 200 in 10 ranks x 20 files each
  for (let side = 0; side < 2; side++) {
    for (let r = 0; r < 10; r++) {
      for (let f = 0; f < 20; f++) {
        const i = w.allocSoldier();
        const x = (f - 9.5) * 1.6;
        const z = side === 0 ? -14 - r * 1.5 : 14 + r * 1.5;
        w.sFaction[i] = side;
        w.sPosX[i] = x;
        w.sPosZ[i] = z;
        w.sPosY[i] = yAt(x, z);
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
    const x = rng.range(-20, 20);
    const z = rng.range(-6, 6);
    w.sFaction[i] = c % 3 === 0 ? 1 : 0;
    w.sPosX[i] = x;
    w.sPosZ[i] = z;
    w.sPosY[i] = yAt(x, z);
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
  }
  // 40 horses galloping/trotting
  for (let h = 0; h < 40; h++) {
    const i = w.allocHorse();
    const x = -30 + (h % 10) * 6;
    const z = -40 - Math.floor(h / 10) * 7;
    w.hPosX[i] = x;
    w.hPosZ[i] = z;
    w.hPosY[i] = yAt(x, z);
    w.hYaw[i] = rng.range(-0.2, 0.2);
    w.hAnim[i] = h % 7 === 0 ? HORSE_ANIM.FALL : h % 2 === 0 ? HORSE_ANIM.GALLOP : HORSE_ANIM.TROT;
    w.hPhase[i] = h % 7 === 0 ? 1.0 : rng.next();
  }
  void S_CORPSE;
}

export interface StressCounts {
  soldiers: number;
  horses: number;
  smoke: number;
  gibs: number;
  decals: number;
  props: number;
}

export interface StressHandle {
  gr: GameRenderer;
  world: WorldSoA;
  counts(): StressCounts;
  frame(t: number): void;
}

export async function bootStress(canvas: HTMLCanvasElement): Promise<StressHandle> {
  const gr = new GameRenderer(canvas);
  gr.setTier("HIGH");
  applyEnv(ENV_DEFAULT);
  gr.scene.background = new THREE.Color(ENV_DEFAULT.sky);

  const assets = await loadAssets();
  const hf = generateHeightfield("RIVER_BRIDGE", 0x10d1);
  const world = new WorldSoA();
  const smokeGrid = new SmokeGrid(7);
  const props = new PropWorld();
  const rng = new Rng(19);

  populateStress(world, hf);

  // Place 16 breakable props (half INTACT, half RUINED)
  for (let i = 0; i < 16; i++) {
    const x = -28 + (i % 8) * 8;
    const z = i < 8 ? -10 : 10;
    const idx = props.add((i % 4) as 0 | 1 | 2 | 3, x, hf.heightAt(x, z), z, i * 0.4);
    if (i % 2 === 1) props.shatter(idx);
  }

  const terrain = new TerrainMesh(hf);
  const soldiers = new SoldierInstanced(assets.soldier, assets.palette);
  const horses = new HorseInstanced(assets.horse, assets.palette);
  const gibs = new GibPools(assets.gibs, assets.palette);
  const bursts = new BloodBursts();
  const decals = new DecalBatch(hf);
  const propBatch = new BreakablePropsBatch(props, assets.props, assets.palette);
  const smokePool = new SmokePool();
  const phantoms = new HorizonPhantoms();

  // Populate 150 smoke quads across the no-man's-land
  for (let i = 0; i < SMOKE_QUAD_CAP; i++) {
    const x = rng.range(-36, 36);
    const z = rng.range(-28, 28);
    smokePool.spawn(x, hf.heightAt(x, z) + 0.5, z, 0.8 + rng.next() * 0.6);
  }

  // Populate 60 tumbling gibs across all 6 dedicated pools (>50 stress floor)
  const kinds: GibKind[] = [GIB_KIND.ARM, GIB_KIND.LEG, GIB_KIND.HEAD, GIB_KIND.SHAKO, GIB_KIND.MUSKET, GIB_KIND.SPLINTER];
  for (let i = 0; i < 60; i++) {
    const x = rng.range(-18, 18);
    const z = rng.range(-12, 12);
    const y = hf.heightAt(x, z) + 1.2 + rng.next() * 2.5;
    gibs.spawn(kinds[i % kinds.length], x, y, z, rng.range(-3, 3), rng.range(1.5, 5.5), rng.range(-3, 3), i % 3);
  }

  // Populate blood bursts + 180 RG8 heightmap-snapped blood/crater decals
  for (let i = 0; i < 16; i++) {
    const x = rng.range(-14, 14);
    const z = rng.range(-8, 8);
    bursts.burst(x, hf.heightAt(x, z) + 1.1, z, 6);
  }
  for (let i = 0; i < 180; i++) {
    const x = rng.range(-26, 26);
    const z = rng.range(-22, 22);
    decals.stamp(x, z, i % 9 === 0 ? 2.8 : 1.1, i % 9 === 0 ? DECAL_KIND.CRATER : DECAL_KIND.BLOOD);
  }

  gr.scene.add(terrain.mesh, propBatch.mesh, decals.mesh, soldiers.mesh, horses.mesh, gibs.group, bursts.mesh, smokePool.mesh, phantoms.mesh);
  gr.registerReupload(() => {
    terrain.reupload();
    soldiers.reupload();
    horses.reupload();
    gibs.reupload();
    bursts.reupload();
    decals.reupload();
    propBatch.reupload();
    smokePool.reupload();
    phantoms.reupload();
  });

  gr.camera.position.set(0, 12, 56);
  gr.camera.lookAt(0, 1.5, 0);

  let prevT = 0;
  const stepFrame = (t: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, t - prevT));
    prevT = t;
    for (let i = 0; i < world.sHigh; i++) {
      if (world.sState[i] === 1) world.sPhase[i] = (t * 0.8 + i * 0.137) % 1;
    }
    for (let i = 0; i < world.hHigh; i++) {
      if (world.hAnim[i] !== HORSE_ANIM.FALL) world.hPhase[i] = (t * 1.2 + i * 0.211) % 1;
    }
    soldiers.update(world);
    horses.update(world);
    gibs.update(dt, hf);
    bursts.update(dt);
    decals.update();
    propBatch.sync(props);
    smokePool.update(dt, smokeGrid);
    gr.render();
    gibs.clearMarks();
    bursts.clearMarks();
    decals.clearMarks();
    smokePool.clearMarks();
  };

  stepFrame(0.016);

  return {
    gr,
    world,
    counts: () => ({
      soldiers: world.sHigh,
      horses: world.hHigh,
      smoke: smokePool.activeCount,
      gibs: gibs.totalVisible,
      decals: decals.activeCount,
      props: props.count,
    }),
    frame: stepFrame,
  };
}
