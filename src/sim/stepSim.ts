// Deterministic tick step. Owns the fixed 60Hz close-melee micro-sim substep, the volley
// director (drum + "FEU!" + rayless cones), artillery, smoke drift, morale and the player.
// Slice 3 layers the 4Hz squad pathing + 15Hz bucketed AI on top of this same step().
import { BALANCE, type BalanceConfig } from "../data/balance";
import { SOLDIER_CLIPS } from "../data/animClips";
import { computeRelicEffects, marshalByIndex, relicForMarshalIndex, type RelicEffects, type RelicId } from "../data/marshals";
import type { DilemmaEffect } from "../data/dilemmas";
import { Artillery, GoreBudget, applyDamage, hitscan, spreadDeg, volleyCone, type ShotResult, type VolleySpec } from "./ballistics";
import { EV, EventRing } from "./events";
import { FormationTree } from "./formationTree";
import { damageHorse, seatRider, stepHorse, stepMounts, type HorseInput } from "./horseFSM";
import { MELEE_KIND, ORDER, SLOT, SPECIAL, WEAPON, HINT, ZONE, type Action, type OrderId } from "./types";
import { hitStopRemaining, startMelee, requestParry, stepMeleeMicro, type MeleeFx } from "./melee";
import { MoraleContagion, WhisperTracker, stepEagleAura, stepMorale, shockMorale, reloadTimeMult } from "./moraleContagion";
import { applyLook, cameraShake, damagePlayer, moveOnFoot, makePlayer, syncMount, toggleMount, tryVault, addTrauma, stepPlayerTimers, type PlayerInput, type PlayerState } from "./player";
import { PlayerPossessor, type RespawnConstraints, type SwoopCameraPose } from "./possessor";
import { PropWorld } from "./props";
import { Rng } from "./rng";
import { SmokeGrid } from "./smokeGrid";
import { SpatialHash } from "./spatialHash";
import { archetypeFor, generateHeightfield, type Heightfield } from "./terrain";
import { fireGun, interruptReload, makeGun, pauseReload, resumeReload, resetAmmo, scavengeMusket, startReload, tickReload, tryActiveRam, VolleySync, type GunState } from "./weapons";
import { BRAIN_PLAYER, S_ALIVE, S_CORPSE, S_DYING, WorldSoA } from "./worldSoA";
import type { BattleId } from "./types";

const DEG = Math.PI / 180;
const MICRO_DT = 1 / 60;
const MAX_MICRO_SUBSTEPS = 4;
const DROP_POOL = 48;
const MAX_SHOOTERS_PER_VOLLEY = 14;

export interface Drop {
  x: number;
  y: number;
  z: number;
  /** 0 = musket, 1 = baton/relic */
  kind: number;
  /** CoreMarshalId index (0..5) for kind === 1 baton drops, -1 otherwise */
  marshalIdx: number;
  taken: boolean;
}

export interface FrameInput {
  move: PlayerInput;
  actions: Action[];
  actionCount: number;
  lmbPress: boolean;
  rmbPress: boolean;
  lmbHeld: boolean;
  rmbHeld: boolean;
}

export const IDLE_FRAME: FrameInput = {
  move: { fwd: 0, side: 0, sprint: false, ads: false, vault: false, lookDX: 0, lookDY: 0, sens: 1, busy: false },
  actions: [],
  actionCount: 0,
  lmbPress: false,
  rmbPress: false,
  lmbHeld: false,
  rmbHeld: false,
};

export interface SimOptions {
  seed?: number;
  battleId?: BattleId;
  finaleVariant?: string;
  /** player start */
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  /** GRUNT starts with a musket; CAPTAIN+ also carries the officer pistol */
  officer?: boolean;
  heightfield?: Heightfield;
  inFrustum?: (x: number, z: number) => boolean;
}

export class Sim {
  readonly world = new WorldSoA();
  readonly hash = new SpatialHash();
  readonly formations = new FormationTree();
  readonly props = new PropWorld();
  readonly possessor = new PlayerPossessor();
  readonly contagion = new MoraleContagion();
  readonly whispers = new WhisperTracker();
  readonly smoke = new SmokeGrid(0x51ce7e5);
  readonly events = new EventRing(1024);
  readonly artillery = new Artillery();
  readonly budget = new GoreBudget();
  readonly sync = new VolleySync();
  readonly hf: Heightfield;
  readonly rng: Rng;
  readonly player: PlayerState;
  readonly drops: Drop[] = [];

  get seenHints(): Uint8Array {
    return this.whispers.seen;
  }

  hasMassenaWatch = false;
  autoRespawn = true;
  respawnConstraints: RespawnConstraints = {};
  readonly relics = new Set<RelicId>();
  lastRelicLine = "";
  lastRelicLineT = 0;
  dilemmaReloadMult = 1.0;
  dilemmaRallyDisabled = false;
  doubleLoadReady = false;

  musket: GunState = makeGun(WEAPON.MUSKET);
  pistol: GunState = makeGun(WEAPON.PISTOL);
  hasPistol = false;
  firearmIsPistol = false;
  special: number = SPECIAL.WHISTLE;
  spyglassOut = false;

  time = 0;
  order: number = ORDER.ADVANCE;
  mapHeld = false;
  paused = false;
  playerFaction = 0;
  playerKills = 0;

  /** per-tick feedback sink: camera trauma folded into the player at the end of the tick */
  readonly fx: MeleeFx = { trauma: 0 };

  private meleeAcc = 0;
  private volleyCd = [3.2, 5.0];
  private drummed = [false, false];
  private drumBeat = 0;
  private shooterScratch = new Int16Array(MAX_SHOOTERS_PER_VOLLEY);
  private shotRes: ShotResult = { hit: false, slot: -1, zone: ZONE.NONE, dist: 0, x: 0, y: 0, z: 0, damage: 0, killed: false, smokedOut: false };
  private volleySpec: VolleySpec = {
    shooters: this.shooterScratch,
    shooterCount: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    spreadDeg: 4.8,
    faction: 0,
    fromPlayer: false,
    torsoDmg: 110,
    headDmg: 200,
    limbDmg: 65,
    crispM: 45,
    maxM: 110,
    minDmg: 55,
    shakoPct: 15,
  };
  private horseInput: HorseInput = { throttle: 0, turn: 0, spur: false };
  private inFrustum: (x: number, z: number) => boolean;
  private B: BalanceConfig;

