/** #1266. Read the same district entries the client loads. All survey geometry stays in packet metres. */
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ringArea2 } from '../../../packages/shared/src/world/miami/blockout';
import { checkFacade, insideRing, tallestRoofM, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { inMiamiExtent, miamiToLocal, miamiToWorld, SOUTH_BEACH_AREA } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_FACADE_HEROES } from '../../../packages/shared/src/world/miami/hero-list';
import { HERO_DISTRICTS } from '../../../packages/shared/src/world/miami/hero-records';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { OdLine } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_STREET_ORDER } from '../../../packages/shared/src/world/miami/street-order';
import { VENUE_FRONTS } from '../../../packages/shared/src/world/miami/venue-fronts';
import { PLACES } from '../../../packages/shared/src/world/places';
import { MIAMI_DATA_DIR, readLocal, type MiamiBuilding, type MiamiLandmark, type Pt } from './data';

type Street = keyof typeof MIAMI_STREET_ORDER;
type Way = { id: string; name?: string; points: Pt[] };
type Survey = { id: string; geometry: { coordinates: Pt[][] }; properties: { footprint_id: string } };
const streets = readLocal<{ items: Way[] }>('streets.json').items;
const buildings = readLocal<{ items: MiamiBuilding[] }>('buildings.json').items;
const byId = new Map(buildings.map(b => [b.id, b]));
const landmarks = readLocal<{ items: MiamiLandmark[] }>('landmarks.json').items;
const packet = readLocal<{ features: Survey[] }>('../../docs/miami-recreation/handoff-2/landmarks/landmark-footprints.geojson');
const hand = readLocal<{ outlines: Record<string, { outline: Pt[] }> }>('../../tools/miami/py/handfix.json');
const district = HERO_DISTRICTS.find(d => d.id === 'south-beach')!;
const entries = await district.load();

// docs/PLAN.md's iconic list, with #1266's six additions and the 1036/1052 split. Keep the
// ticket and NOAA roof controls independent of the generated records. The keys fix the order.
// The OSM ways with no handoff-2 GeoJSON get a pinned area centroid (x, z) and m² from
// the f3387521f Overture extract in buildings.json. Moving both source and bake must fail.
type Control = [key: string, ticket: string, roof: number, osm?: [number, number, number]];
const controls: Record<Street, Control[]> = {
  'Ocean Drive': [
    ['park-central', '#1240', 22.23],
    ['majestic', '#1241', 12.12],
    ['avalon', '#1242', 11.80, [20.22, -255.03, 737.43]],
    ['beacon', '#1243', 14.67, [24.68, -277.23, 829.28]],
    ['colony', '#1237', 11.25, [30.91, -311.61, 449.27]],
    ['news-cafe', '#1244', 9.73, [45.27, -385.04, 550.84]],
    ['pelican', '#1245', 15.42],
    ['waldorf-towers', '#1246', 13.14],
    ['mangos', '#1247', 8.47, [72.47, -527.77, 1060.97]],
    ['breakwater', '#1236', 15.73, [83.39, -589.50, 902.17]],
    ['edison', '#1248', 18.07],
    ['deco-welcome-center', '#1249', 7.50],
    ['clevelander', '#1235', 20.68],
    ['congress', '#1250', 12.00],
    ['palace', '#1250/#1265', 19.96, [110.37, -730.56, 516.52]],
    ['casa-casuarina', '#1251', 13.21, [123.75, -816.14, 693.25]],
    ['victor', '#1252', 27.18, [130.69, -850.66, 1214.61]],
    ['tides', '#1253', 36.94, [142.59, -933.97, 788.90]],
    ['leslie', '#1254', 15.80, [155.21, -987.10, 533.52]],
    ['carlyle', '#1255', 15.65, [157.20, -1012.25, 966.99]],
    ['cardozo', '#1238', 11.57, [163.84, -1055.00, 866.01]],
    ['netherland', '#1426', 33.75, [171.14, -1106.54, 682.70]],
    ['winter-haven', '#1256', 21.32],
    ['crescent', '#1425', 14.95],
  ],
  'Collins Avenue': [
    ['tiffany', '#1257', 15.43],
    ['essex-house', '#1258', 11.20, [50.88, -673.98, 810.17]],
    ['kent', '#1261', 11.45, [88.49, -856.76, 634.42]],
    ['marlin', '#1259', 12.00, [36.91, -925.25, 555.72]],
    ['webster', '#1260', 14.61, [41.42, -955.04, 531.10]],
    ['sagamore', '#1428', 22.90],
    ['national', '#1262', 35.50, [271.56, -1909.42, 1831.07]],
    ['delano', '#1263', 46.01],
    ['raleigh', '#1264', 32.45, [280.38, -2112.95, 943.02]],
    ['shelborne', '#1427', 48.68],
  ],
};

