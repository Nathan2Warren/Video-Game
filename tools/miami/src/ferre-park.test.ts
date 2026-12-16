import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { miamiToWorld, navd88ToGameY } from '../../../packages/shared/src/world/miami/frame';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { makeGroundField } from '../../../packages/shared/src/world/miami/ground-mesh';
import { decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from '../../../packages/shared/src/world/miami/ground-pack';
import { FERRE_WALKS, FERRE_RAIL, ferreLawn, ferrePalm } from '../../../packages/shared/src/world/miami/ferre-park';
import { MIAMI_DATA_DIR } from './data';

const table = (name: string) => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name + '.json'), 'utf8'));

describe('Ferré Park placements (#1475)', () => {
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
