import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { Columns, segDist } from './hero-columns.fixture';
import { heroColliderMesh, heroColliders, placeFacade, placeFootprint } from '@game/shared/miami-heroes';
import { HERO_DISTRICTS } from '@game/shared/miami-hero-records';
import { podiumHash, type TowerEntry } from '@game/shared/miami-towers';
import { activityFor, packUse, TowerUse } from '../skyline-towers';
import { PodiumBuilder, GlassStyle } from './podium-kit';
import { podiumGeometry, poolStamps } from './podium-view';
import { ShaftBuilder, ShaftDetailBuilder, ShaftStyle } from './shaft-kit';
import { shaftSkinGeometry } from './shaft-view';

const table = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] };
const entry = table.towers.find(e => e.key === 'four-seasons')!;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(entry.id);

it.each(['low', 'medium'])('builds the two stepped roofs and furnished hotel on one tile at %s', async tier => {
  const hero = (await HERO_DISTRICTS.find(s => s.id === 'brickell')!.load()).find(e => e.record.key === entry.key)!;
  expect(hero.tile).toBe(d.buildingTile[b]);
  const record = placeFacade(hero.record);
  const solids = heroColliders(record, placeFootprint(hero.footprint));
  const podium = new PodiumBuilder({ coarse: tier === 'low', ...poolStamps(),
    atlas: { sign: () => ({ uv: [0, 0, 1, 1], aspect: 2 }) } });
  const stats = podium.add(d, b, entry, 0);
  const parts = podium.finish();
  expect(stats.tierTops).toEqual([27.6, 56.7, 28.3, 28.6]);
  expect(stats.lobbyGlass.length).toBeGreaterThan(0);
  expect(stats.canopyTops).toHaveLength(1);
  expect(parts.get('glass')!.look.some((x, i) => i % 4 === 0 && x === GlassStyle.Water)).toBe(true);
  const builder = new ShaftBuilder();
  const skin = builder.add(d, b, entry, 0);
  const part = builder.finish()!;
  const positions = [part.position, parts.get('wall')!.position];
  const highest = Math.max(...part.position.filter((_, i) => i % 3 === 1));
  expect(Math.abs(highest - 236.735)).toBeLessThan(0.5);
  expect(highest).toBeLessThan(240.41);
  expect(skin.shafts[0]!.floors.count + record.floors).toBe(64);
  // Compare actual rendered vertices with every solid slab, wing, roof
  // frame and terrace, including the recessed lower deck under the screen.
  for (const s of solids.filter(s => s.kind === 'mass' || s.kind === 'crown')) {
    for (const [x, z] of s.rings[0]!) {
      let gap = Infinity;
      for (const pos of positions) for (let i = 0; i < pos.length; i += 3) {
        if (Math.abs(pos[i + 1]! - s.y1) < 0.5) gap = Math.min(gap, Math.hypot(pos[i]! - x, pos[i + 2]! - z));
      }
      expect(gap, String([x, s.y1, z])).toBeLessThan(0.5);
    }
  }
  // The same half-metre grid as the Deco heroes, here against the tower
  // kit's actual landing surfaces. Ignore trim, furniture and railings.
  const mass = solids.filter(s => s.kind === 'mass' || s.kind === 'crown');
  const mesh = heroColliderMesh(mass, -1, 0, 0);
  const collision = new Columns(mesh.vertices, mesh.indices);
  const decks = parts.get('wall')!;
  for (const terrace of record.towerParts!.filter(t => t.kind === 'mass' && t.y0 > 0)) {
    expect(decks.position.some((y, i) => i % 3 === 1 && y === terrace.y0 &&
      terrace.outline.some(([x, z]) => Math.hypot(decks.position[i - 1]! - x, decks.position[i + 1]! - z) < 0.5))).toBe(true);
  }
  const podiumCaps = new Columns(decks.position, decks.index.filter(i =>
    decks.normal[i * 3 + 1] === 1 && stats.tierTops.some(y => Math.abs(y - decks.position[i * 3 + 1]!) < 0.001)));
  const roofCaps = new Columns(part.position, part.index.filter(i => part.look[i * 4] === ShaftStyle.Roof));
  const rings = mass.map(s => s.rings[0]!);
  const xs = rings.flat().map(p => p[0]), zs = rings.flat().map(p => p[1]);
  let count = 0, maxError = 0;
  for (let x = Math.min(...xs) - 1; x < Math.max(...xs) + 1; x += 0.5)
    for (let z = Math.min(...zs) - 1; z < Math.max(...zs) + 1; z += 0.5) {
      if (rings.some(ring => ring.some((p, i) => segDist(x, z, ...p, ...ring[(i + 1) % ring.length]!) < 0.3))) continue;
      const drawn = Math.max(podiumCaps.top(x, z, 250), roofCaps.top(x, z, 250));
      const solid = collision.top(x, z, 250);
      if (solid) count++;
      maxError = Math.max(maxError, Math.abs(drawn - solid));
    }
  expect(count).toBeGreaterThan(40_000);
  expect(maxError).toBeLessThan(0.3);
  // A curtain wall must not incur a sixth draw when near detail streams in.
  expect(new ShaftDetailBuilder({ coarse: tier === 'low' }).add(d, b, entry, 0).triangles).toBe(0);
  const geometries = [shaftSkinGeometry(part), ...Array.from(parts.values(), podiumGeometry)];
  const triangles = geometries.reduce((n, g) => n + g.index!.count / 3, 0);
  expect(Object.values(stats.triangles).reduce((a, b) => a + b)).toBeLessThan(tier === 'low' ? 7000 : 8000);
  expect(geometries.length).toBeLessThanOrEqual(12);
  expect(triangles).toBeLessThanOrEqual(tier === 'low' ? 60_000 : 150_000);
  for (const g of geometries) {
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
    g.dispose();
  }
});

it('keeps the hotel seed, varies activity by use and never schedules a decorative programme', () => {
  expect(entry.night).toBe('windows');
  const builder = new ShaftBuilder();
  builder.add(d, b, entry, 0);
  const { look, look3 } = builder.finish()!;
  const h = podiumHash('shaft:' + entry.id + ':0');
  const actual = new Set<number>();
  expect(look.filter((x, i) => i % 4 === 0 && x === ShaftStyle.LitTrim)).toHaveLength(4);
  for (let i = 0; i < look.length; i += 4) if (look[i] === ShaftStyle.Curtain) actual.add(look3[i + 1]!);
  expect(actual).toEqual(new Set([TowerUse.Hotel, TowerUse.Residential].map(use =>
    Math.fround(packUse(use, activityFor(use, (h & 65535) / 65536, (h >>> 16) / 65536))))));
});
