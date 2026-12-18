import { expect, it } from 'vitest';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { blockoutTileMesh } from '../../../packages/shared/src/world/miami/blockout-physics';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { polySource } from '../../../packages/shared/src/world/miami/poly-source';
import { loadBuildings, readLocal, type Pt } from './data';
import { PRISM_TOWER } from './prism-tower';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const site = [PRISM_TOWER, 'dt-w300232868', 'dt-w300232869'].map(id => d.ids.indexOf(id));

it('matches the three footprints and all five surveyed parts, including the shared arc of the lowest step', () => {
  const { items, parts } = loadBuildings();
  const b = site[0]!;
  const first = d.buildingPrism[b]!;
  const match = (p: number, outline: Pt[], roof: number) => {
    const ring = prismRings(d, p)[0]!;
    for (const [x, z] of outline) expect(ring.some(([u, v]) => Math.hypot(x - u, z - v) < 0.1)).toBe(true);
    expect(Math.abs(d.prismTop[p]! - roof)).toBeLessThan(0.5);
  };
  const base = items.find(x => x.id === PRISM_TOWER)!;
  match(first, base.outline, 72.22);
  expect(Math.abs(d.prismTop[first + 1]! - base.roofM)).toBeLessThan(0.5);
  for (const [k, part] of ['pt-w1105085928', 'pt-w1105085929', 'pt-w1105085930', 'pt-w1105085931', 'pt-w1105085932'].entries()) {
    const source = parts.find(x => x.id === part && x.buildingId === base.id)!;
    if (k < 4) match(first + k + 1, source.outline, source.roofM!);
    else {
      // The blockout combines the outermost step with the common foot.
      const edges = [first, first + 4].flatMap(p => prismRings(d, p)[0]!);
      for (const [x, z] of source.outline) expect(edges.some(([u, v]) => Math.hypot(x - u, z - v) < 0.1)).toBe(true);
      expect(d.prismTop[first]).toBeCloseTo(source.roofM!, 1);
    }
  }
  for (const garage of site.slice(1)) {
    const src = items.find(x => x.id === d.ids[garage])!;
    match(d.buildingPrism[garage]!, src.outline, src.roofM);
  }
});

it('keeps both portals and the Knight Center bay clear in the collision mesh and excludes the site from blasts', () => {
  const source = polySource(d, null);
  const way = readLocal<{ items: { osm: string; points: Pt[] }[] }>('rail.json').items.find(r => r.osm === 'w38962072')!;
  const limit = Math.min(...way.points.map(([x, z]) => miamiToWorld(x, z).z)) - 7;
  for (const b of site) {
    expect(source.destructible[b]).toBe(0);
    const m = blockoutTileMesh(d, d.buildingTile[b]!, [b], undefined, null);
    // A separating plane for every triangle. Even the west return
    // must stay north of the path, or above the entire station bay.
    for (let i = 0; i < m.indices.length; i += 3) {
      const a = m.indices.subarray(i, i + 3);
      expect(a.every(k => m.vertices[3 * k + 2]! + m.z < limit) ||
        a.every(k => m.vertices[3 * k + 1]! >= 20)).toBe(true);
    }
  }
});
