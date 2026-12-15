import { LADDER } from '../gun-game';
import { BOUNTY_NAME_MAX, wireName } from './bounty-codec';

export const GUN_GAME_TYPE = 80;
const phases = ['waiting', 'countdown', 'live', 'paused', 'results'] as const;
const outcomes = ['none', 'win', 'draw', 'abandoned'] as const;
export type GunPhase = typeof phases[number];

export interface GunRow {
  id: number;
  name: string;
  stage: number;
  kills: number;
  deaths: number;
  away: boolean;
  winner: boolean;
  shield: number;
  respawn: number;
  /** ID of the player responsible for a setback in this revision, or zero. */
  setback: number;
}

export interface GunGameMessage {
  type: typeof GUN_GAME_TYPE;
  round: number;
  revision: number;
  tick: number;
  phase: GunPhase;
  outcome: typeof outcomes[number];
  left: number;
  live: number;
  pause: number;
  rows: GunRow[];
}

// All times in server ticks. Full state on transitions and roster changes, including frozen result names.
const HEADER = 21;
const ROW = 15;
export function gunSize(m: GunGameMessage): number {
  if (m.rows.length > 255) throw new Error('gun game roster too large');
  return m.rows.reduce((size, p) => size + ROW + wireName(p.name).length, HEADER);
}

export function writeGun(m: GunGameMessage, v: DataView, o: number): void {
  for (const n of [m.round, m.revision, m.tick]) { v.setUint32(o, n); o += 4; }
  v.setUint8(o++, phases.indexOf(m.phase));
  v.setUint8(o++, outcomes.indexOf(m.outcome));
  for (const n of [m.left, m.live, m.pause]) { v.setUint16(o, n); o += 2; }
  v.setUint8(o++, m.rows.length);
  for (const p of m.rows) {
    for (const n of [p.id, p.kills, p.deaths, p.shield, p.respawn, p.setback]) { v.setUint16(o, n); o += 2; }
    v.setUint8(o++, p.stage);
    v.setUint8(o++, Number(p.away) | (Number(p.winner) << 1));
    const name = wireName(p.name);
    v.setUint8(o++, name.length);
    for (let i = 0; i < name.length; i++) v.setUint8(o++, name.charCodeAt(i));
  }
}

export function readGun(v: DataView, o: number): GunGameMessage {
  const u32 = () => { const n = v.getUint32(o); o += 4; return n; };
  const u16 = () => { const n = v.getUint16(o); o += 2; return n; };
  const byte = () => v.getUint8(o++);
  const round = u32(), revision = u32(), tick = u32();
  const phase = phases[byte()], outcome = outcomes[byte()];
  if (!phase || !outcome || (phase === 'results') !== (outcome !== 'none')) throw new Error('bad round state');
  const left = u16(), live = u16(), pause = u16(), count = byte();
  const rows: GunRow[] = [];
  const ids = new Set<number>();
  for (let i = 0; i < count; i++) {
    const id = u16(), kills = u16(), deaths = u16(), shield = u16(), respawn = u16(), setback = u16();
    const stage = byte(), flags = byte(), length = byte();
    if (!id || ids.has(id) || !stage || stage > LADDER.length || flags > 3 || length > BOUNTY_NAME_MAX) throw new Error('bad gun game row');
    ids.add(id);
    let name = '';
    for (let j = 0; j < length; j++) name += String.fromCharCode(byte());
    rows.push({ id, name, stage, kills, deaths, shield, respawn, setback, away: !!(flags & 1), winner: !!(flags & 2) });
  }
  if (o !== v.byteLength || rows.some(p => p.winner) !== (outcome === 'win')) throw new Error('bad gun game result');
  return { type: GUN_GAME_TYPE, round, revision, tick, phase, outcome, left, live, pause, rows };
}
