import * as THREE from "three";
import type { BoneRig } from "./assets";
import { makeBoneMaterial } from "./soldierInstanced";
import { markAll, markRange } from "./markRange";
import { WorldSoA } from "../sim/worldSoA";
import { HORSE_SLOTS } from "../sim/types";

/** 40-slot strictly riderless Horse InstancedMesh (1 draw call), driven by horse_bones.bin. */
export class HorseInstanced {
  readonly mesh: THREE.InstancedMesh;
  readonly data: THREE.InstancedBufferAttribute;
  readonly material: THREE.ShaderMaterial;
  private dataArr: Float32Array;
  private mats: Float32Array;

  constructor(rig: BoneRig, palette: THREE.Texture) {
    this.material = makeBoneMaterial(rig, palette, false);
    const geo = rig.geometry.clone();
    this.dataArr = new Float32Array(HORSE_SLOTS * 4);
    this.data = new THREE.InstancedBufferAttribute(this.dataArr, 4);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aData", this.data);
    this.mesh = new THREE.InstancedMesh(geo, this.material, HORSE_SLOTS);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mats = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < HORSE_SLOTS; i++) {
      this.mats[i * 16] = 1;
      this.mats[i * 16 + 5] = 1;
      this.mats[i * 16 + 10] = 1;
      this.mats[i * 16 + 15] = 1;
      this.dataArr[i * 4 + 3] = -1;
    }
  }

  update(w: WorldSoA): void {
    const n = w.hHigh;
    const m = this.mats;
    const d = this.dataArr;
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      const k = i * 4;
      // riderless horses only: a mounted horse is drawn by its rider's Mounted pose + this mesh as well,
      // so the horse itself is ALWAYS drawn here; the rider lives in the soldier batch.
      if (w.hState[i] === 0) {
        d[k + 3] = -1;
        continue;
      }
      const c = Math.cos(w.hYaw[i]);
      const s = Math.sin(w.hYaw[i]);
      m[o] = c;
      m[o + 2] = -s;
      m[o + 8] = s;
      m[o + 10] = c;
      m[o + 12] = w.hPosX[i];
      m[o + 13] = w.hPosY[i];
      m[o + 14] = w.hPosZ[i];
      d[k] = w.hAnim[i];
      d[k + 1] = w.hPhase[i];
      d[k + 2] = 255;
      d[k + 3] = 0;
    }
    markRange(this.mesh.instanceMatrix, 0, n);
    markRange(this.data, 0, n);
  }

  reupload(): void {
    markAll(this.mesh.instanceMatrix);
    markAll(this.data);
    this.material.uniforms.uBones.value.needsUpdate = true;
  }
}
