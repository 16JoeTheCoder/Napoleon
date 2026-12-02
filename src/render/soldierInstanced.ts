import * as THREE from "three";
import type { BoneRig } from "./assets";
import { BONE_FRAG, BONE_VERT } from "./shaders/boneInstanced.glsl";
import { ENV, FACTION_TINT } from "./env";
import { markAll, markRange } from "./markRange";
import { WorldSoA, S_EMPTY } from "../sim/worldSoA";
import { SOLDIER_SLOTS } from "../sim/types";

/** Build the shared bone ShaderMaterial for soldiers (soldier=true) or horses. */
export function makeBoneMaterial(rig: BoneRig, palette: THREE.Texture, soldier: boolean): THREE.ShaderMaterial {
  const names = rig.clipNames;
  const clipStart: number[] = [];
  const clipFrames: number[] = [];
  const clipLoop: number[] = [];
  for (let i = 0; i < 8; i++) {
    const c = rig.meta.clips[names[i]];
    clipStart.push(c ? c.startRow : 0);
    clipFrames.push(c ? c.frames : 1);
    clipLoop.push(c && c.loop ? 1 : 0);
  }
  const pivots: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const p = rig.meta.pivots[i] ?? [0, 0, 0];
    pivots.push(new THREE.Vector3(p[0], p[1], p[2]));
  }
  const mat = new THREE.ShaderMaterial({
    vertexShader: BONE_VERT,
    fragmentShader: BONE_FRAG,
    uniforms: {
      uBones: { value: rig.texture },
      uPalette: { value: palette },
      uClipStart: { value: clipStart },
      uClipFrames: { value: clipFrames },
      uClipLoop: { value: clipLoop },
      uPivots: { value: pivots },
      ...ENV,
      ...FACTION_TINT,
    },
    defines: soldier ? { SOLDIER: "" } : {},
    side: THREE.FrontSide,
  });
  return mat;
}

/**
 * 550-slot unified Soldier + Corpse InstancedMesh (1 draw call).
 * packed vec4(animId, phase, limbMask, factionId) InstancedBufferAttribute.
 * Reads WorldSoA strictly read-only.
 */
export class SoldierInstanced {
  readonly mesh: THREE.InstancedMesh;
  readonly data: THREE.InstancedBufferAttribute;
  readonly material: THREE.ShaderMaterial;
  private mats: Float32Array;
  private dataArr: Float32Array;
  private hiddenSlot = -1;

  constructor(rig: BoneRig, palette: THREE.Texture) {
    this.material = makeBoneMaterial(rig, palette, true);
    const geo = rig.geometry.clone();
    this.dataArr = new Float32Array(SOLDIER_SLOTS * 4);
    this.data = new THREE.InstancedBufferAttribute(this.dataArr, 4);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aData", this.data);
    this.mesh = new THREE.InstancedMesh(geo, this.material, SOLDIER_SLOTS);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mats = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < SOLDIER_SLOTS; i++) {
      this.mats[i * 16 + 5] = 1;
      this.mats[i * 16 + 15] = 1;
      this.mats[i * 16] = 1;
      this.mats[i * 16 + 10] = 1;
      this.dataArr[i * 4 + 3] = -1;
    }
    this.mesh.count = SOLDIER_SLOTS;
  }

  /** In first person the player's own body slot is hidden (cleared when dead = visible corpse). */
  setHiddenSlot(slot: number): void {
    this.hiddenSlot = slot;
  }

  update(w: WorldSoA): void {
    const n = w.sHigh;
    const m = this.mats;
    const d = this.dataArr;
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      const k = i * 4;
      if (w.sState[i] === S_EMPTY || i === this.hiddenSlot) {
        d[k + 3] = -1;
        continue;
      }
      const yaw = w.sYaw[i];
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      m[o] = c;
      m[o + 2] = -s;
      m[o + 8] = s;
      m[o + 10] = c;
      m[o + 12] = w.sPosX[i];
      m[o + 13] = w.sPosY[i];
      m[o + 14] = w.sPosZ[i];
      d[k] = w.sAnim[i];
      d[k + 1] = w.sPhase[i];
      d[k + 2] = w.sLimb[i];
      d[k + 3] = w.sFaction[i];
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
