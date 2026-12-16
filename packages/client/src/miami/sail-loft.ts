import { sailPieces, type TowerShaft } from '@game/shared/miami-towers';
import type { ShaftPrism } from './shaft-kit';

/** Bisect adjacent unit normals so the reflected image wraps the rounded ends without facets. */
function bend(ring: [number, number][]): number[][] {
  const edges = ring.map(([x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length]!;
    const len = Math.hypot(u - x, v - z);
    return [(v - z) / len, (x - u) / len] as const;
  });
  return edges.map(([x, z], i) => {
    const [u, v] = edges[(i + edges.length - 1) % edges.length]!;
    const len = Math.hypot(x + u, z + v);
    return [(x + u) / len, 0, (z + v) / len];
  });
}

/** One physical storey per prism. Render all trim in the skin, including at skyline distances. */
export function sailLoft(ring: [number, number][], shaft: TowerShaft): ShaftPrism[] {
  const loft = shaft.loft!;
  const colour = { rim: loft.rim.colour, frame: loft.frame.colour, canopy: '#ecece1', pool: '#399ea9', screen: '#28323a', louvre: '#68747b', shade: '#ebe9de' };
  return sailPieces(ring, { ...shaft, loft }).map(({ ring, cap, top, from, openTop, depths, finish, floor }) => ({
    rings: [ring],
    topRing: cap,
    top,
    from,
    openTop,
    raised: !!finish,
    faces: (finish ? 'S' : 'F').repeat(ring.length),
    ...(finish ? { finish: colour[finish] } : {
      depths: depths!,
      silvered: { foot: bend(ring), head: bend(cap) },
      parapetAt: shaft.roofM,
      levels: floor ? [from] : [],
      // Put the thin partitions in the troughs between the projecting bays.
      dividers: depths!.map((v, i, a) => v < shaft.depthM - 0.1 && v < a[(i + a.length - 1) % a.length]! && v <= a[(i + 1) % a.length]!),
    }),
  }));
}
