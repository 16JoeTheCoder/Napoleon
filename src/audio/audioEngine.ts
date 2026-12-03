// 16-Voice Partitioned Web Audio Engine:
//   * 4 un-stealable, un-ducked Player/UX buses:
//       0: SHOT_RELOAD | 1: HITMARK_PARRY | 2: BUGLE_WHISTLE | 3: MARSHAL_CUE
//   * 12 distance-stealing World buses routed through `worldDuckGain`
//   * 1 continuous distant battle-roar bed (ducks 40% on nearby cannon blasts)
//   * Permanent Marshal stinger subtraction (`muteMarshal(idx)`)
import { BALANCE } from "../data/balance";
import { EV, type EventRing } from "../sim/events";
import { ORDER } from "../sim/types";
import { VoiceBank, type BarkId } from "./voiceBank";

export const PLAYER_BUS = {
  SHOT_RELOAD: 0,
  HITMARK_PARRY: 1,
  BUGLE_WHISTLE: 2,
  MARSHAL_CUE: 3,
} as const;
export type PlayerBusId = (typeof PLAYER_BUS)[keyof typeof PLAYER_BUS];

export const PLAYER_BUS_COUNT = 4;
export const WORLD_VOICE_COUNT = 12;

export interface WorldVoiceSlot {
  index: number;
  endTime: number;
  dist: number;
  clip: string;
}

/**
 * Pure, headless-testable 16-voice partition & distance-stealing allocator.
 * Guarantees:
 *   - 4 Player/UX buses are NEVER stolen by World sounds and NEVER ducked.
 *   - 12 World voices steal ONLY the farthest active voice if the new sound is closer.
 *   - Cannon blasts within 45m duck the World bus by `cannonDuckPct` (40%).
 */
export class VoiceAllocator {
  readonly playerBusCount = PLAYER_BUS_COUNT;
  readonly worldSlots: WorldVoiceSlot[] = [];
  readonly mutedMarshals = new Set<number>();
  worldDuckGain = 1.0;
  private duckHoldSec = 0;

  constructor(worldCap = WORLD_VOICE_COUNT) {
    for (let i = 0; i < worldCap; i++) {
      this.worldSlots.push({ index: i, endTime: 0, dist: Infinity, clip: "" });
    }
  }

  /** Player/UX buses are un-stealable and always granted immediately. */
  allocatePlayerBus(bus: PlayerBusId): PlayerBusId {
    return bus;
  }

  /** Allocate a World voice slot at `now` for `durSec` at `dist` metres; returns slot index or -1 if rejected. */
  allocateWorld(now: number, durSec: number, dist: number, clip: string): number {
    const cap = Math.min(this.worldSlots.length, BALANCE.audio.maxWorldVoices);
    // 1. Prefer any finished / free slot
    for (let i = 0; i < cap; i++) {
      const s = this.worldSlots[i];
      if (now >= s.endTime) {
        s.endTime = now + durSec;
        s.dist = dist;
        s.clip = clip;
        return i;
      }
    }
    // 2. Otherwise steal the FARTHEST active slot strictly if the new sound is closer
    let farthest = -1;
    let farthestDist = dist;
    for (let i = 0; i < cap; i++) {
      const s = this.worldSlots[i];
      if (s.dist > farthestDist) {
        farthestDist = s.dist;
        farthest = i;
      }
    }
    if (farthest >= 0) {
      const s = this.worldSlots[farthest];
      s.endTime = now + durSec;
      s.dist = dist;
      s.clip = clip;
      return farthest;
    }
    return -1;
  }

  activeWorldCount(now: number): number {
    let n = 0;
    for (let i = 0; i < this.worldSlots.length; i++) {
      if (now < this.worldSlots[i].endTime) n++;
    }
    return n;
  }

