import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ENV } from "./env";
import { VM_FRAG, VM_VERT } from "./shaders/terrain.glsl";
import { MELEE_KIND, MELEE_PHASE, SLOT, SPECIAL, WEAPON } from "../sim/types";
import type { ReloadStageName } from "../sim/types";

/**
 * First-person viewmodel. There is deliberately NO static crosshair anywhere in the
 * project: the iron sights on the musket / pistol ARE the aiming reference, so the sight
 * line is authored exactly on the local +Y offset that the ADS pose cancels to zero.
 *
 * Geometry is built procedurally in CAMERA space (+Z = down the barrel toward the target,
 * +Y = up, origin at the trigger grip). Authoring it here instead of re-using the world
 * `vm_*` props keeps the sight line exact across the Blender -> glTF axis conversion and
 * costs one merged draw call per held item.
 */

export interface VmInput {
  slot: number;
  weaponId: number;
  special: number;
  ads: boolean;
  reloading: boolean;
  reloadStage: number;
  reloadProgress: number;
  meleePhase: number;
  meleeProgress: number;
  meleeKind: number;
  /** seconds remaining of the 0.35s `H` sleeve-wipe */
  wipeT: number;
  bob: number;
  speed: number;
  /** 0..1 recoil impulse */
  recoil: number;
  /** entity-local hit-stop freezes the viewmodel only */
  frozen: boolean;
  /** smoothed look rates for weapon sway */
  yawRate: number;
  pitchRate: number;
  mounted: boolean;
}

export const IDLE_VM: VmInput = {
  slot: SLOT.FIREARM,
  weaponId: WEAPON.MUSKET,
  special: SPECIAL.WHISTLE,
  ads: false,
  reloading: false,
  reloadStage: 4,
  reloadProgress: 0,
  meleePhase: MELEE_PHASE.IDLE,
  meleeProgress: 0,
  meleeKind: MELEE_KIND.BAYONET,
  wipeT: 0,
  bob: 0,
  speed: 0,
  recoil: 0,
  frozen: false,
  yawRate: 0,
  pitchRate: 0,
  mounted: false,
};

const WIPE_SEC = 0.35;

/* ------------------------------------------------------------------ *
 * palette-cell geometry builder
 * ------------------------------------------------------------------ */

/** Palette cell centres (16x16 grid, flipY=false): [col,row] -> uv. */
const CELL = {
  COAT: [0, 0],
  SKIN: [5, 0],
  BRASS: [7, 0],
  WOOD: [8, 0],
  STEEL: [9, 0],
  BOOT: [10, 0],
  CRIMSON: [14, 0],
  COLLAR: [0, 1],
} as const;
type CellName = keyof typeof CELL;

function uvOf(c: CellName): [number, number] {
  const [col, row] = CELL[c];
  return [(col + 0.5) / 16, (row + 0.5) / 16];
}

type PartSpec = [w: number, h: number, d: number, x: number, y: number, z: number, c: CellName];

function part(w: number, h: number, d: number, x: number, y: number, z: number, c: CellName): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const [u, v] = uvOf(c);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  g.translate(x, y, z);
  return g;
}

function build(parts: PartSpec[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((p) => part(p[0], p[1], p[2], p[3], p[4], p[5], p[6])), false);
  if (!merged) throw new Error("playerViewmodel: merge failed");
  merged.computeBoundingSphere();
  return merged;
}

/** Charleville musket. Rear + front sight tops sit at y = +0.058 above the grip. */
const MUSKET_PARTS: PartSpec[] = [
  [0.05, 0.075, 0.62, 0, 0.0, 0.16, "WOOD"],
  [0.05, 0.13, 0.2, 0, -0.045, -0.22, "WOOD"],
  [0.028, 0.028, 0.66, 0, 0.012, 0.78, "STEEL"],
  [0.016, 0.016, 0.42, 0, 0.02, 1.3, "STEEL"],
  [0.04, 0.04, 0.03, 0, 0.005, 0.5, "BRASS"],
  [0.04, 0.04, 0.03, 0, 0.008, 0.95, "BRASS"],
  [0.02, 0.06, 0.1, 0.032, 0.0, 0.06, "BRASS"],
  [0.012, 0.028, 0.02, 0, 0.045, 0.46, "STEEL"],
  [0.01, 0.024, 0.014, 0, 0.045, 1.08, "STEEL"],
  [0.012, 0.02, 0.07, 0, -0.05, 0.02, "BRASS"],
];
const MUSKET_SIGHT_Y = 0.058;

