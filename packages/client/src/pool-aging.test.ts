import { InstancedMesh, PerspectiveCamera, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { PoolAtlas } from './pool-atlas';
import { WetPools } from './wet-pools';
import { Effects } from './fx';
import { enableContact } from './damage-contacts';
import type { DamageReceiver } from './damage-receiver';
import { Gore, resolveGore, type CastRay } from './gore';
import { poolLifetime, poolPhase, PoolPatch } from './pool-aging';

const road: DamageReceiver = { owner: 'road', generation: 1, material: 'asphalt', localToWorld: null };
const floor: CastRay = (_, y, _z, _dx, dy) => dy === -1 ? { t: y, nx: 0, ny: 1, nz: 0 } : null;
const body = { key: 'n1@1', x: 0, y: 0.01, z: 0 };
const origin = new Vector3();
function setup(tier: 'low' | 'medium' | 'high', setting: string, receiver = road) {
  const policy = resolveGore(tier, '?gore=' + setting);
  const gore = new Gore(policy.profile!, floor, true);
  const transfer = enableContact(gore, policy, () => receiver);
  const mesh = gore.group.children[0] as InstancedMesh;
  return { gore, transfer, mesh, lifetime: poolLifetime(policy) };
}

describe('deposit time and wet coverage', () => {
  it('uploads only changed pool layers and retains pending writes until the renderer consumes them', () => {
    const atlas = new PoolAtlas(40, () => road, 420);
    const wet = new WetPools(() => road, [], 420);
    const mesh = new InstancedMesh(undefined, undefined, 40);
    const frame = (left: number, right: number) => {
      atlas.begin();
      wet.clear();
      for (const [i, age] of [left, right].entries()) {
        atlas.include({ x: i * 3, y: 0, z: 0, nx: 0, ny: 1, nz: 0, size: 1, spin: i }, i, road, 0, age, wet);
      }
      atlas.draw(mesh, 0);
      expect(mesh.count).toBe(2);
    };
    const texture = atlas.texture;
    frame(0, 0);
    expect(texture.image).toMatchObject({ width: 128, height: 128, depth: 40 });
    expect([...texture.layerUpdates]).toEqual([0, 1]);
    texture.clearLayerUpdates();
    const version = texture.version;
    frame(0, 0);
    expect(texture.version).toBe(version);
    expect(texture.layerUpdates.size).toBe(0);
    frame(0, 4);
    expect([...texture.layerUpdates]).toEqual([1]);
    frame(4, 4);
    expect([...texture.layerUpdates]).toEqual([1, 0]);
    atlas.clear();
    expect(texture.layerUpdates.size).toBe(0);
    frame(0, 0);
    expect([...texture.layerUpdates]).toEqual([0, 1]);
    atlas.dispose();
    mesh.dispose();
  });

  it.each([
    ['low', 'full', 20], ['low', 'extreme', 20], ['medium', 'full', 60],
    ['medium', 'extreme', 180], ['high', 'full', 120], ['high', 'extreme', 420],
  ] as const)('scales every boundary on %s %s even under a still body', (tier, setting, seconds) => {
    const { gore, transfer, mesh, lifetime } = setup(tier, setting);
    expect(lifetime).toBe(seconds);
    let previous = 0;
    for (const [tick, stage] of [[0, 'Fresh'], [5, 'Spreading'], [30, 'Darkening'], [120, 'Matte'],
      [300, 'Dry'], [360, 'Fading'], [390, 'Fading'], [420, 'Gone']] as const) {
      const age = tick * seconds / 420;
      gore.update(age - previous, [body]);
      previous = age;
      const phase = poolPhase(age, seconds, road);
      expect(phase.stage).toBe(stage);
      expect(phase.pickup).toBe(tick < 120);
      expect(phase.opacity).toBeCloseTo(tick === 420 ? 0 : tick === 390 ? 0.5 : 1);
      expect(mesh.count).toBe(tick === 420 ? 0 : 1);
      if (tier === 'low') {
        expect(transfer).toBeUndefined();
        expect(gore.coverage).toBeUndefined();
      } else {
        expect(!!transfer!.pools.sample(origin)).toBe(tick < 120);
        expect(gore.coverage!.deposits.map(d => d.stage)).toEqual(tick < 420 ? [stage] : []);
      }
    }
    gore.update(10, [body]);
    expect(gore.marks.pools).toBe(0);
    gore.dispose();
  });

  it('batches Low drops after pools with independent eviction, clocks and reset', () => {
    const { gore, mesh } = setup('low', 'extreme');
    gore.update(0, [body]);
    gore.update(5, [body]);
    let landed = 0;
    gore.onDrop = () => landed++;
    for (let i = 0; i < 70; i++) gore.drop(1, 0.3, 0, 0.04);
    expect(landed).toBe(0);
    expect(gore.resources.skippedDrops).toBe(6);
    gore.update(1, [body]);
    expect(landed).toBe(64);
    expect(gore.marks).toMatchObject({ pools: 1, drops: 16 });
    expect(mesh.count).toBe(17);
    gore.update(14, [body]);
    expect(gore.marks).toMatchObject({ pools: 0, drops: 16 });
    expect(mesh.count).toBe(16);
    gore.reset();
    expect(mesh.count).toBe(0);
    expect(gore.resources.skippedDrops).toBe(0);
    gore.dispose();
  });

  it('absorbs sand in five real seconds and retains the dry patch', () => {
    const sand = { ...road, material: 'sand' as const };
    const { gore, transfer } = setup('medium', 'full', sand);
    gore.update(0, [body]);
    gore.update(4.99, [body]);
    expect(transfer!.pools.sample(origin)).toBeDefined();
    gore.update(0.01, [body]);
    expect(transfer!.pools.count).toBe(0);
    expect(gore.coverage!.deposits[0]).toMatchObject({ wet: 0, opacity: 1 });
    gore.dispose();
  });

  it('keeps the second clock and ID through dry cutoff and expiry of the first', () => {
    const { gore, mesh, transfer } = setup('high', 'extreme');
    const pair = [body, { ...body, key: 'n2@1', infected: true, x: 0.16 }];
    gore.update(0, [body]);
    gore.update(60, pair);
    for (let i = 0; i < 7; i++) gore.update(0, pair);
    gore.update(30, pair);
    const { deposits, joined } = gore.coverage!;
    expect(joined).toBe(1);
    expect(mesh.count).toBe(1);
    expect(deposits.map(p => p.age)).toEqual([90, 30]);
    expect(transfer!.pools.sample(origin)?.id).toBe(deposits[1]!.id);
    gore.update(30, pair);
    expect(transfer!.pools.count).toBe(1);
    gore.update(60, pair);
    expect(transfer!.pools.count).toBe(0);
    gore.update(240, pair);
    expect(gore.coverage!.deposits).toMatchObject([{ id: deposits[1]!.id, age: 360, infected: true }]);
    expect(mesh.count).toBe(1);
    gore.update(60, pair);
    expect(gore.coverage!.deposits).toHaveLength(0);
    expect(mesh.count).toBe(0);
    gore.dispose();
  });

  it('reserves only leftover queries, validates growth and absorbs drops inside the wet edge', () => {
    const { gore, transfer } = setup('medium', 'extreme');
    gore.update(0, [body], undefined, 12);
    gore.update(15, [body], undefined, 12);
    expect(transfer!.pools.sample(new Vector3(0.17, 0, 0))).toBeUndefined();
    for (let i = 0; i < 9; i++) {
      gore.update(0, [body], undefined, 4);
      expect(transfer!.counts.queries).toBeLessThanOrEqual(12);
    }
    expect(gore.coverage!.deposits[0]!.scanned).toBe(true);
    expect(transfer!.pools.sample(new Vector3(0.17, 0, 0))).toBeDefined();
    gore.drop(0, 0.3, 0);
    gore.drop(1, 0.3, 0);
    gore.update(1, [body]);
    expect(gore.marks.drops).toBe(1);
    gore.update(61, [body]);
    expect(gore.marks.drops).toBe(0);
    expect(gore.marks.pools).toBe(1);
    gore.dispose();
  });

  it.each([['human', 10, 7], ['infected', 6, 5]] as const)(
    'removes the %s mist within 250 ms while ballistic particles keep falling', (kind, initial, ballistic) => {
      const fx = new Effects(1, false);
      const camera = new PerspectiveCamera();
      fx.spray(0, 1, 0, 0, 1, 1, kind);
      expect(fx.puffs).toBe(initial);
      fx.update(0.25, camera, 1);
      expect(fx.puffs).toBe(ballistic);
      fx.update(0.5, camera, 1);
      expect(fx.puffs).toBe(0);
      fx.dispose();
    });

  it('routes submerged impacts to the water layer without ground or secondary marks', () => {
    const { gore, transfer } = setup('high', 'extreme');
    gore.waterImpact = (_x, y) => y <= 0;
    expect(gore.hit([0, 0, 0], [0, 0, 1], false)).toBe('water');
    gore.update(0, []);
    expect(gore.marks).toEqual({ pools: 0, drops: 0, runs: 0, splats: 0 });
    expect(transfer!.counts.queries).toBe(0);
    gore.hit([0, 0.5, 0], [0, 0, 1], false);
    expect(gore.marks.splats).toBe(1);
    gore.dispose();
  });

  it('separates receiver generations, divergent normals and stacked floors', () => {
    const patch = (y: number, receiver = road, nx = 0) => new PoolPatch(1, receiver,
      { ...body, y, size: 1, spin: 0, nx, ny: 1, nz: 0 }, 0, 420);
    expect(patch(0).overlaps(patch(0.039))).toBe(true);
    expect(patch(0).overlaps(patch(0.04))).toBe(false);
    expect(patch(0).overlaps(patch(0, { ...road, generation: 2 }))).toBe(false);
    expect(patch(0).overlaps(patch(0, road, 0.25))).toBe(false);
  });

  it('bounds downhill spread and shortens blocked sectors', () => {
    const wet = { ...road, wet: true };
    const patch = new PoolPatch(1, wet, { ...body, y: 0, size: 1, spin: 0, nx: 0, ny: 1, nz: 0.12 }, 0, 420);
    while (!patch.scanned) patch.scan((x) => x > 0.2 ? null : { t: 0.12, nx: 0, ny: 1, nz: 0.12 }, () => wet);
    patch.advance(30);
    expect(patch.limits[0]).toBeLessThan(0.2);
    expect(patch.limits[12]).toBeCloseTo(patch.radius * 1.25);
    expect(patch.limits[4]).toBeCloseTo(patch.radius);
    expect(patch.pickup(0.25, 0)).toBe(0);
  });
});
