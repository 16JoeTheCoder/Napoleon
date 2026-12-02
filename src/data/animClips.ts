// Anim clip metadata mirrored from public/models/*_bones.json (a vitest asserts they match).
// Pure data: used by stepSim to advance normalised animation phase.
export interface ClipDef {
  name: string;
  fps: number;
  loop: boolean;
}

export const SOLDIER_CLIPS: ClipDef[] = [
  { name: "Idle", fps: 12, loop: true },
  { name: "March", fps: 14, loop: true },
  { name: "Reload", fps: 10, loop: true },
  { name: "Bayonet", fps: 16, loop: false },
  { name: "Fall", fps: 14, loop: false },
  { name: "Wounded_Clutch", fps: 8, loop: true },
  { name: "Mounted", fps: 10, loop: true },
  { name: "Command_Point", fps: 8, loop: true },
];

export const HORSE_CLIPS: ClipDef[] = [
  { name: "Idle", fps: 8, loop: true },
  { name: "Trot", fps: 14, loop: true },
  { name: "Gallop", fps: 18, loop: true },
  { name: "Fall", fps: 12, loop: false },
];

export const CLIP_FRAMES = 16;

/** Seconds a full clip takes. */
export function clipDuration(c: ClipDef): number {
  return CLIP_FRAMES / c.fps;
}
