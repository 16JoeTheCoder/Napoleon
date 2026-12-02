import * as THREE from "three";
import { BALANCE } from "../data/balance";

export type Tier = "LOW" | "MED" | "HIGH";

export interface QualityCaps {
  tier: Tier;
  dpr: number;
  smoke: number;
  decals: number;
  gibs: number;
  terrainShadow: boolean;
}

export const TIER_CAPS: Record<Tier, QualityCaps> = {
  LOW: { tier: "LOW", dpr: 1.0, smoke: 60, decals: 256, gibs: 128, terrainShadow: false },
  MED: { tier: "MED", dpr: 1.25, smoke: 100, decals: 512, gibs: 256, terrainShadow: true },
  HIGH: { tier: "HIGH", dpr: 1.5, smoke: 150, decals: 1024, gibs: 512, terrainShadow: true },
};

// Author colours directly (no sRGB<->linear conversion anywhere): what the palette says is what you see.
THREE.ColorManagement.enabled = false;

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  caps: QualityCaps = TIER_CAPS.MED;
  dprCap = 1.25;
  contextLost = false;
  private reuploaders: Array<() => void> = [];
  private onRestoredCbs: Array<() => void> = [];
  private frustum = new THREE.Frustum();
  private projView = new THREE.Matrix4();
  private sphere = new THREE.Sphere();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x9fb4c8, 1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = true;
    this.camera = new THREE.PerspectiveCamera(BALANCE.player.baseFovDeg, 16 / 9, 0.08, 700);
    this.scene.fog = null;
    this.applyDpr();

    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.contextLost = false;
      // re-flag every DataTexture / instanced attribute for re-upload
      for (const fn of this.reuploaders) fn();
      for (const fn of this.onRestoredCbs) fn();
    });
    window.addEventListener("resize", () => this.resize());
    this.resize();
  }

  /** Register a callback that sets needsUpdate on textures/instanced attributes after context restore. */
  registerReupload(fn: () => void): void {
    this.reuploaders.push(fn);
  }
  onContextRestored(fn: () => void): void {
    this.onRestoredCbs.push(fn);
  }

  setTier(t: Tier): void {
    this.caps = TIER_CAPS[t];
    this.dprCap = this.caps.dpr;
    this.renderer.shadowMap.enabled = this.caps.terrainShadow;
    this.applyDpr();
  }

  setDprCap(d: number): void {
    this.dprCap = d;
    this.applyDpr();
  }

  private applyDpr(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
  }

  get dpr(): number {
    return this.renderer.getPixelRatio();
  }

  resize(): void {
    this.applyDpr();
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
    const sp = document.getElementById("splatter") as HTMLCanvasElement | null;
    if (sp) {
      sp.width = Math.ceil(window.innerWidth / 2);
      sp.height = Math.ceil(window.innerHeight / 2);
    }
  }

  render(): void {
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
  }

  /** compileAsync() every material currently mounted in the scene (boot pre-warm). */
  compile(): Promise<void> {
    return this.renderer.compileAsync(this.scene, this.camera) as unknown as Promise<void>;
  }

  /** Is world point (x,z) inside the current camera frustum? (used by corpse eviction) */
  updateFrustum(): void {
    this.camera.updateMatrixWorld();
    this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
  }
  inFrustum = (x: number, z: number): boolean => {
    this.sphere.center.set(x, 0.5, z);
    this.sphere.radius = 1.5;
    return this.frustum.intersectsSphere(this.sphere);
  };

  stats(): { calls: number; triangles: number; geometries: number; textures: number } {
    const i = this.renderer.info;
    return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures };
  }

  gl(): WebGL2RenderingContext {
    return this.renderer.getContext() as WebGL2RenderingContext;
  }
}