  /** Nearby cannon blast ducks the World + Battle-Roar bus by `cannonDuckPct` (default 40%). */
  triggerCannonDuck(distToPlayer: number): number {
    if (distToPlayer > 45) return this.worldDuckGain;
    const duckFrac = Math.max(0, Math.min(0.85, BALANCE.audio.cannonDuckPct / 100));
    const proximity = Math.max(0.4, 1 - distToPlayer / 45);
    const target = 1 - duckFrac * proximity;
    if (target < this.worldDuckGain) this.worldDuckGain = target;
    this.duckHoldSec = 0.25;
    return this.worldDuckGain;
  }

  stepDuck(dt: number): number {
    if (this.duckHoldSec > 0) {
      this.duckHoldSec = Math.max(0, this.duckHoldSec - dt);
    } else if (this.worldDuckGain < 1.0) {
      this.worldDuckGain = Math.min(1.0, this.worldDuckGain + dt * 0.7);
    }
    return this.worldDuckGain;
  }

  /** Permanent audio subtraction: dead Marshal's signature cue is muted forever. */
  muteMarshal(marshalIdx: number): void {
    this.mutedMarshals.add(marshalIdx);
  }

  isMarshalMuted(marshalIdx: number): boolean {
    return this.mutedMarshals.has(marshalIdx);
  }
}

/* ------------------------------------------------------------------ *
 * Web Audio Engine
 * ------------------------------------------------------------------ */

const SFX_FILES: Record<string, string> = {
  musket: "audio/musket.wav",
  pistol: "audio/pistol.wav",
  cannon: "audio/cannon.wav",
  whistle: "audio/whistle.wav",
  parry: "audio/parry.wav",
  sabre_clash: "audio/sabre_clash.wav",
  bayonet_stab: "audio/bayonet_stab.wav",
  body_fall: "audio/body_fall.wav",
  dismember: "audio/dismember.wav",
  gore_hit: "audio/gore_hit.wav",
  splinter: "audio/splinter.wav",
  drum: "audio/drum.wav",
  bugle_1: "audio/bugle_1.wav",
  bugle_2: "audio/bugle_2.wav",
  bugle_3: "audio/bugle_3.wav",
  bugle_call: "audio/bugle_call.wav",
  reload_pour: "audio/reload_pour.wav",
  reload_ram: "audio/reload_ram.wav",
  reload_prime: "audio/reload_prime.wav",
  reload_ready: "audio/reload_ready.wav",
  step_mud: "audio/step_mud.wav",
  hoof: "audio/hoof.wav",
  neigh: "audio/neigh.wav",
  battle_roar: "audio/battle_roar.wav",
  lannes_horn: "audio/lannes_horn.wav",
  ney_whistle: "audio/ney_whistle.wav",
  davout_snare: "audio/davout_snare.wav",
  murat_spurs: "audio/murat_spurs.wav",
  massena_stomp: "audio/massena_stomp.wav",
  bernadotte_snap: "audio/bernadotte_snap.wav",
  cold_snare: "audio/cold_snare.wav",
};

const MARSHAL_STINGERS = [
  "lannes_horn",
  "ney_whistle",
  "davout_snare",
  "murat_spurs",
  "massena_stomp",
  "bernadotte_snap",
] as const;

const RELOAD_CLIPS = ["reload_pour", "reload_ram", "reload_prime", "reload_ready"] as const;

interface WorldNodePair {
  gain: GainNode;
  pan: StereoPannerNode | null;
  src: AudioBufferSourceNode | null;
}

export class AudioEngine {
  readonly allocator = new VoiceAllocator(WORLD_VOICE_COUNT);
  readonly voiceBank: VoiceBank;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private worldDuckNode: GainNode | null = null;
  private readonly playerBuses: Array<GainNode | null> = [null, null, null, null];
  private readonly worldNodes: WorldNodePair[] = [];
  private readonly buffers = new Map<string, AudioBuffer>();
  private roarSrc: AudioBufferSourceNode | null = null;
  private roarGain: GainNode | null = null;
  private unlocked = false;
  private lastThudAt = -1;
  private readonly baseUrl: string;

