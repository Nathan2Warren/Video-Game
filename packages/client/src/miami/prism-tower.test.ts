import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import type { TowerEntry } from '@game/shared/miami-towers';
import { PodiumBuilder } from './podium-kit';
import { ShaftBuilder, ShaftStyle } from './shaft-kit';
import { PRISM_ID } from './prism-tower';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const table = JSON.parse(readFileSync(new URL('../../../../assets/miami/tower-table.json', import.meta.url), 'utf8'));
const site = (table.towers as TowerEntry[]).filter(e => (e.of ?? e.id) === PRISM_ID);

it.each(['low', 'medium'])('batches Prism Tower, its landing surface and both garages on %s', tier => {
  expect(site.map(e => e.id)).toEqual([PRISM_ID, 'dt-w300232868', 'dt-w300232869']);
  const office = site[0]!;
  expect(office.shafts).toMatchObject([{ type: 'arc-crown', use: 'office', skin: 'curtain', fromM: 28,
    colours: { glass: '#416280', frame: '#c4ccd6', spandrel: '#c4ccd6' } }]);
  const podium = new PodiumBuilder({ coarse: tier === 'low' });
  const skin = new ShaftBuilder();
  const tiles = new Set<number>();
  for (const e of site) {
    const b = d.ids.indexOf(e.id);
    tiles.add(d.buildingTile[b]!);
    const p = podium.add(d, b, e, 0);
    const s = skin.add(d, b, e, 0);
    if (e === office) {
      expect(p.lobbyGlass.length).toBeGreaterThan(0);
      expect(s.shafts[0]!.night * 1.25).toBeLessThan(0.5);
    } else {
      expect(p.tierTops).toContain(20.4);
      expect(s.triangles).toBe(0);
    }
  }
  expect(tiles.size).toBe(1);
  const part = skin.finish()!;
  const pads = new Set<number>();
  let highest = 0;
  for (let i = 0; i < part.position.length / 3; i++) {
    highest = Math.max(highest, part.position[i * 3 + 1]!);
    if (part.look[i * 4] === ShaftStyle.Roof && part.look2[i * 4]! > 1) pads.add(part.position[i * 3 + 1]!);
  }
  expect([...pads]).toEqual([Math.fround(183.8)]);
  expect(highest).toBeCloseTo(183.8, 2);
  const buffers = [...podium.finish().values(), part];
  const triangles = buffers.reduce((total, b) => total + b.index.length / 3, 0);
  expect(triangles).toBeLessThan(tier === 'low' ? 60_000 : 150_000);
  expect(buffers.length).toBeLessThanOrEqual(12);
  console.info('Prism Tower', { tier, triangles, draws: buffers.length, shaft: part.index.length / 3 });
});
