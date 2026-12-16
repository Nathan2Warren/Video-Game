import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { tileCentre } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MiamiBlockoutView } from './miami-blockout-view';

it('cuts and restores the courthouse glazing with its building, disposing it on rebuild and exit', () => {
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const b = d.ids.indexOf('dt-w294683600');
  const m = new THREE.MeshBasicNodeMaterial();
  const view = new MiamiBlockoutView(d, { asphalt: m, paving: m, grass: m, sand: m, massing: m });
  const tile = [...view.massingTiles].find(([, buildings]) => buildings.includes(b))![0];
  const at = tileCentre(tile);
  view.update(at.x, at.z, Infinity, 160);
  const cutMeshes = () => view.group.children.filter(o => !o.visible && o.name.includes('courthouse')) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
  const disposal = (meshes: ReturnType<typeof cutMeshes>) => {
    let geometries = 0, materials = 0;
    for (const mesh of meshes) {
      mesh.geometry.addEventListener('dispose', () => geometries++);
      mesh.material.addEventListener('dispose', () => materials++);
      expect(Object.keys(mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
    }
    return () => {
      expect(geometries).toBe(meshes.length);
      expect(materials).toBe(meshes.length);
    };
  };
  expect(view.massingTriangles(b)).toBeGreaterThan(0);
  expect(cutMeshes()).toHaveLength(0);
  view.setCut(b, true);
  expect(view.massingTriangles(b)).toBe(0);
  const first = cutMeshes();
  expect(first.length).toBeGreaterThan(0);
  const freed = disposal(first);
  view.rebuild(tile);
  freed();
  const next = cutMeshes();
  expect(next.length).toBe(first.length);
  const disposed = disposal(next);
  view.setCut(b, false);
  expect(next.every(mesh => mesh.visible)).toBe(true);
  expect(view.massingTriangles(b)).toBeGreaterThan(0);
  view.dispose();
  disposed();
  m.dispose();
});
