import { beforeAll, expect, it, onTestFinished } from 'vitest';
import { TICK_DT } from '../constants';
import { Buttons, MoveMode } from '../movement';
import { initPhysics } from '../physics';
import { Predictor } from '../prediction';
import { Simulation } from '../sim';
import { CITY } from '../world/city';
import { BARRICADE_HP } from './barricades';

beforeAll(() => initPhysics());

function setup(yaw = 0, side = 1) {
  const sim = new Simulation(CITY);
  onTestFinished(() => sim.dispose());
  const panel = { id: 1, x: 8, y: 0, z: 32, yaw, hp: BARRICADE_HP };
  sim.physics.barricades = [panel];
  const x = panel.x + side * Math.sin(yaw) * 0.75;
  const z = panel.z + side * Math.cos(yaw) * 0.75;
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 1, vehicle: 0 });
  const command = (seq: number, jump = false) => ({ seq, moveX: 0, moveZ: 0, yaw: yaw + (side < 0 ? Math.PI : 0), buttons: jump ? Buttons.Jump : 0 });
  const run = (seq: number, jump = false) => {
    sim.applyInput(1, command(seq, jump), TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, panel, command, run };
}

it('replays the second tap against an angled panel from an airborne correction on the reverse side', () => {
  const yaw = Math.fround(Math.PI / 4);
  const { sim, panel, command, run } = setup(yaw, -1);
  const client = setup(yaw, -1).sim;
  const predictor = new Predictor(client, 1);
  for (let i = 1; i <= 55; i++) {
    const jump = i === 1 || i === 7;
    const correction = { ...sim.players.get(1)! };
    const server = run(i, jump);
    predictor.apply(command(i, jump));
    if (i === 7) {
      predictor.reconcile(correction, [], i - 1);
      expect(server.mode).toBe(MoveMode.Ledge);
    }
    expect(predictor.state).toMatchObject({ x: server.x, y: server.y, z: server.z });
  }
  const landed = sim.players.get(1)!;
  expect(landed.x).toBeGreaterThan(panel.x);
  expect(landed.z).toBeGreaterThan(panel.z);
  expect(landed.y).toBeCloseTo(panel.y);
});

it.each(['late tap', 'second panel', 'low ceiling', 'blocked landing'])('keeps a normal jump for a %s', (obstacle) => {
  const { sim, panel, run } = setup();
  if (obstacle === 'second panel') sim.physics.barricades = [panel, { ...panel, id: 2, z: panel.z - 1 }];
  if (obstacle === 'low ceiling' || obstacle === 'blocked landing') {
    const overhead = obstacle === 'low ceiling';
    sim.physics.addProp(9001, [{ x: panel.x, y: overhead ? 2.9 : 0.5, z: panel.z - (overhead ? 0 : 0.85), hx: 1, hy: 0.1, hz: 0.2, yaw: 0 }]);
  }
  const second = obstacle === 'late tap' ? 14 : 6;
  expect(run(1, true).mode).toBe(MoveMode.Jump);
  for (let i = 2; i < second; i++) run(i);
  expect(run(second, true).mode).toBe(MoveMode.Jump);
});
