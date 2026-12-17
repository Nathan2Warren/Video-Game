import { nightOf, sunHeight } from '@game/shared/sunlight';
import {
  atVolleyCourt, hourAt, LUCERO_LOOK, MAX_PEDS_PER_SNAPSHOT, miamiGroundY, miamiToWorld, PartyAct, PED_RUN_SPEED,
  TICK_DT, VolleyFrame, type DayClock, type PedSnapshot, type Simulation, type Wallet,
} from '@game/shared';
import { BEACH_NIGHT, JOG_PACE, oceanParties, runnerAt, type OceanParty, type OceanPerson } from '@game/shared/miami-ocean-life';
import { isOceanPed } from '@game/shared/ocean-ids';
import type { Pedestrians } from './pedestrians';
import { Volleyball } from './volleyball';

type Point = { x: number; z: number };
const square = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const origin = miamiToWorld(0, 0);
const street = [1, 2, 3, 4, 5, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 21, 37, 38, 39, 31, 30, 27, 28, 29, 32];
const look = (n: number) => n >= 19 && n <= 22 ? LUCERO_LOOK + 11 + n - 19 :
  n === 23 ? LUCERO_LOOK + 6 : n === 24 ? LUCERO_LOOK + 2 : street.indexOf(n);
const WAKE = 52, SLEEP = 65;
const VIEW = SLEEP + 12;
const CHECK = 5;
let roster: OceanParty[] | undefined;

interface Group {
  party: OceanParty;
  match?: Volleyball | undefined;
  tipped: boolean;
  alarm?: { from: Point; at: number } | undefined;
}

/** Each group has one owner across overlapping player radii. Only nearby people occupy
 * pedestrian slots. Heights in the static roster are offsets, sampled against live terrain here. */
export class OceanDrive {
  private readonly groups = new Map<OceanParty, Group>();
  private readonly watchers: Point[] = [];
  private readonly wanted = new Set<OceanParty>();
  private next = 0;
  private readonly interrupted = new Set<Volleyball>();
  readonly matches = new Set<Volleyball>();

  constructor(private sim: Simulation, private peds: Pedestrians, private wallet: Wallet, private day: DayClock) {}

  private near(point: Point, range: number): boolean {
    return this.watchers.some(p => square(p, point) <= range * range);
  }

  private refresh(tick: number): void {
    this.watchers.length = 0;
    for (const p of this.sim.players.values()) {
      if (Math.abs(p.x - origin.x) < 650 && p.z < origin.z + 150 && p.z > origin.z - 1900) this.watchers.push(p);
    }
    if (!this.watchers.length && !this.groups.size) return;
    this.wanted.clear();
    if (this.watchers.length) {
      const hour = hourAt(this.day, tick);
      const night = nightOf(sunHeight(hour)) > BEACH_NIGHT;
      roster ??= oceanParties(() => 0);
      for (const party of roster) {
        const group = this.groups.get(party);
        if (night && party.daylight && !group?.match?.players.some(Boolean)) continue;
        const centre = party.run === undefined ? party.centre : runnerAt(party.run, tick * TICK_DT);
        if (!this.near(centre, group ? SLEEP : WAKE)) {
          // A thrown body or fleeing jogger can be well away from the scheduled position.
          if (!group || !party.people.some(a => {
            const person = this.peds.peds.get(a.id);
            return person && !person.act && this.near(person, SLEEP);
          })) continue;
        }
        this.wanted.add(party);
        if (!group) this.groups.set(party, { party, tipped: false });
      }
    }
    for (const [party, group] of this.groups) {
      if (this.wanted.has(party)) continue;
      if (group.match) this.matches.delete(group.match);
      for (const a of party.people) this.peds.dismiss(a.id);
      this.groups.delete(party);
    }
  }

