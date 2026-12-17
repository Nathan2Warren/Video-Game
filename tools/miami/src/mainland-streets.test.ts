import { describe, expect, it } from 'vitest';
import { insideLand } from '../../../packages/shared/src/world/block';
import { blockoutBuildingAt, decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { BRICKELL_AREA } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_TILE, miamiCellKey, miamiCellOf, tileAt } from '../../../packages/shared/src/world/miami/grid';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_DATA_DIR, type Pt, readLocal, readPlaced } from './data';

interface Road {
  id: string; osm: string; name?: string; class: string; level?: number; oneway?: string;
  points: Pt[]; connectors: [number, number][]; widthM: number; link?: boolean;
  tunnel?: boolean; tunnelAt?: Pt[]; bridge?: boolean; bridgeAt?: Pt[];
}
const { items, meta } = readPlaced<{ items: Road[]; meta: { classDefaultsM: Record<string, { oneWay: number; twoWay: number }> } }>('streets.json');
const { ranges, meta: { rules } } = readLocal<{ ranges: { street: string; cw?: string }[]; meta: { rules: { drivable: string[] } } }>('deck-links.json');
const motor = items.filter((r) => rules.drivable.includes(r.class) || r.class === 'unknown');
const decks = new Set(ranges.filter((r) => r.cw).map((r) => r.street));
const mainland = MIAMI_LANDS.filter((l) => ['Downtown Miami', 'Brickell', 'Spring Garden'].includes(l.name));
const { north, south, east, west } = BRICKELL_AREA;
const inArea = ([x, z]: Pt) => x >= west && x <= east && z >= north && z <= south && mainland.some((l) => insideLand(l, x, z));
const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const covered = new Set(['w834177495', 'w1170421098', 'w1041291404', 'w132683355', 'w907910069', 'w1121236884', 'w230852029']);

function key(x: number, z: number) {
  const { cx, cz } = miamiCellOf(x, z);
  return miamiCellKey(cx, cz);
}

// Narrow the shipped point-in-building check to ground footprints in
// each cell, with enough overlap for the widest pad checked below.
const cells = new Map<number, (typeof data)[]>();
data.ids.forEach((id, b) => {
  const { buildingPrism, prismRing, ringStart, xz } = data;
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (let p = buildingPrism[b]!; p < buildingPrism[b + 1]!; p++) {
    if (data.prismBottom[p]! > 0) continue;
    const r = prismRing[p]!;
    for (let i = ringStart[r]!; i < ringStart[r + 1]!; i++) {
      const x = xz[2 * i]!, z = xz[2 * i + 1]!;
      west = Math.min(west, x);
      east = Math.max(east, x);
      north = Math.min(north, z);
      south = Math.max(south, z);
    }
  }
  if (!Number.isFinite(west)) return;
  const a = miamiCellOf(west - 10, north - 10), c = miamiCellOf(east + 10, south + 10);
  const building = { ...data, ids: [id], buildingPrism: buildingPrism.subarray(b, b + 2) };
  for (let x = a.cx; x <= c.cx; x++) for (let z = a.cz; z <= c.cz; z++) {
    const k = miamiCellKey(x, z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(building);
  }
});
const wallAt = (x: number, z: number, pad: number) =>
  cells.get(key(x, z))?.find((d) => blockoutBuildingAt(d, x, z, pad) >= 0)?.ids[0];

function measure({ points }: Road) {
  const dist = [0];
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1]!, [u, v] = points[i]!;
    dist.push(dist[i - 1]! + Math.hypot(x - u, z - v));
  }
  const length = dist.at(-1)!;
  function at(f: number): Pt {
    const s = f * length;
    let j = 1;
    while (j + 1 < dist.length && dist[j]! < s) j++;
    const a = points[j - 1]!, b = points[j]!;
    const t = (s - dist[j - 1]!) / (dist[j]! - dist[j - 1]!);
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }
  return { length, at };
}
const detail = motor.filter((r) => r.class !== 'motorway' && !r.level && (!r.tunnel || r.tunnelAt) && inArea(measure(r).at(0.5)));

// Explicit exceptions to a round trip on the directed surface graph. Access
// drives include one-way garage aisles and paths cut by a private tunnel.
const access = `w1034890358 w1041285572 w1041285573 w1057121045 w1057121046 w1111512291 w1111512295 w1111967274
w1111967275 w1112044258 w1112044259 w1112044259 w1152835693 w1177208673 w1192399200 w1196614242
w1196881948 w1196881949 w1196881950 w1196881951 w1196881952 w1196886063 w1196893503 w1196893505
w1196893506 w1196893508 w1196893511 w1202362229 w1202362230 w1202362231 w1211527924 w1213004072
w1229231958 w1236558232 w1303639719 w1303639722 w1313008633 w1354612640 w1365461844 w1367243749
w1380624049 w1387135384 w1409205592 w1420126624 w1420126625 w1420126627 w1455234692 w1472056681
w161932706 w161932710 w161932712 w161932731 w300225800 w465520745 w549567200 w674891319
w705232107 w732258211 w732258212 w738170273 w738577734 w749858690 w792862986 w802754541
w802754541 w802754542 w802754542 w802754543 w812647397 w817492605 w817935546 w818755331
w818755332 w821243497 w832592117 w847118848 w847118849 w876601765 w876601767 w948043474
w957198478 w957198479 w957214979 w957214980 w968277490`.split(/\s+/).sort();

