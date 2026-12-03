// Smooth Powder-Fog Governor (step DPR -> 1.0 first, then 3s hysteresis <48 / >57 FPS),
// 30-frame silent hardware tier probe (Low 1.0 / Med 1.25 / High 1.5), and
// Horizon Phantom Divisions (150-400m billboard silhouette strips + flags + cannon puffs, 1 draw call).
import * as THREE from "three";
import { BALANCE, type BalanceConfig } from "../data/balance";
import { ENV } from "./env";
import { markAll } from "./markRange";
import { TIER_CAPS, type Tier } from "./renderer";

/* ------------------------------------------------------------------ *
 * 30-Frame Silent Hardware Tier Probe
 * ------------------------------------------------------------------ */

export const BOOT_PROBE_FRAMES = 30;

/** Classify a 30-frame median/average frame time (ms) into LOW / MED / HIGH quality tier. */
export function classifyBootProbe(frameMs: readonly number[]): Tier {
  if (frameMs.length === 0) return "MED";
  // Trim the 3 worst GC/first-frame outliers for a stable hardware read
  const sorted = frameMs.slice().sort((a, b) => a - b);
  const trim = sorted.length > 6 ? sorted.slice(0, sorted.length - 3) : sorted;
  let sum = 0;
  for (let i = 0; i < trim.length; i++) sum += trim[i];
  const avg = sum / trim.length;
  if (avg > 26) return "LOW";
  if (avg > 17.5) return "MED";
  return "HIGH";
}

