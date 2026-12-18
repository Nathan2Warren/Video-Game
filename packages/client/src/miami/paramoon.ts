import { edgeFrames, offsetRing, type TowerShaft } from '@game/shared/miami-towers';
import type { ShaftPrism } from './shaft-kit';

type Pt = readonly [number, number];
export const PARAMOON = 'dt-w992535952';
// Fraction of the north–south span left open at the head of the oval.
export const NORTH_OPENING = 0.068;
export const GALLERY_END = 0.28;
// Negative look2.z codes reserve the coated-glass branch of the shared
// material. The ordinary silvered balcony coating uses -1.
export const CityGlass = { Silver: -2, Cobalt: -3, Gallery: -4 } as const;
export type GlassCode = (typeof CityGlass)[keyof typeof CityGlass];
// The published standard plans include 11 ft and 14 ft outdoor rooms.
// Use the smaller module on the stacks. The record gives the projection
// beyond the survey line, so the rest must come from the recessed doors.
export const TERRACE_M = 11 * 0.3048;

export function crestProfile(ring: readonly Pt[]) {
  const z = ring.map((p) => p[1]);
  const north = Math.min(...z), south = Math.max(...z);
  const fraction = edgeFrames(ring).map((w) => (w.az + w.len * w.dz / 2 - north) / (south - north));
  const tips = ring.filter((_, i) => (fraction[i]! < NORTH_OPENING) !==
    (fraction[(i + ring.length - 1) % ring.length]! < NORTH_OPENING));
  if (tips.length !== 2) throw new Error('Expected two ends of the Paramoon glass screen');
  const peak = Math.min(tips[0]![1], tips[1]![1]);
  // The screen ends before the north edge of the surveyed roof. Keep
  // climbing into the last mullion, with no horizontal run at the tip.
  const height = (z: number) => {
    const t = Math.min(1, Math.max(0, (z - peak) / (south - peak)));
    return 213.06 - t * (24 - t * (30.4 - 28.1 * t));
  };
  return { fraction, tips, height, north, middle: (north + south) / 2 };
}

// Break the long east and west faces at the edges of the blue centre curtain
// and the paired balcony stacks. Keep every corner of the survey in place.
function bays(outline: Pt[], centre: number): Pt[] {
  const result: Pt[] = [];
  for (const [i, p] of outline.entries()) {
    result.push(p);
    const [x, z] = p, [x1, z1] = outline[(i + 1) % outline.length]!;
    if (z === z1) continue;
    const cuts = [-35, -15, -5, 5, 15, 35];
    if (z1 < z) cuts.reverse();
    for (const cut of cuts) {
      const t = centre + cut;
      if (t > Math.min(z, z1) + 0.25 && t < Math.max(z, z1) - 0.25) {
        result.push([x + (x1 - x) * (t - z) / (z1 - z), t]);
      }
    }
  }
  return result;
}

function normals(ring: Pt[]) {
  const walls = edgeFrames(ring);
  const foot = walls.map((w, k) => {
    const prev = walls[(k + walls.length - 1) % walls.length]!;
    const x = w.nx + prev.nx, z = w.nz + prev.nz;
    const length = Math.hypot(x, z);
    return length > 0.01 ? [x / length, 0, z / length] : [w.nx, 0, w.nz];
  });
  return { foot, head: foot };
}

function terraces(pr: ShaftPrism, centre: number, projection: number): ShaftPrism {
  const rim = bays(pr.rings[0]!, centre);
  const walls = edgeFrames(rim);
  const distance = walls.map((w) => Math.abs(w.az + w.dz * w.len / 2 - centre));
  const balcony = distance.map((d) => (d >= 5 && d < 15) || d > 35);
  const setback = TERRACE_M - projection;
  const inset = offsetRing(rim, -setback);
  const smooth = normals(rim).foot;
  const ring: Pt[] = [], coatings: GlassCode[] = [], foot: number[][] = [];
  let faces = '';
  const add = (p: Pt, normal: number[], face: string, cobalt = false) => {
    ring.push(p);
    foot.push(normal);
    faces += face;
    coatings.push(cobalt ? CityGlass.Cobalt : CityGlass.Silver);
  };
  // An inside corner of a run is mitred. At either end, a return connects
  // its sliding doors to the flush glazing. Keep that sharp edge out of the
  // normals used for the curved mirror next door.
  for (const [i, p] of rim.entries()) {
    const prev = (i + rim.length - 1) % rim.length;
    if (balcony[i] === balcony[prev]) {
      add(balcony[i] ? inset[i]! : p, smooth[i]!, balcony[i] ? 'F' : 'P', distance[i]! < 5);
    } else {
      const w = walls[balcony[i] ? i : prev]!;
      const back: Pt = [p[0] - w.nx * setback, p[1] - w.nz * setback];
      add(balcony[i] ? p : back, smooth[i]!, 'S');
      add(balcony[i] ? back : p, smooth[i]!, balcony[i] ? 'F' : 'P', distance[i]! < 5);
    }
  }
  return { ...pr, rings: [ring], terraceRim: rim, faces, coatings, silvered: { foot, head: foot }, depths: ring.map(() => TERRACE_M) };
}

export function paramoonShaft(prisms: ShaftPrism[], shaft: TowerShaft): ShaftPrism[] {
  const sky = prisms[5];
  if (!sky) return prisms;
  const z = sky.rings[0]!.map((p) => p[1]);
  const centre = (Math.min(...z) + Math.max(...z)) / 2;
  return prisms.map((pr, i) => {
    if (i === 3 || i === 4) return terraces(pr, centre, shaft.depthM);
    const outline = pr.rings[0]!;
    if (i === 5) {
      const north = Math.min(...z), span = Math.max(...z) - north;
      const coatings = edgeFrames(outline).map((w) => {
        const t = (w.az + w.dz * w.len / 2 - north) / span;
        return t < 0.14 || t >= GALLERY_END ? CityGlass.Cobalt : CityGlass.Gallery;
      });
      return { ...pr, coatings, silvered: normals(outline) };
    }
    if (i > 0) return { ...pr, raised: false };
    // Recess the penthouse glazing behind the exposed upper galleries.
    const ring = offsetRing(outline, -1.22);
    return { ...pr, raised: false, rings: [ring], coatings: ring.map(() => CityGlass.Gallery), silvered: normals(ring) };
  });
}
