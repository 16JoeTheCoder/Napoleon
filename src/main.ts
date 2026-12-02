import * as THREE from "three";
import "./ui/styles.css";
import { InputRouter } from "./input/inputContext";
import { BALANCE } from "./data/balance";

// Slice 0 boot: WebGL2 canvas, a lit ground plane, the strict InputContext router and the
// debug hook the Playwright smoke test reads. Later slices replace the scene with the game.
declare global {
  interface Window {
    __NAP__?: Record<string, unknown>;
  }
}

const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb4c8);
scene.fog = new THREE.Fog(0x9fb4c8, BALANCE.fog.nearM, BALANCE.fog.farM);
const camera = new THREE.PerspectiveCamera(BALANCE.player.baseFovDeg, window.innerWidth / window.innerHeight, 0.1, 600);
camera.position.set(0, 1.7, 6);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400, 1, 1),
  new THREE.MeshLambertMaterial({ color: 0x6b7a3c }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const sun = new THREE.DirectionalLight(0xfff0d0, 2.0);
sun.position.set(40, 80, 20);
scene.add(sun, new THREE.AmbientLight(0x8899aa, 0.8));

const input = new InputRouter(canvas);

function frame(): void {
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();

window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

window.__NAP__ = {
  ready: true,
  renderer,
  input,
  gl: renderer.getContext(),
  isWebGL2: renderer.capabilities.isWebGL2,
};