describe('Brickell and Downtown streets (#1221)', () => {
  it('connects both directions to Brickell Avenue through source connectors, including the river decks', () => {
    const out = new Map<number, number[]>(), incoming = new Map<number, number[]>();
    function edge(a: number, b: number) {
      if (!out.has(a)) out.set(a, []);
      if (!incoming.has(b)) incoming.set(b, []);
      out.get(a)!.push(b);
      incoming.get(b)!.push(a);
    }
    // Include continuations beyond the detail cut and the short elevated
    // piece on NW 7th Avenue. No shortcuts via a motorway, tunnel or overpass.
    for (const r of motor) {
      if (r.class === 'motorway' || (r.level || r.bridge) && !decks.has(r.id)) continue;
      for (let i = 1; i < r.connectors.length; i++) {
        const [a, lo] = r.connectors[i - 1]!, [b, hi] = r.connectors[i]!;
        if (r.tunnel && !covered.has(r.osm) && (!r.tunnelAt || r.tunnelAt.some(([u, v]) => u < hi && v > lo))) continue;
        if (r.oneway !== 'backward') edge(a, b);
        if (r.oneway !== 'forward') edge(b, a);
      }
    }
    const start = detail.find((r) => r.osm === 'w86302448')!.connectors[0]![0];
    function reach(graph: Map<number, number[]>) {
      const seen = new Set([start]);
      for (const n of seen) for (const next of graph.get(n) ?? []) seen.add(next);
      return seen;
    }
    const from = reach(out), back = reach(incoming);
    const exceptions = detail.filter((r) => r.connectors.some(([n]) => !from.has(n) || !back.has(n)));
    expect(detail.length).toBeGreaterThan(2700);
    expect(exceptions.filter((r) => r.class !== 'service').map((r) => r.osm).sort()).toEqual([
      'w1196165977', // NE 14th Terrace, into a one-way service loop
      'w1257218164', // I-395 approach at the motorway transition
      'w38885608', // compound record with I-95 exit w199395562
    ]);
    expect(exceptions.filter((r) => r.class === 'service').map((r) => r.osm).sort()).toEqual(access);
  });

  it('accounts for every end and gives every public dead end turning room clear of walls', () => {
    const arms = new Map<number, number>();
    for (const r of motor) for (const [n, t] of r.connectors) arms.set(n, (arms.get(n) ?? 0) + (t === 0 || t === 1 ? 1 : 2));
    const { apronXz } = data;
    let turns = 0, entrances = 0;
    const confined: string[] = [];
    for (const r of detail) for (const k of [0, -1]) {
      const [node, fraction] = r.connectors.at(k)!;
      expect(fraction, r.osm).toBe(k === 0 ? 0 : 1);
      if (arms.get(node)! > 1) continue;
      if (r.class === 'service') {
        // Service drives use the surrounding paved lot. Look back from
        // the door for a clear multi-point turn within the same driveway.
        const road = measure(r);
        let clear = false;
        for (let m = 0; m <= road.length && !clear; m++) {
          const [x, z] = road.at(k ? 1 - m / road.length : m / road.length);
          clear = wallAt(x, z, 3.6) === undefined;
        }
        if (!clear) confined.push(r.osm);
        entrances++;
        continue;
      }
      expect(r.oneway, r.osm).toBeUndefined();
      const road = measure(r);
      let nearest = Infinity;
      for (let i = 0; i < apronXz.length; i += 2) {
        const x = apronXz[i]!, z = apronXz[i + 1]!;
        const [a, b] = r.points.at(k)!;
        if (Math.hypot(x - a, z - b) > 50.1) continue;
        for (let m = 0; m <= Math.min(50, road.length); m++) {
          const [u, v] = road.at(k ? 1 - m / road.length : m / road.length);
          nearest = Math.min(nearest, Math.hypot(x - u, z - v));
        }
      }
      expect(nearest, r.osm).toBeLessThan(0.1);
      turns++;
    }
    expect(entrances).toBe(609);
    expect(confined.sort()).toEqual([
      'w1202938361', // 3.8 m stub off w300208693
      'w300204858',  // garage inside bk-w570388347
      'w484587336',  // 4 m spur off the w1548628300 aisle
    ]);
    expect(turns).toBe(35);
    expect(apronXz.length).toBe(turns * 2);
    for (let i = 0; i < apronXz.length; i += 2) expect(wallAt(apronXz[i]!, apronXz[i + 1]!, 3.9)).toBeUndefined();
  });

  it('keeps the built ribbons on source and uses the recorded road and sidewalk widths', () => {
    const furniture = readLocal<{
      sections: { streetIds: string[]; sidewalkWidthM: Pt | null }[];
      classDefaults: Record<string, { sidewalkWidthM: Pt | null }>;
    }>('street-furniture.json');
    const { streetStart, streetKind, streetWidth, streetXz: xz, sidewalk } = data;
    const nearby = new Map<number, Road[]>();
    for (const r of motor) {
      const { length, at } = measure(r);
      for (let k = 0; k <= Math.ceil(length / 32); k++) {
        const [x, z] = at(Math.min(1, k * 32 / length));
        for (const u of [x - 18, x + 18]) for (const v of [z - 18, z + 18]) {
          const id = key(u, v);
          if (!nearby.has(id)) nearby.set(id, []);
          if (!nearby.get(id)!.includes(r)) nearby.get(id)!.push(r);
        }
      }
    }
    const traced = new Set<string>();
    const scope = new Set(detail);
    let checked = 0;
    for (let s = 0; s < streetKind.length; s++) {
      if (streetKind[s] !== 0) continue;
      const begin = streetStart[s]!, end = streetStart[s + 1]!;
      const p = (i: number): Pt => [xz[i * 2]!, xz[i * 2 + 1]!];
      if (!inArea(p(begin)) && !inArea(p(end - 1)) && !sidewalk[s]) continue;
      const matches = nearby.get(key(...p(begin)))?.filter((r) => {
        if (Math.abs(r.widthM - streetWidth[s]!) > 0.051) return false;
        for (let i = begin; i < end; i++) {
          if (!r.points.some((a, j) => j && segDistance(...p(i), ...r.points[j - 1]!, ...a) < 0.5)) return false;
        }
        return true;
      }) ?? [];
      expect(matches.length, p(begin).join(',')).toBeGreaterThan(0);
      for (const r of matches.filter((road) => scope.has(road))) {
        traced.add(r.id);
        const widths = meta.classDefaultsM[r.link ? '*_link' : r.class]!;
        expect(r.widthM, r.osm).toBe(r.oneway ? widths.oneWay : widths.twoWay);
        const range = furniture.sections.find((section) => section.streetIds.includes(r.id))?.sidewalkWidthM ?? furniture.classDefaults[r.class]!.sidewalkWidthM;
        if (range && matches.length === 1) {
          const walk = (sidewalk[s]! & 63) / 10;
          expect(walk, r.osm).toBeGreaterThanOrEqual(range[0]);
          expect(walk, r.osm).toBeLessThanOrEqual(range[1]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1400);
    expect(detail.filter((r) => !traced.has(r.id) && !decks.has(r.id)).map((r) => r.osm)).toEqual([]);
  });

  it('crosses each ground tile seam on the mainland asphalt without a 15 cm step', () => {
    const field = shippedGround(MIAMI_DATA_DIR + '/ground');
    const { streetStart, streetKind, streetXz: xz } = data;
    let seams = 0;
    for (let s = 0; s < streetKind.length; s++) {
      if (streetKind[s] !== 0) continue;
      for (let j = streetStart[s]! + 1; j < streetStart[s + 1]!; j++) {
        const [x, z, u, v] = [xz[2 * j - 2]!, xz[2 * j - 1]!, xz[2 * j]!, xz[2 * j + 1]!];
        const a = tileAt(x, z), b = tileAt(u, v);
        const check = (f: number) => {
          const p = x + f * (u - x), q = z + f * (v - z);
          if (!inArea([p, q])) return;
          const h = (delta: number) => miamiGroundY(p + Math.sign(u - x) * delta, q + Math.sign(v - z) * delta, field);
          expect(Math.abs(h(0.01) - h(-0.01)), [p, q].join(',')).toBeLessThan(0.15);
          seams++;
        };
        for (let k = Math.min(a.tx, b.tx) + 1; k <= Math.max(a.tx, b.tx); k++) check((k * MIAMI_TILE - x) / (u - x));
        for (let k = Math.min(a.tz, b.tz) + 1; k <= Math.max(a.tz, b.tz); k++) check((k * MIAMI_TILE - z) / (v - z));
      }
    }
    expect(seams).toBeGreaterThan(500);
  });

  it('keeps a car clear of ground-floor walls even on untagged passages like Brickell City Centre', () => {
    for (const r of detail) {
      if (r.class === 'service') continue;
      const { length, at } = measure(r);
      // 1.2 m radius every metre covers a continuous 2 m driving line.
      for (let m = 0; m <= Math.ceil(length); m++) {
        const p = at(Math.min(1, m / length));
        const hit = wallAt(...p, 1.2);
        if (hit) throw new Error(`${r.osm} at ${p}: blocked by ${hit}`);
      }
    }
  });

  it('opens the public covered ways through the massing with room for a car', () => {
    const found = new Set<string>();
    for (const r of detail.filter((road) => covered.has(road.osm))) {
      const { length, at } = measure(r);
      for (const [a, b] of r.tunnelAt!) {
        for (let i = 0; i <= Math.ceil((b - a) * length); i++) {
          const p = at(Math.min(b, a + i / length));
          expect(wallAt(...p, r.widthM / 2), r.osm).toBeUndefined();
        }
      }
      found.add(r.osm);
    }
    expect(found).toEqual(covered);
  });
});