  constructor(opts: SimOptions = {}) {
    this.B = BALANCE;
    this.rng = new Rng((opts.seed ?? 0x1805) >>> 0);
    this.hf = opts.heightfield ?? generateHeightfield(archetypeFor(opts.battleId ?? "LODI", opts.finaleVariant), (opts.seed ?? 0x1805) >>> 0);
    this.smoke.reset((opts.seed ?? 0x1805) >>> 0);
    this.inFrustum = opts.inFrustum ?? ((): boolean => true);

    const px = opts.x ?? 0;
    const pz = opts.z ?? 0;
    const py = opts.y ?? this.hf.heightAt(px, pz);
    const slot = this.world.allocSoldier();
    this.world.sFaction[slot] = this.playerFaction;
    this.world.sBrain[slot] = BRAIN_PLAYER;
    this.world.sPosX[slot] = px;
    this.world.sPosY[slot] = py;
    this.world.sPosZ[slot] = pz;
    this.world.sYaw[slot] = opts.yaw ?? 0;
    this.world.sMorale[slot] = this.B.morale.lineStart;
    this.world.sSpawnGrace[slot] = 2.0;
    this.player = makePlayer(slot, px, py, pz, opts.yaw ?? 0, this.B);
    this.world.sHp[slot] = this.player.hp;

    resetAmmo(this.musket, this.B);
    resetAmmo(this.pistol, this.B);
    this.hasPistol = opts.officer === true;
    for (let i = 0; i < DROP_POOL; i++) this.drops.push({ x: 0, y: 0, z: 0, kind: 0, marshalIdx: -1, taken: true });
  }

  addRelic(id: RelicId): void {
    this.relics.add(id);
    if (id === "MASSENA_WATCH") this.hasMassenaWatch = true;
  }

  hasRelic(id: RelicId): boolean {
    return this.relics.has(id);
  }

  relicEffects(): RelicEffects {
    return computeRelicEffects(this.relics);
  }

  /** Spawn a physical fallen Marshal Baton / Relic drop at (x, y, z) for the [E] Take ritual. */
  spawnBatonDrop(x: number, y: number, z: number, marshalIdx: number): boolean {
    for (let k = 0; k < this.drops.length; k++) {
      const d = this.drops[k];
      if (!d.taken) continue;
      d.taken = false;
      d.kind = 1;
      d.marshalIdx = marshalIdx;
      d.x = x;
      d.y = y;
      d.z = z;
      return true;
    }
    return false;
  }

  /** Apply a resolved TentDilemma effect to live combat state. */
  applyDilemmaEffect(fx: DilemmaEffect): void {
    this.dilemmaReloadMult = fx.reloadMult;
    this.dilemmaRallyDisabled = fx.disableRallyAura;
    this.doubleLoadReady = fx.doubleLoadFirstShot;
    if (fx.ammoMult !== 1) {
      this.musket.reserve = Math.max(0, Math.round(this.musket.reserve * fx.ammoMult));
      this.pistol.reserve = Math.max(0, Math.round(this.pistol.reserve * fx.ammoMult));
    }
    if (fx.moraleDelta !== 0) {
      for (let i = 0; i < this.world.sHigh; i++) {
        if (this.world.sState[i] === S_ALIVE && this.world.sFaction[i] === this.playerFaction) {
          this.world.sMorale[i] = Math.max(0, Math.min(140, this.world.sMorale[i] + fx.moraleDelta));
        }
      }
    }
    if (fx.spawnCasualties > 0) {
      let killed = 0;
      for (let i = 0; i < this.world.sHigh && killed < fx.spawnCasualties; i++) {
        if (i === this.player.slot || this.world.sState[i] !== S_ALIVE || this.world.sFaction[i] !== this.playerFaction) continue;
        this.world.sHp[i] = 0;
        this.world.sState[i] = S_DYING;
        this.world.sAnim[i] = 4;
        this.world.sPhase[i] = 0;
        killed++;
      }
    }
    if (fx.artillerySalvos > 0) {
      this.spawnCanisterBarrage(fx.artillerySalvos);
    }
  }

  get playerSlot(): number {
    return this.player.slot;
  }

  /** The gun currently in hand (musket by default; officers may flip to the pistol). */
  activeGun(): GunState {
    return this.hasPistol && this.firearmIsPistol ? this.pistol : this.musket;
  }

  setActiveSlot(slot: number): void {
    this.player.activeSlot = slot;
    if (slot !== SLOT.FIREARM) {
      // a bayonet swap interrupts the reload but preserves every completed stage
      interruptReload(this.musket);
      interruptReload(this.pistol);
    }
    this.spyglassOut = false;
  }

  swapFirearm(): void {
    if (!this.hasPistol) return;
    this.firearmIsPistol = !this.firearmIsPistol;
    interruptReload(this.musket);
    interruptReload(this.pistol);
  }

  private setInFrustum(fn: (x: number, z: number) => boolean): void {
    this.inFrustum = fn;
  }
  attachFrustum(fn: (x: number, z: number) => boolean): void {
    this.setInFrustum(fn);
  }

