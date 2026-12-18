import { PLAYER_RADIUS } from '../physics';
import { poolSurfaceAt } from '../pools';
import type { Simulation } from '../sim';
import { WATER_LEVEL } from '../water';
import { BARRICADE_DISTANCE, BARRICADE_HALF_DEPTH as DEPTH, BARRICADE_HALF_SPAN, BARRICADE_HP, panelSpan, type Barricade } from './barricades';
import { gearHalfDepth, gearHalfSpan, SHOPS, SOCKETS, type FieldGear, type GearKind } from './fortifications';
import { ZOMBIE_SHOP } from './shop';

type Feet = Pick<Barricade, 'x' | 'y' | 'z'>;

/** Match the float32 transform used for movement prediction and the panel broadcast. */
export function barricadeSite(p: Feet, yaw: number, id = 0): Barricade {
  return { id, x: Math.fround(p.x - Math.sin(yaw) * BARRICADE_DISTANCE), y: p.y,
    z: Math.fround(p.z - Math.cos(yaw) * BARRICADE_DISTANCE), yaw: Math.fround(yaw), hp: BARRICADE_HP };
}

/** Reject panel overlaps on both local axes of both panels, including thin end-on crossings. */
function separated(a: Barricade, b: Barricade): boolean {
  const c = Math.cos(a.yaw);
  const s = Math.sin(a.yaw);
  const along = Math.abs(Math.cos(a.yaw - b.yaw));
  const across = Math.abs(Math.sin(a.yaw - b.yaw));
  const x = a.x - b.x;
  const z = a.z - b.z;
  return Math.abs(x * c - z * s) > BARRICADE_HALF_SPAN * (1 + along) + DEPTH * across ||
    Math.abs(x * s + z * c) > DEPTH * (1 + along) + BARRICADE_HALF_SPAN * across;
}

/** Require supported, level ground along the whole panel, a clear path to it and no intersection with scenery or cars. */
function clearSite(sim: Simulation, p: Feet, panel: Barricade): boolean {
  const { x, z, yaw } = panel;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const world = sim.physics;
  if (world.raycast(p.x, p.y + 0.9, p.z, -s, 0, -c, BARRICADE_DISTANCE)) return false;
  const y = world.roadAt(x, z, p.y);
  panel.y = y;
  if (Math.abs(y - p.y) > 0.3) return false;
  if (!barricadeSupported(sim, panel)) return false;
  // Like the existing rotor clearance test, ignore players but include static walls and parked vehicles.
  return !world.airBlocked(-1, { x: BARRICADE_HALF_SPAN, y: 0.6, z: DEPTH }, x, y + 0.76, z,
    { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
}

export function barricadeSupported(sim: Simulation, panel: Barricade): boolean {
  const { x, y, z, yaw } = panel;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const world = sim.physics;
  for (let i = -4; i <= 4; i++) {
    const offset = i * BARRICADE_HALF_SPAN / 4;
    const px = x + c * offset;
    const pz = z - s * offset;
    const hit = world.raycast(px, y + 0.5, pz, 0, -1, 0, 0.65, () => true);
    if (!hit || Math.abs(hit.t - 0.5) > 0.14 || y + 0.5 - hit.t < (poolSurfaceAt(px, pz) ?? WATER_LEVEL)) return false;
  }
  return true;
}

/** Snap a fresh candidate to its support and verify its footprint. Only the server has the full crowd. */
export function barricadeObstruction(sim: Simulation, p: Feet, panel: Barricade, panels: readonly Barricade[],
  infected?: Iterable<Feet & { health: number }>): 'BarricadeBlocked' | 'BarricadeOccupied' | 'RouteBlocked' | undefined {
  const c = Math.cos(panel.yaw), s = Math.sin(panel.yaw);
  if (!clearSite(sim, p, panel)) return 'BarricadeBlocked';
  panel.y = Math.fround(panel.y);
  if (panels.some((b) => Math.abs(panel.y - b.y) < 1.4 && !separated(panel, b) && !separated(b, panel))) return 'BarricadeBlocked';
  const overlaps = (pt: { x: number; z: number }, pad: number): boolean => {
    const x = pt.x - panel.x;
    const z = pt.z - panel.z;
    return Math.abs(x * c - z * s) < BARRICADE_HALF_SPAN + pad && Math.abs(x * s + z * c) < DEPTH + pad;
  };
  if (ZOMBIE_SHOP.some((spot) => overlaps(spot, 0.9))) return 'BarricadeBlocked';
  for (const player of sim.players.values()) {
    if (Math.abs(player.y - panel.y) < 1.5 && overlaps(player, PLAYER_RADIUS)) return 'BarricadeBlocked';
  }
  if (infected) for (const z of infected) {
    if (z.health > 0 && Math.abs(panel.y - z.y) < 1.4 && overlaps(z, 0.25)) return 'BarricadeOccupied';
  }
  if (blocksShop(panel)) return 'RouteBlocked';
  return undefined;
}

/** Reserve the corners as well when two pieces face different directions. */
export const gearClearance = (kind: GearKind) => Math.hypot(gearHalfSpan(kind), gearHalfDepth(kind));

export function blocksGear(panel: Barricade, gear: readonly FieldGear[]): boolean {
  const c = Math.cos(panel.yaw), s = Math.sin(panel.yaw);
  return gear.some(g => !g.packed && !g.panel && Math.abs(g.y - panel.y) < 1.5 &&
    Math.abs((g.x - panel.x) * c - (g.z - panel.z) * s) < panelSpan(panel) + gearClearance(g.kind) &&
    Math.abs((g.x - panel.x) * s + (g.z - panel.z) * c) < DEPTH + gearClearance(g.kind));
}

/** Keep the entrance lane, interaction points and the path between them free,
 * including on the outside approach. Closed team doors remain operable. */
export function blocksShop<T extends Pick<Barricade, 'x' | 'y' | 'z' | 'yaw' | 'socket'>>(panel: T,
  half = panelSpan(panel), depth = DEPTH): boolean {
  if (Math.abs(panel.y) > 1.6) return false;
  const cos = Math.cos(panel.yaw), sin = Math.sin(panel.yaw);
  const near = (x: number, z: number, radius: number) => {
    const dx = x - panel.x, dz = z - panel.z;
    return Math.abs(dx * cos - dz * sin) < half + radius &&
      Math.abs(dx * sin + dz * cos) < depth + radius;
  };
  for (const s of SOCKETS) {
    if (near(s.x, s.z, s.half + 0.6)) return true;
    if (s.kind !== 'door') continue;
    const site = SHOPS[s.shop]!;
    if (near(site.x, site.z, 1.4)) return true;
    for (let n = -8; n <= 16; n++) {
      if (near(s.x + (site.x - s.x) * n / 16, s.z + (site.z - s.z) * n / 16, 0.65)) return true;
    }
  }
  return false;
}
