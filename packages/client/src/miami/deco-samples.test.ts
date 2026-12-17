import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { DecoHeroesView } from './deco-heroes-view';
import { buildDeco } from './deco-kit';
import { demoOptions, ROWS } from './deco-samples';

describe('the dev-only Deco gallery (#1234)', () => {
  it('labels all fifteen pieces, the cove strip and every fin profile and sign format', () => {
    const samples = ROWS.flatMap((r) => r.samples);
    expect(new Set(ROWS.map((r) => r.key)).size).toBe(ROWS.length);
    expect(new Set(samples.map((s) => s.id))).toEqual(new Set([
      ...Array.from({ length: 15 }, (_, i) => 'DECO-K' + (i + 1)), 'DECO-N5',
    ]));
    expect(samples.every((s) => s.name.length > 0)).toBe(true);
    const fins = samples.filter((s) => s.id === 'DECO-K15')
      .flatMap((s) => s.face.features ?? []).filter((f) => f.type === 'fin');
    expect(fins.filter((f) => !f.sign).map((f) => f.shape).sort()).toEqual(['plain', 'round', 'stepped']);
    expect(fins.flatMap((f) => f.sign ? [[f.sign.text, f.sign.vertical]] : [])).toEqual([
      ['BREAKWAITER', true], ['COLONI', false], ['COLONI', true],
    ]);
    expect(samples.find((s) => s.id === 'DECO-N5')!.face.features).toContainEqual(expect.objectContaining({ type: 'neonLine' }));
  });

  it('actually cuts the wide glass block into a single bay instead of dropping it between bays', async () => {
    const options = demoOptions();
    const panel = options.records.find((r) => r.faces?.[0]?.features?.some((f) => f.type === 'glassblock'))!;
    const footprint = (await options.footprints!([panel.buildingId])).get(panel.buildingId)!;
    const glass = buildDeco(panel, footprint.outline).get('glass')!;
    const xs = glass.position.filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(5.8, 1);
  });

  it.each(['low', 'medium'] as const)('builds one valid, disposable %s batch with no added lights', async (tier) => {
    const options = demoOptions();
    const material = new THREE.MeshStandardNodeMaterial();
    const kit = { material: () => material, night: uniform(0) };
    const view = new DecoHeroesView({ kit, tier, bloom: tier === 'medium' }, { ...options, canvas: false });
    await view.ready;
    expect(view.problems).toEqual([]);
    expect(view.heroes).toBe(ROWS.length * 3);
    expect(new Set(options.records.map((r) => r.buildingId)).size).toBe(view.heroes);
    const at = miamiToWorld(0, 24);
    view.update(at.x, at.z);
    const meshes = view.group.children;
    for (const slot of ['wall', 'metal', 'glass', 'tile', 'paint', 'neon', 'halo']) {
      expect(meshes.filter((m) => m.name === 'miami-heroes:' + slot)).toHaveLength(1);
    }
    for (const mesh of meshes) {
      expect(mesh).toBeInstanceOf(THREE.Mesh);
      const { geometry } = mesh as THREE.Mesh;
      expect(Object.keys(geometry.attributes).length).toBeLessThanOrEqual(8);
      expect(geometry.index!.count).toBeGreaterThan(0);
      expect(geometry.attributes.position!.array.every(Number.isFinite)).toBe(true);
    }
    view.dispose();
    material.dispose();
    expect(view.group.children).toHaveLength(0);
  });
});
