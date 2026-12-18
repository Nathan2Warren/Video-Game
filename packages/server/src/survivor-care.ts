import {
  BLEED_TICKS, Buttons, CARE_REACH, CARE_TIMEOUT, DeathCause, dragInput, DROP_OPEN, EXPOSURE_TICKS,
  FIRST_BITE, fortAction, fortTicks, helping, idleInput, IMMUNITY_TICKS, isDead, PASSIVE_INFECTION_THRESHOLD, PHARMACY, PLAZA_MEDIC, REPEAT_BITE,
  REVIVE_HP, REVIVE_TICKS, TICK_HZ, unset, TREAT_COST, TREAT_TICKS, ZombieNotice,
  type CareHold, type CareOrder, type CareState, type DeathCauseId, type InputCommand, type Patient,
  type Simulation, type ZombieWaves,
} from '@game/shared';
import type { SupplyDrops } from './supply-drops';
import type { Fortifications } from './fortifications';
import type { SquadFund } from './squad-fund';
import type { Barricades } from './barricades';
import { floor, MedicineRoute, placePatient, reachable, sweepDrag, type Feet } from './rescue-ground';

interface FatalHit { attacker: number; cause: DeathCauseId; tick: number }
interface Exposure { percent: number; partial: number; progressFrom: number }
interface Attempt extends CareHold { quote: CareOrder; renewed: number; start: Feet }
interface CareHost {
  standing: Set<number>;
  incapacitate(id: number): void;
  death(id: number, hit: FatalHit, tick: number): void;
  revive(id: number, tick: number): void;
  notice(id: number, notice: number): void;
  interruptUpgrade(id: number): void;
  openDrop(site: number, tick: number): void;
  hazard(tick: number): boolean;
}

const feet = ({ x, y, z }: Feet): Feet => ({ x, y, z });
const gap = (a: Feet, b: Feet) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Only the authority owns medical history, attribution and the deadlines. Zero HP keeps
 * ordinary sim, AI, pickup and combat paths inert without reusing the short knockdown timer. */
export class SurvivorCare {
  readonly patients = new Map<number, Patient>();
  private readonly hits = new Map<number, FatalHit>();
  private readonly holds = new Map<number, Attempt>();
  private readonly requests = new Map<number, CareOrder>();
  private readonly infected = new Map<number, Exposure>();
  private readonly injected = new Set<number>();
  private readonly medicine = new Map<number, number>();
  private readonly immunity = new Map<number, number>();
  private readonly arrivals = new Set<number>();
  private readonly route: MedicineRoute;
  private backup = false;
  private now = 0;

  constructor(private readonly sim: Simulation, private readonly panels: Barricades, private readonly waves: ZombieWaves,
    private readonly squad: SquadFund, private readonly fort: Fortifications,
    private readonly drops: SupplyDrops, private readonly host: CareHost) {
    this.route = new MedicineRoute(sim, panels);
  }

  reset(): void {
    this.hits.clear();
    this.patients.clear();
    this.holds.clear();
    this.requests.clear();
    this.infected.clear();
    this.injected.clear();
    this.medicine.clear();
    this.immunity.clear();
    this.arrivals.clear();
    this.backup = false;
    this.route.reset();
  }

  remove(id: number): void {
    this.disconnect(id);
    if (this.patients.delete(id)) this.waves.revision++;
    this.hits.delete(id);
    this.infected.delete(id);
    this.injected.delete(id);
    this.medicine.delete(id);
    this.immunity.delete(id);
    this.arrivals.delete(id);
  }

  /** Either person taking a hit interrupts an injection, even when armor absorbs it. */
  hurt(id: number): void {
    this.cancel(id, ZombieNotice.Interrupted);
    this.cancelIncoming(id);
  }

  private cancelIncoming(id: number): void {
    for (const [actor, h] of this.holds) {
      if (h.action === 'inject' && h.target === id) this.cancel(actor, ZombieNotice.Interrupted);
    }
    for (const [actor, q] of this.requests) {
      if (q.care === 'inject' && q.target === id) this.cancel(actor, ZombieNotice.Interrupted);
    }
  }

  disconnect(id: number): void {
    this.cancel(id);
    this.cancelIncoming(id);
    for (const [helper, h] of this.holds) if (helping(h.action) && h.target === id) this.cancel(helper);
    for (const [helper, q] of this.requests) if (helping(q.care) && q.target === id) this.requests.delete(helper);
  }

  enter(id: number, tick: number): void {
    this.arrivals.add(id);
    this.immunity.set(id, tick + IMMUNITY_TICKS);
  }

  interact(id: number): void {
    if (this.arrivals.delete(id) && this.immunity.delete(id)) this.waves.revision++;
  }

  protected(id: number, tick: number): boolean {
    return (this.immunity.get(id) ?? 0) > tick;
  }

