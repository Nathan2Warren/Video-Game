import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { BiscayneCape } from './biscayne-cape';

it('lifts the hem at speed, stows only the cloth and returns to the original drape', () => {
  const model = new THREE.Group();
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
  cloth.material.name = 'BiscayneSilk';
  const joint = new THREE.Bone();
  joint.name = 'BiscayneCape0';
  joint.rotateY(1.2);
  const rest = joint.quaternion.clone();
  model.add(cloth, joint);
  const cape = new BiscayneCape(model);
  for (let i = 0; i < 120; i++) cape.update(1 / 60, 7, false);
  expect(joint.quaternion.angleTo(rest)).toBeGreaterThan(0.1);
  cape.update(1 / 60, 30, true);
  expect(model.visible).toBe(true);
  expect(cloth.visible).toBe(false);
  cape.update(1 / 60, 0, false);
  expect(cloth.visible).toBe(true);
  expect(joint.quaternion.angleTo(rest)).toBeLessThan(0.04);
});
