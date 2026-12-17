import * as THREE from 'three/webgpu';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { BEACH_PROP } from '@game/shared/miami-furniture-physics';
import type { StreetPoses } from '../props-view';
import { OCEAN_DRIVE_CAFES, odCafeTables } from '@game/shared/miami-ocean-drive-cafes';
import { LUMMUS_BENCHES } from '@game/shared/miami-lummus';
import { OdLine, OCEAN_DRIVE_STREET_INPUT } from '@game/shared/miami-ocean-drive-street';
import { courtPoint, LUMMUS_COURTS, type LummusCourt } from '@game/shared/miami-lummus-courts';
import { gymPoint, LUMMUS_GYM as gym } from '@game/shared/miami-lummus-gym';
import type { Dye } from '../outfit-dye';
import { pedStyle, roll } from '../ped-style';
import type { ViewShadowTest } from '../shadow-casters';
import type { CrowdMesh } from './crowd-mesh';
import { OceanDriveProps } from './ocean-drive-props';

interface Point { x: number; y: number; z: number }
interface Person extends Point {
  yaw: number;
  model: string;
  dye: Dye;
  act: 'eat' | 'serveTable' | 'pullUp' | 'dip' | 'press' | 'squat' | 'bump' | 'jumpSet' | 'cheer' | 'chat' | 'sit' | 'jog';
  offset: number;
  rate: number;
  meal?: Point;
  floor?: number;
}
interface Game {
  contacts: Point[];
  interval: number;
  start: number;
}
interface Party {
  centre: THREE.Vector3;
  people: Person[];
  distance: number;
  game?: Game;
  daylight?: boolean;
  run?: number;
  supports?: number[];
}

const visitors = [5, 37, 10, 13, 11, 38, 12, 4, 15, 31, 16, 18, 29, 2, 24, 32];
const sports = [19, 20, 21, 22];
const team = ['#e44939', '#26acb0', '#ffbc29', '#267adc', '#e85890'];
const uniform = (first: string): Dye => ({ first, second: '#202438', hair: null, hat: null });

function person(at: Point, yaw: number, act: Person['act'], body: number, seed: number, dye?: Dye): Person {
  const model = 'characters/civilian-' + body;
  return { ...at, yaw, act, model, dye: dye ?? pedStyle(seed, model, false, 'beach').dye,
    offset: roll(seed, 1) * 7, rate: .82 + roll(seed, 2) * .37 };
}

function party(at: Point, people: Person[]): Party {
  return { centre: new THREE.Vector3(at.x, at.y + 1, at.z), people, distance: 0 };
}

/** Four touches. Each pair receives low and puts the ball over with a jumping
 * set. In the body frame -Z is forward. All distances and heights are metres. */
function rally(court: LummusCourt, id: number, ground: (p: { x: number; z: number }) => Point): Party {
  const people: Person[] = [], contacts: Point[] = [];
  const mirror = roll(id, 20) < .5 ? 1 : -1;
  for (let i = 0; i < 4; i++) {
    const side = i < 2 ? 1 : -1;
    const set = i % 2 === 1;
    const across = (set ? -1 : 1) * side * mirror * (.85 + roll(id, i) * 1.4);
    const along = side * (set ? 1.7 + roll(id, i + 4) * .85 : 4 + roll(id, i + 4) * 1.45);
    const at = ground(courtPoint(court, across, along));
    at.y += .025;
    const yaw = court.yaw + (side === 1 ? 0 : Math.PI) + mirror * (set ? -.18 : .29);
    const reach = set ? .29 : .69;
    contacts.push({ x: at.x - reach * Math.sin(yaw), y: at.y + (set ? 2.45 : 1.14), z: at.z - reach * Math.cos(yaw) });
    people.push(person(at, yaw, set ? 'jumpSet' : 'bump', sports[(id + i) % 4]!, id * 4 + i,
      uniform(team[(id + (side === 1 ? 0 : 2)) % team.length]!)));
  }
  const p = party(ground(court), people);
  p.game = { contacts, interval: 1.31 + .19 * roll(id, 12), start: roll(id, 17) * 4 };
  p.daylight = id % 5 !== 2;
  return p;
}

