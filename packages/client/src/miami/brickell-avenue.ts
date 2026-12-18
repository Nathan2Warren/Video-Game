import * as THREE from 'three/webgpu';
import { miamiToWorld, type MiamiGroundField } from '@game/shared';
import type { MiamiTreeRecords } from '@game/shared/miami-tables';
import { groundPieces } from '@game/shared/miami-ground';
import { ASPHALT_Y, fanFacesUp } from './miami-blockout-view';

type Point = readonly [number, number];
const white = new THREE.Color(0xeeeee8);
const yellow = new THREE.Color(0xe8b02a);

/** SE 5th to SE 14th. Each row is a mapped footway's intersection with one road
 * centreline, the direction along the footway and the number of 60 cm bars.
 * Split divided roads at the median. See docs/miami/approximations.md. */
const crossings: readonly [Point, Point, number, number?][] = [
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
  // South edge of SE 8th (w856861638). The scramble inside it is below.
  [[-5899.18, 988.81], [29.87, 10.22], 4],
  [[-5882.59, 994.49], [29.87, 10.22], 4],
  // SE 10th: north, west, south. The eastern approach is a service drive.
  [[-5942.7, 1179.55], [28.33, 6.72], 4],
  [[-5927.96, 1183.04], [28.33, 6.72], 4],
  [[-5952.44, 1192.41], [-2.49, 13], 4],
  [[-5947.87, 1201.76], [25.09, 6.48], 4],
  [[-5933.3, 1205.53], [25.09, 6.48], 4],
  // SE 11th: across the avenue on the north, then the narrow east leg.
  [[-5973.28, 1310.93], [-27.22, -6.36], 4],
  [[-5958.53, 1314.37], [-27.22, -6.36], 4],
  [[-5956.03, 1334.64], [4.58, -22.47], 3, 0.85],
  // SE 12th meets only the northbound lanes.
  [[-5974.26, 1413.51], [-3.08, 15.1], 4],
  // SE 12th Terrace / SE 13th: w1033353207 bends at the median.
  [[-6006.08, 1454.91], [-18.49, -4.26], 4],
  [[-5992.14, 1460.52], [-6.2, -6.41], 4],
  [[-5985.13, 1461.52], [-1.75, 9.6], 3, 0.75], // slip lane
  [[-5987.94, 1474.36], [-3.34, 12.77], 5],
  [[-6022.35, 1477.33], [-6.94, 20.43], 8],
  [[-6014.04, 1490.25], [27.05, 1.45], 4],
  [[-5999.12, 1491.05], [27.05, 1.45], 4],
  // The east leg of SE 13th is a separate junction farther south.
  [[-6004.58, 1540.24], [-3.09, 13.17], 4],
  // SE 14th: north, west, east, south.
  [[-6042.06, 1613.53], [-26.57, 2.26], 4],
  [[-6026.62, 1612.22], [-26.57, 2.26], 4],
  [[-6049.9, 1620.05], [-2.47, 11.37], 4],
  [[-6021.45, 1622.66], [8.51, -17.09], 5],
  [[-6045.07, 1626.57], [25.87, 4.76], 4],
  [[-6030.53, 1629.24], [25.87, 4.76], 4],
];

