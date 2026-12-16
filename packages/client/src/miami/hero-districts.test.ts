import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { HERO_DISTRICTS, type HeroDistrict, type HeroEntry } from '@game/shared/miami-hero-records';
import { MIAMI_SPOTS } from '../../../shared/src/world/miami/map-points';
import { MIAMI_TILE, tileKey, tileOf } from '../../../shared/src/world/miami/grid';
import { BuildPause } from './build-pause';
import { HeroDistricts } from './hero-districts';

const ctx = { tier: 'low', bloom: false, kit: { material: () => new THREE.MeshStandardNodeMaterial(), night: uniform(0) } } as const;
const ocean = MIAMI_SPOTS.oceanDrive;
const brickell = MIAMI_SPOTS.brickell;

// Move packet data by whole tiles, retaining each owner's relative location and all local dimensions.
function copy(entry: HeroEntry, east: number, south: number): HeroEntry {
  const { record, footprint } = structuredClone(entry);
  const { tx, tz } = tileOf(entry.tile);
  record.buildingId += '-' + east + '-' + south;
  footprint.id = record.buildingId;
  const dx = east * MIAMI_TILE;
  const dz = south * MIAMI_TILE;
  function shift(points: [number, number][]) {
    for (const p of points) {
      p[0] += dx;
      p[1] += dz;
    }
  }
  shift(footprint.outline);
  for (const v of record.volumes ?? []) if (v.outline) shift(v.outline);
  for (const site of record.site ?? []) {
    if ('outline' in site) shift(site.outline);
    else if ('points' in site) shift(site.points);
    else {
      site.x += dx;
      site.z += dz;
    }
  }
  return { record, footprint, tile: tileKey(tx + east, tz + south) };
}

function district(id: string, rows: HeroEntry[]): HeroDistrict {
  return { id, tiles: [...new Set(rows.map((row) => row.tile))], load: vi.fn(async () => rows) };
}

