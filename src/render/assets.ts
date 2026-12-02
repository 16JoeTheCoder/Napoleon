import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export interface ClipMeta {
  startRow: number;
  frames: number;
  fps: number;
  loop: boolean;
}
export interface BoneMeta {
  width: number;
  height: number;
  bones: string[];
  pivots: number[][];
  clips: Record<string, ClipMeta>;
}

export interface BoneRig {
  geometry: THREE.BufferGeometry;
  texture: THREE.DataTexture;
  meta: BoneMeta;
  clipNames: string[];
}

export interface Assets {
  palette: THREE.Texture;
  soldier: BoneRig;
  horse: BoneRig;
  gibs: Record<string, THREE.BufferGeometry>;
  props: Record<string, THREE.BufferGeometry>;
}

const BASE = import.meta.env.BASE_URL;
export const url = (p: string): string => `${BASE}${p}`;

async function fetchBuf(p: string): Promise<ArrayBuffer> {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error(`fetch ${p}: ${r.status}`);
  return r.arrayBuffer();
}

function loadGLB(path: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(url(path), (g) => resolve(g.scene), undefined, (e) => reject(e));
  });
}

/** Pull each named mesh geometry out of a glb scene; rename uv1 -> aBone and keep uv (palette). */
function geometriesByName(scene: THREE.Group): Record<string, THREE.BufferGeometry> {
  const out: Record<string, THREE.BufferGeometry> = {};
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    g.deleteAttribute("normal");
    const uv1 = g.getAttribute("uv1");
    if (uv1) {
      g.setAttribute("aBone", uv1);
      g.deleteAttribute("uv1");
    }
    g.computeBoundingSphere();
    out[m.name] = g;
  });
  return out;
}

export function makeBoneTexture(bin: ArrayBuffer, meta: BoneMeta): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Float32Array(bin), meta.width, meta.height, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

async function loadRig(name: string, glb: string, mesh: string, w: number, h: number): Promise<BoneRig> {
  const [scene, bin, metaResp] = await Promise.all([loadGLB(glb), fetchBuf(`models/${name}_bones.bin`), fetch(url(`models/${name}_bones.json`))]);
  const meta = (await metaResp.json()) as BoneMeta;
  if (meta.width !== w || meta.height !== h) throw new Error(`${name}_bones.json unexpected size`);
  if (bin.byteLength !== w * h * 16) throw new Error(`${name}_bones.bin expected ${w * h * 16} bytes, got ${bin.byteLength}`);
  const geoms = geometriesByName(scene);
  const geometry = geoms[mesh];
  if (!geometry) throw new Error(`${glb} missing mesh ${mesh}`);
  return { geometry, texture: makeBoneTexture(bin, meta), meta, clipNames: Object.keys(meta.clips) };
}

export async function loadAssets(): Promise<Assets> {
  const paletteLoader = new THREE.TextureLoader();
  const palette = await new Promise<THREE.Texture>((res, rej) => paletteLoader.load(url("models/palette.png"), res, undefined, rej));
  palette.minFilter = THREE.NearestFilter;
  palette.magFilter = THREE.NearestFilter;
  palette.generateMipmaps = false;
  palette.flipY = false;
  palette.colorSpace = THREE.NoColorSpace;
  palette.needsUpdate = true;

  const [soldier, horse, gibScene, propScene] = await Promise.all([
    loadRig("soldier", "models/soldier.glb", "Soldier", 16, 128),
    loadRig("horse", "models/horse.glb", "Horse", 16, 64),
    loadGLB("models/gibs.glb"),
    loadGLB("models/props.glb"),
  ]);
  return { palette, soldier, horse, gibs: geometriesByName(gibScene), props: geometriesByName(propScene) };
}
