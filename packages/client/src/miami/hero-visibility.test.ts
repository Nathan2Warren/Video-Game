import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { trimHeroDraw } from './hero-visibility';

it('clips only offscreen hero triangles and restores the selected detail for each pass', () => {
  const positions: number[] = [];
  const indices: number[] = [];
  const facade = (z: number, end = z + 2) => {
    const i = positions.length / 3;
    positions.push(0, 0, z, 0, 5, z, 0, 0, end);
    indices.push(i, i + 1, i + 2);
  };
  // Unsorted north detail, base and south detail within one 200 m tile.
  for (let z = -8; z >= -96; z -= 8) facade(z);
  const baseStart = indices.length;
  for (let z = 96; z >= -100; z -= 4) facade(z);
  facade(-99, 49); // A long wall crosses the narrow shadow view near its last vertex.
  const baseEnd = indices.length;
  for (let z = 96; z >= 8; z -= 8) facade(z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial());
  const scene = new THREE.Scene(), group = new THREE.Group();
  scene.add(group);
  group.add(mesh);
  group.position.set(4640, 0, -9060);
  scene.updateMatrixWorld();
  trimHeroDraw(mesh, baseStart, baseEnd - baseStart);

  const triangles = (buffer: ArrayLike<number>, from: number, to: number) => {
    const rows: string[] = [];
    for (let i = from; i < to; i += 3) rows.push(`${buffer[i]},${buffer[i + 1]},${buffer[i + 2]}`);
    return rows.sort();
  };
  for (const [from, to] of [[0, baseStart], [baseStart, baseEnd], [baseEnd, indices.length]] as const) {
    expect(triangles(g.index!.array, from, to)).toEqual(triangles(indices, from, to));
  }

  const draw = (camera: THREE.Camera, from: number, to: number) => {
    camera.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem,
    );
    g.setDrawRange(from, to - from);
    mesh.onBeforeRender(null!, scene, camera, g, mesh.material, group);
    const { start, count } = g.drawRange;
    expect(start % 3).toBe(0);
    expect(count % 3).toBe(0);
    if (count) expect(start >= from && start + count <= to).toBe(true);
    for (let i = from; i < to; i += 3) {
      if (i >= start && i < start + count) continue;
      const points = [0, 1, 2].map(k => new THREE.Vector3()
        .fromBufferAttribute(g.getAttribute('position'), g.index!.getX(i + k)).applyMatrix4(mesh.matrixWorld));
      expect(frustum.planes.some(p => points.every(v => p.distanceToPoint(v) < 0)), `triangle ${i / 3}`).toBe(true);
    }
    mesh.onAfterRender(null!, scene, camera, g, mesh.material, group);
    expect(g.drawRange).toEqual({ start: from, count: to - from });
    return count;
  };
  const eye = new THREE.PerspectiveCamera(65, 16 / 9, 0.1, 150);
  eye.position.copy(group.position).add(new THREE.Vector3(5, 2, 0));
  expect(draw(eye, 0, baseEnd)).toBeLessThan(baseEnd);
  eye.rotateY(Math.PI);
  const south = draw(eye, baseStart, indices.length);
  const shadow = new THREE.OrthographicCamera(-2, 2, 4, -4, 0.1, 80);
  shadow.coordinateSystem = THREE.WebGPUCoordinateSystem;
  shadow.updateProjectionMatrix();
  shadow.position.copy(group.position).add(new THREE.Vector3(25, 2, 40));
  shadow.lookAt(shadow.position.x - 25, shadow.position.y, shadow.position.z);
  expect(draw(shadow, baseStart, baseEnd)).toBeGreaterThan(0);
  shadow.rotateY(Math.PI);
  expect(draw(shadow, baseStart, baseEnd)).toBe(0);
  expect(draw(eye, baseStart, indices.length)).toBe(south);
  // The shadow camera may render during material setup, before the main pass returns.
  // Even a completely culled first pass must not clip its nested camera.
  const lod = { start: baseStart, count: indices.length - baseStart };
  mesh.onBeforeRender(null!, scene, shadow, g, mesh.material, group);
  expect(g.drawRange.count).toBe(0);
  mesh.onBeforeRender(null!, scene, eye, g, mesh.material, group);
  expect(g.drawRange.count).toBe(south);
  expect(south).toBeGreaterThan(0);
  mesh.onAfterRender(null!, scene, eye, g, mesh.material, group);
  expect(g.drawRange.count).toBe(0);
  mesh.onAfterRender(null!, scene, shadow, g, mesh.material, group);
  expect(g.drawRange).toEqual(lod);
  mesh.material.dispose();
  g.dispose();
});
