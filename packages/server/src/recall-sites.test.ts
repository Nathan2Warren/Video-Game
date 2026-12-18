import { beforeAll, expect, it, onTestFinished } from 'vitest';
import { buildSidewalks, CITY, initPhysics, Simulation, ZOMBIE_ZONE, type RecallSite, type WalkNode } from '@game/shared';
import { Barricades } from './barricades';
import { RecallSites } from './recall-sites';
import type { Feet } from './rescue-ground';

beforeAll(() => initPhysics());

const { x, z } = ZOMBIE_ZONE;
const origin = { x, y: 0, z };
const distance = (a: Feet, b: Feet) => Math.hypot(a.x - b.x, a.z - b.z);

function setup(safe: (at: Feet, tick: number) => boolean = () => true, nodes = buildSidewalks(CITY)) {
  const sim = new Simulation(CITY);
  onTestFinished(() => sim.dispose());
  const panels = new Barricades();
  const sites = new RecallSites(sim, nodes, panels, safe);
  const put = (id: number, p: Feet) => sim.setPlayer(id, { ...p, yaw: 0, vx: 0, vz: 0, vehicle: 0 });
  put(1, origin);
  return { sim, panels, sites, put };
}

it('rotates spaced sites around the squad, excluding every survivor and the supply drop', () => {
  const { sites, put } = setup();
  const up = new Set([1]);
  const first = sites.place(10, 3, up, [], undefined);
  expect(first.map(s => [s.id, s.player])).toEqual([[1, 0], [2, 0]]);
  expect(sites.place(20, 6, up, [], undefined)).not.toEqual(first);
  expect(sites.place(30, 3, up, first, undefined)).toEqual([]);
  const teammate = first[0]!;
  const delivery = first[1]!;
  put(2, teammate);
  up.add(2);
  const next = sites.place(40, 9, up, [], delivery);
  expect(next).toHaveLength(2);
  expect(distance(next[0]!, next[1]!)).toBeGreaterThanOrEqual(20);
  for (const s of next) {
    const closest = Math.min(distance(s, origin), distance(s, teammate));
    expect(closest).toBeGreaterThanOrEqual(30);
    expect(closest).toBeLessThanOrEqual(60);
    expect(distance(s, delivery)).toBeGreaterThanOrEqual(8);
    expect(sites.spawn(s, 41)).toBeDefined();
  }
});

it('finds street sites from upstairs and retries just the missing slot after a hazard clears', () => {
  const { sites, put } = setup((_, tick) => tick > 100);
  put(1, { x: 18, y: 3, z: -203 });
  const up = new Set([1]);
  expect(sites.place(100, 3, up, [], undefined)).toEqual([]);
  const [one] = sites.place(101, 3, up, [], undefined);
  const added = sites.place(102, 3, up, [one!], undefined);
  expect(added).toHaveLength(1);
  expect(added[0]!.id).toBe(2);
  expect(distance(added[0]!, one!)).toBeGreaterThanOrEqual(20);
  expect(added[0]!.y).toBeCloseTo(0);
});

it('rejects a cut-off approach even when the corner itself is clear', () => {
  const nodes: WalkNode[] = [{ id: 0, x, z: z + 40, edges: [{ to: 1 }] }, { id: 1, x, z, edges: [{ to: 0 }] }];
  const { sites, sim } = setup(undefined, nodes);
  const up = new Set([1]);
  expect(sites.place(1, 3, up, [], undefined)).toHaveLength(1);
  sim.physics.addStatic({ x, y: 1, z: z + 15, hx: 5, hy: 1, hz: 0.1 });
  expect(sites.place(2, 3, up, [], undefined)).toEqual([]);
});

it('rechecks players, solid walls, barricades and fire before bringing someone back', () => {
  const site: RecallSite = { ...origin, id: 1, player: 3 };
  const { sites, panels, sim, put } = setup((at, tick) => tick < 20 && at.x >= x);
  const first = sites.spawn(site, 10)!;
  put(2, first);
  const next = sites.spawn(site, 11)!;
  expect(distance(next, first)).toBeGreaterThanOrEqual(1.2);
  expect(next.x).toBeGreaterThanOrEqual(x);
  expect(sites.spawn(site, 20)).toBeUndefined();
  panels.panels.push({ id: 1, x, y: 0, z: z + 0.85, yaw: 0, hp: 100 });
  sim.physics.addStatic({ x, y: 1, z: z - 0.85, hx: 8, hy: 1, hz: 0.1 });
  const clear = sites.spawn(site, 12)!;
  expect(clear.z).toBeCloseTo(z);
  expect(clear.x).toBeGreaterThan(x + 2.5);
});
