import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { HORDE_CAP, ZOMBIE_LOOK, type PedSnapshot } from '@game/shared';
import { DistantInfected } from './distant-infected';
import { PedestrianView } from './pedestrians-view';

const crowd = (): PedSnapshot[] => Array.from({ length: HORDE_CAP }, (_, id) => ({
  id: id + 1, look: ZOMBIE_LOOK + id % 16, health: 50, running: id % 2 === 0,
  x: 0, y: 0, z: -5 - id * 0.65, yaw: Math.PI, down: false,
}));

it.each([6, 12])('retains every live ID in one extra draw beyond the %i full rigs', (limit) => {
  const placeholder = new THREE.MeshBasicMaterial();
  const view = new PedestrianView(null, placeholder, limit, 50);
  const camera = new THREE.PerspectiveCamera();
  const peds = crowd();
  view.update(peds, camera, 1 / 60);
  expect(view.drawn).toBe(limit);
  expect(view.drawnIds().sort((a, b) => a - b)).toEqual(peds.map((p) => p.id));
  const mesh = view.group.getObjectByName('Distant infected') as THREE.InstancedMesh;
  expect(mesh.isInstancedMesh).toBe(true);
  expect(mesh.count).toBe((HORDE_CAP - limit) * 21);
  expect(view.infectedFit(50)).not.toBeNull();
  // Exchange places across the budget and remove two bodies. Neither representation doubles.
  peds[49]!.z = -1;
  peds[0]!.z = -54;
  peds[48]!.health = 0;
  peds[47]!.z = -160;
  view.update(peds, camera, 1 / 60);
  expect(view.drawnIds().sort((a, b) => a - b)).toEqual(peds.filter((p) => p.health && p.z > -100).map((p) => p.id));
  expect(view.infectedFit(1)).not.toBeNull();
  view.update([], camera, 1 / 60);
  expect(mesh.visible).toBe(false);
  expect(view.drawnIds()).toEqual([]);
  view.dispose();
  placeholder.dispose();
  expect(mesh.parent).toBeNull();
});

it('poses moving bodies, crawlers and windups without reallocating the instance buffers', () => {
  const group = new DistantInfected();
  const peds = crowd();
  const cam = new THREE.Vector3();
  const data = group.mesh.instanceMatrix.array;
  group.update(peds, new Set(), new Map(), cam, 50, 1, 1 / 60);
  const standing = group.fit(1)!.head.getWorldPosition(new THREE.Vector3());
  peds[0]!.crawl = true;
  peds[1]!.bite = true;
  peds[2]!.down = true;
  peds[3]!.x += 0.1;
  group.update(peds, new Set(), new Map(), cam, 50, 1.1, 1 / 60);
  expect(group.mesh.count).toBe(HORDE_CAP * 21);
  expect(group.mesh.instanceMatrix.array).toBe(data);
  expect(data.every(Number.isFinite)).toBe(true);
  expect(standing.y).toBeGreaterThan(1.4);
  expect(group.fit(1)!.head.getWorldPosition(new THREE.Vector3()).y).toBeLessThan(0.6);
  group.dispose();
});
