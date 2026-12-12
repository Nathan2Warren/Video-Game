import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toFloatGeometry } from './car-fleet';

/**
 * Only the big pieces of the far Paloma hull. A 3.3 m radius clears Low's small-feature cut (0.015,
 * including its 15% hysteresis) out to 191 m, beyond the 180 m boat range. Leave fittings and glass
 * as individual meshes so they keep their distance culling and transparency order.
 *
 * Run once on the placed template, before cloning it for any boats. Only the returned geometries
 * belong to Marine. The asset library still owns the original geometries and all the materials.
 */
export function mergeFarCruiser(root: THREE.Object3D): THREE.BufferGeometry[] {
  root.updateMatrixWorld(true);
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.children.length || !mesh.frustumCulled) return;
    const { geometry, material } = mesh;
    if (Array.isArray(material) || material.transparent || material.alphaTest > 0) return;
    if (!geometry.index || !geometry.hasAttribute('normal') || mesh.matrix.determinant() < 0) return;
    // toFloatGeometry keeps only these attributes. An updated model with different shading stays separate.
    if (Object.keys(geometry.attributes).some((a) => a !== 'position' && a !== 'normal' && a !== 'uv')) return;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    if (geometry.boundingSphere!.radius * mesh.matrixWorld.getMaxScaleOnAxis() < 3.3) return;
    let parts = byMaterial.get(material);
    if (!parts) byMaterial.set(material, (parts = []));
    parts.push(mesh);
  });

  const merged: THREE.BufferGeometry[] = [];
  for (const [material, parts] of byMaterial) {
    const first = parts[0]!;
    const parent = first.parent;
    if (!parent || parts.length < 2) continue;
    if (parts.some((p) => p.parent !== parent || p.geometry.hasAttribute('uv') !== first.geometry.hasAttribute('uv'))) continue;
    // The packed positions are normalised shorts. Expand before baking each node's local transform.
    const copies = parts.map((p) => toFloatGeometry(p.geometry, true).applyMatrix4(p.matrix));
    const geometry = mergeGeometries(copies);
    for (const copy of copies) copy.dispose();
    const hull = new THREE.Mesh(geometry, material);
    hull.name = 'far-cruiser-' + material.name;
    hull.receiveShadow = first.receiveShadow;
    parent.remove(...parts);
    parent.add(hull);
    merged.push(geometry);
  }
  return merged;
}
