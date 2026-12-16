import { boatSpec } from '../../boat';
import { FERRY_DOCKS } from '../ferries';
import { CROSSING_BOX } from '../../physics';
import { beforeAll, describe, expect, it } from 'vitest';
import { WATER_LEVEL, coastWalls } from '../../water';
import { insideLand, polygonInside } from '../block';
import { provideMiamiCoast } from './coast-provide';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { crossingBoxes, decodeCrossings, miamiCrossings } from './crossings';
import { miamiToWorld } from './frame';
import { buildHarbour, harbourLayout, hullCorners, miamiMoorings, mooringPieces, quadsOverlap, RIVER_LANE, deckLandings, deckTriangles } from './harbour';
import { BRICKELL, DOWNTOWN_MIAMI, MIAMI_LANDS } from './lands';
import { DECK_TOP, GANGWAY_TOP, MOORED_HULLS, marinaLayout, type MarinaSlab } from './marina';
import { MIAMARINA_OUTLINE, MIAMARINA_PIERS, RIVER_BOX, RIVER_PIERS, RIVERWALK_FRONTS } from './marina-data';

beforeAll(() => provideMiamiCoast(COAST_PIECES, COAST_LANDINGS));

const world = (p: readonly [number, number]): [number, number] => {
  const w = miamiToWorld(p[0], p[1]);
  return [w.x, w.z];
};
const onLand = (x: number, z: number): boolean => MIAMI_LANDS.some((l) => insideLand(l, x, z));
const isRiver = (id: string): boolean => id.startsWith('river:') || id.startsWith('freighter:') || RIVER_PIERS.some(([osm]) => id.startsWith(`${osm}:`));

/** Distance from (x, z) to a closed ring's edges. */
function ringDistance(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i]!, ring[(i + 1) % ring.length]!];
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}

function slabCorners(s: MarinaSlab): [number, number][] {
  const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
  const [ux, uz] = [(s.x1 - s.x0) / len, (s.z1 - s.z0) / len];
  const [nx, nz] = [-uz * (s.width / 2), ux * (s.width / 2)];
  return [[s.x0 + nx, s.z0 + nz], [s.x1 + nx, s.z1 + nz], [s.x1 - nx, s.z1 - nz], [s.x0 - nx, s.z0 - nz]];
}