  pending(id: number): boolean {
    return this.hits.has(id);
  }

  lethal(id: number, tick: number, attacker: number, cause: DeathCauseId): boolean {
    if (!this.host.standing.has(id) || (this.waves.phase !== 'wave' && this.waves.phase !== 'breather')) return false;
    if (!this.hits.has(id)) this.hits.set(id, { attacker, cause, tick });
    return true;
  }

  bite(id: number, tick: number): void {
    const illness = this.infected.get(id);
    if (illness) {
      if (illness.percent < PASSIVE_INFECTION_THRESHOLD) illness.progressFrom = tick;
      illness.percent = Math.min(100, illness.percent + REPEAT_BITE);
    } else this.infected.set(id, { percent: FIRST_BITE, partial: 0, progressFrom: tick });
    this.waves.revision++;
  }

  /** Called after all attacks, before any completion. Evaluate exposure for everyone who
   * was upright at the start of the tick, including a player who just took a lethal hit. */
  settle(tick: number, active: boolean): void {
    this.now = tick;
    for (const [id, end] of this.immunity) if (tick >= end) {
      this.arrivals.delete(id);
      this.immunity.delete(id);
      this.waves.revision++;
    }
    for (const [id, e] of this.infected) {
      if (!this.host.standing.has(id)) continue;
      if (active && e.percent >= PASSIVE_INFECTION_THRESHOLD && tick > e.progressFrom && ++e.partial >= EXPOSURE_TICKS) {
        e.partial = 0;
        e.percent++;
        this.waves.revision++;
      }
      if (e.percent >= 100) {
        this.sim.players.get(id)!.health = 0;
        this.hits.set(id, { attacker: 0, cause: DeathCause.Infection, tick });
      }
    }
    // Detach the whole batch first. Two simultaneous lethal hits must never rescue each other.
    for (const [id] of this.hits) if (this.host.standing.delete(id)) {
      this.host.incapacitate(id);
      this.squad.lostSurvivor();
      this.immunity.delete(id);
      this.arrivals.delete(id);
      this.cancel(id);
      this.waves.revision++;
    }
    for (const [id, hit] of this.hits) {
      const p = this.sim.players.get(id)!;
      const patient = this.patients.get(id);
      if (this.host.standing.size && (this.infected.get(id)?.percent ?? 0) < 100 && tick < hit.tick + BLEED_TICKS) {
        if (patient && floor(this.sim, p) !== null) {
          if (patient.pingUntil && tick >= patient.pingUntil) {
            patient.pingUntil = 0;
            this.waves.revision++;
          }
          continue;
        }
        if (patient) this.disconnect(id);
        if (placePatient(this.sim, this.panels, id, p)) {
          this.patients.set(id, { id, bleedAt: hit.tick + BLEED_TICKS, pingUntil: 0 });
          continue;
        }
      }
      this.disconnect(id);
      this.hits.delete(id);
      this.patients.delete(id);
      this.infected.delete(id);
      this.host.death(id, hit, tick);
      this.waves.revision++;
    }
  }

  busy(id: number): boolean {
    return this.holds.has(id) || this.requests.has(id);
  }

  cancel(id: number, notice = 0): void {
    const requested = this.requests.delete(id);
    const holding = this.holds.delete(id);
    if (!holding && !requested) return;
    if (notice) this.host.notice(id, notice);
    this.waves.revision++;
  }

  input(id: number, input: InputCommand): InputCommand {
    if (this.pending(id)) return idleInput(input.seq, input.yaw);
    if (input.buttons & (Buttons.Use | Buttons.Fire | Buttons.Detonate | Buttons.Flare)) this.interact(id);
    if (input.buttons & (Buttons.Fire | Buttons.Detonate | Buttons.Flare) && this.immunity.delete(id)) this.waves.revision++;
    const action = this.holds.get(id)?.action ?? this.requests.get(id)?.care;
    if (!action) return input;
    const conflict = input.select !== undefined || !!(input.buttons & ~(Buttons.Walk | Buttons.Sprint));
    if (conflict || (action !== 'drag' && (input.moveX || input.moveZ || (input.buttons & Buttons.Sprint)))) {
      this.cancel(id, ZombieNotice.Interrupted);
      return action === 'drag' ? idleInput(input.seq, input.yaw) : input;
    }
    return action === 'drag' ? dragInput(input) : input;
  }

