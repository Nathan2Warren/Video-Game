import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ALL_SUPPLIES, SUPPLY_SITES } from '@game/shared';
import { SupplyCases } from './supply-cases';

it('shows only unsearched cases at the shared pickup positions, including on a late join or fresh run', () => {
  const cases = new SupplyCases();
  const shown = () => {
    const positions: number[][] = [];
    cases.group.traverseVisible((mesh) => {
      if (!(mesh instanceof THREE.InstancedMesh)) return;
      for (let i = 0; i < mesh.count; i++) {
        const pose = new THREE.Matrix4();
        mesh.getMatrixAt(i, pose);
        positions.push(new THREE.Vector3().setFromMatrixPosition(pose).toArray());
      }
    });
    return positions;
  };
  for (const [index, site] of SUPPLY_SITES.entries()) {
    cases.setMask(ALL_SUPPLIES ^ (1 << index));
    expect(shown()).toEqual([[Math.fround(site.x), 0, Math.fround(site.z)]]);
  }
  cases.setMask(ALL_SUPPLIES);
  expect(shown()).toEqual([]);
  cases.setMask(0);
  expect(shown()).toHaveLength(SUPPLY_SITES.length);
  cases.dispose();
});

it('grounds both case designs and frees their shared material on leaving the room', () => {
  const cases = new SupplyCases();
  const scene = new THREE.Scene();
  scene.add(cases.group);
  const meshes = cases.group.children as THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>[];
  expect(meshes).toHaveLength(2);
  let disposed = 0;
  meshes[0]!.material.addEventListener('dispose', () => disposed++);
  for (const mesh of meshes) {
    expect(mesh.material).toBe(meshes[0]!.material);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0);
    mesh.geometry.addEventListener('dispose', () => disposed++);
    mesh.addEventListener('dispose', () => disposed++);
  }
  cases.dispose();
  expect(scene.children).toHaveLength(0);
  expect(disposed).toBe(5);
});
