import { beforeAll, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { Buttons } from '../movement';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { CITY_WITH_BASE } from '../world/military';
import { SHOP_REACH, ZOMBIE_SHOP } from './shop';
import { SUPPLY_REACH, SUPPLY_SITES, supplyAt } from './supply-sites';

beforeAll(() => initPhysics());

it('requires entering six distinct buildings to reach their supplies', () => {
  expect(SUPPLY_SITES).toHaveLength(6);
  expect(new Set(SUPPLY_SITES.map((s) => s.building)).size).toBe(SUPPLY_SITES.length);
  for (const site of SUPPLY_SITES) {
    const b = CITY_WITH_BASE.buildings.find((b) => b.id === site.building)!;
    // The entire pickup circle must fit inside the footprint, clear of every shop prompt.
    expect(b.w / 2 - Math.abs(b.x - site.x), site.name).toBeGreaterThan(SUPPLY_REACH);
    expect(b.d / 2 - Math.abs(b.z - site.z), site.name).toBeGreaterThan(SUPPLY_REACH);
    for (const shop of ZOMBIE_SHOP) expect(Math.hypot(shop.x - site.x, shop.z - site.z), site.name).toBeGreaterThan(SHOP_REACH + SUPPLY_REACH);
  }
});

it('can walk straight in from the street to every case through an intact doorway', () => {
  const sim = new Simulation(CITY_WITH_BASE);
  try {
    for (const [i, site] of SUPPLY_SITES.entries()) {
      // The case faces out of the building. Start seven metres in front of it and walk back in.
      const x = site.x - 7 * Math.sin(site.yaw);
      const z = site.z - 7 * Math.cos(site.yaw);
      const yaw = site.yaw + Math.PI;
      const b = CITY_WITH_BASE.buildings.find((b) => b.id === site.building)!;
      expect(Math.abs(x - b.x) > b.w / 2 || Math.abs(z - b.z) > b.d / 2, site.name).toBe(true);
      expect(supplyAt(x, z, 0), site.name).toBe(-1);
      sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw, vehicle: 0 });
      const p = sim.players.get(1)!;
      for (let seq = 1; seq <= 60 && Math.hypot(p.x - site.x, p.z - site.z) > 0.25; seq++) {
        sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw, buttons: Buttons.Sprint }, TICK_DT);
      }
      expect(Math.hypot(p.x - site.x, p.y, p.z - site.z), site.name).toBeLessThan(0.25);
      expect(supplyAt(p.x, p.z, 0), site.name).toBe(i);
      expect(supplyAt(p.x, p.z, 1 << i), site.name).toBe(-1);
    }
  } finally {
    sim.dispose();
  }
});
