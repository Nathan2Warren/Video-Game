import { expect, it } from 'vitest';
import { PropKind, simulateKnock, CITY_WITH_BASE, initPhysics, miamiToWorld, PROP_STATE_TYPE, Simulation, TICK_HZ } from '@game/shared';
import { beachLamps, BEACH_PROP } from '@game/shared/miami-furniture-physics';
import { LampColliders } from '@game/shared/miami-lamp-physics';
import { lampRecordsOf } from '@game/shared/miami-tables';
import { PropsView } from '../props-view';

it('a late join sees a lamp down across tile eviction, then solid again on respawn', async () => {
  await initPhysics();
  const sim = new Simulation(CITY_WITH_BASE);
  const view = new PropsView(sim, sim.layout.lands, () => { throw new Error('Miami prop routed to core city'); });
  const at = miamiToWorld(69.78, -335.15);
  const records = lampRecordsOf([{ ...at, type: 'park-lantern', yaw: 0, span: 0, tint: 'warm', mapped: false }]);
  const id = BEACH_PROP.lamp;
  const now = TICK_HZ * 10;
  try {
    view.update({ type: PROP_STATE_TYPE, revision: 1, knocked: [{ id, at: 1, vx: 7, vz: 0 }] }, now);
    view.frame(now);
    expect(view.street.poses.size).toBe(0);
    const lights = beachLamps(records, 'south-beach');
    sim.props.streetLights = lights.props;
    const pole = lights.props.get(id)!;
    for (const grade of [-0.06, 0.08]) {
      const ground = (x: number) => grade * (x - pole.x);
      const fall = simulateKnock(pole, { at: 0, vx: 8, vz: 0 }, ground);
      const [, y, , , , qz, qw] = fall.slice(-7);
      const headX = pole.x - 2 * qz! * qw! * pole.postHeight!;
      const headY = y! + (1 - 2 * qz! * qz!) * pole.postHeight!;
      expect(headY - ground(headX)).toBeCloseTo(0.29, 1);
    }
    view.frame(now);
    const pose = view.street.poses.get(id)!;
    expect(pose.settled).toBe(true);
    expect(Math.abs(pose.qz)).toBeGreaterThan(0.65);

    const physics = sim.physics;
    physics.openZone('miami');
    const source = new LampColliders(records, null, lights.byRow);
    const ray = () => physics.raycast(at.x - 2, pose.y + 1, at.z, 1, 0, 0, 4);
    for (let i = 0; i < 2; i++) {
      expect(source.build(physics, [at], 10)).toBe(1);
      expect(ray()).toBeNull();
      if (!i) expect(source.trim(physics, [], 0)).toBe(1);
    }
    view.update({ type: PROP_STATE_TYPE, revision: 2, knocked: [] }, now + 1);
    expect(view.street.poses.size).toBe(0);
    expect(ray()?.prop).toBe(id);
  } finally {
    view.dispose();
    sim.physics.dispose();
  }
});

it('replaces a predicted bin tumble with the server trajectory on confirmation', async () => {
  await initPhysics();
  const sim = new Simulation(CITY_WITH_BASE);
  const view = new PropsView(sim, sim.layout.lands, () => {});
  const id = BEACH_PROP.furniture;
  const at = miamiToWorld(74.48, -337.32);
  sim.props.streetFurniture = new Map([[id, { id, ...at, kind: PropKind.Bin, yaw: 0 }]]);
  try {
    sim.props.knock(id, { at: 1, vx: 10, vz: 0 });
    view.knock(id, 10, 0, 1);
    view.frame(5);
    expect(view.street.poses.get(id)!.x).toBeGreaterThan(at.x);
    const confirmed = { id, at: 2, vx: -7, vz: 0 };
    view.update({ type: PROP_STATE_TYPE, revision: 1, knocked: [confirmed] }, 6);
    view.frame(TICK_HZ * 10);
    const pose = view.street.poses.get(id)!;
    expect(pose.settled).toBe(true);
    expect(pose.x).toBeLessThan(at.x);
    view.update({ type: PROP_STATE_TYPE, revision: 2, knocked: [confirmed] }, TICK_HZ * 11);
    expect(view.street.poses.get(id)).toBe(pose);
  } finally {
    view.dispose();
    sim.physics.dispose();
  }
});
