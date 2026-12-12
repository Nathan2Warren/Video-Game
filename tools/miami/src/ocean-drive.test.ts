import { describe, expect, it } from 'vitest';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { readLocal, type Pt } from './data';

interface Segment {
  id: string;
  osm: string;
  name?: string;
  oneway?: string;
  connectors: [number, number][];
  points: Pt[];
}

const { items } = readLocal<{ items: Segment[] }>('streets.json');

describe('Ocean Drive access (#1220)', () => {
  it('joins each block from 5th to 15th to both named cross streets, including 14th Place', () => {
    const names = new Map<number, Set<string>>();
    for (const road of items) {
      if (!road.name) continue;
      for (const [id] of road.connectors) {
        if (!names.has(id)) names.set(id, new Set());
        names.get(id)!.add(road.name);
      }
    }
    const cross = [...Array.from({ length: 10 }, (_, i) => `${i + 5}th Street`), '14th Place', '15th Street'];
    expect(OCEAN_DRIVE_BLOCKS.map((b) => b.south)).toEqual(cross.slice(0, -1));
    expect(OCEAN_DRIVE_BLOCKS.map((b) => b.north)).toEqual(cross.slice(1));
    let previous: number | undefined;
    for (const b of OCEAN_DRIVE_BLOCKS) {
      const road = items.find((s) => s.id === b.streetId)!;
      expect(road?.name, b.south).toBe('Ocean Drive');
      expect(road.osm, b.south).toBe(b.osm);
      const a = road.connectors[0]![0];
      const z = road.connectors.at(-1)![0];
      const southbound = road.points[0]![1] < road.points.at(-1)![1];
      const [south, north] = southbound ? [z, a] : [a, z];
      expect(names.get(south)).toContain(b.south);
      expect(names.get(north)).toContain(b.north);
      if (previous !== undefined) expect(south).toBe(previous);
      previous = north;
      if (b.carAccess === 'southbound') {
        expect(southbound).toBe(true);
        expect(road.oneway).toBe('forward');
      } else expect(road.oneway).toBeUndefined();
    }
  });

  it('ends the city parking and bicycle cross-section at 14th Place', () => {
    for (const block of OCEAN_DRIVE_BLOCKS.slice(0, -1)) {
      expect(block).toMatchObject({ carAccess: 'southbound', protectedCycleSide: 'east', curbParking: 'west-typical', sourceDate: '2025-09' });
    }
    expect(OCEAN_DRIVE_BLOCKS.at(-1)).toMatchObject({ carAccess: 'both', protectedCycleSide: null, curbParking: null, sourceDate: '2026-11-18' });
  });
});
