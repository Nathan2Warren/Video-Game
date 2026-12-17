/**
 * F7 (#1575): where a street meets a low bridge's road on land (crossings.json `junctions`, found by
 * tools/miami/py/crossings_bake.py), the road comes down to the street, so no step or embankment wall stands across it.
 * A junction too near the water to be held there with the deck still over it gives way (`junctionsDropped`): the street
 * meets the road as a T on its ramp, and no embankment collider stands on that street (`noFill`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ViaductIndex } from '../../../packages/shared/src/viaduct';
import { viaductColliders, type ViaductCollider } from '../../../packages/shared/src/viaduct-physics';
import { MIAMI_DATA_DIR, readLocal, readPlaced } from './data';
import { crossingBoxes, crossingPose, decodeCrossings, miamiCrossings, roadY, sectionAt, type CarriagewayData, type CrossingBox, type CrossingsData } from '../../../packages/shared/src/world/miami/crossings';
import { CROSSING_RUN_FIT, CROSSING_RUN_TURN } from '../../../packages/shared/src/world/miami/crossings-physics';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';

interface Item { id: string; osm: string; class: string; name?: string; widthM: number; points: [number, number][]; bridge?: boolean; bridgeAt?: [number, number][] }

const read = (p: string): string => readFileSync(p, 'utf8');
const MANIFEST = JSON.parse(read(join(MIAMI_DATA_DIR, '../../tools/miami/py/crossings-manifest.json'))) as { crossings: { carriageways: { id: string; names?: string[] }[] }[] };
const NAMES = new Map(MANIFEST.crossings.flatMap((c) => c.carriageways.map((cw) => [cw.id, new Set(cw.names ?? [])] as const)));
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'living_street']);
const ALL = readPlaced<{ items: Item[] }>('streets.json').items;
const items = new Map(ALL.map((it) => [it.id, it]));
const FULL = readPlaced<{ drivable: CrossingsData }>('crossings.json').drivable;
type Full = CarriagewayData & { junctionsDropped?: [number, string][]; osmWays?: string[] };
const low = FULL.crossings.flatMap((c) => c.carriageways.filter((cw) => (cw.deckProfile ?? c.deckProfile) === 'low')) as Full[];
const built = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
/** The streets lie on Miami's shipped ground (#1338), and the crossings are baked on it (crossings_bake.py ground_y). */
const field = shippedGround(join(MIAMI_DATA_DIR, 'ground'));
const groundY = (x: number, z: number): number => miamiGroundY(x, z, field);


/** The stretches of an item MI3 lays as street (y 0): all of it but its bridged ranges, as segments [ax, az, bx, bz]. */
function laid(it: Item): [number, number, number, number][] {
  const cum = [0];
  for (let i = 1; i < it.points.length; i++) cum.push(cum[i - 1]! + Math.hypot(it.points[i]![0] - it.points[i - 1]![0], it.points[i]![1] - it.points[i - 1]![1]));
  const len = cum[cum.length - 1]! || 1;
  const bridged = it.bridgeAt ?? (it.bridge ? [[0, 1] as [number, number]] : []);
  const out: [number, number, number, number][] = [];
  for (let i = 0; i + 1 < it.points.length; i++) {
    const mid = (cum[i]! + cum[i + 1]!) / 2 / len;
    if (bridged.some(([a, b]) => mid > a && mid < b)) continue;
    out.push([it.points[i]![0], it.points[i]![1], it.points[i + 1]![0], it.points[i + 1]![1]]);
  }
  return out;
}

