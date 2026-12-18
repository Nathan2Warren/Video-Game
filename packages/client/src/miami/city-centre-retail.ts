import { prismRings } from '@game/shared/miami-blockout-code';
import { CENTRE, centreBridges, eastGarden, EAST_PART, edgeFrames, type TowerEntry, type TowerTier } from '@game/shared/miami-towers';
import { GlassStyle, linear, WallStyle } from './podium-kit';

type Point = readonly [number, number, number];
type Look = readonly [number, number, number, number];
type Footprints = Parameters<typeof prismRings>[0];
interface Surface {
  pos: number[];
  quad(a: Point, b: Point, c: Point, d: Point, n: Point, uv: Look, colour: Point, look: Look): void;
}

/** The roof's clipped hedges use the permanent landscape material. The
 * individual shrubs in the close tile can disappear without losing the skyline. */
export function centreHedges(d: Footprints, first: number, entry: TowerEntry) {
  const hotel = entry.shafts?.find(s => s.part === EAST_PART);
  if (!hotel) return [];
  const ring = prismRings(d, first + CENTRE.east)[0]!;
  const { at, deck } = eastGarden(ring, hotel.roofM);
  const [axis, end] = edgeFrames(ring);
  const strip = (u: number, v: number, width: number, depth: number, height: number) => ({
    centre: at(u, v), axis: axis!, width: axis!.len * width, depth: end!.len * depth, deck, height,
  });
  return [strip(0.494, 0.064, 0.94, 0.058, 1.77), strip(0.494, 0.937, 0.94, 0.056, 1.63), strip(0.978, 0.501, 0.02, 0.812, 1.85)];
}

/** A second glazed shopping level above the three storey-height returns of #2048.
 * Span only the street cuts with open trusses. Keep daylight under the Climate Ribbon. */
export function centreRetail({ wall, glass }: { wall: Surface; glass: Surface }, d: Footprints, first: number, base: number, tier: TowerTier, cap: (ring: [number, number][], y: number, up: 1 | -1) => void) {
  const { y0: foot, y1: roof } = tier;
  const pearl = linear('#f3efe6'), dark = linear('#363f4a'), zinc = linear('#717982'), blue = linear('#405367');
  const metal: Look = [WallStyle.Metal, 0, 0, 0];
  for (const k of CENTRE.wings) {
    const ring = prismRings(d, first + k)[0]!;
    cap(ring, roof, 1);
    for (const [i, f] of edgeFrames(ring).entries()) {
      const n: Point = [f.nx, 0, f.nz];
      const point = (u: number, y: number, o: number): Point => [f.ax + f.dx * u + f.nx * o, base + y, f.az + f.dz * u + f.nz * o];
      const face = (slot: Surface, lo: number, hi: number, depth: number, colour: Point, look: Look, a = 0, b = f.len) =>
        slot.quad(point(a, lo, depth), point(b, lo, depth), point(b, hi, depth), point(a, hi, depth), n, [a, lo, b, hi], colour, look);
      // Shop bk-w1179066271 is entirely inside the west wing. Its two exposed edges
      // wrap the corner at SW 8th. Keep the surveyed shop head below the common roof.
      const shop = k === CENTRE.wings[0] && (i === 7 || i === 8);
      const head = shop ? 28.6 : roof;
      face(glass, foot, 13.1, 0, blue, [GlassStyle.Shop + 0.72, 2.15, foot, 13.1 - foot]);
      face(wall, 13.1, CENTRE.ribbon, 0, pearl, metal);
      face(wall, CENTRE.ribbon, head, 0, shop ? zinc : dark, [WallStyle.Panel, 3.2, 0.76, 2]);
      if (shop) face(wall, head, roof, 0, dark, metal);
      if (f.len < 4) continue;
      const bays = Math.ceil(f.len / 4.8);
      for (let j = 1; j < bays; j++) {
        const u = f.len * j / bays;
        face(wall, foot, 13.1, 0.11, zinc, metal, u - 0.11, u + 0.11);
      }
      if (f.len > 14) {
        face(wall, 16.2, head - 2.8, 0.08, dark, [WallStyle.Louvre, 0.36, 2.4, 0], f.len * 0.16, f.len * 0.72);
        for (const y of [15, 20, 25]) face(wall, y, y + 0.16, 0.15, zinc, metal);
      }
    }
  }
  for (const ring of centreBridges(d, first)) {
    const low = foot + 0.8, high = CENTRE.ribbon - 0.65;
    for (const y of [foot, high]) cap(ring, y, -1);
    for (const y of [low, CENTRE.ribbon]) cap(ring, y, 1);
    for (const [i, f] of edgeFrames(ring).entries()) {
      if (i % 2) continue;
      const at = (u: number, y: number, offset = 0): Point => [f.ax + f.dx * u + f.nx * offset, base + y, f.az + f.dz * u + f.nz * offset];
      const n: Point = [f.nx, 0, f.nz];
      const beam = (a: number, b: number, y: number, z: number) => {
        wall.quad(at(a, y), at(b, y), at(b, z), at(a, z), n, [a, y, b, z], pearl, metal);
      };
      beam(0, f.len, foot, low);
      beam(0, f.len, high, CENTRE.ribbon);
      beam(0, f.len, low + 1.06, low + 1.17);
      const pitch = f.len / 5;
      for (let j = 0; j < 5; j++) {
        const a = j * pitch, b = a + pitch;
        const l = j % 2 ? b - 0.65 : a, r = j % 2 ? a : b - 0.65;
        for (const depth of [0, -0.55]) wall.quad(at(l, low, depth), at(l + 0.65, low, depth), at(r + 0.65, high, depth), at(r, high, depth),
          depth ? [-f.nx, 0, -f.nz] : n, [0, 0, 0.65, 6], pearl, metal);
        for (const w of [0, 0.65]) {
          const sign = w ? 1 : -1;
          wall.quad(at(l + w, low), at(r + w, high), at(r + w, high, -0.55), at(l + w, low, -0.55),
            [f.dx * sign, 0, f.dz * sign], [0, 0, 6, 0.55], zinc, metal);
        }
      }
    }
  }
}

/** Camber the kit's glass and steel together, leaving the post feet on the roof.
 * The high points stay at the measured canopy height. */
export function centreCamber(slot: Surface, start: number, anchor: readonly [number, number], foot: number) {
  for (let i = start; i < slot.pos.length; i += 3) {
    const x = slot.pos[i]! - anchor[0], z = slot.pos[i + 2]! - anchor[1];
    if (slot.pos[i + 1]! > foot + 1) slot.pos[i + 1]! -= 0.29 * (1 + Math.cos((x + z) / 10));
  }
}
