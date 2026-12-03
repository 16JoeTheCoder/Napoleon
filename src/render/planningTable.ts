// Auto-scaled 1:400 3D Command Tent Planning Table:
//   * Miniature terrain relief built from the live 240m x 240m Heightfield (240m -> 0.60m exact 1:400)
//   * 6 clickable brass tack sockets (TacticalNode[]) with raycasting & selection highlight
//   * Living Marshal table wrestling (each Core Bestie animates their distinct habit)
//   * Permanent black-ribboned baton resting on any dead/defected friend's empty spot
//   * Wax-Seal Launch Stamp animation & shell-dust tent tremor (Battles 5-7)
import * as THREE from "three";
import {
  activeReplacements,
  CORE_MARSHAL_IDS,
  CORE_MARSHALS,
  type TentHabit,
} from "../data/marshals";
import type { Heightfield } from "../sim/terrain";
import type { CoreMarshalId, MarshalStatus } from "../sim/types";

export const TABLE_SCALE = 1 / 400; // 240m -> 0.60m exact
export const TABLE_TOP_Y = 0.86;

export interface TacticalTack {
  id: number;
  name: string;
  worldX: number;
  worldZ: number;
  owner: "FRENCH" | "ENEMY" | "CONTESTED";
}

interface MarshalPiece {
  id: CoreMarshalId;
  habit: TentHabit;
  mesh: THREE.Mesh;
  baton: THREE.Group;
  baseX: number;
  baseZ: number;
  targetX: number;
  targetZ: number;
  phase: number;
  status: MarshalStatus;
}

export class PlanningTable3D {
  readonly root = new THREE.Group();
  readonly tableGroup = new THREE.Group();
  readonly tacks: THREE.Mesh[] = [];
  private tackData: TacticalTack[] = [];
  private pieces: MarshalPiece[] = [];
  private terrainMesh: THREE.Mesh | null = null;
  private sealMesh: THREE.Mesh;
  private lanternLight: THREE.PointLight;
  private dustPoints: THREE.Points;
  private dustVel: Float32Array;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  selectedTack = -1;
  hoverTack = -1;
  shellShake = false;
  private time = 0;
  private waxStampAnim = 0;
  private stampActive = false;

