import { GEAR_CAP, GEAR_KINDS, GEAR_LIMIT, GEAR_USES, GUARD_HP, UTILITIES, PACKABLE, PLATE_HP, SOCKETS, type FieldGear, type FortState } from '../zombies/fortifications';
import { VEHICLE_HEALTH } from '../vehicle';

// The offer byte also holds the gear count. With no gear the packet is unchanged.
const PACKED = 128;
const WIDE_IDS = 64;
const wide = (g: FieldGear) => g.id > 255 || g.owner > 255;
const gearBytes = (large: boolean, electric: boolean) => 2 + (large ? 8 : 2) + 4 * 4 + (electric ? 2 : 0);

export function fortSize(f: FortState): number {
  let bytes = 10 + (f.offer ? 9 : 0) + f.cars.length * 9;
  if (f.gear) {
    if (f.gear.length > GEAR_LIMIT) throw new Error('too much field gear');
    for (const g of f.gear) bytes += gearBytes(wide(g), g.kind === 'electric');
  }
  return bytes;
}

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
  if (!f.gear?.length) return;
  if (f.gear.length > GEAR_LIMIT) throw new Error('too much field gear');
  ids.clear(); // Cars and gear have independent id spaces.
  const panels = new Set<number>();
  const counts = new Map<string, number>();
  for (const g of f.gear) {
    const n = (counts.get(g.kind) ?? 0) + 1;
    const uses = GEAR_USES[g.kind];
    if (!GEAR_KINDS.includes(g.kind) || n > GEAR_CAP[g.kind] ||
        !g.id || g.id !== (g.id >>> 0) || ids.has(g.id) || !g.owner || g.owner !== (g.owner >>> 0) ||
        typeof g.packed !== 'boolean' || (g.packed && !PACKABLE.includes(g.kind)) ||
        !Number.isInteger(g.remaining) || g.remaining < (uses && !(UTILITIES as readonly string[]).includes(g.kind) ? 1 : 0) || g.remaining > uses ||
        !Number.isFinite(Math.fround(g.x) + Math.fround(g.y) + Math.fround(g.z) + Math.fround(g.yaw))) {
      throw new Error('bad field gear');
    }
    if (g.kind === 'electric') {
      if (!Number.isInteger(g.panel) || g.panel < 1 || g.panel > 65535 || panels.has(g.panel)) throw new Error('bad electric panel');
      panels.add(g.panel);
    } else if (g.panel !== 0) throw new Error('unexpected panel');
    counts.set(g.kind, n);
    ids.add(g.id);
  }
}

export function writeFort(f: FortState, v: DataView, at: number): number {
  check(f);
  v.setUint16(at, f.missing);
  for (const n of f.power) { at += 2; v.setUint16(at, n); }
  at += 2;
  v.setUint8(at++, f.cars.length);
  v.setUint8(at++, Number(!!f.offer) | ((f.gear?.length ?? 0) << 1));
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
  if (f.gear) for (const g of f.gear) {
    const large = wide(g);
    v.setUint8(at++, GEAR_KINDS.indexOf(g.kind) | (large ? WIDE_IDS : 0) | (g.packed ? PACKED : 0));
    v.setUint8(at++, g.remaining);
    if (large) {
      v.setUint32(at, g.id);
      v.setUint32(at + 4, g.owner);
      at += 8;
    } else {
      v.setUint8(at++, g.id);
      v.setUint8(at++, g.owner);
    }
    v.setFloat32(at, g.x);
    v.setFloat32(at + 4, g.y);
    v.setFloat32(at + 8, g.z);
    v.setFloat32(at + 12, g.yaw);
    at += 16;
    if (g.kind === 'electric') { v.setUint16(at, g.panel); at += 2; }
  }
  return at;
}

export function readFort(v: DataView, at: number): FortState {
  if (at + 10 > v.byteLength) throw new Error('short fortification state');
  const f: FortState = { missing: v.getUint16(at), power: [], cars: [] };
  for (let i = 0; i < 3; i++) { at += 2; f.power.push(v.getUint16(at)); }
  at += 2;
  const count = v.getUint8(at++);
  const flags = v.getUint8(at++);
  const offer = flags & 1;
  const gear = flags >> 1;
  if (gear > GEAR_LIMIT || at + 9 * (count + offer) > v.byteLength) throw new Error('bad fortification length');
  if (offer) {
    f.offer = { id: v.getUint32(at), generation: v.getUint32(at + 4), health: v.getUint8(at + 8) };
    at += 9;
  }
  for (let i = 0; i < count; i++, at += 9) {
    f.cars.push({ id: v.getUint32(at), guard: v.getInt8(at + 4), buffer: v.getFloat32(at + 5) });
  }
  for (let i = 0; i < gear; i++) {
    if (at >= v.byteLength) throw new Error('missing field gear');
    const tag = v.getUint8(at);
    const kind = GEAR_KINDS[tag & ~(PACKED | WIDE_IDS)];
    const large = !!(tag & WIDE_IDS);
    if (!kind || at + gearBytes(large, kind === 'electric') > v.byteLength) throw new Error('bad field gear length');
    const remaining = v.getUint8(at + 1);
    const id = large ? v.getUint32(at + 2) : v.getUint8(at + 2);
    const owner = large ? v.getUint32(at + 6) : v.getUint8(at + 3);
    // The enclosing message uses fortSize to find the next section.
    if (large && id <= 255 && owner <= 255) throw new Error('noncanonical field gear ids');
    at += large ? 10 : 4;
    const x = v.getFloat32(at), y = v.getFloat32(at + 4), z = v.getFloat32(at + 8), yaw = v.getFloat32(at + 12);
    at += 16;
    const panel = kind === 'electric' ? v.getUint16(at) : 0;
    if (kind === 'electric') at += 2;
    (f.gear ??= []).push({ kind, packed: !!(tag & PACKED), remaining, id, owner, x, y, z, yaw, panel });
  }
  check(f);
  return f;
}
