import { Buttons, landShape, miamiToLocal, miamiToWorld, RideKind, TICK_DT } from '@game/shared';
import { OdLine, OCEAN_DRIVE_SECTION, OCEAN_DRIVE_STREET_INPUT } from '@game/shared/miami-ocean-drive-street';
import { expect } from 'vitest';
import type { Room } from './room';

const { twoWay, oneWay, cycle, twoWayWidth } = OCEAN_DRIVE_STREET_INPUT;
const road = new OdLine([...twoWay.slice(1).reverse(), ...oneWay]);
const split = new OdLine(twoWay).length;
const clamp = (n: number) => Math.max(-1, Math.min(1, n));
const cycleEnd = split + cycle[1];
const cycleMiddle = (OCEAN_DRIVE_SECTION.islandEast + OCEAN_DRIVE_SECTION.eastKerb) / 2;

/** Follow the real street south in a car, north on foot and by bicycle.
 * The joins at 14th Place and 5th are open intersections, not cycle lane. */
export async function oceanRoute(room: Room, mode: 'car' | 'bike' | 'walk') {
  const driving = mode === 'car';
  const dir = driving ? 1 : -1;
  const start = driving ? 0 : road.length;
  const end = driving ? road.length : 0;
  const offset = (s: number) => {
    if (driving) return twoWayWidth / 4 * Math.max(0, clamp((split - s) / 20));
    if (s < split) return cycleMiddle + (cycleMiddle + twoWayWidth / 4) * clamp((s - split) / 12);
    return cycleMiddle * Math.max(0, Math.min(1, (cycleEnd + 20 - s) / 20));
  };
  const at = (s: number) => miamiToWorld(...road.at(s, offset(s)));
  const a = at(start);
  const yaw = road.yaw(start) + (driving ? Math.PI : 0);
  const stand = [a.x + (driving ? 2.4 : 0) * Math.cos(yaw), a.z - (driving ? 2.4 : 0) * Math.sin(yaw), yaw].map((v) => v.toFixed(3)).join(',');
  await room.miami.ready();
  await room.prepareStart(stand);
  const spawn = room.startAt(stand);
  expect(spawn, stand).not.toBeNull();
  const player = room.addPlayer(spawn!);
  const body = room.sim.players.get(player.id)!;
  let seq = 0;
  function input(moveX = 0, moveZ = 0, heading = yaw, buttons = 0) {
    room.receiveInputs(player.id, [{ seq: ++seq, moveX, moveZ, yaw: heading, buttons }]);
    room.step();
  }
  for (let i = 0; i < 30; i++) input();
  const car = driving ? room.sim.vehicles.get(room.sim.parkVehicle({ ...a, yaw }))! : undefined;
  const health = car?.health;
  if (mode === 'bike') {
    const bike = [...room.sim.rides.values()].find((r) => r.kind === RideKind.Bike)!;
    Object.assign(bike, a, { y: body.y, yaw });
  }
  if (mode !== 'walk') {
    input();
    input(0, 0, yaw, Buttons.Use);
    input();
    if (driving) expect(car?.driver).toBe(player.id);
    else expect(body.ride).toBeTruthy();
  }
  const v = car ?? body;
  let previous = start;
  let drift = 0;
  for (let tick = 0; tick < (driving ? 190 : 420) / TICK_DT; tick++) {
    const local = miamiToLocal(v.x, v.z);
    const { s, u } = road.project(local.x, local.z);
    drift = Math.max(drift, Math.abs(u - offset(s)));
    // Check all four corners of the collision box, including through the bend into 5th.
    if (car) {
      const { halfWidth, halfLength } = landShape(car);
      for (const dx of [-halfWidth, halfWidth]) for (const dz of [-halfLength, halfLength]) {
        const x = local.x + dx * Math.cos(car.yaw) + dz * Math.sin(car.yaw);
        const z = local.z - dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw);
        const wheel = road.project(x, z);
        const p = miamiToWorld(x, z);
        const height = room.sim.physics.carGround(p.x, p.z, car.y).y;
        if (Math.abs(wheel.u) > (wheel.s < split ? twoWayWidth / 2 : OCEAN_DRIVE_SECTION.mappedHalf) || Math.abs(car.y - height) > 0.25 ||
            car.vy !== undefined || car.sinking || car.driver !== player.id) {
          throw new Error(JSON.stringify({ s, u, wheel, height, car }));
        }
      }
    }
    if (Math.abs(end - s) < 0.25) {
      expect(Math.round(road.length)).toBe(1475);
      expect(drift).toBeLessThan(1.2);
      if (mode === 'bike') expect(body.ride).toBeTruthy();
      if (car) expect(car.health).toBe(health);
      expect(body.health).toBe(100);
      return;
    }
    if (tick % 30 === 0) {
      if (tick && dir * (s - previous) < 0.5) throw new Error(JSON.stringify({ mode, tick, s, u, v, drift }));
      previous = s;
      await new Promise<void>((done) => setImmediate(done));
    }
    const bend = s > road.length - 85;
    const ahead = at(s + dir * (driving ? (bend ? 3.6 : 7) : 2));
    const want = Math.atan2(v.x - ahead.x, v.z - ahead.z);
    const error = v.yaw - want;
    const target = driving && !bend ? 12 : 5;
    input(mode === 'walk' ? 0 : clamp(Math.atan2(Math.sin(error), Math.cos(error)) * 3),
      mode === 'walk' ? -1 : clamp(((v.speed ?? 0) - target) * 0.5), want);
  }
  throw new Error('Did not reach the far end of Ocean Drive');
}