  request(id: number, q: CareOrder, tick: number): void {
    if (q.runId !== this.waves.runId || (this.waves.phase !== 'wave' && this.waves.phase !== 'breather')) return;
    if (q.care === 'release') return this.cancel(id);
    if (q.care === 'ping') {
      const patient = this.patients.get(id);
      if (patient && patient.bleedAt === q.generation && tick >= patient.pingUntil) {
        patient.pingUntil = tick + 3 * TICK_HZ;
        this.waves.revision++;
      }
      return;
    }
    if (!this.host.standing.has(id)) return;
    const h = this.holds.get(id);
    if (q.renew) {
      if (h && h.action === q.care && h.target === q.target && h.quote.generation === q.generation &&
          tick - h.renewed <= CARE_TIMEOUT) h.renewed = tick;
      return;
    }
    this.host.interruptUpgrade(id);
    this.cancel(id);
    this.requests.set(id, q);
  }

  private validate(id: number, q: CareOrder, start?: Feet): number {
    const p = this.sim.players.get(id);
    if (!p || !this.host.standing.has(id) || isDead(p) || p.vehicle || p.mode || p.ride || p.pilot || p.down ||
        p.jack || p.airborne || floor(this.sim, p) === null) return ZombieNotice.OutOfReach;
    if (q.care !== 'drag' && (Math.hypot(p.vx, p.vz) >= 0.1 || (start && gap(p, start) > 0.035))) return ZombieNotice.Moving;
    if (fortAction(q.care)) return this.fort.validate(id, p, q, !start);
    if (q.care === 'open') {
      const site = this.drops.target(q.target, q.generation);
      if (!site) return ZombieNotice.DropGone;
      if (!this.squad.current(q.runId, q.purchases)) return ZombieNotice.StaleOrder;
      return gap(p, site) <= CARE_REACH && reachable(this.sim, this.panels, p, site) ? 0 : ZombieNotice.OutOfReach;
    }
    if (q.care === 'inject') {
      if (q.generation !== this.waves.wave || this.injected.has(id) || !this.infected.has(q.target)) return ZombieNotice.NoMedicine;
      const recipient = this.sim.players.get(q.target);
      if (!recipient || !this.host.standing.has(q.target) || isDead(recipient) || recipient.vehicle || recipient.ride ||
          recipient.pilot || recipient.down || recipient.airborne || gap(p, recipient) > CARE_REACH ||
          (id !== q.target && !reachable(this.sim, this.panels, p, recipient))) return ZombieNotice.OutOfReach;
      for (const h of this.holds.values()) {
        if (h.action === 'inject' && h.target === q.target && h.player !== id) return ZombieNotice.Busy;
      }
      return 0;
    }
    const target = q.target ? this.sim.players.get(q.target) : q.care === 'cabinet' ? PHARMACY : PLAZA_MEDIC;
    if (!target || gap(p, target) > CARE_REACH || !reachable(this.sim, this.panels, p, target)) return ZombieNotice.OutOfReach;
    if (helping(q.care)) {
      if (this.patients.get(q.target)?.bleedAt !== q.generation) return ZombieNotice.OutOfReach;
      for (const h of this.holds.values()) if (helping(h.action) && h.target === q.target && h.player !== id) return ZombieNotice.Busy;
    } else {
      const used = this.medicine.get(id) === this.waves.wave;
      if (!this.infected.has(id) || q.generation !== this.waves.wave ||
          q.care !== (used ? 'emergency' : this.backup ? 'backup' : 'cabinet')) return ZombieNotice.NoMedicine;
      if (used && !this.squad.current(q.runId, q.purchases)) return ZombieNotice.StaleOrder;
      if (used && this.squad.scrap < TREAT_COST) return ZombieNotice.ScrapPoor;
    }
    return 0;
  }

  private drag(h: Attempt): boolean {
    const p = this.sim.players.get(h.player)!;
    const patient = this.sim.players.get(h.target);
    if (!patient || p.vehicle || p.down) return false;
    const dx = p.x - h.start.x, dz = p.z - h.start.z;
    if (!dx && !dz && !p.mode) return true;
    const helper = sweepDrag(this.sim, h.start, dx, dz);
    const next = sweepDrag(this.sim, patient, dx, dz);
    if (p.mode || !helper || !next || !reachable(this.sim, this.panels, helper, next)) {
      if (p.mode) {
        unset(p, 'mode'); unset(p, 'move'); unset(p, 'side'); unset(p, 'vy');
      }
      Object.assign(p, h.start, { vx: 0, vz: 0 });
      this.sim.physics.placeCharacter(h.player, p.x, p.y, p.z);
      return false;
    }
    Object.assign(patient, next);
    this.sim.physics.placeCharacter(h.target, next.x, next.y, next.z);
    h.start = feet(p);
    return true;
  }