  /* ---------------------------------------------------------------- *
   * Main tick
   * ---------------------------------------------------------------- */
  step(rawDt: number, frame: FrameInput = IDLE_FRAME): void {
    const dt = Math.min(rawDt, 0.05);
    if (this.paused || dt <= 0) return;
    this.time += dt;
    this.budget.begin();
    this.fx.trauma = 0;

    this.smoke.step(dt);
    this.sync.step(dt);
    this.hash.rebuild(this.world);

    this.stepPlayer(dt, frame);

    // horses: the player's mount was already driven inside stepPlayer, everything else idles or bolts
    for (let i = 0; i < this.world.hHigh; i++) {
      if (this.world.hState[i] === 0) continue;
      if (i === this.player.horse && this.player.mount === "MOUNTED") continue;
      const input = this.aiHorseInput(i);
      stepHorse(this.world, i, dt, this.hf, input, this.B);
      const rider = this.world.hRider[i];
      if (rider >= 0 && this.world.hMountT[i] === 0) seatRider(this.world, i, rider);
    }
    stepMounts(this.world, dt, this.events, this.hf);
    syncMount(this.player, this.world, this.B);

    // 4Hz staggered squad pathing + 15Hz 4-bucket AI + per-squad rayless volleys
    if (this.formations.squads.length > 0) {
      const pSq = this.world.sSquad[this.player.slot];
      this.formations.step(
        dt,
        this.world,
        this.hf,
        this.hash,
        this.smoke,
        this.rng,
        this.events,
        this.budget,
        this.playerFaction,
        pSq,
        () => {
          this.sync.arm(this.B);
          this.whisper(HINT.DRUM);
        },
        () => {
          this.sync.feu(this.time, this.B);
        },
        this.B,
      );
    }

    // 60Hz <8m melee micro-sim (fixed substep keeps the 200ms Snap-Parry frame-accurate)
    const rfx = this.relicEffects();
    this.meleeAcc += dt;
    let guard = 0;
    while (this.meleeAcc >= MICRO_DT && guard < MAX_MICRO_SUBSTEPS) {
      this.meleeAcc -= MICRO_DT;
      guard++;
      stepMeleeMicro(
        this.world,
        MICRO_DT,
        this.player.x,
        this.player.z,
        this.events,
        this.rng,
        this.budget,
        this.fx,
        this.player.slot,
        this.B,
        rfx.parryWindowBonusMs,
        rfx.severBonusPct,
      );
    }
    if (this.lastRelicLineT > 0) this.lastRelicLineT = Math.max(0, this.lastRelicLineT - dt);
    if (this.meleeAcc > MICRO_DT * MAX_MICRO_SUBSTEPS) this.meleeAcc = 0;

    // mirror the avatar's entity-local hit-stop so the viewmodel + camera freeze with it
    const selfStop = hitStopRemaining(this.world, this.player.slot);
    if (selfStop > this.player.hitStop) this.player.hitStop = selfStop;

    const evBeforeArt = this.events.count;
    this.artillery.step(dt, this.world, this.hf, this.smoke, this.rng, this.events, this.budget, this.fx, this.player.slot);
    this.stepPropImpacts(evBeforeArt);
    if (this.formations.squads.length === 0) this.stepVolleyDirector(dt);
    this.stepHorseDamage();

    stepEagleAura(this.world, dt, this.B);
    stepMorale(this.world, dt, this.B, this.events);
    this.detectMarshalFalls();
    this.contagion.step(dt, this.world, this.player.slot, this.events, this.B);
    this.stepSoldiers(dt);
    this.collectDrops();
    this.stepSplatterFromHits();
    this.stepHints();

    const wasDead = this.player.dead;
    stepPlayerTimers(this.player, this.world, dt, this.player.mount === "MOUNTED" && this.player.horse >= 0 ? this.world.hSpeed[this.player.horse] : 0, this.B);
    if (!wasDead && this.player.dead) {
      // Combat damage killed the player inside this tick: pin corpse & emit PLAYER_DEAD
      this.world.sPinned[this.player.slot] = 1;
      this.events.push(EV.PLAYER_DEAD, this.player.x, this.player.y, this.player.z);
    }

    // Zero-allocation PlayerPossessor: 1.8s Smoke-Swoop + 0.8s epitaph + 4s Vengeance Surge
    if (this.player.dead && !this.possessor.active && this.autoRespawn) {
      this.possessor.beginRespawn(this.world, this.player, this.playerFaction, this.hf, this.rng, this.inFrustum, this.respawnConstraints);
    }
    this.possessor.step(dt, this.world, this.player, this.musket, this.pistol, this.hf, this.inFrustum, this.events, this.B);

    // 4.0s Vengeance Surge: brisk stamina recovery after respawn
    if (this.possessor.vengeanceActive && !this.player.dead) {
      this.player.stamina = Math.min(this.B.player.staminaMax, this.player.stamina + this.B.player.staminaRegen * 0.5 * dt);
    }

    if (this.fx.trauma > 0) addTrauma(this.player, this.fx.trauma);

    // keep the avatar welded into the SoA the render layer reads (only while alive; dead corpse stays pinned!)
    const s = this.player.slot;
    if (!this.player.dead) {
      this.world.sPosX[s] = this.player.x;
      this.world.sPosY[s] = this.player.y;
      this.world.sPosZ[s] = this.player.z;
      this.world.sYaw[s] = this.player.yaw;
      if (this.player.mount !== "MOUNTED") {
        this.world.sVelX[s] = this.player.velX;
        this.world.sVelZ[s] = this.player.velZ;
      }
      if (this.world.sSpawnGrace[s] > 0) this.world.sSpawnGrace[s] = Math.max(0, this.world.sSpawnGrace[s] - dt);
    }
  }

  /** Called by the game after it has drained `events`. */
  endFrame(): void {
    this.events.clear();
  }

  private aiHorseInput(i: number): HorseInput {
    if (this.world.hBolt[i] === 1) {
      this.horseInput.throttle = 1;
      this.horseInput.turn = 0;
      this.horseInput.spur = false;
      return this.horseInput;
    }
    this.horseInput.throttle = this.world.hThrottle[i];
    this.horseInput.turn = this.world.hTurn[i];
    this.horseInput.spur = false;
    return this.horseInput;
  }

