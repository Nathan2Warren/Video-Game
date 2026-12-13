import { FERRY_DOCKS } from '../world/ferries';

export const FERRY_TRIP_TYPE = 79;
export const FERRY_TRIP_BYTES = 6;

/** Server to the rider only. Both dock names come from the shared table. */
export interface FerryTripMessage {
  type: typeof FERRY_TRIP_TYPE;
  from: number;
  to: number;
  arriveTick: number;
}

export function writeFerryTrip(m: FerryTripMessage, view: DataView, start: number): void {
  view.setUint8(start, m.from);
  view.setUint8(start + 1, m.to);
  view.setUint32(start + 2, m.arriveTick);
}

/** A journey must join two docks on opposite shores. */
export function readFerryTrip(view: DataView, start: number): FerryTripMessage | null {
  if (view.byteLength !== start + FERRY_TRIP_BYTES) return null;
  const from = view.getUint8(start);
  const to = view.getUint8(start + 1);
  const target = FERRY_DOCKS[to];
  if (!target || !FERRY_DOCKS[from]?.boarding.some((spot) => spot.to === target.id)) return null;
  return { type: FERRY_TRIP_TYPE, from, to, arriveTick: view.getUint32(start + 2) };
}
