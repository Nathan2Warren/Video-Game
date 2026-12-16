import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../../packages/shared/src/physics';
import { CITY_WITH_BASE } from '../../../packages/shared/src/world/military';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { blockoutTileMesh } from '../../../packages/shared/src/world/miami/blockout-physics';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { miamiBaseY, miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { makeGroundField } from '../../../packages/shared/src/world/miami/ground-mesh';
import { decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from '../../../packages/shared/src/world/miami/ground-pack';
import { frostPrisms, pammPrisms, MUSEUM_PARK_BUILDING } from '../../../packages/shared/src/world/miami/museum-park';
import { MIAMI_DATA_DIR } from './data';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(MUSEUM_PARK_BUILDING);

describe('Frost Science (#1475)', () => {
  it('keeps the stair mesh on the first Frost prism after the shared deck', () => {
    const first = d.buildingPrism[b + 1]! - pammPrisms().length - frostPrisms().length;
    expect(first).toBe(d.buildingPrism[b]! + 1);
    expect(frostPrisms()[0]!.role).toBe('frost-plinth');
  });

  it('walks from the lawn to the roof through all open-air levels on the shipped terrain and collision mesh', async () => {
    await initPhysics();
    const dir = join(MIAMI_DATA_DIR, 'ground');
    const bin = readFileSync(join(dir, 'ground.bin'));
    const { meta, tiles } = JSON.parse(readFileSync(join(dir, 'ground.json'), 'utf8')) as { meta: GroundPackMeta; tiles: GroundPackTile[] };
    const field = makeGroundField(meta.stepM, new Map(tiles.map(t => [
      groundPackTileKey(t), decodeGroundTile(inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), meta),
    ])));
    const base = miamiBaseY(d, b, field);
    const world = new PhysicsWorld({ ...CITY_WITH_BASE, lands: CITY_WITH_BASE.lands.map(l => l.zone ? { ...l, groundField: field } : l) });
    try {
      world.openZone('miami');
      const tile = d.buildingTile[b]!;
      world.addZoneMesh('miami', blockoutTileMesh(d, tile, [b], undefined, field));
      const start = miamiToWorld(-5645.7, -1085);
      let p = { ...start, y: miamiGroundY(start.x, start.z, field) };
      world.addCharacter(1, p.x, p.y, p.z);
      const walk = (x: number, z: number, y: number) => {
        const end = miamiToWorld(x, z);
        for (let i = 0; i < 380; i++) {
          const dx = end.x - p.x, dz = end.z - p.z, n = Math.hypot(dx, dz);
          if (n < 0.09) break;
          p = world.moveCharacter(1, dx * 0.14 / n, dz * 0.14 / n);
        }
        expect(Math.hypot(end.x - p.x, end.z - p.z), 'walk to ' + [x, z, y] + ' reached ' + [p.x - start.x, p.z - start.z, p.y - base]).toBeLessThan(0.1);
        expect(Math.abs(p.y - base - y), 'elevation at ' + [x, z, p.y - base]).toBeLessThan(0.09);
      };
      walk(-5644.7, -1094, 4.05);
      walk(-5648.4, -1100, 4.05);
      walk(-5648.4, -1127.3, 10.9);
      walk(-5641.6, -1127.3, 10.9);
      walk(-5641.6, -1122, 10.9);
      walk(-5617, -1129.5, 10.9);
      walk(-5641.6, -1122, 10.9);
      walk(-5641.6, -1127.3, 10.9);
      walk(-5646.2, -1127.3, 10.9);
      walk(-5646.2, -1113.5, 16.8);
      walk(-5635, -1113.5, 16.8);
      walk(-5643.8, -1113.5, 16.8);
      walk(-5643.8, -1130.3, 24.15);
      walk(-5639, -1130.3, 24.15);
      walk(-5639, -1114, 24.15);
    } finally {
      world.dispose();
    }
  });
});