  /** Before inputs and hit tests, so a runner, diner or athlete has one authoritative target. */
  step(tick: number): void {
    this.interrupted.clear();
    if (tick >= this.next) {
      this.next = tick + CHECK;
      this.refresh(tick);
    }
    for (const group of this.groups.values()) {
      const party = group.party;
      const jog = party.run === undefined ? null : runnerAt(party.run, tick * TICK_DT);
      const tipped = party.supports?.some(id => !this.sim.props.isStanding(id)) ?? false;
      if (tipped && !group.tipped && party.people.some(a => this.peds.peds.has(a.id))) {
        // A fresh crash startles the next few tables too, with a short delay for
        // witnesses. Only the original impact can startle another table.
        for (const other of this.groups.values()) {
          if (!other.party.supports || (other !== group && other.alarm)) continue;
          const d = square(party.centre, other.party.centre);
          if (d <= 7 ** 2) other.alarm = { from: party.centre, at: tick + Math.round(Math.sqrt(d) * 1.5) };
        }
      }
      group.tipped = tipped;
      if (group.alarm && tick - group.alarm.at > 10) group.alarm = undefined;
      let ready = !tipped;
      for (let index = 0; index < party.people.length; index++) {
        const a = party.people[index]!;
        const at = jog ?? a;
        if (!this.peds.peds.has(a.id)) {
          if (tipped) continue;
          this.peds.postPartier(at.x, at.z, at.yaw, look(a.body), this.floor(a, at), undefined, a.id);
        }
        const p = this.peds.peds.get(a.id)!;
        if (!this.peds.partierAt(a.id)?.free) {
          p.fixedY = miamiGroundY(p.x, p.z, this.sim.physics.miamiGround);
          ready = false;
          continue;
        }
        if (group.alarm && p.act) {
          // Support zero is the tabletop, then one chair per diner in seating order.
          // A direct bumper hit already owns the throw and damage (not free above).
          const chair = tipped && a.act === 'eat' ? this.sim.props.knocked.get(party.supports![index + 1]!) : undefined;
          if (chair) {
            p.fixedY = p.y;
            p.act = p.stance = 0;
            this.peds.knockDown(a.id, tick, chair.vx * .42, chair.vz * .42);
            continue;
          }
          // Give each diner time to react before they get up. A waiter is already standing.
          const delay = a.act === 'eat' ? 4 + (a.id * 5) % 7 : 2;
          if (tick - group.alarm.at < delay) continue;
          p.fleeUntil = tick + 90;
          p.fleeX = group.alarm.from.x;
          p.fleeZ = group.alarm.from.z;
        }
        const danger = this.peds.fright(a.id, tick);
        if (danger || tipped || (!group.match && square(p, at) > .16)) {
          this.move(a.id, danger ? danger.x : at.x, danger ? danger.z : at.z, !!danger, tipped && !danger);
          ready = false;
          continue;
        }
        if (group.match) continue;
        const seated = a.act === 'sit' || a.act === 'eat';
        this.peds.stage(a.id, at.x, at.z, at.yaw, jog ? JOG_PACE : 0, seated ? PartyAct.Sit : PartyAct.Chat, this.floor(a, at), seated ? 1 : 0);
      }
      if (!party.game) continue;
      if (group.match && !ready && group.match.players.some(Boolean)) {
        this.interrupted.add(group.match);
        continue;
      }
      if (group.match && (!ready || !this.near(party.centre, 22))) {
        this.matches.delete(group.match);
        group.match = undefined;
      }
      if (!group.match && ready && this.near(party.centre, 13)) {
        group.match = this.start(party, new VolleyFrame(party.game.court + 1), tick);
        this.matches.add(group.match);
      }
    }
  }

  private floor(a: OceanPerson, at: Point): number {
    // A bar pose is anchored at the hands. The target starts at the feet.
    const offset = a.act === 'pullUp' || a.act === 'dip' ? Math.max(0, a.y - 1.85) : Math.max(0, a.y);
    // These fixed coordinates can be queried before the streamed ground arrives.
    // The road cache would then keep the original zero height under a stationary chair.
    return miamiGroundY(at.x, at.z, this.sim.physics.miamiGround) + offset;
  }

