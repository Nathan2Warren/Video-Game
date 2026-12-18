import { edgeFrames, pointInRing, SHAFT_PARAPET_M, type CrownProfile } from '@game/shared/miami-towers';
import { CROWN_TIER, rect } from '../skyline-towers';
import type { ShaftPrism } from './shaft-kit';

type Point = readonly [number, number];
type Ring = Point[];

/** An inscribed disc, including on concave roofs and around courtyards. The plant fits inside it. */
export function roofSeat(rings: readonly Ring[]) {
  const outline = rings[0]!;
  const edges = rings.flatMap(edgeFrames);
  const xs = outline.map(([x]) => x), zs = outline.map(([, z]) => z);
  const left = Math.min(...xs), back = Math.min(...zs);
  const w = Math.max(...xs) - left, d = Math.max(...zs) - back;
  let best = { x: 0, z: 0, radius: 0 };
  for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) {
    const x = left + w * i / 6, z = back + d * j / 6;
    if (!pointInRing(outline, x, z) || rings.some((r, k) => k > 0 && pointInRing(r, x, z))) continue;
    let radius = Infinity;
    for (const e of edges) {
      const a = x - e.ax, b = z - e.az;
      const t = Math.max(0, Math.min(e.len, a * e.dx + b * e.dz));
      radius = Math.min(radius, Math.hypot(a - t * e.dx, b - t * e.dz));
    }
    if (radius > best.radius) best = { x, z, radius };
  }
  return best;
}

/** Reserve space *inside* the authored silhouette. No second mesh, footprint, height source or collision shape.
 * The caller passes fresh shaft prisms. Custom multi-volume tops keep their own shapes. */
export function crownPrisms(body: ShaftPrism, roof: number, profile: CrownProfile): ShaftPrism[] {
  const { kind, beacon } = profile;
  const pieces: ShaftPrism[] = [];
  const ring = body.rings[0]!;
  // A tapered top (the octagonal demo tower) has less room for the recessed plant than its foot.
  const seat = roofSeat(kind === 'flat' && body.topRing ? [body.topRing, ...body.rings.slice(1)] : body.rings);
  const { x, z } = seat;
  const place = (r: readonly Point[], u = 0, v = 0): Ring => r.map(([a, b]) => [a + x + u, b + z + v]);
  const solid = (plan: Ring, from: number, top: number, finish: string): ShaftPrism => {
    const p = { rings: [plan], from, top, finish, raised: false, faces: 'S'.repeat(plan.length) };
    pieces.push(p);
    return p;
  };
  const pale = '#dedfd9', zinc = '#929fa3';
  const beaconAt = (top: number, u = 0) => {
    solid(place(rect(0.68, 0.68), u), top - 0.55, top, '#d93428').beacon = true;
  };
  if (kind === 'spire' || kind === 'mast') {
    const tip = roof + profile.riseM!;
    const end = beacon ? tip - 0.55 : tip;
    const shoulder = roof + (end - roof) * 0.64;
    // A 0.86 m aerial disappears at 1.5 km. Use the full mast housing, always within its roof seat.
    const square = (width: number) => {
      const side = Math.min(width, seat.radius * 1.35);
      return place(rect(side, side));
    };
    if (kind === 'spire') {
      solid(square(10), roof, shoulder, pale).topRing = square(3.4);
      solid(square(2.8), shoulder, end, zinc).topRing = square(0.8);
    } else solid(square(3.2), roof, end, pale);
    if (beacon) beaconAt(tip);
    return pieces;
  }

  if (kind === 'flat') {
    if (seat.radius < 2) return pieces;
    // The deck is recessed within the parapet. A hollow louvred screen encloses the air handler and two fan wells.
    const r = Math.min(15, seat.radius * 0.92);
    const deck = roof - 2 * SHAFT_PARAPET_M;
    body.roofWell = place(rect(1.54 * r, 0.96 * r));
    // The inside of the well *is* the screen wall. Paint the two fan grilles on one cooling bank.
    const screen = solid(body.roofWell, deck, roof, '#819095');
    screen.well = true;
    solid(place(rect(0.5 * r, 0.72 * r), -0.39 * r), deck, roof - (beacon ? 0.55 : 0.15), zinc);
    const bank = solid(place(rect(0.44 * r, 0.84 * r), 0.3 * r), deck, roof - 0.1, pale);
    bank.fans = { x: x + 0.3 * r, z, radius: 0.21 * r };
    if (beacon) beaconAt(roof, -0.39 * r);
    return pieces;
  }

  const scale = (k: number, shift = 0): Ring => ring.map(([a, b]) => [x + (a - x) * k + shift, z + (b - z) * k]);
  const span = Math.max(...ring.map(([a]) => a)) - Math.min(...ring.map(([a]) => a));
  const room = roof - body.from;
  if (kind === 'stepped') {
    const tiers = profile.tiersM ?? [CROWN_TIER, CROWN_TIER, CROWN_TIER];
    const height = tiers.reduce((a, b) => a + b, 0);
    if (height >= room) throw new Error('Crown tiers reach below the shaft');
    let y = body.top = roof - height;
    tiers.forEach((h, i) => {
      const plan = scale(1 - 0.64 * (i + 1) / tiers.length);
      pieces.push({ rings: [plan], from: y, top: y + h, raised: false, faces: 'P'.repeat(plan.length) });
      y += h;
    });
  } else if (kind === 'canted') {
    const edge = Math.max(...ring.map(([a]) => a));
    const rise = Math.min(0.2 * room, span * 0.46);
    body.top = roof - rise - 1;
    body.openTop = true;
    const blade = solid(ring, body.top, roof, pale);
    blade.slope = { edge, gradient: rise / span };
  } else {
    // Cross sections of a swept sail or the quarter-circle return of a pale metal lip.
    const sail = kind === 'sail';
    const h = Math.min(room * 0.42, sail ? span * 1.14 : span * 0.19);
    const count = sail ? 9 : 5;
    body.top = roof - h;
    body.openTop = true;
    let plan = ring;
    for (let i = 1; i <= count; i++) {
      const f = i / count;
      const k = sail ? 1 - 0.94 * f * f : 1 - 0.38 * (1 - Math.sqrt(1 - f * f));
      const next = scale(k, sail ? span * 0.42 * f : 0);
      const p = solid(plan, roof - h * (1 - (i - 1) / count), roof - h * (1 - f), sail && i < count ? '#7796a5' : pale);
      p.topRing = next;
      p.openTop = i < count;
      plan = next;
    }
  }
  return pieces;
}
