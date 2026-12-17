import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { miamiToWorld, navd88ToGameY } from '../../../packages/shared/src/world/miami/frame';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { makeGroundField } from '../../../packages/shared/src/world/miami/ground-mesh';
import { decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from '../../../packages/shared/src/world/miami/ground-pack';
import { FERRE_WALKS, FERRE_RAIL, ferreLawn, ferrePalm } from '../../../packages/shared/src/world/miami/ferre-park';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TRUNK_RADIUS } from '../../../packages/shared/src/world/miami/street-trees';
import { MIAMI_DATA_DIR } from './data';

const table = (name: string) => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name + '.json'), 'utf8'));

describe('Ferré Park placements (#1475)', () => {
  it('uses the OSM park and dog park, with no county park input in the bake or runtime', () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const { items } = table('landuse') as { items: { osm: string; class: string; outline: [number, number][] }[] };
    for (const [osm, kind, count] of [['w319426549', 'park', 26], ['w1161845310', 'dog_park', 4]] as const) {
      const item = items.find(i => i.osm === osm)!;
      expect(item.class).toBe(kind);
      // The grass bake clips four waterside corners to the actual coastline.
      const points = item.outline.map(([x, z]) => miamiToWorld(x, z));
      let matches = 0;
      for (let i = 0; i < d.useKind.length; i++) {
        if (d.useKind[i] !== 0) continue;
        const ring = d.useRing[i]!;
        const found = points.filter(p => {
          for (let j = d.useRingStart[ring]!; j < d.useRingStart[ring + 1]!; j++) {
            if (Math.hypot(p.x - d.useXz[2 * j]!, p.z - d.useXz[2 * j + 1]!) < 0.15) return true;
          }
          return false;
        });
        if (found.length >= count) matches++;
      }
      expect(matches, osm).toBe(1);
    }
    for (const path of ['tools/miami/py/blockout.py', 'packages/shared/src/world/miami/ferre-park.ts', 'packages/client/src/miami/ferre-park.ts']) {
      expect(readFileSync(join(MIAMI_DATA_DIR, '../..', path), 'utf8')).not.toMatch(/parks-beach/i);
    }
  });

  it('keeps the three main ranks and the waterfront avenue without scattering trees across the grass', () => {
    const { trees, meta } = table('street-trees') as { trees: number[][]; meta: { species: string[]; sources_enum: string[] } };
    const ranks = [0, 0, 0];
    let south = 0;
    for (const t of trees) {
      const [x, z] = [t[0]!, t[1]!];
      const w = miamiToWorld(x, z);
      const source = meta.sources_enum[t[7]!];
      if (source === 'park' && ferreLawn(w.x, w.z)) throw Error('Tree on the event lawn');
      if (source !== 'mapped' || !ferrePalm(w.x, w.z)) continue;
      expect(meta.species[t[3]!]).toBe('royal');
      if (z > -916) south++;
      if (x < -5630 || x > -5510) continue;
      const side = z + 1067 + 0.465 * (x + 5630);
      const k = side < -4 ? 0 : side < 5 ? 1 : 2;
      if (Math.abs(side) < 13) ranks[k]!++;
    }
    expect(Math.min(...ranks)).toBeGreaterThan(12);
    expect(south).toBeGreaterThan(75);
  });

  it('keeps the Frost connector and both turns clear without moving the mapped palms (#2022)', () => {
    const { trees, meta } = table('street-trees') as { trees: number[][]; meta: { species: string[]; sources_enum: string[] } };
    const spur = FERRE_WALKS.find(w => w.points[0]![0] === -5645.6 && w.points[0]![1] === -1086.95)!;
    expect(spur.width).toBeGreaterThanOrEqual(3.4);
    const crossing = spur.points[1]!, junction = spur.points.at(-1)!;
    const distance = (x: number, z: number, walk: typeof spur) =>
      Math.min(...walk.points.slice(1).map((b, i) => segDistance(x, z, ...walk.points[i]!, ...b)));
    const museum = FERRE_WALKS.find(w => w.width === 5.6)!;
    const lawn = FERRE_WALKS.find(w => w.width === 4.6)!;
    expect(distance(...crossing, museum)).toBeLessThan(0.2);
    expect(distance(...junction, lawn)).toBeLessThan(0.2);

    // Both pairs of royal palms straddling the route, including OSM n9408534791.
    for (const [x, z] of [[-5635.73, -1063.39], [-5642.56, -1060.49], [-5638.75, -1070.52], [-5644.65, -1068.28]] as const) {
      const tree = trees.find(t => t[0] === x && t[1] === z)!;
      expect(meta.sources_enum[tree[7]!]).toBe('mapped');
      expect(meta.species[tree[3]!]).toBe('royal');
      expect(distance(x, z, spur) - spur.width / 2).toBeGreaterThan(1);
    }
    for (const t of trees) {
      const x = t[0]!, z = t[1]!;
      if (distance(x, z, spur) > 8) continue;
      for (const walk of [spur, museum, lawn]) {
        expect(distance(x, z, walk) - walk.width / 2, 'trunk at ' + [x, z]).toBeGreaterThan(MIAMI_TRUNK_RADIUS);
      }
    }
  });

  it('lights the bay and both park approaches with standard warm park lanterns', () => {
    const { lamps, meta } = table('street-lights') as { lamps: number[][]; meta: { types: string[]; tints: string[] } };
    const posts = lamps.filter(l => meta.types[l[3]!] === 'park-lantern' && meta.tints[l[4]!] === 'warm');
    for (const [x, z] of [...FERRE_RAIL, ...FERRE_WALKS.flatMap(w => w.points)]) {
      const dist = Math.min(...posts.map(l => Math.hypot(l[0]! - x, l[1]! - z)));
      expect(dist, 'lantern near ' + [x, z]).toBeLessThan(38);
    }
  });

  it('follows the shipped LiDAR continuously across the event lawn and down to the bay', () => {
    const dir = join(MIAMI_DATA_DIR, 'ground');
    const bin = readFileSync(join(dir, 'ground.bin'));
    const { meta, tiles } = JSON.parse(readFileSync(join(dir, 'ground.json'), 'utf8')) as { meta: GroundPackMeta; tiles: GroundPackTile[] };
    const field = makeGroundField(meta.stepM, new Map(tiles.map(t => [
      groundPackTileKey(t), decodeGroundTile(inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), meta),
    ])));
    const ground = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      return miamiGroundY(p.x, p.z, field);
    };
    let step = 0;
    for (let x = -5600; x < -5400; x += 0.25) {
      for (const z of [-1042, -1021, -1002]) step = Math.max(step, Math.abs(ground(x + 0.25, z) - ground(x, z)));
    }
    expect(step).toBeLessThan(0.3);
    expect(ground(-5521, -1021)).toBeGreaterThan(ground(-5368, -1055));
    // The 4.7 m LiDAR control is on the terrace-side grass. The event
    // lawn is lower, and the eastern waterfront is lower still.
    for (const [x, z, h] of [[-5484, -1135, 4.70], [-5521, -1021, 2.94], [-5368, -1055, 1.59]] as const) {
      expect(ground(x, z)).toBeCloseTo(navd88ToGameY(h), 1);
    }
  });
});