  advance(tick: number): void {
    if (!this.host.standing.size) return;
    if (this.infected.size) {
      const backup = this.route.backup() || this.host.hazard(tick);
      if (this.backup !== backup) {
        this.backup = backup;
        this.waves.revision++;
      }
    }
    if (!this.holds.size && !this.requests.size) return;
    for (const id of [...this.requests.keys()].sort((a, b) => a - b)) {
      const q = this.requests.get(id)!;
      if (q.care === 'ping' || q.care === 'release') continue;
      const notice = this.validate(id, q);
      if (notice) { this.cancel(id, notice); continue; }
      const endsAt = q.care === 'drag' ? 0 : tick + (fortAction(q.care) ? fortTicks(q.care) :
        q.care === 'open' ? DROP_OPEN : q.care === 'revive' ? REVIVE_TICKS : TREAT_TICKS);
      const p = this.sim.players.get(id)!;
      if (!endsAt) p.vx = p.vz = 0;
      this.holds.set(id, { player: id, action: q.care, target: q.target, endsAt, quote: q, renewed: tick, start: feet(p) });
      this.waves.revision++;
    }
    this.requests.clear();
    for (const id of [...this.holds.keys()].sort((a, b) => a - b)) {
      const h = this.holds.get(id);
      if (!h) continue;
      if (tick - h.renewed > CARE_TIMEOUT || (h.action === 'drag' && !this.drag(h))) {
        this.cancel(id, ZombieNotice.Interrupted);
        continue;
      }
      const notice = this.validate(id, h.quote, h.start);
      if (notice) { this.cancel(id, notice); continue; }
      if (!h.endsAt || tick < h.endsAt) continue;
      this.cancel(id);
      if (fortAction(h.action)) {
        const result = this.fort.complete(id, h.quote, tick);
        this.host.notice(id, result);
        // Defeating a volatile infected can hurt its neighbours. Settle any new
        // casualties before the next helper acts, without advancing exposure twice.
        if (result === ZombieNotice.Detonated) this.settle(tick, false);
      } else if (h.action === 'open') {
        this.drops.open(tick);
        this.cancelOpeners();
        this.squad.collectDrop();
        this.host.openDrop(h.target, tick);
        for (const member of this.host.standing) this.infected.delete(member);
        this.host.notice(id, ZombieNotice.DropOpened);
      } else if (h.action === 'inject') {
        this.injected.add(id);
        this.infected.delete(h.target);
        this.host.notice(h.target, ZombieNotice.Treated);
        if (id !== h.target) this.host.notice(id, ZombieNotice.AllyTreated);
      } else if (h.action === 'revive') {
        const patient = this.sim.players.get(h.target)!;
        this.hits.delete(h.target);
        this.patients.delete(h.target);
        patient.health = REVIVE_HP;
        this.host.standing.add(h.target);
        this.immunity.set(h.target, tick + IMMUNITY_TICKS);
        this.host.revive(h.target, tick);
      } else {
        if (h.action === 'emergency' && !this.squad.spend(TREAT_COST)) continue;
        this.medicine.set(id, this.waves.wave);
        this.infected.delete(id);
        this.host.notice(id, ZombieNotice.Treated);
      }
    }
  }

  endDrop(): void {
    this.drops.end();
    this.cancelOpeners();
  }

  private cancelOpeners(): void {
    for (const h of this.holds.values()) if (h.action === 'open') this.cancel(h.player, ZombieNotice.DropGone);
    for (const [id, q] of this.requests) if (q.care === 'open') this.cancel(id, ZombieNotice.DropGone);
  }

  changeWave(): void {
    this.injected.clear();
    // Only rescue and drag can cross waves. A fitting has a target ID too,
    // and a generator quoted during a break keeps the same last paid wave.
    for (const h of this.holds.values()) {
      if (helping(h.action)) continue;
      this.cancel(h.player, fortAction(h.action) ? ZombieNotice.Interrupted : ZombieNotice.NoMedicine);
    }
  }

  state(id: number): CareState | undefined {
    const e = this.infected.get(id);
    const used = this.injected.has(id);
    const cabinetUsed = this.medicine.get(id) === this.waves.wave;
    const protectedUntil = this.immunity.get(id) ?? 0;
    const infectedPeers = this.infected.size && this.host.standing.has(id) && !used
      ? [...this.infected.keys()].filter(peer => peer !== id && this.host.standing.has(peer)) : [];
    if (!e && !used && !cabinetUsed && !infectedPeers.length && !protectedUntil && !this.patients.size && !this.holds.size) return;
    return {
      infection: e?.percent ?? 0, used, protectedUntil, backup: this.backup,
      ...(cabinetUsed ? { cabinetUsed } : {}),
      ...(infectedPeers.length ? { infectedPeers } : {}),
      terminalAt: e && e.percent >= PASSIVE_INFECTION_THRESHOLD && this.host.standing.has(id) && this.waves.phase === 'wave'
        ? this.now + (100 - e.percent) * EXPOSURE_TICKS - e.partial : 0,
      patients: [...this.patients.values()].map(p => ({ ...p })),
      holds: [...this.holds.values()].map(({ player, action, target, endsAt }) => ({ player, action, target, endsAt })),
    };
  }
}
