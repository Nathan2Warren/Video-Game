import { SOCKETS } from './fortifications';

/** Squad panels block infected and players. Only players can vault an intact panel. */
export const BARRICADE_LIMIT = 12;
export const BARRICADE_HP = 120;
export const BARRICADE_COST = 40;
export const REPAIR_COST = 15;
export const BARRICADE_HALF_SPAN = 1.55;
export const BARRICADE_HALF_DEPTH = 0.27;
export const BARRICADE_HEIGHT = 1.44;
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
  socket?: number;
  open?: boolean;
  hit?: boolean;
}

export function panelHP(p: Barricade): number {
  return !p.socket ? BARRICADE_HP : SOCKETS[p.socket - 1]?.kind === 'door' ? 150 : 90;
}
export function panelSpan(p: Pick<Barricade, 'socket'>): number {
  return p.socket ? SOCKETS[p.socket - 1]!.half : BARRICADE_HALF_SPAN;
}

/** Sweep the player's centre against each panel expanded by the body radius. The top is
 * deliberately absent from ledge rays, so ordinary jumps can't automatically grab it. */
export function slideBarricades(panels: readonly Barricade[], x: number, y: number, z: number, tx: number, tz: number, radius: number, height: number, skip?: Barricade): [number, number] {
  const depth = BARRICADE_HALF_DEPTH + radius;
  for (const p of panels) {
    const span = panelSpan(p) + radius;
    if (p.open || p === skip || y >= p.y + (p.socket ? 3.2 : BARRICADE_HEIGHT) || y + height <= p.y) continue;
    const rx = x - p.x;
    const rz = z - p.z;
    if (Math.abs(rx) > span + depth + Math.abs(tx - x) || Math.abs(rz) > span + depth + Math.abs(tz - z)) continue;
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    const along = rx * c - rz * s;
    const across = rx * s + rz * c;
    const da = (tx - x) * c - (tz - z) * s;
    const db = (tx - x) * s + (tz - z) * c;
    // Hit a face or an end. Keep the part of the step parallel to the timber.
    // A player already touching it may always move away, including after float32 rounding.
    const faceGap = Math.abs(across) - depth;
    const endGap = Math.abs(along) - span;
    const gap = Math.max(0, faceGap);
    const end = Math.max(0, endGap);
    if (faceGap >= Math.min(0, endGap) && db * across < 0 && Math.abs(db) > gap && Math.abs(along + da * gap / Math.abs(db)) <= span) {
      const stop = db + Math.sign(across) * gap;
      tx -= s * stop;
      tz -= c * stop;
    } else if (endGap >= Math.min(0, faceGap) && da * along < 0 && Math.abs(da) > end && Math.abs(across + db * end / Math.abs(da)) <= depth) {
      const stop = da + Math.sign(along) * end;
      tx -= c * stop;
      tz += s * stop;
    }
  }
  return [tx, tz];
}

/** The first panel a straight path crosses, within reach of its start and on the same floor. */
export function crossingBarricade(panels: readonly Barricade[], from: Position, tx: number, ty: number, tz: number, reach: number): Barricade | undefined {
  const dx = tx - from.x;
  const dz = tz - from.z;
  let nearest = Infinity;
  let hit: Barricade | undefined;
  for (const panel of panels) {
    if (panel.open) continue;
    const span = panelSpan(panel) + 0.22;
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
