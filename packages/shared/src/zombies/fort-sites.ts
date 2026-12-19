import type { DestructibleBuilding } from '../destruction';
import { HOUSES } from '../estates/houses';
import type { Simulation } from '../sim';
import { holeCuts, paneHoles } from '../window-holes';
import type { PanelStyle } from './barricades';
import { SOCKETS, type Socket } from './fortifications';
import { CARE_REACH } from './rescue';

type Point = { x: number; y: number; z: number };
type Fitting = Exclude<PanelStyle, 'sandbags'>;
export interface FortSite extends Socket {
  y: number;
  height: number;
  sill: number;
  options: readonly Fitting[];
  /** World chunk ids for additional sites. Original shop sockets use local ids. */
  breach?: number;
  pane?: number;
}

const windows: readonly Fitting[] = ['board', 'bars', 'shutter'];
const doors: readonly Fitting[] = ['door', 'security'];
export function fittings(s: Socket): readonly Fitting[] {
  return s.kind === 'board' ? windows : s.kind === 'door' ? doors : [];
}

const cache = new WeakMap<DestructibleBuilding, FortSite[]>();
/** Derive each occupied building once. Its ids don't depend on other districts loading or falling. */
export function buildingSites(sim: Simulation, b: DestructibleBuilding): FortSite[] {
  const prev = cache.get(b);
  if (prev) return prev;
  const sites: FortSite[] = [];
  if (b.poly) return sites;
  const chunks = sim.destruction.chunksOf(b);
  const walls = chunks.filter(c => c.kind === 'wall');
  const { plan, footprint: f } = b;
  function add(x: number, y: number, z: number, alongX: boolean, half: number, height: number,
    options: readonly Fitting[], mounts: number[], sill = 0, breach?: number, pane?: number) {
    if (half < 0.32 || half > 6 || height - sill < 0.7 || height > 8 || y < -0.4) return;
    const sign = (alongX ? z - f.z : x - f.x) < 0 ? -1 : 1;
    const yaw = alongX ? sign < 0 ? Math.PI : 0 : sign * Math.PI / 2;
    // Don't shadow an authored shop fitting with a second target.
    if (breach === undefined && y < 1 && SOCKETS.some(s => s.kind !== 'generator' &&
        Math.hypot(s.x - x, s.z - z) < 0.6)) return;
    if (breach === undefined && sites.some(s => s.breach === undefined &&
        Math.hypot(s.x - x, s.z - z, s.y - y) < 0.35)) return;
    sites.push({ id: b.index * 65536 + 10 + sites.length, shop: -1, x, y, z, yaw, half, height,
      sill, options, kind: options.includes('board') ? 'board' : 'door', mounts, ...(breach === undefined ? {} : { breach }), ...(pane === undefined ? {} : { pane }) });
  }
  const jambs = (x: number, y: number, z: number, alongX: boolean, half: number) =>
    walls.filter(c => y + 1 > c.y - c.hy && y + 1 < c.y + c.hy &&
      Math.abs((alongX ? c.z - z : c.x - x)) < 0.5 &&
      Math.abs(Math.abs(alongX ? c.x - x : c.z - z) - (alongX ? c.hx : c.hz) - half) < 0.25).map(c => c.id);
  for (const d of plan.doors) {
    const alongX = d.x1 - d.x0 > d.z1 - d.z0;
    const half = (d.a1 - d.a0) / 2, x = (d.x0 + d.x1) / 2, z = (d.z0 + d.z1) / 2;
    add(x, 0, z, alongX, half, d.top, d.bay || half > 1.2 ? ['gate'] : doors, jambs(x, 0, z, alongX, half));
  }
  const house = b.house && HOUSES.find(h => h.id === b.house);
  if (house) for (const d of house.doors) {
    const y = d.bottom ?? 0;
    add(d.x, y, d.z, d.alongX, d.width / 2, d.height, doors, jambs(d.x, y, d.z, d.alongX, d.width / 2));
  }
  for (const part of plan.partitions) {
    if (!part.door) continue;
    const [a, end] = part.door, mid = (a + end) / 2, along = part.axis === 'x';
    const y = part.y0 ?? plan.levels[part.storey]?.floor;
    if (y === undefined) continue;
    const x = along ? mid : part.at, z = along ? part.at : mid;
    const lintel = chunks.find(c => c.kind === 'partition' && Math.abs(c.x - x) < 0.2 &&
      Math.abs(c.z - z) < 0.2 && Math.abs(c.y - c.hy - y - 2.2) < 0.3);
    add(x, y, z, along, (end - a) / 2, 2.2, doors, lintel ? [lintel.id] : []);
  }
  // The stair gate runs along the open edge of the landing, clear of both flights.
  if (plan.stairwell) {
    const { landing: l, hole } = plan.stairwell;
    const along = Math.abs(l.x0 - hole.x0) > 0.05 || Math.abs(l.x1 - hole.x1) > 0.05;
    const x = along ? (l.x0 + l.x1) / 2 : Math.abs(l.x0 - f.x) < Math.abs(l.x1 - f.x) ? l.x0 : l.x1;
    const z = !along ? (l.z0 + l.z1) / 2 : Math.abs(l.z0 - f.z) < Math.abs(l.z1 - f.z) ? l.z0 : l.z1;
    for (const { floor } of plan.levels) add(x, floor, z, along, (along ? l.x1 - l.x0 : l.z1 - l.z0) / 2, 1.44, ['stairs'], []);
  }
  const glass = sim.glassMap;
  if (glass) for (const id of glass.panesNearFlat(f.x, f.z, Math.hypot(f.w, f.d) + 5).sort((a, c) => a - c)) {
    if (glass.hollow(id) || (!b.house && glass.buildingOf(id) !== b.id)) continue;
    for (const h of paneHoles(glass, id)) {
      if (h.at === undefined) continue;
      const mounts = walls.filter(c => holeCuts(c, h));
      if (!mounts.length) continue;
      const along = h.axis === 'x', mid = (h.a0 + h.a1) / 2;
      const floor = plan.levels[mounts[0]!.storey]?.floor ?? 0;
      const sill = Math.max(0, h.y0 - floor), half = (h.a1 - h.a0) / 2;
      const opts: readonly Fitting[] = floor > 1.8 && floor <= 12 && half >= 0.45 ? [...windows, 'ladder'] :
        sill < 0.1 && floor < 1 ? ['board', 'bars', 'shutter', 'door', 'security'] : windows;
      add(along ? mid : h.at, floor, along ? h.at : mid, along, half, h.y1 - floor, opts, mounts.map(c => c.id), sill, undefined, id);
    }
  }
  for (const c of walls) {
    if (c.fixed || c.hy < 0.7) continue;
    const y = plan.levels[c.storey]?.floor;
    if (y === undefined) continue;
    // A mansion's separate window panel starts on a sill. Losing the pane
    // leaves the stone below it in place, so only patch the missing area.
    const sill = Math.max(0, c.y - c.hy - y);
    if (sill > 1.6) continue;
    add(c.x, y, c.z, c.hx > c.hz, Math.max(c.hx, c.hz), c.y + c.hy - y,
      sill > 0.2 ? ['patch'] : ['patch', 'gate'], [], sill, c.id);
  }
  cache.set(b, sites);
  return sites;
}