  constructor(baseUrl = import.meta.env.BASE_URL ?? "/") {
    this.baseUrl = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    this.voiceBank = new VoiceBank(this.baseUrl);
  }

  get available(): boolean {
    return this.ctx !== null && this.ctx.state !== "closed";
  }

  /** Must be called from a real user gesture (Enter Camp / Resume click). */
  unlock(): void {
    if (this.unlocked) {
      void this.ctx?.resume();
      return;
    }
    const AC = typeof AudioContext !== "undefined" ? AudioContext : undefined;
    if (!AC) return;
    try {
      const ctx = new AC();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = BALANCE.audio.masterVolume;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 4 un-stealable, un-ducked Player/UX buses directly to master
      for (let i = 0; i < PLAYER_BUS_COUNT; i++) {
        const g = ctx.createGain();
        g.gain.value = 1.0;
        g.connect(master);
        this.playerBuses[i] = g;
      }

      // World sidechain duck bus -> master
      const duck = ctx.createGain();
      duck.gain.value = 1.0;
      duck.connect(master);
      this.worldDuckNode = duck;

      // 12 pre-allocated World voice slots
      this.worldNodes.length = 0;
      for (let i = 0; i < WORLD_VOICE_COUNT; i++) {
        const g = ctx.createGain();
        g.gain.value = 1.0;
        const pan = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
        if (pan) {
          g.connect(pan);
          pan.connect(duck);
        } else {
          g.connect(duck);
        }
        this.worldNodes.push({ gain: g, pan, src: null });
      }

      // Continuous battle-roar bed bus (routed through worldDuckNode)
      this.roarGain = ctx.createGain();
      this.roarGain.gain.value = 0.16;
      this.roarGain.connect(duck);

      this.unlocked = true;
      void ctx.resume();
      void this.preloadAll(ctx);
    } catch {
      this.ctx = null;
    }
  }

  private async preloadAll(ctx: AudioContext): Promise<void> {
    void this.voiceBank.preload(ctx);
    const entries = Object.entries(SFX_FILES);
    await Promise.all(
      entries.map(async ([key, rel]) => {
        try {
          const r = await fetch(`${this.baseUrl}${rel}`);
          if (!r.ok) return;
          const arr = await r.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(key, buf);
          if (key === "battle_roar") this.startBattleRoar();
        } catch {
          // Non-fatal: synth fallback handles missing/unloaded clips
        }
      }),
    );
  }