const NOT_IN_ORDER = {
  'clevelander-beach-club': 'Shares the Brooklyner footprint with clevelander.',
  'ocean-rescue-hq': 'On the beach side of the park, away from Ocean Drive (#1447).',
};

// Ocean Drive's split carriageways south of 5th Street are a separate component. Follow
// the eleven surveyed hotel blocks up to 15th, including the last two-way block. Collins
// is one chain. Reverse any southbound ways and require every endpoint to meet exactly.
function centreline(street: Street): OdLine {
  const pieces = streets.filter(w => w.name === street && (street === 'Collins Avenue' || OCEAN_DRIVE_BLOCKS.some(b => b.streetId === w.id)))
    .map(({ points }) => points[0]![1] > points.at(-1)![1] ? points : [...points].reverse())
    .sort((a, b) => b[0]![1] - a[0]![1]);
  expect(pieces).toHaveLength(street === 'Ocean Drive' ? OCEAN_DRIVE_BLOCKS.length : 24);
  const line: Pt[] = [];
  for (const part of pieces) {
    if (line.length) expect(part[0], street).toEqual(line.at(-1));
    line.push(...part.slice(line.length ? 1 : 0));
  }
  return new OdLine(line);
}

// Area centroid, so additional vertices on a curved frontage cannot pull the centre toward the kerb.
function centroid(ring: Pt[]): Pt {
  let x = 0, z = 0;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]!;
    const w = a[0] * b[1] - b[0] * a[1];
    x += (a[0] + b[0]) * w;
    z += (a[1] + b[1]) * w;
  }
  const denom = 3 * ringArea2(ring);
  return [x / denom, z / denom];
}

function checkSurvey({ id, outline, outlineSource }: MiamiBuilding, key: string, osm: Control[3]): void {
  if (osm) {
    const [x, z] = centroid(outline);
    expect(Math.hypot(x - osm[0], z - osm[1])).toBeLessThanOrEqual(0.5);
    expect(Math.abs(Math.abs(ringArea2(outline)) / (2 * osm[2]) - 1)).toBeLessThanOrEqual(0.005);
    return;
  }
  // The Brooklyner follows its surveyed LiDAR roof. The county control point is on the pool deck.
  let source: Pt[];
  if (key === 'clevelander') {
    expect(outlineSource).toBe('lidar-2021-hand');
    source = hand.outlines[id]!.outline;
  } else {
    const survey = packet.features.find(f => f.id === key)!;
    expect('sb-' + survey.properties.footprint_id).toBe(id);
    source = survey.geometry.coordinates[0]!.slice(0, -1); // Strip the closing GeoJSON vertex.
  }
  expect(outline).toHaveLength(source.length);
  expect(Math.abs(ringArea2(outline) / ringArea2(source) - 1)).toBeLessThanOrEqual(0.005);
  for (const [i, [x, z]] of outline.entries()) {
    const [sx, sz] = source[i]!;
    expect(Math.hypot(x - sx, z - sz)).toBeLessThanOrEqual(0.5);
  }
}

