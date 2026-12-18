import { prismRings, type MiamiBlockout } from './blockout';
import type { HeroSolid } from './deco-facade';

type Pt = [number, number];
export const EAST_PART = 'pt-w813418712';
export const REACH_PART = 'pt-w813418713';
export const RISE_PART = 'pt-w813418717';

// The named parts' offsets in the MI3 bake. The tower table test checks these against the part IDs.
// The final three rings are #2048's street cuts, including the returns on each side of both roads.
export const CENTRE = { east: 3, reach: 4, rise: 8, canopy: 6, wings: [9, 10, 11], ribbon: 14 } as const;

/** A shallow incline over the last three residential storeys. Keep the original
 * four corners up to the shoulder, then draw one end back towards the roof window.
 * Rise's west view shows the lower north end, Reach's east view the lower south. */
export function centreRake(ring: readonly (readonly [number, number])[], roof: number, rise: boolean) {
  const [a, b, c, d] = ring;
  if (!a || !b || !c || !d || ring.length !== 4) throw new Error('Recheck City Centre residential roof plan');
  const fraction = 0.41;
  const inset = (p: readonly number[], q: readonly number[]): Pt =>
    [p[0]! + fraction * (q[0]! - p[0]!), p[1]! + fraction * (q[1]! - p[1]!)];
  const topRing: Pt[] = rise
    ? [inset(a, b), [...b], [...c], inset(d, c)]
    : [[...a], inset(b, a), inset(c, d), [...d]];
  return { topRing, fraction, shoulder: roof - (rise ? 10.5 : 10.8) };
}

/** Floor 40 of the hotel's 41 levels. The glass room is pulled back from all four
 * edges. Its roof contains the survey sample. The long east end is a clear deck. */
export function eastGarden(ring: readonly (readonly [number, number])[], roof: number) {
  const [a, b, c, d] = ring;
  if (!a || !b || !c || !d || ring.length !== 4) throw new Error('Recheck EAST roof plan');
  const at = (u: number, v: number): Pt => [0, 1].map(i =>
    (a[i]! * (1 - u) + b[i]! * u) * (1 - v) + (d[i]! * (1 - u) + c[i]! * u) * v) as Pt;
  const box = (u: number, v: number, end: number, back: number) => [at(u, v), at(end, v), at(end, back), at(u, back)];
  return {
    deck: roof - 3.82, room: box(0.08, 0.17, 0.62, 0.82), at,
    rail: [box(0, 0, 1, 1), box(0.004, 0.014, 0.996, 0.986)],
  };
}

/** Bound the bridges by the cut edges of the three support rings. No world-space anchors. */
export function centreBridges(d: Pick<MiamiBlockout, 'prismRing' | 'ringStart' | 'xz'>, first: number): Pt[][] {
  const [west, south, north] = CENTRE.wings.map(k => prismRings(d, first + k)[0]!);
  return [
    [west![11]!, south![21]!, south![20]!, west![12]!],
    [south![13]!, north![12]!, north![11]!, south![14]!],
  ];
}

export function centreSolids(d: MiamiBlockout, b: number): HeroSolid[] {
  const first = d.buildingPrism[b]!;
  const deck = d.prismTop[first]!, under = d.prismBottom[first]!;
  const solids: HeroSolid[] = [];
  for (const k of CENTRE.wings) {
    solids.push({ kind: 'mass', rings: prismRings(d, first + k), y0: -0.5, y1: deck });
  }
  for (const ring of centreBridges(d, first)) {
    solids.push({ kind: 'deck', rings: [ring], y0: under, y1: under + 0.8 },
      { kind: 'canopy', rings: [ring], y0: CENTRE.ribbon - 0.65, y1: CENTRE.ribbon });
  }
  for (let i = 1; i < CENTRE.wings[0]; i++) {
    const p = first + i, rings = prismRings(d, p), top = d.prismTop[p]!;
    if (i === CENTRE.east) {
      const garden = eastGarden(rings[0]!, top);
      solids.push({ kind: 'mass', rings, y0: d.prismBottom[p]!, y1: garden.deck },
        { kind: 'rail', rings: garden.rail, y0: garden.deck, y1: garden.deck + 1.08 },
        { kind: 'roofbox', rings: [garden.room], y0: garden.deck, y1: top });
    } else if (i === CENTRE.rise || i === CENTRE.reach) {
      const { shoulder, topRing } = centreRake(rings[0]!, top, i === CENTRE.rise);
      solids.push({ kind: 'mass', rings, y0: d.prismBottom[p]!, y1: shoulder },
        { kind: 'crown', rings, topRing, y0: shoulder, y1: top });
    } else if (i === CENTRE.canopy) {
      // Replace the solid seven-metre canopy volume with a single thin trellis envelope.
      solids.push({ kind: 'canopy', rings, y0: top - 0.75, y1: top });
    } else {
      solids.push({ kind: 'mass', rings, y0: d.prismBottom[p]!, y1: top });
    }
  }
  return solids;
}