  private startBattleRoar(): void {
    const ctx = this.ctx;
    const buf = this.buffers.get("battle_roar");
    if (!ctx || !buf || !this.roarGain || this.roarSrc) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(this.roarGain);
      src.start();
      this.roarSrc = src;
    } catch {
      // ignore
    }
  }

  setMasterVolume(v: number): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.5, v)), this.ctx.currentTime, 0.02);
    }
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  resume(): void {
    void this.ctx?.resume();
  }

  muteMarshal(idx: number): void {
    this.allocator.muteMarshal(idx);
  }

  /** Un-ducked, un-stealable 28ms 420Hz -> 110Hz hitmarker thud on Player Bus 1 (HITMARK_PARRY). */
  thud(kill = false): void {
    const ctx = this.ctx;
    const bus = this.playerBuses[PLAYER_BUS.HITMARK_PARRY];
    if (!ctx || !bus || ctx.state === "suspended") return;
    const now = ctx.currentTime;
    if (this.lastThudAt >= 0 && now - this.lastThudAt < 0.012) return;
    this.lastThudAt = now;

    const B = BALANCE.player;
    const dur = Math.max(0.005, B.thudMs / 1000);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(B.thudFromHz * (kill ? 1.06 : 1), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, B.thudToHz * (kill ? 0.9 : 1)), now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(kill ? 0.52 : 0.36, now + dur * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    osc.onended = (): void => {
      gain.disconnect();
      osc.disconnect();
    };
  }

  /** Play on one of the 4 un-stealable, un-ducked Player/UX buses. */
  playPlayer(busId: PlayerBusId, clip: string, volume = 0.85, rate = 1.0): void {
    const ctx = this.ctx;
    const bus = this.playerBuses[busId];
    if (!ctx || !bus || ctx.state === "suspended") return;
    this.allocator.allocatePlayerBus(busId);
    const buf = this.buffers.get(clip);
    if (!buf) return;
    const src = ctx.createBufferSource();
    const g = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate;
    g.gain.value = volume;
    src.connect(g);
    g.connect(bus);
    src.start(ctx.currentTime);
    src.onended = (): void => {
      g.disconnect();
      src.disconnect();
    };
  }

  playBark(id: BarkId, volume = 0.85): void {
    const ctx = this.ctx;
    const bus = this.playerBuses[PLAYER_BUS.MARSHAL_CUE];
    if (!ctx || !bus || ctx.state === "suspended") return;
    this.voiceBank.play(ctx, bus, id, volume);
  }

  playMarshalStinger(marshalIdx: number): void {
    if (this.allocator.isMarshalMuted(marshalIdx)) return;
    const clip = MARSHAL_STINGERS[marshalIdx] ?? "cold_snare";
    this.playPlayer(PLAYER_BUS.MARSHAL_CUE, clip, 0.9);
  }

  /** Play on one of the 12 distance-stealing World buses with stereo panning & distance rolloff. */
  playWorld(clip: string, wx: number, wz: number, px: number, pz: number, pyaw: number, maxDist = 110, baseVol = 0.85): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "suspended") return;
    const dx = wx - px;
    const dz = wz - pz;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist) return;

    const buf = this.buffers.get(clip);
    const dur = buf ? buf.duration : 0.35;
    const slotIdx = this.allocator.allocateWorld(ctx.currentTime, dur, dist, clip);
    if (slotIdx < 0 || !buf) return;

    const node = this.worldNodes[slotIdx];
    if (node.src) {
      try {
        node.src.stop();
        node.src.disconnect();
      } catch {
        // already stopped
      }
      node.src = null;
    }

    const atten = Math.max(0.04, 1 - dist / maxDist);
    node.gain.gain.setValueAtTime(baseVol * atten * atten, ctx.currentTime);
    if (node.pan && dist > 0.5) {
      // listener right vector = (cos(yaw), -sin(yaw))
      const rx = Math.cos(pyaw);
      const rz = -Math.sin(pyaw);
      const panVal = Math.max(-1, Math.min(1, (dx * rx + dz * rz) / dist));
      node.pan.pan.setValueAtTime(panVal, ctx.currentTime);
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + ((slotIdx * 0.037) % 0.12);
    src.connect(node.gain);
    src.start(ctx.currentTime);
    node.src = src;
    src.onended = (): void => {
      if (node.src === src) node.src = null;
      src.disconnect();
    };
  }

  /** Drain sim events into the 16-voice partitioned buses and update sidechain ducking. */
  consume(ev: EventRing, dt: number, px: number, pz: number, pyaw: number): void {
    let duckTriggered = false;
    for (let i = 0; i < ev.count; i++) {
      const k = ev.kind[i];
      switch (k) {
        case EV.HITMARK:
          this.thud(ev.a[i] === 1);
          break;
        case EV.PARRY:
          this.thud(true);
          this.playPlayer(PLAYER_BUS.HITMARK_PARRY, "parry", 0.95);
          break;
        case EV.SHOT:
          if (ev.e[i] === 1) {
            this.playPlayer(PLAYER_BUS.SHOT_RELOAD, "musket", 0.92);
          } else {
            this.playWorld("musket", ev.a[i], ev.c[i], px, pz, pyaw, 120, 0.58);
          }
          break;
        case EV.RELOAD_STAGE: {
          const st = Math.max(0, Math.min(3, ev.a[i] | 0));
          this.playPlayer(PLAYER_BUS.SHOT_RELOAD, RELOAD_CLIPS[st], ev.b[i] === 1 ? 0.95 : 0.68, ev.b[i] === 1 ? 1.15 : 1.0);
          break;
        }
        case EV.CANNON_WHISTLE:
          this.playPlayer(PLAYER_BUS.BUGLE_WHISTLE, "whistle", 0.72);
          break;
        case EV.CANNON_IMPACT: {
          const dist = ev.d[i];
          this.playWorld("cannon", ev.a[i], ev.c[i], px, pz, pyaw, 180, 1.0);
          if (dist < 45) {
            this.allocator.triggerCannonDuck(dist);
            duckTriggered = true;
          }
          break;
        }
        case EV.DRUM:
          this.playPlayer(PLAYER_BUS.BUGLE_WHISTLE, "drum", 0.7);
          break;
        case EV.FEU:
          if (ev.b[i] === 1) this.playBark("feu", 0.9);
          break;
        case EV.BUGLE: {
          const o = ev.a[i] | 0;
          const clip = o === ORDER.ADVANCE ? "bugle_1" : o === ORDER.HOLD ? "bugle_2" : o === ORDER.CHARGE ? "bugle_3" : "bugle_call";
          this.playPlayer(PLAYER_BUS.BUGLE_WHISTLE, clip, 0.85);
          if (o === ORDER.ADVANCE) this.playBark("en_avant", 0.75);
          else if (o === ORDER.HOLD) this.playBark("hold_the_line", 0.75);
          else if (o === ORDER.CHARGE) this.playBark("chargez", 0.8);
          break;
        }
        case EV.MARSHAL_DOWN:
          this.muteMarshal(ev.a[i] | 0);
          this.playBark("marshal_is_down", 0.95);
          break;
        case EV.STINGER:
          this.playMarshalStinger(ev.a[i] | 0);
          break;
        case EV.SEVER:
          this.playWorld("dismember", ev.a[i], ev.c[i], px, pz, pyaw, 45, 0.78);
          break;
        case EV.PROP_BREAK:
          this.playWorld("splinter", ev.a[i], ev.c[i], px, pz, pyaw, 75, 0.88);
          break;
        case EV.BODY_FALL:
          this.playWorld("body_fall", ev.a[i], ev.c[i], px, pz, pyaw, 28, 0.45);
          break;
        case EV.CLASH:
          this.playWorld("sabre_clash", ev.a[i], ev.c[i], px, pz, pyaw, 32, 0.7);
          break;
        case EV.STAB:
          this.playWorld("bayonet_stab", ev.a[i], ev.c[i], px, pz, pyaw, 26, 0.72);
          break;
        case EV.FOOTSTEP:
          this.playWorld("step_mud", ev.a[i], ev.c[i], px, pz, pyaw, 12, 0.28);
          break;
        case EV.HORSE_DOWN:
          this.playWorld("neigh", ev.a[i], ev.c[i], px, pz, pyaw, 60, 0.85);
          break;
        default:
          break;
      }
    }

    const duck = duckTriggered ? this.allocator.worldDuckGain : this.allocator.stepDuck(dt);
    if (this.worldDuckNode && this.ctx) {
      this.worldDuckNode.gain.setTargetAtTime(duck, this.ctx.currentTime, duckTriggered ? 0.015 : 0.12);
    }
  }

  dispose(): void {
    try {
      this.roarSrc?.stop();
    } catch {
      // ignore
    }
    this.roarSrc = null;
    for (const n of this.worldNodes) {
      try {
        n.src?.stop();
      } catch {
        // ignore
      }
      n.gain.disconnect();
      n.pan?.disconnect();
    }
    this.worldNodes.length = 0;
    for (const b of this.playerBuses) b?.disconnect();
    this.worldDuckNode?.disconnect();
    this.masterGain?.disconnect();
    void this.ctx?.close();
    this.ctx = null;
    this.unlocked = false;
  }
}
