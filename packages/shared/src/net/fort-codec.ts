import { GUARD_HP, PLATE_HP, SOCKETS, type FortState } from '../zombies/fortifications';
import { VEHICLE_HEALTH } from '../vehicle';

export const fortSize = (f: FortState) => 10 + (f.offer ? 9 : 0) + f.cars.length * 9;

function check(f: FortState): void {
  if (f.power.length !== 3 || f.power.some(n => !Number.isInteger(n) || n < 0 || n > 65535) ||
      f.missing >>> SOCKETS.length || f.cars.length > 255 ||
      (f.offer && (!f.offer.id || !f.offer.generation || f.offer.health < 1 || f.offer.health > VEHICLE_HEALTH))) {
    throw new Error('bad fortification state');
  }
  const ids = new Set<number>();
  for (const c of f.cars) {
    if (!c.id || ids.has(c.id) || !Number.isInteger(c.guard) || c.guard < -1 || c.guard > GUARD_HP ||
        !Number.isFinite(c.buffer) || (c.buffer !== -1 && (c.buffer < 0 || c.buffer > PLATE_HP)) ||
        (c.guard === -1 && c.buffer === -1)) throw new Error('bad car reinforcement');
    ids.add(c.id);
  }
}

export function writeFort(f: FortState, v: DataView, at: number): number {
  check(f);
  v.setUint16(at, f.missing);
  for (const n of f.power) { at += 2; v.setUint16(at, n); }
  at += 2;
  v.setUint8(at++, f.cars.length);
  v.setUint8(at++, Number(!!f.offer));
  if (f.offer) {
    v.setUint32(at, f.offer.id);
    v.setUint32(at + 4, f.offer.generation);
    v.setUint8(at + 8, f.offer.health);
    at += 9;
  }
  for (const c of f.cars) {
    v.setUint32(at, c.id);
    v.setInt8(at + 4, c.guard);
    v.setFloat32(at + 5, c.buffer);
    at += 9;
  }
  return at;
}

export function readFort(v: DataView, at: number): FortState {
  if (at + 10 > v.byteLength) throw new Error('short fortification state');
  const f: FortState = { missing: v.getUint16(at), power: [], cars: [] };
  for (let i = 0; i < 3; i++) { at += 2; f.power.push(v.getUint16(at)); }
  at += 2;
  const count = v.getUint8(at++);
  const offer = v.getUint8(at++);
  if (offer > 1 || at + 9 * (count + offer) > v.byteLength) throw new Error('bad fortification length');
  if (offer) {
    f.offer = { id: v.getUint32(at), generation: v.getUint32(at + 4), health: v.getUint8(at + 8) };
    at += 9;
  }
  for (let i = 0; i < count; i++, at += 9) {
    f.cars.push({ id: v.getUint32(at), guard: v.getInt8(at + 4), buffer: v.getFloat32(at + 5) });
  }
  check(f);
  return f;
}
