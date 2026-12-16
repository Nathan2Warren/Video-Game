import { prismRings, type MiamiBlockout } from './blockout';
import { sailSurfaces } from './sail-shell';
import type { TileBox } from './residency';

/** Pack adjacent pieces into budgeted tile parts. Only the first part owns the source prism.
 * All parts belong to the building's contiguous exclusion span, even across unload/reload. */
export interface SailBatch {
  vertices: Float64Array;
  indices: Uint32Array;
  box: TileBox;
}
const batches = new WeakMap<MiamiBlockout, SailBatch[]>();
export function sailBatches(d: MiamiBlockout, prism: number, limit: number): SailBatch[] {
  const cached = batches.get(d);
  if (cached) return cached;
  const out: SailBatch[] = [];
  let pos: number[] = [], idx: number[] = [];
  const flush = () => {
    if (!idx.length) return;
    const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (let i = 0; i < pos.length; i += 3) {
      box.west = Math.min(box.west, pos[i]!);
      box.east = Math.max(box.east, pos[i]!);
      box.north = Math.min(box.north, pos[i + 2]!);
      box.south = Math.max(box.south, pos[i + 2]!);
    }
    out.push({ vertices: Float64Array.from(pos), indices: Uint32Array.from(idx), box });
    pos = [];
    idx = [];
  };
  for (const { vertices, indices } of sailSurfaces(prismRings(d, prism)[0]!)) {
    let local = new Map<number, number>();
    for (const v of indices) {
      if (idx.length === 3 * limit) {
        flush();
        local = new Map();
      }
      let index = local.get(v);
      if (index === undefined) {
        index = pos.length / 3;
        local.set(v, index);
        pos.push(vertices[v * 3]!, vertices[v * 3 + 1]!, vertices[v * 3 + 2]!);
      }
      idx.push(index);
    }
  }
  flush();
  batches.set(d, out);
  return out;
}
