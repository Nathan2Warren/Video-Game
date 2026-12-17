import type { Land, Pose } from './block';
import { MIAMI_FERRY_SITES } from './miami/ferry-sites';

export type FerryId = 'isla' | 'city' | 'miami-beach-marina' | 'bayside';

export interface FerrySpot {
  x: number;
  z: number;
  radius: number;
  to: FerryId;
  label: string;
}

export interface FerryDock {
  id: FerryId;
  name: string;
  place: string;
  zone: 'miami' | null;
  /** The piled walkway from the shore followed by the wider boarding platform. */
  deck: [Land, Land];
  boarding: [FerrySpot, FerrySpot];
  /** Arrivals face the two boards, clear of both interaction circles. */
  arrival: Pose;
  /** The water taxi lies along the outside of the platform, bow north. */
  berth: Pose;
}

const destinations: Record<FerryId, string> = {
  'miami-beach-marina': 'Ferry to Miami Beach',
  bayside: 'Ferry to Downtown Miami',
  isla: 'Ferry to Isla Larga',
  city: 'Ferry to the city',
};

/** Signed length runs east (+) or west (-) from shore to the centre of the boarding platform. */
function dock(id: FerryId, name: string, shore: { x: number; z: number }, length: number): FerryDock {
  const zone = id === 'isla' || id === 'city' ? null : 'miami';
  const { z } = shore;
  const x = shore.x + length;
  const out = Math.sign(length);
  const platformHalf = 2.25;
  const joint = x - out * platformHalf;
  const land = (part: string, west: number, east: number, half: number): Land => ({
    name: name + ' ferry ' + part, kind: 'land', piled: true, west, east, north: z - half, south: z + half,
    ...(zone ? { zone } : {}), ...(id === 'city' ? {} : { far: true }),
  });
  const spot = (to: FerryId, offset: number): FerrySpot => ({ x, z: z + offset, radius: 2, to, label: destinations[to] });
  return {
    id, name, zone, place: (id === 'miami-beach-marina' ? 'miami' : id) + '-ferry',
    deck: [
      land('walkway', Math.min(shore.x, joint), Math.max(shore.x, joint), 1.5),
      land('platform', x - platformHalf, x + platformHalf, 4.25),
    ],
    boarding: [spot(zone ? 'isla' : 'miami-beach-marina', -2.15), spot(zone ? 'city' : 'bayside', 2.15)],
    arrival: { x: joint - out * 2, z, yaw: -out * Math.PI / 2 },
    berth: { x: x + out * (platformHalf + 2.1), z, yaw: 0 },
  };
}

export const FERRY_DOCKS: readonly FerryDock[] = [
  dock('isla', 'Isla Larga town', { x: 4609, z: -60 }, -34),
  dock('city', 'City waterfront', { x: 67, z: -402 }, 17),
  dock('miami-beach-marina', 'Miami Beach Marina', MIAMI_FERRY_SITES.beach, -18),
  dock('bayside', 'Bayside', MIAMI_FERRY_SITES.bayside, 27),
];

export const CITY_FERRY_LANDS = FERRY_DOCKS.filter((d) => !d.zone).flatMap((d) => d.deck);
export const MIAMI_FERRY_LANDS = FERRY_DOCKS.filter((d) => d.zone).flatMap((d) => d.deck);

/** Walkable over the existing water, without a new shore or a shelf under the deck. */
export function isFerryDeck(land: Land): boolean {
  return !!land.piled && (CITY_FERRY_LANDS.includes(land) || MIAMI_FERRY_LANDS.includes(land));
}

/** The ticket booth's solid footprint and roof, shared by the view and the platform's collider. */
export function ferryBooth(dock: FerryDock) {
  const [, platform] = dock.deck;
  const x = (platform.west + platform.east) / 2;
  const z = (platform.north + platform.south) / 2;
  return { x: x + Math.sign(dock.berth.x - x) * 1.52, z, width: 1.1, height: 2.32, depth: 1.38 };
}

/** Two anti-slip panels bridge the Miami quay lips (about 0.42 m) to the flat piled walks.
 * Taper both ends into the deck so the same gangway works with or without the ground table. */
export function ferryGangway(walk: Land) {
  const dock = FERRY_DOCKS.find((d) => d.zone && d.deck[0] === walk);
  if (!dock) return [];
  const out = Math.sign(dock.berth.x - dock.arrival.x);
  const tie = out > 0 ? walk.west : walk.east;
  const panel = (a: number, b: number, rise: number) => {
    const pitch = out * Math.atan2(rise, b - a);
    const hy = 0.045;
    return {
      x: tie + out * (a + b) / 2 + hy * Math.sin(pitch), y: 0.25 - hy * Math.cos(pitch), z: dock.arrival.z,
      hx: Math.hypot(b - a, rise) / 2, hy, hz: (walk.south - walk.north) / 2, pitch,
    };
  };
  return [panel(0, 2.5, 0.5), panel(2.5, 8, -0.5)];
}

export const FERRY_FADE_TICKS = 24;
export const FERRY_COOLDOWN_S = 60;

/** Use the same deck and painted circles for prompts and authoritative boarding.
 * The four piled platforms have their walking surface at y = 0. */
export function ferryBoarding(p: { x: number; y: number; z: number }): { dock: FerryDock; spot: FerrySpot } | null {
  if (!(Math.abs(p.y) <= 0.3)) return null;
  for (const dock of FERRY_DOCKS) {
    const platform = dock.deck[1];
    if (p.x < platform.west || p.x > platform.east || p.z < platform.north || p.z > platform.south) continue;
    for (const spot of dock.boarding) {
      if ((p.x - spot.x) ** 2 + (p.z - spot.z) ** 2 <= spot.radius ** 2) return { dock, spot };
    }
  }
  return null;
}
