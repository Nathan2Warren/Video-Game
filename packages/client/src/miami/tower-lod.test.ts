import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { MIAMI_GROUND_FIELD, miamiBaseY, miamiToWorld } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { checkTowerRecord, type TowerEntry } from '@game/shared/miami-towers';
import { compilePipelinesInBackground } from '../async-pipelines';
import { PROFILES } from '../quality';
import { CrownLight } from './crown-light';
import { MiamiFar } from './miami-far';
import { ShaftBuilder } from './shaft-kit';
import { DETAIL_RANGE } from './shaft-view';
import { TowerLod } from './tower-lod';
import { farTowerPrism, TOWER_FADE } from './tower-massing';
import { staticTowers } from './tower-source';
import { WindowAtlas, LEASES, LIGHT_SCALE, windowMean } from './tower-windows';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const entries = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] }).towers;
const brickell = new Set(['brickell-downtown']);
const ctx = { tier: 'low' as const, kit: { night: uniform(1), material: () => new THREE.MeshStandardNodeMaterial() } };
describe('MI8 production tower tiers (#1424)', () => {
  it('ends physical facades and shader shells at the profile distances', () => {
    expect(DETAIL_RANGE).toEqual({ low: 150, medium: 300, high: 400 });
    expect(Object.values(PROFILES).map((p) => [p.miamiNear, p.miamiFar])).toEqual([[150, 400], [300, 800], [400, 1200]]);
    expect(TOWER_FADE).toBeGreaterThanOrEqual(20);
    const row = { key: 'test', buildingId: 'one', frame: 'packet-local' as const };
    const data = new Map([['one', new Set<string>()]]);
    expect(checkTowerRecord({ ...row, lod: { windowGroupM: 6 } }, data)).toEqual([]);
    expect(checkTowerRecord({ ...row, lod: { windowGroupM: 0 } }, data)).toContainEqual(expect.stringContaining('windowGroupM'));
  });

  it('keeps every kit outline, crown and roof height in the exported proxy surface', () => {
    for (const entry of entries.filter((e) => e.shafts)) {
      const b = d.ids.indexOf(entry.id), base = miamiBaseY(d, b, MIAMI_GROUND_FIELD);
      const kit = new ShaftBuilder();
      kit.add(d, b, entry, base);
      const near = kit.finish()!.position;
      const far = farTowerPrism(d, b, entry, base).skin!.position;
      const height = (p: Float32Array) => p.reduce((max, y, i) => i % 3 === 1 ? Math.max(y, max) : max, -Infinity);
      expect(Math.abs(height(far) - height(near)), entry.id).toBeLessThan(0.5);
      expect(far.every((v, i) => v === near[i])).toBe(true);
    }
  });

  it('preserves the shader mean and lamp tint, including dark offices', () => {
    for (const use of [0.032, 0.52, 1.31, 2.42]) {
      const atlas = new WindowAtlas();
      atlas.add('a', use, 1.5, 0, 0.7, 3.5, 0, new THREE.Color(0x567890), new THREE.Color(0x777777));
      const { night, day } = atlas.finish('test');
      const { tint, brightness } = windowMean(use, 1.5);
      const pixels = night.image.data!;
      for (const [i, channel] of tint.toArray().entries()) {
        let sum = 0;
        for (let j = i; j < pixels.length; j += 4) sum += pixels[j]!;
        const expected = channel * brightness * 0.8;
        expect(Math.abs(pixels[i]! / 255 * LIGHT_SCALE - expected)).toBeLessThan(0.00051);
        expect(Math.abs(sum * 4 / pixels.length / 255 * LIGHT_SCALE - expected)).toBeLessThan(0.001);
      }
      day.dispose();
      night.dispose();
    }
  });

  it('keeps the shaft shader’s lit office floors across the shell transition', () => {
    const atlas = new WindowAtlas();
    atlas.add('office', 0.4, 1.5, 0, 0.7, 3.5, 0, new THREE.Color(0x567890), new THREE.Color(0x777777));
    const { night, day } = atlas.finish('office');
    // shaft-view: packed use 0.4 yields floorSeed 41533. Skip floor zero's reserved mean.
    const lit: number[] = [];
    for (let floor = 1; floor < 16; floor++) {
      const first = floor * LEASES * 4;
      if (night.image.data!.slice(first, first + LEASES * 4).some((n, i) => i % 4 !== 3 && n > 0)) lit.push(floor);
    }
    expect(lit).toEqual([1, 7, 12, 13, 15]);
    day.dispose();
    night.dispose();
  });

  it('bakes once per district load inside sync steps, cuts and restores without rebaking, frees both maps and the batch', async () => {
    const group = new THREE.Group(), replaceTower = vi.fn();
    const load = vi.fn(() => staticTowers(d, entries));
    const refresh = vi.fn();
    // The real background pipeline hook passes a promise list outside its sync guard.
    const renderer = { backend: { isWebGPUBackend: true }, _pipelines: {
      getForRender: (_o: object, promises: unknown[] | null = null) => promises === null,
    } };
    const pipelines = compilePipelinesInBackground(renderer as unknown as THREE.WebGPURenderer);
    const synced = () => renderer._pipelines.getForRender({});
    expect(synced()).toBe(false);
    const lod = new TowerLod(d, MIAMI_GROUND_FIELD, ctx, new CrownLight(), renderer, { group, replaceTower }, load, refresh);
    const build = ShaftBuilder.prototype.add;
    const shells = vi.spyOn(ShaftBuilder.prototype, 'add').mockImplementation(function (this: ShaftBuilder, ...args) {
      if (!synced()) throw new Error('unsynchronised massing');
      return build.apply(this, args);
    });
    const add = WindowAtlas.prototype.add, finish = WindowAtlas.prototype.finish;
    const windows = vi.spyOn(WindowAtlas.prototype, 'add').mockImplementation(function (this: WindowAtlas, ...args) {
      if (!synced()) throw new Error('unsynchronised bake');
      return add.apply(this, args);
    });
    const textures: THREE.Texture[] = [];
    const maps = vi.spyOn(WindowAtlas.prototype, 'finish').mockImplementation(function (this: WindowAtlas, id) {
      if (!synced()) throw new Error('unsynchronised maps');
      const result = finish.call(this, id);
      textures.push(result.day, result.night);
      return result;
    });
    try {
      lod.sync(new Set());
      expect(load).not.toHaveBeenCalled();
      lod.sync(brickell);
      await new Promise((r) => setTimeout(r, 0));
      expect(lod.step(0)).toBe(false);
      expect(group.children).toHaveLength(0);
      expect(lod.step(Infinity)).toBe(true);
      const meshes = group.children as THREE.Mesh[];
      expect(meshes.map((m) => m.name).sort()).toEqual(['miami-tower-massing:brickell', 'miami-tower-massing:downtown']);
      expect(meshes.every((m) => Object.keys(m.geometry.attributes).length <= 8 && m.geometry.groups.length === 0)).toBe(true);
      expect(windows).toHaveBeenCalled();
      expect(shells).toHaveBeenCalled();
      expect(synced()).toBe(false);
      const b = d.ids.indexOf(entries.find((e) => e.key === 'panorama-tower')!.id);
      const mask = meshes.find((m) => m.name.endsWith(':brickell'))!.geometry.getAttribute('activeTower').array;
      lod.show(b, true);
      expect(mask.some((n) => n === 1)).toBe(true);
      lod.cut(b, true);
      expect(mask.some((n) => n === 1)).toBe(false);
      expect(mask.some((n) => n === -1)).toBe(true);
      lod.cut(b, false);
      expect(mask.some((n) => n === 1)).toBe(true);
      lod.sync(brickell);
      lod.step(Infinity);
      expect(load).toHaveBeenCalledTimes(1);
      expect(maps).toHaveBeenCalledTimes(2);
      const freed = [...textures, ...meshes.flatMap((m) => [m.geometry, m.material as THREE.Material])].map((o) => vi.spyOn(o, 'dispose'));
      expect(freed).toHaveLength(8);
      lod.sync(new Set());
      expect(group.children).toHaveLength(0);
      expect(lod.tile(d.buildingTile[b]!).entries).toEqual([]);
      expect(replaceTower).toHaveBeenCalledWith(b, false);
      lod.dispose();
      for (const spy of freed) expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      shells.mockRestore();
      pipelines.dispose();
      windows.mockRestore();
      maps.mockRestore();
      lod.dispose();
    }
  });

  it('loads exact silhouettes at Watson, replaces a proxy built afterwards and restores its indices on leaving', async () => {
    const far = new MiamiFar(d, [], null);
    const entry = entries.find((e) => e.key === 'panorama-tower')!;
    const b = d.ids.indexOf(entry.id);
    const load = vi.fn(() => staticTowers(d, [entry]));
    const lod = new TowerLod(d, null, ctx, new CrownLight(), {}, far, load, vi.fn());
    const beach = miamiToWorld(116.8, -635.9);
    lod.sync(new Set(), beach);
    expect(load).not.toHaveBeenCalled();
    lod.sync(new Set(), miamiToWorld(-4311, -1060));
    await new Promise((r) => setTimeout(r, 0));
    expect(lod.step(Infinity)).toBe(true);
    const batch = far.group.getObjectByName('miami-tower-massing:brickell') as THREE.Mesh;
    batch.geometry.computeBoundingBox();
    const prism = farTowerPrism(d, b, entry, miamiBaseY(d, b, null));
    const top = prism.skin!.position.reduce((h, y, i) => i % 3 === 1 ? Math.max(y, h) : h, -Infinity);
    expect(Math.abs(batch.geometry.boundingBox!.max.y - top)).toBeLessThan(0.5);
    lod.sync(brickell);
    expect(load).toHaveBeenCalledTimes(1);
    far.buildAll();
    const boxes = far.group.children.filter((m) => m !== batch) as THREE.Mesh[];
    const zeroes = () => boxes.reduce((n, mesh) => n + mesh.geometry.index!.array.filter((v) => !v).length, 0);
    const replaced = zeroes();
    lod.sync(new Set(), beach);
    expect(batch.parent).toBeNull();
    expect(zeroes()).toBeLessThan(replaced);
    far.replaceTower(b, true);
    expect(zeroes()).toBe(replaced);
    lod.dispose();
    far.dispose();
  });

  it('ignores late table reads and a compile completing after unload', async () => {
    const group = new THREE.Group(), replaceTower = vi.fn();
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => { resume = resolve; });
    const compile = vi.fn(() => pending);
    const lod = new TowerLod(d, null, { ...ctx, compile }, new CrownLight(), {}, { group, replaceTower },
      () => staticTowers(d, entries.slice(0, 5)), vi.fn());
    lod.sync(brickell);
    lod.sync(new Set());
    await new Promise((r) => setTimeout(r, 0));
    lod.step(Infinity);
    expect(compile).not.toHaveBeenCalled();
    lod.sync(brickell);
    await new Promise((r) => setTimeout(r, 0));
    expect(lod.step(Infinity)).toBe(false);
    expect(compile).toHaveBeenCalledTimes(1);
    lod.dispose();
    resume();
    await pending;
    expect(replaceTower).not.toHaveBeenCalled();
    expect(group.children).toHaveLength(0);
  });
});
