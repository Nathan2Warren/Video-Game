import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { brickellAvenuePaint } from './brickell-avenue';
import { ASPHALT_Y } from './miami-blockout-view';

describe('Brickell Avenue from the bridge to SE 8th Street', () => {
  it('marks the way across the side streets and leaves the median unpainted', () => {
    const mesh = brickellAvenuePaint(null);
    const painted = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 10, p.z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(mesh).length > 0;
    };
    expect(painted(-5817.23, 725.32)).toBe(true); // East walk at SE 5th
    expect(painted(-5848.14, 721.89)).toBe(true); // West walk
    expect(painted(-5859.5, 775.18)).toBe(true); // SE 6th
    expect(painted(-5884.77, 873.01)).toBe(true); // SE 7th
    expect(painted(-5905.34, 973.81)).toBe(true); // SE 8th
    expect(painted(-5877.25, 967.45)).toBe(true);
    expect(painted(-5885.6, 965.86)).toBe(false);
    expect(painted(-5893.95, 964.28)).toBe(true);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it('keeps the paint on the sloping asphalt and facing up on the shipped terrain', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const mesh = brickellAvenuePaint(field);
    const p = mesh.geometry.getAttribute('position'), index = mesh.geometry.index!;
    let worst = 0, area = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, index.getX(i + j))) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const mid = a.clone().add(b).add(c).divideScalar(3);
      const up = b.sub(a).cross(c.sub(a)).y;
      expect(up).toBeGreaterThanOrEqual(-0.001);
      area += up / 2;
      worst = Math.max(worst, Math.abs(mid.y - miamiGroundY(mid.x, mid.z, field) - ASPHALT_Y - 0.01));
    }
    expect(area).toBeGreaterThan(240);
    expect(worst).toBeLessThan(0.001);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});
