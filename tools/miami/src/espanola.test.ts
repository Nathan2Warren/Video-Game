import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { ESPANOLA_PARTY_WALL, KILL_YOUR_IDLE_DOOR, LOST_WEAKEND_DOOR } from '../../../packages/shared/src/world/miami/clubs/espanola';
import { ESPANOLA_AXIS, ESPANOLA_BOLLARDS, ESPANOLA_TABLES, espanolaAt } from '../../../packages/shared/src/world/miami/espanola-data';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { withOceanDriveCafes } from '../../../packages/shared/src/world/miami/furniture-physics';
import { furnitureRecordsOf } from '../../../packages/shared/src/world/miami/furniture-table';
import { OCEAN_DRIVE_CAFES } from '../../../packages/shared/src/world/miami/ocean-drive-cafes-data';
import { MIAMI_DRIVABLE, segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { PLACES } from '../../../packages/shared/src/world/places';
import { MIAMI_DATA_DIR, type Pt } from './data';

const distance = (x: number, z: number) => segDistance(x, z, ...ESPANOLA_AXIS[0], ...ESPANOLA_AXIS[1]);
describe('Española Way (#1274)', () => {
  it('keeps the surveyed pedestrian block free of asphalt and the adjoining streets drivable', () => {
    const streets = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as {
      items: { osm: string; name: string; class: string; points: Pt[] }[];
    };
    const lane = streets.items.find((s) => s.osm === 'w1017291502')!;
    expect(lane.points).toEqual([...ESPANOLA_AXIS].reverse());
    expect(lane.class).toBe('pedestrian');
    expect(MIAMI_DRIVABLE.has(lane.class)).toBe(false);
    for (const [x, z] of ESPANOLA_AXIS) {
      expect(streets.items.some((s) => s.name === lane.name && MIAMI_DRIVABLE.has(s.class) && s.points.some(([u, v]) => x === u && z === v))).toBe(true);
    }
    const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    for (let i = 0; i < data.streetKind.length; i++) {
      if (data.streetKind[i] !== 0) continue;
      for (let j = data.streetStart[i]! + 1; j < data.streetStart[i + 1]!; j++) {
        const a = miamiToLocal(data.streetXz[2 * j - 2]!, data.streetXz[2 * j - 1]!);
        const b = miamiToLocal(data.streetXz[2 * j]!, data.streetXz[2 * j + 1]!);
        if (Math.min(a.x, b.x) >= -6 || Math.max(a.x, b.x) <= -110 || Math.abs(b.x - a.x) <= Math.abs(b.z - a.z)) continue;
        const mid = (Math.max(-110, Math.min(a.x, b.x)) + Math.min(-6, Math.max(a.x, b.x))) / 2;
        const z = a.z + (mid - a.x) * (b.z - a.z) / (b.x - a.x);
        expect(Math.abs(z - espanolaAt(mid, 0)[1])).toBeGreaterThan(3);
      }
    }
  });
  it('leaves a three metre channel between both rows of tables, parasols and end bollards', () => {
    const position = PLACES.find((p) => p.id === 'espanola-way')!;
    const start = miamiToLocal(position.x!, position.z!);
    expect(distance(start.x, start.z)).toBeLessThan(1.5);
    for (const [x, z] of ESPANOLA_BOLLARDS) {
      expect(distance(x, z) - 0.135).toBeGreaterThanOrEqual(1.5);
      expect(Math.hypot(x - start.x, z - start.z)).toBeGreaterThan(0.65);
    }
    const furniture = withOceanDriveCafes(furnitureRecordsOf([]));
    const offset = OCEAN_DRIVE_CAFES.tables.length / 5;
    const count = ESPANOLA_TABLES.length / 5;
    expect(count).toBe(35);
    for (let i = 0; i < count; i++) {
      const p = miamiToLocal(furniture.x[offset + i]!, furniture.z[offset + i]!);
      expect(p.x).toBeCloseTo(ESPANOLA_TABLES[i * 5]!, 2);
      expect(p.z).toBeCloseTo(ESPANOLA_TABLES[i * 5 + 1]!, 2);
      expect(distance(p.x, p.z) - 1.2).toBeGreaterThanOrEqual(1.5);
    }
  });
  it('keeps the two bar entrances on opposite sides of the shared wall and on the surveyed frontage', () => {
    const data = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'buildings.json'), 'utf8')) as { items: { id: string; outline: Pt[] }[] };
    const bars = data.items.filter((item) => item.id === 'sb-w381111127');
    expect(bars).toHaveLength(1);
    const ring = bars[0]!.outline;
    for (const q of [KILL_YOUR_IDLE_DOOR, LOST_WEAKEND_DOOR, ESPANOLA_PARTY_WALL.start]) {
      expect(segDistance(q[0], q[1], ...ring[4]!, ...ring[5]!)).toBeLessThan(0.3);
    }
    expect(KILL_YOUR_IDLE_DOOR[0]).toBeLessThan(ESPANOLA_PARTY_WALL.start[0]);
    expect(LOST_WEAKEND_DOOR[0]).toBeGreaterThan(ESPANOLA_PARTY_WALL.start[0]);
  });
});
