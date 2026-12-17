import { FERRY_DOCKS } from '../ferries';
import type { CoastPiece } from './coast-data';
import { MIAMI_LANDS, miamiCoastReady, setMiamiCoast } from './lands';
import * as museumWalls from './museum-seawall';
import { mooringGaps } from './harbour';

/**
 * Bringing in Miami's coast: the rings (coast-data.ts) and the seawall gaps where the crossings land (crossings-data.ts
 * COAST_LANDINGS). Lazy, like the data it decodes (`@game/shared/miami-crossings-code`): only lands.ts's small table and
 * its hulls sit in the client's entry chunk.
 */

/** A piece's ring, decoded from decimetre steps (coast-data.ts) to world metres. */
export function decodeCoastRing(piece: CoastPiece): [number, number][] {
  const d = piece.d.split(',').map(Number);
  const ring: [number, number][] = [];
  let x = d[0]!;
  let z = d[1]!;
  ring.push([x / 10, z / 10]);
  for (let k = 2; k + 1 < d.length; k += 2) {
    x += d[k]!;
    z += d[k + 1]!;
    ring.push([x / 10, z / 10]);
  }
  return ring;
}

/**
 * The coast's seawall edges at the crossings' landings (crossings-data.ts COAST_LANDINGS, baked against the same coast):
 * per land name, edge index to mode, 0 no seawall, 2 the parapet without its rail.
 */
export function decodeLandings(rows: readonly (readonly [string, string])[]): Map<string, ReadonlyMap<number, 0 | 2>> {
  const out = new Map<string, ReadonlyMap<number, 0 | 2>>();
  for (const [land, edges] of rows) {
    const m = new Map<number, 0 | 2>();
    for (const e of edges.split(',')) {
      const [i, mode] = e.split(':').map(Number);
      m.set(i!, mode === 2 ? 2 : 0);
    }
    out.set(land, m);
  }
  return out;
}

/**
 * A coast edge here can be nearly 200 m long. Split it at both sides of the walkway so only
 * the 3 m opening loses its wall. The original edge numbers in COAST_LANDINGS shift with it.
 */
function openFerryWalks(name: string, ring: [number, number][], gaps: Map<string, ReadonlyMap<number, 0 | 2>>): void {
  for (const dock of FERRY_DOCKS) {
    if (!dock.zone) continue;
    const [walk] = dock.deck;
    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[(i + ring.length - 1) % ring.length]!;
      const [x1, z1] = ring[i]!;
      if (Math.min(z0, z1) >= walk.north || Math.max(z0, z1) <= walk.south) continue;
      const xAt = (z: number) => x0 + (x1 - x0) * ((z - z0) / (z1 - z0));
      const a = z0 < z1 ? walk.north : walk.south;
      const b = z0 < z1 ? walk.south : walk.north;
      if (Math.min(xAt(a), xAt(b)) < walk.west || Math.max(xAt(a), xAt(b)) > walk.east) continue;
      // Miami Beach already has an open edge at the causeway landing.
      if (gaps.get(name)?.get(i) === 0) break;
      ring.splice(i, 0, [xAt(a), a], [xAt(b), b]);
      const shifted = new Map<number, 0 | 2>();
      for (const [edge, mode] of gaps.get(name) ?? []) {
        if (edge <= i) shifted.set(edge, mode);
        if (edge >= i) shifted.set(edge + 2, mode);
      }
      shifted.set(i + 1, 0);
      gaps.set(name, shifted);
      break;
    }
  }
}

/**
 * Gives every Miami land its real ring, from coast-data.ts (`import { COAST_PIECES } from '@game/shared/miami-coast'`), and
 * its seawall's gaps where the crossings land (`import { COAST_LANDINGS } from '@game/shared/miami-crossings'`).
 * Idempotent; call it before anything builds Miami's ground, walls or colliders. The boxes don't move (the table's box is
 * the ring's), only the outline does, and every cache of a ring's grid or triangles is keyed by the ring itself. The gaps
 * are set with the rings, so nothing ever sees a ring without its gaps.
 */
export function provideMiamiCoast(pieces: readonly CoastPiece[], landings: readonly (readonly [string, string])[]): void {
  if (miamiCoastReady()) return;
  if (pieces.length !== MIAMI_LANDS.length) throw new Error('Miami coast data does not match its lands table');
  const gaps = decodeLandings(landings);
  for (const name of gaps.keys()) if (!MIAMI_LANDS.some((l) => l.name === name)) throw new Error(`Miami landings name no land ${name}`);
  const rings = pieces.map((p, i) => {
    if (p.name !== MIAMI_LANDS[i]!.name) throw new Error(`Miami coast data out of order at ${p.name}`);
    const ring = decodeCoastRing(p);
    openFerryWalks(p.name, ring, gaps);
    return Object.freeze(ring);
  });
  // Docks meet the walls (Miami Beach Marina's, marina.ts; Miamarina's and the river's, harbour.ts): the rail opens
  // over those edges, the parapet stands, and a gangway climbs over it. A crossing's own gap on the same edge wins.
  const byName = (name: string) => {
    const i = MIAMI_LANDS.findIndex((l) => l.name === name);
    return i >= 0 ? rings[i] : undefined;
  };
  for (const [name, docks] of mooringGaps(byName)) {
    const merged = new Map<number, 0 | 2>(docks);
    for (const [edge, mode] of gaps.get(name) ?? []) merged.set(edge, mode);
    gaps.set(name, merged);
  }
  setMiamiCoast(Object.freeze(rings), Object.freeze(MIAMI_LANDS.map((l) => gaps.get(l.name))), museumWalls);
}
