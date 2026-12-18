import {
  behindGates, buildRoadGraph, CITY_EVENT_SITES, gatesDown, HARBOR_KEY, nearestRoad, onLand, routeAlongRoads,
  type CityEventSite, type Pt, type Route, type Simulation,
} from '@game/shared';
import { sweepDrag } from './rescue-ground';

const upright = { x: 0, y: 0, z: 0, w: 1 };
const clearance = { x: 1.1, y: 0.93, z: 1.1 };
const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);

/** A road edge can span an entire drawbridge without a node on its deck. */
function openRoute(sim: Simulation, route: Route): boolean {
  const closed = sim.physics.bridges.filter((_, i) => gatesDown(sim.bridgeStates[i]!));
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!, b = route.points[i]!;
    const steps = Math.ceil(distance(a, b) / 4);
    for (let j = 0; j < steps; j++) {
      const x = a.x + (b.x - a.x) * j / steps, z = a.z + (b.z - a.z) * j / steps;
      if (!onLand(sim.layout, x, z) || closed.some(bridge => behindGates(bridge, x, z))) return false;
    }
  }
  return true;
}

/** At dispatch only. Everyone must travel, but at least one survivor has a short drive to the curb. */
export function selectCityEventSite(sim: Simulation, up: readonly Pt[], seed: number,
  unsafe: (site: CityEventSite) => boolean, previousSite?: number): CityEventSite | undefined {
  if (!up.length || !sim.layout.lands.some(land => land.name === HARBOR_KEY.name)) return;
  const graph = buildRoadGraph(sim.layout.roads);
  for (let i = 0; i < CITY_EVENT_SITES.length; i++) {
    const site = CITY_EVENT_SITES[((seed >>> 0) + i) % CITY_EVENT_SITES.length]!;
    if (site.id === previousSite || up.some(p => distance(p, site) < 65) || unsafe(site)) continue;
    const curb = nearestRoad(graph, site);
    if (!curb || curb.dist > 8 || sim.physics.airBlocked(-1, clearance, site.x, site.y + 1.05, site.z, upright)) continue;
    if (!sweepDrag(sim, { ...curb.pt, y: site.y }, site.x - curb.pt.x, site.z - curb.pt.z)) continue;
    if (up.some(p => {
      if (distance(p, site) > 360) return false;
      const route = routeAlongRoads(graph, p, site, 40);
      return route && route.length <= 360 && openRoute(sim, route);
    })) return site;
  }
  return;
}
