import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, MAINLAND, PED_WALK_SPEED, PERSON_RADIUS, TICK_DT, type WalkNode } from '@game/shared';
import { Pedestrians } from './pedestrians';
import { Room } from './room';

beforeAll(() => initPhysics());

let room: Room;
afterEach(() => room.dispose());

// One block of the mainland and its crossing over street 27. Step just the walkers to control the signal and cars.
function street() {
  room = new Room(MAINLAND);
  const nodes: WalkNode[] = [
    { id: 0, x: -31.5, z: 20.5, edges: [{ to: 1 }] },
    { id: 1, x: -6.5, z: 20.5, edges: [{ to: 0 }, { to: 2, cross: 1 }] },
    { id: 2, x: -6.5, z: 33.5, edges: [{ to: 1, cross: 1 }] },
  ];
  const crowd = new Pedestrians(room.sim, 7, 0, 0, { nodes });
  const walk = (from: number, to: number, s = 0, lane = 0) => {
    const p = crowd.peds.get(crowd.spawn(from, true))!;
    const a = nodes[from]!;
    const b = nodes[to]!;
    const dx = Math.sign(b.x - a.x);
    const dz = Math.sign(b.z - a.z);
    Object.assign(p, { to, s, lane, speed: PED_WALK_SPEED, yaw: Math.atan2(-dx, -dz),
      x: a.x + dx * s - dz * lane, z: a.z + dz * s + dx * lane, sideX: -dz * lane, sideZ: dx * lane });
    return p;
  };
  return { crowd, walk };
}

describe('pedestrian movement', () => {
  it.each([0, -0.7, 0.7])('passes an oncoming walker and returns to the original line at offset %s', (lane) => {
    const { crowd, walk } = street();
    const a = walk(0, 1, 8, lane);
    const b = walk(1, 0, 8, -lane);
    let closest = Infinity;
    let largestStep = 0;
    for (let tick = 1; tick <= 180; tick++) {
      const { x, z } = a;
      crowd.step(tick);
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
      largestStep = Math.max(largestStep, Math.hypot(a.x - x, a.z - z));
    }
    expect(closest).toBeGreaterThan(2 * PERSON_RADIUS);
    expect(largestStep).toBeLessThan(2 * TICK_DT);
    expect(a.x).toBeGreaterThan(b.x);
    expect(a.z).toBeCloseTo(20.5 + lane);
    expect(b.z).toBeCloseTo(20.5 + lane);
  });

  it('steps around someone standing on the pavement without moving them', () => {
    const { crowd, walk } = street();
    const p = walk(0, 1, 6);
    const player = room.addPlayer();
    room.sim.setPlayer(player.id, { ...room.state(player.id)!, x: -21, y: 0, z: 20.5 });
    let closest = Infinity;
    for (let tick = 1; tick <= 200; tick++) {
      crowd.step(tick);
      closest = Math.min(closest, Math.hypot(p.x + 21, p.z - 20.5));
    }
    expect(closest).toBeGreaterThan(2 * PERSON_RADIUS);
    expect(p.x).toBeGreaterThan(-20);
    expect(p.z).toBeCloseTo(20.5);
    expect(room.sim.players.get(player.id)).toMatchObject({ x: -21, z: 20.5 });
  });

  it('rounds a corner without jumping across the pavement and waits if too little red remains', () => {
    const { crowd, walk } = street();
    const p = walk(0, 1, 24.99, 0.7);
    p.route = [2];
    const { x, z } = p;
    crowd.step(300); // Just 5 s left for a 13 m crossing.
    expect(p.to).toBe(2);
    expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(0.1);
    expect(Math.abs(p.yaw + Math.PI / 2)).toBeLessThan(0.3);
    for (let tick = 301; tick < 900; tick++) crowd.step(tick);
    expect(p.s).toBe(0);
    expect(Math.abs(p.yaw)).toBeCloseTo(Math.PI);
    expect(crowd.walker(p.id, 899)?.speed).toBe(0);
    for (let tick = 900; tick <= 940; tick++) crowd.step(tick);
    expect(p.s).toBeGreaterThan(0);
  });

  it('makes room beside another shopper without leaving the stop or turning away from the window', () => {
    const { crowd, walk } = street();
    const stop = crowd.spots.push({ from: 0, to: 1, s: 10, yaw: 0, building: 'shop' }) - 1;
    const a = walk(0, 1, 9.99);
    const b = walk(0, 1, 9.95);
    a.errand = b.errand = stop;
    for (let tick = 1; tick <= 45; tick++) crowd.step(tick);
    expect([a.s, b.s, a.yaw, b.yaw]).toEqual([10, 10, 0, 0]);
    expect(Math.abs(a.z - b.z)).toBeGreaterThan(2 * PERSON_RADIUS);
  });

  it('waits beside the first person at the kerb without edging out into traffic', () => {
    const { crowd, walk } = street();
    const a = walk(1, 2);
    const b = walk(1, 2);
    for (let tick = 500; tick <= 545; tick++) crowd.step(tick);
    expect([a.s, b.s, a.z, b.z]).toEqual([0, 0, 20.5, 20.5]);
    expect(Math.abs(a.x - b.x)).toBeGreaterThan(2 * PERSON_RADIUS);
  });

  it('starts new walkers at the kerb, staggers departures and finishes a crossing after the light changes', () => {
    const { crowd } = street();
    const a = crowd.peds.get(crowd.spawn(2, false))!;
    const b = crowd.peds.get(crowd.spawn(2, false))!;
    expect([a.s, b.s]).toEqual([0, 0]);
    let staggered = false;
    for (let tick = 1; tick <= 30; tick++) {
      crowd.step(tick);
      if ((a.s > 0) !== (b.s > 0)) staggered = true;
    }
    expect(staggered).toBe(true);
    const before = a.s;
    crowd.step(450); // Traffic green, walkers already in the road.
    expect(a.s).toBeGreaterThan(before);
  });

  it.each([12, -12])('waits for traffic crossing its path at %s m/s, then steps off once clear', (speed) => {
    const { crowd, walk } = street();
    const p = walk(1, 2);
    const car = room.sim.vehicles.get(1)!;
    // At this speed the car and walker would meet about 2.5 s from now.
    Object.assign(car, { x: -36.5, y: 0, z: 24, yaw: -Math.sign(speed) * Math.PI / 2, speed });
    for (let tick = 1; tick <= 30; tick++) crowd.step(tick);
    expect(p.s).toBe(0);
    car.x = -2;
    for (let tick = 31; tick <= 60; tick++) crowd.step(tick);
    expect(p.s).toBeGreaterThan(0);
  });

  it('ignores traffic on another level and lets a frightened walker leave immediately', () => {
    const { crowd, walk } = street();
    const p = walk(1, 2);
    Object.assign(room.sim.vehicles.get(1)!, { x: -36.5, y: 6, z: 24, yaw: -Math.PI / 2, speed: 12 });
    for (let tick = 1; tick <= 30; tick++) crowd.step(tick);
    expect(p.s).toBeGreaterThan(0);
    const q = walk(1, 2);
    crowd.step(500);
    expect(q.s).toBe(0);
    crowd.alarm(q.x, q.z - 12, 15, 500);
    crowd.step(501);
    expect(q.s).toBeGreaterThan(0);
    expect(q.crossAt).toBe(0);
  });
});
