import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import type { TowerEntry } from '@game/shared/miami-towers';
import { packUse, TowerUse } from '../skyline-towers';
import { PodiumBuilder, WallStyle } from './podium-kit';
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

it('keeps both blue end screens at bay distance and the two ledges and blades up close (#1283)', () => {
  const skin = new ShaftBuilder();
  const detail = new ShaftDetailBuilder();
  skin.add(d, b, tower, 0);
  detail.add(d, b, tower, 0);
  const main = skin.finish()!, near = detail.finish()!;
  // Preserve the previous permanent triangle count and the two grilles in the well.
  expect(main.index.length / 3).toBeLessThanOrEqual(68);
  expect(main.look2.some((v, i) => i % 4 === 0 && v < 0 && main.look[i] === ShaftStyle.Roof)).toBe(true);
  const { roofM, floorM } = tower.shafts![0]!;
  const z = main.position.filter((_, i) => i % 3 === 2);
  const centre = (Math.min(...z) + Math.max(...z)) / 2;
  const ends = new Set<number>();
  for (let i = 0; i < main.position.length / 3; i++) {
    if (main.look[i * 4] !== ShaftStyle.LitTrim) continue;
    const y = main.position[i * 3 + 1]!, offset = main.position[i * 3 + 2]! - centre;
    expect(Math.abs(offset)).toBeGreaterThan(12);
    expect(y).toBeGreaterThan(roofM - 4 * floorM);
    const [r, g, blue] = main.color.slice(i * 3, i * 3 + 3);
    expect(blue!).toBeGreaterThan(5 * Math.max(r!, g!));
    if (y === roofM && blue! > 0.5) ends.add(Math.sign(offset));
  }
  expect(ends).toEqual(new Set([-1, 1]));
  const ledges = new Set<number>();
  let blades = 0;
  for (let i = 0; i < near.position.length / 3; i += 4) {
    if (near.uv[4 * i] !== -DetailKind.Fin) continue;
    // Values over one can clip the daytime finish on shaded blades.
    expect(Math.max(...near.paint.slice(4 * i, 4 * i + 3))).toBeLessThanOrEqual(1);
    if (near.paint[4 * i + 1]! < 0.75) continue;
    const span = near.position[3 * i + 1]! - near.position[3 * (i + 2) + 1]!;
    if (Math.abs(span) > 2 * floorM) blades++;
    else ledges.add(Math.round(roofM - near.position[3 * (i + 2) + 1]!));
  }
  expect(blades).toBeGreaterThan(30);
  expect(ledges).toEqual(new Set([0, Math.round(floorM)]));
});

it('raises the night exposure only on the apartments, balcony fronts and terrace (#1283)', () => {
  for (const target of [true, false]) {
    // Use the same outline for a normal residential block. The trim, colour
    // and number of storeys must not opt a neighbouring building in.
    const entry = target ? tower : { ...tower, key: 'ordinary', id: 'bk-other' };
    const skin = new ShaftBuilder();
    const detail = new ShaftDetailBuilder();
    const podium = new PodiumBuilder();
    skin.add(d, b, entry, 0);
    detail.add(d, b, entry, 0);
    podium.add(d, b, entry, 0);
    const { look, look3 } = skin.finish()!;
    let walls = 0;
    for (let i = 0; i < look.length; i += 4) {
      const apartment = look[i] === ShaftStyle.Ribbon;
      expect(look3[i + 3]! < 0).toBe(target && apartment);
      if (apartment) walls++;
    }
    expect(walls).toBeGreaterThan(0);
    const { uv, paint } = detail.finish()!;
    // Slab and projected glass share the brighter room. The roof keeps
    // its own signed fin code, independent of the room adjustment.
    let rails = 0, unexpected = 0;
    for (let i = 0; i < paint.length; i += 4) {
      const projected = Math.abs(uv[i]!) >= 4;
      if (projected) rails++;
      const balcony = projected || uv[i] === DetailKind.Slab;
      if ((paint[i + 1]! < 0) !== (target && balcony)) unexpected++;
    }
    expect(rails).toBeGreaterThan(0);
    expect(unexpected).toBe(0);
    const wall = podium.finish().get('wall')!;
    const deck = entry.shafts![0]!.fromM;
    const lit = wall.look.some((style, i) => i % 4 === 0 && style === WallStyle.Soffit &&
      wall.look[i + 2] === 3 && Math.abs(wall.position[3 * i / 4 + 1]! - deck) < 0.01);
    expect(lit).toBe(target);
  }
});
