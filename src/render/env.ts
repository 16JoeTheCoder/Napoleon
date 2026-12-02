import * as THREE from "three";

/** Uniforms shared BY REFERENCE across every palette material so one write relights the whole field. */
export const ENV = {
  uSunDir: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
  uSunColor: { value: new THREE.Color(1.0, 0.93, 0.78) },
  uSky: { value: new THREE.Color(0.62, 0.7, 0.82) },
  uGround: { value: new THREE.Color(0.34, 0.3, 0.24) },
  uFogColor: { value: new THREE.Color(0.7, 0.74, 0.8) },
  uFogNear: { value: 40 },
  uFogFar: { value: 420 },
  uTime: { value: 0 },
};

export interface EnvPreset {
  sky: number;
  ground: number;
  fog: number;
  sun: number;
  sunDir: [number, number, number];
  fogNear: number;
  fogFar: number;
  groundColor: number;
  hemiSky: number;
}

export const ENV_DEFAULT: EnvPreset = {
  sky: 0x9fb4c8, ground: 0x544a3a, fog: 0xb4bcc8, sun: 0xffeec8, sunDir: [0.45, 0.8, 0.35],
  fogNear: 60, fogFar: 420, groundColor: 0x6b7a3c, hemiSky: 0xa0b4cc,
};

export function applyEnv(p: EnvPreset): void {
  ENV.uSunDir.value.set(p.sunDir[0], p.sunDir[1], p.sunDir[2]).normalize();
  ENV.uSunColor.value.setHex(p.sun);
  ENV.uSky.value.setHex(p.hemiSky);
  ENV.uGround.value.setHex(p.ground);
  ENV.uFogColor.value.setHex(p.fog);
  ENV.uFogNear.value = p.fogNear;
  ENV.uFogFar.value = p.fogFar;
}

/** Faction tint tables shared by soldiers and gibs (index 0 French, 1 Enemy, 2 Officer/Marshal). */
export const FACTION_TINT = {
  uCoat: { value: [new THREE.Color(0.15, 0.2, 0.43), new THREE.Color(0.88, 0.86, 0.8), new THREE.Color(0.1, 0.13, 0.3)] },
  uTrousers: { value: [new THREE.Color(0.87, 0.85, 0.77), new THREE.Color(0.85, 0.83, 0.76), new THREE.Color(0.87, 0.85, 0.77)] },
  uFacings: { value: [new THREE.Color(0.91, 0.89, 0.82), new THREE.Color(0.7, 0.18, 0.18), new THREE.Color(0.9, 0.75, 0.25)] },
  uPlume: { value: [new THREE.Color(0.75, 0.12, 0.12), new THREE.Color(0.1, 0.1, 0.1), new THREE.Color(0.95, 0.95, 0.95)] },
  uCollar: { value: [new THREE.Color(0.66, 0.13, 0.13), new THREE.Color(0.16, 0.16, 0.16), new THREE.Color(0.9, 0.75, 0.25)] },
};

export function setEnemyUniform(coat: number, collar: number, facings: number, plume: number, trousers: number): void {
  FACTION_TINT.uCoat.value[1].setHex(coat);
  FACTION_TINT.uCollar.value[1].setHex(collar);
  FACTION_TINT.uFacings.value[1].setHex(facings);
  FACTION_TINT.uPlume.value[1].setHex(plume);
  FACTION_TINT.uTrousers.value[1].setHex(trousers);
}
