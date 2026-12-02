// Zero-allocation event ring. stepSim() pushes; the game drains once per frame for
// render (gibs, decals, flashes), audio (voices) and UI (hitmarkers, whispers).
export const EV = {
  SHOT: 1, // a,b,c = muzzle pos, d = shooter slot (-1 player), e = isPlayer
  HIT: 2, // a,b,c = pos, d = victim slot, e = zone|killed<<4|fromPlayer<<5|severMask<<8, f = gibs|bursts<<8|decals<<16
  KILL: 3, // a,b,c = pos, d = victim slot, e = fromPlayer, f = faction
  PLAYER_HURT: 4, // a = dmg, b = srcX, c = srcZ, d = hpAfter
  CANNON_FIRE: 5, // a,b,c = battery pos
  CANNON_WHISTLE: 6, // a,b = target x,z, c = secondsToImpact
  CANNON_IMPACT: 7, // a,b,c = pos, d = distToPlayer
  VOLLEY: 8, // a,b,c = squad centre, d = squad id, e = faction, f = shooters
  PARRY: 9, // a,b,c = pos, d = attacker slot
  SEVER: 10, // a,b,c = pos, d = bone id, e = faction, f = velocity seed
  MUSKET_DROP: 11, // a,b,c = pos, d = slot
  RELOAD_STAGE: 12, // a = stage just completed, b = activeTrim(1/0)
  HORSE_MOUNT: 13, // a = horse idx
  HORSE_DOWN: 14, // a,b,c = pos, d = horse idx
  HITSTOP: 15, // a = seconds, b = isPlayerLocal
  ROUT: 16, // a,b,c = pos, d = squad
  BUGLE: 17, // a = call index
  DRUM: 18, // a = beat
  FEU: 19, // a = squad id, b = isPlayerSquad
  SHAKO: 20, // a,b,c = pos, d = faction
  PROP_BREAK: 21, // a,b,c = pos, d = prop idx
  FOOTSTEP: 22,
  HITMARK: 23, // a = 0 white / 1 kill
  WHISPER: 24, // a = hint id
  SUBTITLE: 25, // a = subtitle id
  MARSHAL_DOWN: 26, // a = marshal idx
  RALLY: 27,
  ORDER: 28, // a = 0 advance / 1 hold / 2 charge
  SPLATTER: 29, // a = kind 0 blood / 1 mud / 2 powder / 3 sleeve-wipe, b = amount 0..1 (or wipe seconds)
  BODY_FALL: 30, // a,b,c pos
  RELOAD_DONE: 31,
  EAGLE_GLINT: 32,
  UNHORSE: 33, // a = rider slot
  CORPSE_EVICT: 34,
  STINGER: 35, // a = marshal idx
  MORALE_SHOCK: 36,
  SMOKE_PUFF: 37, // a,b,c pos, d = amount
  CRATER: 38, // a,b,c pos, d = radius
  PLAYER_DEAD: 39,
  PLAYER_SPAWN: 40,
  CLASH: 41, // melee metal
  STAB: 42,
  SCAVENGE: 43,
  PICKUP: 44, // a = item kind
  TRACER: 45, // a,b,c = muzzle/origin, d,e,f = impact point
  MOUNT_DONE: 46, // a = horse idx, b = rider slot
  DISMOUNT_DONE: 47, // a = horse idx, b = rider slot
  VAULT: 48,
  STAMINA_OUT: 49,
  DRY_FIRE: 50, // a = weapon id
  SPUR: 51, // a = horse idx, b = gait
  EAGLE_TAKEN: 52, // a = carrier slot
  CANNON_SHELL: 53, // a,b,c = muzzle, d,e,f = target
} as const;

export class EventRing {
  readonly cap: number;
  count = 0;
  dropped = 0;
  kind: Uint8Array;
  a: Float32Array;
  b: Float32Array;
  c: Float32Array;
  d: Float32Array;
  e: Float32Array;
  f: Float32Array;

  constructor(cap = 1024) {
    this.cap = cap;
    this.kind = new Uint8Array(cap);
    this.a = new Float32Array(cap);
    this.b = new Float32Array(cap);
    this.c = new Float32Array(cap);
    this.d = new Float32Array(cap);
    this.e = new Float32Array(cap);
    this.f = new Float32Array(cap);
  }

  push(kind: number, a = 0, b = 0, c = 0, d = 0, e = 0, f = 0): void {
    if (this.count >= this.cap) {
      this.dropped++;
      return;
    }
    const i = this.count++;
    this.kind[i] = kind;
    this.a[i] = a;
    this.b[i] = b;
    this.c[i] = c;
    this.d[i] = d;
    this.e[i] = e;
    this.f[i] = f;
  }

  clear(): void {
    this.count = 0;
  }

  /** Count events of a kind (tests). */
  countKind(kind: number): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) if (this.kind[i] === kind) n++;
    return n;
  }
}
