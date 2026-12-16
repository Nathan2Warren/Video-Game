import { edgeFrames, type EdgeFrame, type TowerShaft } from '@game/shared/miami-towers';
import type { ShaftPrism } from './shaft-kit';

// Photo estimates for Met 1 and the Port hotel only. All distances follow a surveyed wall.
type Point = readonly [number, number];
function along(f: EdgeFrame, u: number, depth = 0): Point {
  return [f.ax + u * f.dx + depth * f.nx, f.az + u * f.dz + depth * f.nz];
}

/** A return with a real underside, in the shaft's own tile and destruction range. */
function returnPanel(f: EdgeFrame, a: number, b: number, from: number, top: number, depth: number, finish: string): ShaftPrism {
  const ring = [along(f, a, -0.04), along(f, b, -0.04), along(f, b, depth), along(f, a, depth)];
  return { rings: [ring], from, top, finish, raised: true, faces: 'SSSS' };
}

/** The two wings meet at the round bay. Split the long walls into stacks so balconies
 * stop at the shear walls, including in the flat skin beyond the near detail range. */
export function metOneShaft(prisms: ShaftPrism[], shaft: TowerShaft): ShaftPrism[] {
  const wing = prisms.find(p => p.rings[0]?.length === 9);
  const drum = prisms.find(p => p.rings[0]?.length === 26);
  if (!wing || !drum) return prisms;
  const edges = edgeFrames(wing.rings[0]!);
  const ring: Point[] = [];
  let faces = '';
  const white = shaft.colours.frame;
  const returns: ShaftPrism[] = [];
  // Fractions along the wing from its free end to the elbow. Each stack has one
  // treatment from podium to parapet. W has punched openings, P full-height glass.
  const outside = [0, 0.055, 0.18, 0.235, 0.32, 0.395, 0.44, 0.57, 0.61, 0.70, 0.75, 0.875, 0.93, 1];
  const inside = [0, 0.065, 0.235, 0.315, 0.42, 0.51, 0.55, 0.70, 0.76, 0.84, 1];
  for (const [i, f] of edges.entries()) {
    const inner = i === 0 || i === 7;
    const end = i === 1 || i === 6;
    const cuts = inner ? inside : end ? [0, 0.19, 0.40, 0.61, 0.78, 1] : f.len > 40 ? outside : [0, 1];
    const finish = inner ? 'SFPWSPSFSF' : end ? 'SWSWS' : f.len > 40 ? 'SFPSWPSFSPSFW' : i === 8 ? 'F' : 'W';
    const reverse = i === 0 || i === 4;
    for (let j = 0; j < cuts.length - 1; j++) {
      const k = reverse ? cuts.length - j - 2 : j;
      const a = (reverse ? 1 - cuts[k + 1]! : cuts[k]!) * f.len;
      const b = (reverse ? 1 - cuts[k]! : cuts[k + 1]!) * f.len;
      const role = finish[k]!;
      ring.push(along(f, a));
      faces += role;
      if (role !== 'S') continue;
      // The projecting white blades step up at the ends. Even the highest stops
      // short of the measured cylindrical enclosure. No change to the roof plate.
      const rise = end ? (k === 2 ? 4.1 : 1.7) : k === 0 ? 2.65 : k === 3 || k === 4 ? 3.8 : 0;
      returns.push(returnPanel(f, a, b, wing.from, Math.min(drum.top, wing.top + rise), rise ? 1.9 : 1.05, white));
    }
  }
  return [...prisms.map(p => p === wing ? { ...p, faces, rings: [ring] } : p), ...returns];
}

/** The terracotta courses wrap onto NE 4th. The top row has thinner divisions
 * than the rooms below, with deep sill returns on the northeast corner. */
export function portHotelShaft(prisms: ShaftPrism[], shaft: TowerShaft): ShaftPrism[] {
  const hotel = prisms[0];
  if (!hotel || hotel.rings[0]?.length !== 8) return prisms;
  const out = [...prisms];
  const { floorM, bandM, colours } = shaft;
  const { top, from } = hotel;
  const cornice = top - floorM;
  for (const [i, f] of edgeFrames(hotel.rings[0]).entries()) {
    if (i > 2) continue;
    const n = Math.round(f.len / (i === 1 ? 4.45 : 3.5));
    for (let j = 1; j < n; j++) {
      const u = j * f.len / n;
      out.push(returnPanel(f, u - 0.32, u + 0.32, from, cornice - bandM, 0.15, colours.frame));
    }
    for (const [bottom, height, depth] of [[from, 1.02, 0.58], [cornice - bandM, bandM, 0.25], [top - 0.84, 0.84, 0.18]] as const) {
      out.push(returnPanel(f, -0.09, f.len + 0.09, bottom, bottom + height, depth, colours.spandrel));
    }
    if (i === 0) continue;
    const u = i === 1 ? f.len : 0;
    out.push(returnPanel(f, Math.max(0, u - 0.54), Math.min(f.len, u + 0.54), from, cornice, 0.23, colours.spandrel));
    for (let level = 1; level < shaft.floors; level++) {
      const y = from + level * floorM;
      out.push(returnPanel(f, Math.max(0, u - 4.65), Math.min(f.len, u + 4.65), y - 0.17, y + 0.07, 0.61, colours.frame));
    }
  }
  return out;
}
