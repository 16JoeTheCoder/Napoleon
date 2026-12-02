import * as THREE from "three";

/**
 * Single choke-point for every partial GPU upload. Marks slots [startSlot, startSlot+slotCount)
 * of an (Instanced)BufferAttribute dirty and uploads exactly that range.
 * `itemSize` floats per slot are taken from the attribute (mat4 = 16, vec4 = 4...).
 */
export function markRange(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute, startSlot: number, slotCount: number): void {
  attr.clearUpdateRanges();
  if (slotCount > 0) {
    attr.addUpdateRange(startSlot * attr.itemSize, slotCount * attr.itemSize);
  }
  attr.needsUpdate = slotCount > 0;
}

/** Drop any pending ranges (call post-render so stale ranges never leak into the next frame). */
export function clearMarks(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute): void {
  attr.clearUpdateRanges();
}

/** Flag a buffer for a full re-upload (context restored). */
export function markAll(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute): void {
  attr.clearUpdateRanges();
  attr.needsUpdate = true;
}
