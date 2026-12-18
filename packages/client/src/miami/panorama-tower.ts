import { edgeFrames, offsetRing, type TowerShaft } from '@game/shared/miami-towers';
import { crownPrisms } from './crown-kit';
import type { ShaftPrism } from './shaft-kit';

type Point = [number, number, number];
type Trim = (points: Point[], normal: Point, light?: Point) => void;

export const PANORAMA_SHAFT = 'bk-w676817045:0';

// Keep both fan grilles in the recessed deck and the physical air handler
// in the close batch. This frees 20 permanent triangles for the blue ends.
export function panoramaPlant(body: ShaftPrism, roofM: number) {
  const [well, handler, bank] = crownPrisms(body, roofM, { kind: 'flat' });
  if (!well?.well || !handler || !bank?.fans) throw new Error('Missing Panorama roof plant');
  well.fans = bank.fans;
  return { well, handler };
}

// Leave clearance over the upper terrace slab and its soffit.
const screenDrop = (s: TowerShaft) => s.floorM * 4 - 0.16;

// 60035 shows two blue end screens, separated by the pale centre. Clip the
// mitred ring along its long axis so the split west wall reads as one face.
function* roofSections(body: ShaftPrism, s: TowerShaft, base: number) {
  const ring = offsetRing(body.rings[0]!, s.depthM + 0.4);
  const outer = offsetRing(ring, 1);
  const frames = edgeFrames(ring);
  const axis = frames.reduce((a, b) => a.len > b.len ? a : b);
  const along = ring.map(([x, z]) => x * axis.dx + z * axis.dz);
  const low = Math.min(...along) + 14, high = Math.max(...along) - 14;
  for (const [i, { ax, az, dx, dz, nx, nz, len }] of frames.entries()) {
    const j = (i + 1) % ring.length;
    const a = along[i]!, b = along[j]!;
    // Mitre the projecting ledges at the corners, with square ends at the cuts.
    const point = (x: number, drop: number, out = 0): Point => {
      const k = x === 0 ? i : x === len ? j : -1;
      const mx = k < 0 ? nx : outer[k]![0] - ring[k]![0];
      const mz = k < 0 ? nz : outer[k]![1] - ring[k]![1];
      return [ax + x * dx + out * mx, base + s.roofM - drop, az + x * dz + out * mz];
    };
    const cuts = [0, len];
    for (const cut of [low, high]) {
      if (cut > Math.min(a, b) && cut < Math.max(a, b)) cuts.push(len * (cut - a) / (b - a));
    }
    cuts.sort((x, y) => x - y);
    for (let k = 1; k < cuts.length; k++) {
      const u = cuts[k - 1]!, v = cuts[k]!;
      const mid = a + (b - a) * (u + v) / (2 * len);
      yield { u, v, len, point, end: mid < low || mid > high, normal: [nx, 0, nz] as Point, tangent: [dx, 0, dz] as Point };
    }
  }
}

/** Keep the blue wash on the distant skyline, in the existing skin draw.
 * Linear colours fade down from the ledge over the top four storeys. */
export function panoramaScreens(body: ShaftPrism, s: TowerShaft, base: number,
  panel: (points: Point[], normal: Point, bottom: Point, top: Point) => void): void {
  for (const { u, v, end, point, normal } of roofSections(body, s, base)) {
    if (!end) continue;
    const bottom = screenDrop(s);
    panel([point(u, bottom), point(v, bottom), point(v, 0), point(u, 0)], normal,
      [0.002, 0.006, 0.046], [0.006, 0.038, 0.55]);
  }
}

/** Pale piers, a double transfer belt and a flush lip in the same near batch as
 * the plates. All dimensions below are estimates from the west and bay photos. */
export function panoramaTrim(body: ShaftPrism, s: TowerShaft, base: number, quad: Trim): void {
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

  const { handler } = panoramaPlant({ ...body }, roofM);
  const box = handler.rings[0]!;
  const corner = (i: number, y: number): Point => [box[i]![0], base + y, box[i]![1]];
  quad(box.map((_, i) => corner(i, handler.top)), [0, 1, 0]);
  edgeFrames(box).forEach(({ nx, nz }, i) => {
    const j = (i + 1) % box.length;
    quad([corner(i, handler.from), corner(j, handler.from), corner(j, handler.top), corner(i, handler.top)], [nx, 0, nz]);
  });

  // The close silhouette has two projecting ledges, lit soffits and blades.
  // Use the signed fin material so the strips follow dusk without a schedule.
  const ice: Point = [0.55, 0.81, 1], blue: Point = [0.012, 0.098, 0.98];
  const reveal: Point = [0.004, 0.016, 0.09];
  for (const { u, v, len, end, point, normal, tangent } of roofSections(body, s, base)) {
    const bottom = screenDrop(s);
    const face = (start: number, end: number, top: number, foot: number, out: number, light?: Point) =>
      quad([point(start, foot, out), point(end, foot, out), point(end, top, out), point(start, top, out)], normal, light);
    if (!end) {
      face(u, v, 1.42, floorM * 2.5, -0.16);
      face(u, v, floorM * 2.5, floorM * 2.5 + 0.3, -0.08);
      face(u, v, 0.36, 0.55, -0.04, [0.32, 0.25, 0.18]);
      for (const y of [floorM, floorM * 2]) face(u, v, y, y + 0.1, -0.12, [0.022, 0.025, 0.032]);
      continue;
    }
    const ends = [u, v].filter(x => x > 0 && x < len);
    const cap = (x: number, top: number, foot: number, back: number, front: number, light?: Point) =>
      quad([point(x, foot, back), point(x, foot, front), point(x, top, front), point(x, top, back)], tangent, light);
    for (const x of ends) cap(x, 0, bottom, -depthM - 0.4, 0);
    for (const top of [0, floorM]) {
      const foot = top + 0.46;
      face(u, v, top, foot, 1.04, ice);
      face(u, v, foot, foot + 0.25, 0.12, blue);
      const back = top === 0 ? -0.08 : 0;
      quad([point(u, top, back), point(v, top, back), point(v, top, 1.04), point(u, top, 1.04)], [0, 1, 0]);
      for (const x of ends) cap(x, top, foot, 0, 1.04, ice);
      quad([point(u, foot), point(v, foot), point(v, foot, 1.04), point(u, foot, 1.04)], [0, -1, 0], blue);
    }
    face(u, v, bottom - 0.23, bottom, 0.08, blue);
    quad([point(u, bottom, -depthM - 0.4), point(v, bottom, -depthM - 0.4),
      point(v, bottom, 0.08), point(u, bottom, 0.08)], [0, -1, 0]);
    const bays = Math.max(1, Math.round((v - u) / 2.8));
    for (let i = 0; i < bays; i++) {
      const x = u + (i + 0.5) * (v - u) / bays;
      face(x - 0.17, x + 0.17, 0.46, bottom, 0.42, blue);
      face(x - 0.085, x + 0.085, floorM + 0.46, bottom - 0.23, 0.46, ice);
      for (const side of [x - 0.17, x + 0.17]) cap(side, 0.46, bottom, 0, 0.42, reveal);
      quad([point(x - 0.17, bottom), point(x + 0.17, bottom),
        point(x + 0.17, bottom, 0.42), point(x - 0.17, bottom, 0.42)], [0, -1, 0], blue);
    }
  }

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