  constructor() {
    this.root.name = "PlanningTable3D";
    this.root.visible = false;
    this.root.add(this.tableGroup);

    // ---- Command Tent backdrop canopy
    const tentMat = new THREE.MeshLambertMaterial({ color: 0x3b2f21, side: THREE.DoubleSide });
    const tentGeo = new THREE.CylinderGeometry(2.6, 3.0, 2.5, 8, 1, true);
    const tentWall = new THREE.Mesh(tentGeo, tentMat);
    tentWall.position.set(0, 1.25, 0);
    this.root.add(tentWall);

    // ---- Heavy oak table slab & 4 legs
    const woodMat = new THREE.MeshLambertMaterial({ color: 0x4b311c });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.88), woodMat);
    slab.position.set(0, TABLE_TOP_Y - 0.04, 0);
    this.tableGroup.add(slab);

    const legGeo = new THREE.BoxGeometry(0.08, TABLE_TOP_Y - 0.08, 0.08);
    for (const [lx, lz] of [
      [-0.5, -0.36],
      [0.5, -0.36],
      [-0.5, 0.36],
      [0.5, 0.36],
    ]) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, (TABLE_TOP_Y - 0.08) * 0.5, lz);
      this.tableGroup.add(leg);
    }

    // ---- Parchment map border around the 0.60m x 0.60m relief
    const mapMat = new THREE.MeshLambertMaterial({ color: 0xd9c393 });
    const mapSheet = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.006, 0.72), mapMat);
    mapSheet.position.set(0, TABLE_TOP_Y + 0.003, 0);
    this.tableGroup.add(mapSheet);

    // ---- Wax-Seal Launch Stamp (corner of the table)
    const sealMat = new THREE.MeshLambertMaterial({ color: 0x8d1c1c });
    this.sealMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.02, 12), sealMat);
    this.sealMesh.position.set(0.45, TABLE_TOP_Y + 0.015, 0.28);
    this.tableGroup.add(this.sealMesh);

    // ---- Warm Command Tent lantern + ambient fill
    this.lanternLight = new THREE.PointLight(0xffd28a, 1.8, 6.0);
    this.lanternLight.position.set(0.1, 2.05, 0.05);
    this.root.add(this.lanternLight);

    const amb = new THREE.AmbientLight(0x7c6850, 0.65);
    this.root.add(amb);

    // ---- Tent shell-dust particles (shaken loose during Battles 5-7)
    const dustCount = 48;
    const dustPos = new Float32Array(dustCount * 3);
    this.dustVel = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = ((i * 73) % 100) / 100 * 1.4 - 0.7;
      dustPos[i * 3 + 1] = TABLE_TOP_Y + 0.1 + ((i * 37) % 100) / 100 * 1.1;
      dustPos[i * 3 + 2] = ((i * 53) % 100) / 100 * 1.0 - 0.5;
      this.dustVel[i] = 0.08 + ((i * 19) % 10) * 0.012;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: 0xc9b27a, size: 0.012, transparent: true, opacity: 0.55 }),
    );
    this.root.add(this.dustPoints);

    // ---- Build 6 reusable brass tack sockets
    const tackGeo = new THREE.CylinderGeometry(0.014, 0.008, 0.04, 10);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshLambertMaterial({ color: 0xc9a23a });
      const tack = new THREE.Mesh(tackGeo, mat);
      tack.userData.tackIndex = i;
      this.tableGroup.add(tack);
      this.tacks.push(tack);
    }

    // ---- Build 6 Marshal wooden troop blocks + permanent black-ribboned batons
    const blockGeo = new THREE.BoxGeometry(0.036, 0.024, 0.052);
    for (let i = 0; i < CORE_MARSHAL_IDS.length; i++) {
      const id = CORE_MARSHAL_IDS[i];
      const def = CORE_MARSHALS[id];
      const mat = new THREE.MeshLambertMaterial({ color: def.coatHex });
      const mesh = new THREE.Mesh(blockGeo, mat);
      const bx = -0.22 + (i % 3) * 0.22;
      const bz = i < 3 ? 0.18 : 0.26;
      mesh.position.set(bx, TABLE_TOP_Y + 0.024, bz);
      this.tableGroup.add(mesh);

      // Permanent black-ribboned baton (visible ONLY when this Core Bestie is KIA or DEFECTED)
      const baton = new THREE.Group();
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.006, 0.006, 0.09, 8),
        new THREE.MeshLambertMaterial({ color: 0x1c284f }),
      );
      rod.rotation.z = Math.PI * 0.5;
      const ribbon = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.014, 0.018),
        new THREE.MeshLambertMaterial({ color: 0x111111 }),
      );
      baton.add(rod, ribbon);
      baton.position.set(bx, TABLE_TOP_Y + 0.014, 0.34);
      baton.visible = false;
      this.tableGroup.add(baton);

      this.pieces.push({
        id,
        habit: def.tentHabit,
        mesh,
        baton,
        baseX: bx,
        baseZ: bz,
        targetX: bx,
        targetZ: bz,
        phase: i * 1.1,
        status: "ACTIVE",
      });
    }
  }

  /** Rebuild the 1:400 miniature terrain mesh, 6 brass tacks, and Marshal pieces from the live battle. */
  syncFromBattle(
    hf: Heightfield,
    tacks: readonly TacticalTack[],
    marshals: Readonly<Record<CoreMarshalId, MarshalStatus>>,
    shellShake = false,
  ): void {
    this.shellShake = shellShake;
    this.tackData = tacks.slice(0, 6);

    if (this.terrainMesh) {
      this.tableGroup.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      (this.terrainMesh.material as THREE.Material).dispose();
    }

    // 41x41 miniature height relief at exact 1:400 scale (240m * 1/400 = 0.60m)
    const segs = 40;
    const planeSize = hf.size * TABLE_SCALE;
    const geo = new THREE.PlaneGeometry(planeSize, planeSize, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const tx = pos.getX(i);
      const tz = pos.getZ(i);
      const wx = tx / TABLE_SCALE;
      const wz = tz / TABLE_SCALE;
      const wy = hf.heightAt(wx, wz);
      pos.setY(i, Math.max(0, (wy + 4) * TABLE_SCALE * 2.2));
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({ color: 0x9c8b5e, flatShading: true });
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.position.set(0, TABLE_TOP_Y + 0.008, 0);
    this.tableGroup.add(this.terrainMesh);

    // Seat the 6 brass tacks onto the exact 1:400 surface
    for (let i = 0; i < this.tacks.length; i++) {
      const mesh = this.tacks[i];
      const td = this.tackData[i];
      if (!td) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      const tx = td.worldX * TABLE_SCALE;
      const tz = td.worldZ * TABLE_SCALE;
      const ty = Math.max(0, (hf.heightAt(td.worldX, td.worldZ) + 4) * TABLE_SCALE * 2.2);
      mesh.position.set(tx, TABLE_TOP_Y + 0.026 + ty, tz);
      this.colorTack(i);
    }

    // Sync living Marshal pieces vs. permanent black-ribboned batons + Cold Replacements
    const reps = activeReplacements(marshals);
    const repByVacated = new Map(reps.map((r) => [r.vacated, r.replacement]));

    for (const p of this.pieces) {
      p.status = marshals[p.id] ?? "ACTIVE";
      const deadOrGone = p.status === "KIA" || p.status === "DEFECTED";
      p.baton.visible = deadOrGone;
      const rep = deadOrGone ? repByVacated.get(p.id) : undefined;
      const m = p.mesh.material as THREE.MeshLambertMaterial;
      if (deadOrGone && rep) {
        p.mesh.visible = true;
        p.habit = "COLD_STILL";
        m.color.setHex(rep.coatHex);
      } else if (deadOrGone) {
        p.mesh.visible = false;
      } else {
        p.mesh.visible = true;
        p.habit = CORE_MARSHALS[p.id].tentHabit;
        m.color.setHex(CORE_MARSHALS[p.id].coatHex);
      }
    }
  }

  private colorTack(idx: number): void {
    const mesh = this.tacks[idx];
    const td = this.tackData[idx];
    if (!mesh || !td) return;
    const mat = mesh.material as THREE.MeshLambertMaterial;
    if (idx === this.selectedTack) mat.color.setHex(0xffe066);
    else if (idx === this.hoverTack) mat.color.setHex(0xf2c94c);
    else if (td.owner === "FRENCH") mat.color.setHex(0x3a6cc4);
    else if (td.owner === "ENEMY") mat.color.setHex(0xb82222);
    else mat.color.setHex(0xc9a23a);
  }

  /** Raycast mouse NDC coordinates against the 6 brass tack sockets. */
  pickTack(ndcX: number, ndcY: number, camera: THREE.Camera): number {
    if (!this.root.visible) return -1;
    this.ndc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndc, camera);
    const hits = this.raycaster.intersectObjects(this.tacks, false);
    if (hits.length === 0) return -1;
    const idx = hits[0].object.userData.tackIndex as number;
    return typeof idx === "number" ? idx : -1;
  }

  selectTack(idx: number): TacticalTack | null {
    const prev = this.selectedTack;
    this.selectedTack = idx;
    if (prev >= 0) this.colorTack(prev);
    if (idx >= 0) this.colorTack(idx);
    return idx >= 0 && idx < this.tackData.length ? this.tackData[idx] : null;
  }

  setHoverTack(idx: number): void {
    if (this.hoverTack === idx) return;
    const prev = this.hoverTack;
    this.hoverTack = idx;
    if (prev >= 0) this.colorTack(prev);
    if (idx >= 0) this.colorTack(idx);
  }

  triggerWaxSeal(): void {
    this.stampActive = true;
    this.waxStampAnim = 0;
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  /** Ideal camera pose looking down over the 1:400 Command Tent Planning Table. */
  placeCamera(camera: THREE.PerspectiveCamera): void {
    camera.position.set(0, 1.62, 0.92);
    camera.lookAt(0, TABLE_TOP_Y + 0.04, 0.02);
  }

  update(dt: number, playerLookAway = false): void {
    if (!this.root.visible) return;
    this.time += dt;

    // Lantern flicker
    this.lanternLight.intensity = 1.72 + Math.sin(this.time * 7.3) * 0.09 + Math.sin(this.time * 13.1) * 0.05;

    // Distant artillery dust tremor in Battles 5-7
    if (this.shellShake) {
      const rumble = Math.max(0, Math.sin(this.time * 1.9) - 0.88) * 8;
      this.tableGroup.position.set(
        Math.sin(this.time * 41) * 0.003 * rumble,
        0,
        Math.cos(this.time * 37) * 0.003 * rumble,
      );
      const pos = this.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - this.dustVel[i] * dt * (0.6 + rumble * 1.4);
        if (y < TABLE_TOP_Y) y = TABLE_TOP_Y + 1.15;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
      this.dustPoints.visible = true;
    } else {
      this.tableGroup.position.set(0, 0, 0);
      this.dustPoints.visible = false;
    }

    // Living Marshal table wrestling habits
    for (const p of this.pieces) {
      if (!p.mesh.visible) continue;
      const t = this.time + p.phase;
      let ox = 0;
      let oz = 0;
      let oy = 0;
      switch (p.habit) {
        case "SLAP_BESIDE_PLAYER":
          // Lannes enthusiastically slaps his block beside the hardest forward tack
          oz = -0.1 + Math.sin(t * 1.6) * 0.025;
          oy = Math.max(0, Math.sin(t * 3.2)) * 0.012;
          break;
        case "SHOVE_FORWARD":
          // Ney paces and shoves his piece straight forward
          oz = -0.14 - Math.abs(Math.sin(t * 2.1)) * 0.04;
          break;
        case "SQUARE_NEATLY":
          // Davout squares his block with crisp 90-degree precision
          p.mesh.rotation.y = 0;
          break;
        case "SLAM_CENTER":
          // Murat slams his cavalry block dead-center
          ox = -p.baseX * 0.7;
          oz = -0.16;
          oy = Math.max(0, Math.sin(t * 2.7)) * 0.018;
          break;
        case "NUDGE_FLANK":
          // Massena calmly nudges reserves to cover your flank
          ox = Math.sin(t * 0.9) * 0.04;
          oz = -0.05;
          break;
        case "SLIDE_REARWARD":
          // Bernadotte subtly slides rearward when you look away
          oz = playerLookAway ? 0.09 : 0.04 + Math.sin(t * 0.7) * 0.015;
          break;
        case "COLD_STILL":
          // Cold replacements (Suchet / Soult / Oudinot): zero warmth, rigid stillness
          break;
      }
      p.mesh.position.x += (p.baseX + ox - p.mesh.position.x) * Math.min(1, dt * 6);
      p.mesh.position.z += (p.baseZ + oz - p.mesh.position.z) * Math.min(1, dt * 6);
      p.mesh.position.y = TABLE_TOP_Y + 0.024 + oy;
    }

    // Wax-Seal Launch Stamp drop
    if (this.stampActive) {
      this.waxStampAnim = Math.min(1, this.waxStampAnim + dt * 4.5);
      const s = 1 + Math.sin(this.waxStampAnim * Math.PI) * 0.22;
      this.sealMesh.scale.set(s, 1 - this.waxStampAnim * 0.35, s);
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
