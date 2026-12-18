/**
 * MI0 checks on the shipping Miami data (docs/MIAMI-ISLAND.md section 6): spot checks against the research
 * packet's controls, traceability of every estimate, appearance kept apart from status, and no county data.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadLandmarks, MIAMI_DATA_DIR, MIAMI_ORIGIN, readLocal, readPlaced, type MiamiBuilding, type Pt } from './data';
import type { FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_STREET_ORDER } from '../../../packages/shared/src/world/miami/street-order';
import { VENUE_FRONTS } from '../../../packages/shared/src/world/miami/venue-fronts';
import profiles from '../../../assets/miami/crossings.json';
import { WATER_LEVEL } from '../../../packages/shared/src/water';
import { ViaductIndex } from '../../../packages/shared/src/viaduct';
import { navd88ToGameY } from '../../../packages/shared/src/world/miami/frame';
import { crossingLookup, crossingPose, miamiCrossings, type CrossingsData } from '../../../packages/shared/src/world/miami/crossings';

const buildings = loadBuildings();
const landmarks = loadLandmarks().items;
const byId = new Map(buildings.items.map((b) => [b.id, b]));
const partById = new Map(buildings.parts.map((p) => [p.id, p]));
const lm = (key: string) => {
  const l = landmarks.find((x) => x.key === key);
  if (!l) throw new Error(`no landmark ${key}`);
  return l;
};
const buildingOf = (key: string): MiamiBuilding => {
  const id = lm(key).buildingId;
  const b = id ? byId.get(id) : undefined;
  if (!b) throw new Error(`landmark ${key} has no footprint`);
  return b;
};
/** Packet-local metres (Ocean Drive and 5th Street origin) to world metres. */
const world = ([x, z]: Pt): Pt => [x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]];
/** The Miami sea in world metres (west, north, east, south): tools/miami/py/frame.py SEA_LOCAL, placed. */
const SEA = [...world([-8100, -2200]), ...world([860, 3400])] as const;

