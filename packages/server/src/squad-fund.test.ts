import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, initPhysics, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_OVER_TICKS } from '@game/shared';
import { Room } from './room';
import { SquadFund } from './squad-fund';

beforeAll(() => initPhysics());

describe('Zombie Survival squad scrap', () => {
  it('pays one shared reward per defeat, refreshes on join, and never shares personal points', () => {
    const r = new Room(CITY, { mode: 'zombies', peds: 0 });
    const a = r.addPlayer().id;
    const z = r.zombies;
    for (let i = 0; i <= ZOMBIE_COUNTDOWN_TICKS; i++) r.step();
    expect(z.stateFor(a).scrap).toBe(120);
    const first = [...z.zombies.keys()][0]!;
    expect(z.damage(first, 1, r.tick, a)).toBe(false);
    expect(z.stateFor(a).scrap).toBe(120);
    expect(z.damage(first, 999, r.tick, a)).toBe(true);
    expect(z.damage(first, 999, r.tick, a)).toBe(false);
    const b = r.addPlayer().id;
    r.step();
    expect(z.stateFor(a).scrap).toBe(130);
    expect(z.stateFor(b).scrap).toBe(130);
    const own = z.points(b);
    const sent: number[] = [];
    const flush = (): void => z.flush([a, b], (_, m) => sent.push(m.scrap));
    flush();
    flush();
    expect(sent).toEqual([130, 130]);
    r.resetConnection(b);
    flush();
    expect(sent).toEqual([130, 130, 130]);
    // The opening group now has a second enemy. Count its scrap once before the clear bonus.
    const second = [...z.zombies.values()].find((enemy) => enemy.health > 0)!;
    expect(z.damage(second.id, 999, r.tick, a)).toBe(true);
    z.waves.toSpawn = 0;
    r.step();
    expect(z.stateFor(a).phase).toBe('breather');
    expect(z.stateFor(b).scrap).toBe(200);
    expect(z.points(b)).toBe(own + 25);
    expect(z.points(a)).toBeGreaterThan(own + 25);
  });

  it('awards a smaller clear after a loss and resets both the streak and balance on replay', () => {
    const f = new SquadFund();
    f.start();
    f.lostSurvivor();
    f.clearWave();
    expect(f.scrap).toBe(160);
    f.clearWave();
    expect(f.scrap).toBe(220);
    f.start();
    expect(f.scrap).toBe(120);
  });

  it('starts the next game with a clean fund and never activates one in free roam', () => {
    const r = new Room(CITY, { mode: 'zombies', peds: 0 });
    const a = r.addPlayer().id;
    r.step();
    r.zombies.squad.defeat();
    r.combat.hurt(a, 999, r.tick);
    r.step();
    expect(r.zombies.stateFor(a).phase).toBe('over');
    for (let i = 0; i <= ZOMBIE_OVER_TICKS + 1; i++) r.step();
    expect(r.zombies.stateFor(a).scrap).toBe(120);
    const free = new Room(CITY, { peds: 0 });
    const b = free.addPlayer().id;
    free.step();
    expect(free.zombies.stateFor(b).scrap).toBe(0);
  });
});
