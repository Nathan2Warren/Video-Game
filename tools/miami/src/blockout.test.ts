/**
 * MI3: the blockout data (packages/shared/src/world/miami/blockout-data.ts, written by py/blockout.py) against the
 * shipped buildings and streets it comes from: the right buildings are in (the four districts and the mainland and
 * Miami Beach outer ones whose centroid is on the built lands; none on the bay's islands waiting for their research),
 * each outline within 0.1 m of its source vertex for vertex, heights as built, and every street point on the lands.
 */
import { kasayaPrisms } from '../../../packages/shared/src/world/miami/kasaya';
import { COURTHOUSE_ID, COURTHOUSE_PODIUM } from '../../../packages/shared/src/world/miami/courthouse';
import { courthouseData } from './courthouse';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OLYMPIA_MARQUEE, OLYMPIA_SOFFIT } from '../../../packages/shared/src/world/miami/olympia';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { ARSHT_PODIUM, KNIGHT, ZIFF, arshtParts } from '../../../packages/shared/src/world/miami/arsht';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { oceanDriveStreet, OCEAN_DRIVE_SECTION, OCEAN_DRIVE_STREET_INPUT } from '../../../packages/shared/src/world/miami/ocean-drive-street-entry';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { SUPERCAR_SPOT_PLACES } from '../../../packages/shared/src/world/supercar-spots';
import { MIAMI_HERO_IDS, WALDORF_ID } from '../../../packages/shared/src/world/miami/heroes';
import { podiumRoofOf } from '../../../packages/shared/src/world/miami/tower-record';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { insideLand } from '../../../packages/shared/src/world/block';
import { MUSEUM_PARK_BUILDING } from '../../../packages/shared/src/world/miami/museum-park';
import { loadLandmarks, loadPodiumRoofs, MIAMI_ORIGIN, readLocal, readPlaced, type Pt } from './data';

/** Packet-local metres (Ocean Drive and 5th Street origin) to world metres. */
const world = ([x, z]: readonly [number, number]): Pt => [x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]];

interface Building {
  id: string;
  footprintSource?: string;
  district: string;
  place?: string | null;
  outline: Pt[];
  holes?: Pt[][];
  roofM: number;
  destructible?: boolean;
}
interface Part {
  id: string;
  buildingId: string;
  outline: Pt[];
  roofM: number;
  minHeightM?: number | null;
  levels?: number | null;
}
const source = readPlaced('buildings.json') as { items: Building[]; parts: Part[] };
/**
 * The roof a part is built to: its own, or where the contamination rule fires (#1422: a podium part carrying its
 * tower's LiDAR roof) its roof measured clear of the tower (py/podium-roofs.json), else its storeys; blockout.py
 * podium_roof, listed part by part in towers.test.ts.
 */
const podiumRoofs = loadPodiumRoofs();
const builtRoof = (q: Part): number => podiumRoofOf({ id: q.id, levels: q.levels ?? null, roofM: q.roofM }, undefined, podiumRoofs) ?? q.roofM;
const marks = loadLandmarks().items;
const mark = (key: string) => marks.find((m) => m.key === key)!;
const framed = mark('1428-brickell');
const frameRoofM = 30 * 3.92; // #1223 AC8, October 2026 framing and the estimated facade pitch.
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
// Buildings built from bespoke prisms instead of their OSM parts: museum-park.test.ts checks them against their design.
const BESPOKE = new Set([MUSEUM_PARK_BUILDING]);
/** Landmarks' LiDAR roof windows (py/blockout.py builds the prism a window names to it): building id -> [part id or null (the tallest prism), roof]. */
const windows = new Map<string, [string | null, number][]>();
for (const m of marks) {
  if (m.buildingId && m.measuredRoofM !== null) (windows.get(m.buildingId) ?? windows.set(m.buildingId, []).get(m.buildingId)!).push([m.partId ?? null, m.measuredRoofM]);
}