describe('Miamarina and the Miami River (#1511)', () => {
  it('draws every deck as its OSM pier polygon, exactly', () => {
    const { decks } = harbourLayout();
    const osm = [...MIAMARINA_PIERS.filter((p) => p[1] === 'deck').map((p) => [p[0], p[2]] as const), ...RIVER_PIERS];
    expect(decks.map((d) => d.id)).toEqual(osm.map(([id]) => id));
    decks.forEach((d, i) => expect(d.ring).toEqual(osm[i]![1].map(world)));
    // Miamarina's four piers are big polygons with their fingers drawn in.
    expect(decks.filter((d) => d.ring.length >= 30).length).toBe(4);
  });

  it('moors Miamarina\'s boats within its polygon plus 40 m, and the river\'s inside its stretch', () => {
    const { boats } = harbourLayout();
    const marina = MIAMARINA_OUTLINE.map(world);
    const bayside = boats.filter((b) => !isRiver(b.id));
    const river = boats.filter((b) => isRiver(b.id));
    expect(bayside.length).toBeGreaterThan(50);
    expect(river.length).toBeGreaterThan(60);
    for (const b of bayside) expect(polygonInside(marina, b.x, b.z) || ringDistance(marina, b.x, b.z) <= 40, b.id).toBe(true);
    const [w, n] = world([RIVER_BOX.west, RIVER_BOX.north]);
    const [e, s] = world([RIVER_BOX.east, RIVER_BOX.south]);
    // River pier boats may lie just past the box's east edge (the pier by the Brickell Avenue bridge).
    for (const b of river) expect(b.x > w - 1 && b.x < e + 60 && b.z > n - 1 && b.z < s + 1, `${b.id} ${b.x - w} ${b.z - n}`).toBe(true);
  });

  it('floats every boat at the waterline, off land, decks, slabs and other hulls', () => {
    const { boats, decks, slabs } = miamiMoorings();
    const harbour = new Set(harbourLayout().boats.map((b) => b.id));
    const slabQuads = slabs.filter((s) => Math.hypot(s.x1 - s.x0, s.z1 - s.z0) > 0.05).map(slabCorners);
    const hulls = boats.map((b) => hullCorners(b));
    const misses: string[] = [];
    boats.forEach((b, i) => {
      if (!harbour.has(b.id)) return;
      const waterline = b.y + MOORED_HULLS[b.model].draft * b.scale;
      if (Math.abs(waterline - WATER_LEVEL) > 0.1) misses.push(`${b.id} waterline ${waterline}`);
      const hull = hulls[i]!;
      if (hull.some(([x, z]) => onLand(x, z))) misses.push(`${b.id} on land`);
      for (const d of decks) {
        if (hull.some(([x, z]) => polygonInside(d.ring, x, z)) || d.ring.some(([x, z]) => polygonInside(hull, x, z))) misses.push(`${b.id} on deck ${d.id}`);
      }
      for (const q of slabQuads) if (quadsOverlap(hull, q)) misses.push(`${b.id} on a slab`);
      for (let j = i + 1; j < boats.length; j++) if (quadsOverlap(hull, hulls[j]!)) misses.push(`${b.id} hits ${boats[j]!.id}`);
    });
    expect(misses).toEqual([]);
  });

  it('never rafts two hulls side by side (a raft read as every boat doubled)', () => {
    const { boats } = harbourLayout();
    const abreast: string[] = [];
    for (let i = 0; i < boats.length; i++) {
      for (let j = i + 1; j < boats.length; j++) {
        const [a, b] = [boats[i]!, boats[j]!];
        if (Math.abs(Math.sin(a.yaw - b.yaw)) > 0.2) continue;
        // Offset along a's length and across its beam: rafted is touching beam to beam (with no deck between), overlapping
        // end to end. Boats either side of a finger have the deck and two ALONGSIDE gaps between them.
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const along = Math.abs(-Math.sin(a.yaw) * dx - Math.cos(a.yaw) * dz);
        const across = Math.abs(Math.cos(a.yaw) * dx - Math.sin(a.yaw) * dz);
        const halfLength = Math.min(MOORED_HULLS[a.model].halfLength * a.scale, MOORED_HULLS[b.model].halfLength * b.scale);
        const beams = (MOORED_HULLS[a.model].halfBeam * a.scale + MOORED_HULLS[b.model].halfBeam * b.scale);
        if (along < halfLength && across < beams + 1) abreast.push(`${a.id} beside ${b.id}`);
      }
    }
    expect(abreast).toEqual([]);
  });

  it(`keeps ${RIVER_LANE} m navigable alongside every river hull from bow to stern`, () => {
    const { boats, decks, slabs } = harbourLayout();
    const river = boats.filter((b) => isRiver(b.id));
    const boundaries = [BRICKELL.outline!, DOWNTOWN_MIAMI.outline!, ...decks.map((d) => d.ring), ...slabs.map(slabCorners)];
    const edges = boundaries.flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]!]));
    // The river also passes through the I-95 spans. Check actual zone
    // colliders, including a support completely inside the reserved strip.
    const supports = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA)).flatMap(crossingBoxes)
      .filter((box) => box.y - box.sy / 2 <= WATER_LEVEL && box.y + box.sy / 2 >= WATER_LEVEL)
      .map(({ x, z, yaw, sx, sz }) => {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]): [number, number] =>
          [x + (u * sx * c - v * sz * s) / 2, z + (u * sx * s + v * sz * c) / 2]);
      });
    expect(supports.length).toBeGreaterThan(0);
    const hulls = river.map((b) => hullCorners(b));
    expect(RIVER_LANE).toBeGreaterThanOrEqual(25);
    river.forEach((b, i) => {
      expect(supports.some((q) => quadsOverlap(hulls[i]!, q)), b.id).toBe(false);
      const clear = [-1, 1].some((side) => {
        // Extrude either long edge of the hull over the entire lane.
        const a = hulls[i]![side < 0 ? 0 : 1]!, d = hulls[i]![side < 0 ? 3 : 2]!;
        const out = ([x, z]: [number, number]): [number, number] =>
          [x + side * RIVER_LANE * Math.cos(b.yaw), z - side * RIVER_LANE * Math.sin(b.yaw)];
        const strip = [a, d, out(d), out(a)];
        return !strip.some(([x, z]) => onLand(x, z))
          && !edges.some((edge) => quadsOverlap(strip, edge))
          && !supports.some((q) => quadsOverlap(strip, q))
          && !hulls.some((other, j) => j !== i && quadsOverlap(strip, other));
      });
      expect(clear, b.id).toBe(true);
    });
  });

  it('keeps Riverwalk landings and the Brickell bridge fender clear and working vessels under both bascules', () => {
    const river = harbourLayout().boats.filter((b) => isRiver(b.id));
    const fronts = RIVERWALK_FRONTS.map((line) => line.map(world));
    expect(river.filter((b) => b.model === 'ss-minnow-iii')).toHaveLength(1);
    expect(river.some((b) => b.model === 'boat-freighter')).toBe(true);
    // Keel-to-top upper bounds of the source meshes in metres, Minnow on its 38 ft Paloma frame.
    const heights = { 'ss-minnow-iii': 5.9, 'boat-freighter': 16.66, 'boat-speedboat': 2.35, 'boat-rib': 2.78 };
    for (const b of river) {
      expect(b.id).not.toMatch(/^w992802528:/);
      const envelope = hullCorners(b, 4);
      expect(fronts.some((line) => line.some((p, i) => i > 0 && quadsOverlap(envelope, [line[i - 1]!, p]))), b.id).toBe(false);
      // Include the 16 cm light and top of the 5 cm heave in model space. The tighter of
      // water/bridges.json's published main clearances is South Miami Avenue at 6.401 m.
      expect(b.y - WATER_LEVEL + (heights[b.model] + 0.16 + 0.05) * b.scale, b.id).toBeLessThan(6.401);
    }
  });

  it('keeps both named departures clear to the fairway, between the fingers and away from the ferry', () => {
    const { slips, berths, decks, boats, slabs, ladders } = harbourLayout();
    const outline = MIAMARINA_OUTLINE.map(world);
    const ferry = FERRY_DOCKS.find((d) => d.id === 'bayside')!;
    const obstacles = [...boats.map((b) => hullCorners(b)), ...slabs.map(slabCorners), ...ferry.deck.map((d) =>
      [[d.west, d.north], [d.east, d.north], [d.east, d.south], [d.west, d.south]] as [number, number][]),
      hullCorners({ ...ferry.berth, model: 'boat-speedboat', scale: 1 }, 0.5)];
    expect(slips.map((s) => s.id)).toEqual(['Miamarina C1', 'Miamarina C2']);
    expect(berths.map((b) => b.slip)).toEqual(slips.map((s) => s.id));
    for (const [i, b] of berths.entries()) {
      const s = slips[i]!;
      expect(s.boat).toBeNull();
      const dock = decks.find((d) => d.id === s.dock)!;
      expect(ringDistance(dock.ring, s.x, s.z)).toBeLessThan(0.01);
      const { halfWidth, halfLength } = boatSpec(b);
      const side = halfWidth + 0.3;
      const end = halfLength + 16;
      const point = (across: number, along: number): [number, number] =>
        [b.x + s.nx * along + s.nz * across, b.z + s.nz * along - s.nx * across];
      // The full swept box, from the resting stern to the bow 16 m out.
      const run = [point(side, -halfLength), point(-side, -halfLength), point(-side, end), point(side, end)];
      for (const [x, z] of run) {
        expect(polygonInside(outline, x, z) || ringDistance(outline, x, z) <= 40).toBe(true);
        expect(onLand(x, z)).toBe(false);
      }
      for (const d of decks) {
        expect(d.ring.some((a, k) => quadsOverlap(run, [a, d.ring[(k + 1) % d.ring.length]!]))).toBe(false);
      }
      expect(obstacles.some((q) => quadsOverlap(q, run))).toBe(false);
      for (const l of ladders) {
        expect(polygonInside(run, l.x, l.z)).toBe(false);
        expect(ringDistance(run, l.x, l.z)).toBeGreaterThan(1);
      }
      obstacles.push(run);
    }
  });

  it('rebuilds identical moorings independently of the layout cache', () => {
    expect(buildHarbour()).toEqual(harbourLayout());
  });

  it('opens the wall rail where a deck lands, with a gangway pair over the parapet', () => {
    const { landings, slabs } = harbourLayout();
    expect(landings.length).toBeGreaterThanOrEqual(5);
    for (const land of [DOWNTOWN_MIAMI, BRICKELL]) {
      const walls = coastWalls(MIAMI_LANDS, land);
      const decks = [...MIAMARINA_PIERS.filter((p) => p[1] === 'deck').map((p) => [p[0], p[2]] as const), ...RIVER_PIERS];
      for (const l of deckLandings(land.outline!, decks)) expect(walls[l.edge], `${land.name} edge ${l.edge}`).not.toBe(1);
    }
    const gangways = slabs.filter((s) => s.kind === 'gangway');
    expect(gangways.length).toBe(landings.length * 2);
    for (let i = 0; i < gangways.length; i += 2) {
      expect(gangways[i]!.top).toBe(GANGWAY_TOP);
      expect(gangways[i + 1]!.top).toBe(DECK_TOP);
    }
  });

  it('gives each deck over the water a flat ground mesh at deck height, and keeps Miami Beach Marina\'s boxes', () => {
    const pieces = mooringPieces();
    const grounds = pieces.filter((p) => p.ground);
    const wet = harbourLayout().decks.filter((d) => deckTriangles(d.ring).length > 0);
    expect(grounds.length).toBe(wet.length);
    for (const p of grounds) {
      const v = p.ground!.vertices;
      for (let i = 1; i < v.length; i += 3) expect(v[i]).toBe(Math.fround(DECK_TOP));
      expect(p.tile).toBeTypeOf('number');
      expect(p.ground!.indices.length % 3).toBe(0);
    }
    let deckBoxes = 0;
    for (const piece of pieces) {
      const boxes = piece.boxes;
      if (!boxes) continue;
      for (let i = 0; i < boxes.length; i += CROSSING_BOX) {
        if (boxes[i + 10] === 1) deckBoxes++;
      }
    }
    expect(deckBoxes).toBe(miamiMoorings().slabs.filter((s) => Math.hypot(s.x1 - s.x0, s.z1 - s.z0) >= 0.05).length);
    expect(marinaLayout().decks).toEqual([]);
  });
});
