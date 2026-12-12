import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BATTERY_BASE_Y, BATTERY_HALF, batteryToWorld, cayIsle, isleField, isleFieldAt, TURTLE_ROCKS } from '@game/shared';
import { bankClearance } from './cays-battery';

it('blends the earth bank across the drawn island surface even when the LOD uses a local scale and offset', () => {
  const field = isleField(cayIsle(TURTLE_ROCKS));
  const model = new THREE.Matrix4().makeScale(33, 33, 33).setPosition(2.75, 2.37, 0);
  const inverse = model.clone().invert();
  const positions: number[] = [];
  const z = -BATTERY_HALF.z - 5;
  // A half-metre interval on the east slope, one sample under the ground and the next in the turf.
  for (const [x, offset] of [[1.25, -0.3], [1.75, 0.15]] as const) {
    const w = batteryToWorld(x, z);
    const y = isleFieldAt(field, w.x, w.z)! - BATTERY_BASE_Y;
    positions.push(...new THREE.Vector3(x, y + offset, z).applyMatrix4(inverse).toArray());
  }
  // Even a low vertex on the flat apron must retain its original surface.
  positions.push(...new THREE.Vector3(0, 0, 0).applyMatrix4(inverse).toArray());
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  bankClearance(geometry, model);
  const heights = geometry.getAttribute('bankHeight');
  expect(heights.getX(0)).toBeCloseTo(-0.3, 5);
  expect(heights.getX(1)).toBeCloseTo(0.15, 5);
  expect(heights.getX(2)).toBeGreaterThan(0.52);
  bankClearance(geometry, model);
  expect(geometry.getAttribute('bankHeight')).toBe(heights);
  geometry.dispose();
});
