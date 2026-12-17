import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { miamiTestHill } from '@game/shared/miami-ground';
import { ferrePark, isFerrePark } from './ferre-park';
import { MiamiBlockoutView } from './miami-blockout-view';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

describe('Ferré Park (#1475)', () => {
  it('finds exactly one park polygon and fits the ordinary flat tile lifetime', () => {
    expect(Array.from(d.useKind.keys()).filter(i => isFerrePark(d, i))).toHaveLength(1);
    const mat = new THREE.MeshBasicNodeMaterial();
    const view = new MiamiBlockoutView(d, { asphalt: mat, grass: mat, paving: mat, sand: mat, massing: mat });
    const w = miamiToWorld(-5521, -1021);
    view.update(w.x, w.z, Infinity);
    const mesh = view.group.getObjectByName('miami-ferre-park') as THREE.Mesh;
    expect(mesh.material).toBe(mat);
    const dispose = vi.fn();
    mesh.geometry.addEventListener('dispose', dispose);
    const paths = view.group.getObjectByName('miami-ferre-paths') as THREE.Mesh;
    paths.geometry.addEventListener('dispose', dispose);
    view.dispose();
    expect(dispose).toHaveBeenCalledTimes(2);
    mat.dispose();
  });

  it('shows grass at the four mapped palm bases and paving through both gaps (#2022)', () => {
    const mat = new THREE.MeshBasicNodeMaterial();
    const view = new MiamiBlockoutView(d, { asphalt: mat, grass: mat, paving: mat, sand: mat, massing: mat });
    const w = miamiToWorld(-5640, -1068);
    view.update(w.x, w.z, Infinity);
    const surface = (x: number, z: number) => {
      const at = miamiToWorld(x, z);
      const ray = new THREE.Raycaster(new THREE.Vector3(at.x, 10, at.z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObjects(view.group.children).find(hit => ['miami-grass', 'miami-ferre-paths', 'miami-paths'].includes(hit.object.name))?.object.name;
    };
    expect(surface(-5635.73, -1063.39)).toBe('miami-grass');
    expect(surface(-5642.56, -1060.49)).toBe('miami-grass');
    expect(surface(-5638.75, -1070.52)).toBe('miami-grass');
    expect(surface(-5644.65, -1068.28)).toBe('miami-grass');
    expect(surface(-5641.7, -1069.4)).toBe('miami-ferre-paths');
    expect(surface(-5639.15, -1061.94)).toBe('miami-ferre-paths');
    view.dispose();
    mat.dispose();
  });

  it('shares uninterrupted beams along straight waterfront runs on level ground', () => {
    const { paths, rail } = ferrePark(d, null);
    // A post at most every 2.1 m, three continuous beams on each edge, plus the coping.
    expect(rail.index!.count / 3).toBeLessThan(4500);
    rail.dispose();
    paths.dispose();
  });

  it('keeps the waterfront and all paths in two finite indexed meshes', () => {
    const { paths: g, rail } = ferrePark(d, miamiTestHill(1));
    const pos = g.getAttribute('position');
    expect((g.index!.count + rail.index!.count) / 3).toBeLessThan(18000);
    expect(pos.count).toBe(g.getAttribute('color').count);
    expect(pos.array.every(Number.isFinite)).toBe(true);
    const [w, e] = [miamiToWorld(-5748, -1162), miamiToWorld(-5357, -886)];
    g.computeBoundingBox();
    expect(g.boundingBox!.min.x).toBeCloseTo(w.x, -1);
    expect(g.boundingBox!.max.x).toBeCloseTo(e.x, -1);
    expect(g.getAttribute('uv').count).toBe(pos.count);
    rail.computeBoundingBox();
    expect(rail.boundingBox!.max.y).toBeGreaterThan(1.1);
    expect(rail.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    rail.dispose();
    g.dispose();
  });
});
