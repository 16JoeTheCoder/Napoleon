import "./ui/styles.css";
import { bootStress } from "./debug/stressScene";

declare global {
  interface Window {
    __NAP__?: Record<string, unknown>;
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const h = await bootStress(canvas);
  const t0 = performance.now();
  const loop = (): void => {
    h.frame((performance.now() - t0) / 1000);
    requestAnimationFrame(loop);
  };
  loop();
  window.__NAP__ = {
    ready: true,
    isWebGL2: h.gr.renderer.capabilities.isWebGL2,
    gl: h.gr.gl(),
    stats: () => h.gr.stats(),
    gr: h.gr,
    world: h.world,
  };
}

main().catch((e) => {
  console.error("boot failed", e);
});
