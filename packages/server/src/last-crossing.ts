import {
  CROSSING_HOLD, CROSSING_RADIUS, DELAY_COST, isDead, LIFT_BOOTH, TICK_HZ,
  type CrossingCommand, type CrossingMember, type CrossingOrder, type CrossingState, type Simulation, type SimPlayer,
} from '@game/shared';
import { gap, MechanicEscort } from './mechanic-escort';
import { CrossingRoute } from './crossing-route';
import { floor, reachable, type Feet } from './rescue-ground';
import type { Zombies } from './zombies';

interface Hold { q: CrossingOrder; start: Feet; renew: number; end: number }

/** The existing wave clock owns clears, payouts and timeouts. Only crossing rooms have one of these. */
export class LastCrossing {
  readonly route: CrossingRoute;
  readonly escort: MechanicEscort;
  private readonly holds = new Map<number, Hold>();
  private readonly away = new Set<number>();
  private readonly votes = new Set<number>();
  private readonly actions = new Map<number, CrossingCommand>();
  private members: CrossingMember[] = [];
  private delayed = false;
  private evacuated = false;
  private gone = false;
  private previous = '';

  constructor(private sim: Simulation, private game: Zombies) {
    this.route = new CrossingRoute(sim, game);
    this.escort = new MechanicEscort(sim, game);
  }

  reset(): void {
    this.escort.reset();
    this.route.reset();
    this.holds.clear();
    this.votes.clear();
    this.actions.clear();
    this.members = [];
    this.delayed = this.evacuated = this.gone = false;
    this.previous = '';
  }

  connection(id: number, away: boolean): void {
    if (away) this.away.add(id);
    else this.away.delete(id);
    this.holds.delete(id);
    this.votes.delete(id);
    this.game.waves.revision++;
  }

  state(id: number): CrossingState {
    const r = this.route, e = this.escort;
    return { job: e.job, leader: e.leader, van: e.van, seat: e.job === 'riding' ? 1 : 0,
      route: this.evacuated ? 'evacuated' : this.gone ? 'gone' : r.backup ? 'plaza' : 'south',
      roadblock: r.roadblock, impact: r.impact, booth: r.booth && !this.delayed, delayed: this.delayed,
      members: this.members, action: this.actions.get(id) ?? null, endsAt: this.holds.get(id)?.end ?? 0 };
  }

  private inside(p: SimPlayer): boolean {
    return !p.vehicle && !p.mode && !p.ride && !p.jack && !p.pilot && gap(p, this.route.pickup) <= CROSSING_RADIUS &&
      floor(this.sim, p) !== null;
  }

  private offer(id: number, p: SimPlayer): CrossingCommand | null {
    const { waves: w, care, squad } = this.game;
    if (!this.game.isPlaying(id) || care.pending(id) || this.away.has(id) || isDead(p) || p.down || p.mode || p.ride ||
        p.pilot || p.jack || care.busy(id) || squad.channel?.player === id || (w.phase !== 'wave' && w.phase !== 'breather')) return null;
    if (w.wave === 5) {
      if (w.phase === 'breather' && this.inside(p)) return this.votes.has(id) ? 'cancel' : 'leave';
      if (!this.delayed && this.route.booth && !p.vehicle && gap(p, LIFT_BOOTH) <= 1.6 &&
          reachable(this.sim, this.game.barricades, p, LIFT_BOOTH)) return 'delay';
    }
    return this.escort.offer(id, p);
  }