/** One unit of time per pass. The same clock drives the hands and the ball. */
export function rallyBall(game: Game, time: number, out: THREE.Vector3): THREE.Vector3 {
  const step = Math.floor(time), t = time - step;
  const a = game.contacts[step % 4]!, b = game.contacts[(step + 1) % 4]!;
  const lift = 4.905 * game.interval ** 2 * t * (1 - t);
  return out.set(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y) + lift, a.z + t * (b.z - a.z));
}

// A lap of the park sidewalk. Keep clear of the benches and bins at 7.3 m,
// bend around the two lamps near 10th and 11th, and turn before either junction.
const drive = new OdLine(OCEAN_DRIVE_STREET_INPUT.oneWay);
const start = 40, finish = OCEAN_DRIVE_STREET_INPUT.cycle[1] - 45;
const turn = .46, straight = finish - start, halfLap = straight + Math.PI * turn;
const pace = 3.04;

function run(p: Party, seconds: number, field: MiamiGroundField | null, camera: THREE.Vector3, range: number) {
  const t = ((p.run! + seconds * pace) % (2 * halfLap) + 2 * halfLap) % (2 * halfLap);
  const forward = t < halfLap, leg = t % halfLap;
  const angle = Math.max(0, leg - straight) / turn;
  const distance = Math.min(leg, straight) + turn * Math.sin(angle);
  const s = forward ? start + distance : finish - distance;
  const bypass = Math.max(0, 1 - Math.min(Math.abs(s - 569.5), Math.abs(s - 744.3)) / 4);
  const lane = 8.6 + (forward ? -1 : 1) * turn * Math.cos(angle) + (forward ? 0 : .82 * bypass);
  const [x, z] = drive.at(s, -lane);
  const world = miamiToWorld(x, z);
  if (Math.abs(camera.z - world.z) > range || Math.abs(camera.x - world.x) > range) return false;
  const runner = p.people[0]!;
  runner.x = world.x;
  runner.z = world.z;
  runner.y = miamiGroundY(world.x, world.z, field) + .035;
  runner.yaw = drive.yaw(s) + angle + (forward ? Math.PI : 0);
  p.centre.set(runner.x, runner.y + 1, runner.z);
  return true;
}

/** Placed once with South Beach's furniture, picked as whole tables and games
 * after the networked pedestrians have taken their places in the Miami batch. */
export class OceanDriveLife {
  readonly props: OceanDriveProps;
  private readonly parties: Party[] = [];
  private readonly visible: Party[] = [];
  private readonly ball = new THREE.Vector3();
  night = 0;

