import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { HERO_DISTRICTS } from '@game/shared/miami-hero-records';
import { HeroDistricts } from './hero-districts';
import { compactCinema } from './lincoln-low';

afterEach(() => { vi.unstubAllGlobals(); });

it('keeps the Low cinema to three kit passes plus the screen, even after a return from distance', async () => {
  const noop = () => {};
  const context = {
    save: noop, restore: noop, setTransform: noop, beginPath: noop, rect: noop, clip: noop,
    fillRect: noop, strokeText: noop, fillText: noop, putImageData: noop,
    measureText: (text: string) => ({ width: text.length * 50 }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  const ctx = { tier: 'low', bloom: false, kit: { material: () => new THREE.MeshStandardNodeMaterial(), night: uniform(0) } } as const;
  const south = HERO_DISTRICTS.find(d => d.id === 'south-beach')!;
  const rows = await south.load();
  const entry = rows.find(e => e.record.key === 'lincoln-theatre')!;
  const residents = rows.filter(e => e.tile === entry.tile);
  expect(residents.map(e => e.record.key).sort()).toEqual(['lincoln-theatre', 'miami-beach-city-hall', 'new-world-center']);
  expect(residents.filter(e => e.record.key === 'lincoln-theatre')).toHaveLength(1);
  const district = { id: 'cinema', tiles: [entry.tile], load: async () => [entry] };
  const view = new HeroDistricts(ctx, [district], undefined, undefined, undefined, compactCinema);
  const p = miamiToWorld(-235, -1755);
  try {
    view.update(p.x, p.z);
    view.buildAll();
    await view.ready;
    expect(view.problems).toEqual([]);
    for (const x of [p.x, p.x + 450, p.x]) {
      view.update(x, p.z);
      if (x !== p.x) continue;
      let draws = 0, triangles = 0;
      view.group.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh) || !o.layers.isEnabled(0)) return;
        draws += 1 + Number(o.castShadow);
        triangles += Math.min(o.geometry.index!.count, o.geometry.drawRange.count) / 3;
        expect(Object.keys(o.geometry.attributes).length).toBeLessThanOrEqual(8);
      });
      expect(draws + 1).toBe(4);
      // The flat glass saves 236 triangles and the closed frames save 912.
      expect(triangles).toBe(5706);
      expect(triangles + 4756).toBeLessThan(20000);
    }
  } finally {
    view.dispose();
  }

  // The isolated cinema above keeps its exact original limits. Exercise the
  // actual shared tile too, including both new site meshes and the LOD return.
  const both = new HeroDistricts(ctx, [{ ...district, load: async () => residents }], undefined, undefined, undefined, compactCinema);
  try {
    both.update(p.x, p.z);
    both.buildAll();
    await both.ready;
    expect(both.problems).toEqual([]);
    for (const x of [p.x, p.x + 450, p.x]) {
      both.update(x, p.z);
      if (x !== p.x) continue;
      const active: string[] = [];
      let draws = 0, triangles = 0;
      both.group.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh) || !o.layers.isEnabled(0)) return;
        active.push(o.name);
        draws += 1 + Number(o.castShadow);
        triangles += Math.min(o.geometry.index!.count, o.geometry.drawRange.count) / 3;
        expect(Object.keys(o.geometry.attributes).length).toBeLessThanOrEqual(8);
      });
      expect(active).toContain('miami-heroes:wallcast');
      expect(active).toContain('miami-heroes:soundscape-trellises');
      expect(active).not.toContain('miami-heroes:metal');
      expect(active).not.toContain('miami-heroes:halo');
      expect(draws - 3).toBeLessThanOrEqual(5);
      expect(triangles - 5706).toBeLessThan(25000);
    }
  } finally {
    both.dispose();
  }
});
