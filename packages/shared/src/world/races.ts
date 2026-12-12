import { type Gate, gateToward } from '../gate';
import { RUNWAY_X } from './military';
import { GLADE_DOCK } from './glades';
import { WATER_LEVEL } from '../water';
import type { Land } from './block';

/**
 * Checkpoint races. A route is a ring of waypoints: the first is the start line (also the finish), the rest are the gates
 * to take in order, and each gate faces the next waypoint, so it counts only when crossed that way. Pure data and
 * lookups, shared by the server (which times everything), the client (rings, map pins) and the tests.
 */

/** What may race a route: cars (any ground vehicle), boats, or aircraft. */
export type RaceClass = 'car' | 'boat' | 'air';
export const RACE_CLASSES: readonly RaceClass[] = ['car', 'boat', 'air'];

export interface Waypoint {
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface RaceRoute {
  id: string;
  name: string;
  /** The land the start stands on (a room whose layout lacks it has no route); empty for the open bay. */
  land: string;
  class: RaceClass;
  /** A marsh course requires a flat hull that can skim the sawgrass. */
  airboatOnly?: true;
  laps: number;
  /** Where the start line is and how close (m, flat) a racer must be to join. */
  waypoints: readonly Waypoint[];
  /** A time trial (nobody else racing) pays the purse's `trial` only when finished inside this many seconds. */
  targetSeconds: number;
}

const w = (x: number, y: number, z: number, radius = 8): Waypoint => ({ x, y, z, radius });

/** The outer ring of the mainland's grid: south down avenue -38, east on street 61, north up avenue 32, west on street -45. */
const HARBOR_LOOP: RaceRoute = {
  id: 'harbor-loop',
  name: 'Harbor Loop',
  land: 'Brickell mainland',
  class: 'car',
  laps: 2,
  targetSeconds: 80,
  waypoints: [w(-38, 1.2, 20), w(-38, 1.2, 61), w(0, 1.2, 61), w(32, 1.2, 61), w(32, 1.2, 8), w(32, 1.2, -45), w(0, 1.2, -45), w(-38, 1.2, -45), w(-38, 1.2, -12)],
};

/** Round the buoys in the bay west of the causeway. Water: the rings sit just over the surface. */
const BAY_DASH: RaceRoute = {
  id: 'bay-dash',
  name: 'Bay Dash',
  land: 'Brickell mainland',
  class: 'boat',
  laps: 3,
  targetSeconds: 60,
  waypoints: [w(-32, WATER_LEVEL + 1.4, -76, 7), w(-56, WATER_LEVEL + 1.4, -90, 7), w(-58, WATER_LEVEL + 1.4, -115, 7), w(-50, WATER_LEVEL + 1.4, -136, 7), w(-28, WATER_LEVEL + 1.4, -138, 7), w(-27, WATER_LEVEL + 1.4, -116, 7), w(-28, WATER_LEVEL + 1.4, -94, 7)],
};

/** From the runway north, east over the bay, south over the causeway and the city's towers, and back west to the runway. */
const SKYLINE_RUN: RaceRoute = {
  id: 'skyline-run',
  name: 'Skyline Run',
  land: 'Military island',
  class: 'air',
  laps: 1,
  targetSeconds: 75,
  waypoints: [w(RUNWAY_X, 6, -84, 14), w(RUNWAY_X, 40, -190, 18), w(RUNWAY_X, 60, -290, 20), w(-130, 75, -300, 20), w(-10, 80, -215, 22), w(0, 85, -110, 22), w(0, 90, 0, 22), w(-100, 70, -35, 22), w(-235, 30, -20, 20)],
};

const skim = (x: number, z: number, radius = 13) => w(x, WATER_LEVEL + 1.4, z, radius);

/** One lap from the Ranger Station basin. Keep right in Station Creek, shared by the outward and homeward legs. */
const SAWGRASS_RUN: RaceRoute = {
  id: 'sawgrass-run',
  name: 'Sawgrass Run',
  land: GLADE_DOCK.name,
  class: 'boat',
  airboatOnly: true,
  laps: 1,
  targetSeconds: 265,
  waypoints: [
    // Off the dock, through the mangrove opening to the lagoon.
    skim(1734, -975, 10), skim(1734, -1050, 7), skim(1723, -1100, 8), skim(1663, -1220, 8), skim(1600, -1280),
    // Long Slough and the open prairie west of the tower, then across the marsh into the north-east arm.
    skim(1550, -1380), skim(1560, -1500), skim(1570, -1600), skim(1600, -1740),
    skim(1740, -1830), skim(1830, -1970), skim(1880, -2100), skim(1950, -2250),
    // Round the south tip of Pond Apple Hammock and back along Arm Creek.
    skim(2000, -2380), skim(2010, -2460), skim(2030, -2500), skim(2060, -2495),
    skim(2070, -2440), skim(2060, -2300), skim(2105, -2130), skim(2050, -1990),
    // North of the boardwalk, between Tower Hammock and the slough, then back out through Station Creek.
    skim(2020, -1840), skim(1930, -1730), skim(1790, -1690), skim(1660, -1645),
    skim(1590, -1570), skim(1605, -1430), skim(1630, -1300), skim(1667, -1200, 8),
    skim(1707, -1120, 8), skim(1725, -1050, 7), skim(1737, -1005, 8),
    // Sweep round the flat so the finish crosses the start line in the original direction.
    skim(1710, -948), skim(1710, -920), skim(1750, -888), skim(1805, -889), skim(1835, -915), skim(1820, -950),
    skim(1790, -967),
  ],
};

// The wire sends route indices. Append new routes so existing indices stay stable.
export const RACE_ROUTES: readonly RaceRoute[] = [HARBOR_LOOP, BAY_DASH, SKYLINE_RUN, SAWGRASS_RUN];

/** The routes a layout has. */
export function routesIn(lands: readonly Land[]): readonly RaceRoute[] {
  return RACE_ROUTES.filter((r) => lands.some((l) => l.name === r.land));
}

/** A joiner has to be within this many metres (flat) of the start line, and this far (up or down), to enter. */
export const RACE_JOIN_RADIUS = 16;
export const RACE_JOIN_HEIGHT = 30;

/** Shared by the server's lobby and the driver's entry hint. */
export function nearRaceStart(route: RaceRoute, v: { x: number; y: number; z: number }, within = RACE_JOIN_RADIUS): boolean {
  const start = route.waypoints[0]!;
  return Math.hypot(v.x - start.x, v.z - start.z) <= within && Math.abs(v.y - start.y) <= RACE_JOIN_HEIGHT;
}

/**
 * The gates in the order they are taken: waypoints 1.. then the start line again. A gate faces along the way from the
 * waypoint before it to the one after, so at a corner its plane is the bisector and a car that turns through the
 * junction crosses it, rather than running parallel to it.
 */
export function routeGates(route: RaceRoute): Gate[] {
  const n = route.waypoints.length;
  const at = (i: number): Waypoint => route.waypoints[(i + n) % n]!;
  return [...Array(n).keys()].map((k) => {
    const i = (k + 1) % n;
    const p = at(i);
    const before = at(i - 1);
    const after = at(i + 1);
    return gateToward(p, { x: p.x + (after.x - before.x), y: p.y + (after.y - before.y), z: p.z + (after.z - before.z) }, p.radius, false);
  });
}

/** The start line as a gate (the last gate of every lap). */
export function startGate(route: RaceRoute): Gate {
  const gates = routeGates(route);
  return gates[gates.length - 1]!;
}

/** Total gates a racer must take: every gate on every lap. */
export const gatesToTake = (route: RaceRoute): number => route.waypoints.length * route.laps;