// #1221: retain the whole outline above the covered street. Ground-floor
// supports are additional prisms, checked against the street in mainland-streets.test.ts.
const PASSAGES = new Map([
  ['dt-w300232868', 20.4], ['dt-w300232869', 20.4],
  ['dt-w436123238', 5.5], ['bk-w644378878', 4.5], ['bk-w1296756252', 3.8],
  ['bk-w813418718', 6.8], ['dt-w583609776', 8], ['dt-r6719022', 6.8],
  ['dt-w454118783', 5.5], ['dt-w995322725', 5.5], ['dt-w652081847', 5.5], ['dt-w301421310', 5.5],
  ['dt-w444351432', 5.5], ['dt-w704206422', 5.5], ['dt-w652081849', 5.5],
]);
const supports = (id: string) => id === 'dt-w300232868' || id === 'dt-w300232869' ? 1
  : id === 'dt-w583609776' || id === 'bk-w813418718' ? 3 : 2;
const BUILT = ['Miami Beach', 'Miami Beach sand', 'Miami Beach north of Collins Canal', 'Downtown Miami', 'Spring Garden', 'Brickell', 'Brickell Key'];
const lands = MIAMI_LANDS.filter((l) => BUILT.includes(l.name));
const BLOCKED = ['venetian-islands', 'palm-island', 'hibiscus-island', 'star-island', 'fisher-island', 'dodge-island', 'virginia-key', 'watson-island'];

/** A polygon's area centroid (as shapely's). */
function centroid(ring: readonly Pt[]): Pt {
  let [a, cx, cz] = [0, 0, 0];
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const c = x0 * z1 - x1 * z0;
    a += c;
    cx += (x0 + x1) * c;
    cz += (z0 + z1) * c;
  }
  return [cx / (3 * a), cz / (3 * a)];
}

