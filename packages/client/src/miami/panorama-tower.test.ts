import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import type { TowerEntry } from '@game/shared/miami-towers';
import { packUse, TowerUse } from '../skyline-towers';
import { PodiumBuilder } from './podium-kit';
import { poolStamps } from './podium-view';
import { DetailKind, ShaftBuilder, ShaftDetailBuilder, ShaftStyle } from './shaft-kit';

const { towers } = JSON.parse(readFileSync(new URL('../../../../assets/miami/tower-table.json', import.meta.url), 'utf8')) as { towers: TowerEntry[] };
const tower = towers.find(t => t.key === 'panorama-tower')!;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = d.ids.indexOf(tower.id);

it.each(['low', 'medium'])('fits Pandorama’s balcony stack and screen below the surveyed roof on %s (#1283)', tier => {
  const coarse = tier === 'low', base = 1.25;
  const podium = new PodiumBuilder({ ...poolStamps(), coarse, atlas: { sign: () => ({ uv: [0, 0, 1, 1], aspect: 3 }) } });
  const skin = new ShaftBuilder();
  const detail = new ShaftDetailBuilder({ coarse });
  const lobby = podium.add(d, b, tower, base);
  const { shafts } = skin.add(d, b, tower, base);
  const plates = detail.add(d, b, tower, base);
  const shaft = tower.shafts![0]!;
  expect(tower).toMatchObject({
    id: 'bk-w676817045', night: 'windows', crown: { profile: { kind: 'flat' } },
    podium: { kind: 'parking', screen: 'louvres', use: 'mixed-use lobby' },
  });
  expect(lobby.lobbyGlass.some(g => g.role === 'L')).toBe(true);
  expect(lobby.tierTops).toEqual([shaft.fromM]);
  expect(Math.abs(shaft.fromM - 58.66)).toBeLessThan(0.5);
  expect(shaft).toMatchObject({
    skin: 'ribbon', rail: 'glass', use: 'residential', floors: 81 - 18,
    colours: { frame: '#efece1', glass: '#a3bdc5', spandrel: '#efece1' },
  });
  expect(shaft.fromM + shaft.floorM * shaft.floors).toBeCloseTo(252, 2);
  expect(shaft.faces).toEqual(['FFPFPFFFP']);
  expect(plates.slabs).toBe(63 * 6);
  expect(shafts[0]!.night).toBeCloseTo(packUse(TowerUse.Residential, 1 / 3));
  const main = skin.finish()!;
  // Solid, louvred interior of the mechanical well, with no beacon.
  expect(main.look2.some((v, i) => i % 4 === 1 && v === 1 && main.look[i - 1] === ShaftStyle.Solid)).toBe(true);
  expect(main.look2.some((v, i) => i % 4 === 1 && v === 2)).toBe(false);
  const balconies = detail.finish()!;
  const levels = new Set<number>();
  for (let i = 0; i < balconies.position.length / 3; i++) {
    if (balconies.uv[4 * i] === DetailKind.Slab) levels.add(balconies.position[3 * i + 1]! - base + shaft.bandM);
  }
  expect(levels.size).toBe(63);
  [...levels].sort((a, b) => a - b).forEach((y, i) => expect(y).toBeCloseTo(shaft.fromM + i * shaft.floorM, 3));
  const parts = [...podium.finish().values(), main, balconies];
  let highest = -Infinity;
  for (const part of parts) {
    expect(part.runs.get(b)).toEqual([0, part.index.length]);
    for (let i = 1; i < part.position.length; i += 3) highest = Math.max(highest, part.position[i]! - base);
  }
  expect(highest).toBeGreaterThanOrEqual(251.54);
  expect(highest).toBeLessThanOrEqual(252.04);
  const triangles = parts.reduce((sum, p) => sum + p.index.length / 3, 0);
  expect(parts.length).toBeLessThanOrEqual(12);
  expect(triangles).toBeLessThanOrEqual(coarse ? 60_000 : 150_000);
  console.info('Pandorama', { tier, draws: parts.length, triangles, highest, slabs: plates.slabs });
});
