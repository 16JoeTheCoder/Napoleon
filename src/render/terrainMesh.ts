import * as THREE from "three";
import { ENV } from "./env";
import { TERRAIN_FRAG, TERRAIN_VERT } from "./shaders/terrain.glsl";
import type { Heightfield } from "../sim/terrain";

/**
 * One merged heightfield grid (121x121 samples -> 28,800 tris, 1 draw call).
 * Flat normals come from dFdx/dFdy in the fragment shader, so no normal buffer is
 * uploaded and the CPU `(ix, iz, fx, fz)` grid math stays the single source of truth.
 */
export class TerrainMesh {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.BufferGeometry;
  private positions: Float32Array;
  private index: Uint32Array;
  private n = 0;

  constructor(hf: Heightfield) {
    this.geometry = new THREE.BufferGeometry();
    this.positions = new Float32Array(0);
    this.index = new Uint32Array(0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
      uniforms: { ...ENV },
      side: THREE.FrontSide,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.rebuild(hf);
  }

  /** Rebuild the grid for a new battle heightfield (zero reallocation when `n` matches). */
  rebuild(hf: Heightfield): void {
    const n = hf.n;
    if (n !== this.n) {
      this.n = n;
      this.positions = new Float32Array(n * n * 3);
      this.index = new Uint32Array((n - 1) * (n - 1) * 6);
      this.geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
      this.geometry.setIndex(new THREE.BufferAttribute(this.index, 1));
    }
    const pos = this.positions;
    let k = 0;
    for (let iz = 0; iz < n; iz++) {
      const z = iz * hf.cell - hf.half;
      for (let ix = 0; ix < n; ix++) {
        const x = ix * hf.cell - hf.half;
        pos[k++] = x;
        pos[k++] = hf.h[iz * n + ix];
        pos[k++] = z;
      }
    }
    const idx = this.index;
    let j = 0;
    for (let iz = 0; iz < n - 1; iz++) {
      for (let ix = 0; ix < n - 1; ix++) {
        const a = iz * n + ix;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        idx[j++] = a;
        idx[j++] = c;
        idx[j++] = b;
        idx[j++] = b;
        idx[j++] = c;
        idx[j++] = d;
      }
    }
    const attr = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    attr.needsUpdate = true;
    const ia = this.geometry.index as THREE.BufferAttribute;
    ia.needsUpdate = true;
    this.geometry.computeBoundingSphere();
  }

  reupload(): void {
    (this.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    if (this.geometry.index) this.geometry.index.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
