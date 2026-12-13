import { expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { VehicleModel } from '@game/shared';
import { ArmorView, type ArmorPose } from './armor-view';
import type { AssetLibrary } from './assets';

it('a nearby copy on Low does not build distant vehicles when the shared model arrives', async () => {
  const instantiate = vi.fn(async () => new THREE.Group());
  const assets = { has: () => true, instantiate } as unknown as AssetLibrary;
  const material = new THREE.MeshBasicMaterial();
  const view = new ArmorView(assets, material, 2, false);
  const pose: ArmorPose = { id: 1, model: VehicleModel.Humvee, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, spin: 0, wheel: 0 };
  const poses = [pose, { ...pose, id: 2, x: 300 }];
  const children = () => view.group.children.map((v) => v.children.length);
  try {
    view.near = (x) => x < 250;
    view.update(poses, 0);
    await Promise.resolve();
    view.update(poses, 0);
    expect(children()).toEqual([1, 0]);
    view.near = () => true;
    view.update(poses, 0);
    expect(children()).toEqual([1, 1]);
    expect(instantiate).toHaveBeenCalledTimes(1);
  } finally {
    view.dispose();
    material.dispose();
  }
});