  /* ---------------------------------------------------------------- *
   * Player
   * ---------------------------------------------------------------- */
  private stepPlayer(dt: number, frame: FrameInput): void {
    const p = this.player;
    const w = this.world;
    applyLook(p, frame.move);

    // actions first: they can change what movement means this frame
    for (let k = 0; k < frame.actionCount; k++) this.applyAction(frame.actions[k], frame);

    if (p.dead) {
      p.velX = p.velZ = 0;
      p.speed = 0;
      return;
    }

    // entity-local hit-stop freezes the viewmodel + camera impulse, not the world
    const frozen = p.hitStop > 0;
    const skidding = p.skidT > 0;

    if (p.mount === "MOUNTED" && p.horse >= 0) {
      const h = p.horse;
      this.horseInput.throttle = Math.max(0, frame.move.fwd);
      this.horseInput.turn = frame.move.side;
      this.horseInput.spur = frame.move.sprint;
      w.hThrottle[h] = this.horseInput.throttle;
      w.hTurn[h] = this.horseInput.turn;
      stepHorse(w, h, dt, this.hf, this.horseInput, this.B);
      seatRider(w, h, p.slot);
      p.x = w.hPosX[h];
      p.y = w.hPosY[h];
      p.z = w.hPosZ[h];
      p.velX = w.hVelX[h];
      p.velZ = w.hVelZ[h];
      p.speed = w.hSpeed[h];
      p.yaw = w.hYaw[h];
    } else if (!frozen && !skidding && p.mount !== "MOUNTING" && p.mount !== "DISMOUNTING") {
      if (frame.move.vault) tryVault(p, this.hf, this.B);
      const reloading = this.activeGun().active;
      // Shift interrupts the reload but preserves every completed stage
      const wantSprint = frame.move.sprint && !p.exhausted && p.stamina > 0 && frame.move.fwd > 0.1 && p.wipeT <= 0;
      if (wantSprint && reloading) {
        interruptReload(this.musket);
        interruptReload(this.pistol);
      }
      const busy = p.wipeT > 0 || (this.activeGun().active && !wantSprint);
      const mi: PlayerInput = {
        fwd: frame.move.fwd,
        side: frame.move.side,
        sprint: wantSprint,
        ads: frame.move.ads && !wantSprint,
        vault: false,
        lookDX: 0,
        lookDY: 0,
        sens: frame.move.sens,
        busy,
      };
      moveOnFoot(p, mi, dt, this.hf, this.events, this.B);
      frame.move.vault = false;
    } else {
      p.velX *= Math.max(0, 1 - 6 * dt);
      p.velZ *= Math.max(0, 1 - 6 * dt);
      p.speed = Math.hypot(p.velX, p.velZ);
    }

    // sleeve-wipe ends -> reload resumes with zero reset
    const gun = this.activeGun();
    if (p.wipeT > 0) pauseReload(gun);
    else if (gun.paused) resumeReload(gun);

    const reloadDt = this.possessor.vengeanceActive ? dt * 1.15 : dt;
    tickReload(this.musket, reloadDt, this.events, this.B);
    tickReload(this.pistol, reloadDt, this.events, this.B);

    // LMB / RMB
    if (frame.lmbPress || (frame.lmbHeld && p.activeSlot === SLOT.FIREARM && gun.cooldown <= 0 && gun.chambered === 1 && !gun.active)) {
      this.primaryFire(frame);
    }
    if (frame.rmbPress) this.secondaryFire(frame);

    w.sHp[p.slot] = p.hp;
  }

  private applyAction(a: Action, frame: FrameInput): void {
    const p = this.player;
    const w = this.world;
    switch (a) {
      case "EQUIP_FIREARM":
        if (p.activeSlot === SLOT.FIREARM) this.swapFirearm();
        else this.setActiveSlot(SLOT.FIREARM);
        return;
      case "EQUIP_MELEE":
        this.setActiveSlot(SLOT.MELEE);
        return;
      case "EQUIP_SPECIAL":
        this.setActiveSlot(SLOT.SPECIAL);
        this.cycleSpecial();
        return;
      case "RELOAD": {
        const gun = this.activeGun();
        if (gun.active) {
          if (tryActiveRam(gun, this.events, this.B)) this.events.push(EV.SUBTITLE, 2);
        } else {
          const wavering = reloadTimeMult(w.sMorale[p.slot], this.B) > 1;
          const rMult = this.relicEffects().reloadTimeMult * this.dilemmaReloadMult;
          if (startReload(gun, this.sync.synced, wavering, this.B, rMult)) {
            p.activeSlot = SLOT.FIREARM;
            this.events.push(EV.RELOAD_STAGE, gun.stage, 0);
          } else if (gun.chambered === 0 && gun.reserve === 0) {
            this.events.push(EV.DRY_FIRE, gun.id);
            this.whisper(HINT.TAKE);
          }
        }
        return;
      }
      case "BAYONET_QUICK":
        p.activeSlot = SLOT.FIREARM;
        startMelee(w, p.slot, MELEE_KIND.BAYONET, this.events);
        return;
      case "INTERACT":
        this.interact();
        return;
      case "WIPE":
        if (p.wipeT <= 0) {
          p.wipeT = 0.35;
          pauseReload(this.activeGun());
          // kind 3 = sleeve-wipe (clears the lens over 0.35s, reload paused, zero reset)
          this.events.push(EV.SPLATTER, 3, 0.35);
        }
        return;
      case "ORDER_ADVANCE":
        this.issueOrder(ORDER.ADVANCE);
        return;
      case "ORDER_HOLD":
        this.issueOrder(ORDER.HOLD);
        return;
      case "ORDER_CHARGE":
        this.issueOrder(ORDER.CHARGE);
        return;
      case "VAULT":
        frame.move.vault = true;
        return;
      default:
        return;
    }
  }

  /** `3` / `F` cycles Whistle -> Spyglass -> Baton. */
  private cycleSpecial(): void {
    this.special = (this.special + 1) % 3;
    this.spyglassOut = this.special === SPECIAL.SPYGLASS;
    this.events.push(EV.PICKUP, 2 + this.special);
  }

