import { BOUNTY_NAME_MAX, wireName } from './bounty-codec';

/** One room-wide event on changes only. The regular player snapshots already carry HP. */
export const ROSTER_TYPE = 74;

export interface RosterRow {
  id: number;
  name: string;
  /** Session tallies in free and military rooms; infected kills and unspent points this run in survival. */
  kills: number;
  deaths: number;
  points: number;
  /** Currently playing the co-op run, excluding eliminated players who respawn outside it. */
  survivor: boolean;
  /** Server-measured round trip, absent before the first pong or if the sample has gone stale. */
  pingMs?: number;
}

export interface RosterMessage {
  type: typeof ROSTER_TYPE;
  players: RosterRow[];
}

// Row: id u16, three u32 counters, survivor flag, ping u16 and a length-prefixed ASCII name.
const FIXED = 18;
const NO_PING = 0xffff;
export function rosterSize(m: RosterMessage): number {
  if (m.players.length > 255) throw new Error('roster too large');
  return m.players.reduce((bytes, p) => bytes + FIXED + wireName(p.name).length, 1);
}

export function writeRoster(m: RosterMessage, view: DataView, o: number): void {
  view.setUint8(o++, m.players.length);
  for (const p of m.players) {
    view.setUint16(o, p.id); o += 2;
    view.setUint32(o, p.kills); o += 4;
    view.setUint32(o, p.deaths); o += 4;
    view.setUint32(o, p.points); o += 4;
    view.setUint8(o++, Number(p.survivor));
    view.setUint16(o, p.pingMs ?? NO_PING); o += 2;
    const name = wireName(p.name);
    view.setUint8(o++, name.length);
    for (let i = 0; i < name.length; i++) view.setUint8(o++, name.charCodeAt(i));
  }
}

export function readRoster(view: DataView, start: number, need: (bytes: number) => void): RosterMessage {
  need(1);
  let o = start;
  const count = view.getUint8(o++);
  const players: RosterRow[] = [];
  for (let i = 0; i < count; i++) {
    need(o - start + FIXED);
    const id = view.getUint16(o); o += 2;
    const kills = view.getUint32(o); o += 4;
    const deaths = view.getUint32(o); o += 4;
    const points = view.getUint32(o); o += 4;
    const active = view.getUint8(o++);
    const pingMs = view.getUint16(o); o += 2;
    const length = view.getUint8(o++);
    if (length > BOUNTY_NAME_MAX || active > 1) throw new Error('invalid roster row');
    need(o - start + length);
    let name = '';
    for (let j = 0; j < length; j++) name += String.fromCharCode(view.getUint8(o++));
    players.push({ id, kills, deaths, points, survivor: active === 1, name, ...(pingMs === NO_PING ? {} : { pingMs }) });
  }
  return { type: ROSTER_TYPE, players };
}