  constructor(private readonly field: MiamiGroundField | null, limit: number, private readonly street?: StreetPoses) {
    this.props = new OceanDriveProps(limit);
    const ground = ({ x, z }: { x: number; z: number }): Point => ({ x, y: miamiGroundY(x, z, field), z });
    const world = (p: { x: number; z: number }) => ground(miamiToWorld(p.x, p.z));
    const served = new Set<string>();
    const tables = odCafeTables(OCEAN_DRIVE_CAFES);
    // Street prop ids include every chair, even those at an empty table.
    let chairId: number = BEACH_PROP.chair;
    tables.forEach((table, i) => {
      const firstChair = chairId;
      chairId += table.chairs.length;
      const first = tables[i - 1]?.hotel !== table.hotel;
      if (!first && roll(i, 7) < .24) return;
      const centre = world(table), guests: Person[] = [];
      const service = !served.has(table.hotel);
      const diners = table.chairs.length === 2 ? (roll(i, 8) < .17 ? 1 : 2) :
        (service ? 2 : 2 + Math.floor(roll(i, 8) * 3));
      for (let k = 0; k < diners; k++) {
        const chair = table.chairs[k]!;
        const at = world(chair);
        const body = visitors[(Math.floor(roll(i, 6) * visitors.length) + k * 3) % visitors.length]!;
        const visitor = person(at, chair.yaw + Math.PI, 'eat', body, i * 4 + k);
        visitor.meal = { x: at.x + .475 * Math.sin(chair.yaw), y: centre.y + .759, z: at.z + .475 * Math.cos(chair.yaw) };
        guests.push(visitor);
      }
      if (service) {
        // Serve from the sidewalk side. Leave the west chair open at a
        // four-top, standing diagonally beside it.
        const angle = table.yaw - Math.PI / 2 + (table.chairs.length === 4 ? .68 : 0);
        const d = table.chairs.length === 4 ? 1.04 : table.kerbside ? .7 : .81;
        const at = ground({ x: centre.x + d * Math.sin(angle), z: centre.z + d * Math.cos(angle) });
        guests.push(person(at, angle, 'serveTable', i % 2 ? 23 : 9, 1000 + i, uniform(i % 2 ? '#fff6e8' : '#28344d')));
        served.add(table.hotel);
      }
      const group = party(centre, guests);
      group.supports = [BEACH_PROP.table + i];
      for (let k = 0; k < diners; k++) group.supports.push(firstChair + k);
      this.parties.push(group);
    });

    LUMMUS_BENCHES.forEach(([x, z, yaw], i) => {
      if (roll(i, 13) < .36) return;
      const at = world({ x, z });
      const seated = (shift: number, body: number) => {
        // The stock sit clip holds the pelvis at standing height (.90/.92 m).
        const a = person(at, yaw + Math.PI - shift * .55, 'sit', body, i * 2 + body);
        a.x += shift * Math.cos(yaw);
        a.z -= shift * Math.sin(yaw);
        a.y -= .34;
        return a;
      };
      const pair = i % 2 === 1;
      const visitorsHere = [seated(pair ? -.39 : .12, visitors[i % visitors.length]!)];
      if (pair) visitorsHere.push(seated(.39, visitors[(i + 5) % visitors.length]!));
      this.parties.push(party(at, visitorsHere));
    });
    const runners = 54;
    const origin = world({ x: 0, z: 0 });
    for (let i = 0; i < runners; i++) {
      const runner = person(origin, 0, 'jog', sports[i % 4]!, 2000 + i, uniform(team[i % team.length]!));
      runner.rate = pace / (i % 4 === 0 || i % 4 === 3 ? 3.075 : 3.157);
      const p = party(origin, [runner]);
      p.run = (i + .74 * roll(i, 5)) * 2 * halfLap / runners;
      p.daylight = i % 3 === 1;
      this.parties.push(p);
    }

    for (const [i, court] of LUMMUS_COURTS.entries()) {
      if (i % 3 === 1 && i !== 7) continue;
      this.parties.push(rally(court, i, ground));
      if (i % 5 === 2) {
        const fans = [0, 1].map(k => {
          const at = ground(courtPoint(court, -2.7 + k * .97, court.halfLength + 1.15));
          at.y += .025;
          return person(at, court.yaw - .28, k ? 'chat' : 'cheer', k ? 37 : 10, i + k);
        });
        this.parties.push(party(fans[0]!, fans));
      }
    }

    const exercise = (at: Point, act: Person['act'], angle: number, seed: number, bar = 0) => {
      at.y += gym.surface;
      const athlete = person(at, gym.yaw + angle, act, sports[seed % 4]!, seed, uniform(team[seed % 5]!));
      athlete.floor = at.y;
      athlete.y += bar;
      this.parties.push(party(at, [athlete]));
    };
    for (const { part, u, v } of gym.equipment) {
      if (part !== 'bars' && part !== 'dip') continue;
      // Bars are level relative to the equipment centre, even on sloping sand.
      const at = ground(gymPoint(u, v));
      if (part === 'bars') {
        Object.assign(at, gymPoint(u, v + gym.barSpan / 2));
        exercise(at, 'pullUp', Math.PI / 2, 0, gym.barHeights[1]);
      } else {
        exercise(at, 'dip', -Math.PI / 2, 2, gym.dipHeight);
      }
    }
    exercise(ground(gymPoint(-2.55, -7.55)), 'press', Math.PI, 1);
    exercise(ground(gymPoint(2.45, -4)), 'squat', 2.83, 3);
    exercise(ground(gymPoint(2.6, 7.24)), 'squat', -.28, 5);
    exercise(ground(gymPoint(7.68, 4.2)), 'press', -1.65, 7);
  }

