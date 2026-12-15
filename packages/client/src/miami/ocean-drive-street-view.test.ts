import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiTestHill } from '@game/shared/miami-ground';
import { OceanDriveStreetView } from './ocean-drive-street-view';

/** Triangles of the named mesh that lie flat (some plan area) but face down: back-face culled, so the ground shows through. */
function downFacing(group: THREE.Object3D, name: string): { flat: number; down: [number, number][] } {
  let flat = 0;
  const down: [number, number][] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.name !== name) return;
    const p = o.geometry.getAttribute('position');
    const idx = o.geometry.index!;
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const [ax, az, bx, bz, cx, cz] = [p.getX(a), p.getZ(a), p.getX(b), p.getZ(b), p.getX(c), p.getZ(c)];
      // (b - a) x (c - a), its y: positive faces up.
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      if (Math.abs(ny) < 1e-4) continue;
      flat++;
      if (ny < 0) down.push([(ax + bx + cx) / 3, (az + bz + cz) / 3]);
    }
  });
  return { flat, down };
}

describe("Ocean Drive's street finish on Miami's ground (ocean-drive-street-view.ts)", () => {
  it('faces every piece of the widened asphalt and the paint up, however the ground cuts them (no paving showing through the kerb-to-kerb asphalt)', () => {
    // A piece cut along the ground's cells can start with three points in a line (a corner on a cut edge): wound from
    // those it came out facing down at random, and the culled pieces left the ground's paving showing in triangles and
    // cell-edged patches across the parking lane (Hotel Vector, between 11th and 12th Streets).
    const view = new OceanDriveStreetView(miamiTestHill(), new THREE.MeshBasicNodeMaterial());
    for (const name of ['miami-od-widening', 'miami-od-paint']) {
      const { flat, down } = downFacing(view.group, name);
      expect(flat).toBeGreaterThan(100);
      expect(down.slice(0, 5), name).toEqual([]);
    }
    view.dispose();
  });
});