const PISTOL_PARTS: PartSpec[] = [
  [0.035, 0.11, 0.05, 0, -0.05, -0.01, "WOOD"],
  [0.028, 0.028, 0.26, 0, 0.02, 0.14, "STEEL"],
  [0.03, 0.05, 0.08, 0.02, 0.0, 0.03, "BRASS"],
  [0.008, 0.02, 0.012, 0, 0.04, 0.25, "STEEL"],
];
const PISTOL_SIGHT_Y = 0.05;

const SABRE_PARTS: PartSpec[] = [
  [0.035, 0.1, 0.12, 0, -0.02, -0.02, "BOOT"],
  [0.05, 0.06, 0.1, 0.02, 0.0, 0.02, "BRASS"],
  [0.014, 0.04, 0.8, 0, 0.01, 0.5, "STEEL"],
  [0.01, 0.02, 0.12, 0, 0.02, 0.95, "STEEL"],
];

const SPYGLASS_PARTS: PartSpec[] = [
  [0.05, 0.05, 0.26, 0, 0, 0.1, "BRASS"],
  [0.04, 0.04, 0.24, 0, 0, 0.34, "WOOD"],
  [0.045, 0.045, 0.02, 0, 0, 0.47, "STEEL"],
];

const BATON_PARTS: PartSpec[] = [
  [0.028, 0.028, 0.4, 0, 0, 0.16, "BOOT"],
  [0.05, 0.05, 0.05, 0, 0, 0.38, "BRASS"],
];

/** Forearm + cuff + hand, origin at the elbow, reaching along +Z. */
const SLEEVE_PARTS: PartSpec[] = [
  [0.09, 0.09, 0.36, 0, 0, 0.14, "COAT"],
  [0.1, 0.1, 0.06, 0, 0, 0.34, "COLLAR"],
  [0.07, 0.08, 0.1, 0, 0, 0.4, "SKIN"],
];

/* ------------------------------------------------------------------ *
 * poses (camera space; -Z is forward, so all z are negative)
 * ------------------------------------------------------------------ */

interface Poses {
  pos: [number, number, number];
  rot: [number, number, number];
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

function mixPose(a: Poses, b: Poses, t: number, out: Poses): Poses {
  const k = clamp01(t);
  out.pos[0] = lerp(a.pos[0], b.pos[0], k);
  out.pos[1] = lerp(a.pos[1], b.pos[1], k);
  out.pos[2] = lerp(a.pos[2], b.pos[2], k);
  out.rot[0] = lerp(a.rot[0], b.rot[0], k);
  out.rot[1] = lerp(a.rot[1], b.rot[1], k);
  out.rot[2] = lerp(a.rot[2], b.rot[2], k);
  return out;
}

function copyPose(src: Poses, out: Poses): Poses {
  out.pos[0] = src.pos[0];
  out.pos[1] = src.pos[1];
  out.pos[2] = src.pos[2];
  out.rot[0] = src.rot[0];
  out.rot[1] = src.rot[1];
  out.rot[2] = src.rot[2];
  return out;
}

function apply(node: THREE.Object3D, p: Poses): void {
  node.position.set(p.pos[0], p.pos[1], p.pos[2]);
  node.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
}

/** Hip / iron-sight poses. The ADS y cancels the sight offset so the notch sits on-axis. */
const MUSKET_HIP: Poses = { pos: [0.14, -0.14, -0.26], rot: [0.03, 0.06, 0.04] };
const MUSKET_ADS: Poses = { pos: [0, -MUSKET_SIGHT_Y, -0.22], rot: [0, 0, 0] };
const PISTOL_HIP: Poses = { pos: [0.13, -0.13, -0.24], rot: [0.04, 0.06, 0.03] };
const PISTOL_ADS: Poses = { pos: [0, -PISTOL_SIGHT_Y, -0.22], rot: [0, 0, 0] };
const SABRE_HIP: Poses = { pos: [0.18, -0.17, -0.24], rot: [0.5, 0.12, -0.3] };
const SPYGLASS_UP: Poses = { pos: [0.03, -0.03, -0.22], rot: [0, 0, 0] };
const BATON_HIP: Poses = { pos: [0.16, -0.16, -0.24], rot: [0.3, 0.1, -0.4] };
const RIGHT_ARM: Poses = { pos: [0.12, -0.2, -0.12], rot: [0.25, 0.12, 0.25] };
const RIGHT_ARM_ADS: Poses = { pos: [0.05, -0.11, -0.11], rot: [0.12, 0.03, 0.08] };
const LEFT_ARM_READY: Poses = { pos: [-0.1, -0.16, -0.3], rot: [0.15, -0.15, -0.25] };
const LEFT_ARM_DOWN: Poses = { pos: [-0.16, -0.3, -0.18], rot: [0.55, -0.2, -0.4] };

export class PlayerViewmodel {
  readonly root = new THREE.Group();
  readonly material: THREE.ShaderMaterial;
  private readonly sway = new THREE.Group();
  private readonly weaponPivot = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly meshes: Record<string, THREE.Mesh> = {};
  private adsT = 0;
  private swayX = 0;
  private swayY = 0;
  private recoilVis = 0;

