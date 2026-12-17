import { miamiToLocal, SOUTH_BEACH_AREA } from '@game/shared';
import { OdLine, oceanDriveWestKerbAt, OCEAN_DRIVE_SECTION as section, OCEAN_DRIVE_STREET_INPUT as street } from '@game/shared/miami-ocean-drive-street';

// Extend the hotel district through South Pointe for the near curb batch.
export const SOUTH_BEACH_STREETS = { ...SOUTH_BEACH_AREA, south: SOUTH_BEACH_AREA.south + 900 };

type Point = readonly [number, number];
const line = new OdLine(street.oneWay);

/** #1220. The base ribbon stops at the travel lane. Extend the sidewalk
 * origins to the actual asphalt edges, including the parking tapers. Use
 * those same edges when cutting gaps into the intersecting streets. */
export function oceanDriveEdges(a: Point, b: Point, c: Point, d: Point, width: number) {
  const twoWay = Math.abs(width - street.twoWayWidth) < 0.01;
  const station = (p: Point, q: Point) => {
    const { x, z } = miamiToLocal((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    const [x0, z0] = street.twoWay[0]!;
    return twoWay ? Math.hypot(x - x0, z - z0) : line.project(x, z).s;
  };
  const start = station(a, b), end = station(d, c);
  const cycleEnd = street.cycle[1];
  const breaks = twoWay ? [section.westTaper] : [cycleEnd, cycleEnd + section.westTaper];
  const cuts = [start, ...breaks.filter((s) => s > start + 0.01 && s < end - 0.01), end];
  const spans = [];
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1]!, hi = cuts[i]!;
    const edge = (s: number, first: boolean): Point => {
      const t = (s - start) / (end - start);
      // The two-way block is digitised northbound, the rest southbound.
      const west = first !== twoWay;
      const half = width / 2;
      const reach = twoWay
        ? (west ? half + (section.westKerb - half) * Math.max(0, 1 - s / section.westTaper) : half)
        : west ? oceanDriveWestKerbAt(s, cycleEnd) : lo < cycleEnd ? -section.eastKerb : half;
      const u = 0.5 + (first ? -reach : reach) / width;
      const x = a[0] + (b[0] - a[0]) * u, z = a[1] + (b[1] - a[1]) * u;
      return [x + (d[0] + (c[0] - d[0]) * u - x) * t, z + (d[1] + (c[1] - d[1]) * u - z) * t];
    };
    // Historical west section (clear path plus café band) ends at 14th Place.
    // The park-side walk continues to 15th. West of the two-way block use the tertiary default.
    const depths = twoWay ? [3.2004, 2] : [1.8288 + 2.5908, 3.2004];
    spans.push({ a: edge(lo, true), b: edge(lo, false), c: edge(hi, false), d: edge(hi, true), depths });
  }
  return spans;
}
