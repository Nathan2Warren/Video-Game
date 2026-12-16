import * as THREE from 'three/webgpu';
import { miamiToWorld, type MiamiGroundField } from '@game/shared';
import { groundPieces } from '@game/shared/miami-ground';
import { ASPHALT_Y, fanFacesUp } from './miami-blockout-view';

type Point = readonly [number, number];
const white = new THREE.Color(0xeeeee8);
const yellow = new THREE.Color(0xe8b02a);

/** SE 5th to SE 8th. Each row is a mapped footway's intersection with one road
 * centreline, the direction along the footway and the number of 60 cm bars.
 * Split divided roads at the median. See docs/miami/approximations.md. */
const crossings: readonly [Point, Point, number][] = [
  // SE 5th, east and west, then across the avenue on the south side.
  [[-5817.23, 725.32], [-4.12, 17.84], 5],
  [[-5848.14, 721.89], [-3.81, 16.37], 5],
  [[-5827.11, 734.05], [-29.15, -6.46], 8],
  [[-5841.83, 730.79], [-29.15, -6.46], 8],
  // SE 6th ends on the west side. SE 7th has crossings north and south.
  [[-5859.5, 775.18], [-3.02, 10.55], 5],
  [[-5884.91, 873.59], [-3.75, 15.4], 8],
  [[-5853.69, 866.73], [32.49, 8.03], 8],
  [[-5871.83, 862.25], [32.49, 8.03], 8],
  [[-5860.27, 894.55], [-30.24, -9.78], 8],
  [[-5877.89, 888.85], [-30.24, -9.78], 8],
  // SE 8th and both sides of Brickell Key Drive.
  [[-5876.66, 967.56], [-33, -6.25], 8],
  [[-5894.54, 964.17], [-33, -6.25], 8],
  [[-5905.26, 973.21], [-2.69, 20.97], 8],
  [[-5870.98, 978.42], [-5.65, 25.63], 3],
  [[-5872.38, 984.78], [-5.65, 25.63], 3],
];

/** A single district mesh. Cut every stripe on the same terrain planes as the asphalt. */
export function brickellAvenuePaint(field: MiamiGroundField | null) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  function strip([x, z]: Point, [dx, dz]: Point, start: number, end: number, offset: number, width: number, colour: THREE.Color) {
    const len = Math.hypot(dx, dz);
    const corner = (s: number, u: number): Point => {
      const p = miamiToWorld(x + (dx * s - dz * u) / len, z + (dz * s + dx * u) / len);
      return [p.x, p.z];
    };
    const l = offset - width / 2, r = offset + width / 2;
    groundPieces(field, [corner(start, l), corner(end, l), corner(end, r), corner(start, r)], (pts, ys) => {
      const base = pos.length / 3;
      pts.forEach(([px, pz], i) => {
        pos.push(px, ys[i]! + ASPHALT_Y + 0.01, pz);
        col.push(colour.r, colour.g, colour.b);
      });
      const up = fanFacesUp(pts);
      for (let i = 1; i + 1 < pts.length; i++) idx.push(base, base + (up ? i : i + 1), base + (up ? i + 1 : i));
    });
  }

  for (const [centre, direction, bars] of crossings) {
    for (let i = 0; i < bars; i++) {
      const s = (i - (bars - 1) / 2) * 1.2;
      strip(centre, direction, s - 0.3, s + 0.3, 0, 3, white);
    }
  }

  // Both centrelines run south here. Leave each intersection and crosswalk
  // clear. The two 9.9 m ribbons fit three 3.3 m lanes each.
  function lanes(a: Point, b: Point, near: number, far: number, median: 1 | -1) {
    const dir: Point = [b[0] - a[0], b[1] - a[1]];
    const end = Math.hypot(...dir) - far;
    strip(a, dir, near, end, median * 4.6, 0.15, yellow);
    for (let s = near + 2; s + 3 <= end; s += 12) {
      for (const u of [-1.65, 1.65]) strip(a, dir, s, s + 3, u, 0.15, white);
    }
  }
  // w86302448 northbound, w132683100 and w86302373 southbound.
  lanes([-5825.24, 724.32], [-5846.7, 835.93], 13, 0, 1);
  lanes([-5846.7, 835.93], [-5856.75, 880.22], 0, 17, 1);
  lanes([-5861.22, 898.42], [-5879.34, 979.57], 0, 16, 1);
  lanes([-5840.05, 722.75], [-5852.06, 776.88], 12, 7, -1);
  lanes([-5852.06, 776.88], [-5874.99, 875.9], 7, 17, -1);
  lanes([-5874.99, 875.9], [-5893.87, 960.37], 17, 0, -1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, roughness: 0.78, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'miami-brickell-avenue-paint';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
