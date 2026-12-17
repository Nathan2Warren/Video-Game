import * as THREE from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import { FirstPersonBody } from './first-person-body';
import { releaseClone } from './release';
import { SCREEN_ONLY_LAYER } from './screen-only';
import { SHADOW_ONLY_LAYER } from './shadow-casters';

function player() {
  const model = new THREE.Group();
  const bones = ['Spine2', 'R_Forearm', 'R_Hand', 'R_Finger1'].map(name => {
    const bone = new THREE.Bone();
    bone.name = 'Bip01_' + name;
    return bone;
  });
  const chain = new THREE.Mesh(), watch = new THREE.Mesh();
  bones[0]!.add(chain);
  bones[1]!.add(watch);
  // One shirt triangle, one joining the sleeve to the chest and one on the hand.
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 1, 2, 3].flatMap(i => [i, 0, 0, 0]), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 1, 1, 0.8, 1, 1].flatMap(w => [w, 1 - w, 0, 0]), 4));
  g.setIndex([0, 1, 2, 2, 3, 4, 3, 4, 5]);
  const shirt = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
  shirt.bind(new THREE.Skeleton(bones));
  shirt.layers.enable(5);
  model.add(shirt, ...bones);
  return { model, shirt, chain, watch };
}

it('draws the posed hand and watch without the shirt or chain, keeping the full shadow and other players', () => {
  const { model, shirt, chain, watch } = player();
  const remote = shirt.clone();
  const layers = shirt.layers.mask;
  const view = FirstPersonBody.show(model);
  const arms = shirt.children[0] as THREE.SkinnedMesh;
  expect(arms.skeleton).toBe(shirt.skeleton);
  expect(arms.material).toBe(shirt.material);
  expect(arms.layers.mask).toBe(1 << SCREEN_ONLY_LAYER);
  expect(arms.castShadow).toBe(false);
  expect([...arms.geometry.index!.array]).toEqual([3, 4, 5]);
  expect(shirt.layers.isEnabled(0)).toBe(false);
  expect(shirt.layers.isEnabled(SHADOW_ONLY_LAYER)).toBe(true);
  expect(shirt.layers.isEnabled(5)).toBe(true);
  expect(chain.layers.isEnabled(0)).toBe(false);
  expect(watch.layers.isEnabled(0)).toBe(true);
  expect(remote.layers.mask).toBe(layers);
  expect(remote.geometry.index!.count).toBe(9);
  view.restore();
  expect(shirt.children).toHaveLength(0);
  expect(shirt.layers.mask).toBe(layers);
  expect(chain.layers.mask).toBe(1);
});

it('reuses the arms between frames and releases their render data with the look', () => {
  const { model, shirt } = player();
  const view = FirstPersonBody.show(model);
  const arms = shirt.children[0] as THREE.SkinnedMesh;
  view.restore();
  shirt.material = new THREE.MeshBasicMaterial();
  expect(FirstPersonBody.show(model)).toBe(view);
  expect(shirt.children[0]).toBe(arms);
  expect(arms.material).toBe(shirt.material);
  view.restore();
  const freed = vi.spyOn(arms.geometry, 'dispose');
  const shared = vi.spyOn(shirt.geometry, 'dispose');
  const dropped = vi.fn();
  (arms as unknown as THREE.EventDispatcher<{ dispose: object }>).addEventListener('dispose', dropped);
  releaseClone(model);
  expect(dropped).toHaveBeenCalledOnce();
  expect(freed).toHaveBeenCalledOnce();
  expect(shared).not.toHaveBeenCalled();
});