export function supportedSite(sim: Simulation, site: FortSite): boolean {
  return site.breach === undefined ? site.mounts.every(id => sim.destruction.isAlive(id)) :
    !sim.destruction.isAlive(site.breach);
}

export function mountedSite(sim: Simulation, id: number): FortSite | undefined {
  if (id % 65536 < 10 || id > 0xffffffff) return;
  const b = sim.destruction.building(Math.floor(id / 65536));
  return b && buildingSites(sim, b)[id % 65536 - 10];
}

// Cache candidates within one small cell. Recheck distance and support as the survivor moves.
const nearby = new WeakMap<Simulation, { x: number; z: number; count: number; sites: FortSite[] }>();
export function sitesNear(sim: Simulation, p: Point): FortSite[] {
  const x = Math.floor(p.x / 4) * 4 + 2, z = Math.floor(p.z / 4) * 4 + 2;
  const all = sim.destruction.buildings;
  let cell = nearby.get(sim);
  if (!cell || cell.x !== x || cell.z !== z || cell.count !== all.length) {
    const sites: FortSite[] = [];
    for (const b of sim.destruction.loadedBuildings()) {
      const f = b.footprint;
      if (b.poly || (!b.house && (Math.abs(f.x - x) > f.w / 2 + 5 || Math.abs(f.z - z) > f.d / 2 + 5))) continue;
      for (const s of buildingSites(sim, b)) if (Math.abs(s.x - x) < 5 && Math.abs(s.z - z) < 5) sites.push(s);
    }
    cell = { x, z, count: all.length, sites };
    nearby.set(sim, cell);
  }
  const dist = (s: FortSite) => (s.x - p.x) ** 2 + (s.y - p.y) ** 2 + (s.z - p.z) ** 2;
  return cell.sites.filter(s => dist(s) <= CARE_REACH ** 2 && supportedSite(sim, s)).sort((a, b) => dist(a) - dist(b));
}