  prepare(camera: THREE.Vector3, frustum: ViewShadowTest, range: number, seconds: number): boolean {
    this.visible.length = 0;
    const down = this.street?.poses;
    for (const p of this.parties) {
      if (p.daylight && this.night > .62) continue;
      if (p.run !== undefined && !run(p, seconds, this.field, camera, range)) continue;
      p.distance = p.centre.distanceToSquared(camera);
      if (p.distance >= range ** 2 || !frustum.inView(p.centre, p.game ? 8 : 2.4)) continue;
      if (down?.size && p.supports?.some(id => down.has(id))) continue;
      this.visible.push(p);
    }
    this.visible.sort((a, b) => a.distance - b.distance);
    return this.visible.length > 0;
  }

  draw(mesh: CrowdMesh, slots: ReadonlyMap<string, number>, remaining: number, seconds: number): void {
    // During a rolling deploy the previous manifest can still be in a tab.
    if (!mesh.batch.loops['rocketbox/male']?.eat) return;
    for (const p of this.visible) {
      if (p.people.length > remaining) continue;
      remaining -= p.people.length;
      const game = p.game;
      const time = game ? ((seconds / game.interval + game.start) % 4 + 4) % 4 : 0;
      if (game) {
        const b = rallyBall(game, time, this.ball);
        this.props.put('ball', b.x, b.y, b.z, seconds * 1.8, seconds * 5);
      }
      for (let i = 0; i < p.people.length; i++) {
        const a = p.people[i]!, slot = slots.get(a.model)!;
        const loop = mesh.batch.loops[mesh.batch.looks[slot]!.rig]![a.act]!;
        // Hold the ready pose between contacts, including across the loop seam.
        const phase = game ? THREE.MathUtils.clamp(.5 + ((time - i + 6) % 4 - 2) * game.interval / loop.duration, 0, 1) :
          ((seconds * a.rate + a.offset) % loop.duration + loop.duration) % loop.duration / loop.duration;
        const frame = phase * loop.count;
        let yaw = a.yaw;
        if (game) {
          // Follow the play between hits. Square up to the fixed contact
          // during the last half second so hands still meet the ball.
          const turn = Math.atan2(a.x - this.ball.x, a.z - this.ball.z) - yaw;
          const track = THREE.MathUtils.smoothstep(Math.abs(phase - .5), .14, .5);
          yaw += track * THREE.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -.65, .65);
        }
        mesh.add(slot, loop.first + frame, a.x, a.y, a.z, yaw, a.dye);
        if (p.distance > 32 ** 2) continue;
        if (a.act !== 'sit') {
          const lift = a.meal || a.act === 'serveTable' ? .055 : .022;
          this.props.put('contact', a.x, (a.floor ?? a.y) + lift, a.z, yaw);
        }
        if (a.meal) this.props.put('lunch', a.meal.x, a.meal.y, a.meal.z, a.yaw);
        const grips = loop.grips;
        if (!grips) continue;
        const stride = a.act === 'press' ? 6 : 3;
        const f = Math.floor(frame), c = Math.cos(a.yaw), s = Math.sin(a.yaw);
        const sample = (n: number) => THREE.MathUtils.lerp(grips[f * stride + n]!, grips[(f + 1) * stride + n]!, frame - f);
        for (let j = 0; j < stride; j += 3) {
          const dx = sample(j), dz = sample(j + 2);
          this.props.put(a.act === 'eat' ? 'bite' : a.act === 'press' ? 'weight' : 'tray',
            a.x + c * dx + s * dz, a.y + sample(j + 1), a.z - s * dx + c * dz, a.yaw);
        }
      }
      if (!remaining) break;
    }
  }
}
