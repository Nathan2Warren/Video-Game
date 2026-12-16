/**
 * Lummus Park and its beach (#1446): the palm clumps and dune sea grape (street-trees.ts `lummusTrees`) and the beach
 * dressing (lummus.ts, shipped as lummus-data.ts). The shipped file is the placement's output, and the placement keeps
 * the ticket's rules: palms only on the park's lawn and off its paths, sea grape and dune grass only on the OSM dune,
 * an open walkover with a shower and path lamps at every numbered-street access, concessions on the sand.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { LUMMUS_DRESS, lummusDressing, type LummusArea, type LummusXZ } from '../../../packages/shared/src/world/miami/lummus';
import { LUMMUS_DRESSING } from '../../../packages/shared/src/world/miami/lummus-data';
import { LUMMUS_PLANTING, MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, miamiTreePoses, scrubSpread } from '../../../packages/shared/src/world/miami/street-trees';
import { formatLummus, LUMMUS_DATA_FILE, lummusInput } from './lummus';
import { streetTreesInput, type StreetTreesDoc } from './street-trees';
import { readLocal } from './data';

const input = lummusInput();
const trees = miamiTreePoses(streetTreesInput());
const local = trees.filter((t) => t.source === 'lummus').map((t) => ({ ...t, ...miamiToLocal(t.x, t.z) }));
const palms = local.filter((t) => t.species === 'coconut');
const grapes = local.filter((t) => t.species === 'seagrape');
const streets = readLocal<{ items: { id: string; osm: string; name?: string; class: string; points: LummusXZ[] }[] }>('streets.json').items;

function inRing(r: readonly LummusXZ[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i]!;
    const [xj, zj] = r[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const inArea = (a: LummusArea, x: number, z: number): boolean => inRing(a.outline, x, z) && !(a.holes ?? []).some((h) => inRing(h, x, z));
const inDune = (x: number, z: number, cls?: string): boolean => input.dune.some((a) => (!cls || a.class === cls) && inArea(a, x, z));
const segDist = (a: LummusXZ, b: LummusXZ, x: number, z: number): number => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2)) : 0;
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
};
// The full strip has thousands of tufts. Skip a path only when its bounding box
// cannot improve the closest distance, including the half-width of its paving.
const pathBounds = input.paths.map(({ points, widthM }) => {
  const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
  return { points, half: widthM / 2, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
});
const pathEdge = (x: number, z: number): number => {
  let best = Infinity;
  for (const p of pathBounds) {
    const reach = best + p.half;
    if (x < p.x0 - reach || x > p.x1 + reach || z < p.z0 - reach || z > p.z1 + reach) continue;
    for (let i = 1; i < p.points.length; i++) {
      best = Math.min(best, segDist(p.points[i - 1]!, p.points[i]!, x, z) - p.half);
    }
  }
  return best;
};
const rows = (a: readonly number[], n: number): number[][] => Array.from({ length: a.length / n }, (_, i) => a.slice(i * n, i * n + n));

describe('Lummus Park and the beach (#1446)', () => {
  it('ships exactly what the shared placement makes', () => {
    expect(readFileSync(LUMMUS_DATA_FILE, 'utf8')).toBe(formatLummus(lummusDressing(lummusInput())));
  });

  it('plants palm clumps only on the park lawn, clear of its paths, and the dune with sea grape only on its OSM polygons', () => {
    // Several hundred more coconut palms than the park's mapped ones, in clumps: most have a mate within 3.5 m.
    expect(palms.length).toBeGreaterThan(400);
    // (A mate may be the mapped palm the clump stands round.)
    const all = [...palms, ...trees.filter((t) => t.source === 'mapped').map((t) => miamiToLocal(t.x, t.z)).filter((t) => inRing(input.park, t.x, t.z))];
    const mated = palms.filter((p) => all.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 3.5));
    expect(mated.length / palms.length).toBeGreaterThan(0.6);
    for (const p of palms) {
      expect(inRing(input.park, p.x, p.z), `${p.x},${p.z}`).toBe(true);
      expect(inDune(p.x, p.z)).toBe(false);
      expect(pathEdge(p.x, p.z)).toBeGreaterThanOrEqual(LUMMUS_PLANTING.pathClear - 0.1);
    }
    expect(grapes.length).toBeGreaterThan(1000);
    for (const g of grapes) {
      expect(inDune(g.x, g.z), `${g.x},${g.z}`).toBe(true);
      // The walkovers stay open (acceptance 9): no bush on or hard by one (1 m from the blockout's path edge, whose
      // simplified centrelines sit a few cm off streets.json's).
      expect(pathEdge(g.x, g.z)).toBeGreaterThanOrEqual(0.9);
    }
  });

  it('keeps one coconut at each OSM tree and leaves park planting to the Lummus pass', () => {
    const land = readLocal<{ items: { class: string; point?: LummusXZ; osm: string }[] }>('landuse.json');
    const points = land.items.filter((a) => a.class === 'tree' && a.point && inRing(input.park, ...a.point));
    const park = trees.map((t) => ({ ...t, ...miamiToLocal(t.x, t.z) })).filter((t) => inRing(input.park, t.x, t.z));
    const mapped = park.filter((t) => t.source === 'mapped');
    expect(points).toHaveLength(207);
    expect(mapped).toHaveLength(points.length);
    for (const { osm, point } of points) {
      const [x, z] = point!;
      const matches = park.filter((t) => Math.hypot(t.x - x, t.z - z) <= 0.5);
      expect(matches, osm).toEqual([expect.objectContaining({ source: 'mapped', species: 'coconut' })]);
    }
    // The small restroom buildings are not houses with private yards.
    expect(park.filter((t) => t.source === 'yard')).toEqual([]);
  });

  it('continues the Ocean Drive café cross sections across the park and dune to the Atlantic', () => {
    const lines = (name: string) => streets.filter((s) => s.name === name).map((s) => s.points);
    const water = readLocal<{ items: { points: LummusXZ[] }[] }>('shoreline.json').items.map((s) => s.points);
    // Packet-local transects at 5th (width control), 7th, 10th (width control) and 13th.
    for (const z of [-40, -230, -594, -1026]) {
      const hits = (paths: readonly (readonly LummusXZ[])[]) => paths.flatMap((path) => {
        const xs: number[] = [];
        for (let i = 1; i < path.length; i++) {
          const [a, b] = path[i - 1]!, [c, d] = path[i]!;
          if ((b > z) !== (d > z)) xs.push(a + (z - b) / (d - b) * (c - a));
        }
        return xs;
      });
      const road = Math.max(...hits(lines('Ocean Drive')));
      const lawn = Math.min(...hits([[...input.park, input.park[0]!]]));
      const boardwalk = Math.max(...hits(lines('Lummus Park Boardwalk')));
      const dune = Math.max(...hits(input.dune.map((a) => [...a.outline, a.outline[0]!])));
      const shore = Math.min(...hits(water).filter((x) => x > dune));
      const section = [road, lawn, boardwalk, dune, shore];
      expect(section.every(Number.isFinite), String(z)).toBe(true);
      for (let i = 1; i < section.length; i++) expect(section[i]!, String(z)).toBeGreaterThan(section[i - 1]!);
      if (z === -40 || z === -594) expect(Math.abs(shore - dune - (z === -40 ? 103 : 134))).toBeLessThanOrEqual(5);
    }
  });

  it('keeps the rack and open information shade at every numbered approach clear of travel lines and obstructions', () => {
    const rack = rows(LUMMUS_DRESSING.racks, 3);
    const kiosk = rows(LUMMUS_DRESSING.kiosks, 3);
    expect(input.entries.filter(e => e.park)).toHaveLength(11);
    expect(rack).toHaveLength(15);
    expect(kiosk).toHaveLength(12);
    const occupied: [number, number, number][] = [];
    for (const [items, radius, entries] of [[rack, 0.9, input.entries], [kiosk, 2, input.entries.filter(e => e.kiosk)]] as const) {
      expect(items).toHaveLength(entries.length);
      for (const [i, { point, park }] of entries.entries()) {
        const [x, z] = items[i]! as [number, number, number];
        if (park) expect(inRing(input.park, x, z)).toBe(true);
        else {
          expect(x).toBeLessThan(point[0]);
          expect(z).toBeGreaterThanOrEqual(input.north.limit);
          expect(input.north.excluded.some(ring => inRing(ring, x, z))).toBe(false);
        }
        expect(inDune(x, z)).toBe(false);
        expect(Math.hypot(x - point[0], z - point[1])).toBeLessThan(24);
        let margin = Infinity;
        for (const route of input.routes) for (let k = 1; k < route.points.length; k++) {
          // Check the full 3 m corridor and the 80 cm buffer outside the mapped paving.
          const edge = Math.max(1.5, route.widthM / 2 + 0.8);
          margin = Math.min(margin, segDist(route.points[k - 1]!, route.points[k]!, x, z) - edge);
        }
        expect(margin).toBeGreaterThanOrEqual(radius);
        expect(input.obstacles.some(([a, b]) => Math.hypot(x - a, z - b) < radius + 1.5)).toBe(false);
        for (const [a, b, r] of occupied) expect(Math.hypot(x - a, z - b)).toBeGreaterThanOrEqual(radius + r + 1);
        occupied.push([x, z, radius]);
      }
    }
    expect(LUMMUS_DRESSING.walks).toHaveLength(4);
    for (const [width] of LUMMUS_DRESSING.walks) expect(width).toBe(2.5);
  });

  // Test the actual sand exits independently of the dune selection and merging in the placement.
  // Includes the direct service route at 10th and both branches at 12th.
  it.each([
    'w313194245', 'w150749061', 'w313194233', 'w150750841', 'w313194269', 'w186981248', 'w313194266',
    'w313194262', 'w1312343855', 'w313194259', 'w313194252', 'w150750844', 'w267782871', 'w100348836',
  ])('has a shower within 12 m of the beach exit of %s', (osm) => {
    const points = streets.find(s => s.osm === osm)!.points;
    const [x, z] = points.reduce((a, b) => a[0] > b[0] ? a : b);
    const distances = rows(LUMMUS_DRESSING.showers, 3).map(([u, v]) => Math.hypot(u! - x, v! - z));
    expect(Math.min(...distances)).toBeLessThan(12);
  });

  // These walking and cycling approaches meet the promenade from the west, beyond 14th Place.
  it.each(['w267785167', 'w100353764', 'w267785174', 'w100347238'])('has bicycle parking off the path at %s', (osm) => {
    const [x, z] = streets.find(s => s.osm === osm)!.points.reduce((a, b) => a[0] > b[0] ? a : b);
    const near = (a: number[]) => rows(a, 3).filter(([u, v]) => Math.hypot(u! - x, v! - z) < 12);
    expect(near(LUMMUS_DRESSING.racks)).toHaveLength(1);
    if (osm === 'w267785167') expect(near(LUMMUS_DRESSING.kiosks)).toHaveLength(1);
  });

  it('dresses every walkover (5th to 15th Street) with a shower on the sand and lamps at both ends', () => {
    const showers = rows(LUMMUS_DRESSING.showers, 3);
    // At least one walkover a block for the ten blocks.
    expect(showers.length).toBeGreaterThanOrEqual(11);
    for (const [x, z] of showers) expect(inDune(x!, z!)).toBe(false);
    const zs = showers.map((s) => s[1]!).sort((a, b) => a - b);
    // Check the ends, too. A gap test alone missed the whole southern stretch below 7th Street.
    expect(zs[0]).toBeLessThan(-1300);
    expect(zs.at(-1)).toBeGreaterThan(-20);
    for (const p of input.paths.filter((p) => p.walkover)) {
      const [x, z] = p.points.reduce((a, b) => a[0] > b[0] ? a : b);
      expect(showers.some(([u, v]) => Math.hypot(u! - x, v! - z) < 12), p.id).toBe(true);
    }
    // No stretch of the beach between 5th and 15th goes more than ~1.5 blocks without one.
    for (let i = 1; i < zs.length; i++) expect(zs[i]! - zs[i - 1]!).toBeLessThan(140);
    expect(LUMMUS_DRESSING.bollards.length / 2).toBeGreaterThanOrEqual(showers.length * 4);
  });

  it('keeps the full lamp bases and shower arms outside both branches at every junction', () => {
    const lamps = rows(LUMMUS_DRESSING.bollards, 2);
    for (const { point: [x, z], street } of input.entries) {
      expect(lamps.filter(([u, v]) => Math.hypot(u! - x, v! - z) < 12).length, String(street)).toBeGreaterThanOrEqual(2);
    }
    for (const [positions, stride, radius] of [[LUMMUS_DRESSING.showers, 3, 0.55], [LUMMUS_DRESSING.bollards, 2, 0.15]] as const) {
      for (const [x, z] of rows(positions, stride)) {
        let edge = Infinity;
        for (const p of input.routes) for (let i = 1; i < p.points.length; i++) {
          edge = Math.min(edge, segDist(p.points[i - 1]!, p.points[i]!, x!, z!) - Math.max(1.5, p.widthM / 2));
        }
        expect(edge, `fixture at ${x}, ${z}`).toBeGreaterThanOrEqual(radius);
      }
    }
  });

  it('keeps a 3 m corridor clear through every numbered approach and across the dune', () => {
    const approaches = input.entries.filter(entry => entry.park).map(({ street, points }) => ({ osm: `entrance ${street}`, points }));
    const { sections } = readLocal<{ sections: { id: string; streetIds: string[] }[] }>('street-furniture.json');
    const parkPaths = new Set(sections.find((s) => s.id === 'streetscape-07')!.streetIds);
    // The 5th Street track and two southern forks extend beyond the section's selection.
    const extra = new Set(['w313194245', 'w313194270', 'w313194234']);
    const tracks = streets.filter((s) => s.class === 'path' && (parkPaths.has(s.id) || extra.has(s.osm)));
    expect(approaches).toHaveLength(11);
    expect(tracks).toHaveLength(39);
    const obstacles: [number, number, number][] = [];
    const { lamps } = readLocal<{ lamps: [number, number][] }>('street-lights.json');
    for (const [x, z] of lamps) if (x > 0 && x < 530 && z > -1360 && z < 15) obstacles.push([x, z, 0.15]);
    const furniture = readLocal<{ items: [number, number][] }>('street-furniture-poses.json');
    for (const [x, z] of furniture.items) if (x > 0 && x < 530 && z > -1360 && z < 15) obstacles.push([x, z, 0.3]);
    // The widest corner of scrub-a is 5.40 m from its centre at 2.73 m high. Test the rendered
    // canopy (including the horizontal scale), not just its root. All measurements are packet-local.
    const table = readLocal<StreetTreesDoc>('street-trees.json');
    for (const [x, z, , species, height, , , source] of table.trees) {
      if (x <= 0 || x >= 530 || z <= -1360 || z >= 15) continue;
      const radius = MIAMI_TREE_SPECIES[species] === 'seagrape' ? 1.98 * height * scrubSpread(MIAMI_TREE_SOURCES[source]!) : 0.18;
      obstacles.push([x, z, radius]);
    }
    for (const p of [...approaches, ...tracks]) {
      let clearance = Infinity;
      for (let i = 1; i < p.points.length; i++) {
        const a = p.points[i - 1]!, b = p.points[i]!;
        if (Math.min(a[1], b[1]) > -5 || Math.max(a[1], b[1]) < -1345) continue;
        for (const [x, z, r] of obstacles) clearance = Math.min(clearance, segDist(a, b, x, z) - r);
      }
      expect(clearance, p.osm).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('keeps showers and concessions north of the park on the two mapped beaches', () => {
    const land = readLocal<{ items: (LummusArea & { osm: string })[] }>('landuse.json').items;
    const beaches = land.filter(a => a.osm === 'w23986683' || a.osm === 'w23986732');
    expect(beaches).toHaveLength(2);
    const limit = Math.min(...input.park.map(p => p[1]));
    for (const [x, z] of [...rows(LUMMUS_DRESSING.showers, 3), ...rows(LUMMUS_DRESSING.sets, 4)]) {
      if (z! < limit) expect(beaches.some(a => inArea(a, x!, z!)), `${x},${z}`).toBe(true);
    }
  });

  it('keeps both crossed grass cards outside all 3 m passages and wider paths', () => {
    let nearest = Infinity;
    for (const [x, z, size] of rows(LUMMUS_DRESSING.tufts, 4)) {
      for (const { widthM, points } of input.routes) {
        const edge = Math.max(1.5, widthM / 2) + 0.7 * size!;
        for (let i = 1; i < points.length; i++) {
          nearest = Math.min(nearest, segDist(points[i - 1]!, points[i]!, x!, z!) - edge);
        }
      }
    }
    expect(nearest).toBeGreaterThanOrEqual(0.05 - 1e-6);
  });

  it('keeps grass in the park heath or mapped northern scrub and concessions on open sand', () => {
    const tufts = rows(LUMMUS_DRESSING.tufts, 4);
    const parkNorth = Math.min(...input.park.map(p => p[1]));
    expect(tufts.filter(p => p[1]! >= parkNorth).length).toBeGreaterThan(2000);
    expect(tufts.filter(p => p[1]! < parkNorth).length).toBeGreaterThan(500);
    for (const [x, z, size] of tufts) {
      const edge = pathEdge(x!, z!);
      if (z! >= parkNorth) expect(inDune(x!, z!, 'heath'), `${x},${z}`).toBe(true);
      else {
        expect(inArea(input.north.scrub, x!, z!), `${x},${z}`).toBe(true);
        expect(z!).toBeGreaterThanOrEqual(input.north.limit);
        expect(edge).toBeGreaterThanOrEqual(0.5 + 0.7 * size!);
      }
      expect(size).toBeGreaterThanOrEqual(LUMMUS_DRESS.tuftSize[0]);
      expect(edge).toBeGreaterThanOrEqual(LUMMUS_DRESS.tuftPathClear - 0.01);
    }
    const sets = rows(LUMMUS_DRESSING.sets, 4);
    for (const key of ['lifeguard-15th', 'lifeguard-lincoln', 'lifeguard-17th']) {
      const s = input.stations.find(st => st.key === key)!;
      const nearby = sets.filter(([x, z]) => Math.hypot(x! - s.x, z! - s.z) < 35);
      expect(nearby.length, key).toBeGreaterThanOrEqual(12);
      // Leave the hut's steps and its direct view of the surf clear.
      for (const [x, z] of nearby) {
        const along = (x! - s.x) * Math.cos(s.yaw) - (z! - s.z) * Math.sin(s.yaw);
        expect(Math.abs(along), key).toBeGreaterThanOrEqual(LUMMUS_DRESS.setGap - 0.01);
      }
    }
    expect(sets.length).toBeGreaterThan(60);
    for (const [x, z] of sets) {
      expect(inDune(x!, z!)).toBe(false);
      expect(inRing(input.park, x!, z!)).toBe(false);
      const stand = input.stations.reduce((b, s) => Math.min(b, Math.hypot(s.x - x!, s.z - z!)), Infinity);
      expect(stand).toBeLessThan(LUMMUS_DRESS.setGap + LUMMUS_DRESS.setPitch * LUMMUS_DRESS.setsPerSide + 10);
    }
  });
});
