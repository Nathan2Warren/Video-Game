import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { avatar } from './ragdoll/test-avatar';
import { infect } from './infected';
import { UndeadHeads } from './undead-heads';

function scan() {
  const { model, bones } = avatar(2, true);
  const head = model.children.find((o) => (o as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh;
  head.material = new THREE.MeshStandardMaterial({ name: 'm017_head' });
  const hair = new THREE.SkinnedMesh(head.geometry, new THREE.MeshStandardMaterial({ name: 'm017_opacity' }));
  hair.bind(head.skeleton, head.bindMatrix);
  model.add(hair);
  infect(model);
  return { model, bones, head, hair };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('undead heads', () => {
  it('reuses a single atlas, material and skinned draw, leaving the loaded scan intact', () => {
    const atlas = new THREE.Texture<HTMLImageElement>();
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockReturnValue(atlas);
    const heads = new UndeadHeads();
    const a = scan(), b = scan();
    expect(load).not.toHaveBeenCalled();
    heads.warm();
    const original = a.head.geometry;
    const count = a.model.children.length;
    heads.dress(a.model, 0, false);
    heads.dress(b.model, 6, false);
    expect(a.model.children.length).toBe(count);
    expect(a.head.geometry).not.toBe(original);
    expect(a.hair.geometry).toBe(original);
    expect(a.hair.visible).toBe(false);
    expect(a.head.geometry).toBe(b.head.geometry);
    expect(a.head.material).toBe(b.head.material);
    expect(load).toHaveBeenCalledTimes(1);
    const dispose = vi.spyOn(atlas, 'dispose');
    const release = vi.spyOn(a.head.geometry, 'dispose');
    heads.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
  });

  it('fits the bind pose even when someone turns mid-animation, keeping the eyes on the head', () => {
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockReturnValue(new THREE.Texture());
    const heads = new UndeadHeads();
    for (const lod of [0, 1, 2]) {
      const variants = new Set<THREE.BufferGeometry>();
      for (const id of [0, 1, 5, 7]) {
        const { model, head, bones } = scan();
        const joint = bones.get('Head')!;
        joint.rotateY(0.5);
        model.updateMatrixWorld(true);
        heads.dress(model, id, id === 7, lod);
        const g = head.geometry;
        variants.add(g);
        expect(g.index!.count / 3).toBeLessThan(lod ? 1000 : 3200);
        const values = Array.from(g.getAttribute('glint').array);
        const eye = values.indexOf(Math.max(...values));
        expect(values[eye]).toBeGreaterThan(0.5);
        const origin = joint.getWorldPosition(new THREE.Vector3());
        const p = () => head.getVertexPosition(eye, new THREE.Vector3());
        const first = p();
        expect(first.distanceTo(origin)).toBeCloseTo(0.13, 1);
        joint.rotateZ(0.6);
        model.updateMatrixWorld(true);
        expect(p().distanceTo(first)).toBeGreaterThan(0.01);
        expect(p().distanceTo(origin)).toBeCloseTo(first.distanceTo(origin), 5);
      }
      expect(variants.size).toBe(4);
    }
    heads.dispose();
  });

  it('leaves unsupported rigs alone', () => {
    const { model, head, hair, bones } = scan();
    const original = head.geometry;
    bones.get('Neck')!.name = 'other';
    new UndeadHeads().dress(model, 7, true);
    expect(head.geometry).toBe(original);
    expect(hair.visible).toBe(true);
  });
});
