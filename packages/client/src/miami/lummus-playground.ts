import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { groundPieces } from '@game/shared/miami-ground';
import { LUMMUS_PLAYGROUND } from '@game/shared/miami-lummus';
import { paint } from '../beach-view';
import { playgroundKit } from '../playground-kit';

type Point = readonly [number, number];

/** The mapped play area between the two walks at 12th. Rubber surfacing
 * follows the ground triangles. Each item stands level on its own footing. */
export function lummusPlayground(field: MiamiGroundField | null): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const colour = new THREE.Color();
  const surface = (ring: readonly Point[], hex: number, lift: number): void => {
    const world = ring.map(([x, z]): Point => {
      const p = miamiToWorld(x, z);
      return [p.x, p.z];
    });
    const pos: number[] = [];
    const faces = THREE.ShapeUtils.triangulateShape(world.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const face of faces) {
      groundPieces(field, face.map(i => world[i]!), (points, heights) => {
        // ShapeUtils winds counterclockwise in x/z. Reverse for the upward face.
        for (let i = 2; i < points.length; i++) {
          for (const j of [0, i, i - 1]) pos.push(points[j]![0], heights[j]! + lift, points[j]![1]);
        }
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    parts.push(paint(g, colour.setHex(hex)));
  };
  const disc = (x: number, z: number, rx: number, rz: number, hex: number, lift: number): void => {
    const n = rx < 1 ? 10 : 24;
    surface(Array.from({ length: n }, (_, i): Point => {
      const a = i * Math.PI * 2 / n;
      return [x + rx * Math.cos(a), z + rz * Math.sin(a)];
    }), hex, lift);
  };
  // A dark perimeter, three contrasting landing areas and a trail of bubbles.
  const site = LUMMUS_PLAYGROUND;
  // The western walk is six metres wide and crosses the mapped boundary on both bends.
  const pad: Point[] = [[233, -984.65], [231.25, -980], [231.25, -970], [230.95, -965],
    [229.35, -957.4], ...site.outline.slice(3)];
  surface(pad, 0x16536a, 0.026);
  surface(pad.map(([x, z]) => [238 + (x - 238) * 0.94, -970 + (z + 970) * 0.96]), 0x329fa3, 0.032);
  disc(236, -978.55, 3.75, 5.25, 0xe6ae5e, 0.038);
  disc(241, -969.5, 4.4, 3.35, 0x497dab, 0.038);
  disc(234.5, -963, 3.25, 3.5, 0xe0805c, 0.038);
  for (let i = 0; i < 8; i++) {
    const x = 234.4 - 1.6 * Math.sin(i * Math.PI / 7);
    const radius = i % 2 ? 0.28 : 0.42;
    disc(x, -973.45 + i * 1.03, radius, radius, 0xf9e5ae, 0.044);
  }
  for (const item of site.equipment) {
    const w = miamiToWorld(item.x, item.z);
    const floor = miamiGroundY(w.x, w.z, field);
    playgroundKit(item.part, (_material, geometry, hex, x, y, z, yaw) => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      if (g !== geometry) geometry.dispose();
      g.deleteAttribute('uv');
      g.rotateY(yaw).translate(w.x + x, floor + y, w.z + z);
      parts.push(paint(g, colour.setHex(hex)));
    }, site);
  }
  const result = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!result) throw new Error('Lummus playground geometry did not merge');
  result.computeBoundingSphere();
  return result;
}
