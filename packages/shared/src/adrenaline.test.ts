import { beforeAll, expect, it } from 'vitest';
import { TICK_DT, TICK_HZ } from './constants';
import { RUN_SPEED } from './movement';
import { initPhysics } from './physics';
import { Predictor } from './prediction';
import { Simulation } from './sim';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

it('predicts the 25% Adrenaline boost and returns to normal speed when it ends', () => {
  const server = new Simulation(CITY);
  const client = new Simulation(CITY);
  try {
    // Head east down the clear cross street south of the spawn tower.
    const start = { x: 8, y: 0, z: 32, vx: 0, vz: 0, yaw: -Math.PI / 2, vehicle: 0 };
    server.setPlayer(1, { ...start });
    const predictor = new Predictor(client, 1);
    predictor.reconcile({ ...start }, [], 0);
    let boosted = true;
    server.adrenaline = client.adrenaline = id => id === 1 && boosted;
    let seq = 0;
    for (const speed of [RUN_SPEED * 1.25, RUN_SPEED]) {
      for (let i = 0; i < TICK_HZ; i++) {
        const input = { seq: ++seq, moveX: 0, moveZ: -1, yaw: start.yaw, buttons: 0 };
        server.applyInput(1, input, TICK_DT);
        predictor.apply(input);
      }
      expect(server.players.get(1)!.vx).toBeCloseTo(speed, 1);
      expect(predictor.state!.x).toBeCloseTo(server.players.get(1)!.x, 5);
      boosted = false;
    }
  } finally {
    server.dispose();
    client.dispose();
  }
});
