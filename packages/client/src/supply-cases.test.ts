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

it('replaces searched cases with consoles until upgraded, giving restocked loot priority', () => {
  const cases = new SupplyCases();
  const site = SUPPLY_SITES[0];
  const consoleMesh = cases.group.getObjectByName('upgrade') as THREE.InstancedMesh;
  const shown = () => cases.group.children.filter(m => m.visible).map(m => m.name);
  const others = ALL_SUPPLIES ^ 1;
  cases.setMask(ALL_SUPPLIES, others);
  expect(shown()).toEqual(['upgrade']);
  expect(consoleMesh.count).toBe(1);
  const pose = new THREE.Matrix4();
  consoleMesh.getMatrixAt(0, pose);
  expect(new THREE.Vector3().setFromMatrixPosition(pose).toArray()).toEqual([site.x, 0, site.z]);
  cases.setMask(others, others);
  expect(shown()).toEqual([site.kind]);
  cases.setMask(ALL_SUPPLIES, others);
  expect(shown()).toEqual(['upgrade']);
  cases.setMask(ALL_SUPPLIES, ALL_SUPPLIES);
  expect(shown()).toEqual([]);
  cases.setMask(others, ALL_SUPPLIES);
  expect(shown()).toEqual([site.kind]);
  cases.setMask(ALL_SUPPLIES, ALL_SUPPLIES);
  expect(shown()).toEqual([]);
  cases.dispose();
});

it('grounds the cases, console and cabinet and frees their shared material on leaving the room', () => {
  const cases = new SupplyCases();
  const scene = new THREE.Scene();
  scene.add(cases.group);
  const meshes = cases.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
  const cabinet = cases.group.getObjectByName('medicine')!;
  expect(cabinet.visible).toBe(false);
  cases.treatment(true, false);
  const pharmacy = cabinet.position.clone();
  cases.treatment(true, true);
  expect(cabinet.position.distanceTo(pharmacy)).toBeGreaterThan(30);
  expect(cabinet.visible).toBe(true);
  expect(meshes).toHaveLength(4);
  let disposed = 0;
  meshes[0]!.material.addEventListener('dispose', () => disposed++);
  for (const mesh of meshes) {
    expect(mesh.material).toBe(meshes[0]!.material);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0);
    mesh.geometry.addEventListener('dispose', () => disposed++);
    if (mesh instanceof THREE.InstancedMesh) mesh.addEventListener('dispose', () => disposed++);
  }
  cases.dispose();
  expect(scene.children).toHaveLength(0);
  expect(disposed).toBe(8);
});
