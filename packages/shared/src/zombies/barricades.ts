import { SOCKETS } from './fortifications';

/** Squad panels block infected and players. Only players can vault an intact panel. */
export const BARRICADE_LIMIT = 12;
export const BARRICADE_HP = 300;
export const SANDBAG_COST = 35;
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

export const PANEL_STYLES = ['board', 'door', 'bars', 'shutter', 'security', 'patch', 'stairs', 'ladder', 'gate', 'sandbags'] as const;
export type PanelStyle = typeof PANEL_STYLES[number];
export interface Barricade extends Position {
  style?: PanelStyle;
  /** Custom mount geometry, in metres relative to the standing floor. */
  half?: number;
  sill?: number;
  height?: number;
  id: number;
  yaw: number;
  hp: number;
  socket?: number;
  open?: boolean;
  hit?: boolean;
}

export function panelHP(p: Barricade): number {
  switch (panelStyle(p)) {
    case 'security': case 'gate': return 2000;
    case 'bars': case 'shutter': return 1200;
    case 'door': case 'patch': case 'stairs': return 600;
    default: return BARRICADE_HP;
  }
}
export function panelStyle(p: Barricade): PanelStyle | undefined {
  if (p.style) return p.style;
  const s = SOCKETS[(p.socket ?? 0) - 1];
  return s?.kind === 'board' || s?.kind === 'door' ? s.kind : undefined;
}
export function operable(p: Barricade): boolean {
  const style = panelStyle(p);
  return style === 'door' || style === 'security' || style === 'shutter' || style === 'gate' || style === 'stairs';
}
export function panelHeight(p: Barricade): number {
  return p.height ?? (p.style === 'sandbags' ? 1.05 : p.socket ? 2.32 : BARRICADE_HEIGHT);
}
export function planksLeft(p: Barricade): number {
  return Math.max(1, Math.ceil(5 * p.hp / panelHP(p)));
}
export const barCount = (half: number) => Math.max(2, Math.round(half * 2 / 0.29));

/** Use the same slats, gaps and missing planks as the visible model. */
export function panelShot(panels: readonly Barricade[], ray: { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }, max: number): number {
  for (const p of panels) {
    if (p.open || p.style === 'ladder' || (!p.socket && !p.style)) continue;
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const den = ray.dx * s + ray.dz * c;
    if (Math.abs(den) < 1e-6) continue;
    const t = ((p.x - ray.ox) * s + (p.z - ray.oz) * c) / den;
    if (t < 0 || t >= max) continue;
    const half = panelSpan(p), sill = p.sill ?? (panelStyle(p) === 'board' || p.style === 'bars' ? 0.5 : 0);
    const along = (ray.ox + ray.dx * t - p.x) * c - (ray.oz + ray.dz * t - p.z) * s;
    const h = ray.oy + t * ray.dy - p.y;
    const height = panelHeight(p);
    if (Math.abs(along) > half || h < sill || h > height) continue;
    if (panelStyle(p) === 'board') {
      const row = 5 * (h - sill) / (height - sill);
      if (row >= planksLeft(p) || Math.abs(row % 1 - 0.5) > 0.29) continue;
    }
    if (p.style === 'bars') {
      const pitch = 2 * half / barCount(half);
      if (Math.abs(along + half - Math.round((along + half) / pitch) * pitch) > 0.024 &&
          h > sill + 0.07 && h < height - 0.07) continue;
    }
    max = t;
  }
  return max;
}
export function panelSpan(p: Pick<Barricade, 'socket' | 'half'>): number {
  return p.half ?? SOCKETS[(p.socket ?? 0) - 1]?.half ?? BARRICADE_HALF_SPAN;
}

/** Sweep the player's centre against each panel expanded by the body radius. The top is
 * deliberately absent from ledge rays, so ordinary jumps can't automatically grab it. */
export function slideBarricades(panels: readonly Barricade[], x: number, y: number, z: number, tx: number, tz: number, radius: number, height: number, skip?: Barricade): [number, number] {
  const depth = BARRICADE_HALF_DEPTH + radius;
  for (const p of panels) {
    const span = panelSpan(p) + radius;
    if (p.open || p.style === 'ladder' || p === skip || y >= p.y + panelHeight(p) || y + height <= p.y) continue;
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
    if (panel.open || panel.style === 'ladder') continue;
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
