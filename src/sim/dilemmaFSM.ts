// Timed 15s/12s TentDilemma FSM (with Extended Watch 25s, Massena's Watch +3s, Run #2+
// Interrupt-as-Roleplay on Second 1, and active 0s timeoutFallback) + MarengoFSM (1800
// 3-min Desaix Canon Interlude with defeat disabled, 12m hop radius & 15s invulnerability).
// Pure TypeScript — zero three / window / DOM / Math.random.
import { BALANCE } from "../data/balance";
import { getDilemmaForBattle, type DilemmaEffect, type DilemmaOption, type TentDilemmaDef } from "../data/dilemmas";
import type { Action, BattleId, InputContext } from "./types";

/* ------------------------------------------------------------------ *
 * Timed 15s/12s Tent Dilemma FSM
 * ------------------------------------------------------------------ */

export type DilemmaPhase = "IDLE" | "BARK" | "COUNTDOWN" | "RESOLVED" | "WAX_SEAL";

export interface DilemmaStartOptions {
  /** True on Run #2+ (e.g., pivot1809Unlocked or completed run) -> allows interrupting bark on Second 1. */
  allowInterrupt?: boolean;
  /** Settings -> Extended Watch (25s). Falls back to BALANCE.input.extendedWatch if omitted. */
  extendedWatch?: boolean;
  /** Carrying Massena's Iron Pocket Watch adds +3s to timed Tent dilemmas. */
  hasMassenaWatch?: boolean;
}

export interface DilemmaResolution {
  battleId: Exclude<BattleId, "MARENGO">;
  choiceKey: 1 | 2 | 3 | 0; // 0 = active 0s timeoutFallback
  timedOut: boolean;
  interrupted: boolean;
  label: string;
  outcomeBark: string;
  effect: DilemmaEffect;
}

export class TentDilemmaFSM {
  phase: DilemmaPhase = "IDLE";
  def: TentDilemmaDef | null = null;
  barkElapsed = 0;
  totalSec = 15;
  remainingSec = 15;
  allowInterrupt = false;
  extendedWatch = false;
  hasMassenaWatch = false;
  resolution: DilemmaResolution | null = null;
  waxSealT = 0;

  start(battleId: BattleId, opts: DilemmaStartOptions = {}): boolean {
    const def = getDilemmaForBattle(battleId);
    if (!def) {
      this.reset();
      return false;
    }
    this.def = def;
    this.phase = "BARK";
    this.barkElapsed = 0;
    this.allowInterrupt = opts.allowInterrupt === true;
    this.extendedWatch = opts.extendedWatch ?? BALANCE.input.extendedWatch;
    this.hasMassenaWatch = opts.hasMassenaWatch === true;

    const base = this.extendedWatch ? Math.max(25, def.baseSec) : def.baseSec;
    this.totalSec = base + (this.hasMassenaWatch ? 3 : 0);
    this.remainingSec = this.totalSec;
    this.resolution = null;
    this.waxSealT = 0;
    return true;
  }

  reset(): void {
    this.phase = "IDLE";
    this.def = null;
    this.barkElapsed = 0;
    this.totalSec = 15;
    this.remainingSec = 15;
    this.resolution = null;
    this.waxSealT = 0;
  }

  /** Advance bark timer -> countdown timer -> active 0s timeoutFallback. */
  step(dt: number): DilemmaResolution | null {
    if (!this.def || dt <= 0) return null;
    if (this.phase === "BARK") {
      this.barkElapsed += dt;
      if (this.barkElapsed >= this.def.barkDurationSec) {
        this.phase = "COUNTDOWN";
      }
      return null;
    }
    if (this.phase === "COUNTDOWN") {
      this.remainingSec = Math.max(0, this.remainingSec - dt);
      if (this.remainingSec <= 0) {
        this.resolution = {
          battleId: this.def.id,
          choiceKey: 0,
          timedOut: true,
          interrupted: false,
          label: this.def.timeoutLabel,
          outcomeBark: this.def.timeoutBark,
          effect: this.def.timeoutFallback,
        };
        this.phase = "RESOLVED";
        return this.resolution;
      }
      return null;
    }
    if (this.phase === "WAX_SEAL") {
      this.waxSealT += dt;
    }
    return null;
  }

