import { expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { CoralKind, WATER_LEVEL } from '@game/shared';
import { SeabedGrowth } from './seabed-growth';

// Only the fan texture needs a canvas. Keep the real placement and mesh code.
vi.mock('./soft-corals', async (original) => ({
  ...await original<typeof import('./soft-corals')>(),
  seaFanTexture: () => new THREE.CanvasTexture(),
}));

it('reuses seabed matrices between picks and refreshes the batch on a dive across the reef', () => {
  const y = WATER_LEVEL - 3;
  const growth = new SeabedGrowth([{ kind: CoralKind.SeaRod, x: 0, y, z: 0, yaw: 0, scale: 1 }], { range: 40, fromAbove: false });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, y, 0);
  growth.update(camera);
  const mesh = growth.group.children[0] as THREE.InstancedMesh;
  const version = mesh.instanceMatrix.version;
  expect(mesh.count).toBe(1);
  expect(mesh.instanceMatrix.usage).not.toBe(THREE.DynamicDrawUsage);
  camera.position.x = 1;
  growth.update(camera);
  expect(mesh.instanceMatrix.version).toBe(version);
  camera.position.x = 50;
  growth.update(camera);
  expect(mesh.count).toBe(0);
  expect(mesh.instanceMatrix.version).toBeGreaterThan(version);
  growth.dispose();
});
