import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BARRICADE_HP, BARRICADE_LIMIT } from '@game/shared';
import { BarricadeView } from './barricade-view';

it('batches all panels into one mesh, tracks their aim and damage and hides the last one on reset', () => {
  const view = new BarricadeView();
  const panel = { id: 1, x: 3, y: 1, z: 10, yaw: Math.PI / 2, hp: BARRICADE_HP };
  view.update([]);
  expect(view.group.children).toHaveLength(0);
  view.update([panel]);
  const mesh = view.group.children[0] as THREE.InstancedMesh;
  const single = mesh.count;
  const pose = new THREE.Matrix4();
  const meter = () => {
    mesh.getMatrixAt(mesh.count - 1, pose);
    return new THREE.Vector3().setFromMatrixColumn(pose, 0);
  };
  const full = meter();
  expect(full.x).toBeCloseTo(0);
  expect(full.z).toBeLessThan(0);
  view.update([{ ...panel, hp: 60 }]);
  expect(meter().length()).toBeCloseTo(full.length() / 2);
  view.update(Array.from({ length: BARRICADE_LIMIT }, (_, i) => ({ ...panel, id: i + 1, x: i * 10 })));
  expect(view.group.children).toHaveLength(1);
  expect(mesh.count).toBe(single * BARRICADE_LIMIT);
  expect(mesh.boundingSphere!.radius).toBeGreaterThan(50);
  view.update([]);
  expect(view.group.visible).toBe(false);
  view.update([panel]);
  expect(mesh.count).toBe(single);
  expect(view.group.visible).toBe(true);
});