function centroid(ring: Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  return [cx / (3 * a), cz / (3 * a)];
}
const signedArea = (ring: Pt[]): number =>
  ring.reduce((s, [x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    return s + (x0 * z1 - x1 * z0);
  }, 0) / 2;
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
const edgeDist = (ring: Pt[], p: Pt): number =>
  Math.min(...ring.map((a, i) => distToSegment(p, a, ring[(i + 1) % ring.length]!)));
function inside(ring: Pt[], [x, z]: Pt): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** How far a point lies inside a ring (negative: outside). */
const depthInside = (ring: Pt[], p: Pt): number => (inside(ring, p) ? 1 : -1) * edgeDist(ring, p);
/** 0 inside or on the outline, else the distance to its edge. */
const distToOutline = (ring: Pt[], p: Pt): number => (inside(ring, p) ? 0 : edgeDist(ring, p));
/** Gap between two outlines, from their corners (enough for footprints that touch or nearly do). */
const distOutlines = (a: Pt[], b: Pt[]): number =>
  Math.min(...a.map((p) => distToOutline(b, p)), ...b.map((p) => distToOutline(a, p)));

describe('Miami spot checks (packet controls, roofs within 0.5 m)', () => {
  // Roof values the packet measured from the 2021 NOAA LiDAR (or the county model, as a bound), and the roofs we
  // built from OSM outlines and our own LiDAR pass. See the Spot checks table in docs/miami/approximations.md.
  it.each([
    ['clevelander', 20.53],
    ['breakwater', 15.78],
    ['carlyle', 16.07],
    ['panorama-tower', 252.04],
  ])('%s main roof', (key, roof) => {
    expect(Math.abs(buildingOf(key).roofM - roof)).toBeLessThanOrEqual(0.5);
    expect(buildingOf(key).roofSource).toBe('lidar-2021');
  });

  // The handoff-2 height supplements (#1333): the values the hero tickets #1240, #1263 and #1250 build to.
  it.each([
    ['park-central', 'w255394411', 22.23],
    ['delano', 'w263592326', 46.01],
    ['congress', 'w380875534', 12.0],
  ])('%s roof on OSM way %s', (key, osm, roof) => {
    const b = buildingOf(key);
    expect(b.osm).toBe(osm);
    expect(Math.abs(b.roofM - roof)).toBeLessThanOrEqual(0.5);
    expect(b.roofSource).toBe('lidar-2021');
    expect(Math.abs(lm(key).measuredRoofM! - roof)).toBeLessThanOrEqual(0.5);
  });

  it('Miami Tower: the county model roof part (184.10 m) within 0.5 m, under the 190.5 m architectural top', () => {
    const b = buildingOf('miami-tower');
    expect(Math.abs(b.roofM - 184.1)).toBeLessThanOrEqual(0.5);
    expect(b.roofM).toBeLessThanOrEqual(190.5);
  });

  it('Four Seasons: its polygon holds the podium, so the tower is its top roof level (236.735 m)', () => {
    const b = buildingOf('four-seasons');
    expect(b.lidarFlags).toContain('multi-level');
    expect(Math.abs((b.roofTopM ?? 0) - 236.735)).toBeLessThanOrEqual(0.5);
  });

  it('Breakwater sits within 3 m of the packet anchor', () => {
    expect(dist(centroid(buildingOf('breakwater').outline), world([84.3, -589.34]))).toBeLessThanOrEqual(3);
  });

  it('Clevelander: the outline is redrawn from the LiDAR roof plan, as close to the packet anchor as the roof goes', () => {
    // The anchor (a county roof-part centre) sits on the open pool deck: the nearest LiDAR roof point of any
    // height is 4.87 m from it, so no honest outline reaches 3 m (a known spot-check miss). The hand fix moved
    // the west wing about 3 m east onto the roof; OSM's L was 5.19 m away.
    const b = buildingOf('clevelander');
    expect(b.outlineSource).toBe('lidar-2021-hand');
    // The owner accepted this surveyed outline, including the offset to the open pool deck (#1239).
    expect(b.outline).toHaveLength(16);
    expect(dist(centroid(b.outline), world([98.37, -673.52]))).toBeCloseTo(4.98, 2);
    expect(distToOutline(b.outline, world([98.37, -673.52]))).toBeLessThanOrEqual(5.19);
    expect(Math.abs(b.roofM - 20.53)).toBeLessThanOrEqual(0.5);
    // No more than a sliver over any neighbour's (OSM) footprint.
    for (const n of buildings.items) {
      if (n.id === b.id || dist(centroid(n.outline), centroid(b.outline)) > 80) continue;
      for (const p of b.outline) expect(depthInside(n.outline, p), n.id).toBeLessThanOrEqual(0.5);
      for (const p of n.outline) expect(depthInside(b.outline, p), n.id).toBeLessThanOrEqual(0.5);
    }
  });

  it('gives every tower drawn inside its podium polygon its tower: a LiDAR shaft part or the neighbouring footprint', () => {
    const towers = buildings.items.filter((b) => b.lidarFlags?.includes('tower-in-podium'));
    expect(towers.length).toBe(13);
    let withPart = 0;
    for (const b of towers) {
      const parts = buildings.parts.filter((p) => p.buildingId === b.id && p.roofM !== undefined);
      if (parts.some((p) => Math.abs(p.roofM! - b.roofTopM!) <= 3)) {
        withPart++;
        continue;
      }
      // Otherwise the "tower" is a neighbouring OSM tower whose roof overhangs the shared edge: it touches the
      // podium and its roof is near the podium polygon's top tier (docs/miami/approximations.md).
      expect(b.towerIds?.length, b.id).toBeGreaterThan(0);
      const gaps = b.towerIds!.map((id) => {
        const t = byId.get(id);
        expect(t, id).toBeTruthy();
        expect(distOutlines(t!.outline, b.outline), id).toBeLessThanOrEqual(1.5);
        return Math.abs(t!.roofM - b.roofTopM!);
      });
      expect(Math.min(...gaps), b.id).toBeLessThanOrEqual(Math.max(10, 0.1 * b.roofTopM!));
    }
    expect(withPart).toBe(2); // Freedom Tower (OSM parts) and bk-w435532183 (a LiDAR shaft)
    for (const p of buildings.parts.filter((x) => x.id.startsWith('pt-lidar-'))) {
      expect(p.outlineSource, p.id).toBe('lidar-2021');
      expect(p.roofSource, p.id).toBe('lidar-2021');
      expect(p.outline.length, p.id).toBeLessThanOrEqual(16);
      expect(signedArea(p.outline), p.id).toBeLessThan(0);
      const podium = byId.get(p.buildingId!)!;
      for (const pt of p.outline) expect(depthInside(podium.outline, pt), p.id).toBeGreaterThanOrEqual(-0.05);
    }
  });

  it('Brickell City Centre: three shafts, each an OSM part holding its LiDAR roof sample', () => {
    const expected: Record<string, number> = {
      'brickell-city-centre-rise': 158.28,
      'brickell-city-centre-east': 156.06,
      'brickell-city-centre-reach': 158.36,
    };
    for (const [key, roof] of Object.entries(expected)) {
      const l = lm(key);
      expect(l.measuredRoofM).toBe(roof);
      expect(l.partId, key).toBeTruthy();
      expect(partById.get(l.partId!)?.roofM, key).toBeGreaterThan(150);
    }
    // Reach's OSM part matches its window; Rise (+0.6 m) and EAST (+5 m, a higher rooftop element inside the part)
    // don't, so MI8 builds the shafts to the window values in landmarks.json (listed in the register).
    expect(Math.abs(partById.get(lm('brickell-city-centre-reach').partId!)!.roofM! - 158.36)).toBeLessThanOrEqual(0.5);
  });
});

it('names the four completed City Centre landmarks without substituting published heights or building North Squared', () => {
  for (const [suffix, gameName, publishedHeightM] of [
    ['', 'Brickell Town Centre', null], ['-rise', 'Rize', 158.5], ['-east', 'Easter Miami', 157.28], ['-reach', 'Reech', 153.3],
  ] as const) {
    const row = lm('brickell-city-centre' + suffix);
    expect(row).toMatchObject({ gameName, gameNamePending: null, appearance: 'existing', status2026: 'completed', publishedHeightM });
    expect(row.gameName).not.toBe(row.realName);
  }
  // Other omitted projects may still have an existing building on the parcel.
  const omitted = lm('brickell-city-centre-north-squared');
  expect(omitted).toMatchObject({ appearance: 'omit', status2026: 'proposed', buildingId: null });
  expect(omitted.partId).toBeFalsy();
  expect(lm('brickell-city-centre').shafts?.map(s => s.key)).not.toContain(omitted.key);
});

describe('Miami spot-check register', () => {
  const register = readFileSync(join(MIAMI_DATA_DIR, '../../docs/miami/approximations.md'), 'utf8');
  const table = register.split('## Spot checks')[1]?.split('### Known spot-check misses')[0] ?? '';
  const known = register.split('### Known spot-check misses')[1]?.split('\n## ')[0] ?? '';
  const rows = [...table.matchAll(/^\| ([^|]+?) \|.*\| (yes|\*\*no\*\*) \|/gm)].map((m) => ({ name: m[1]!, pass: m[2] === 'yes' }));

  it('runs every spec spot check (roofs and positions)', () => {
    expect(rows.length).toBeGreaterThanOrEqual(12);
  });

  it('explains every miss under Known spot-check misses, and lists nothing there that passes', () => {
    for (const r of rows) expect(known.includes(`**${r.name}:**`), r.name).toBe(!r.pass);
  });
});

describe('Miami buildings', () => {
  it('has the two detail areas and the islands', () => {
    const count = (d: string) => buildings.items.filter((b) => b.district === d).length;
    expect(count('south-beach')).toBeGreaterThan(1500);
    expect(count('brickell') + count('downtown')).toBeGreaterThan(3000);
    expect(count('outer')).toBeGreaterThan(1000);
  });

  it('keeps every footprint in the Miami sea (whole, so edge ones may poke out), counter-clockwise on a north-up map', () => {
    for (const b of buildings.items) {
      expect(b.outline.length, b.id).toBeGreaterThanOrEqual(3);
      expect(signedArea(b.outline), b.id).toBeLessThan(0);
      const [cx, cz] = centroid(b.outline);
      expect(cx > SEA[0] && cx < SEA[2] && cz > SEA[1] && cz < SEA[3], b.id).toBe(true);
      for (const [x, z] of b.outline) expect(x > SEA[0] - 200 && x < SEA[2] + 200 && z > SEA[1] - 200 && z < SEA[3] + 200, b.id).toBe(true);
    }
  });

  it('gives every building a positive height with a source that matches its confidence', () => {
    const confidence: Record<string, string> = {
      'lidar-2021': 'measured',
      published: 'published',
      planned: 'published',
      'osm-height': 'estimated',
      'osm-levels': 'estimated',
      estimate: 'estimated',
    };
    const ids = new Set<string>();
    for (const b of buildings.items) {
      expect(ids.has(b.id), b.id).toBe(false);
      ids.add(b.id);
      expect(b.roofM, b.id).toBeGreaterThan(0);
      expect(b.roofM, b.id).toBeLessThan(400);
      expect(b.roofConfidence, b.id).toBe(confidence[b.roofSource]);
    }
    const measured = buildings.items.filter((b) => b.roofSource === 'lidar-2021').length;
    expect(measured / buildings.items.length).toBeGreaterThan(0.9);
  });

  it('keeps the tower height of every tower drawn inside its podium polygon', () => {
    const towers = buildings.items.filter((b) => b.lidarFlags?.includes('tower-in-podium'));
    expect(towers.length).toBeGreaterThan(0);
    for (const b of towers) expect(b.roofTopM ?? 0, b.id).toBeGreaterThan(b.roofM + 20);
  });

  it('lists every estimated height in the approximations register', () => {
    const register = readFileSync(join(MIAMI_DATA_DIR, '../../docs/miami/approximations.md'), 'utf8');
    const listed = new Set([...register.matchAll(/^\| ([a-z]{2}-[wr]\d+) \|/gm)].map((m) => m[1]));
    const missing = buildings.items.filter((b) => b.roofConfidence === 'estimated' && !listed.has(b.id)).map((b) => b.id);
    expect(missing).toEqual([]);
  });
});

describe('Miami landmarks', () => {
  it('places One Thousand Muses on Biscayne with the surveyed podium, shaft and inset roof', () => {
    const key = 'one-thousand-museum';
    const b = buildingOf(key);
    expect(lm(key)).toMatchObject({ gameName: 'One Thousand Muses', gameNamePending: null, realAddress: '1000 Biscayne Boulevard', yearBuilt: 2019 });
    expect(distToOutline(b.outline, lm(key).site!)).toBe(0);
    for (const [id, roofM] of [['pt-w992535455', 25.67], ['pt-r9396620', 214.12], ['pt-w1105396201', 214.15]] as const) {
      expect(partById.get(id)).toMatchObject({ buildingId: b.id, roofSource: 'lidar-2021', roofM });
    }
    const streets = readPlaced<{ items: { name?: string; points: Pt[] }[] }>('streets.json');
    const frontage = streets.items.filter((s) => s.name === 'Biscayne Boulevard');
    expect(frontage.some(({ points }) => points.some((p, i) => i > 0 &&
      b.outline.some((v) => distToSegment(v, points[i - 1]!, p) <= 45)))).toBe(true);
  });

  it('ships each located landmark at its own OSM footprint', () => {
    for (const l of landmarks) {
      if (!l.buildingId) continue;
      expect(l.siteSource, l.key).toBe('osm-footprint');
      const b = byId.get(l.buildingId)!;
      const xs = b.outline.map((p) => p[0]);
      const zs = b.outline.map((p) => p[1]);
      const [x, z] = l.site!;
      expect(x >= Math.min(...xs) && x <= Math.max(...xs) && z >= Math.min(...zs) && z <= Math.max(...zs), l.key).toBe(true);
    }
  });

  it('never lets an omitted landmark claim a standing building', () => {
    for (const b of buildings.items) {
      if (b.landmark) expect(['omit', 'cleared-lot']).not.toContain(lm(b.landmark).appearance);
    }
  });

  it('has unique keys and sets no appearance without a 2026 status', () => {
    expect(new Set(landmarks.map((l) => l.key)).size).toBe(landmarks.length);
    for (const l of landmarks) {
      if (l.appearance) expect(l.status2026, l.key).toBeTruthy();
    }
  });

  it('keeps the skyline choices apart from the facts', () => {
    const facts: Record<string, [string, string]> = {
      'waldorf-astoria': ['under_construction', 'future-complete'],
      baccarat: ['under_construction', 'future-complete'],
      cipriani: ['structurally_topped_out', 'future-complete'],
      'okan-tower': ['under_construction', 'construction'],
      '1428-brickell': ['under_construction', 'construction'],
      'mercedes-benz-places': ['under_construction', 'construction'],
      'brickell-city-centre-north-squared': ['proposed', 'omit'],
      'mandarin-oriental-miami': ['demolished', 'cleared-lot'],
    };
    for (const [key, [status, appearance]] of Object.entries(facts)) {
      expect(lm(key).status2026, key).toContain(status);
      expect(lm(key).appearance, key).toBe(appearance);
    }
  });

  it('names the completed 100 SE 2nd Street tower once and keeps both height sources', () => {
    const tower = lm('miami-tower');
    expect(tower).toMatchObject({
      buildingIds: ['dt-w300232867', 'dt-w300232868', 'dt-w300232869'],
      buildingId: 'dt-w300232867', status2026: 'completed', appearance: 'existing',
      gameName: 'Prism Tower', gameNamePending: null, publishedHeightM: 190.5, measuredRoofM: 183.75,
    });
    expect(tower.gameName).not.toBe(tower.realName);
    expect(landmarks.filter(l => l.gameName === tower.gameName)).toHaveLength(1);
  });

  it('names the completed Brickell hotel and keeps the architectural and surveyed tops separate', () => {
    const hotel = lm('four-seasons');
    expect(hotel).toMatchObject({
      buildingId: 'bk-w933174532', status2026: 'completed', appearance: 'existing',
      gameName: 'Five Seasons Hotel & Tower', gameNamePending: null, measuredRoofM: 236.735, publishedHeightM: 240.41,
    });
    expect(hotel.gameName).not.toMatch(/four seasons/i);
    expect(landmarks.filter(l => l.gameName === hotel.gameName)).toHaveLength(1);
  });

  it('names the completed 200 S Biscayne office without replacing its published height', () => {
    const office = lm('southeast-financial-center');
    expect(office).toMatchObject({
      buildingId: 'dt-w398246359', status2026: 'completed', appearance: 'existing',
      gameName: 'Southeast Fiscal Center', gameNamePending: null, publishedHeightM: 232.8,
    });
    expect(office.gameName).not.toBe(office.realName);
    expect(landmarks.filter(l => l.gameName === office.gameName)).toHaveLength(1);
  });

  it('names Panorama without replacing the measured or architectural height (#1283)', () => {
    const tower = lm('panorama-tower');
    expect(tower).toMatchObject({
      buildingId: 'bk-w676817045', status2026: 'completed', appearance: 'existing',
      gameName: 'Pandorama Tower', gameNamePending: null, measuredRoofM: 252.04, publishedHeightM: 251.92,
    });
    expect(landmarks.some(l => l.realName === tower.gameName)).toBe(false);
    expect(landmarks.filter(l => l.gameName === tower.gameName)).toHaveLength(1);
  });

  it('uses the decided Deco parody names', () => {
    expect(lm('clevelander').gameName).toBe('The Brooklyner');
    expect(lm('breakwater').gameName).toBe('The Breakwaiter');
    // docs/PLAN.md's Deco table, verbatim (#1333).
    const decided: Record<string, string> = {
      majestic: 'The Majestique', pelican: 'The Pelicano', 'waldorf-towers': 'Wallsdorf Towers', edison: 'The Addison',
      'deco-welcome-center': 'Deco Welcome Center', 'winter-haven': 'Winter Heaven', tiffany: 'The Tiffeny',
      wolfsonian: 'The Wolfsonia', 'park-central': 'Park Centrale', delano: 'The Delayno', congress: 'The Congrats',
    };
    for (const [key, name] of Object.entries(decided)) expect(lm(key).gameName, key).toBe(name);
  });

  const words = (value: string): string => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const norm = (value: string): string => words(value).replace(/\b(the|hotel|south|beach|miami)\b/g, '').replace(/\s+/g, ' ').trim();

  describe('landmark names and Deco lettering (#1266)', () => {
    const protectedName = /\b(four seasons|waldorf astoria|baccarat|cipriani|mercedes benz|aston martin|paramount|sls|e11even|okan|brickell city centre)\b|^w$/;
    // The public name rule covers civic places, streets and named lifeguard stations.
    // These retained building names are not trading brands.
    const nonBrand = new Map([
      ['netherland', 'residential'], ['hispaniola', 'residential'], ['lincoln-theatre', 'historic-name'],
    ]);

    it('resolves all MI6 names, rejects real brands everywhere and allows only documented same-building aliases', () => {
      const seen = new Map<string, typeof landmarks[number]>();
      const pending: string[] = [];
      for (const row of landmarks) {
        if (row.gameNamePending) {
          expect(row.gameNamePending, row.key).toMatch(/^MI(?:[7-9]|1[0-5])$/);
          expect(row.gameName, row.key).toBeNull();
          pending.push(row.key + ' (' + row.gameNamePending + ')');
          continue;
        }
        const name = norm(row.gameName ?? '');
        expect(name, row.key).not.toBe('');
        expect(words(row.gameName ?? ''), row.key).not.toMatch(protectedName);
        expect(name, row.key).not.toBe('w');
        if (nonBrand.has(row.key)) {
          expect(row.realNameReason, row.key).toBe(nonBrand.get(row.key));
        } else if (row.nameRule === 'brand' || ['hotel', 'nightlife', 'retail'].includes(row.kind)
          || (row.district === 'south-beach' && !row.realNameKept && row.kind !== 'public')) {
          expect(name, row.key).not.toBe(norm(row.realName));
        }
        const previous = seen.get(name);
        if (previous) {
          expect([row.key, previous.key].sort(), name).toEqual(['clevelander', 'clevelander-beach-club']);
          expect(row.buildingId, name).toBeTruthy();
          expect(row.buildingId, name).toBe(previous.buildingId);
        }
        seen.set(name, row);
      }
      if (pending.length) console.log('Names pending in later phases', pending.join(', '));
    });

    it('uses the listed name on every Ocean Drive and Collins facade and venue front', () => {
      for (const { key } of Object.values(MIAMI_STREET_ORDER).flat()) {
        const row = lm(key);
        const record = readLocal<FacadeRecord>('facades/' + key + '.json');
        expect(row.gameNamePending, key).toBeNull();
        expect(record.gameName, key).toBe(row.gameName);
        const name = words(record.gameName).replaceAll(' ', '');
        // Signs may split the name across fins, spell it one letter at a time or add HOTEL.
        for (const face of [...(record.faces ?? []), record.defaultFace]) {
          // Read a vertical blade top down and a horizontal marquee left to right.
          // The Kant has both. Checking K, E, N and T separately would allow KENT.
          const runs = new Map<string, [number, string][]>();
          for (const feature of face?.features ?? []) {
            if (!('sign' in feature) || !feature.sign) continue;
            const text = words(feature.sign.text);
            expect(text, key).not.toMatch(protectedName);
            const letters = text.replace(/\bhotel\b/g, '').replaceAll(' ', '');
            if (text === 'hotel') continue;
            if (letters.length === 1 && feature.type === 'sign') {
              for (const [axis, pos] of [['column' + feature.u, -feature.y], ['row' + feature.y, feature.u]] as const) {
                const run = runs.get(axis) ?? [];
                run.push([pos, letters]);
                runs.set(axis, run);
              }
            }
            expect(letters, key).not.toBe('');
            expect(name, key + ' sign ' + text).toContain(letters);
            if (row.nameRule === 'brand') expect(letters, key).not.toBe(norm(row.realName).replaceAll(' ', ''));
          }
          for (const run of runs.values()) {
            if (run.length < 2) continue;
            const word = run.sort(([a], [b]) => a - b).map(([, letter]) => letter).join('');
            expect(name, key + ' sign ' + word).toContain(word);
          }
        }
      }
      for (const front of Object.values(VENUE_FRONTS)) {
        expect(front.sign.text, front.key).toBe(lm(front.key).gameName?.toUpperCase());
      }
    });
  });

  describe('South Beach names (every landmark, #1333)', () => {
    const southBeach = landmarks.filter((l) => l.district === 'south-beach');
    // nightlife.json (#1334) joins the table when it lands.
    const nightlifePath = join(MIAMI_DATA_DIR, 'nightlife.json');
    const nightlife: { key: string; gameName?: string | null; hostLandmark?: string }[] = existsSync(nightlifePath)
      ? ((JSON.parse(readFileSync(nightlifePath, 'utf8')) as { items: { key: string; gameName?: string | null }[] }).items ?? [])
      : [];

    it('gives every row a game name, and a reason wherever the real name is kept', () => {
      for (const l of southBeach) {
        if (l.gameName === null) {
          expect(l.gameNamePending, l.key).toBeTruthy();
          continue;
        }
        if (l.realNameKept) expect(['public', 'residential', 'historic-name', 'street'], l.key).toContain(l.realNameReason);
      }
      for (const l of landmarks.filter((x) => x.origin === 'codex-sb-additions' || x.key === 'miami-beach-post-office')) {
        expect(l.gameName || l.realNameKept, l.key).toBeTruthy();
      }
    });

    it('keeps names unique across landmarks.json and nightlife.json (a venue inside its host hotel may share it)', () => {
      const rows = [...landmarks, ...nightlife].filter((l) => l.gameName);
      const seen = new Map<string, string>();
      for (const l of rows) {
        const prev = seen.get(norm(l.gameName!));
        // The pinned venues are one row in both tables (same key): that is the same venue, not a reuse.
        if (prev && prev !== l.key && l.hostLandmark !== prev) expect(`${l.key} reuses ${prev}'s name ${l.gameName}`).toBe('');
        if (!prev) seen.set(norm(l.gameName!), l.key);
      }
    });

    it('keeps the local brand spellings off the proposed South Beach parodies', () => {
      const banned: Record<string, RegExp> = {
        kent: /kent/i, crescent: /crescent/i, shelborne: /shelborne/i, sagamore: /sagamore/i, fillmore: /fillmore/i,
        'waldorf-towers': /waldorf/i, tiffany: /tiffany/i, wolfsonian: /wolfsonian/i, edison: /edison/i,
      };
      for (const [key, re] of Object.entries(banned)) expect(lm(key).gameName, key).not.toMatch(re);
      // The new parodies (proposed by #1333, the owner may veto: docs/miami/approximations.md).
      expect(lm('kent')).toMatchObject({ gameName: 'The Kant', gameNamePending: null });
      expect(lm('crescent').gameName).toBe('The Cressent');
      expect(lm('shelborne').gameName).toBe('The Shellborne');
      expect(lm('sagamore').gameName).toBe('The Sagamoor');
      expect(lm('fillmore').gameName).toMatch(/^The Fillmoor\b.*Jackie Gleason Theater$/); // the city's theatre keeps its name
      // The larger Downtown tower and the Ocean Drive hotel have separate names.
      expect(lm('waldorf-astoria')).toMatchObject({
        gameName: 'Waldolph Astorium Hotel & Residences', gameNamePending: null,
        status2026: 'under_construction', statusEvidenceDate: '2026-10-19', appearance: 'future-complete',
        measuredRoofM: null, plannedHeightM: 317.3, siteSource: 'osm-footprint',
        realAddress: '300 Biscayne Boulevard', buildingId: 'dt-w1459955388',
      });
      expect(lm('waldorf-astoria').gameName ?? '').not.toMatch(/wallsdorf/i);
    });
  });
});

describe('Miami data rights', () => {
  it('ships no county-derived fields or county services in assets/miami', () => {
    // Every JSON file, the facade records' folder and water/ included (a directory read as a file failed this test).
    for (const f of readdirSync(MIAMI_DATA_DIR, { recursive: true, encoding: 'utf8' })) {
      if (!statSync(join(MIAMI_DATA_DIR, f)).isFile() || !f.endsWith('.json')) continue;
      // The Courthouse's landmark id is a public building's name, not a county field; water/sources.json's
      // `countyRejections` and water/delta-7c.json's `countyDropped` count the county values the ingests dropped (logs,
      // not county data).
      const text = readFileSync(join(MIAMI_DATA_DIR, f), 'utf8')
        .replaceAll('miami-dade-county-courthouse', 'courthouse')
        .replaceAll('"countyRejections":', '"rejections":')
        .replaceAll('"countyDropped":', '"dropped":');
      expect(text, f).not.toMatch(/arcgis\.com|gisweb\.miamidade|county_?2d|county_?3d|county2015|county_folio/i);
      // No county record keys or ids in any field name.
      expect(text, f).not.toMatch(/"[^"]*(county|footprint_?id|objectid|ubid|folio|globalid)[^"]*":/i);
    }
  });

  it('takes building geometry and streets only from OpenStreetMap (via Overture) or the NOAA 2021 LiDAR (#1337)', () => {
    for (const f of ['buildings.json', 'streets.json', 'rail.json', 'landuse.json']) {
      const head = readFileSync(join(MIAMI_DATA_DIR, f), 'utf8').slice(0, 4000);
      expect(head, f).toMatch(/OpenStreetMap/);
    }
    // Every building has an OSM id (footprintSource 'osm') or is a LiDAR trace (osm null), nothing else.
    for (const b of buildings.items) {
      if (b.footprintSource === 'lidar-trace') {
        expect(b.osm, b.id).toBeNull();
        expect(b.id, b.id).toMatch(/^ot-lt-[a-z-]+-\d+$/);
        expect(b.roofSource, b.id).toBe('lidar-2021');
      } else {
        expect(b.footprintSource, b.id).toBe('osm');
        expect(b.osm, b.id).toMatch(/^[wr]\d+$/);
      }
    }
    const sources = (buildings.meta as { sources: Record<string, string> }).sources;
    expect(sources.lidarTraces).toMatch(/NOAA OCM dataset 10338.*InPort 76028.*CC0/);
  });
});

// #1339: independent checks against the original survey rows. Read only the fixed,
// unquoted measurement columns (the free-text notes at the end can contain commas).

describe('Miami physical crossings (#1339)', () => {
  const packet = join(MIAMI_DATA_DIR, '../../docs/miami-recreation');
  const h2 = 'handoff-2/crossings/';
  const islands = 'data/islands/';
  const csv = (name: string) => readFileSync(join(packet, name), 'utf8').trim().split(/\r?\n/).slice(1).map((row) => row.split(','));
  const geo = (name: string) => JSON.parse(readFileSync(join(packet, name), 'utf8')) as {
    metadata: { coordinate_frame: { utm_origin_easting_m: number; utm_origin_northing_m: number } };
    features: { id: string; geometry: { coordinates: Pt[] }; properties: { kind: string; source_urls: string[] } }[];
  };
  const cs = profiles.crossings;
  type Structure = typeof cs[number];
  const structure = (id: string) => cs.find((c) => c.id === id)!;
  const { deckNavd88At } = crossingLookup(new Map(cs.map((c) => [c.id, {
    axis: Float32Array.from(c.axis.flat()),
    profile: Float32Array.from(c.deck.flatMap((p) => [p.s, p.deckTopNavd88])),
  }])));
  function project(line: readonly number[][], x: number, z: number) {
    let best = Infinity, station = 0, walked = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!;
      const dx = b[0]! - a[0]!, dz = b[1]! - a[1]!, len = Math.hypot(dx, dz);
      if (!len) continue;
      const u = x - a[0]!, v = z - a[1]!;
      const t = Math.min(1, Math.max(0, (u * dx + v * dz) / (len * len)));
      const distance = Math.hypot(u - dx * t, v - dz * t);
      if (distance < best) { best = distance; station = walked + t * len; }
      walked += len;
    }
    return { distance: best, station };
  }

  it('holds both input frames at the declared UTM origin and carries every OSM interval once', () => {
    const roads = geo(h2 + 'causeways.geojson');
    for (const source of [roads, geo(islands + 'island-bridge-axes.geojson')]) {
      const f = source.metadata.coordinate_frame;
      expect([f.utm_origin_easting_m, f.utm_origin_northing_m]).toEqual(profiles.meta.packetFrame.originUtm17n);
    }
    const spans = roads.features.filter((f) => f.properties.kind === 'bridge_span').map((f) => f.id.slice(5));
    expect(spans).toHaveLength(46);
    expect(cs.flatMap((c) => c.intervals.map((p) => p.id)).sort()).toEqual([...spans, '874543', 'star-link'].sort());
    expect(new Set(cs.map((c) => c.id)).size).toBe(cs.length);
    expect(profiles.meta.frame).toBe('packet-local');
  });

  it('uses listed OSM ways only, including Star and the Bear Cut extension, and flags every outlying axis', () => {
    const streets = readLocal<{ items: { osm: string; osmWays?: [string, number[]][]; points: Pt[] }[] }>('streets.json');
    const bear = geo(h2 + 'causeways.geojson').features.filter((f) => f.id.startsWith('span-osm-w'));
    for (const c of cs) {
      expect(c.osmWays.length).toBeGreaterThan(0);
      for (const way of c.osmWays) expect(way).toMatch(/^w\d+$/);
      const lines = streets.items.filter((r) => c.osmWays.includes(r.osm) || r.osmWays?.some(([w]) => c.osmWays.includes(w))).map((r) => r.points);
      for (const f of bear) if (f.properties.source_urls.some((u) => c.osmWays.includes('w' + u.split('/').at(-1)))) lines.push(f.geometry.coordinates);
      expect(c.axis.length).toBeGreaterThan(1);
      for (const pt of c.axis) expect(Math.min(...lines.map((l) => project(l, pt[0]!, pt[1]!).distance)), c.id).toBeLessThan(0.5);
      expect(c.beyondSea).toBe(c.axis.some(([x, z]) => x! < -8100 || x! > 860 || z! < -2200 || z! > 3400));
    }
    expect(structure('star-link').osmWays).toContain('w34440368');
    expect(structure('star-link').deck).toHaveLength(8);
    expect(structure('874544').beyondSea).toBe(true);
  });

  it('checks every one of the 538 + 219 medians independently within 0.3 m, including the 19-return holdout', () => {
    const packetRows = csv(h2 + 'bridge-deck-samples.csv');
    const islandRows = csv(islands + 'island-bridge-decks.csv');
    expect([packetRows.length, islandRows.length]).toEqual([538, 219]);
    let fallback = 0, holdout = 0;
    function check(c: Structure, row: string[], source: string) {
      const { station } = project(c.axis, Number(row[3]), Number(row[4]));
      const median = Number(row[5]);
      expect(Math.abs(deckNavd88At(c.id, station)! - median), source).toBeLessThan(0.3);
      const knot = c.measurements.find((p) => p.source === source);
      if (Number(row[8]) < 25) {
        expect(knot).toBeUndefined();
        holdout++;
        return;
      }
      expect(knot?.s).toBeCloseTo(station, 3);
      expect(knot?.deckTopNavd88).toBe(median);
      if (row[16] === 'county_reference_only') {
        expect(knot?.lineage).toBe('reference-only-fallback');
        fallback++;
      }
    }
    packetRows.forEach((row) => check(cs.find((c) => c.intervals.some((p) => p.id === row[0]))!, row, [row[0], row[2], row[5]].join(':')));
    islandRows.forEach((row) => check(structure(row[0]!), row, [row[0], row[1], row[5]].join(':')));
    expect([fallback, holdout]).toEqual([20, 1]);
    for (const [id, peak] of [['port-blvd-n', 23.32], ['port-blvd-s', 23.29], ['874545', 26.97]] as const) {
      expect(Math.abs(Math.max(...structure(id).deck.map((p) => p.deckTopNavd88)) - peak)).toBeLessThan(0.3);
    }
  });

  // Project onto the built chords, retaining their OSM stations through the rounded corners.
  function onRoad(v: ReturnType<typeof miamiCrossings>[number]['viaduct'], x: number, z: number) {
    const [px, pz] = world([x, z]);
    let distance = Infinity, station = 0;
    for (let i = 1; i < v.points.length; i++) {
      const a = v.points[i - 1]!, b = v.points[i]!;
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(px - a.x - t * dx, pz - a.z - t * dz);
      if (d < distance) {
        station = v.s[i - 1]! + t * (v.s[i]! - v.s[i - 1]!);
        distance = d;
      }
    }
    return { station, distance, h: crossingPose(v, station).h };
  }

  it('checks the 18 interstate observations against their own structures and levels (#1233)', () => {
    // Only the seven direct matches test a road height. A disk brushing a barrier,
    // a ramp median or the nearest other corridor cannot set a mainline height.
    const matches: Record<string, [string, string]> = {
      870354: ['sb', 'Southwest 1st Avenue'], 870451: ['nb', 'Southwest 1st Avenue'],
      870355: ['sb', 'Southwest 3rd Avenue'], 870452: ['nb', 'Southwest 3rd Avenue'],
      870357: ['sb', 'Northwest 10th Street'], 870454: ['nb', 'Northwest 10th Street'],
      870358: ['sb', 'Northwest 17th Street'],
    };
    const outside: Record<string, string> = { 870356: 'sb', 870453: 'nb', 870448: 'nb' };
    const pastEnd: Record<string, string> = { 870359: 'sb', 870548: 'nb' };
    const level = ['870350', '870455'];
    const other = ['870150', '870300', '870366', '870456'];
    type Observation = { nbi: string; x: number; z: number; route: string; name: string; note: string; surveyYear: number; deckMedian: number; radiusM: number };
    const { interstate } = readLocal<{ interstate: Observation[] }>('water/bridges.json');
    expect(interstate.map((d) => d.nbi).sort()).toEqual([...Object.keys(matches), ...Object.keys(outside), ...Object.keys(pastEnd), ...level, ...other].sort());
    const { items } = readLocal<{ items: { name?: string; points: Pt[] }[] }>('streets.json');
    const roads = miamiCrossings(readPlaced<{ drivable: CrossingsData }>('crossings.json').drivable);
    for (const d of interstate) {
      const id = d.nbi;
      expect(d.surveyYear).toBe(2021);
      if (other.includes(id)) {
        expect(d.route).toContain('SR 836');
        if (id === '870366') {
          expect(d.name).toMatch(/^EB /);
          expect(d.route).toMatch(/^WB /);
        }
        continue;
      }
      const match = matches[id];
      const dir = match?.[0] ?? outside[id] ?? pastEnd[id] ?? 'nb';
      const m = roads.find((r) => r.data.id === 'i-95-' + dir)!;
      const v = m.viaduct;
      const p = onRoad(v, d.x, d.z);
      const surface = new ViaductIndex([v]).surfaceAt(...world([d.x, d.z]));
      if (pastEnd[id]) {
        expect(surface).toBeUndefined();
        expect(p.station).toBe(dir === 'sb' ? 0 : v.s.at(-1));
        continue;
      }
      if (outside[id]) {
        expect(surface).toBeUndefined();
        expect(p.distance - v.width / 2).toBeGreaterThan(0);
        expect(p.distance - v.width / 2).toBeLessThan(d.radiusM);
        continue;
      }
      if (level.includes(id)) {
        expect(d.note).toContain('ramp or interchange');
        continue;
      }
      const section = m.sections.find((s) => s.kind === 'bridge' && s.s0 <= p.station && p.station <= s.s1)!;
      // Require the named cross street to run under this same bridge section.
      const street = items.filter((it) => it.name === match![1]);
      const over = (s: number) => {
        const q = crossingPose(v, s);
        const at: Pt = [q.x - MIAMI_ORIGIN[0], q.z - MIAMI_ORIGIN[1]];
        return street.some(({ points }) => points.some((b, i) => i > 0 && distToSegment(at, points[i - 1]!, b) <= 0.5));
      };
      let s = section.s0;
      while (s < section.s1 && !over(s)) s += 0.5;
      expect(s, id).toBeLessThan(section.s1);
      expect(Math.abs(surface!.h - navd88ToGameY(d.deckMedian)), id).toBeLessThanOrEqual(0.3);
    }
  });

  it('keeps the full I-95 ENC area free of columns without inferring the opening centre (#1233)', () => {
    type River = { source: string; riverRing: Pt[] };
    const manifest = readLocal<{ crossings: { id: string; river?: River }[] }>('../../tools/miami/py/crossings-manifest.json');
    const river = manifest.crossings.find((c) => c.id === 'i-95')!.river!;
    type Limit = { id: string; source: string; nbi: string[]; horizontalValue?: number; verticalValue: number; unit: string; mhwNavd88: number; soffitNavd88: number };
    const { interstateMarineSoffits } = readLocal<{ interstateMarineSoffits: Limit[] }>('water/bridges.json');
    const enc = interstateMarineSoffits.find((c) => c.id === 'i95-miami-river-noaa-enc')!;
    expect(enc.source).toBe(river.source);
    expect(enc.horizontalValue).toBe(22.8);
    for (const row of [enc, interstateMarineSoffits.find((c) => c.id === 'i95-miami-river-cp4')!]) {
      expect(row.nbi).toEqual(['870356', '870453', '870479']);
      expect(row.soffitNavd88).toBeCloseTo(row.mhwNavd88 + row.verticalValue * (row.unit === 'ft' ? 0.3048 : 1), 3);
    }
    const roads = miamiCrossings(readPlaced<{ drivable: CrossingsData }>('crossings.json').drivable);
    for (const id of ['i-95-sb', 'i-95-nb']) {
      const m = roads.find((r) => r.data.id === id)!;
      const v = m.viaduct;
      const ss = river.riverRing.map(([x, z]) => onRoad(v, x, z).station);
      const min = Math.min(...ss), max = Math.max(...ss);
      expect(max - min).toBeGreaterThan(enc.horizontalValue!);
      expect(m.piers.every((s) => s < min - 1.5 || s > max + 1.5)).toBe(true);
      for (let s = min; s < max; s += 0.5) {
        expect(crossingPose(v, s).h - v.depth - WATER_LEVEL).toBeGreaterThan(3.6 + 1);
      }
    }
  });

  it('checks the 38 independent MacArthur controls and all 141 OSM samples on the correct directional decks (#1227)', () => {
    const { drivable } = readPlaced<{ drivable: CrossingsData }>('crossings.json');
    const decks = miamiCrossings(drivable);
    const samples = csv(h2 + 'bridge-deck-samples.csv').filter((r) => r[1] === 'macarthur-causeway');
    expect(samples).toHaveLength(141);
    expect(new Set(samples.map((r) => r[0])).size).toBe(9);
    for (const [dir, nbi, spans] of [
      ['eb', '870772', ['2a5772ca', '0f4a79b8', '434b78ca', '93bfc772', '367ad5ce']],
      ['wb', '870771', ['dcfe07e1', 'ee5fd767', '8643da6b', '87885114']],
    ] as const) {
      const { viaduct: v } = decks.find((m) => m.data.id === 'macarthur-' + dir)!;
      const controls = csv('data/bridge-deck-controls.csv').filter((r) => r[0] === nbi);
      expect(controls).toHaveLength(19);
      for (const r of controls) {
        const point = onRoad(v, Number(r[5]), Number(r[6]));
        expect(point.distance).toBeLessThan(10);
        expect(Math.abs(point.h - navd88ToGameY(Number(r[7])))).toBeLessThan(0.3);
      }
      const rows = samples.filter((r) => spans.some((id) => r[0]!.startsWith(id)));
      expect(rows).toHaveLength(dir === 'eb' ? 71 : 70);
      for (const r of rows) {
        const point = onRoad(v, Number(r[3]), Number(r[4]));
        expect(point.distance).toBeLessThan(5);
        expect(Math.abs(point.h - navd88ToGameY(Number(r[5])))).toBeLessThan(0.3);
      }
    }
  });

  it('keeps both Brickell Key ways within their OSM and LiDAR controls (#1230)', () => {
    const decks = miamiCrossings(readPlaced<{ drivable: CrossingsData }>('crossings.json').drivable);
    const streets = readLocal<{ items: { id: string; points: Pt[]; oneway: string }[] }>('streets.json');
    const county = csv('data/bridge-deck-controls.csv').filter((r) => r[0] === 'brickell_key');
    expect(county).toHaveLength(12);
    for (const [id, prefix, count] of [['brickell-key-in', '2513baa6', 13], ['brickell-key-out', 'e81f70fe', 12]] as const) {
      const { viaduct: v, crossing } = decks.find((m) => m.data.id === id)!;
      const street = streets.items.find((r) => r.id.startsWith(prefix))!;
      expect(street.oneway).toBe('forward');
      const road = street.points.map(world);
      for (const p of v.points) expect(project(road, p.x, p.z).distance).toBeLessThan(0.5);
      const row = structure('brickell-key-drive');
      expect(crossing.pairedDeck!.outerWidthM).toBe(row.widthM);
      expect(Math.abs(v.pairedDeck!.end - v.pairedDeck!.start - row.lengthM!)).toBeLessThan(5);
      for (const r of county) {
        const point = onRoad(v, Number(r[5]), Number(r[6]));
        expect(Math.abs(point.h - navd88ToGameY(Number(r[7])))).toBeLessThan(0.3);
      }
      const samples = csv(h2 + 'bridge-deck-samples.csv').filter((r) => r[0]!.startsWith(prefix));
      expect(samples).toHaveLength(count);
      for (const r of samples) {
        const point = onRoad(v, Number(r[3]), Number(r[4]));
        expect(point.distance).toBeLessThan(0.5);
        expect(Math.abs(point.h - navd88ToGameY(Number(r[5])))).toBeLessThan(0.3);
      }
    }
  });

  it('checks all 20 South Miami Avenue samples on their own drivable deck, including the approaches (#1228)', () => {
    const { drivable } = readPlaced<{ drivable: CrossingsData }>('crossings.json');
    const decks = miamiCrossings(drivable);
    const packetRows = csv('data/bridge-deck-controls.csv');
    for (const [id, key, direction] of [['874663', 's-miami-ave-nb', 1], ['874664', 's-miami-ave-sb', -1]] as const) {
      const survey = structure(id);
      const { viaduct: v, data, sections } = decks.find((m) => m.data.id === key)!;
      expect(data.lanes).toBe(3);
      expect(data.lanes).toBe(survey.lanes);
      expect(v.width).toBe(survey.widthM);
      expect(Math.sign(v.points.at(-1)!.z - v.points[0]!.z)).toBe(direction);
      const spans = sections.filter((s) => s.kind === 'bridge');
      expect(spans).toHaveLength(1);
      expect(Math.abs(spans[0]!.s1 - spans[0]!.s0 - survey.lengthM!)).toBeLessThan(5);
      const samples = packetRows.filter((r) => r[0] === id).sort((a, b) => direction * (Number(a[6]) - Number(b[6])));
      expect(samples).toHaveLength(10);
      expect(data.controls).toHaveLength(10);
      for (const [i, r] of samples.entries()) {
        const [s, h] = data.controls![i]!;
        const p = crossingPose(v, s);
        expect(h).toBe(Number(r[7]));
        expect(Math.abs(p.z - world([0, Number(r[6])])[1])).toBeLessThan(0.1);
        expect(Math.abs(p.h - navd88ToGameY(h)), id + ' at ' + s).toBeLessThan(0.3);
      }
    }
  });

  it('gives each structure a monotone profile, separate dimensions, traceable ramps and only named gaps', () => {
    const inventory = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, '../../tools/miami/py/crossings-nbi.json'), 'utf8')) as {
      structures: Record<string, { lengthFt: number; widthFt: number; lanes: number; types: string[] }>;
    };
    const gaps: string[] = [];
    for (const c of cs) {
      expect(c.deck.length).toBeGreaterThan(1);
      c.deck.forEach((p, i) => {
        if (i) {
          const prev = c.deck[i - 1]!;
          expect(p.s).toBeGreaterThan(prev.s);
          expect(Math.abs(p.deckTopNavd88 - prev.deckTopNavd88) / (p.s - prev.s)).toBeLessThan(0.079);
        }
        if (p.basis === 'measured') {
          expect(p.points).toBeGreaterThanOrEqual(25);
          expect(p.q75Navd88! - p.q25Navd88!).toBeLessThanOrEqual(1.3);
        } else {
          expect(p.points).toBeNull();
          expect(c.estimate).toBe(true);
        }
        expect(p.confidence).toBeTruthy();
      });
      for (const p of c.intervals) if (p.basis === 'interpolated') gaps.push(p.id.slice(0, 8) + p.id.slice(-2));
      const nbi = inventory.structures[c.nbi[0]!];
      if (nbi) {
        expect(c.widthSource).toBe('fhwa');
        expect(c.widthM).toBeCloseTo(nbi.widthFt * 0.3048, 2);
        expect(c.lengthM).toBeCloseTo(nbi.lengthFt * 0.3048, 2);
        expect(c.lanes).toBe(nbi.lanes);
        expect(c.movable).toBe(nbi.types.includes('M02') ? 'bascule' : null);
      } else if (c.id === '874543') {
        expect(c.widthM).toBeNull();
        expect(c.lanes).toBeNull();
      } else {
        expect(c.lanesBasis).toBe('osm');
        expect(c.laneTag).toContain('openstreetmap.org/way/');
        expect(c.widthM).toBeCloseTo(3.3 * c.lanes! + 0.4);
      }
      for (const a of c.approaches) {
        expect(a.points[0]).toEqual(a.join);
        expect(a.points.at(-1)).toEqual(a.outer);
        let run = 0;
        for (let i = 1; i < a.points.length; i++) {
          const p = a.points[i - 1]!, q = a.points[i]!;
          run += Math.hypot(q[0]! - p[0]!, q[1]! - p[1]!);
        }
        const h = a.groundNavd88 ?? ('continuationNavd88' in a ? a.continuationNavd88 : NaN);
        expect(Math.abs(a.deckTopNavd88 - h!) / run, c.id).toBeLessThanOrEqual(0.078);
      }
      for (const ramp of [...c.approachControls, ...c.approaches]) {
        if (ramp.demNavd88 <= -0.25) expect(ramp.groundNavd88).toBeNull();
        else expect(ramp.groundNavd88).toBe(ramp.demNavd88);
        expect(ramp.outerBasis).toBe('estimated');
        expect(['estimated', 'interpolated']).toContain(ramp.rampBasis);
      }
    }
    expect(cs.flatMap((c) => c.approachControls)).toHaveLength(62);
    for (const [west, east] of [['874461', '874463'], ['874465', '874466'], ['874471', '874472']] as const) {
      const a = structure(west).approaches[0]!, b = structure(east).approaches[1]!;
      expect(a.outer).toEqual(b.outer);
      if (west !== '874471') {
        expect(a).toMatchObject({ joinKind: 'continuous-deck', groundNavd88: null });
        expect(b).toMatchObject({ joinKind: 'continuous-deck', groundNavd88: null });
      }
    }
    const sourceEnds = cs.flatMap<Structure['intervals'][number]>((c) => c.intervals).filter((p) => p.nearestDeckNavd88.length);
    expect(sourceEnds.flatMap((p) => p.nearestDeckNavd88).filter((h) => h !== null)).toHaveLength(78);
    expect(['published', 'estimated', 'open-osm-fallback'].map((basis) => sourceEnds.filter((p) => p.lanesBasis === basis).length * 2)).toEqual([64, 8, 20]);
    expect(gaps.sort()).toEqual(['1b56fef7-1', '1b56fef7-2', '1b56fef7-3', '8fbc754b-1', 'a49587bf-1', '8a42bd61-1', 'ad99eeca-1'].sort());
    expect(cs.filter((c) => c.approaches.some((p) => p.rampBasis === 'interpolated')).map((c) => c.id).sort()).toEqual(['874541', '874542', 'terminal-link']);
    expect(cs.filter((c) => c.movable).flatMap((c) => c.nbi).sort()).toEqual(['870759', '874459', '874474', '874663', '874664']);
    expect(JSON.stringify(cs)).not.toMatch(/arcgis|gisweb|county|globalid|objectid/i);
  });

  it('uses the screened 22-row marine register without conflating passage, design and deck heights', () => {
    const water = readLocal<{ bridges: { id: string; nbi?: string[]; soffitNavd88?: number; clearanceM?: number }[] }>('water/bridges.json');
    const rows = [...cs, profiles.meta.signature];
    expect(water.bridges).toHaveLength(22);
    for (const b of water.bridges) {
      const matches = rows.filter((c) => 'openingSource' in c && c.openingSource === b.id);
      expect(matches.length, b.id).toBeGreaterThan(0);
      for (const r of matches) {
        expect(r.navClearanceM).toEqual(b.clearanceM ?? null);
        if (b.soffitNavd88 == null) expect(r.soffitNavd88).toBeNull();
        else expect(Math.abs(r.soffitNavd88! - b.soffitNavd88)).toBeLessThan(0.01);
      }
    }
    expect(cs.filter((c) => c.corridor === 'venetian-causeway')).toHaveLength(12);
    expect(profiles.meta.signature.roadDesignMinimumM.eastOfFec).toBe(7.62);
    expect(profiles.meta.signature.roadClearanceM).toBeNull();
    expect(structure('874663')).toMatchObject({ navClearanceM: 6.401, screeningClearanceM: 5.791 });
  });
});