  private issueOrder(o: number): void {
    this.order = o;
    if (this.formations.nodes.length > 0) {
      this.formations.setFactionOrder(this.playerFaction, o as OrderId, this.world);
    } else {
      for (let i = 0; i < this.world.sHigh; i++) {
        if (this.world.sState[i] === S_ALIVE && this.world.sFaction[i] === this.playerFaction) this.world.sOrder[i] = o;
      }
    }
    if (this.contagion.rallyActive && !this.dilemmaRallyDisabled) {
      this.contagion.tryRallyClutch(this.world, this.player.x, this.player.z, this.events, this.B);
    }
    this.events.push(EV.ORDER, o);
    this.events.push(EV.BUGLE, o);
    this.whisper(HINT.ORDERS);
  }

  /** `E`: Active Aide-de-Camp rally clutch if open, mount/dismount inside 2.5m, or scavenge a fallen musket. */
  private interact(): void {
    const p = this.player;
    if (this.contagion.rallyActive && !this.dilemmaRallyDisabled) {
      const rallied = this.contagion.tryRallyClutch(this.world, p.x, p.z, this.events, this.B);
      if (rallied > 0) return;
    }
    if (p.mount === "MOUNTED" || p.mount === "ON_FOOT") {
      if (toggleMount(p, this.world, this.events, this.B)) return;
    }
    let best = -1;
    let bestD = 2.5 * 2.5;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (d.taken) continue;
      const dx = d.x - p.x;
      const dz = d.z - p.z;
      const q = dx * dx + dz * dz;
      if (q <= bestD) {
        bestD = q;
        best = i;
      }
    }
    if (best >= 0) {
      const d = this.drops[best];
      d.taken = true;
      if (d.kind === 1) {
        // Physical "Take the Baton / Carry Their Relic" ritual
        const relic = relicForMarshalIndex(d.marshalIdx);
        const def = marshalByIndex(d.marshalIdx);
        if (relic) this.addRelic(relic);
        if (def) {
          this.lastRelicLine = `${def.name}: "${def.finalLine}"`;
          this.lastRelicLineT = 4.5;
        }
        this.events.push(EV.PICKUP, 1, d.marshalIdx);
        this.whisper(HINT.TAKE);
      } else {
        scavengeMusket(this.musket);
        this.firearmIsPistol = false;
        p.activeSlot = SLOT.FIREARM;
        this.events.push(EV.SCAVENGE, d.x, d.y, d.z, d.kind);
        this.events.push(EV.PICKUP, d.kind);
        this.whisper(HINT.TAKE);
      }
    }
  }

  private primaryFire(frame: FrameInput): void {
    const p = this.player;
    if (p.dead || p.hitStop > 0) return;
    void frame;
    if (p.activeSlot === SLOT.MELEE) {
      startMelee(this.world, p.slot, MELEE_KIND.SABRE, this.events);
      return;
    }
    if (p.activeSlot === SLOT.SPECIAL) {
      if (this.special === SPECIAL.WHISTLE) {
        this.events.push(EV.BUGLE, 3);
        if (this.contagion.rallyActive) {
          this.contagion.tryRallyClutch(this.world, p.x, p.z, this.events, this.B);
        }
      }
      return;
    }
    this.fireGunNow();
  }

  private secondaryFire(frame: FrameInput): void {
    const p = this.player;
    if (p.dead) return;
    if (p.activeSlot === SLOT.MELEE) {
      // RMB on the melee slot is the 200ms Snap-Parry (+60ms pre-input buffer, +15ms with Lannes's Sabre)
      requestParry(this.world, p.slot, this.B, this.relicEffects().parryWindowBonusMs);
      return;
    }
    void frame;
  }

  /** Player's aimed shot: one closed-form hitscan, distance-driven dismemberment. */
  fireGunNow(): void {
    const p = this.player;
    const gun = this.activeGun();
    if (!fireGun(gun, this.B)) {
      if (gun.chambered === 0) this.events.push(EV.DRY_FIRE, gun.id);
      return;
    }
    const W = this.B.weapons;
    const pistol = gun.id === WEAPON.PISTOL;
    const mounted = p.mount === "MOUNTED";
    const galloping = mounted && p.horse >= 0 && this.world.hSpeed[p.horse] > this.B.melee.unhorseSpeedMps;
    const synced = this.sync.synced;
    const rfx = this.relicEffects();
    let deg = spreadDeg({
      weapon: gun.id,
      ads: this.adsHeld,
      synced: synced && !pistol,
      galloping,
      moving: p.speed > 0.6,
    });
    if (pistol && galloping) deg *= rfx.gallopPistolSpreadMult;

    const cp = Math.cos(p.pitch);
    let dx = Math.sin(p.yaw) * cp;
    let dy = Math.sin(p.pitch);
    let dz = Math.cos(p.yaw) * cp;

    // jitter inside the cone
    const t = Math.tan(deg * DEG);
    const ax = this.rng.gauss() * t;
    const ay = this.rng.gauss() * t;
    dx += ax * Math.cos(p.yaw) + ay * -Math.sin(p.yaw) * Math.sin(p.pitch);
    dz += ax * -Math.sin(p.yaw) + ay * -Math.cos(p.yaw) * Math.sin(p.pitch);
    dy += ay * Math.cos(p.pitch);
    const inv = 1 / Math.max(1e-6, Math.hypot(dx, dy, dz));
    dx *= inv;
    dy *= inv;
    dz *= inv;

    // the ball leaves the barrel at shoulder height (~1.40m), not at the eye line, so a
    // level shot arrives at torso height mid-range and only aimed-up fire finds heads
    const muzzleY = p.eyeY - 0.22;
    const mx = p.x + dx * 0.45;
    const my = muzzleY + dy * 0.45;
    const mz = p.z + dz * 0.45;

    const doubleMult = !pistol && this.doubleLoadReady ? 1.5 : 1.0;
    if (!pistol && this.doubleLoadReady) this.doubleLoadReady = false;
    const res = hitscan(
      this.world,
      this.hf,
      this.smoke,
      {
        ox: mx,
        oy: my,
        oz: mz,
        dx,
        dy,
        dz,
        torsoDmg: (pistol ? W.pistolDamageTorso : W.musketDamageTorso) * doubleMult,
        headDmg: (pistol ? W.pistolDamageHead : W.musketDamageHead) * doubleMult,
        limbDmg: (pistol ? W.pistolDamageTorso * 0.6 : W.musketDamageLimb) * doubleMult,
        crispM: pistol ? W.pistolCrispM : W.musketRangeCrispM,
        maxM: pistol ? W.pistolMaxM : W.musketRangeMaxM,
        minDmg: pistol ? 40 : W.musketMinDamage,
        muzzleMps: pistol ? W.pistolMuzzleMps : W.musketMuzzleMps,
        shooterSlot: p.slot,
        fromPlayer: true,
        faction: this.playerFaction,
        severPct: 0,
        shakoPct: 0,
        multiSever: 0,
        burstPct: 45,
      },
      this.shotRes,
    );

    this.events.push(EV.SHOT, mx, my, mz, p.slot, 1);
    this.events.push(EV.TRACER, mx, my, mz, res.x, res.y, res.z);
    this.smoke.add(mx, mz, pistol ? 0.35 : 0.85, 1.6);
    this.events.push(EV.SMOKE_PUFF, mx, my, mz, pistol ? 0.4 : 1.0);
    // faint powder grime specks on repeated firing
    this.events.push(EV.SPLATTER, 2, pistol ? 0.08 : 0.14);
    addTrauma(p, this.B.camera.musketTrauma * (pistol ? 0.6 : 1));
    this.recoil = 1;

    if (res.hit) {
      const G = this.B.gore;
      const pointBlank = res.dist <= G.pointBlankM;
      const before = this.world.sState[res.slot];
      const out = applyDamage(this.world, this.rng, this.events, this.budget, res.slot, res.zone, res.damage, res.x, res.y, res.z, true, {
        severPct: pointBlank ? G.pointBlankDismemberPct : pistol ? 0 : G.musketDismemberPct,
        shakoPct: pointBlank ? 0 : G.musketShakoPct,
        multiSever: 0,
        burstPct: 45,
      });
      if (out.killed && before === S_ALIVE) this.playerKills++;
      if (synced) {
        // Volley Sync: -14 enemy squad morale, +6 friendly
        shockMorale(this.world, 1 - this.playerFaction, res.x, res.z, 18, W.volleySyncMoraleEnemy, this.events, this.B);
        shockMorale(this.world, this.playerFaction, p.x, p.z, 18, W.volleySyncMoraleFriendly, this.events, this.B);
      }
    }

    // auto-start the next reload so a spent musket is never a soft lock
    if (gun.chambered === 0 && gun.reserve > 0) {
      const wavering = reloadTimeMult(this.world.sMorale[p.slot], this.B) > 1;
      const rMult = this.relicEffects().reloadTimeMult * this.dilemmaReloadMult;
      startReload(gun, synced, wavering, this.B, rMult);
    }
  }

  /** Set by the game each frame from `RMB` hold on the FIREARM slot. */
  adsHeld = false;
  /** 0..1 viewmodel recoil impulse, decayed by the render layer. */
  recoil = 0;

  private whisper(h: number): void {
    this.whispers.trigger(h, this.events);
  }

  /* ---------------------------------------------------------------- *
   * Volley director — drum, "FEU!", rayless cones
   * ---------------------------------------------------------------- */
  private stepVolleyDirector(dt: number): void {
    const W = this.B.weapons;
    const half = W.volleySyncWindowSec * 0.5;
    for (let f = 0; f < 2; f++) {
      this.volleyCd[f] -= dt;
      if (!this.drummed[f] && this.volleyCd[f] <= half && this.volleyCd[f] > 0) {
        this.drummed[f] = true;
        this.events.push(EV.DRUM, this.drumBeat++);
        if (f === this.playerFaction) {
          this.sync.arm(this.B);
          this.whisper(HINT.DRUM);
        }
      }
      if (this.volleyCd[f] > 0) continue;
      this.drummed[f] = false;

      const n = this.collectShooters(f);
      if (n < 3) {
        this.volleyCd[f] = 1.2;
        continue;
      }
      const target = this.pickVolleyTarget(f);
      if (target < 0) {
        this.volleyCd[f] = 0.8;
        continue;
      }

      const spec = this.volleySpec;
      spec.shooters = this.shooterScratch;
      spec.shooterCount = n;
      spec.targetX = this.world.sPosX[target];
      spec.targetY = this.world.sPosY[target];
      spec.targetZ = this.world.sPosZ[target];
      spec.faction = f;
      spec.fromPlayer = false;
      spec.torsoDmg = W.musketDamageTorso;
      spec.headDmg = W.musketDamageHead;
      spec.limbDmg = W.musketDamageLimb;
      spec.crispM = W.musketRangeCrispM;
      spec.maxM = W.aiMaxRangeM;
      spec.minDmg = W.musketMinDamage;
      spec.shakoPct = this.B.gore.musketShakoPct;

      let cx = 0;
      let cz = 0;
      for (let k = 0; k < n; k++) {
        cx += this.world.sPosX[this.shooterScratch[k]];
        cz += this.world.sPosZ[this.shooterScratch[k]];
      }
      cx /= n;
      cz /= n;
      const dist = Math.hypot(cx - spec.targetX, cz - spec.targetZ);
      spec.spreadDeg = dist < W.aiCloseM ? W.aiSpreadCloseDeg : W.aiSpreadBaseDeg;

      volleyCone(this.world, this.smoke, this.rng, this.events, this.budget, spec);

      // 6.5s AI reload with a 0.25s staggered ripple across ranks
      for (let k = 0; k < n; k++) {
        const i = this.shooterScratch[k];
        this.world.sChambered[i] = 0;
        this.world.sReload[i] = W.aiReloadSec + this.world.sRankIdx[i] * W.aiRippleSec;
      }
      this.events.push(EV.FEU, f, f === this.playerFaction ? 1 : 0);
      if (f === this.playerFaction) this.sync.feu(this.time, this.B);
      this.volleyCd[f] = W.aiReloadSec + 0.4;
    }
  }

  private collectShooters(f: number): number {
    const w = this.world;
    let n = 0;
    const px = this.player.x;
    const pz = this.player.z;
    // prefer troops near the player so the volley reads on screen
    for (let i = 0; i < w.sHigh && n < MAX_SHOOTERS_PER_VOLLEY; i++) {
      if (w.sState[i] !== S_ALIVE || w.sFaction[i] !== f) continue;
      if (w.sChambered[i] !== 1 || w.sReload[i] > 0 || w.sStagger[i] > 0) continue;
      if ((w.sLimb[i] & (1 << 3)) === 0) continue; // R_Arm gone -> cannot fire
      const d = Math.hypot(w.sPosX[i] - px, w.sPosZ[i] - pz);
      if (d > 85) continue;
      this.shooterScratch[n++] = i;
    }
    return n;
  }

  private pickVolleyTarget(f: number): number {
    const w = this.world;
    let cx = 0;
    let cz = 0;
    let n = 0;
    for (let i = 0; i < w.sHigh; i++) {
      if (w.sState[i] !== S_ALIVE || w.sFaction[i] !== f) continue;
      cx += w.sPosX[i];
      cz += w.sPosZ[i];
      n++;
    }
    if (n === 0) return -1;
    cx /= n;
    cz /= n;
    let best = -1;
    let bestD = this.B.weapons.aiMaxRangeM * this.B.weapons.aiMaxRangeM;
    for (let i = 0; i < w.sHigh; i++) {
      if (w.sState[i] !== S_ALIVE || w.sFaction[i] === f) continue;
      const dx = w.sPosX[i] - cx;
      const dz = w.sPosZ[i] - cz;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /* ---------------------------------------------------------------- *
   * Soldier bookkeeping
   * ---------------------------------------------------------------- */
  private stepSoldiers(dt: number): void {
    const w = this.world;
    for (let i = 0; i < w.sHigh; i++) {
      const st = w.sState[i];
      if (st === 0) continue;

      if (st === S_ALIVE) {
        // AI reload + melee cooldown countdown
        if (w.sReload[i] > 0) {
          w.sReload[i] = Math.max(0, w.sReload[i] - dt);
          if (w.sReload[i] === 0) w.sChambered[i] = 1;
        }
        if (w.sMeleeCd[i] > 0) w.sMeleeCd[i] = Math.max(0, w.sMeleeCd[i] - dt);
        if (w.sSpawnGrace[i] > 0 && i !== this.player.slot) w.sSpawnGrace[i] = Math.max(0, w.sSpawnGrace[i] - dt);
        if (w.sHitStop[i] !== 0) continue; // frozen: no animPhase advance

        // pick the pose
        let anim = w.sAnim[i];
        if (w.sMeleePhase[i] !== 0) anim = 3;
        else if (i === this.player.slot) anim = w.sHorse[i] >= 0 ? 6 : this.player.speed > 0.6 ? 1 : 0;
        else if (w.sHorse[i] >= 0) anim = 6;
        else if (w.sReload[i] > 0) anim = 2;
        else if (Math.abs(w.sVelX[i]) + Math.abs(w.sVelZ[i]) > 0.5) anim = 1;
        else anim = 0;
        if (anim !== w.sAnim[i]) {
          w.sAnim[i] = anim;
          if (anim !== 3) w.sPhase[i] = 0;
        }
        const clip = SOLDIER_CLIPS[w.sAnim[i]] ?? SOLDIER_CLIPS[0];
        w.sPhase[i] += dt / (16 / clip.fps);
        if (clip.loop) {
          if (w.sPhase[i] > 1) w.sPhase[i] -= 1;
        } else if (w.sPhase[i] > 1) w.sPhase[i] = 1;
        continue;
      }

      if (st === S_DYING) {
        w.sDeathAge[i] += dt;
        const clutch = w.sAnim[i] === 5;
        const clip = SOLDIER_CLIPS[w.sAnim[i]] ?? SOLDIER_CLIPS[4];
        w.sPhase[i] += dt / (16 / clip.fps);
        if (clip.loop && w.sPhase[i] > 1) w.sPhase[i] -= 1;
        if (clutch) {
          if (w.sDeathAge[i] >= 0) {
            w.sAnim[i] = 4;
            w.sPhase[i] = 0;
          }
        } else if (w.sPhase[i] >= 1) {
          w.settleCorpse(i);
          this.events.push(EV.BODY_FALL, w.sPosX[i], w.sPosY[i], w.sPosZ[i]);
        }
        continue;
      }

      if (st === S_CORPSE) {
        w.sDeathAge[i] += dt;
      }
    }

    // corpse eviction only once the 150 settled-corpse pool is actually full
    if (w.corpseCount > 150) {
      let guard = 0;
      while (w.corpseCount > 150 && guard++ < 8) {
        const evicted = w.evictCorpse(this.player.x, this.player.z, this.inFrustum);
        if (evicted < 0) break;
        this.events.push(EV.CORPSE_EVICT, evicted);
      }
    }
  }

  /** Horses at 0 HP collapse and throw their rider (1.0s dirt-skid). */
  private stepHorseDamage(): void {
    for (let i = 0; i < this.world.hHigh; i++) {
      if (this.world.hState[i] !== 1 || this.world.hHp[i] > 0) continue;
      damageHorse(this.world, i, 0, this.events, this.B);
      if (i === this.player.horse) {
        this.player.horse = -1;
        this.player.skidT = this.B.horses.skidSec;
        this.player.mount = "THROWN";
        addTrauma(this.player, 0.55);
      }
    }
  }

  /** Spawn scavengeable drops from the MUSKET_DROP events produced this tick. */
  private collectDrops(): void {
    const ev = this.events;
    for (let i = 0; i < ev.count; i++) {
      if (ev.kind[i] !== EV.MUSKET_DROP) continue;
      for (let k = 0; k < this.drops.length; k++) {
        const d = this.drops[k];
        if (!d.taken) continue;
        d.taken = false;
        d.kind = 0;
        d.x = ev.a[i];
        d.y = ev.b[i];
        d.z = ev.c[i];
        break;
      }
    }
  }

  /** Detect any friendly Core Marshal killed this tick -> pin corpse & trigger rumor contagion. */
  private detectMarshalFalls(): void {
    const ev = this.events;
    const end = ev.count;
    const pSide = this.playerFaction === 1 ? 1 : 0;
    for (let i = 0; i < end; i++) {
      if (ev.kind[i] !== EV.KILL) continue;
      const victim = ev.d[i] | 0;
      if (victim < 0 || victim >= this.world.maxSoldiers) continue;
      const mIdx = this.world.sMarshal[victim];
      if (mIdx < 0) continue;
      this.world.sPinned[victim] = 1;
      const vSide = this.world.sFaction[victim] === 1 ? 1 : 0;
      if (vSide === pSide) {
        this.spawnBatonDrop(ev.a[i], ev.b[i], ev.c[i], mIdx);
        this.contagion.triggerMarshalDown(ev.a[i], ev.c[i], mIdx, this.playerFaction, this.hasMassenaWatch, this.events, this.B);
      }
    }
  }

  /** Cannon impacts snap-shatter intact breakable props inside the splash radius. */
  private stepPropImpacts(fromEventIdx: number): void {
    if (this.props.count === 0) return;
    const ev = this.events;
    const end = ev.count;
    const splashR = this.B.weapons.cannonSplashM;
    const coreDmg = this.B.weapons.cannonCoreDamage;
    for (let i = fromEventIdx; i < end; i++) {
      if (ev.kind[i] !== EV.CANNON_IMPACT) continue;
      this.props.damageRadius(ev.a[i], ev.c[i], splashR, coreDmg, ev);
    }
  }

  /** Close-range blood splatter (<3m) whenever a body is struck right in front of the player. */
  private stepSplatterFromHits(): void {
    const ev = this.events;
    const end = ev.count;
    const px = this.player.x;
    const pz = this.player.z;
    for (let i = 0; i < end; i++) {
      if (ev.kind[i] !== EV.HIT) continue;
      const d = Math.hypot(ev.a[i] - px, ev.c[i] - pz);
      if (d < 3.0) {
        ev.push(EV.SPLATTER, 0, Math.min(1, 1 - d / 3.0 + 0.25));
      }
    }
  }

  private stepHints(): void {
    // [Tab] Map & Watch: first enemy volley that actually lands nearby
    if (!this.seenHints[HINT.MAP]) {
      const ev = this.events;
      for (let i = 0; i < ev.count; i++) {
        if (ev.kind[i] !== EV.VOLLEY) continue;
        if (ev.e[i] === this.playerFaction) continue;
        if (Math.hypot(ev.a[i] - this.player.x, ev.c[i] - this.player.z) > 60) continue;
        this.whisper(HINT.MAP);
        break;
      }
    }
    // [Z]/[X]/[C]: first time the player has three kills to their name
    if (!this.seenHints[HINT.ORDERS] && this.playerKills >= 3) this.whisper(HINT.ORDERS);
    // [E] Take: standing within 2.5m of a fallen musket or Marshal baton
    if (!this.seenHints[HINT.TAKE]) {
      for (let i = 0; i < this.drops.length; i++) {
        const d = this.drops[i];
        if (d.taken) continue;
        const dx = d.x - this.player.x;
        const dz = d.z - this.player.z;
        if (dx * dx + dz * dz <= 2.5 * 2.5) {
          this.whisper(HINT.TAKE);
          break;
        }
      }
    }
    // [H] Wipe Face: first blood / mud lens splatter
    if (!this.seenHints[HINT.WIPE]) {
      const ev = this.events;
      for (let i = 0; i < ev.count; i++) {
        const k = ev.kind[i];
        if (k === EV.PLAYER_HURT || (k === EV.SPLATTER && (ev.a[i] === 0 || ev.a[i] === 1))) {
          this.whisper(HINT.WIPE);
          break;
        }
      }
    }
  }

  /** Debug / F9: drop a canister barrage onto the enemy line. */
  spawnCanisterBarrage(count = 3): void {
    const target = this.pickVolleyTarget(this.playerFaction);
    if (target < 0) return;
    const gx = this.player.x - 40;
    const gz = this.player.z;
    for (let i = 0; i < count; i++) {
      const tx = this.world.sPosX[target] + this.rng.range(-6, 6);
      const tz = this.world.sPosZ[target] + this.rng.range(-6, 6);
      this.artillery.fire(gx, this.hf.heightAt(gx, gz) + 1, gz, tx, tz, this.hf, this.events);
    }
  }

  cameraShakeAt(time: number): ReturnType<typeof cameraShake> {
    return cameraShake(this.player, time, this.B);
  }

  cameraPose(): Readonly<SwoopCameraPose> {
    return this.possessor.cameraPose(this.world, this.player, this.B);
  }

  /** Debug / F9: trigger a Marshal fall + "THE MARSHAL IS DEAD!" contagion wave. */
  triggerMarshalFall(marshalIdx = 0): void {
    for (let i = 0; i < this.world.sHigh; i++) {
      if (this.world.sState[i] === S_ALIVE && this.world.sMarshal[i] === marshalIdx) {
        this.world.sHp[i] = 0;
        this.world.sState[i] = S_DYING;
        this.world.sAnim[i] = 4;
        this.world.sPhase[i] = 0;
        this.world.sPinned[i] = 1;
        this.spawnBatonDrop(this.world.sPosX[i], this.world.sPosY[i], this.world.sPosZ[i], marshalIdx);
        this.contagion.triggerMarshalDown(this.world.sPosX[i], this.world.sPosZ[i], marshalIdx, this.playerFaction, this.hasMassenaWatch, this.events, this.B);
        return;
      }
    }
    this.spawnBatonDrop(this.player.x + 2, this.player.y, this.player.z + 1.5, marshalIdx);
    this.contagion.triggerMarshalDown(this.player.x + 6, this.player.z + 4, marshalIdx, this.playerFaction, this.hasMassenaWatch, this.events, this.B);
  }

  /** Direct damage entry point for tests + admin buttons. */
  hurtPlayer(dmg: number, srcX = 0, srcZ = 0): void {
    damagePlayer(this.player, this.world, dmg, this.events, srcX, srcZ);
  }
}
