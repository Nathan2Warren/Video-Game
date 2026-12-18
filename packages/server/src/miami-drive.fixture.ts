import { readLocal } from '../../../tools/miami/src/data';
import { Buttons, miamiToWorld, TICK_DT } from '@game/shared';
import { expect } from 'vitest';
import type { Room } from './room';

type Road = { id: string; points: [number, number][]; widthM: number; oneway?: string };
const streets = readLocal<{ items: Road[] }>('streets.json');

// Overture segment ids in driving order. Include the last part of the south
// landing and carry on onto South Dixie to cross the detail boundary.
// Biscayne starts at the bend on the north bank and runs to NE 13th by I-395.
export const drives = [
  { name: 'Brickell Avenue', metres: 3032, ids: '417c2fdd 37869d0b 26d7561a e53abc1e 480ca057 27a54e5a 888d149a e6b18b24 2a97b32c 77f3df70 ae210cf0 910f7e74 ecbab3a7 6b7ce4fb 071d44ef f6bab9d0 a14c7978 2ee2bdbc 1ea27a28 86d807a4 926d2e1d b53c5405 562ac8b0 5a0e024e 699fed10 a46c8975 1855f134 035e4a2f' },
  { name: 'Biscayne Boulevard', metres: 1975, ids: '0866e8e9 1fa7a86d 6d1d8961 1027ff42 133b3f97 11e020fd 02eb636a c3d2b243 80061423 898ca416 77750f2d 8870649b c116bd6e 1a4cad87 711b1fdf 2ae5fc79 9855ff42 a8ebd59a 6fb087c2' },
  { name: 'SE 7th Street under Brickell City Centre', metres: 283, ids: '26453ea0' },
  { name: '8th Street past Brickell City Centre', metres: 500, ids: '50b17fc9 eaef5013 9152276b f533f1d3' },
  { name: 'South Miami Avenue through Brickell City Centre', metres: 295, ids: 'a6286aa1 dccb72a2 47a3c4f6' },
  { name: 'Biscayne Boulevard southbound under I-395', metres: 258, ids: 'd8e51102 eaafe936 979d20d5 68c2ff3d' },
  { name: 'the skew link under the westbound I-395 joint', metres: 132, ids: 'fcc20cdb' },
  { name: 'NW 1st Avenue under I-395', metres: 245, ids: '2cb80939 e520fe86' },
  { name: 'North Miami Avenue under I-395', metres: 251, ids: 'cd256fb8 441a3dcc 488c8249 8543dee9' },
  { name: 'NW 4th Street under I-95', metres: 166, ids: '7e24b4d3 ff3b89c1' },
  { name: 'NW 10th Street under I-95', metres: 335, ids: '5d8ed36a' },
  { name: 'NW 5th Street under MiamiCentral', metres: 149, ids: 'd73fb5ce' },
];

function path(ids: string) {
  const points: { x: number; z: number; s: number; width: number }[] = [];
  for (const key of ids.split(' ')) {
    const [road, duplicate] = streets.items.filter((r) => r.id.startsWith(key));
    if (!road || duplicate) throw new Error(key);
    const reverse = key === '6fb087c2';
    if (reverse || ['2cb80939', 'e520fe86', '7e24b4d3', 'ff3b89c1'].includes(key)) expect(road.oneway).toBeUndefined();
    else expect(road.oneway).toBe('forward');
    const line = reverse ? road.points.slice().reverse() : road.points;
    const from = key === '417c2fdd' ? 3 : 0;
    for (const [i, [x, z]] of line.entries()) {
      if (i < from || (key === '035e4a2f' && i > 1)) continue;
      const p = miamiToWorld(x, z);
      const prev = points.at(-1);
      const ds = prev ? Math.hypot(p.x - prev.x, p.z - prev.z) : 0;
      if (prev && !i) {
        expect(ds, key).toBeLessThan(0.5);
        continue;
      }
      points.push({ ...p, s: (prev?.s ?? 0) + ds, width: road.widthM });
    }
  }
  return points;
}

/** A player at the wheel. Only steering and throttle after boarding, with the
 * shipped colliders, height field and street furniture streaming as we go. */
export async function driveStreet(room: Room, ids: string, metres: number): Promise<void> {
  const route = path(ids);
  const a = route[0]!, b = route[1]!;
  const yaw = Math.atan2(a.x - b.x, a.z - b.z);
  const at = [a.x + Math.cos(yaw) * 2.5, a.z - Math.sin(yaw) * 2.5, yaw].map((v) => v.toFixed(3)).join(',');
  await room.prepareStart(at);
  const player = room.addPlayer(room.startAt(at)!);
  let seq = 0;
  function input(moveX = 0, moveZ = 0, buttons = 0) {
    room.receiveInputs(player.id, [{ seq: ++seq, moveX, moveZ, buttons, yaw }]);
    room.step();
  }
  for (let i = 0; i < 30; i++) input();
  const id = room.sim.parkVehicle({ x: a.x, z: a.z, yaw });
  input();
  input(0, 0, Buttons.Use);
  input();
  const car = room.sim.vehicles.get(id)!;
  expect(car.driver).toBe(player.id);

  let index = 1;
  const length = route.at(-1)!.s;
  expect(Math.round(length)).toBe(metres);
  const project = (start: typeof a, end: typeof a) =>
    ((car.x - start.x) * (end.x - start.x) + (car.z - start.z) * (end.z - start.z)) / (end.s - start.s);
  for (let tick = 0; tick < (length / 7 + 10) / TICK_DT; tick++) {
    let start = route[index - 1]!, end = route[index]!;
    let t = project(start, end);
    while (t >= end.s - start.s && index + 1 < route.length) {
      start = end;
      end = route[++index]!;
      t = project(start, end);
    }
    const s = start.s + t;
    const offset = Math.abs((car.x - start.x) * (end.z - start.z) - (car.z - start.z) * (end.x - start.x)) / (end.s - start.s);
    if (offset + 1 > end.width / 2 || tick > 90 && car.speed < 1) throw new Error(JSON.stringify({ s, offset, start, end, car }));
    if (s >= length - 1) {
      for (const tiles of Object.values(room.miami.tiles)) expect(tiles.loaded).toBeGreaterThan(0);
      expect(car.driver).toBe(player.id);
      return;
    }
    // Steer towards the centreline eight metres ahead at about 43 km/h.
    const target = Math.min(length, s + 8);
    let j = index;
    while (route[j]!.s < target) j++;
    const c = route[j - 1]!, d = route[j]!;
    const f = (target - c.s) / (d.s - c.s);
    const error = car.yaw - Math.atan2(car.x - c.x - (d.x - c.x) * f, car.z - c.z - (d.z - c.z) * f);
    const steer = Math.atan2(Math.sin(error), Math.cos(error)) * 2;
    input(Math.max(-1, Math.min(1, steer)), car.speed < 12 ? -1 : 0);
    if (tick % 30 === 0) await new Promise<void>((done) => setImmediate(done));
  }
  throw new Error('Failed to finish drive');
}