  /**
   * Select option `1 | 2 | 3` strictly under `InputContext = "TENT_DILEMMA"`.
   * During BARK: ignored on Run #1; immediately interrupts on Run #2+ (Interrupt-as-Roleplay).
   */
  choose(key: 1 | 2 | 3, context: InputContext = "TENT_DILEMMA"): DilemmaResolution | null {
    if (context !== "TENT_DILEMMA" || !this.def) return null;
    if (this.phase === "BARK" && !this.allowInterrupt) return null;
    if (this.phase !== "COUNTDOWN" && !(this.phase === "BARK" && this.allowInterrupt)) return null;

    const opt: DilemmaOption | undefined = this.def.options[key - 1];
    if (!opt) return null;
    const interrupted = this.phase === "BARK";
    this.resolution = {
      battleId: this.def.id,
      choiceKey: key,
      timedOut: false,
      interrupted,
      label: opt.label,
      outcomeBark: opt.outcomeBark,
      effect: opt.effect,
    };
    this.phase = "RESOLVED";
    return this.resolution;
  }

  /** Route a pure Action from InputRouter (strictly ignoring non-dilemma actions). */
  handleAction(action: Action, context: InputContext): DilemmaResolution | null {
    if (context !== "TENT_DILEMMA") return null;
    if (action === "DILEMMA_1") return this.choose(1, context);
    if (action === "DILEMMA_2") return this.choose(2, context);
    if (action === "DILEMMA_3") return this.choose(3, context);
    return null;
  }

  /** Stamp the Wax-Seal Launch button once resolved. */
  stampWaxSeal(): boolean {
    if (this.phase !== "RESOLVED") return false;
    this.phase = "WAX_SEAL";
    this.waxSealT = 0;
    return true;
  }

  /** Normalized 0..1 countdown hand fraction (0 at start, 1 at timeout). */
  get handProgress(): number {
    if (this.totalSec <= 0) return 1;
    if (this.phase === "BARK") return 0;
    return Math.min(1, Math.max(0, 1 - this.remainingSec / this.totalSec));
  }
}

/* ------------------------------------------------------------------ *
 * Marengo (1800) 3-Minute Canon Interlude FSM — Desaix's Fall
 * ------------------------------------------------------------------ */

export type MarengoPhase =
  | "IDLE"
  | "HOLD_DITCH"
  | "DESAIX_RELIEF"
  | "CANON_FALL"
  | "COMPLETE";

export const MARENGO_TIMINGS = {
  HOLD_DITCH_SEC: 45,
  CANON_FALL_AT_SEC: 90,
  POST_FALL_INVULN_SEC: 15,
  MAX_HOP_RADIUS_M: 12,
  DESAIX_SPAWN_BEHIND_M: 25,
  DESAIX_FALL_AHEAD_M: 6,
} as const;

export interface MarengoTickOutput {
  phaseChanged: boolean;
  phase: MarengoPhase;
  defeatDisabled: boolean;
  maxHopRadiusM: number;
  desaixInvulnerable: boolean;
  playerInvulnerable: boolean;
  enemyFireScale: number;
  napoleonKneeling: boolean;
  subtitle: string | null;
  witnessedDesaix: boolean;
}

export class MarengoFSM {
  phase: MarengoPhase = "IDLE";
  elapsed = 0;
  playerInvulnT = 0;
  desaixX = 0;
  desaixZ = -25;
  desaixAlive = false;
  desaixInvulnerable = false;
  napoleonKneeling = false;
  witnessedDesaix = false;

  start(playerX = 0, playerZ = 0): void {
    this.phase = "HOLD_DITCH";
    this.elapsed = 0;
    this.playerInvulnT = 0;
    this.desaixX = playerX;
    this.desaixZ = playerZ - MARENGO_TIMINGS.DESAIX_SPAWN_BEHIND_M;
    this.desaixAlive = false;
    this.desaixInvulnerable = false;
    this.napoleonKneeling = false;
    this.witnessedDesaix = false;
  }

