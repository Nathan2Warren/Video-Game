import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiBaseY, MIAMI_GROUND_FIELD, miamiToWorld } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { shaftStarts, type TowerEntry } from '@game/shared/miami-towers';
import { MiamiBlockoutView } from './miami-blockout-view';
import { PodiumView, type PodiumContext } from './podium-view';
import { ShaftBuilder, ShaftDetailBuilder } from './shaft-kit';
import { DETAIL_RANGE } from './shaft-view';

/** The towers as they ship: the tower tables' source (tests may read it; game code reads the built tables by id). */
const MIAMI_TOWERS = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] }).towers;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const index = new Map(d.ids.map((id, b) => [id, b]));
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });
const ctx = (tier: PodiumContext['tier'] = 'low'): PodiumContext => ({ kit: { material: () => new THREE.MeshStandardNodeMaterial(), night: uniform(0) }, tier });
const entryOf = (key: string) => MIAMI_TOWERS.find((e) => e.key === key)!;
const brickell = miamiToWorld(-5900, 1000);
const panoramaAt = miamiToWorld(-5858, 1315);

/** The blockout and the tower kit wired as MiamiView wires them. */
function wired(tier: PodiumContext['tier'] = 'low', entries: readonly TowerEntry[] = MIAMI_TOWERS) {
  const blockout = new MiamiBlockoutView(d, materials());
  const towers = new PodiumView(d, ctx(tier), MIAMI_GROUND_FIELD, { entries, canvas: false, restale: (tile) => blockout.rebuild(tile) });
  blockout.setTakeover(towers);
  return { blockout, towers, shafts: towers.shafts };
}
const meshes = (g: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh);
  });
  return out;
};

