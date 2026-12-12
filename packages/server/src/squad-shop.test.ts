import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, initPhysics, MAX_HEALTH, TICK_HZ, ZombieNotice, type Supply } from '@game/shared';
import { Room } from './room';
import { SquadFund } from './squad-fund';

beforeAll(() => initPhysics());

function setup() {
  const r = new Room(CITY, { mode: 'zombies', peds: 0 });
  const a = r.addPlayer().id;
  const b = r.addPlayer().id;
  r.step();
  const z = r.zombies;
  const offer = (supply: Supply) => {
    const { runId, purchases } = z.stateFor(a).squad;
    return { supply, runId, purchases };
  };
  const buy = (id: number, item: Supply) => z.order(id, offer(item), r.tick);
  return { r, a, b, z, offer, buy };
}

describe('Squad supplies', () => {
  it('makes a quote single-use across teammates, but assists and earned scrap keep it valid', () => {
    const { r, a, b, z, offer, buy } = setup();
    const same = offer('guard');
    z.squad.defeat();
    expect(z.order(a, same, r.tick)).toBe(true);
    expect(z.order(b, same, r.tick)).toBe(false);
    expect(z.stateFor(b).notice).toBe(ZombieNotice.StaleOrder);
    expect(z.stateFor(b).squad.guard).toBe(1);
    expect(z.stateFor(a).scrap).toBe(50);
    expect(buy(b, 'recovery')).toBe(false);
    expect(z.stateFor(b).notice).toBe(ZombieNotice.ScrapPoor);
    expect(z.points(a)).toBe(0);
    r.combat.hurt(b, 20, r.tick);
    expect(r.state(b)!.health).toBe(MAX_HEALTH - 18);
    const newcomer = r.addPlayer().id;
    r.step();
    expect(z.stateFor(newcomer).squad.guard).toBe(1);
    const old = offer('aid');
    z.squad.start();
    expect(z.order(a, old, r.tick)).toBe(false);
    expect(z.stateFor(a).squad.guard).toBe(0);
    expect(z.squad.scrap).toBe(120);
  });

  it('heals standing survivors up to the cap and rejects a full squad, a fallen buyer and a non-player', () => {
    const { r, a, b, z, buy } = setup();
    expect(buy(a, 'aid')).toBe(false);
    expect(z.stateFor(a).notice).toBe(ZombieNotice.Healthy);
    r.combat.hurt(a, 60, r.tick);
    r.combat.hurt(b, 10, r.tick);
    expect(buy(b, 'aid')).toBe(true);
    expect(r.state(a)!.health).toBe(80);
    expect(r.state(b)!.health).toBe(100);
    r.combat.hurt(b, 999, r.tick);
    expect(buy(b, 'guard')).toBe(false);
    expect(buy(999, 'aid')).toBe(false);
    expect(buy(a, 'aid')).toBe(true);
    expect(r.state(b)!.health).toBe(0);
    expect(z.squad.scrap).toBe(30);
    expect(z.stateFor(a).squad.injured).toBe(false);
    const free = new Room(CITY, { peds: 0 });
    const guest = free.addPlayer().id;
    free.step();
    expect(free.zombies.order(guest, { runId: 0, purchases: 0, supply: 'guard' }, free.tick)).toBe(false);
  });

  it('shields the squad for exactly five seconds and permits a fresh shield only next wave', () => {
    const { r, a, b, z, buy } = setup();
    expect(buy(a, 'shelter')).toBe(true);
    const end = r.tick + 5 * TICK_HZ;
    r.combat.hurt(b, 50, end - 1);
    expect(r.state(b)!.health).toBe(MAX_HEALTH);
    r.combat.hurt(b, 50, end);
    expect(r.state(b)!.health).toBe(MAX_HEALTH - 50);
    z.squad.clearWave();
    expect(buy(b, 'shelter')).toBe(false);
    expect(z.stateFor(b).notice).toBe(ZombieNotice.ShieldUsed);
    z.waves.wave++;
    expect(z.order(b, { runId: 1, purchases: 1, supply: 'shelter' }, end)).toBe(true);
    expect(z.squad.scrap).toBe(0);
  });

  it('applies all three ranks, with bounded prices and no fourth purchase', () => {
    const f = new SquadFund();
    f.start();
    f.scrap = 3000;
    for (const supply of ['guard', 'salvage', 'recovery'] as const) {
      for (let i = 0; i < 3; i++) f.buy(supply, 1, 1, false);
      expect(f.buy(supply, 1, 1, false)).toBe(ZombieNotice.MaxRank);
    }
    expect(f.purchases).toBe(9);
    expect(f.damage(100, 1)).toBe(70);
    expect(f.regenDelay).toBe(0);
    expect(f.scrap).toBe(3000 - 520 - 580 - 310);
    f.defeat();
    expect(f.scrap).toBe(1609);
  });

  it('regenerates two seconds earlier per rank, including for a teammate who did not buy it', () => {
    const { r, a, b, buy } = setup();
    expect(buy(a, 'recovery')).toBe(true);
    r.combat.hurt(b, 50, r.tick);
    for (let i = 1; i < 3 * TICK_HZ; i++) r.step();
    expect(r.state(b)!.health).toBe(50);
    r.step();
    expect(r.state(b)!.health).toBeGreaterThan(50);
  });
});
