import { CROSSING_COMMANDS, JOBS, ROUTES, type CrossingOrder, type CrossingState } from '../zombies/crossing';

export const CROSSING_ORDER = 250;
export const ORDER_LENGTH = 11;
export const crossingSize = (s: CrossingState) => 19 + 5 * s.members.length;
export class CrossingCodecError extends Error {}
const fail = (): never => { throw new CrossingCodecError('invalid crossing'); };
const uint = (n: number) => (n >>> 0) === n;

export function writeOrder(view: DataView, o: number, q: CrossingOrder): void {
  const action = CROSSING_COMMANDS.indexOf(q.crossing);
  if (action < 0 || !q.runId || !uint(q.runId) || !uint(q.purchases) || !Number.isInteger(q.wave) ||
      q.wave < 1 || q.wave > 5 || (q.renew && (q.crossing === 'release' || q.crossing === 'cancel'))) fail();
  view.setUint8(o, CROSSING_ORDER);
  view.setUint8(o + 1, action | (q.renew ? 128 : 0));
  view.setUint8(o + 2, q.wave);
  view.setUint32(o + 3, q.runId);
  view.setUint32(o + 7, q.purchases);
}

export function readOrder(v: DataView, o: number): CrossingOrder {
  if (v.byteLength !== o + ORDER_LENGTH) fail();
  const raw = v.getUint8(o + 1);
  const crossing = CROSSING_COMMANDS[raw & 127] ?? fail();
  const wave = v.getUint8(o + 2), runId = v.getUint32(o + 3);
  const renew = !!(raw & 128);
  if (!wave || wave > 5 || !runId || (renew && (crossing === 'release' || crossing === 'cancel'))) fail();
  return { crossing, renew, wave, runId, purchases: v.getUint32(o + 7) };
}

function check(s: CrossingState): void {
  if (!JOBS.includes(s.job) || !ROUTES.includes(s.route) || s.members.length > 255 || !uint(s.leader) ||
      !uint(s.roadblock) || s.roadblock > 65535 || !uint(s.impact) || !uint(s.endsAt) ||
      !uint(s.seat) || s.seat > 1 || !!s.seat !== (s.job === 'riding') || (s.seat && !s.van) ||
      (s.action !== null && (!CROSSING_COMMANDS.includes(s.action) || s.action === 'release')) ||
      (!s.action && s.endsAt) || (s.impact && !s.roadblock) || (s.delayed && s.booth)) fail();
  const ids = new Set<number>();
  for (const m of s.members) {
    if (!uint(m.id) || !m.id || ids.has(m.id) || (m.vote && (!m.inside || m.away || m.patient))) fail();
    ids.add(m.id);
  }
}

export function writeCrossing(v: DataView, o: number, s: CrossingState): number {
  check(s);
  v.setUint8(o++, JOBS.indexOf(s.job));
  v.setUint8(o++, ROUTES.indexOf(s.route));
  v.setUint8(o++, (s.van ? 1 : 0) | (s.booth ? 2 : 0) | (s.delayed ? 4 : 0) | (s.seat << 3));
  v.setUint32(o, s.leader); o += 4;
  v.setUint16(o, s.roadblock); o += 2;
  v.setUint32(o, s.impact); o += 4;
  v.setUint8(o++, s.action ? CROSSING_COMMANDS.indexOf(s.action) + 1 : 0);
  v.setUint32(o, s.endsAt); o += 4;
  v.setUint8(o++, s.members.length);
  for (const m of s.members) {
    v.setUint32(o, m.id); o += 4;
    v.setUint8(o++, (m.inside ? 1 : 0) | (m.away ? 2 : 0) | (m.vote ? 4 : 0) | (m.patient ? 8 : 0));
  }
  return o;
}

export function readCrossing(v: DataView, o: number): CrossingState {
  if (o + 19 > v.byteLength) fail();
  const job = JOBS[v.getUint8(o++)] ?? fail();
  const route = ROUTES[v.getUint8(o++)] ?? fail();
  const flags = v.getUint8(o++);
  if (flags > 15) fail();
  const leader = v.getUint32(o); o += 4;
  const roadblock = v.getUint16(o); o += 2;
  const impact = v.getUint32(o); o += 4;
  const code = v.getUint8(o++);
  const action = code ? CROSSING_COMMANDS[code - 1] ?? fail() : null;
  const endsAt = v.getUint32(o); o += 4;
  const count = v.getUint8(o++);
  if (o + count * 5 > v.byteLength) fail();
  const s: CrossingState = { job, route, leader, seat: flags >> 3, van: !!(flags & 1), booth: !!(flags & 2),
    delayed: !!(flags & 4), roadblock, impact, action, endsAt, members: [] };
  for (let i = 0; i < count; i++) {
    const id = v.getUint32(o); o += 4;
    const f = v.getUint8(o++);
    if (f > 15) fail();
    s.members.push({ id, inside: !!(f & 1), away: !!(f & 2), vote: !!(f & 4), patient: !!(f & 8) });
  }
  check(s);
  return s;
}
