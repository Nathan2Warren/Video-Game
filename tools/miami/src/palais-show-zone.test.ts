import { describe, expect, it } from 'vitest';
import { facadeLayout, faceFrames, heroColliders, insideRing, layoutBays, placeFacade, placeFootprint, ringDistance } from '../../../packages/shared/src/world/miami/deco-facade';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from '../../../packages/shared/src/world/miami/hero-data';
import { OD_CAFE, odCafeHostesses, odCafeTables } from '../../../packages/shared/src/world/miami/ocean-drive-cafes';
import { OCEAN_DRIVE_CAFES as cafes } from '../../../packages/shared/src/world/miami/ocean-drive-cafes-data';
import { OCEAN_DRIVE_SECTION as section, OdLine, oceanDriveStreet, type OdXZ } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { OCEAN_DRIVE_STREET_INPUT as street } from '../../../packages/shared/src/world/miami/ocean-drive-street-data';
import { MIAMI_FURNITURE_SPECS, type MiamiFurnitureKind } from '../../../packages/shared/src/world/miami/street-furniture';
import { PALAIS_SHOW_ZONE as zone, VENUE_FRONTS } from '../../../packages/shared/src/world/miami/venue-fronts';
import { loadBuildings, readLocal } from './data';

const line = new OdLine(street.oneWay);

/** Centre of the actual street-facing door bay, in packet-local metres. */
function door(key: string, edge: number): OdXZ {
  const record = MIAMI_HERO_RECORDS.find((r) => r.key === key)!;
  const footprint = MIAMI_HERO_FOOTPRINTS.find((f) => f.id === record.buildingId)!;
  const layout = facadeLayout(record, footprint.outline);
  const face = layout.frames[edge]!;
  const bays = layoutBays(layout, edge, record.faces!.find((f) => f.edge === edge));
  const bay = bays.find((b) => (Array.isArray(b.windows) ? b.windows[0] : b.windows) === 'door')!;
  const u = (bay.u0 + bay.u1) / 2;
  return [face.x + face.ux * u, face.z + face.uz * u];
}

/** Require a separating axis even for the zone's enclosing street-aligned box. This also catches
 * an edge crossing the reservation with both its ends outside, and a footprint enclosing it. */
const world = zone.map(([x, z]) => miamiToWorld(x, z));
const axes = [0, 1].map((i) => {
  const [a, b] = [world[i]!, world[i + 1]!];
  const project = (x: number, z: number) => (x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z);
  const values = world.map(({ x, z }) => project(x, z));
  return { project, lo: Math.min(...values), hi: Math.max(...values) };
});
const clear = (ring: readonly OdXZ[]) => axes.some(({ project, lo, hi }) =>
  ring.every(([x, z]) => project(x, z) < lo) || ring.every(([x, z]) => project(x, z) > hi),
);

/** Conservative plan radius, so even a canopy or chair overhanging the boundary fails. */
const outside = (x: number, z: number, radius: number) =>
  !insideRing(zone, x, z) && ringDistance(zone, x, z) > radius;