/** Run a silent 30-frame requestAnimationFrame timing probe and resolve with the detected Tier. */
export function runBootTierProbe(
  onProgress?: (done: number, total: number) => void,
  frames = BOOT_PROBE_FRAMES,
): Promise<Tier> {
  return new Promise((resolve) => {
    const samples: number[] = [];
    let prev = performance.now();
    const step = (now: number): void => {
      const dtMs = Math.max(1, Math.min(120, now - prev));
      prev = now;
      samples.push(dtMs);
      onProgress?.(samples.length, frames);
      if (samples.length >= frames) {
        resolve(classifyBootProbe(samples));
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

/* ------------------------------------------------------------------ *
 * Smooth Powder-Fog & DPR Governor (3s Hysteresis)
 * ------------------------------------------------------------------ */

export interface GovernorSnapshot {
  dprCap: number;
  fogScale: number; // 1.0 = full visibility, 0.45 = tightened powder fog
  effectiveFogFar: number;
  lowHoldSec: number;
  highHoldSec: number;
}

/**
 * Pure, headless-testable Smooth Powder-Fog Governor:
 *   1. Steps DPR down to `1.0` FIRST when sustained FPS < `governorLowFps` (48 FPS).
 *   2. Once DPR is `1.0`, lerps powder-fog density tighter over `lerpSec` (3s) when FPS < 48.
 *   3. Only relaxes fog (and then DPR) after sustained FPS > `governorHighFps` (57 FPS) hysteresis.
 */
export class FogGovernor {
  tier: Tier = "MED";
  tierDprCap: number = TIER_CAPS.MED.dpr;
  currentDprCap: number = TIER_CAPS.MED.dpr;
  baseFogNear = 40;
  baseFogFar = 420;
  fogScale = 1.0; // 1.0 = full baseFogFar; down to 0.45 when tightened
  private targetFogScale = 1.0;
  private lowHoldSec = 0;
  private highHoldSec = 0;
  private emaFps = 60;

  setTier(t: Tier): void {
    this.tier = t;
    this.tierDprCap = TIER_CAPS[t].dpr;
    this.currentDprCap = this.tierDprCap;
    this.fogScale = 1.0;
    this.targetFogScale = 1.0;
    this.lowHoldSec = 0;
    this.highHoldSec = 0;
  }

  setBaseFog(nearM: number, farM: number): void {
    this.baseFogNear = nearM;
    this.baseFogFar = farM;
  }

  /**
   * Step the governor with `dt` seconds and instantaneous `fps`.
   * Returns updated DPR & fog distances; mutates `ENV` only when `applyToEnv = true`.
   */
  step(dt: number, fps: number, applyToEnv = true, B: BalanceConfig = BALANCE): GovernorSnapshot {
    if (dt <= 0) {
      return this.snapshot();
    }
    const clampedFps = Math.max(5, Math.min(240, fps));
    this.emaFps += (clampedFps - this.emaFps) * Math.min(1, dt * 3.0);

    const lowThresh = B.fog.governorLowFps; // 48
    const highThresh = B.fog.governorHighFps; // 57
    const hystSec = Math.max(0.5, B.fog.lerpSec); // 3.0s

    if (this.emaFps < lowThresh) {
      this.lowHoldSec += dt;
      this.highHoldSec = 0;
      if (this.lowHoldSec >= hystSec) {
        if (this.currentDprCap > 1.001) {
          // Step DPR -> 1.0 FIRST before tightening fog
          this.currentDprCap = 1.0;
          this.lowHoldSec = 0;
        } else {
          // Tighten fog smoothly
          this.targetFogScale = Math.max(0.45, this.targetFogScale - 0.18);
          this.lowHoldSec = 0;
        }
      }
    } else if (this.emaFps > highThresh) {
      this.highHoldSec += dt;
      this.lowHoldSec = 0;
      if (this.highHoldSec >= hystSec) {
        if (this.targetFogScale < 0.999) {
          this.targetFogScale = Math.min(1.0, this.targetFogScale + 0.18);
          this.highHoldSec = 0;
        } else if (this.currentDprCap < this.tierDprCap - 0.001) {
          this.currentDprCap = this.tierDprCap;
          this.highHoldSec = 0;
        }
      }
    } else {
      // Inside hysteresis deadband [48..57]: gently decay accumulators
      this.lowHoldSec = Math.max(0, this.lowHoldSec - dt * 0.5);
      this.highHoldSec = Math.max(0, this.highHoldSec - dt * 0.5);
    }

    // Smooth 3s lerp toward targetFogScale
    const stepAlpha = Math.min(1, dt / hystSec);
    this.fogScale += (this.targetFogScale - this.fogScale) * stepAlpha;

    const effFar = Math.max(85, this.baseFogFar * this.fogScale);
    const effNear = Math.max(16, this.baseFogNear * (0.65 + 0.35 * this.fogScale));
    if (applyToEnv) {
      ENV.uFogNear.value = effNear;
      ENV.uFogFar.value = effFar;
    }
    return this.snapshot();
  }

  snapshot(): GovernorSnapshot {
    return {
      dprCap: this.currentDprCap,
      fogScale: this.fogScale,
      effectiveFogFar: Math.max(85, this.baseFogFar * this.fogScale),
      lowHoldSec: this.lowHoldSec,
      highHoldSec: this.highHoldSec,
    };
  }
}

/* ------------------------------------------------------------------ *
 * Horizon Phantom Divisions (150-400m billboard silhouettes, 1 draw call)
 * ------------------------------------------------------------------ */

const PHANTOM_COUNT = 36;

const PHANTOM_VERT = /* glsl */ `
precision highp float;
attribute vec4 aMeta; // x = kind (0 division, 1 flag, 2 puff), y = phase, z = side (0 fr, 1 en)
uniform float uTime;
varying vec2 vUv;
varying vec4 vMeta;
varying float vDepth;
void main() {
  vUv = uv;
  vMeta = aMeta;
  vec3 pos = position;
  if (aMeta.x > 1.5) {
    // Rising distant cannon smoke puff
    float t = fract(uTime * 0.16 + aMeta.y);
    pos.y += t * 9.0;
    pos.x *= (0.6 + t * 1.4);
  } else if (aMeta.x > 0.5) {
    // Gentle horizon banner flutter
    pos.x += sin(uTime * 3.2 + aMeta.y * 6.28) * uv.y * 0.6;
  }
  vec4 world = modelMatrix * instanceMatrix * vec4(pos, 1.0);
  vDepth = length(world.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const PHANTOM_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uTime;
varying vec2 vUv;
varying vec4 vMeta;
varying float vDepth;
void main() {
  vec3 col;
  float alpha = 1.0;
  if (vMeta.x > 1.5) {
    // Cannon puff billboard
    float d = length(vUv - vec2(0.5));
    if (d > 0.5) discard;
    float t = fract(uTime * 0.16 + vMeta.y);
    alpha = (1.0 - d * 2.0) * sin(t * 3.14159) * 0.65;
    if (alpha < 0.04) discard;
    col = vec3(0.84, 0.82, 0.78);
  } else if (vMeta.x > 0.5) {
    // Regimental flag strip
    col = vMeta.z < 0.5 ? vec3(0.18, 0.28, 0.62) : vec3(0.68, 0.18, 0.18);
  } else {
    // Distant marching division silhouette band with subtle bayonet skyline
    float notch = step(0.35, fract(vUv.x * 18.0));
    float hLim = 0.55 + notch * 0.35;
    if (vUv.y > hLim) discard;
    col = vMeta.z < 0.5 ? vec3(0.14, 0.18, 0.32) : vec3(0.52, 0.48, 0.44);
  }
  float fogF = clamp((vDepth - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 0.82);
  col = mix(col, uFogColor, fogF);
  gl_FragColor = vec4(col, alpha);
}
`;

export class HorizonPhantoms {
  readonly mesh: THREE.InstancedMesh;
  private readonly metaAttr: THREE.InstancedBufferAttribute;

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(0, 0.5, 0);

    const meta = new Float32Array(PHANTOM_COUNT * 4);
    this.metaAttr = new THREE.InstancedBufferAttribute(meta, 4);
    geo.setAttribute("aMeta", this.metaAttr);

    const mat = new THREE.ShaderMaterial({
      vertexShader: PHANTOM_VERT,
      fragmentShader: PHANTOM_FRAG,
      uniforms: {
        uTime: ENV.uTime,
        uFogColor: ENV.uFogColor,
        uFogNear: ENV.uFogNear,
        uFogFar: ENV.uFogFar,
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, PHANTOM_COUNT);
    this.mesh.frustumCulled = false;

    const obj = new THREE.Object3D();
    for (let i = 0; i < PHANTOM_COUNT; i++) {
      const band = i % 3; // 0 = division silhouette, 1 = regimental flag, 2 = cannon puff
      const ringIdx = Math.floor(i / 3);
      const ang = (ringIdx / (PHANTOM_COUNT / 3)) * Math.PI * 2 + band * 0.04;
      const radius = 175 + ((ringIdx * 53) % 185); // 175m .. 360m (strictly inside 150-400m ring)
      const x = Math.cos(ang) * radius;
      const z = Math.sin(ang) * radius;
      const side = z >= 0 ? 1 : 0;

      obj.position.set(x, -0.5, z);
      obj.lookAt(0, 0, 0);
      if (band === 0) {
        obj.scale.set(28, 3.2, 1);
      } else if (band === 1) {
        obj.position.y = 3.0;
        obj.scale.set(2.8, 3.6, 1);
      } else {
        obj.position.y = 2.0;
        obj.scale.set(9.0, 9.0, 1);
      }
      obj.updateMatrix();
      this.mesh.setMatrixAt(i, obj.matrix);
      meta[i * 4] = band;
      meta[i * 4 + 1] = ((i * 37) % 100) / 100;
      meta[i * 4 + 2] = side;
      meta[i * 4 + 3] = 1;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.metaAttr.needsUpdate = true;
  }

  reupload(): void {
    markAll(this.mesh.instanceMatrix);
    markAll(this.metaAttr);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