  constructor(palette: THREE.Texture) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VM_VERT,
      fragmentShader: VM_FRAG,
      uniforms: { uPalette: { value: palette }, ...ENV },
      side: THREE.FrontSide,
      depthTest: false,
      depthWrite: false,
    });

    const geos: Record<string, THREE.BufferGeometry> = {
      musket: build(MUSKET_PARTS),
      pistol: build(PISTOL_PARTS),
      sabre: build(SABRE_PARTS),
      spyglass: build(SPYGLASS_PARTS),
      baton: build(BATON_PARTS),
      sleeve: build(SLEEVE_PARTS),
    };
    for (const key of Object.keys(geos)) {
      const m = new THREE.Mesh(geos[key], this.material);
      m.name = key;
      m.frustumCulled = false;
      m.renderOrder = 999;
      m.visible = false;
      this.meshes[key] = m;
    }
    const leftArm = new THREE.Mesh(geos.sleeve, this.material);
    leftArm.name = "sleeve_left";
    leftArm.frustumCulled = false;
    leftArm.renderOrder = 999;
    this.meshes.sleeve_left = leftArm;

    for (const key of ["musket", "pistol", "sabre", "spyglass", "baton"]) this.weaponPivot.add(this.meshes[key]);
    this.rightArmPivot.add(this.meshes.sleeve);
    this.leftArmPivot.add(leftArm);

    this.sway.add(this.weaponPivot);
    this.sway.add(this.rightArmPivot);
    this.sway.add(this.leftArmPivot);
    this.root.add(this.sway);
  }

  /** Called once per frame AFTER the sim tick. Never advances while hit-stop is active. */
  update(dt: number, input: VmInput): void {
    if (!input.frozen && dt > 0) {
      const adsTarget = input.ads && input.slot === SLOT.FIREARM ? 1 : 0;
      this.adsT += (adsTarget - this.adsT) * Math.min(1, 14 * dt);
      this.recoilVis += (input.recoil - this.recoilVis) * Math.min(1, 22 * dt);
      this.swayX += (input.yawRate - this.swayX) * Math.min(1, 9 * dt);
      this.swayY += (input.pitchRate - this.swayY) * Math.min(1, 9 * dt);
    }

    const showMusket = input.slot === SLOT.FIREARM && input.weaponId === WEAPON.MUSKET;
    const showPistol = input.slot === SLOT.FIREARM && input.weaponId === WEAPON.PISTOL;
    const showSabre = input.slot === SLOT.MELEE;
    const showSpy = input.slot === SLOT.SPECIAL && input.special === SPECIAL.SPYGLASS;
    const showBaton = input.slot === SLOT.SPECIAL && input.special === SPECIAL.BATON;
    this.meshes.musket.visible = showMusket;
    this.meshes.pistol.visible = showPistol;
    this.meshes.sabre.visible = showSabre;
    this.meshes.spyglass.visible = showSpy;
    this.meshes.baton.visible = showBaton;
    this.meshes.sleeve.visible = !showSpy;
    this.meshes.sleeve_left.visible = true;

    const pose = tmpPoseA;
    const poseB = tmpPoseB;
    const ads = this.adsT;

    if (showSabre) {
      copyPose(SABRE_HIP, pose);
      this.applyMelee(pose, input, SABRE_HIP);
    } else if (showSpy) {
      copyPose(SPYGLASS_UP, pose);
    } else if (showBaton) {
      copyPose(BATON_HIP, pose);
    } else if (showPistol) {
      mixPose(PISTOL_HIP, PISTOL_ADS, ads, pose);
      if (input.meleePhase !== MELEE_PHASE.IDLE) this.applyThrust(pose, input, 0.12);
    } else {
      mixPose(MUSKET_HIP, MUSKET_ADS, ads, pose);
      if (input.meleePhase !== MELEE_PHASE.IDLE && input.meleeKind === MELEE_KIND.BAYONET) {
        this.applyThrust(pose, input, 0.22);
      } else if (input.meleePhase !== MELEE_PHASE.IDLE) {
        this.applyMelee(pose, input, MUSKET_HIP);
      }
      if (input.reloading) this.applyReload(pose, input);
    }

    const rc = this.recoilVis;
    pose.pos[2] += rc * 0.05;
    pose.pos[1] += rc * 0.01;
    pose.rot[0] -= rc * 0.12;

    const speedK = clamp01(input.speed / 6.4);
    const bobY = Math.sin(input.bob * 2.05) * 0.0085 * speedK;
    const bobX = Math.cos(input.bob * 1.02) * 0.006 * speedK;
    pose.pos[1] += bobY;
    pose.pos[0] += bobX;

    if (input.mounted) {
      pose.pos[1] -= 0.03;
      pose.rot[2] += 0.08;
    }

    apply(this.weaponPivot, pose);

    mixPose(RIGHT_ARM, RIGHT_ARM_ADS, ads, poseB);
    if (input.reloading) {
      poseB.pos[1] -= 0.04;
      poseB.pos[2] -= 0.02;
    }
    apply(this.rightArmPivot, poseB);
    this.updateLeftArm(input, ads);

    this.sway.position.set(-this.swayX * 0.012, this.swayY * 0.012 + bobY * 0.4, 0);
    this.sway.rotation.set(this.swayY * 0.05, -this.swayX * 0.05, this.swayX * 0.02);
  }

  /**
   * Musket reload choreography: the piece drops out of the shoulder for POUR, further for
   * RAM, tilts to the pan for PRIME and returns on READY. An interrupted reload leaves the
   * pose wherever the preserved stage ended, which is what makes a resumed reload read.
   */
  private applyReload(pose: Poses, input: VmInput): void {
    const p = sstep(input.reloadProgress);
    const st = input.reloadStage;
    let tilt = 0;
    let drop = 0;
    let lateral = 0;
    if (st === 0) {
      tilt = lerp(0, -0.8, p);
      drop = lerp(0, -0.1, p);
      lateral = lerp(0, -0.06, p);
    } else if (st === 1) {
      tilt = lerp(-0.8, -1.02, Math.sin(p * Math.PI));
      drop = -0.12;
      lateral = -0.06;
    } else if (st === 2) {
      tilt = lerp(-1.02, -0.45, p);
      drop = lerp(-0.12, -0.06, p);
      lateral = lerp(-0.06, -0.03, p);
    } else {
      tilt = lerp(-0.45, 0, p);
      drop = lerp(-0.06, 0, p);
      lateral = lerp(-0.03, 0, p);
    }
    pose.rot[0] += tilt;
    pose.rot[2] += tilt * 0.16;
    pose.pos[1] += drop;
    pose.pos[0] += lateral;
    pose.pos[2] += 0.03 * Math.abs(tilt);
  }

  /** Support hand: cartridge / ramrod choreography during reload, face-wipe during `H`. */
  private updateLeftArm(input: VmInput, ads: number): void {
    const node = this.leftArmPivot;
    const pose = tmpPoseC;

    if (input.wipeT > 0) {
      const t = clamp01(1 - input.wipeT / WIPE_SEC);
      const sweep = Math.sin(t * Math.PI);
      pose.pos[0] = lerp(-0.5, 0.5, t);
      pose.pos[1] = -0.08 + sweep * 0.05;
      pose.pos[2] = -0.14 - sweep * 0.04;
      pose.rot[0] = 0.1;
      pose.rot[1] = lerp(0.5, -0.5, t);
      pose.rot[2] = lerp(-0.5, 0.5, t);
      node.scale.setScalar(1 + sweep * 0.5);
      apply(node, pose);
      return;
    }
    node.scale.setScalar(1);

    if (input.reloading && input.slot === SLOT.FIREARM && input.weaponId === WEAPON.MUSKET) {
      const p = input.reloadProgress;
      const st = input.reloadStage;
      copyPose(LEFT_ARM_DOWN, pose);
      if (st === 0) {
        pose.pos[0] = lerp(-0.22, -0.05, sstep(p * 1.6));
        pose.pos[1] = lerp(-0.34, -0.16, sstep(p * 1.6));
        pose.pos[2] = lerp(-0.14, -0.3, sstep(p * 1.6));
        pose.rot[0] = lerp(0.6, 0.15, sstep(p));
      } else if (st === 1) {
        const stroke = Math.sin(p * Math.PI * 2);
        pose.pos[0] = -0.03;
        pose.pos[1] = -0.16;
        pose.pos[2] = -0.36 + stroke * 0.14;
        pose.rot[0] = 0.06;
        pose.rot[1] = -0.04;
        pose.rot[2] = -0.05;
      } else if (st === 2) {
        pose.pos[0] = lerp(-0.05, 0.02, sstep(p));
        pose.pos[1] = -0.14;
        pose.pos[2] = -0.26;
        pose.rot[0] = 0.2;
        pose.rot[1] = 0.35;
        pose.rot[2] = 0.1;
      } else {
        copyPose(LEFT_ARM_READY, pose);
        pose.pos[1] += 0.02 * sstep(p);
      }
      apply(node, pose);
      return;
    }

    mixPose(LEFT_ARM_DOWN, LEFT_ARM_READY, ads, pose);
    if (input.slot === SLOT.MELEE || input.slot === SLOT.SPECIAL) mixPose(pose, LEFT_ARM_DOWN, 0.7, pose);
    if (input.meleePhase !== MELEE_PHASE.IDLE) pose.pos[2] -= 0.04;
    apply(node, pose);
  }

  /** Bayonet thrust / pistol punch: a straight punch along the barrel axis. */
  private applyThrust(pose: Poses, input: VmInput, depth: number): void {
    const t = this.swingCurve(input);
    pose.pos[2] -= depth * t;
    pose.pos[1] += 0.01 * t;
    pose.rot[0] += 0.06 * t;
  }

  /** Sabre slash: wind up right, cut diagonally down-left, recover. */
  private applyMelee(pose: Poses, input: VmInput, base: Poses): void {
    const phase = input.meleePhase;
    const p = input.meleeProgress;
    if (phase === MELEE_PHASE.WINDUP) {
      const k = sstep(p);
      pose.rot[2] = lerp(pose.rot[2], base.rot[2] - 1.0, k);
      pose.rot[1] = lerp(pose.rot[1], base.rot[1] + 0.7, k);
      pose.pos[0] = lerp(pose.pos[0], base.pos[0] + 0.1, k);
      pose.pos[1] = lerp(pose.pos[1], base.pos[1] + 0.07, k);
    } else if (phase === MELEE_PHASE.ACTIVE) {
      const k = sstep(p);
      pose.rot[2] = lerp(base.rot[2] - 1.0, base.rot[2] + 1.3, k);
      pose.rot[1] = lerp(base.rot[1] + 0.7, base.rot[1] - 1.0, k);
      pose.pos[0] = lerp(base.pos[0] + 0.1, base.pos[0] - 0.22, k);
      pose.pos[1] = lerp(base.pos[1] + 0.07, base.pos[1] - 0.09, k);
      pose.pos[2] = lerp(base.pos[2], base.pos[2] - 0.12, Math.sin(k * Math.PI));
    } else if (phase === MELEE_PHASE.RECOVERY) {
      const k = sstep(p);
      pose.rot[2] = lerp(base.rot[2] + 1.3, base.rot[2], k);
      pose.rot[1] = lerp(base.rot[1] - 1.0, base.rot[1], k);
      pose.pos[0] = lerp(base.pos[0] - 0.22, base.pos[0], k);
      pose.pos[1] = lerp(base.pos[1] - 0.09, base.pos[1], k);
    }
  }

  /** 0 at windup start, 1 at the strike, back to 0 through recovery. */
  private swingCurve(input: VmInput): number {
    switch (input.meleePhase) {
      case MELEE_PHASE.WINDUP:
        return -0.35 * sstep(input.meleeProgress);
      case MELEE_PHASE.ACTIVE:
        return sstep(input.meleeProgress * 1.4);
      case MELEE_PHASE.RECOVERY:
        return 1 - sstep(input.meleeProgress);
      default:
        return 0;
    }
  }

  /** Name of the reload stage in flight, for the HUD's diegetic callout. */
  static stageLabel(input: VmInput): ReloadStageName | "" {
    if (!input.reloading) return "";
    const names: ReloadStageName[] = ["POUR", "RAM", "PRIME", "READY"];
    return names[Math.min(3, Math.max(0, input.reloadStage))];
  }

  reupload(): void {
    this.material.needsUpdate = true;
  }

  dispose(): void {
    this.material.dispose();
    for (const key of Object.keys(this.meshes)) this.meshes[key].geometry.dispose();
  }
}

const tmpPoseA: Poses = { pos: [0, 0, 0], rot: [0, 0, 0] };
const tmpPoseB: Poses = { pos: [0, 0, 0], rot: [0, 0, 0] };
const tmpPoseC: Poses = { pos: [0, 0, 0], rot: [0, 0, 0] };