describe("real Miami's tower shafts in the scene (MI8, #1385)", () => {
  it('draws every shaft through the kit: one skin mesh a tile and one detail mesh near, at most eight vertex buffers each (AC6)', () => {
    for (const tier of ['low', 'medium'] as const) {
      const { blockout, towers, shafts } = wired(tier);
      blockout.buildAll();
      towers.buildAll();
      const withShafts = MIAMI_TOWERS.filter((e) => e.shafts);
      expect(shafts.stats.size).toBe(withShafts.length);
      expect(shafts.counts.shafts).toBe(withShafts.reduce((n, e) => n + e.shafts!.length, 0));
      // Balconies and fins everywhere at once (the camera is never within range of all Miami: this is the worst case).
      shafts.range.value = 1e9;
      shafts.update(brickell.x, brickell.z, Infinity);
      const perTile = new Map<number, string[]>();
      for (const m of meshes(shafts.group)) {
        const names = Object.keys(m.geometry.attributes).sort();
        // WebGPU's limit is eight vertex buffers a mesh.
        expect(names.length).toBeLessThanOrEqual(8);
        if (m.name === 'miami-shafts:skin') expect(names).toEqual(['color', 'look', 'look2', 'look3', 'normal', 'position', 'uv']);
        else {
          expect(m.name).toBe('miami-shafts:detail');
          expect(names).toEqual(['normal', 'paint', 'position', 'uv']);
        }
        const tile = (m.userData.tile as number | undefined) ?? -1;
        perTile.set(tile, [...(perTile.get(tile) ?? []), m.name]);
      }
      // A tile's shafts are one skin draw wherever it is drawn (and one detail draw near): far under eight a shaft.
      const skins = meshes(shafts.group).filter((m) => m.name === 'miami-shafts:skin');
      expect(skins.length).toBe(shafts.counts.tiles);
      expect(new Set(skins.map((m) => m.userData.tile)).size).toBe(skins.length);
      expect(meshes(shafts.group).filter((m) => m.name === 'miami-shafts:detail').length).toBe(shafts.counts.detailTiles);
      expect(shafts.counts.detailTiles).toBeLessThanOrEqual(shafts.counts.tiles);
      expect(shafts.counts.draws).toBe(shafts.counts.tiles + shafts.counts.detailTiles);
      // Cross-kit near tier (#1279). Four podium slots (including separately culled
      // furniture), the skin with its crown and one rail/fin pass, merged across the tile.
      for (const m of meshes(towers.group)) {
        const key = m.userData.tile as number;
        expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
        perTile.set(key, [...(perTile.get(key) ?? []), m.name]);
      }
      for (const slots of perTile.values()) {
        expect(new Set(slots).size).toBe(slots.length);
        expect(slots.length).toBeLessThanOrEqual(8);
      }
      // Two materials for every shaft in Miami: glass, frames, slabs, spandrels and lit windows share the skin's.
      expect(new Set(meshes(shafts.group).map((m) => m.material)).size).toBe(2);
      // Night is emissive: nothing here is a light.
      shafts.group.traverse((o) => expect((o as THREE.Light).isLight ?? false).toBe(false));
      // Triangles a shaft, balconies and fins included: under 60k on Low and 150k on Medium (the ticket's allowance).
      let worst = 0;
      for (const e of withShafts) {
        const b = index.get(e.id)!;
        const detail = new ShaftDetailBuilder({ coarse: tier === 'low' }).add(d, b, e, 0).triangles;
        const total = shafts.stats.get(b)!.triangles + detail;
        worst = Math.max(worst, total);
        // Bound even a multi-shaft tower as a whole, so averaging cannot hide an expensive shaft.
        expect(total, e.key ?? e.id).toBeLessThan(tier === 'low' ? 60_000 : 150_000);
      }
      expect(worst).toBeGreaterThan(1000);
      // The skins of every tower in Miami together are a few tens of thousands of triangles.
      expect(shafts.counts.triangles).toBeLessThan(60_000);
      towers.dispose();
      blockout.dispose();
    }
  });

  it('builds balconies and fins only near the camera, and frees them when it leaves', () => {
    const { blockout, towers, shafts } = wired('low');
    blockout.buildAll();
    towers.buildAll();
    expect(shafts.counts.detailTiles).toBe(0);
    // At Panorama's foot: its tile's balconies are built, and no tile's further than the range from its shafts.
    towers.update(panoramaAt.x, panoramaAt.z, Infinity);
    const panorama = index.get(entryOf('panorama-tower').id)!;
    const near = meshes(shafts.detail);
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBe(shafts.counts.detailTiles);
    const mine = near.find((m) => (m.userData.runs as Map<number, unknown> | undefined)?.has(panorama));
    expect(mine).toBeDefined();
    expect(shafts.counts.detailTriangles).toBe(near.reduce((n, m) => n + m.geometry.index!.count / 3, 0));
    for (const m of near) {
      const box = m.geometry.boundingBox!;
      const away = Math.hypot(Math.max(box.min.x - panoramaAt.x, 0, panoramaAt.x - box.max.x), Math.max(box.min.z - panoramaAt.z, 0, panoramaAt.z - box.max.z));
      // (A slab stands up to 2.4 m out of the shaft the range is measured to.)
      expect(away).toBeLessThanOrEqual(DETAIL_RANGE.low + 3);
    }
    // Low's worst case here stays a small share of the 800k frame budget.
    expect(shafts.counts.detailTriangles).toBeLessThan(250_000);
    // Gone from there: every detail mesh is freed (geometry and all), the skins stay.
    const freed = near.map((m) => vi.spyOn(m.geometry, 'dispose'));
    const far = miamiToWorld(0, 0);
    towers.update(far.x, far.z, Infinity);
    for (const f of freed) expect(f).toHaveBeenCalled();
    expect(shafts.counts.detailTiles).toBe(0);
    expect(shafts.counts.detailTriangles).toBe(0);
    expect(meshes(shafts.detail).length).toBe(0);
    expect(shafts.counts.draws).toBe(shafts.counts.tiles);
    towers.dispose();
    blockout.dispose();
  });

  it("frees a tile's shafts with its massing, and everything at dispose", () => {
    const { blockout, towers, shafts } = wired('low');
    blockout.buildAll();
    towers.buildAll();
    towers.update(panoramaAt.x, panoramaAt.z, Infinity);
    const panorama = index.get(entryOf('panorama-tower').id)!;
    const tile = d.buildingTile[panorama]!;
    const mine = meshes(shafts.group).filter((m) => m.userData.tile === tile || (m.userData.runs as Map<number, unknown> | undefined)?.has(panorama));
    expect(mine.map((m) => m.name).sort()).toEqual(['miami-shafts:detail', 'miami-shafts:skin']);
    const gone = mine.map((m) => vi.spyOn(m.geometry, 'dispose'));
    const [tiles, draws] = [shafts.counts.tiles, shafts.counts.draws];
    towers.tileFreed(tile);
    for (const g of gone) expect(g).toHaveBeenCalled();
    for (const m of mine) expect(m.parent).toBeNull();
    expect(shafts.has(panorama)).toBe(false);
    expect(shafts.counts.tiles).toBe(tiles - 1);
    expect(shafts.counts.draws).toBe(draws - 2);
    // The kit no longer answers for it: the massing would draw it whole again.
    expect(towers.prism(panorama, shaftStarts(entryOf('panorama-tower'))[0]![0])).toBeUndefined();
    const rest = meshes(shafts.group).map((m) => vi.spyOn(m.geometry, 'dispose'));
    const mats = [vi.spyOn(shafts.skinMaterial, 'dispose'), vi.spyOn(shafts.detailMaterial, 'dispose')];
    towers.dispose();
    for (const g of [...rest, ...mats]) expect(g).toHaveBeenCalled();
    expect(shafts.counts).toEqual({ shafts: 0, tiles: 0, triangles: 0, draws: 0, detailTiles: 0, detailTriangles: 0 });
    expect(meshes(shafts.group).length).toBe(0);
    expect(shafts.stats.size).toBe(0);
    blockout.dispose();
  });

  it('leaves a tower whose shafts cannot be built to the massing, from its podium roof: never both, never neither', () => {
    const entry = entryOf('panorama-tower');
    const panorama = index.get(entry.id)!;
    const add = ShaftBuilder.prototype.add;
    const spy = vi.spyOn(ShaftBuilder.prototype, 'add').mockImplementation(function (this: ShaftBuilder, dd, b, e, base) {
      if (b === panorama) throw new Error('no skin today');
      return add.call(this, dd, b, e, base);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { blockout, towers, shafts } = wired('low');
      blockout.update(brickell.x, brickell.z, Infinity, 1200);
      while (blockout.pending) blockout.update(brickell.x, brickell.z, Infinity, 1200);
      towers.buildAll();
      expect(warn).toHaveBeenCalled();
      // Its podium is the kit's; its shaft is still the massing's, starting at the podium's roof.
      expect(towers.stats.has(panorama)).toBe(true);
      expect(shafts.has(panorama)).toBe(false);
      const [k, from] = shaftStarts(entry)[0]!;
      expect(towers.prism(panorama, k)).toBe(from);
      expect(towers.prism(panorama, entry.podium.tiers[0]!.prism)).toBeNull();
      expect(blockout.massingTriangles(panorama)).toBeGreaterThan(0);
      const skin = meshes(shafts.group).find((m) => m.name === 'miami-shafts:skin' && m.userData.tile === d.buildingTile[panorama]);
      expect((skin?.userData.runs as Map<number, unknown> | undefined)?.has(panorama) ?? false).toBe(false);
      // Its neighbours in the tile are the kit's as usual.
      const other = MIAMI_TOWERS.find((e) => e.shafts && e.id !== entry.id && d.buildingTile[index.get(e.id)!] === d.buildingTile[panorama]);
      if (other) expect(shafts.has(index.get(other.id)!)).toBe(true);
      towers.dispose();
      blockout.dispose();
    } finally {
      spy.mockRestore();
      warn.mockRestore();
    }
  });

  it('leaves a building cut into chunks out of the skin and the detail, and puts it back', () => {
    const { blockout, towers, shafts } = wired('low');
    blockout.buildAll();
    towers.buildAll();
    towers.update(panoramaAt.x, panoramaAt.z, Infinity);
    const panorama = index.get(entryOf('panorama-tower').id)!;
    const parts = meshes(shafts.group).filter((m) => (m.userData.runs as Map<number, [number, number]> | undefined)?.has(panorama));
    expect(parts.length).toBe(2);
    const drawn = (m: THREE.Mesh) => {
      const [start, count] = (m.userData.runs as Map<number, [number, number]>).get(panorama)!;
      const idx = m.geometry.index!.array;
      let n = 0;
      for (let i = start; i < start + count; i += 3) if (idx[i] !== idx[i + 1] || idx[i] !== idx[i + 2]) n++;
      return n;
    };
    for (const m of parts) expect(drawn(m)).toBeGreaterThan(0);
    towers.cut(panorama, true);
    for (const m of parts) expect(drawn(m)).toBe(0);
    towers.cut(panorama, false);
    for (const m of parts) expect(drawn(m)).toBeGreaterThan(0);
    towers.dispose();
    blockout.dispose();
  });

  it('stands every skin on its podium: a shaft starts where its podium tier ends, on the same base', () => {
    const { blockout, towers, shafts } = wired('low');
    blockout.buildAll();
    towers.buildAll();
    let checked = 0;
    for (const e of MIAMI_TOWERS) {
      if (!e.shafts) continue;
      const b = index.get(e.id)!;
      const base = miamiBaseY(d, b, MIAMI_GROUND_FIELD);
      const skin = meshes(shafts.group).find((m) => m.name === 'miami-shafts:skin' && m.userData.tile === d.buildingTile[b])!;
      const [start, count] = (skin.userData.runs as Map<number, [number, number]>).get(b)!;
      const [pos, idx] = [skin.geometry.getAttribute('position'), skin.geometry.index!];
      let lo = Infinity;
      for (let i = start; i < start + count; i++) lo = Math.min(lo, pos.getY(idx.getX(i)));
      // The lowest wall of its shafts starts at the lowest `from` the record gives, and that is a podium tier's roof
      // (or a raised part's own foot): no gap under it, nothing of it inside the podium.
      const from = Math.min(...shaftStarts(e).map(([, f]) => f));
      expect(lo, e.key ?? e.id).toBeCloseTo(base + from, 2);
      const first = d.buildingPrism[b]!;
      for (const [k, f] of shaftStarts(e)) {
        const onTier = e.podium.tiers.some((t) => Math.abs(t.y1 - f) < 0.011);
        const ownFoot = Math.abs(d.prismBottom[first + k]! - f) < 0.06;
        expect(onTier || ownFoot, `${e.key ?? e.id} prism ${k} from ${f}`).toBe(true);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
    towers.dispose();
    blockout.dispose();
  });
});
