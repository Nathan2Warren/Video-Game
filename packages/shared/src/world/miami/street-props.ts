import { PropKind, STREAMED_PROP_START, STREET, type KnockableProp } from '../../props';
import { miamiToWorld } from './frame';
import type { ViewIndex } from './district-index';
import type { MiamiFurnitureRecords } from './furniture-table';
import type { MiamiLampRecords } from './lamps-table';
import { MIAMI_LAMP_TYPES, MIAMI_LAMP_SPECS } from './street-lights';
import { MIAMI_FURNITURE_KINDS } from './street-furniture';
import type { PostSource, ZoneProp } from './lamp-physics';
import { OD_CAFE, odCafeTables } from './ocean-drive-cafes';
import { SOUTH_BEACH_CAFES } from './espanola-data';

// Ids are local to the South Beach tables. Each district file preserves the
// whole file's tile order and within-tile order, independent of load order.
export const BEACH_PROP = { lamp: STREAMED_PROP_START, furniture: 0xa000, table: 0xc000, chair: 0xd000 } as const;

type Rows = MiamiLampRecords | MiamiFurnitureRecords;
function* beachRows(r: Rows, owners: ViewIndex | 'south-beach'): Generator<[number, number]> {
  let row = 0;
  for (const [key, [a, b]] of r.tiles) {
    if (owners !== 'south-beach' && owners.get(key) !== 'south-beach') continue;
    for (let i = a; i < b; i++) yield [i, row++];
  }
  if (row > 0x2000) throw new Error('South Beach street prop id overflow');
}

export function beachLamps(r: MiamiLampRecords, owners: ViewIndex | 'south-beach') {
  const props = new Map<number, KnockableProp>();
  const byRow = new Map<number, KnockableProp>();
  for (const [i, row] of beachRows(r, owners)) {
    const type = MIAMI_LAMP_TYPES[r.type[i]!]!;
    if (!MIAMI_LAMP_SPECS[type].radius) continue;
    const id = BEACH_PROP.lamp + row;
    const lamp = { id, kind: PropKind.StreetLight, postHeight: MIAMI_LAMP_SPECS[type].height, x: r.x[i]!, z: r.z[i]!, yaw: r.yaw[i]! };
    props.set(id, lamp);
    byRow.set(i, lamp);
  }
  return { props, byRow };
}

/** Reuse the post stream for individual colliders, under its own cell key.
 * Only the tables obstruct walkers. Bins, benches and chairs keep the old walk-through paths. */
export function beachFurniture(r: MiamiFurnitureRecords, owners: ViewIndex | 'south-beach') {
  const props = new Map<number, KnockableProp>();
  const bodies: (ZoneProp & { height: number; radius: number })[] = [];
  const xs: number[] = [], zs: number[] = [];
  const add = (prop: KnockableProp, height: number, radius: number, size?: { w: number; d: number }) => {
    props.set(prop.id, prop);
    xs.push(prop.x);
    zs.push(prop.z);
    bodies.push({ id: prop.id, height, radius, ...(size && { vehicleOnly: true, box: { hx: size.w / 2, hz: size.d / 2, yaw: prop.yaw } }) });
  };
  for (const [i, row] of beachRows(r, owners)) {
    const k = MIAMI_FURNITURE_KINDS[r.kind[i]!];
    if (k !== 'bench' && k !== 'bin') continue;
    const size = STREET[k];
    add({ id: BEACH_PROP.furniture + row, kind: k === 'bench' ? PropKind.Bench : PropKind.Bin, x: r.x[i]!, z: r.z[i]!, yaw: r.yaw[i]! },
      size.h, Math.hypot(size.w, size.d) / 2, size);
  }
  let chair = BEACH_PROP.chair;
  const tables = odCafeTables(SOUTH_BEACH_CAFES);
  for (const [i, t] of tables.entries()) {
    add({ id: BEACH_PROP.table + i, kind: PropKind.ParasolTable, ...miamiToWorld(t.x, t.z), yaw: t.yaw }, 0.76, t.kerbside ? OD_CAFE.kerbside.r - 0.02 : OD_CAFE.table4.r - 0.02);
    for (const seat of t.chairs) {
      add({ id: chair++, kind: PropKind.CafeChair, ...miamiToWorld(seat.x, seat.z), yaw: seat.yaw }, STREET.cafeChair.h, 0.45, STREET.cafeChair);
    }
  }
  if (tables.length > BEACH_PROP.chair - BEACH_PROP.table || chair > 0x10000) throw new Error('South Beach café id overflow');
  const source: PostSource = {
    count: xs.length, x: Float32Array.from(xs), z: Float32Array.from(zs),
    radius: (i) => bodies[i]!.radius, height: (i) => bodies[i]!.height, prop: (i) => bodies[i],
  };
  return { props, source };
}