  reset(): void {
    this.phase = "IDLE";
    this.elapsed = 0;
    this.playerInvulnT = 0;
    this.desaixAlive = false;
    this.desaixInvulnerable = false;
    this.napoleonKneeling = false;
    this.witnessedDesaix = false;
  }

  /** Defeat is strictly disabled throughout the Marengo interlude. */
  get defeatDisabled(): boolean {
    return this.phase !== "IDLE";
  }

  /** PlayerPossessor constrains respawns to within 12m of Desaix (or ditch anchor before relief). */
  respawnAnchor(): { anchorX: number; anchorZ: number; maxHopRadiusM: number } {
    return {
      anchorX: this.desaixX,
      anchorZ: this.desaixZ,
      maxHopRadiusM: MARENGO_TIMINGS.MAX_HOP_RADIUS_M,
    };
  }

  step(dt: number, playerX = 0, playerZ = 0): MarengoTickOutput {
    const prev = this.phase;
    let subtitle: string | null = null;

    if (this.phase !== "IDLE" && this.phase !== "COMPLETE" && dt > 0) {
      this.elapsed += dt;
      if (this.playerInvulnT > 0) {
        this.playerInvulnT = Math.max(0, this.playerInvulnT - dt);
      }

      if (this.phase === "HOLD_DITCH" && this.elapsed >= MARENGO_TIMINGS.HOLD_DITCH_SEC) {
        this.phase = "DESAIX_RELIEF";
        this.desaixAlive = true;
        this.desaixInvulnerable = true;
        this.desaixX = playerX;
        this.desaixZ = playerZ - MARENGO_TIMINGS.DESAIX_SPAWN_BEHIND_M;
        subtitle = "Desaix: 'This battle is lost — there is time to win another!'";
      }

      if (this.phase === "DESAIX_RELIEF") {
        // Desaix charges forward from 25m behind to 6m ahead of the player
        const frac = Math.min(
          1,
          (this.elapsed - MARENGO_TIMINGS.HOLD_DITCH_SEC) /
            (MARENGO_TIMINGS.CANON_FALL_AT_SEC - MARENGO_TIMINGS.HOLD_DITCH_SEC),
        );
        const startZ = playerZ - MARENGO_TIMINGS.DESAIX_SPAWN_BEHIND_M;
        const endZ = playerZ + MARENGO_TIMINGS.DESAIX_FALL_AHEAD_M;
        this.desaixX = playerX;
        this.desaixZ = startZ + (endZ - startZ) * frac;

        if (this.elapsed >= MARENGO_TIMINGS.CANON_FALL_AT_SEC) {
          this.phase = "CANON_FALL";
          this.desaixAlive = false;
          this.desaixInvulnerable = false;
          this.playerInvulnT = MARENGO_TIMINGS.POST_FALL_INVULN_SEC;
          this.napoleonKneeling = true;
          subtitle = "Bonaparte kneels in the mud: 'Why am I not allowed to weep?'";
        }
      }

      if (
        this.phase === "CANON_FALL" &&
        this.elapsed >= MARENGO_TIMINGS.CANON_FALL_AT_SEC + MARENGO_TIMINGS.POST_FALL_INVULN_SEC
      ) {
        this.phase = "COMPLETE";
        this.witnessedDesaix = true;
      }
    }

    return {
      phaseChanged: prev !== this.phase,
      phase: this.phase,
      defeatDisabled: this.defeatDisabled,
      maxHopRadiusM: MARENGO_TIMINGS.MAX_HOP_RADIUS_M,
      desaixInvulnerable: this.desaixInvulnerable,
      playerInvulnerable: this.playerInvulnT > 0,
      enemyFireScale: this.phase === "CANON_FALL" || this.phase === "COMPLETE" ? 0.08 : 1.0,
      napoleonKneeling: this.napoleonKneeling,
      subtitle,
      witnessedDesaix: this.witnessedDesaix,
    };
  }
}
