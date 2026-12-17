import { bridgeBounds, frameTurn, toWorld, type Bridge } from '../../bridge';
import { WATER_LEVEL } from '../../water';
import { CROSSING_BOX, type ZonePiece, type ZoneCrossings } from '../../physics';
import { runQuat, viaductColliders } from '../../viaduct-physics';
import { crossingBoxes, type MiamiCrossing } from './crossings';
import { harbourLayout, mooringPieces } from './harbour';
import { marinaLayout } from './marina';
import { stationPieces } from './stations';
import { playgroundPieces } from './lummus-playground-physics';
import { gymPieces, weightPieces } from './lummus-gym-physics';
import { promenadePieces } from './lummus-promenade-physics';
import { lummusWallPieces } from './lummus-wall';

/**
 * Miami's crossings as the physics takes them (Physics.openZone): their collider pieces and roads. Its own module, with
 * crossings.ts, behind `@game/shared/miami-crossings-code`, so the client's entry chunk carries none of it (F10).
 */

/**
 * A crossing's deck and barrier pieces (viaductRuns): a piece turns up to this much (rad) and keeps the road within this
 * (m) of it. Looser than the city's flyovers: Miami's curves are long and gentle, and its barrier joints glance
 * (joinedWallNormal), so a few centimetres more between the drawn and the solid face buy a third fewer colliders.
 */
export const CROSSING_RUN_TURN = 0.04;
export const CROSSING_RUN_FIT = 0.08;
/** The squares (m) a crossing's colliders are grouped in by their centre: a few dozen each, under a fill tick's budget. */
const CROSSING_BIN = 48;

/** The most colliders a piece holds: a bin with more (twin decks on embankments crossing one, F7 #1575) is quartered. */
export const CROSSING_PIECE_MAX = 60;

const CROSSING_PIECES = new WeakMap<readonly MiamiCrossing[], readonly ZonePiece[]>();

/** A bin's colliders (CROSSING_BOX numbers each) as one piece, or quartered by their centres while it holds too many. */
function split(nums: readonly number[], size: number): ZonePiece[] {
  const n = nums.length / CROSSING_BOX;
  if (n > CROSSING_PIECE_MAX && size > 6) {
    const quarters = new Map<string, number[]>();
    for (let i = 0; i < nums.length; i += CROSSING_BOX) {
      const key = `${Math.floor(nums[i]! / (size / 2))},${Math.floor(nums[i + 2]! / (size / 2))}`;
      let q = quarters.get(key);
      if (!q) quarters.set(key, (q = []));
      for (let k = 0; k < CROSSING_BOX; k++) q.push(nums[i + k]!);
    }
    return [...quarters.values()].flatMap((q) => split(q, size / 2));
  }
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < nums.length; i += CROSSING_BOX) {
    // The box's plan reach: its half diagonal (enough for nearest-first and the `now` reach).
    const r = Math.hypot(nums[i + 3]!, nums[i + 5]!);
    west = Math.min(west, nums[i]! - r);
    east = Math.max(east, nums[i]! + r);
    north = Math.min(north, nums[i + 2]! - r);
    south = Math.max(south, nums[i + 2]! + r);
  }
  return [{ west, east, north, south, cost: n, boxes: Float32Array.from(nums) }];
}

/**
 * A zone's crossings as pieces (Physics.openZone): every deck and barrier box of their viaducts (viaductColliders), and
 * their piers, fill and end walls (crossingBoxes), grouped in CROSSING_BIN squares (quartered past CROSSING_PIECE_MAX),
 * each piece's box the union of its colliders'. A pure function of the data: worked out once a process (cached on the crossings list, itself cached on the
 * data, crossings.ts miamiCrossings) and shared by every room; Rapier copies what it's given.
 */