const toSeg = (x: number, z: number, ax: number, az: number, bx: number, bz: number): number => {
  const [vx, vz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
  return Math.hypot(x - ax - vx * t, z - az - vz * t);
};

/** crossings_bake.py PIER_HEADROOM: a deck's soffit this far over a street has room for a road under it. */
const PIER_HEADROOM = 0.5;
/** What a vehicle on an MI3 street needs under a deck that passes over it (m): the bus is 2.72 m to its roof (bus.ts). */
const STREET_HEADROOM = 2.9;
/**
 * The one exception (docs/miami/approximations.md): the Alton Road flyover touches down in Alton Road's median, its
 * right edge over the northbound lanes' kerb side. Its last 8 m are retained fill (manifest `retainedM`); its soffit
 * over that edge where the deck ends is 2.3 m (cars pass under it; the bus doesn't).
 */
const LOW_HEADROOM: Readonly<Record<string, number>> = { 'alton-flyover': 2.2 };

/** Whether (x, z) is inside a box's footprint in plan (its length along its pitched top, over-estimated a little). */
const overBox = (b: CrossingBox, x: number, z: number): boolean => {
  const [dx, dz] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const [px, pz] = [x - b.x, z - b.z];
  return Math.abs(px * dx + pz * dz) <= b.sx / 2 && Math.abs(-px * dz + pz * dx) <= b.sz / 2;
};

/** Points over a street's strip: every half metre along its line, and across its width. */
function strip(it: Item): [number, number][] {
  const out: [number, number][] = [];
  const half = it.widthM / 2;
  for (let i = 0; i + 1 < it.points.length; i++) {
    const [a, b] = [it.points[i]!, it.points[i + 1]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    for (let s = 0; s <= len; s += 0.5)
      for (let o = -half; o <= half + 1e-9; o += half / 4) out.push([a[0] + ux * s - uz * o, a[1] + uz * s + ux * o]);
  }
  return out;
}

describe('low bridges meet their streets (F7 #1575)', () => {
  it('holds every junction it keeps at street level', () => {
    let kept = 0;
    for (const cw of low)
      for (const s of cw.junctions ?? []) {
        const m = built.find((b) => b.data.id === cw.id)!;
        const p = crossingPose(m.viaduct, s);
        expect(Math.abs(roadY(cw, s) - groundY(p.x, p.z)), `${cw.id} junction at ${s}`).toBeLessThan(0.1);
        kept++;
      }
    expect(kept).toBe(23);
  });

  it('stands no embankment on the street of a junction it lets go, and lets go only the two too near the water', () => {
    const dropped: string[] = [];
    for (const cw of low)
      for (const [s, street] of cw.junctionsDropped ?? []) {
        dropped.push(`${cw.id} ${Math.round(s)}`);
        const it = items.get(street);
        expect(it, street).toBeDefined();
        const m = built.find((b) => b.data.id === cw.id)!;
        const fills = crossingBoxes(m).filter((b) => b.kind === 'fill');
        // The strip near the junction (the street may run on along the road elsewhere).
        let i = 0;
        while (i < m.viaduct.s.length - 2 && m.viaduct.s[i + 1]! < s) i++;
        const p = m.viaduct.points[i]!;
        for (const [x, z] of strip(it!)) {
          if (Math.hypot(x - p.x, z - p.z) > 25) continue;
          for (const b of fills) expect(overBox(b, x, z), `${cw.id}: embankment on ${street} at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
        }
      }
    // NW 11th Street's NW 9th Court (the deck's road is 0.4 m over the street there, under an embankment's height) and
    // a service road 7 m off the Collins Canal at Alton Road northbound (crossings_bake.py MIN_WATER_CLEAR).
    expect(dropped.sort()).toEqual(['alton-rd-nb 55', 'nw-11th-st 89']);
  });
  it("passes over every MI3 street a vehicle's headroom up, or meets it at grade", () => {
    let over = 0;
    const least = new Map<string, number>();
    for (const cw of low) {
      const m = built.find((b) => b.data.id === cw.id)!;
      const v = m.viaduct;
      const w = v.width / 2;
      // MI3's drivable streets near it but its own (its OSM ways, the street it is routed along: crossings_bake.py
      // street_strips), which run on under its deck as its approaches.
      const own = new Set(cw.osmWays ?? []);
      const names = NAMES.get(cw.id) ?? new Set<string>();
      const xs = v.points.map((p) => p.x);
      const zs = v.points.map((p) => p.z);
      const [x0, x1, z0, z1] = [Math.min(...xs) - 40, Math.max(...xs) + 40, Math.min(...zs) - 40, Math.max(...zs) + 40];
      const strips = ALL.filter((it) => DRIVABLE.has(it.class) && !own.has(it.osm) && !(it.name && names.has(it.name)) && it.points.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1)).flatMap((it) =>
        laid(it).map((s) => [...s, it.widthM / 2] as const),
      );
      for (let i = 0; i < v.points.length; i++) {
        const s = v.s[i]!;
        if (sectionAt(m.data, s) !== 'bridge') continue;
        const p = crossingPose(v, s);
        // The streets lie on Miami's ground (#1338): the headroom is over the ground where each one runs.
        const under = p.h - v.depth;
        const soffit = under - groundY(p.x, p.z);
        // At grade (a slab landing on its bank by a street): a car on that street meets the road, it doesn't pass under.
        if (soffit <= PIER_HEADROOM) continue;
        for (const o of [-w, -w / 2, 0, w / 2, w]) {
          const [x, z] = [p.x - p.dz * o, p.z + p.dx * o];
          if (!strips.some(([ax, az, bx, bz, half]) => toSeg(x, z, ax, az, bx, bz) < half)) continue;
          least.set(cw.id, Math.min(least.get(cw.id) ?? Infinity, under - groundY(x, z)));
          over++;
        }
      }
    }
    for (const [id, h] of least) expect(h, id).toBeGreaterThan(LOW_HEADROOM[id] ?? STREET_HEADROOM);
    // The exception is still one (raise it to STREET_HEADROOM when it is fixed).
    expect(least.get('alton-flyover')).toBeLessThan(STREET_HEADROOM);
    expect(over).toBeGreaterThan(10);
  });
});

/** Intersect a vertical line with the pitched lower face of a game deck box.
 * Rotate the box's local axes into the world using its unit quaternion. */
function underside(b: ViaductCollider, x: number, z: number): number {
  const { x: i, y: j, z: k, w: r } = b.q;
  const u = x - b.x, v = z - b.z;
  const dy = (-b.hy - 2 * (i * j - r * k) * u - 2 * (j * k + r * i) * v) / (1 - 2 * (i * i + k * k));
  const along = (1 - 2 * (j * j + k * k)) * u + 2 * (i * j + r * k) * dy + 2 * (i * k - r * j) * v;
  const across = 2 * (i * k + r * j) * u + 2 * (j * k - r * i) * dy + (1 - 2 * (i * i + j * j)) * v;
  return Math.abs(along) <= b.hx && Math.abs(across) <= b.hz ? b.y + dy : Infinity;
}

it.each([
  { fit: 'standard', turn: undefined, tolerance: undefined },
  { fit: 'Miami zone', turn: CROSSING_RUN_TURN, tolerance: CROSSING_RUN_FIT },
])('clears BH13 and the 4.1 m floor at interstate cross streets with $fit colliders (#1233)', ({ turn, tolerance }) => {
  type Street = Item & { level?: number; levelRules?: [number, number, number][]; tunnel?: boolean; tunnelAt?: [number, number][]; osmWays?: [string, [number, number]][] };
  const { interstate } = readLocal<{ interstate: { nbi: string; roadClearanceFt: number[] }[] }>('water/bridges.json');
  // Rounded bridge start station on this directional road. These are road
  // structure matches only. A median outside the slab cannot set the top.
  const structures: Record<string, string> = {
    'sb:349': '870358', 'sb:1150': '870357', 'sb:1559': '870356', 'sb:3760': '870355', 'sb:4292': '870354',
    'nb:744': '870448', 'nb:1453': '870451', 'nb:1973': '870452', 'nb:2465': '870453', 'nb:4537': '870454',
  };
  const least = new Map<string, { gap: number; street: string; at: number }>();
  const roads = built.filter((b) => ['i-95', 'i-395', 'macarthur'].includes(b.crossing.id));
  // The ends overlap. Include the adjoining box even when surfaceAt still
  // returns I-395 (the last 15 cm on westbound used to clip the clearance).
  const boxes = viaductColliders(roads.map((m) => m.viaduct), turn, tolerance).filter((b) => b.kind === 'deck');
  for (const m of roads) {
    // Both directions include surface approaches that touch their twin at
    // the median. Neither is a cross street beneath the opposing slab.
    const own = new Set(FULL.crossings.find((c) => c.id === m.crossing.id)!.carriageways.flatMap((c) => (c as Full).osmWays ?? []));
    const index = new ViaductIndex([m.viaduct]);
    const xs = m.viaduct.points.map((p) => p.x), zs = m.viaduct.points.map((p) => p.z);
    const west = Math.min(...xs), east = Math.max(...xs), north = Math.min(...zs), south = Math.max(...zs);
    for (const it of ALL as Street[]) {
      if (it.level || (!DRIVABLE.has(it.class) && it.class !== 'unknown') || own.has(it.osm) || it.osmWays?.some(([id]) => own.has(id))) continue;
      if ((it.bridge && !it.bridgeAt) || (it.tunnel && !it.tunnelAt)) continue;
      const cuts = [...it.bridgeAt ?? [], ...it.tunnelAt ?? []];
      for (const [level, a, b] of it.levelRules ?? []) if (level) cuts.push([a, b]);
      const len = it.points.reduce((sum, [x, z], i, ps) => i ? sum + Math.hypot(x - ps[i - 1]![0], z - ps[i - 1]![1]) : 0, 0);
      let s = 0;
      for (let j = 1; j < it.points.length; j++) {
        const [ax, az] = it.points[j - 1]!, [bx, bz] = it.points[j]!;
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
        if (l < 1e-6) continue;
        const start = s;
        s += l;
        const reach = (it.widthM + m.viaduct.width) / 2 + 1;
        if (Math.max(ax, bx) < west - reach || Math.min(ax, bx) > east + reach
          || Math.max(az, bz) < north - reach || Math.min(az, bz) > south + reach) continue;
        const near = boxes.filter((b) => {
          const pad = b.hx + b.hz + b.hy + it.widthM / 2;
          return b.x >= Math.min(ax, bx) - pad && b.x <= Math.max(ax, bx) + pad && b.z >= Math.min(az, bz) - pad && b.z <= Math.max(az, bz) + pad;
        });
        if (!near.length) continue;
        // The skew street at the joint clipped the end box by less than a
        // quarter metre. Include both kerbs and sample it at 12.5 cm.
        const rate = it.osm === 'w1228196958' ? 8 : 2;
        const n = Math.ceil(l * rate), w = Math.ceil(it.widthM * rate);
        for (let i = 0; i <= n; i++) {
          const f = (start + l * i / n) / len;
          if (cuts.some(([a, b]) => a <= f && f <= b)) continue;
          for (let k = 0; k <= w; k++) {
            const d = it.widthM * (k / w - 0.5);
            const x = ax + dx * i / n - dz * d / l, z = az + dz * i / n + dx * d / l;
            const road = index.surfaceAt(x, z);
            if (!road) continue;
            const sec = m.sections.find((a) => a.s0 <= road.along && road.along < a.s1);
            if (sec?.kind !== 'bridge') continue;
            // The unbound mainland spans on the MacArthur lines carry I-395
            // to Biscayne. Its two surveyed marine spans belong to #1227.
            if (m.data.structures?.some((r) => r.start <= road.along && road.along <= r.end)) continue;
            const gap = Math.min(...near.map((b) => underside(b, x, z))) - groundY(x, z);
            const key = (m.crossing.id === 'macarthur' ? m.data.id : m.data.id.slice(-2)) + ':' + Math.round(sec.s0);
            if (gap < (least.get(key)?.gap ?? Infinity)) least.set(key, { gap, street: it.name ?? it.osm, at: road.along });
          }
        }
      }
    }
  }
  // A removed or reclassified street must not silently drop a formerly failing section.
  const unassigned = [
    'eb:105', 'eb:804', 'eb:875', 'wb:0', 'sb:4979', 'nb:5013', 'nb:265',
    'macarthur-eb:0', 'macarthur-wb:5386', 'macarthur-wb:5737', 'macarthur-wb:5909',
  ];
  for (const key of [...Object.keys(structures), ...unassigned]) expect(least.has(key), key).toBe(true);
  for (const [key, { gap, street, at }] of least) {
    const record = interstate.find((r) => r.nbi === structures[key]);
    const required = Math.max(4.1, record ? Math.min(...record.roadClearanceFt) * 0.3048 : 0);
    if (structures[key]) expect(record, key).toBeDefined();
    const label = key + ' over ' + street + ' at ' + at.toFixed(1) + ' m, needs ' + required.toFixed(3) + ' m';
    expect.soft(gap, label).toBeGreaterThanOrEqual(required);
  }
}, 30_000);

it('sets the westbound I-395 abutment clear of both kerbs of the skew street at the joint (#1233)', () => {
  const street = ALL.find((it) => it.osm === 'w1228196958')!;
  const westbound = built.find((m) => m.data.id === 'macarthur-wb')!;
  const walls = crossingBoxes(westbound).filter((b) => b.kind === 'fill');
  expect(walls.length).toBeGreaterThan(0);
  const blocked = strip(street).find(([x, z]) => walls.some((b) => overBox(b, x, z)));
  expect(blocked).toBeUndefined();
});
