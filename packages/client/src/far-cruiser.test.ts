import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { mergeFarCruiser } from './far-cruiser';

it('joins large opaque siblings by material without changing their triangles or absorbing fittings and glass', () => {
  const root = new THREE.Group();
  root.scale.setScalar(1.35);
  const frame = new THREE.Group();
  frame.rotation.x = Math.PI / 2;
  root.add(frame);
  // As in the generated GLB, the node transform undoes the quantization.
  const g = new THREE.BufferGeometry();
  g.setIndex([0, 1, 2, 2, 1, 3]);
  g.setAttribute('position', new THREE.Int16BufferAttribute([-32767, 0, 0, 0, -32767, 0, 0, 32767, 0, 32767, 0, 0], 3, true));
  g.setAttribute('normal', new THREE.Int8BufferAttribute([0, 0, 127, 0, 0, 127, 0, 0, 127, 0, 0, 127], 3, true));
  g.setAttribute('uv', new THREE.Uint16BufferAttribute([0, 0, 65535, 0, 0, 65535, 65535, 65535], 2, true));
  const paint = new THREE.MeshStandardMaterial();
  const glass = new THREE.MeshStandardMaterial({ transparent: true });
  const part = (material: THREE.Material, scale: number) => {
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.scale.setScalar(scale);
    frame.add(mesh);
    return mesh;
  };
  const a = part(paint, 3), b = part(paint, 4);
  a.position.set(2, 3, -1);
  b.rotation.y = Math.PI / 2;
  const separate = [part(paint, 0.15), part(glass, 4), part(glass, 3), part(paint.clone(), 4)];
  const [joined] = mergeFarCruiser(root);
  expect(frame.children).toHaveLength(separate.length + 1);
  for (const mesh of separate) expect(mesh.parent).toBe(frame);
  const batch = frame.children.at(-1) as THREE.Mesh;
  expect(batch.material).toBe(paint);
  expect(batch.receiveShadow).toBe(true);
  expect(batch.geometry).toBe(joined);
  expect(batch.geometry.index!.count).toBe(12);
  expect(batch.geometry.getAttribute('position').count).toBe(8);
  for (const [i, mesh] of [a, b].entries()) {
    for (let k = 0; k < 6; k++) {
      const src = g.index!.getX(k);
      const dst = batch.geometry.index!.getX(i * 6 + k);
      const point = new THREE.Vector3().fromBufferAttribute(g.getAttribute('position'), src).applyMatrix4(mesh.matrix);
      const normal = new THREE.Vector3().fromBufferAttribute(g.getAttribute('normal'), src).transformDirection(mesh.matrix);
      const uv = g.getAttribute('uv'), resultUV = batch.geometry.getAttribute('uv');
      expect(point.distanceTo(new THREE.Vector3().fromBufferAttribute(batch.geometry.getAttribute('position'), dst))).toBeLessThan(1e-6);
      expect(normal.distanceTo(new THREE.Vector3().fromBufferAttribute(batch.geometry.getAttribute('normal'), dst))).toBeLessThan(1e-6);
      expect([resultUV.getX(dst), resultUV.getY(dst)]).toEqual([uv.getX(src), uv.getY(src)]);
    }
  }
  expect(g.getAttribute('position').array).toBeInstanceOf(Int16Array);
  expect(mergeFarCruiser(root)).toHaveLength(0);
});
