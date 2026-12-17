import type { BlockLayout, Pose } from './block';
import { placeStart, PLACES } from './places';
import { miamiToWorld as mi } from './miami/frame';
import { isSupercarSpot } from '../vehicle';

/**
 * Supercars parked beside `?at=` spawn points, so a tester can jump to a place, get in and drive round to inspect it.
 * Each entry names a place (places.ts); its Cheetah stands on the nearest road, in the lane on the player's side, a few
 * metres ahead of where they start and facing along the road. A place with no road within SNAP_RANGE of it, or one
 * the layout lacks, gets no car (a key with no road, a dive site). An entry with `at` is placed exactly there instead
 * (Miami's streets aren't in `layout.roads`; its poses are worked out from the street data by hand). Each entry has its own vehicle id (it is the car's wire id
 * and its spawn), from the pools isSupercarSpot allows; never reuse or change one.
 */
export const SUPERCAR_SPOT_PLACES: readonly { place: string; id: number; at?: Pose }[] = [
  // The main map and Isla Larga: ids 12 to 24.
  { place: 'strip-avenue', id: 12 },
  { place: 'airport-terminal', id: 13 },
  { place: 'jet-center', id: 14 },
  { place: 'cayo-pilar', id: 15 },
  { place: 'pilar-diamond', id: 16 },
  { place: 'pilar-camp', id: 17 },
  { place: 'mudshark', id: 18 },
  { place: 'mudshark-airport', id: 19 },
  { place: 'apron-underpass', id: 20 },
  { place: 'palazzo', id: 21 },
  { place: 'military', id: 24 },
  // (ids 22 and 23 were Casa Luma and the bank: a parked car in their busy x=0 avenue changes city traffic and broke road-rubble.test; left unused, don't park cars on a traffic avenue)
  // The Miami area (MI3 blockout, MI4 crossings, the Deco hotels): their poses (a lane on the nearest street from the
  // blockout's street data, or 8 m ahead of the place's start on a causeway), skipped while the place isn't in the layout,
  // so each appears when its branch merges. A rebuilt street moves its car: redo the pose. Poses are packet-local
  // metres placed by the Miami frame, so they follow a move of the origin.
  // Ocean Drive's six cars face south in the painted west bays (oceanDriveStreet.bays, #1220).
  // Keep just the poses here so the street geometry stays in the lazy Miami chunk.
  { place: 'ocean-drive', id: 25, at: { ...mi(65.121, -346.939), yaw: 2.9522 } },
  { place: 'lummus-park', id: 26, at: { ...mi(102.131, -540.583), yaw: 2.9549 } },
  { place: 'south-beach', id: 27, at: { ...mi(-227.7, -8.8), yaw: 2.95 } },
  { place: 'miami-river', id: 28 },
  { place: 'brickell-ave', id: 29, at: { ...mi(-5900.9, 984.7), yaw: 2.94 } },
  { place: 'macarthur', id: 42, at: { ...mi(-4928.2, -1363.55), yaw: -1.502 } },
  { place: 'venetian', id: 43, at: { ...mi(-5351.9, -1627.5), yaw: -1.512 } },
  { place: 'brickell-bridge', id: 44, at: { ...mi(-5813.7, 685.4), yaw: -0.16 } },
  { place: 'rickenbacker', id: 45, at: { ...mi(-7200.5, 2760.9), yaw: -2.49 } },
  { place: 'brooklyner', id: 46, at: { ...mi(127.689, -675.187), yaw: 2.9518 } },
  { place: 'coloni', id: 47, at: { ...mi(58.813, -314.038), yaw: 2.9522 } },
  { place: 'breakwaiter', id: 48, at: { ...mi(109.593, -580.084), yaw: 2.9549 } },
  { place: 'cardoza', id: 49, at: { ...mi(191.012, -1055.757), yaw: 3.0072 } },
];

export { isSupercarSpot };

/** A road must pass within this of the spawn (m, from its edge) for the place to get a car. */
const SNAP_RANGE = 40;
/** How far ahead of the player's feet the car stands along the road (m). */
const AHEAD = 6;
const DEFAULT_LANE = 2.5;

export interface SupercarSpot extends Pose {
  id: number;
  place: string;
}

/** The supercar spots this layout has: one per listed place that exists here and has a road beside it. */
export function supercarSpots(layout: BlockLayout): SupercarSpot[] {
  const spots: SupercarSpot[] = [];
  for (const { place, id, at } of SUPERCAR_SPOT_PLACES) {
    if (!isSupercarSpot(id) || !PLACES.some((p) => p.id === place)) continue;
    const s = placeStart(layout, place);
    if (!s) continue;
    if (at) {
      spots.push({ id, place, ...at });
      continue;
    }
    let best: { gap: number; pose: Pose } | null = null;
    for (const r of layout.roads) {
      const along = r.axis === 'ns' ? s.z : s.x;
      const off = (r.axis === 'ns' ? s.x : s.z) - r.at;
      if (along < r.from + AHEAD + 6 || along > r.to - AHEAD - 6) continue;
      const gap = Math.abs(off) - r.width / 2;
      if (gap > SNAP_RANGE || (best && gap >= best.gap)) continue;
      // Drive the way the player is facing (their forward is (-sin yaw, -cos yaw)).
      const fx = -Math.sin(s.yaw);
      const fz = -Math.cos(s.yaw);
      const dir = (r.axis === 'ns' ? fz : fx) >= 0 ? 1 : -1;
      const lane = Math.sign(off || 1) * (r.laneOffset ?? DEFAULT_LANE);
      const a = along + dir * AHEAD;
      const x = r.axis === 'ns' ? r.at + lane : a;
      const z = r.axis === 'ns' ? a : r.at + lane;
      const dx = r.axis === 'ns' ? 0 : dir;
      const dz = r.axis === 'ns' ? dir : 0;
      best = { gap, pose: { x, z, yaw: Math.atan2(-dx, -dz) } };
    }
    if (best) spots.push({ id, place, ...best.pose });
  }
  return spots;
}
