// DOM glue for the strict InputContext router. Keyboard/mouse events are translated into
// Actions by the pure routeKey(); every context change flushes held keys and the press queue
// so a key pressed on the transition frame can never leak into the new context.
import type { Action, InputContext } from "../sim/types";
import { HELD_ACTIONS, routeKey } from "../sim/inputRoute";

export class InputRouter {
  context: InputContext = "MENU";
  private held = new Set<Action>();
  private heldCodes = new Map<string, Action>();
  private queue: Action[] = [];
  mouseDX = 0;
  mouseDY = 0;
  lmb = false;
  rmb = false;
  private lmbPressed = false;
  private rmbPressed = false;
  private listeners = new Set<(ctx: InputContext, prev: InputContext) => void>();
  private target: HTMLElement;

  constructor(target: HTMLElement) {
    this.target = target;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("blur", this.flush);
  }

  onContextChange(cb: (ctx: InputContext, prev: InputContext) => void): void {
    this.listeners.add(cb);
  }

  setContext(ctx: InputContext): void {
    if (ctx === this.context) return;
    const prev = this.context;
    this.context = ctx;
    this.flush();
    for (const cb of this.listeners) cb(ctx, prev);
  }

  flush = (): void => {
    this.held.clear();
    this.heldCodes.clear();
    this.queue.length = 0;
    this.lmb = this.rmb = false;
    this.lmbPressed = this.rmbPressed = false;
    this.mouseDX = this.mouseDY = 0;
  };

  isHeld(a: Action): boolean {
    return this.held.has(a);
  }

  /** Drain actions pressed since the last call. */
  drain(out: Action[]): number {
    out.length = 0;
    for (let i = 0; i < this.queue.length; i++) out.push(this.queue[i]);
    this.queue.length = 0;
    return out.length;
  }

  consumeLmbPress(): boolean {
    const v = this.lmbPressed;
    this.lmbPressed = false;
    return v;
  }
  consumeRmbPress(): boolean {
    const v = this.rmbPressed;
    this.rmbPressed = false;
    return v;
  }

  consumeMouse(): [number, number] {
    const r: [number, number] = [this.mouseDX, this.mouseDY];
    this.mouseDX = this.mouseDY = 0;
    return r;
  }

  /** Programmatic injection (tests, touch, admin buttons). */
  inject(a: Action): void {
    this.queue.push(a);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === "F9" || e.code === "Tab" || e.code === "Space") e.preventDefault();
    if (e.repeat) return;
    const a = routeKey(this.context, e.code);
    if (!a) return;
    if (HELD_ACTIONS.has(a)) {
      this.held.add(a);
      this.heldCodes.set(e.code, a);
    }
    this.queue.push(a);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const a = this.heldCodes.get(e.code);
    if (a) {
      this.heldCodes.delete(e.code);
      let still = false;
      for (const v of this.heldCodes.values()) if (v === a) still = true;
      if (!still) this.held.delete(a);
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (this.context !== "COMBAT") return;
    if (e.button === 0) {
      this.lmb = true;
      this.lmbPressed = true;
    } else if (e.button === 2) {
      this.rmb = true;
      this.rmbPressed = true;
    }
  };
  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.lmb = false;
    else if (e.button === 2) this.rmb = false;
  };
  private onMouseMove = (e: MouseEvent): void => {
    if (this.context !== "COMBAT" && this.context !== "TENT_DILEMMA") return;
    if (document.pointerLockElement !== this.target) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };
  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("blur", this.flush);
  }
}