  request(id: number, q: CrossingOrder, tick: number): void {
    const w = this.game.waves;
    if (w.runId !== q.runId || w.wave !== q.wave || this.evacuated || this.gone) return;
    const h = this.holds.get(id);
    if (q.crossing === 'release' || q.crossing === 'cancel') {
      if (q.crossing === 'cancel') this.votes.delete(id);
      if (this.holds.delete(id) || q.crossing === 'cancel') w.revision++;
      return;
    }
    const p = this.sim.players.get(id);
    if (!p || (w.phase === 'breather' && tick >= w.nextAt) || q.crossing !== this.offer(id, p)) return;
    if (q.renew) {
      if (h?.q.crossing === q.crossing && h.q.purchases === q.purchases) h.renew = tick;
      return;
    }
    if (h || (q.crossing === 'delay' && (!this.game.squad.current(q.runId, q.purchases) || this.game.squad.scrap < DELAY_COST))) return;
    this.holds.set(id, { q, renew: tick, start: { x: p.x, y: p.y, z: p.z }, end: tick + CROSSING_HOLD });
    w.revision++;
  }

  private advance(tick: number): void {
    const { waves: w, squad } = this.game;
    if (!this.holds.size) return;
    for (const [id, h] of [...this.holds].sort(([a], [b]) => a - b)) {
      const p = this.sim.players.get(id), q = h.q;
      const valid = p && tick - h.renew <= TICK_HZ && q.wave === w.wave && q.runId === w.runId &&
        gap(p, h.start) < 0.12 && this.offer(id, p) === q.crossing && (w.phase !== 'breather' || tick < w.nextAt);
      if (valid && tick < h.end) continue;
      this.holds.delete(id);
      w.revision++;
      if (!valid) continue;
      if (q.crossing === 'leave') this.votes.add(id);
      else if (q.crossing === 'delay') {
        if (!squad.current(q.runId, q.purchases) || !squad.spend(DELAY_COST)) continue;
        this.delayed = true;
        if (w.phase === 'breather') w.nextAt += 10 * TICK_HZ;
      } else this.escort.act(id, q.crossing, tick);
    }
  }

  /** Run after the ordinary wipe/clear settlement, including the final tick of the break. */
  step(tick: number, clearedFive: boolean): void {
    const { waves: w, care } = this.game;
    if (w.phase === 'idle' || w.phase === 'over' || this.gone) return;
    if (w.wave > 5) {
      this.escort.finish();
      this.holds.clear();
      this.actions.clear();
      this.votes.clear();
      this.members = [];
      this.gone = true;
      this.route.step();
      w.revision++;
      return;
    }
    this.route.step();
    if (this.route.impact && ![...this.game.zombies.values()].some(z => z.health > 0 && z.strain === 'brute' && z.biteAt === this.route.impact)) {
      this.route.impact = 0;
      w.revision++;
    }
    this.escort.step(tick, this.route.pickup, this.away);
    if (clearedFive && this.delayed) w.nextAt += 10 * TICK_HZ;
    this.advance(tick);
    const list: CrossingMember[] = [];
    const e = this.escort, r = this.route;
    let key = e.job + '/' + e.leader + '/' + Number(e.van) + Number(r.backup) + Number(r.booth) + '/' + r.roadblock;
    this.actions.clear();
    for (const [id, p] of this.sim.players) {
      const patient = care.pending(id);
      if (!this.game.isPlaying(id) && !patient) { this.votes.delete(id); continue; }
      const away = this.away.has(id);
      const inside = w.wave >= 4 && this.inside(p);
      if (!inside || patient || away || p.down || isDead(p)) this.votes.delete(id);
      const action = this.offer(id, p);
      if (action) this.actions.set(id, action);
      const vote = this.votes.has(id);
      if (w.wave >= 4) list.push({ id, patient, away, inside, vote });
      key += '/' + id + (action ?? '-') + Number(inside) + Number(patient) + Number(away) + Number(vote);
    }
    if (key !== this.previous) { this.previous = key; w.revision++; }
    this.members = list;
    if (w.wave === 5 && w.phase === 'breather' && tick < w.nextAt && list.some(m => m.vote) &&
        list.every(m => !m.away && m.inside && (m.patient || m.vote))) {
      this.evacuated = true;
      e.finish();
      this.actions.clear();
      this.holds.clear();
      w.evacuate(tick);
    }
  }
}
