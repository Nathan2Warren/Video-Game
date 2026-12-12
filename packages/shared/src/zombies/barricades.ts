/** Squad panels are transparent to friendly movement, and physical only to the infected. */
export const BARRICADE_LIMIT = 12;
export const BARRICADE_HP = 120;
export const BARRICADE_COST = 40;
export const REPAIR_COST = 15;
export const BARRICADE_HALF_SPAN = 1.55;
export const BARRICADE_DISTANCE = 2.25;
const REPAIR_REACH = 3;

interface Position {
  x: number;
  y: number;
  z: number;
}

export interface Barricade extends Position {
  id: number;
  yaw: number;
  hp: number;
}

/** The first panel a straight path crosses, within reach of its start and on the same floor. */
export function crossingBarricade(panels: readonly Barricade[], from: Position, tx: number, ty: number, tz: number, reach: number): Barricade | undefined {
  const dx = tx - from.x;
  const dz = tz - from.z;
  const span = BARRICADE_HALF_SPAN + 0.22;
  let nearest = Infinity;
  let hit: Barricade | undefined;
  for (const panel of panels) {
    const x = from.x - panel.x;
    const z = from.z - panel.z;
    // Most infected are across town. Discard those pairs before doing any rotation.
    if (Math.abs(x) > reach + span || Math.abs(z) > reach + span) continue;
    const c = Math.cos(panel.yaw);
    const s = Math.sin(panel.yaw);
    const direction = dx * s + dz * c;
    if (Math.abs(direction) < 1e-6) continue;
    const t = -(x * s + z * c) / direction;
    if (t < 0 || t > 1 || t >= nearest || t * t * (dx * dx + dz * dz) > reach * reach) continue;
    if (Math.abs((x + dx * t) * c - (z + dz * t) * s) > span) continue;
    if (Math.abs(from.y + (ty - from.y) * t - panel.y) > 1.6) continue;
    hit = panel;
    nearest = t;
  }
  return hit;
}

/** Aim uses camera yaw (0 looks along -z), even while standing still or walking backwards. */
export function facingBarricade(panels: readonly Barricade[], p: Position, yaw: number): Barricade | undefined {
  if (!panels.length) return;
  return crossingBarricade(panels, p, p.x - Math.sin(yaw) * REPAIR_REACH, p.y, p.z - Math.cos(yaw) * REPAIR_REACH, REPAIR_REACH);
}
