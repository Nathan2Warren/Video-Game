import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ALL_SUPPLIES, CARE_REACH, SUPPLY_SITES } from '@game/shared';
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

it('batches both revive points at the supplied floors and drops them as each closes', () => {
  const cases = new SupplyCases();
  const a = { id: 1, x: 50, y: 0, z: -100, player: 0 };
  const b = { id: 2, x: -20, y: 4, z: -130, player: 9 };
  expect(cases.group.getObjectByName('revive-points')).toBeUndefined();
  cases.recalls([a, b]);
  const mesh = cases.group.getObjectByName('revive-points') as THREE.InstancedMesh;
  expect(mesh.count).toBe(2);
  mesh.geometry.computeBoundingBox();
  expect(mesh.geometry.boundingBox!.max.x).toBeCloseTo(CARE_REACH);
  // Only a walkable pad is opaque. Everything taller is a transparent projection.
  expect(mesh.geometry.boundingBox!.max.y).toBeLessThan(0.32);
  expect(mesh.geometry.boundingBox!.min.y).toBeCloseTo(0);
  // The road paint at the crossings is 3 cm above the simulation floor.
  const points = mesh.geometry.getAttribute('position');
  let lowest = Infinity;
  for (let i = 0; i < points.count; i++) {
    if (Math.hypot(points.getX(i), points.getZ(i)) > 1) lowest = Math.min(lowest, points.getY(i));
  }
  expect(lowest).toBeGreaterThan(0.03);
  cases.recalls([b]);
  expect(mesh.count).toBe(1);
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(0, matrix);
  expect(new THREE.Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([b.x, b.y, b.z]);
  cases.recalls();
  expect(mesh.visible).toBe(false);
  let disposed = 0;
  mesh.addEventListener('dispose', () => disposed++);
  mesh.geometry.addEventListener('dispose', () => disposed++);
  cases.dispose();
  expect(disposed).toBe(2);
});

it('grounds the cases and console and frees their shared material on leaving the room', () => {
  const cases = new SupplyCases();
  const scene = new THREE.Scene();
  scene.add(cases.group);
  const meshes = cases.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
  expect(meshes).toHaveLength(3);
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
  expect(disposed).toBe(7);
});