export function crossingPieces(crossings: readonly MiamiCrossing[]): readonly ZonePiece[] {
  const known = CROSSING_PIECES.get(crossings);
  if (known) return known;
  const bins = new Map<string, { nums: number[] }>();
  const add = (x: number, y: number, z: number, hx: number, hy: number, hz: number, q: { x: number; y: number; z: number; w: number }, ground: boolean, joined = 0): void => {
    // A collider bin, not a Miami grid cell (world/miami/grid.ts): sized for the fill's per-tick budget.
    const key = `${Math.floor(x / CROSSING_BIN)},${Math.floor(z / CROSSING_BIN)}`;
    let bin = bins.get(key);
    if (!bin) bins.set(key, (bin = { nums: [] }));
    bin.nums.push(x, y, z, hx, hy, hz, q.x, q.y, q.z, q.w, (ground ? 1 : 0) | (joined << 1));
  };
  for (const c of viaductColliders(crossings.map((m) => m.viaduct), CROSSING_RUN_TURN, CROSSING_RUN_FIT)) add(c.x, c.y, c.z, c.hx, c.hy, c.hz, c.q, c.kind === 'deck', c.joined ?? 0);
  for (const m of crossings)
    for (const b of crossingBoxes(m)) {
      const q = b.grade ? runQuat(Math.cos(b.yaw), Math.sin(b.yaw), b.grade) : { x: 0, y: Math.sin(-b.yaw / 2), z: 0, w: Math.cos(-b.yaw / 2) };
      // Piers, fill and end walls stop things (the deck's slab over the fill is the ground: a sweep skips ground, so
      // fill as ground let a car on the street drive into an embankment).
      add(b.x, b.y, b.z, b.sx / 2, b.sy / 2, b.sz / 2, q, false, b.joined ?? 0);
    }
  const draw = crossings.find(m => m.draw)?.draw;
  if (draw) {
    const halfYaw = frameTurn(draw) / 2;
    const rotation = { x: 0, y: Math.sin(halfYaw), z: 0, w: Math.cos(halfYaw) };
    // The rails span the spaces between piles even for a jet ski. Rotate each
    // run into the same bend as the rendered timber, outside the clear reach.
    for (const side of [-1, 1]) {
      for (const [a, b] of [[-21.6, FENDER_KNEE], [FENDER_KNEE, 21.6]] as const) {
        const za = side * (fenderLine(draw, a) + 0.28), zb = side * (fenderLine(draw, b) + 0.28);
        const [x, z] = toWorld(draw, (a + b) / 2, (za + zb) / 2);
        const yaw = halfYaw - Math.atan2(zb - za, b - a) / 2;
        add(x, WATER_LEVEL + 0.85, z, Math.hypot(b - a, zb - za) / 2, 0.95, 0.18,
          { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) }, false);
      }
      for (const edge of [-1, 1]) {
        const [x, z] = toWorld(draw, edge * (draw.width / 2 + 1.65), side * (draw.openSouth + draw.pierLength / 2));
        const bottom = WATER_LEVEL - 12, top = draw.survey!.baseY - 1;
        add(x, (bottom + top) / 2, z, 1.8, (top - bottom) / 2, 3.3, rotation, false);
      }
    }
    for (const box of drawSupports(draw)) {
      const [x, z] = toWorld(draw, box.x, box.z);
      const bottom = WATER_LEVEL - 12;
      add(x, (bottom + box.top) / 2, z, box.width / 2, (box.top - bottom) / 2, box.length / 2, rotation, false);
    }
  }
  const out = [...bins.values()].flatMap((b) => split(b.nums, CROSSING_BIN));
  if (draw) out.push({ ...bridgeBounds(draw), cost: 6, draw });
  CROSSING_PIECES.set(crossings, out);
  return out;
}

// Flare the upriver ends outside the straight reach. The channel bends north as it
// leaves the span, so a straight continuation would catch bows on the last piles.
export const FENDER_KNEE = -7.2;
export const fenderLine = (b: Bridge, x: number): number => b.survey!.channel / 2 + Math.max(0, FENDER_KNEE - x) / 3;

/** Structural piers at the hinges and fenders flanking the published navigation window, in the draw frame. */
export function drawSupports(b: Bridge) {
  const f = b.survey!;
  const boxes = [];
  for (const side of [-1, 1]) {
    boxes.push({ pier: true, x: 0, z: side * (b.openSouth + b.pierLength / 2), width: b.pierWidth,
      length: b.pierLength, top: f.baseY - f.depth });
    for (let i = -6; i <= 6; i++) {
      const size = i % 3 === 0 ? 0.84 : 0.48;
      boxes.push({ pier: false, x: i * 3.6, z: side * (fenderLine(b, i * 3.6) + size / 2), width: size,
        length: size, top: WATER_LEVEL + (size > 0.5 ? 2.8 : 2.1) });
    }
  }
  return boxes;
}

const ZONE_CROSSINGS = new WeakMap<readonly MiamiCrossing[], ZoneCrossings>();

/**
 * The crossings as Physics.openZone takes them: their pieces and roads (once a process per list), and with them the
 * beach's lifeguard stations and the Ocean Rescue headquarters (stations.ts: boxes too, loaded and freed per tile).
 */
export function zoneCrossings(crossings: readonly MiamiCrossing[]): ZoneCrossings {
  let z = ZONE_CROSSINGS.get(crossings);
  // With them every mooring's docks, fingers, gangways and pier decks (marina.ts, harbour.ts) and the beach's lifeguard
  // stations and park facilities, loaded and freed per tile.
  if (!z) {
    const pieces = [...crossingPieces(crossings), ...mooringPieces(), ...stationPieces(),
      ...playgroundPieces(), ...promenadePieces(), ...gymPieces(), ...weightPieces(), ...lummusWallPieces()];
    const draw = crossings.find(m => m.draw)?.draw;
    z = { ...(draw ? { draw } : {}), pieces, viaducts: crossings.map((m) => m.viaduct), ladders: [...marinaLayout().ladders, ...harbourLayout().ladders] };
    ZONE_CROSSINGS.set(crossings, z);
  }
  return z;
}
