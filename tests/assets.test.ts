import { describe, expect, it } from "vitest";
import { readFileSync, existsSync, statSync } from "node:fs";
import * as THREE from "three";
import { markRange, clearMarks, markAll } from "../src/render/markRange";
import { SOLDIER_CLIPS, HORSE_CLIPS } from "../src/data/animClips";
import { WorldSoA, S_ALIVE, S_CORPSE, S_DYING } from "../src/sim/worldSoA";

describe("markRange helper", () => {
  it("uploads exactly one tight partial range for an instanced attribute", () => {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(550 * 16), 16);
    markRange(attr, 0, 37);
    expect(attr.updateRanges.length).toBe(1);
    expect(attr.updateRanges[0]).toEqual({ start: 0, count: 37 * 16 });
    // calling again replaces (never accumulates) the range
    markRange(attr, 3, 5);
    expect(attr.updateRanges.length).toBe(1);
    expect(attr.updateRanges[0]).toEqual({ start: 48, count: 80 });
    clearMarks(attr);
    expect(attr.updateRanges.length).toBe(0);
  });
  it("zero-slot ranges do not dirty the buffer", () => {
    const attr = new THREE.BufferAttribute(new Float32Array(16), 4);
    const v = attr.version;
    markRange(attr, 0, 0);
    expect(attr.version).toBe(v);
  });
  it("markAll flags a full re-upload", () => {
    const attr = new THREE.BufferAttribute(new Float32Array(16), 4);
    const v = attr.version;
    markAll(attr);
    expect(attr.version).toBe(v + 1);
    expect(attr.updateRanges.length).toBe(0);
  });
});

describe("baked bone contracts (public/models)", () => {
  const has = existsSync("public/models/soldier_bones.json");
  it("assets exist", () => expect(has).toBe(true));
  it("soldier_bones.bin is exactly 32,768 bytes and json matches animClips.ts", () => {
    expect(statSync("public/models/soldier_bones.bin").size).toBe(32768);
    const meta = JSON.parse(readFileSync("public/models/soldier_bones.json", "utf8"));
    expect(meta.width).toBe(16);
    expect(meta.height).toBe(128);
    SOLDIER_CLIPS.forEach((c, i) => {
      expect(meta.clips[c.name]).toEqual({ startRow: i * 16, frames: 16, fps: c.fps, loop: c.loop });
    });
    expect(Object.keys(meta.clips)).toEqual(SOLDIER_CLIPS.map((c) => c.name));
  });
  it("horse_bones.bin is exactly 16,384 bytes and json matches animClips.ts", () => {
    expect(statSync("public/models/horse_bones.bin").size).toBe(16384);
    const meta = JSON.parse(readFileSync("public/models/horse_bones.json", "utf8"));
    expect(meta.width).toBe(16);
    expect(meta.height).toBe(64);
    HORSE_CLIPS.forEach((c, i) => {
      expect(meta.clips[c.name]).toEqual({ startRow: i * 16, frames: 16, fps: c.fps, loop: c.loop });
    });
  });
  it("every baked quaternion is unit length and every position texel has w=1", () => {
    const buf = readFileSync("public/models/soldier_bones.bin");
    const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    for (let r = 0; r < 128; r++) {
      for (let t = 0; t < 16; t++) {
        const o = (r * 16 + t) * 4;
        if (t % 2 === 0) expect(f[o + 3]).toBeCloseTo(1, 5);
        else expect(Math.hypot(f[o], f[o + 1], f[o + 2], f[o + 3])).toBeGreaterThan(0.99);
      }
    }
  });
});

describe("corpse eviction policy", () => {
  function fill(w: WorldSoA, n: number, state: number): number[] {
    const ids: number[] = [];
    for (let k = 0; k < n; k++) {
      const i = w.allocSoldier();
      w.sState[i] = S_ALIVE;
      if (state === S_CORPSE) w.settleCorpse(i);
      else w.sState[i] = state;
      ids.push(i);
    }
    return ids;
  }
  it("never evicts a dying (fallPhase<1) soldier", () => {
    const w = new WorldSoA();
    fill(w, 5, S_DYING);
    expect(w.evictCorpse(0, 0, () => true)).toBe(-1);
  });
  it("evicts far / out-of-frustum settled corpses first, oldest first", () => {
    const w = new WorldSoA();
    const ids = fill(w, 3, S_CORPSE);
    w.sPosX[ids[0]] = 5; w.sDeathAge[ids[0]] = 99; // near + visible, oldest
    w.sPosX[ids[1]] = 80; w.sDeathAge[ids[1]] = 10; // far
    w.sPosX[ids[2]] = 90; w.sDeathAge[ids[2]] = 30; // far, older
    expect(w.evictCorpse(0, 0, () => true)).toBe(ids[2]);
  });
  it("pins the player's corpse while it is in view; falls back to oldest unpinned", () => {
    const w = new WorldSoA();
    const ids = fill(w, 3, S_CORPSE);
    for (const i of ids) { w.sPosX[i] = 3; }
    w.sDeathAge[ids[0]] = 100; w.sPinned[ids[0]] = 1;
    w.sDeathAge[ids[1]] = 50;
    w.sDeathAge[ids[2]] = 10;
    expect(w.evictCorpse(0, 0, () => true)).toBe(ids[1]);
    // once it is out of view the pinned corpse becomes evictable
    const pick = w.evictCorpse(0, 0, () => false);
    expect(pick).toBe(ids[0]);
  });
});
