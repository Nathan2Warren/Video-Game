import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { HERO_DISTRICTS } from '@game/shared/miami-hero-records';
import { heroColliders, placeFacade, placeFootprint, shippedHeroParts } from '@game/shared/miami-heroes';
import { pointInRing, type TowerEntry } from '@game/shared/miami-towers';
import { DecoBuilder } from './deco-kit';
import type { District } from './district';
import { ICON_DECK } from './icon-brickell-deck';
import { iconSkin } from './icon-brickell';
import { GlassStyle, PodiumBuilder } from './podium-kit';
import { poolStamps } from './podium-view';
import { ShaftBuilder, ShaftDetailBuilder, ShaftStyle } from './shaft-kit';
import { fiscalCenter } from './southeast-financial';

const towers = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] }).towers;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

it.each(['low', 'medium'])('draws the window-only trio and continuous pool landscape in budget on %s', async tier => {
  const heroes = (await HERO_DISTRICTS.find(h => h.id === 'brickell')!.load()).filter(e => e.record.key.startsWith('icon-brickell-'));
  expect(heroes).toHaveLength(5);
  const coarse = tier === 'low';
  const deck = new PodiumBuilder({ coarse, ...poolStamps() });
  const entry = towers.find(t => t.id === ICON_DECK)!;
  const b = d.ids.indexOf(entry.id);
  const ring = prismRings(d, d.buildingPrism[b]!)[0]!;
  expect(entry.podium.tiers[0]).toMatchObject({ y1: 43.6, roof: 'pool' });
  expect(entry.podium.canopies[0]).toMatchObject({ text: '485' });
  deck.add(d, b, entry, 0);
  const deckParts = deck.finish();
  const glass = deckParts.get('glass')!;
  const water = [];
  for (let i = 0; i < glass.look.length / 4; i++) {
    if (glass.look[4 * i] !== GlassStyle.Water) continue;
    const x = glass.position[3 * i]!, z = glass.position[3 * i + 2]!;
    expect(pointInRing(ring, x, z)).toBe(true);
    water.push(x);
  }
  expect(Math.max(...water) - Math.min(...water)).toBeGreaterThan(85);
  expect(deckParts.get('detail')!.index.length).toBeGreaterThan(0);
  const upper = new DecoBuilder();
  let total = 0;
  for (const hero of heroes) {
    const r = placeFacade(hero.record), fp = placeFootprint(hero.footprint);
    expect(towers.some(t => t.id === fp.id)).toBe(false);
    const parts = shippedHeroParts().filter(p => p.heroId === fp.id);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every(p => p.tile === hero.tile)).toBe(true);
    if (r.floors < 50) {
      upper.add(r, fp.outline);
      continue;
    }
    const lobby = new DecoBuilder();
    lobby.add(r, fp.outline);
    const buffers = [...lobby.finish().values()];
    const skin = new ShaftBuilder();
    const detail = new ShaftDetailBuilder({ coarse });
    const { stats, slabs } = iconSkin(hero, 0, skin, detail);
    expect(slabs).toBeGreaterThan(70);
    expect(stats).toMatchObject({ skin: 'ribbon', use: r.floors === 50 ? 'hotel' : 'residential' });
    expect(stats.floors.count + 1).toBe(r.floors);
    expect(stats.night).toBeGreaterThan(0);
    expect(stats.walls.some(w => w.style === ShaftStyle.LitTrim)).toBe(false);
    const mesh = [...buffers, skin.finish()!, detail.finish()!];
    const highest = Math.max(...mesh.map(g => g.position.reduce((top, y, i) => i % 3 === 1 ? Math.max(top, y) : top, 0)));
    expect(highest).toBeCloseTo(Math.max(...heroColliders(r, fp).map(s => s.y1)), 3);
    const triangles = mesh.reduce((n, g) => n + g.index.length / 3, 0);
    expect(triangles).toBeLessThanOrEqual(coarse ? 60_000 : 150_000);
    expect(buffers.length + 2).toBeLessThanOrEqual(8);
    console.info(tier, r.key, { triangles, draws: buffers.length + 2, slabs });
    total += buffers.length + 2;
  }
  const deckDraws = deckParts.size + upper.finish().size;
  const deckTriangles = [...deckParts.values()].reduce((n, g) => n + g.index.length / 3, 0);
  console.info(tier, { deckDraws, deckTriangles });
  expect(deckDraws).toBeLessThanOrEqual(8);
  expect(total + deckDraws).toBeLessThanOrEqual(32);
});

it('merges the three finishes on one tile and releases and restores both batches', async () => {
  const deco = { tier: 'low', bloom: false, kit: { material: () => new THREE.MeshStandardNodeMaterial(), night: uniform(0) } };
  const district = { group: new THREE.Group(), options: { kit: { deco }, field: null }, track: vi.fn() } as unknown as District;
  fiscalCenter(district);
  const view = district.heroes!;
  const here = miamiToWorld(-5690, 670);
  const visit = async () => {
    view.update(here.x, here.z);
    view.buildAll();
    await view.ready;
    view.update(here.x, here.z);
    expect(view.problems).toEqual([]);
    return ['ribbons', 'balconies'].map(name => {
      const meshes = view.group.getObjectsByProperty('name', 'icon-brickell:' + name);
      expect(meshes).toHaveLength(1);
      const mesh = meshes[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      expect(Object.keys(mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
      return mesh;
    });
  };
  const first = await visit();
  const dispose = first.flatMap(m => [vi.spyOn(m.geometry, 'dispose'), vi.spyOn(m.material, 'dispose')]);
  view.update(here.x + 4000, here.z);
  for (const spy of dispose) expect(spy).toHaveBeenCalledOnce();
  const second = await visit();
  expect(second[0]!.geometry).not.toBe(first[0]!.geometry);
  view.dispose();
  expect(district.group.children).toHaveLength(0);
});
