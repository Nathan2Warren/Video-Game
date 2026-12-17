import { blockoutBuildingAt, decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { miamiCellKey, miamiCellOf } from '../../../packages/shared/src/world/miami/grid';
import { type Pt, readLocal, readPlaced } from './data';

export interface Road {
  id: string; osm: string; name?: string; class: string; level?: number; oneway?: string;
  points: Pt[]; connectors: [number, number][]; widthM: number; link?: boolean;
  clipped?: boolean; tunnel?: boolean; tunnelAt?: Pt[]; bridge?: boolean; bridgeAt?: Pt[];
}
export const { items, meta } = readPlaced<{ items: Road[]; meta: { classDefaultsM: Record<string, { oneWay: number; twoWay: number }> } }>('streets.json');
const { ranges, meta: { rules } } = readLocal<{ ranges: { street: string; cw?: string }[]; meta: { rules: { drivable: string[] } } }>('deck-links.json');
export const motor = items.filter((r) => rules.drivable.includes(r.class) || r.class === 'unknown');
export const decks = new Set(ranges.filter((r) => r.cw).map((r) => r.street));
export const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
export function key(x: number, z: number) {
  const { cx, cz } = miamiCellOf(x, z);
  return miamiCellKey(cx, cz);
}

// Narrow the shipped point-in-building check to ground footprints in
// each cell, with enough overlap for the widest pad checked below.
const cells = new Map<number, (typeof data)[]>();
data.ids.forEach((id, b) => {
  const { buildingPrism, prismRing, ringStart, xz } = data;
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (let p = buildingPrism[b]!; p < buildingPrism[b + 1]!; p++) {
    if (data.prismBottom[p]! > 0) continue;
    const r = prismRing[p]!;
    for (let i = ringStart[r]!; i < ringStart[r + 1]!; i++) {
      const x = xz[2 * i]!, z = xz[2 * i + 1]!;
      west = Math.min(west, x);
      east = Math.max(east, x);
      north = Math.min(north, z);
      south = Math.max(south, z);
    }
  }
  if (!Number.isFinite(west)) return;
  const a = miamiCellOf(west - 10, north - 10), c = miamiCellOf(east + 10, south + 10);
  const building = { ...data, ids: [id], buildingPrism: buildingPrism.subarray(b, b + 2) };
  for (let x = a.cx; x <= c.cx; x++) for (let z = a.cz; z <= c.cz; z++) {
    const k = miamiCellKey(x, z);
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(building);
  }
});
export const wallAt = (x: number, z: number, pad: number) =>
  cells.get(key(x, z))?.find((d) => blockoutBuildingAt(d, x, z, pad) >= 0)?.ids[0];

export function measure({ points }: Road) {
  const dist = [0];
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1]!, [u, v] = points[i]!;
    dist.push(dist[i - 1]! + Math.hypot(x - u, z - v));
  }
  const length = dist.at(-1)!;
  function at(f: number): Pt {
    const s = f * length;
    let j = 1;
    while (j + 1 < dist.length && dist[j]! < s) j++;
    const a = points[j - 1]!, b = points[j]!;
    const t = (s - dist[j - 1]!) / (dist[j]! - dist[j - 1]!);
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }
  return { length, at };
}
