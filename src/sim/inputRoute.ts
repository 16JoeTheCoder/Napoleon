// Pure key router: (InputContext, KeyboardEvent.code) -> Action.
// Guarantees that 1/2/3 NEVER leak a weapon swap inside TENT_DILEMMA (and vice versa).
import type { Action, InputContext } from "./types";

const COMBAT_KEYS: Record<string, Action> = {
  KeyW: "MOVE_FWD",
  KeyS: "MOVE_BACK",
  KeyA: "MOVE_LEFT",
  KeyD: "MOVE_RIGHT",
  ArrowUp: "MOVE_FWD",
  ArrowDown: "MOVE_BACK",
  ArrowLeft: "MOVE_LEFT",
  ArrowRight: "MOVE_RIGHT",
  ShiftLeft: "SPRINT",
  ShiftRight: "SPRINT",
  Space: "VAULT",
  Digit1: "EQUIP_FIREARM",
  Digit2: "EQUIP_MELEE",
  Digit3: "EQUIP_SPECIAL",
  KeyF: "EQUIP_SPECIAL",
  KeyZ: "ORDER_ADVANCE",
  KeyX: "ORDER_HOLD",
  KeyC: "ORDER_CHARGE",
  KeyR: "RELOAD",
  KeyE: "INTERACT",
  Tab: "MAP",
  KeyH: "WIPE",
  KeyV: "BAYONET_QUICK",
  Escape: "PAUSE",
  F9: "ADMIN",
};

const TENT_KEYS: Record<string, Action> = {
  Digit1: "DILEMMA_1",
  Digit2: "DILEMMA_2",
  Digit3: "DILEMMA_3",
  Numpad1: "DILEMMA_1",
  Numpad2: "DILEMMA_2",
  Numpad3: "DILEMMA_3",
  Tab: "MAP",
  Escape: "PAUSE",
  F9: "ADMIN",
};

const MENU_KEYS: Record<string, Action> = {
  Enter: "CONFIRM",
  Space: "CONFIRM",
};

const PAUSED_KEYS: Record<string, Action> = {
  Escape: "PAUSE",
  F9: "ADMIN",
};

export function routeKey(ctx: InputContext, code: string): Action | null {
  switch (ctx) {
    case "COMBAT":
      return COMBAT_KEYS[code] ?? null;
    case "TENT_DILEMMA":
      return TENT_KEYS[code] ?? null;
    case "MENU":
      return MENU_KEYS[code] ?? null;
    case "PAUSED":
      return PAUSED_KEYS[code] ?? null;
  }
}

export const HELD_ACTIONS: ReadonlySet<Action> = new Set<Action>([
  "MOVE_FWD",
  "MOVE_BACK",
  "MOVE_LEFT",
  "MOVE_RIGHT",
  "SPRINT",
  "MAP",
]);
