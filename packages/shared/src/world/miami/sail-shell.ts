import { MASSING_FOOT, prismCap, ringArea2 } from './blockout';
import { SAIL_DIMENSIONS as dims } from './sail-profile-data';
import { sailPieces, sailOffset, type SailPiece } from './sail-profile';

type Point = [number, number];
export interface SailSurface {
  vertices: number[];
  indices: number[];
  trim: boolean;
}

/** One span between successive changes of slope. No wall joins the two sides of a setback. */
export function sailSpans(outline: Point[], coarse: boolean, pieces = sailPieces(outline, dims)): SailPiece[] {
  const out: SailPiece[] = [{ ring: outline, cap: outline, from: MASSING_FOOT, top: dims.fromM, openTop: false }];
  const breaks = new Set(dims.loft.profile.map((p) => p.k));
  for (let i = 0; i < dims.floors;) {
    let j = i + 1;
    while (!breaks.has(j) && pieces[j - 1]!.openTop) j++;
    const a = pieces[i]!, b = pieces[j - 1]!;
    const sample = (r: Point[]) => coarse ? r.filter((_, k) => k % 3 === 0) : r;
    out.push({ ring: sample(a.ring), cap: sample(b.cap), from: a.from, top: b.top, openTop: b.openTop });
    i = j;
  }
  out.push(...pieces.slice(dims.floors).filter((p) => !coarse || (p.finish !== 'shade' && p.finish !== 'louvre')));
  return out;
}

/** Local heights. The world origin and ground offset are applied by the owning tile.
 * Horizontal balcony slabs are solid, but the air between them out to the rail is free. */
export function sailSurfaces(outline: Point[], coarse = false): SailSurface[] {
  const out: SailSurface[] = [];
  const pieces = sailPieces(outline, dims);
  for (const { ring, cap, from, top, finish, openTop } of sailSpans(outline, coarse, pieces)) {
    const vertices: number[] = [], indices: number[] = [];
    const n = ring.length, positive = ringArea2(ring) > 0;
    for (let i = 0; i < n; i++) {
      vertices.push(ring[i]![0], from, ring[i]![1], cap[i]![0], top, cap[i]![1]);
      const a = i * 2, b = (i + 1) % n * 2;
      if (positive) indices.push(a, a + 1, b + 1, a, b + 1, b);
      else indices.push(a, b + 1, a + 1, a, b, b + 1);
    }
    if (!openTop) for (const v of prismCap([cap]).tris) indices.push(v * 2 + 1);
    if (finish) for (const v of [...prismCap([ring]).tris].reverse()) indices.push(v * 2);
    out.push({ vertices, indices, trim: finish === 'rim' || finish === 'frame' || finish === 'screen' });
  }
  if (!coarse) {
    for (const { ring, from, depths, floor } of pieces) {
      if (!floor || !depths) continue;
      const vertices: number[] = [], indices: number[] = [];
      for (let i = 0; i < ring.length; i++) {
        const [x, z] = sailOffset(ring, i, depths[i]!);
        vertices.push(ring[i]![0], from, ring[i]![1], x, from, z);
        const a = i * 2, b = (i + 1) % ring.length * 2;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
      out.push({ vertices, indices, trim: false });
    }
  }
  return out;
}