describe('The Palais street show reservation (#1265, #1556)', () => {
  it('keeps both stage centres over the actual doors and their names and status tied to the landmark rows', () => {
    const { items } = readLocal<{ items: { key: string; buildingId: string; gameName: string; status2026: string }[] }>('landmarks.json');
    for (const front of Object.values(VENUE_FRONTS)) {
      const { key, buildingId, gameName, status2026, edge, entranceU } = front;
      expect(items.find((r) => r.key === key)).toMatchObject({ buildingId, gameName, status2026 });
      const footprint = MIAMI_HERO_FOOTPRINTS.find((f) => f.id === buildingId)!;
      const face = faceFrames(footprint.outline)[edge]!;
      const [x, z] = door(key, edge);
      expect(Math.hypot(face.x + face.ux * entranceU - x, face.z + face.uz * entranceU - z)).toBeLessThan(0.02);
    }
    const [x, z] = door('palace', 3);
    const [cx, cz] = door('congress', 2);
    expect(Math.hypot(x - cx, z - cz)).toBeGreaterThan(3);
  });

  it('runs from the 1052 steps across the west sidewalk and one marked bay, short of moving traffic', () => {
    const { s } = line.project(...door('palace', 3));
    const { bays } = oceanDriveStreet(street);
    const centres = Array.from({ length: bays.length / 3 }, (_, i) => line.project(bays[i * 3]!, bays[i * 3 + 1]!).s);
    const bay = centres.find((c) => Math.abs(c - s) < section.bay / 2)!;
    const { westKerb, parkingLine } = section;
    for (const u of [8.3, westKerb + 0.1, westKerb, parkingLine + 0.01]) {
      for (const ds of [-1, 0, 1]) expect(insideRing(zone, ...line.at(s + ds, u))).toBe(true);
    }
    for (const ds of [-1, 1]) {
      for (const u of [westKerb - 0.01, parkingLine + 0.01]) {
        expect(insideRing(zone, ...line.at(bay + ds * (section.bay / 2 - 0.01), u))).toBe(true);
      }
    }
    for (const [x, z] of zone) expect(line.project(x, z).u).toBeGreaterThanOrEqual(parkingLine - 0.001);
  });

  it('clears every footprint, building part, hero solid and the Congrats entrance at 1036', () => {
    expect(outside(...door('congress', 2), 3)).toBe(true);
    const { items, parts } = loadBuildings();
    expect([...items, ...parts].filter((b) => !clear(b.outline)).map((b) => b.id)).toEqual([]);
    for (const record of MIAMI_HERO_RECORDS) {
      const footprint = MIAMI_HERO_FOOTPRINTS.find((f) => f.id === record.buildingId)!;
      const solids = heroColliders(placeFacade(record), placeFootprint(footprint));
      expect(solids.filter((s) => !clear(s.rings[0]!)).map((s) => s.kind), record.key).toEqual([]);
    }
  });

  it('keeps the new frontage out of the reserved space, including the outer edges of the awnings', () => {
    for (const front of Object.values(VENUE_FRONTS)) {
      const footprint = MIAMI_HERO_FOOTPRINTS.find((f) => f.id === front.buildingId)!;
      const face = faceFrames(placeFootprint(footprint).outline)[front.edge]!;
      // The light pool is a pavement decal. The other pieces project from the face to this depth.
      for (const { width, out } of [front.sign, front.awning, front.show]) {
        const ends = [front.entranceU - width / 2, front.entranceU + width / 2];
        const plan = ends.flatMap((u) => [0, out].map((d): OdXZ =>
          [face.x + face.ux * u + face.nx * d, face.z + face.uz * u + face.nz * d],
        ));
        expect(clear(plan), front.key).toBe(true);
      }
    }
  });

  it('clears #1449 tables, umbrellas, chairs, stands, hosts and menu boards', () => {
    for (const t of odCafeTables(cafes)) {
      expect(outside(t.x, t.z, t.kerbside ? OD_CAFE.kerbside.shadeAlong : OD_CAFE.umbrellaR), t.id).toBe(true);
      for (const c of t.chairs) expect(outside(c.x, c.z, Math.SQRT2 * OD_CAFE.chairHalf), t.id).toBe(true);
    }
    for (const [list, size] of [[cafes.stands, OD_CAFE.stand], [cafes.boards, OD_CAFE.board]] as const) {
      for (let i = 0; i < list.length; i += 4) expect(outside(list[i]!, list[i + 1]!, Math.hypot(size.w, size.d) / 2)).toBe(true);
    }
    for (const h of odCafeHostesses(cafes)) expect(outside(h.x, h.z, 0.35), h.hotel).toBe(true);
  });

  it('keeps street furniture, lamp posts and palm trunks outside the zone', () => {
    const poses = readLocal<{ meta: { kinds: MiamiFurnitureKind[] }; items: [number, number, number, number][] }>('street-furniture-poses.json');
    expect(poses.items.filter(([x, z, , kind]) => {
      const spec = MIAMI_FURNITURE_SPECS[poses.meta.kinds[kind]!];
      return !outside(x, z, Math.hypot(spec.halfX, spec.halfZ));
    })).toEqual([]);
    // The same clearances as the café placer.
    const { trees } = readLocal<{ trees: OdXZ[] }>('street-trees.json');
    const { lamps } = readLocal<{ lamps: OdXZ[] }>('street-lights.json');
    expect(trees.filter(([x, z]) => !outside(x, z, 0.35))).toEqual([]);
    expect(lamps.filter(([x, z]) => !outside(x, z, 0.5))).toEqual([]);
  });
});
