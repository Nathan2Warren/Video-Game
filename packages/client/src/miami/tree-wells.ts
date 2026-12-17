import * as THREE from 'three/webgpu';
import { miamiGroundY, type MiamiGroundField } from '@game/shared';
import { groundPieces } from '@game/shared/miami-ground';
import { MIAMI_TREE_SPECIES, MIAMI_TREE_SPECS, type MiamiTreeRecords } from '@game/shared/miami-tables';
import { treeRoot } from '../../../shared/src/world/miami/tree-root';

export function wellFoot(r: MiamiTreeRecords, i: number) {
  const model = MIAMI_TREE_SPECS[MIAMI_TREE_SPECIES[r.species[i]!]!].model;
  const { dx, dz, radius } = treeRoot(model, r.height[i]!, r.yaw[i]!);
  return { x: r.x[i]! + dx, z: r.z[i]! + dz, radius };
}

/** Soil and a weathered rim, cut once to the terrain at the final district
 * coordinates. No solid lip. Repick submits only the nearby indices. */
export function treeWells(r: MiamiTreeRecords, field: MiamiGroundField | null, raised?: (x: number, z: number) => boolean) {
  const wells = (r.wells ?? []).filter(i => !raised?.(r.x[i]!, r.z[i]!));
  if (!wells.length) return;
  const positions: number[] = [], colours: number[] = [], indices: number[] = [];
  const rim = new THREE.Color(0x827463), soil = new THREE.Color(0x493727);
  const ends = [0];
  const corners = Array.from({ length: 8 }, (_, n) => {
    const a = -Math.PI * (n + 0.5) / 4;
    return [Math.cos(a), Math.sin(a)] as const;
  });
  for (const i of wells) {
    const { x, z, radius } = wellFoot(r, i);
    function disc(radius: number, lift: number, colour: THREE.Color) {
      const ring = corners.map(([u, v]) => [x + radius * u, z + radius * v] as const);
      groundPieces(field, ring, (poly, heights) => {
        const base = positions.length / 3;
        for (let j = 0; j < poly.length; j++) {
          const [u, v] = poly[j]!;
          positions.push(u, heights[j]! + lift, v);
          colours.push(colour.r, colour.g, colour.b);
          if (j >= 2) indices.push(base, base + j - 1, base + j);
        }
      });
    }
    // Above even the 78 mm Ferré Park apron.
    disc(radius, 0.082, rim);
    disc(radius - 0.11, 0.086, soil);
    // Close the few centimetres under the rim where a thinner paving
    // course meets it. The boundary follows the same clipped terrain.
    const base = positions.length / 3;
    for (const [u, v] of corners) {
      const a = x + radius * u, b = z + radius * v, h = miamiGroundY(a, b, field);
      positions.push(a, h + 0.082, b, a, h, b);
      colours.push(rim.r, rim.g, rim.b, rim.r, rim.g, rim.b);
    }
    for (let k = 0; k < 8; k++) {
      const a = base + 2 * k, b = base + 2 * ((k + 1) % 8);
      indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
    ends.push(indices.length);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'miami-tree-wells';
  mesh.receiveShadow = true;
  mesh.visible = false;
  const index = geometry.index!;
  index.setUsage(THREE.DynamicDrawUsage);
  function pick(x: number, z: number) {
    let n = 0;
    for (let k = 0; k < wells.length; k++) {
      const i = wells[k]!;
      if ((x - r.x[i]!) ** 2 + (z - r.z[i]!) ** 2 > 90 ** 2) continue;
      for (let j = ends[k]!; j < ends[k + 1]!; j++) index.array[n++] = indices[j]!;
    }
    mesh.visible = n > 0;
    if (n) {
      geometry.setDrawRange(0, n);
      index.clearUpdateRanges();
      index.addUpdateRange(0, n);
      index.needsUpdate = true;
    }
    return n / 3;
  }
  return { mesh, pick };
}
