import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Effects } from './fx';

/** Inspect the rendered particle origins before motion and drag carry them away. The bow points north (-z). */
function spray(fps: number, detail: number, speed: number) {
  const fx = new Effects(detail, false);
  const boat = { id: 65, x: 0, y: 0, z: 0, yaw: 0, speed, rpm: 1 };
  for (let i = 0; i < fps; i++) fx.marshSpray(boat, 1 / fps);
  fx.update(0, new THREE.PerspectiveCamera(), 1);
  const counts = { left: 0, right: 0, chaff: 0 };
  const matrix = new THREE.Matrix4();
  for (const child of fx.group.children) {
    if (!(child instanceof THREE.InstancedMesh) || child.count < 2) continue;
    for (let i = 0; i < child.count; i++) {
      child.getMatrixAt(i, matrix);
      const { x, z } = new THREE.Vector3().setFromMatrixPosition(matrix);
      if (z > 2) counts.chaff++;
      else if (x < 0) counts.left++;
      else counts.right++;
    }
  }
  fx.dispose();
  return counts;
}

describe('airboat spray on sawgrass (#1074)', () => {
  it.each([0.5, 1])('shares the existing budget between both chines and the stern at detail %s', (detail) => {
    const expected = detail === 1 ? { left: 9, right: 9, chaff: 8 } : { left: 5, right: 4, chaff: 4 };
    for (const fps of [60, 30, 5]) expect(spray(fps, detail, 16)).toEqual(expected);
  });

  it('throws only chaff when revving in place', () => {
    expect(spray(60, 1, 0)).toEqual({ left: 0, right: 0, chaff: 26 });
  });
});