describe("Miami's blockout data (MI3) against its sources", () => {
  const byId = new Map(source.items.map((b) => [b.id, b]));
  const index = new Map(d.ids.map((id, i) => [id, i]));

  it('holds the four districts and the mainland and Miami Beach outer buildings on the built lands, and none on the bay islands', () => {
    // #1337's LiDAR traces are left out (low-confidence shapes the island build tickets place).
    const wanted = source.items.filter((b) => b.footprintSource !== 'lidar-trace' && (['south-beach', 'south-pointe', 'brickell', 'downtown'].includes(b.district) || (b.district === 'outer' && [undefined, null, 'mainland', 'miami-beach'].includes(b.place))) && !BLOCKED.includes(b.place ?? ''));
    const on = wanted.filter((b) => {
      const [x, z] = centroid(b.outline);
      return lands.some((l) => insideLand(l, x, z));
    });
    // A centroid within a few centimetres of a land's edge can fall either way between shapely and this test.
    expect(Math.abs(on.length - d.ids.length)).toBeLessThanOrEqual(2);
    expect(d.ids.length).toBeGreaterThan(7500);
    for (const id of d.ids) {
      const b = byId.get(id)!;
      expect(b, id).toBeDefined();
      expect(BLOCKED.includes(b.place ?? ''), id).toBe(false);
    }
    expect(new Set(d.ids).size).toBe(d.ids.length);
  });

  it("ships each building's destructible flag as buildings.json has it (#1574, #1288)", () => {
    // buildings.json says it only where it is false (heroes and Waldorf). Absent means true.
    for (const b of source.items) expect(b.destructible, b.id).toBe(b.id === WALDORF_ID || MIAMI_HERO_IDS.has(b.id) ? false : undefined);
    d.ids.forEach((id, i) => expect(d.destructible[i] === 1, id).toBe(byId.get(id)!.destructible ?? true));
  });

  it("reads grid.py's hero ids from heroes.ts: the same set the stamps used", () => {
    const text = readFileSync(new URL('../../../packages/shared/src/world/miami/heroes.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const listed = (/MIAMI_HERO_IDS[^=]*=\s*new Set(?:<[^>]*>)?\(\s*(\[[\s\S]*?\])?\s*\)/.exec(text)?.[1] ?? '').match(/'[^']*'|"[^"]*"/g) ?? [];
    expect(new Set(listed.map((q) => q.slice(1, -1)))).toEqual(new Set(MIAMI_HERO_IDS));
  });

  it('keeps every outline within 0.1 m of its source, vertex for vertex, and builds each to its roof', () => {
    let checked = 0;
    for (const [id, b] of index) {
      if (BESPOKE.has(id)) continue;
      const src = byId.get(id)!;
      const p = d.buildingPrism[b]!;
      const rings = prismRings(d, p);
      const want = [src.outline, ...(src.holes ?? [])];
      expect(rings.length, id).toBe(want.length);
      rings.forEach((ring, k) => {
        // Quantising can merge two source vertices under 0.1 m apart: every kept vertex matches one in order.
        let j = 0;
        for (const [x, z] of ring) {
          while (j < want[k]!.length && Math.hypot(want[k]![j]![0] - x, want[k]![j]![1] - z) > 0.1) j++;
          expect(j < want[k]!.length, `${id} ring ${k}`).toBe(true);
        }
        expect(ring.length).toBeGreaterThanOrEqual(want[k]!.length - 2);
      });
      const parts = source.parts.filter((q) => q.buildingId === id);
      const base = Math.min(id === framed.buildingId ? frameRoofM : src.roofM, ...parts.map(builtRoof));
      // A building without parts built to its landmark's roof window (the tallest prism is the base).
      const window = parts.length ? undefined : windows.get(id)?.find(([part]) => part === null)?.[1];
      if (id === WALDORF_ID) {
        expect(parts).toHaveLength(0);
        expect(d.buildingPrism[b + 1]! - p).toBe(10);
        expect(d.prismTop[p]).toBe(10);
        expect(d.prismTop[p + 9]).toBeCloseTo(base, 1);
      } else if (id === COURTHOUSE_ID) {
        // The full parcel stops at the colonnade roof. Its NOAA return is the second pyramid tread.
        expect(Math.abs(d.prismTop[p]! - COURTHOUSE_PODIUM)).toBeLessThanOrEqual(0.051);
        const tread = courthouseData().prisms.findIndex(q => q.role === 'tread' && q.top === base);
        expect(tread).toBeGreaterThan(0);
        expect(Math.abs(d.prismTop[p + tread]! - base)).toBeLessThanOrEqual(0.051);
      } else {
        // The Arsht outlines are the full podium. The LiDAR return is on the theatre shell above.
        const arsht = id === ZIFF || id === KNIGHT;
        const extras = arsht ? arshtParts(id) : [];
        const fly = d.buildingPrism[b + 1]! - extras.length + extras.findIndex((part) => part.role === 'fly');
        const roof = arsht ? d.prismTop[fly]! : d.prismTop[p]!;
        if (arsht) expect(Math.abs(d.prismTop[p]! - ARSHT_PODIUM), id).toBeLessThanOrEqual(0.051);
        expect(Math.abs(roof - (window ?? base)), id).toBeLessThanOrEqual(0.051);
      }
      // The full surveyed rings on Kasaya's two overhangs start at their soffits.
      const design = kasayaPrisms(id, src.outline);
      if (design) expect(d.prismBottom[p]).toBe(Math.fround(design.soffit));
      // East Flagler's canopy is raised above the ticket-booth passage.
      else if (id === OLYMPIA_MARQUEE) expect(d.prismBottom[p]).toBe(Math.fround(OLYMPIA_SOFFIT));
      else if (PASSAGES.has(id)) {
        const soffit = Math.fround(PASSAGES.get(id)!);
        expect(d.prismBottom[p], id).toBe(soffit);
        const end = d.buildingPrism[b + 1]!;
        expect(end - p, id).toBeGreaterThan(supports(id));
        for (let support = end - supports(id); support < end; support++) {
          expect(d.prismBottom[support], id).toBe(0);
          expect(d.prismTop[support], id).toBe(soffit);
        }
      } else expect(d.prismBottom[p]).toBe(0);
      checked++;
    }
    expect(checked).toBe(d.ids.length - BESPOKE.size);
  });

  it('draws a building with parts as its base up to the lowest part, and each part above it to its roof', () => {
    const withParts = d.ids.filter((id) => !BESPOKE.has(id) && source.parts.some((q) => q.buildingId === id));
    expect(withParts.length).toBeGreaterThan(20);
    for (const id of withParts) {
      const b = index.get(id)!;
      const tops = Array.from({ length: d.buildingPrism[b + 1]! - d.buildingPrism[b]! - 1 }, (_, k) => d.prismTop[d.buildingPrism[b]! + 1 + k]!);
      const want = [...source.parts.filter((q) => q.buildingId === id).map(builtRoof), ...(windows.get(id) ?? []).map(([, roof]) => roof)];
      if (id === COURTHOUSE_ID) {
        // Its part heights are returns on one stepped roof. Check every return and every bespoke solid.
        for (const w of want) expect(tops.some(t => Math.abs(w - t) <= 0.051), id).toBe(true);
        const tiers = courthouseData().prisms.slice(1);
        expect(tops.length).toBe(tiers.length);
        tiers.forEach(({ top }, i) => expect(Math.abs(tops[i]! - top)).toBeLessThanOrEqual(0.051));
      } else {
        if (PASSAGES.has(id)) {
          // The last prisms are the supports checked above. Every original
          // part above the base still reaches its measured roof.
          tops.splice(-supports(id));
          const base = d.prismTop[d.buildingPrism[b]!]!;
          for (const part of source.parts.filter((q) => q.buildingId === id)) {
            if (builtRoof(part) < base + 0.3) continue;
            // The landmark's measured window supersedes that part's P90.
            const roof = windows.get(id)?.find(([key]) => key === part.id)?.[1] ?? builtRoof(part);
            expect(tops.some((t) => Math.abs(roof - t) <= 0.051), part.id).toBe(true);
          }
        }
        if (id === 'dt-w992535952') {
          // The three surveyed levels remain in order. The extra solids end
          // at the stepped shoulders and sky deck, counted from the base.
          expect(tops).toHaveLength(6);
          [41, 46, 47].forEach((floor, i) => {
            expect(tops[i + 3]).toBeCloseTo(27.9 + floor * (207.94 - 27.9) / 52, 1);
          });
          tops.splice(3);
        }
        // Bespoke solids follow the original Knight high part, each at its own measured or designed level.
        if (id === KNIGHT) {
          const additions = arshtParts(id).map((p) => p.top);
          expect(tops.length).toBe(1 + additions.length);
          additions.forEach((h, i) => expect(Math.abs(tops[i + 1]! - h)).toBeLessThanOrEqual(0.051));
        }
        for (const t of (id === KNIGHT ? tops.slice(0, 1) : tops)) expect(want.some((w) => Math.abs(w - t) <= 0.051), id).toBe(true);
      }
    }
  });

  it('parks the street-link cars with the one-way traffic on their own carriageways', () => {
    type Street = { name: string; oneway: string | null; widthM: number; points: Pt[] };
    const { items } = readPlaced<{ items: Street[] }>('streets.json');
    const minAlignment = Math.cos((3 * Math.PI) / 180); // Same 3° tolerance as the crossing cars.
    const roads = {
      'ocean-drive': 'Ocean Drive',
      'lummus-park': 'Ocean Drive',
      'south-beach': 'Washington Avenue',
      'brickell-ave': 'Brickell Avenue',
      // The hotel presets become active when their places are in the layout.
      brooklyner: 'Ocean Drive',
      coloni: 'Ocean Drive',
      breakwaiter: 'Ocean Drive',
      cardoza: 'Ocean Drive',
    };
    const { bays } = oceanDriveStreet(OCEAN_DRIVE_STREET_INPUT);
    const occupied = new Set<number>();
    for (const [place, name] of Object.entries(roads)) {
      const drive = items.filter((s) => s.name === name && s.oneway === 'forward');
      const { x, z, yaw } = SUPERCAR_SPOT_PLACES.find((s) => s.place === place)!.at!;
      // Ocean Drive was widened for parking (#1908). Require a unique painted bay
      // and check the direction against the source lane immediately to its east.
      let laneX = x, laneZ = z;
      if (name === 'Ocean Drive') {
        const p = miamiToLocal(x, z);
        const i = bays.findIndex((bx, j) => j % 3 === 0 && Math.hypot(bx - p.x, bays[j + 1]! - p.z) < 0.01);
        expect(i, place).toBeGreaterThanOrEqual(0);
        expect(occupied.has(i), place).toBe(false);
        occupied.add(i);
        expect(Math.cos(yaw - bays[i + 2]!), place).toBeLessThan(-minAlignment);
        const inset = (OCEAN_DRIVE_SECTION.westKerb + OCEAN_DRIVE_SECTION.parkingLine) / 2;
        laneX += Math.cos(bays[i + 2]!) * inset;
        laneZ -= Math.sin(bays[i + 2]!) * inset;
      }
      // A car's forward vector (-sin yaw, -cos yaw) must follow the way at its own block.
      const aligned = drive.some(({ points, widthM }) =>
        points.some(([bx, bz], i) => {
          if (!i) return false;
          const [ax, az] = points[i - 1]!;
          if (segDistance(laneX, laneZ, ax, az, bx, bz) > widthM / 2) return false;
          return -Math.sin(yaw) * (bx - ax) - Math.cos(yaw) * (bz - az) > minAlignment * Math.hypot(bx - ax, bz - az);
        }),
      );
      expect.soft(aligned, place).toBe(true);
    }
  });

  it('runs every street and lays every park on the built lands only (no causeways, bridges or bay islands)', () => {
    const onLand = (x: number, z: number) => lands.some((l) => insideLand(l, x, z));
    let off = 0;
    for (let i = 0; i < d.streetXz.length; i += 2) if (!onLand(d.streetXz[i]!, d.streetXz[i + 1]!)) off++;
    // Clipped at the coast: a point on the edge itself can round 5 cm out.
    expect(off / (d.streetXz.length / 2)).toBeLessThan(0.02);
    for (let s = 0; s < d.streetKind.length; s++) expect(d.streetWidth[s]).toBeGreaterThan(1);
    let useOff = 0;
    for (let i = 0; i < d.useXz.length; i += 2) if (!onLand(d.useXz[i]!, d.useXz[i + 1]!)) useOff++;
    expect(useOff / (d.useXz.length / 2)).toBeLessThan(0.05);
    expect(d.streetKind.length).toBeGreaterThan(8000);
    expect(d.useKind.length).toBeGreaterThan(400);
  });
});

/**
 * The spec's spot checks (docs/MIAMI-ISLAND.md section 6) on the massing as built, the prisms the game draws and
 * collides with: roofs within 0.5 m of the LiDAR value (Miami Tower's county roof part and architectural top bound
 * it), and the packet's anchor within 3 m of the built footprint. The Clevelander's anchor is a listed miss (it sits on
 * the open pool deck, about 5 m from any roof: docs/miami/approximations.md, Known spot-check misses).
 */
describe("Miami's blockout massing against the spec's spot checks (MI3)", () => {
  const index = new Map(d.ids.map((id, i) => [id, i]));
  const inRing = (ring: readonly Pt[], [x, z]: Pt) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i]!;
      const [xj, zj] = ring[j]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const edge = (ring: readonly Pt[], [x, z]: Pt) =>
    Math.min(
      ...ring.map(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]!;
        const [dx, dz] = [bx - ax, bz - az];
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - ax - t * dx, z - az - t * dz);
      }),
    );
  /** A building's prisms: [bottom, top, outer ring]. */
  const prisms = (id: string) => {
    const b = index.get(id);
    expect(b, id).toBeDefined();
    return Array.from({ length: d.buildingPrism[b! + 1]! - d.buildingPrism[b!]! }, (_, k) => {
      const p = d.buildingPrism[b!]! + k;
      return { bottom: d.prismBottom[p]!, top: d.prismTop[p]!, ring: prismRings(d, p)[0]! as Pt[] };
    });
  };
  /** What a ray straight down at (x, z) meets first: the top of the highest prism over the point. */
  const roofAt = (id: string, at: Pt) => Math.max(0, ...prisms(id).filter((p) => inRing(p.ring, at)).map((p) => p.top));
  /** How far a point is from the building's built footprint (0 inside it). */
  const offFootprint = (id: string, at: Pt) => Math.min(...prisms(id).map((p) => (inRing(p.ring, at) ? 0 : edge(p.ring, at))));
  const top = (id: string) => Math.max(...prisms(id).map((p) => p.top));

  it.each([
    ['clevelander', 20.53, [98.37, -673.52], 5.19],
    ['breakwater', 15.78, [84.3, -589.34], 3],
    ['carlyle', 16.07, null, 3],
    ['panorama-tower', 252.04, null, 3],
    ['four-seasons', 236.735, null, 3],
  ] as const)('%s: roof within 0.5 m of %s m, anchor on the footprint', (key, roof, anchor, within) => {
    const m = mark(key);
    expect(Math.abs(top(m.buildingId!) - roof), key).toBeLessThanOrEqual(0.5);
    // (Anchors are the packet's, in its local frame; a landmark's own site is already the world's.)
    const at = (anchor ? world(anchor) : m.site) as Pt;
    expect(offFootprint(m.buildingId!, at), key).toBeLessThanOrEqual(within);
  });

  it('Breakwater: the built footprint is centred within 3 m of the anchor, and the roof over it is the main roof', () => {
    const id = mark('breakwater').buildingId!;
    expect(dist(centroid(prisms(id)[0]!.ring), world([84.3, -589.34]))).toBeLessThanOrEqual(3);
    expect(Math.abs(roofAt(id, world([84.3, -589.34])) - 15.78)).toBeLessThanOrEqual(0.5);
  });

  it('Miami Tower: roof part within 0.5 m of 184.10 m and under the 190.5 m top; anchor within 3 m of the footprint', () => {
    const id = mark('miami-tower').buildingId!;
    expect(Math.abs(top(id) - 184.1)).toBeLessThanOrEqual(0.5);
    expect(top(id)).toBeLessThanOrEqual(190.5);
    expect(offFootprint(id, world([-5959.72, 313.2]))).toBeLessThanOrEqual(3);
  });

  it('builds 1428 Brickell to the October frame while keeping its plan and future-complete neighbors intact', () => {
    const { constructionStages } = readLocal<{ constructionStages: Record<string, unknown> }>('appearance.json');
    expect(constructionStages[framed.key]).toMatchObject({ evidenceDate: '2026-10', framedFloor: 30, toppedOut: false });
    expect(framed).toMatchObject({ appearance: 'construction', status2026: 'under_construction', plannedHeightM: 262.59 });
    expect(source.items.find((b) => b.id === framed.buildingId)?.roofM).toBe(framed.plannedHeightM);
    expect(roofAt(framed.buildingId!, framed.site!)).toBeCloseTo(frameRoofM, 1);
    expect(top(framed.buildingId!)).toBeCloseTo(frameRoofM, 1);
    for (const key of ['waldorf-astoria', 'baccarat']) {
      const tower = mark(key);
      expect(tower.appearance).toBe('future-complete');
      expect(top(tower.buildingId!)).toBeCloseTo(tower.plannedHeightM!, 1);
    }
  });

  it('Brickell City Centre: three shafts, each roof within 0.5 m of its LiDAR window at its own roof sample', () => {
    const bcc = mark('brickell-city-centre');
    expect(bcc.shafts?.length).toBe(3);
    const id = mark('brickell-city-centre-rise').buildingId!;
    for (const s of bcc.shafts!) {
      expect(Math.abs(roofAt(id, s.site) - s.measuredRoofM), s.key).toBeLessThanOrEqual(0.5);
    }
  });

  it('reports the built roof of each spot check separately from the MI0 footprint measurement', () => {
    const register = readFileSync(new URL('../../../docs/miami/approximations.md', import.meta.url), 'utf8');
    const table = register.split('## Spot checks')[1]!.split('### Known spot-check misses')[0]!;
    const rows = table.split('\n').filter((line) => line.startsWith('| ')).map((line) => line.split('|').map((s) => s.trim()));
    const built = rows[0]!.indexOf('MI3 built (m)');
    expect(built).toBeGreaterThan(0);
    for (const [name, key] of [
      ['Clevelander main roof', 'clevelander'],
      ['Breakwater main roof', 'breakwater'],
      ['Carlyle roof', 'carlyle'],
      ['Miami Tower roof', 'miami-tower'],
      ['Four Seasons upper roof', 'four-seasons'],
      ['Panorama roof', 'panorama-tower'],
      ['Park Central roof', 'park-central'],
      ['Delano main mass roof', 'delano'],
      ['Congress roof', 'congress'],
      ['Brickell City Centre Rise', 'brickell-city-centre-rise'],
      ['Brickell City Centre EAST', 'brickell-city-centre-east'],
      ['Brickell City Centre Reach', 'brickell-city-centre-reach'],
    ] as const) {
      const m = mark(key);
      // Each Brickell shaft shares the complex's footprint. Its own roof is above its sample.
      const shaft = mark('brickell-city-centre').shafts?.find((s) => s.key === key);
      const height = shaft ? roofAt(m.buildingId!, shaft.site) : top(m.buildingId!);
      expect(rows.find((r) => r[1] === name)?.[built], name).toBe(height.toFixed(1));
    }
  });
});

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