describe('Miami hero districts', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('culls the 40-hotel fixture at Brickell and batches only visible tiles on Ocean Drive', async () => {
    // Vitest reuses workers. Supply a canvas here so the real atlas bake
    // runs whether or not another UI fixture installed a partial document.
    const fillText = vi.fn();
    const noop = () => {};
    const context = {
      save: noop, restore: noop, setTransform: noop, beginPath: noop, rect: noop, clip: noop,
      fillRect: noop, strokeText: noop, fillText, putImageData: noop,
      measureText: (text: string) => ({ width: text.length * 50 }),
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    };
    const getContext = vi.fn((kind: string) => kind === '2d' ? context : null);
    vi.stubGlobal('document', { createElement: (tag: string) => {
      expect(tag).toBe('canvas');
      return { width: 0, height: 0, getContext };
    } });
    const originals = (await HERO_DISTRICTS.find((d) => d.id === 'south-beach')!.load()).slice(0, 4);
    const south = district('beach', [0, -1, -2, -3, -4].flatMap((dz) => originals.map((row) => copy(row, 0, dz))));
    const north = district('north', [-6, -7, -8, -9, -10].flatMap((dz) => originals.map((row) => copy(row, -2, dz))));
    expect((await south.load()).length + (await north.load()).length).toBe(40);
    vi.mocked(south.load).mockClear();
    vi.mocked(north.load).mockClear();
    const view = new HeroDistricts(ctx, [north, south]);
    view.update(brickell.x, brickell.z);
    await view.ready;
    expect(view.drawCalls).toBe(0);
    expect(south.load).not.toHaveBeenCalled();
    view.update(ocean.x, ocean.z);
    await view.ready;
    view.update(ocean.x, ocean.z);
    expect(south.load).toHaveBeenCalledOnce();
    expect(north.load).not.toHaveBeenCalled();
    expect(view.problems).toEqual([]);
    expect(view.heroes).toBe(20);
    expect(getContext).toHaveBeenCalledExactlyOnceWith('2d');
    expect(fillText).toHaveBeenCalled();
    const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 500);
    cam.position.set(ocean.x, 1.7, ocean.z);
    cam.lookAt(ocean.x + 23, 1.7, ocean.z - 165);
    cam.updateMatrixWorld();
    view.group.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const tiles = new Set<number>();
    const draws = new Set<string>();
    const detailed = new Set<number>();
    const base = new Set<number>();
    const materials = new Map<string, THREE.Material | THREE.Material[]>();
    let visible = 0;
    view.group.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const key = o.userData.miamiTile as number;
      expect(o.frustumCulled).toBe(true);
      expect(o.geometry.boundingSphere!.radius).toBeLessThan(MIAMI_TILE);
      if (materials.has(o.name)) expect(o.material).toBe(materials.get(o.name));
      else materials.set(o.name, o.material);
      if (o.geometry.drawRange.count < o.geometry.index!.count) base.add(key);
      else if (o.name === 'miami-heroes:metal') detailed.add(key);
      if (!frustum.intersectsObject(o)) return;
      tiles.add(key);
      draws.add(key + '/' + o.name);
      visible++;
    });
    expect(base.size).toBeGreaterThan(0);
    expect(detailed.size).toBeGreaterThan(0);
    expect(visible).toBeGreaterThan(0);
    expect(visible).toBeLessThan(view.drawCalls);
    expect(visible).toBe(draws.size);
    expect(visible).toBeLessThanOrEqual(8 * tiles.size);
    console.info('40 heroes, Low, Brickell 0 draws, Ocean Drive', visible, 'draws across', tiles.size, 'visible tiles of', south.tiles.length);
    view.update(brickell.x, brickell.z);
    expect(view.group.children).toHaveLength(0);
    view.dispose();
  });

  it('trims either end of the Ocean Drive tile on Low while keeping every base triangle in one draw', async () => {
    vi.stubGlobal('document', undefined);
    const rows = (await HERO_DISTRICTS.find(d => d.id === 'south-beach')!.load())
      .filter(e => e.record.key === 'mangos' || e.record.key === 'congress');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.tile).toBe(rows[1]!.tile);
    const view = new HeroDistricts(ctx, [district('beach', rows)]);
    const move = (z: number) => {
      const p = miamiToWorld(90, z);
      view.update(p.x, p.z);
    };
    move(-622);
    await view.ready;
    expect(view.problems).toEqual([]);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    expect(new Set(meshes.map(m => m.name)).size).toBe(meshes.length);
    const ranges = (z: number) => {
      move(z);
      return meshes.map(({ geometry }) => {
        const { start, count } = geometry.drawRange;
        return [start, start + count] as const;
      });
    };
    const far = ranges(-330);
    const north = ranges(-760);
    const south = ranges(-500);
    const both = ranges(-622);
    expect(north).not.toEqual(far);
    expect(south).not.toEqual(far);
    for (const [i, mesh] of meshes.entries()) {
      const all = mesh.geometry.index!.count;
      expect(both[i]).toEqual([0, all]);
      expect(north[i]).toEqual([0, far[i]![1]]);
      expect(south[i]).toEqual([far[i]![0], all]);
    }
    expect(ranges(-330)).toEqual(far);
    view.dispose();
  });

  it('discards a delayed import even after re-entry and never attaches after disposal', async () => {
    const source = HERO_DISTRICTS.find((d) => d.id === 'south-beach')!;
    const releases: ((rows: readonly HeroEntry[]) => void)[] = [];
    const tracked: Promise<void>[] = [];
    const view = new HeroDistricts(ctx, [{ ...source, load: () => new Promise((done) => releases.push(done)) }], (work) => tracked.push(work));
    view.update(brickell.x, brickell.z);
    expect(tracked).toHaveLength(0);
    view.update(ocean.x, ocean.z);
    view.update(ocean.x, ocean.z);
    expect(tracked).toHaveLength(1);
    const first = tracked[0]!;
    view.update(brickell.x, brickell.z);
    view.update(ocean.x, ocean.z);
    expect(tracked).toHaveLength(2);
    const second = tracked[1]!;
    const rows = await source.load();
    releases[0]!(rows);
    await first;
    expect(view.group.children).toHaveLength(0);
    view.dispose();
    releases[1]!(rows);
    await second;
    view.update(ocean.x, ocean.z);
    expect(releases).toHaveLength(2);
    expect(view.group.children).toHaveLength(0);
  });
  // Regression (#1864): Ocean Drive went from 8 facades to 57 and Miami's perf views never finished building. The build
  // paused on timers alone, and software-rendered frames let a timer through only every few frames.
  describe('a strip of facades where timers are starved', () => {
    const turn = () => new Promise<void>((done) => setImmediate(done));
    const source = HERO_DISTRICTS.find((d) => d.id === 'south-beach')!;

    it('builds on the frames alone', async () => {
      vi.stubGlobal('document', undefined);
      const rows = await source.load();
      expect(rows.length).toBeGreaterThan(50);
      const pauses = new BuildPause(() => {});
      const view = new HeroDistricts(ctx, [source], undefined, pauses);
      let frames = 0;
      let paused = 0;
      do {
        view.update(ocean.x, ocean.z);
        await turn();
        paused += pauses.paused;
      } while (view.building && ++frames < 5000);
      expect(view.building).toBe(false);
      expect(paused, 'the build paused between slices').toBeGreaterThan(0);
      expect(view.problems).toEqual([]);
      expect(view.heroes).toBe(rows.length);
      view.dispose();
    });

    it('builds whole when asked to, with no frame or timer turn, then pauses again', async () => {
      vi.stubGlobal('document', undefined);
      const rows = await source.load();
      const pauses = new BuildPause(() => {});
      const view = new HeroDistricts(ctx, [source], undefined, pauses);
      view.update(ocean.x, ocean.z);
      await turn();
      expect(view.building).toBe(true);
      expect(pauses.paused, 'paused after its first slice').toBe(1);
      view.buildAll();
      await view.ready;
      expect(view.building).toBe(false);
      expect(view.heroes).toBe(rows.length);
      void pauses.wait();
      expect(pauses.paused, 'the next build pauses again').toBe(1);
      view.dispose();
    });
  });
});