// Disjoint chains attain their minimum at a corner of either the lot or the road.
function frontage(ring: Pt[], road: OdLine): number {
  let gap = Infinity;
  for (const [i, a] of ring.entries()) {
    const b = ring[(i + 1) % ring.length]!;
    const [x, z] = road.at(road.project(...a).s);
    gap = Math.min(gap, Math.hypot(x - a[0], z - a[1]));
    for (const p of road.pts) gap = Math.min(gap, segDistance(...p, ...a, ...b));
  }
  return gap;
}

describe('South Beach landmark order (#1266)', () => {
  it('preserves every vertex of the 20 unsupplemented OSM lots from f3387521f', () => {
    // Area and centroid alone miss a shear. Check the original rings in street order.
    // Review any intentional new survey against its source before updating the digest.
    const rings = Object.values(controls).flat().filter(c => c[3])
      .map(([key]) => buildings.find(b => b.landmark === key)!.outline);
    expect(rings).toHaveLength(20);
    expect(createHash('sha256').update(JSON.stringify(rings)).digest('hex'))
      .toBe('1521c08bef65b9d3c9b55bd281d4407e4333ae8a85b6257ead9ce9396b92f723');
  });

  it('covers every Ocean Drive and Collins address with one hero per lot', () => {
    const rows = Object.values(MIAMI_STREET_ORDER).flat();
    expect(new Set(rows.map(r => r.buildingId)).size).toBe(34);
    const addresses = landmarks.filter(l => l.district === 'south-beach' && /\b(?:Ocean Dr(?:ive)?|Collins Ave(?:nue)?)\b/i.test(l.realAddress));
    expect(addresses.map(l => l.key).sort()).toEqual([...rows.map(r => r.key), ...Object.keys(NOT_IN_ORDER)].sort());
    expect(addresses.find(l => l.key === 'clevelander-beach-club')!.buildingId).toBe(rows.find(r => r.key === 'clevelander')!.buildingId);
    expect(VENUE_FRONTS.palace.buildingId).toBe(rows.find(r => r.key === 'palace')!.buildingId);
  });

  for (const street of ['Ocean Drive', 'Collins Avenue'] as const) {
    const rows = MIAMI_STREET_ORDER[street];
    it(`chains ${street} south to north, with each frontage on the correct side`, () => {
      expect(rows.map(r => r.key)).toEqual(controls[street].map(([key]) => key));
      const road = centreline(street);
      let previous = 'south end';
      let station = 0;
      const lastZ = { east: Infinity, west: Infinity };
      for (const { key, buildingId, address, side } of rows) {
        const { outline } = byId.get(buildingId)!;
        const [x, z] = centroid(outline);
        const { s, u } = road.project(x, z);
        expect(s, `${previous} before ${key}`).toBeGreaterThan(station);
        expect(z, key).toBeLessThan(lastZ[side]);
        const east = street === 'Ocean Drive' ? key === 'deco-welcome-center' : parseInt(address, 10) % 2 === 1;
        expect(side, key).toBe(east ? 'east' : 'west');
        expect(east ? u : -u, key).toBeGreaterThan(0);
        expect(frontage(outline, road), key).toBeLessThanOrEqual(street === 'Ocean Drive' ? 25 : 40);
        previous = key;
        station = s;
        lastZ[side] = z;
      }
    });

    for (const [index, [key, ticket, roof, osm]] of controls[street].entries()) {
      it(`${street} #${index + 1} ${key} (${ticket}) preserves its footprint, roof and district`, () => {
        const row = rows[index]!;
        expect(row.key).toBe(key);
        const id = row.buildingId;
        const landmark = landmarks.find(l => l.key === key)!;
        expect(landmark.buildingId).toBe(id);
        expect(landmark.realAddress).toBe(row.address.replace(' (Lummus Park)', ', Lummus Park'));
        expect(MIAMI_FACADE_HEROES.find(h => h.key === key)?.buildingId).toBe(id);
        const building = byId.get(id)!;
        expect(building.district).toBe('south-beach');
        expect(building.footprintSource).toBe('osm');
        expect('sb-' + building.osm).toBe(id);
        const matches = entries.filter(e => e.footprint.id === id);
        expect(matches).toHaveLength(1);
        const { footprint, record, tile } = matches[0]!;
        expect(district.tiles).toContain(tile);
        expect(record).toMatchObject({ key, buildingId: id, gameName: landmark.gameName });
        expect(footprint.outline).toEqual(building.outline);
        checkSurvey(building, key, osm);
        for (const [x, z] of footprint.outline) {
          const world = miamiToWorld(x, z);
          expect(inMiamiExtent(world)).toBe(true);
          const { west, east, north, south } = SOUTH_BEACH_AREA;
          expect(world.x >= west && world.x <= east && world.z >= north && world.z <= south).toBe(true);
        }
        const facade = readLocal<FacadeRecord>(`facades/${key}.json`);
        expect(checkFacade(facade, building.outline, building.roofM)).toEqual([]);
        // Use the highest non-decorative wing for stepped hotels such as the Delayno.
        expect(Math.abs(building.roofM - roof)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(tallestRoofM(record) - building.roofM)).toBeLessThanOrEqual(0.5);
      });
    }
  }

  it('labels each site once in the north-up strips, with its street number and shipped name', async () => {
    // Exercise the capture tool without launching a browser. The panels run north to
    // south on screen, while the numbering within each panel runs south to north.
    const { orderStrips } = await import(new URL('../deco-order.mjs', import.meta.url).href);
    const strips: { street: Street; panels: { labels: unknown[] }[] }[] =
      orderStrips(resolve(MIAMI_DATA_DIR, '../..'), { items: buildings });
    expect(strips.map(s => s.street)).toEqual(Object.keys(MIAMI_STREET_ORDER));
    for (const { street, panels } of strips) {
      const labels = panels.toReversed().flatMap(p => p.labels);
      expect(labels).toMatchObject(MIAMI_STREET_ORDER[street].map(({ key, buildingId, side, address }, i) => {
        const b = byId.get(buildingId)!;
        const { x, z } = miamiToWorld(...b.owner!);
        const name = landmarks.find(l => l.key === key)!.gameName;
        return { key, name, number: i + 1, side, address, roof: [x, b.roofM, z] };
      }));
    }
  });

  it('keeps the Tydes the tallest hotel on Ocean Drive', () => {
    const heights = MIAMI_STREET_ORDER['Ocean Drive'].map(({ key }) => ({ key, h: tallestRoofM(entries.find(e => e.record.key === key)!.record) }));
    expect(heights.sort((a, b) => b.h - a.h)[0]!.key).toBe('tides');
  });

  it('places the two arrivals and every named facade viewpoint outside buildings', () => {
    // Preserve the reviewed hotel-side arrival and also check the original west sidewalk angle.
    expect(PLACES.find(p => p.id === 'delano')).toMatchObject({
      ...miamiToWorld(211.7, -1935.7), look: miamiToWorld(230.5, -1935.775),
    });
    expect(buildings.some(b => insideRing(b.outline, 194, -1935))).toBe(false);
    const places = new Set(['ocean-drive-night', 'delano', ...MIAMI_FACADE_HEROES.flatMap(h => h.place ? [h.place] : [])]);
    for (const id of places) {
      const p = PLACES.find(p => p.id === id);
      expect(p, id).toMatchObject({ x: expect.any(Number), z: expect.any(Number) });
      const { x, z } = miamiToLocal(p!.x!, p!.z!);
      expect(buildings.find(b => insideRing(b.outline, x, z) && !b.holes?.some(h => insideRing(h, x, z)))?.id, id).toBeUndefined();
    }
  });
});