  private move(id: number, x: number, z: number, flee: boolean, wait: boolean): void {
    const p = this.peds.peds.get(id)!;
    let yaw = Math.atan2(p.x - x, p.z - z) + (flee ? Math.PI : 0);
    // Rise and turn before reaching a full sprint. Joggers keep their existing pace.
    const speed = wait ? 0 : flee ? Math.min(PED_RUN_SPEED, p.speed + 13 * TICK_DT) : 3.9;
    let step = speed * TICK_DT;
    for (let attempt = 0; step && attempt < 3; attempt++) {
      if (!this.sim.physics.raycast(p.x, p.y + 1, p.z, -Math.sin(yaw), 0, -Math.cos(yaw), step + .15)) break;
      yaw += (id % 2 ? 1 : -1) * (attempt ? -2.8 : 1.4);
      if (attempt === 2) step = 0;
    }
    const nx = p.x - step * Math.sin(yaw), nz = p.z - step * Math.cos(yaw);
    this.peds.stage(id, nx, nz, yaw, step / TICK_DT, PartyAct.None, this.sim.physics.roadAt(nx, nz));
  }

  private start(party: OceanParty, frame: VolleyFrame, tick: number): Volleyball {
    // The scripted rally starts on the positive half. The match numbers the negative half first.
    const actor = (slot: number) => party.people[slot ^ 2]!;
    return new Volleyball(this.sim, {
      wallet: this.wallet,
      initial: slot => frame.local(actor(slot).x, actor(slot).z),
      post: (_x, _z, _yaw, _look, slot) => actor(slot!).id,
      isAlive: id => this.peds.isAlive(id),
      stage: (id, x, z, yaw, speed, _act, y) => {
        const at = frame.world({ x, z });
        if (!this.peds.partierAt(id)?.free || this.peds.fright(id, this.tick)) return;
        this.peds.stage(id, at.x, at.z, yaw + frame.court.yaw, speed, PartyAct.None, this.sim.physics.roadAt(at.x, at.z) + y);
      },
    }, frame.number * 193 + tick, frame);
  }

  private tick = 0;
  play(tick: number): void {
    this.tick = tick;
    for (const match of this.matches) match.step(tick, this.interrupted.has(match));
  }

  playing(id: number): Volleyball | undefined {
    for (const match of this.matches) if (match.isPlaying(id)) return match;
  }

  /** Use and the scoreboard must select the very same court, including between two neighbouring nets. */
  selected(id: number): Volleyball | undefined {
    const player = this.sim.players.get(id);
    if (!player) return;
    let closest: Volleyball | undefined;
    let best = Infinity;
    for (const match of this.matches) {
      if (match.isPlaying(id)) return match;
      const frame = match.frame!;
      const d = square(player, frame.court);
      if (d > WAKE ** 2) continue;
      const at = frame.local(player.x, player.z);
      const rank = d + (atVolleyCourt(at.x, 0, at.z, 1.65) ? 0 : WAKE ** 2);
      if (rank < best) {
        closest = match;
        best = rank;
      }
    }
    return closest;
  }

  /** Keep distant players' snapshots free of the strip, including their first packet. */
  visible(id: number, all: PedSnapshot[]): PedSnapshot[] {
    if (!this.groups.size) return all;
    const player = this.sim.players.get(id);
    const visible = all.filter(p => !isOceanPed(p.id) || (player && square(player, p) <= VIEW ** 2));
    if (visible.length > MAX_PEDS_PER_SNAPSHOT && player) visible.sort((a, b) => square(a, player) - square(b, player));
    if (visible.length > MAX_PEDS_PER_SNAPSHOT) visible.length = MAX_PEDS_PER_SNAPSHOT;
    return visible;
  }
}
