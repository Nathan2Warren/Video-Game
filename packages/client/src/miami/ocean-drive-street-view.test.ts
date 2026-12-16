import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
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

  it('trims both street meshes on a turn without losing triangles at bends or on the next view', () => {
    const view = new OceanDriveStreetView(miamiTestHill(), new THREE.MeshBasicNodeMaterial());
    const meshes: THREE.Mesh[] = [];
    view.group.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    expect(meshes).toHaveLength(2);
    view.group.updateMatrixWorld();
    const camera = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 4000);
    const scene = new THREE.Scene();
    const draw = (x: number, y: number, z: number, tx: number, tz: number) => {
      const eye = miamiToWorld(x, z), aim = miamiToWorld(tx, tz);
      camera.position.set(eye.x, y, eye.z);
      camera.lookAt(aim.x, 2, aim.z);
      camera.updateMatrixWorld();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem,
      );
      return meshes.map(mesh => {
        const g = mesh.geometry, index = g.index!, position = g.getAttribute('position');
        mesh.onBeforeRender(null!, scene, camera, g, mesh.material as THREE.Material, view.group);
        const { start, count } = g.drawRange;
        expect(start % 3).toBe(0);
        expect(count % 3).toBe(0);
        // Every skipped triangle must be wholly outside a plane, even if its long edges straddle a bend.
        const vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        for (let i = 0; i < index.count; i += 3) {
          if (i >= start && i + 3 <= start + count) continue;
          vertices.forEach((p, j) => p.fromBufferAttribute(position, index.getX(i + j)).applyMatrix4(mesh.matrixWorld));
          if (!frustum.planes.some(plane => vertices.every(p => plane.distanceToPoint(p) < 0))) {
            throw new Error(`${mesh.name} dropped triangle ${i / 3} looking toward ${tx},${tz}`);
          }
        }
        return Math.min(index.count - start, count);
      });
    };
    const along = draw(143, 5, -770, 45, -230);
    const across = draw(143, 5, -770, 164, -770);
    expect(Math.min(...across)).toBeGreaterThan(0);
    across.forEach((n, i) => expect(n).toBeLessThan(along[i]! / 2));
    expect(draw(480, 5, -770, 600, -770)).toEqual([0, 0]);
    expect(draw(143, 5, -770, 45, -230)).toEqual(along);
    camera.coordinateSystem = THREE.WebGPUCoordinateSystem;
    camera.updateProjectionMatrix();
    expect(draw(480, 5, -770, 600, -770)).toEqual([0, 0]);
    expect(Math.min(...draw(37, 5, -100, 0, -10))).toBeGreaterThan(0); // The bend toward 5th.
    expect(draw(120, 1500, -680, 120, -681)).toEqual(meshes.map(m => m.geometry.index!.count));
    view.dispose();
  });
});
