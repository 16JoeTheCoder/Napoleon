import "./ui/styles.css";
import { startGame } from "./game";
import { bootStress } from "./debug/stressScene";

declare global {
  interface Window {
    __NAP__?: Record<string, unknown>;
  }
}

/** `?stress=1` boots the 550/40 static stress scene used by the Playwright WebGL gate. */
function stressRequested(): boolean {
  try {
    return new URLSearchParams(location.search).get("stress") === "1";
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement;

  if (stressRequested()) {
    const h = await bootStress(canvas);
    const t0 = performance.now();
    const loop = (): void => {
      h.frame((performance.now() - t0) / 1000);
      requestAnimationFrame(loop);
    };
    loop();
    window.__NAP__ = {
      ready: true,
      mode: "stress",
      isWebGL2: h.gr.renderer.capabilities.isWebGL2,
      gl: h.gr.gl(),
      stats: () => h.gr.stats(),
      counts: () => h.counts(),
      gr: h.gr,
      world: h.world,
    };
    return;
  }

  const g = await startGame(canvas);
  window.__NAP__ = {
    ready: true,
    mode: "game",
    isWebGL2: g.gr.renderer.capabilities.isWebGL2,
    gl: g.gr.gl(),
    stats: () => g.gr.stats(),
    gr: g.gr,
    world: g.sim.world,
    sim: g.sim,
    router: g.router,
    hud: g.hud,
    bootWarning: g.bootWarning,
    mainMenu: g.mainMenu,
    fogGovernor: g.fogGovernor,
    prewarmDone: g.prewarmDone,
    pause: g.pause,
    vm: g.vm,
  };
}

main().catch((e) => {
  console.error("boot failed", e);
});