/** A single district mesh. Cut every stripe on the same terrain planes as the asphalt. */
export function brickellAvenuePaint(field: MiamiGroundField | null, trees?: Pick<MiamiTreeRecords, 'x' | 'z' | 'count'>) {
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

  for (const [centre, direction, bars, pitch = 1.2] of crossings) {
    for (let i = 0; i < bars; i++) {
      const s = (i - (bars - 1) / 2) * pitch;
      strip(centre, direction, s - 0.3, s + 0.3, 0, 3, white);
    }
  }

  // Miami-Dade SMART STEP, SE 8th: two ladders on w1435737724 and w1435737727.
  // Fit their common centre to the asphalt, clear of the south median tip.
  const centre: Point = [-5889.03, 977.93];
  for (const dir of [[-27.48, -33.02], [37.2, -14.93]] as const) {
    for (const side of [-1, 1]) {
      strip(centre, dir, -12.2, 12.2, side * 1.25, 0.3, white);
      for (let i = 1; i <= 7; i++) {
        const s = side * i * 1.7;
        strip(centre, dir, s - 0.2, s + 0.2, 0, 1.6, white);
      }
    }
  }

  // Both centrelines run south here. Leave each intersection and crosswalk
  // clear. The through section drops from three lanes to two at SE 8th.
  function lanes(a: Point, b: Point, near: number, far: number, median: 1 | -1) {
    const dir: Point = [b[0] - a[0], b[1] - a[1]];
    const end = Math.hypot(...dir) - far;
    const two = a[1] >= 975;
    strip(a, dir, near, end, median * (two ? 2.95 : 4.6), 0.15, yellow);
    for (let s = near + 2; s + 3 <= end; s += 12) {
      for (const u of two ? [0] : [-1.65, 1.65]) strip(a, dir, s, s + 3, u, 0.15, white);
    }
  }
  // w86302448 northbound, w132683100 and w86302373 southbound.
  lanes([-5825.24, 724.32], [-5846.7, 835.93], 13, 0, 1);
  lanes([-5846.7, 835.93], [-5856.75, 880.22], 0, 17, 1);
  lanes([-5861.22, 898.42], [-5879.34, 979.57], 0, 16, 1);
  lanes([-5840.05, 722.75], [-5852.06, 776.88], 12, 7, -1);
  lanes([-5852.06, 776.88], [-5874.99, 875.9], 7, 17, -1);
  lanes([-5874.99, 875.9], [-5893.87, 960.37], 17, 0, -1);

  // SE 8th to SE 10th: w190557126 west, w739839202 east.
  lanes([-5896.52, 975.43], [-5904.6, 1016.02], 18, 0, -1);
  lanes([-5904.6, 1016.02], [-5945.95, 1193.5], 0, 18, -1);
  lanes([-5883.38, 998.1], [-5931.06, 1195.88], 0, 17, 1);
  // SE 10th to SE 11th: w119961609 and the first of four w190532609 records.
  lanes([-5945.95, 1193.5], [-5976.17, 1323.35], 12, 16, -1);
  lanes([-5931.06, 1195.88], [-5962.36, 1330.87], 14, 21, 1);
  // w738185875 continues through SE 12th. Pause w190532609 at the east
  // junction and leave its short last record clear of the slip lane.
  lanes([-5976.17, 1323.35], [-5982.95, 1354.75], 7, 0, -1);
  lanes([-5982.95, 1354.75], [-5991.38, 1390.19], 0, 0, -1);
  lanes([-5991.38, 1390.19], [-6011, 1476.58], 0, 26, -1);
  lanes([-5962.36, 1330.87], [-5980.98, 1411.96], 7, 6, 1);
  lanes([-5980.98, 1411.96], [-5990.93, 1455.29], 6, 4, 1);
  // SE 13th to SE 14th: w128504274 west, w534673302 and w199395521 east.
  lanes([-6011, 1476.58], [-6021.05, 1521.85], 19, 0, -1);
  lanes([-6021.05, 1521.85], [-6043.8, 1621.14], 0, 12, -1);
  lanes([-5995.44, 1474.81], [-6010, 1538.99], 21, 6, 1);
  lanes([-6010, 1538.99], [-6028.86, 1622.11], 6, 15, 1);

  // Stone kerb, charcoal paving course and inset palm beds. Draw in the
  // existing batch. Openings are measured along each outside edge, leaving
  // the side streets, driveway aprons and the ends of crossings flush.
  const kerb = new THREE.Color(0xcec9bc), joint = new THREE.Color(0x88837d);
  const border = new THREE.Color(0x696960), planting = new THREE.Color(0x526935);
  function verge(a: Point, b: Point, side: 1 | -1, spans: readonly Point[]) {
    const origin = miamiToWorld(...a);
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    const dir: Point = [dx, dz];
    for (const [start, stop] of spans) {
      const end = Math.min(stop, length);
      strip(a, dir, start, end, side * 3.52, 0.26, kerb);
      strip(a, dir, start, end, side * 3.71, 0.12, joint);
      // The pinch at 801 has no room for a second band.
      if (side === -1 && a[1] + start < 1068) continue;
      strip(a, dir, start, end, side * 4.77, 0.14, border);
    }
    // Use the streamed trunk centres, including the seeded gaps at stops.
    if (!trees) return;
    for (let i = 0; i < trees.count; i++) {
      const x = trees.x[i]! - origin.x, z = trees.z[i]! - origin.z;
      const setback = side * (z * dx - x * dz) / length;
      if (setback < 4.03 || setback > 4.45) continue;
      const t = (x * dx + z * dz) / length;
      if (!spans.some(([start, end]) => t >= start + 1.25 && t <= end - 1.25)) continue;
      strip(a, dir, t - 1.1, t + 1.1, side * 4.23, 0.9, planting);
      for (const u of [-1.17, 1.17]) strip(a, dir, t + u - 0.06, t + u + 0.06, side * 4.23, 0.9, border);
    }
  }
  // Packet-local Overture bends in southbound order. The west side of
  // SE 12th and the east side of SE 13th do not share an intersection.
  verge([-5896.52, 975.43], [-5904.6, 1016.02], 1, [[19, 42]]);
  verge([-5904.6, 1016.02], [-5945.95, 1193.5], 1, [[0, 36], [43, 126], [134, 163]]);
  verge([-5883.38, 998.1], [-5931.06, 1195.88], -1, [[2, 74], [74, 177]]);
  verge([-5945.95, 1193.5], [-5976.17, 1323.35], 1, [[12, 56], [62, 73], [81, 91], [101, 115]]);
  verge([-5931.06, 1195.88], [-5962.36, 1330.87], -1, [[14, 49], [56, 84], [115, 121]]);
  verge([-5976.17, 1323.35], [-5982.95, 1354.75], 1, [[5, 26]]);
  verge([-5982.95, 1354.75], [-5991.38, 1390.19], 1, [[3, 32]]);
  verge([-5991.38, 1390.19], [-6011, 1476.58], 1, [[18, 60]]);
  verge([-5962.36, 1330.87], [-5980.98, 1411.96], -1, [[8, 72]]);
  verge([-5980.98, 1411.96], [-5990.93, 1455.29], -1, [[15, 41]]);
  verge([-6011, 1476.58], [-6021.05, 1521.85], 1, [[20, 41]]);
  verge([-6021.05, 1521.85], [-6043.8, 1621.14], 1, [[3, 38], [45, 89]]);
  verge([-5995.44, 1474.81], [-6010, 1538.99], -1, [[21, 57]]);
  verge([-6010, 1538.99], [-6028.86, 1622.11], -1, [[13, 70]]);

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
