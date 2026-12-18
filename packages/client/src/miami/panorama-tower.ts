import { edgeFrames, offsetRing, type TowerShaft } from '@game/shared/miami-towers';
import type { ShaftPrism } from './shaft-kit';

type Point = [number, number, number];

/** Pale piers, a double transfer belt and a flush lip in the same near batch as
 * the plates. All dimensions below are estimates from the west and bay photos. */
export function panoramaTrim(body: ShaftPrism, s: TowerShaft, base: number, quad: (points: Point[], normal: Point) => void): void {
  const ring = body.rings[0]!;
  const { floorM, fromM, roofM, depthM } = s;
  const frames = edgeFrames(ring);
  const rim = (bottom: number, top: number, depth: number) => {
    const outer = offsetRing(ring, depth);
    const point = (i: number, out: boolean, y: number): Point => {
      const [x, z] = (out ? outer : ring)[i]!;
      return [x, base + y, z];
    };
    frames.forEach(({ nx, nz }, i) => {
      const j = (i + 1) % ring.length;
      const a = point(i, true, bottom), b = point(j, true, bottom);
      const c = point(j, true, top), d = point(i, true, top);
      quad([a, b, c, d], [nx, 0, nz]);
      quad([a, b, point(j, false, bottom), point(i, false, bottom)], [0, -1, 0]);
      quad([d, c, point(j, false, top), point(i, false, top)], [0, 1, 0]);
    });
  };
  for (const i of [28, 29]) {
    const y = fromM + floorM * i;
    rim(y - 0.6, y + 0.12, depthM + 0.28);
  }
  rim(roofM - 1.42, roofM, depthM + 0.32);
  rim(roofM - floorM - 0.42, roofM - floorM + 0.04, depthM + 0.08);

  // Leave the glazed corner returns clear.
  for (const { ax, az, nx, nz, dx, dz, len } of frames) {
    if (len < 40) continue;
    for (const u of [0.19, 0.5, 0.81]) {
      const point = (side: number, out: number, y: number): Point => [
        ax + dx * (u * len + side * 0.54) + nx * out, base + y, az + dz * (u * len + side * 0.54) + nz * out,
      ];
      const depth = depthM + 0.05, top = roofM - 1.42;
      const front = (side: number, y: number) => point(side, depth, y);
      quad([front(-1, fromM), front(1, fromM), front(1, top), front(-1, top)], [nx, 0, nz]);
      for (const k of [-1, 1]) quad([point(k, 0, fromM), front(k, fromM), front(k, top), point(k, 0, top)], [dx * k, 0, dz * k]);
    }
  }
}
