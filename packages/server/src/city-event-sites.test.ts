import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildRoadGraph, CITY, CITY_EVENT_SITES, CITY_WITH_BASE, cityEventSite, createVehicle, DROP_SITES,
  initPhysics, LeafPhase, MAINLAND, nearestRoad, PLAZA_MEDIC, Simulation, SOCKETS, SUPPLY_SITES,
  ZOMBIE_SHOP, ZOMBIE_ZONE, type CityEventSite,
} from '@game/shared';
import { selectCityEventSite } from './city-event-sites';

const safe = () => false;
const only = (id: number) => (site: CityEventSite) => site.id !== id;
beforeAll(() => initPhysics());

describe('Zombie Survival city event routes', () => {
  let sim: Simulation;
  beforeAll(() => { sim = new Simulation(CITY); });
  afterAll(() => sim.dispose());

  it.each(['CITY', 'CITY_WITH_BASE'])('reaches every sidewalk from Harbor Key on %s', name => {
    const city = name === 'CITY' ? sim : new Simulation(CITY_WITH_BASE);
    const graph = buildRoadGraph(city.layout.roads);
    try {
      for (const site of CITY_EVENT_SITES) {
        expect(cityEventSite(site.id)).toBe(site);
        // Harbor Key Market is near spawn, so approach it from across the island.
        const from = site.id === 4 ? { x: -53, z: -272 } : ZOMBIE_ZONE;
        expect(selectCityEventSite(city, [from], 0, only(site.id)), site.name).toBe(site);
        const curb = nearestRoad(graph, site)!;
        expect(curb.dist).toBeGreaterThan(graph.roads[curb.road]!.width / 2 + 1);
        expect(site.x + Math.sin(site.yaw) * curb.dist).toBeCloseTo(curb.pt.x);
        expect(site.z + Math.cos(site.yaw) * curb.dist).toBeCloseTo(curb.pt.z);
        for (const p of [PLAZA_MEDIC, ...ZOMBIE_SHOP, ...SOCKETS, ...SUPPLY_SITES, ...DROP_SITES]) {
          expect(Math.hypot(p.x - site.x, p.z - site.z)).toBeGreaterThan(3);
        }
      }
    } finally {
      if (city !== sim) city.dispose();
    }
  });

  it('rotates by seed, avoiding repeat sites and the whole squad regardless of join order', () => {
    const from = [ZOMBIE_ZONE];
    const first = selectCityEventSite(sim, from, 0, safe)!;
    const next = selectCityEventSite(sim, from, 1, safe)!;
    expect(first.id).not.toBe(next.id);
    expect(selectCityEventSite(sim, from, 0, safe, first.id)).toBe(next);
    expect(selectCityEventSite(sim, [first, ...from], 0, safe)).toBe(next);
    expect(selectCityEventSite(sim, [...from, first], 0, safe)).toBe(next);
    expect(selectCityEventSite(sim, from, 0, () => true)).toBeUndefined();
    expect(selectCityEventSite(sim, [], 0, safe)).toBeUndefined();
    expect(selectCityEventSite(sim, [cityEventSite(11)!], 0, only(8))).toBeUndefined();
  });

  it('avoids gated crossings but keeps routes on the same side available', () => {
    for (const state of sim.bridgeStates) state.phase = LeafPhase.Warning;
    try {
      expect(selectCityEventSite(sim, [ZOMBIE_ZONE], 0, only(5))).toBeUndefined();
      expect(selectCityEventSite(sim, [ZOMBIE_ZONE], 0, only(9))).toBeUndefined();
      expect(selectCityEventSite(sim, [ZOMBIE_ZONE], 0, only(1))).toBe(cityEventSite(1));
    } finally {
      for (const state of sim.bridgeStates) state.phase = LeafPhase.Closed;
    }
  });

  it('rejects a marker occupied by a vehicle', () => {
    const site = cityEventSite(1)!;
    sim.setVehicle(createVehicle(1567, site.x, site.z, 0));
    expect(selectCityEventSite(sim, [ZOMBIE_ZONE], 0, only(site.id))).toBeUndefined();
  });

  it('does not offer city events on a smaller map', () => {
    const mainland = new Simulation(MAINLAND);
    try {
      expect(selectCityEventSite(mainland, [{ x: -60, z: 50 }], 0, safe)).toBeUndefined();
    } finally {
      mainland.dispose();
    }
  });
});
