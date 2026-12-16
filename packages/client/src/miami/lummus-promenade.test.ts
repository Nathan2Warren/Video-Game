import { readFileSync } from 'node:fs';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, treeRecordsOf } from '@game/shared/miami-tables';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { LUMMUS_DRESSING } from '@game/shared/miami-lummus';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { PROFILES } from '../quality';
import { LummusPromenade } from './lummus-promenade';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));

const rows = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/street-trees.json'), 'utf8')).trees as number[][];
const trees = treeRecordsOf(rows.filter(r => r[3] === MIAMI_TREE_SPECIES.indexOf('coconut')).map(r => ({
  ...miamiToWorld(r[0]!, r[1]!), yaw: r[2]!, species: 'coconut', height: r[4]!,
  lean: r[5]!, leanYaw: r[6]!, source: MIAMI_TREE_SOURCES[r[7]!]!, solid: r[8] === 1,
})));

describe('The Lummus Park promenade', () => {
  it.each(['low', 'medium'] as const)('streams the nearest stretch first and releases all park batches (%s)', tier => {
    let pending = true;
    const view = new LummusPromenade({ ...field, pending: () => pending }, PROFILES[tier], LUMMUS_DRESSING.park);
    const { x, z } = miamiToWorld(143.1, -454.2);
    view.update(x, z);
    expect(view.group.children).toHaveLength(0);
    pending = false;
    view.update(x, z);
    expect(view.group.children.map(o => o.name)).toEqual(['muscle-beach']);
    // Stand still, then visit both roll-out paths and the whole lawn.
    let maxDraws = 0, maxTriangles = 0;
    for (const [px, pz] of [[143, -454], [130, -347], [245, -885], [38, -96], [274, -1194]] as const) {
      const at = miamiToWorld(px, pz);
      for (let step = 0; step < 16; step++) {
        const before = view.group.children.length;
        view.update(at.x, at.z, trees);
        expect(view.group.children.length).toBeLessThanOrEqual(before + 1);
      }
      const visible = (view.group.children as THREE.Mesh[]).filter(m => m.visible);
      expect(visible.some(m => m.name === 'lummus-rests')).toBe(true);
      const triangles = visible.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0);
      maxTriangles = Math.max(maxTriangles, triangles);
      maxDraws = Math.max(maxDraws, visible.length);
    }
    expect(maxDraws).toBeLessThanOrEqual(tier === 'low' ? 12 : 16);
    expect(maxTriangles).toBeLessThan(tier === 'low' ? 35_000 : 55_000);
    const meshes = view.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>[];
    const shade = meshes.find(m => m.name === 'lummus-palm-shade')!.material;
    for (const mesh of meshes) {
      expect(mesh.castShadow).toBe(PROFILES[tier].propShadows && mesh.material !== shade);
    }
    const day = shade.opacity;
    view.setNight(1);
    expect(shade.opacity).toBeLessThan(day);
    const released = vi.spyOn(shade.map!, 'dispose');
    const freed = meshes.map(m => vi.spyOn(m.geometry, 'dispose'));
    view.update(0, 0);
    expect(meshes.every(m => !m.visible)).toBe(true);
    view.dispose();
    expect(view.group.children).toHaveLength(0);
    expect(released).toHaveBeenCalledTimes(1);
    expect(freed.every(spy => spy.mock.calls.length === 1)).toBe(true);
  });

  it.each(['low', 'medium'] as const)('only lays shade beneath rendered clump palms when tree records arrive late (%s)', tier => {
    const view = new LummusPromenade(field, PROFILES[tier], LUMMUS_DRESSING.park);
    const at = miamiToWorld(123, -500);
    const palm = { ...at, height: 9, species: 'coconut', source: 'lummus', lean: 0, leanYaw: 0, yaw: 0, solid: false };
    // A dune shrub ahead of the clump must not switch which trunk receives shade on Low.
    const clump = treeRecordsOf([{ ...palm, species: 'seagrape' }, palm, { ...palm, x: at.x + 12 }]);
    const shadows = () => (view.group.children as THREE.Mesh[]).filter(m => m.name === 'lummus-palm-shade');
    for (let i = 0; i < 12; i++) view.update(at.x, at.z);
    expect(shadows()).toHaveLength(0);
    for (let i = 0; i < 12; i++) view.update(at.x, at.z, clump);
    expect(shadows()).toHaveLength(1);
    const extent = new THREE.Box3().setFromObject(shadows()[0]!);
    expect(extent.min.x).toBeLessThan(at.x);
    expect(extent.max.x > at.x + 10).toBe(tier === 'medium');
    view.dispose();
  });

  it('lays the access mats and palm shade on the shipped slopes, above the lawn', () => {
    const view = new LummusPromenade(field, PROFILES.low, LUMMUS_DRESSING.park);
    for (const [x, z] of [[132, -347], [232, -883]] as const) {
      const at = miamiToWorld(x, z);
      for (let step = 0; step < 16; step++) view.update(at.x, at.z, trees);
    }
    const blue = new THREE.Color(0x5188a6);
    let err = 0, mats = 0, shade = 0;
    for (const m of view.group.children as THREE.Mesh[]) {
      const p = m.geometry.getAttribute('position'), c = m.geometry.getAttribute('color');
      const shadow = m.name === 'lummus-palm-shade';
      for (let i = 0; i < p.count; i++) {
        if (shadow) shade++;
        else if (m.name === 'lummus-rests' && Math.abs(c.getX(i) - blue.r) < 1e-5 && Math.abs(c.getZ(i) - blue.b) < 1e-5) {
          mats |= p.getZ(i) < -8800 ? 2 : 1;
        } else continue;
        const ground = miamiGroundY(p.getX(i), p.getZ(i), field);
        err = Math.max(err, Math.abs(p.getY(i) - ground - (shadow ? 0.028 : 0.046)));
      }
    }
    expect(mats).toBe(3);
    expect(shade).toBeGreaterThan(100);
    expect(err).toBeLessThan(0.003);
    view.dispose();
  });
});
