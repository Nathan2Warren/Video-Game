import { miamiToWorld } from './frame';
import { BEACH_PROP } from './street-props';
import { OCEAN_DRIVE_CAFES, odCafeTables } from './ocean-drive-cafes-entry';
import { LUMMUS_BENCHES } from './lummus-promenade-data';
import { OdLine, OCEAN_DRIVE_STREET_INPUT } from './ocean-drive-street-entry';
import { courtPoint, LUMMUS_COURTS, type LummusCourt } from './lummus-courts';
import { gymPoint, LUMMUS_GYM as gym } from './lummus-gym';
import { OCEAN_ID, OCEAN_END } from '../../ocean-ids';
import { roll } from '../../cast-roll';

type Height = (x: number, z: number) => number;
interface Point { x: number; y: number; z: number }
export interface OceanPerson extends Point {
  id: number;
  body: number;
  seed: number;
  yaw: number;
  uniform: string | undefined;
  act: 'eat' | 'serveTable' | 'pullUp' | 'dip' | 'press' | 'squat' | 'bump' | 'jumpSet' | 'cheer' | 'chat' | 'sit' | 'jog';
  offset: number;
  rate: number;
  meal?: Point;
  floor?: number;
}
export interface OceanGame {
  court: number;
  contacts: Point[];
  interval: number;
  start: number;
}
export interface OceanParty {
  centre: Point;
  people: OceanPerson[];
  game?: OceanGame;
  daylight?: boolean;
  run?: number;
  supports?: number[];
}

const visitors = [5, 37, 10, 13, 11, 38, 12, 4, 15, 31, 16, 18, 29, 2, 24, 32];
const sports = [19, 20, 21, 22];
const team = ['#e44939', '#26acb0', '#ffbc29', '#267adc', '#e85890'];

function person(at: Point, yaw: number, act: OceanPerson['act'], body: number, seed: number, uniform?: string): OceanPerson {
  return { ...at, id: 0, yaw, act, body, seed, uniform,
    offset: roll(seed, 1) * 7, rate: .82 + roll(seed, 2) * .37 };
}

function party(at: Point, people: OceanPerson[]): OceanParty {
  return { centre: { x: at.x, y: at.y + 1, z: at.z }, people };
}

/** Four touches. Each pair receives low and puts the ball over with a jumping
 * set. In the body frame -Z is forward. All distances and heights are metres. */
function rally(court: LummusCourt, id: number, ground: (p: { x: number; z: number }) => Point): OceanParty {
  const people: OceanPerson[] = [], contacts: Point[] = [];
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
      team[(id + (side === 1 ? 0 : 2)) % team.length]!));
  }
  const p = party(ground(court), people);
  p.game = { court: id, contacts, interval: 1.31 + .19 * roll(id, 12), start: roll(id, 17) * 4 };
  p.daylight = id % 5 !== 2;
  return p;
}

// A lap of the park sidewalk. Keep clear of the benches and bins at 7.3 m,
// bend around the two lamps near 10th and 11th, and turn before either junction.
const drive = new OdLine(OCEAN_DRIVE_STREET_INPUT.oneWay);
const start = 40, finish = OCEAN_DRIVE_STREET_INPUT.cycle[1] - 45;
const turn = .46, straight = finish - start, halfLap = straight + Math.PI * turn;
export const JOG_PACE = 3.04;
export const BEACH_NIGHT = .62;

export function runnerAt(offset: number, seconds: number) {
  const t = ((offset + seconds * JOG_PACE) % (2 * halfLap) + 2 * halfLap) % (2 * halfLap);
  const forward = t < halfLap, leg = t % halfLap;
  const angle = Math.max(0, leg - straight) / turn;
  const distance = Math.min(leg, straight) + turn * Math.sin(angle);
  const s = forward ? start + distance : finish - distance;
  const bypass = Math.max(0, 1 - Math.min(Math.abs(s - 569.5), Math.abs(s - 744.3)) / 4);
  const lane = 8.6 + (forward ? -1 : 1) * turn * Math.cos(angle) + (forward ? 0 : .82 * bypass);
  const [x, z] = drive.at(s, -lane);
  const world = miamiToWorld(x, z);
  return { ...world, yaw: drive.yaw(s) + angle + (forward ? Math.PI : 0) };
}

/** The roster order is shared. A slot keeps the same identity when it comes into range of several players. */
export function oceanParties(height: Height): OceanParty[] {
  const parties: OceanParty[] = [];
  const ground = ({ x, z }: { x: number; z: number }): Point => ({ x, y: height(x, z), z });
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
    const centre = world(table), guests: OceanPerson[] = [];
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
      guests.push(person(at, angle, 'serveTable', i % 2 ? 23 : 9, 1000 + i, i % 2 ? '#fff6e8' : '#28344d'));
      served.add(table.hotel);
    }
    const group = party(centre, guests);
    group.supports = [BEACH_PROP.table + i];
    for (let k = 0; k < diners; k++) group.supports.push(firstChair + k);
    parties.push(group);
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
    parties.push(party(at, visitorsHere));
  });
  const runners = 54;
  const origin = world({ x: 0, z: 0 });
  for (let i = 0; i < runners; i++) {
    const runner = person(origin, 0, 'jog', sports[i % 4]!, 2000 + i, team[i % team.length]!);
    runner.rate = JOG_PACE / (i % 4 === 0 || i % 4 === 3 ? 3.075 : 3.157);
    const p = party(origin, [runner]);
    p.run = (i + .74 * roll(i, 5)) * 2 * halfLap / runners;
    p.daylight = i % 3 === 1;
    parties.push(p);
  }

  for (const [i, court] of LUMMUS_COURTS.entries()) {
    if (i % 3 === 1 && i !== 7) continue;
    parties.push(rally(court, i, ground));
    if (i % 5 === 2) {
      const fans = [0, 1].map(k => {
        const at = ground(courtPoint(court, -2.7 + k * .97, court.halfLength + 1.15));
        at.y += .025;
        return person(at, court.yaw - .28, k ? 'chat' : 'cheer', k ? 37 : 10, i + k);
      });
      parties.push(party(fans[0]!, fans));
    }
  }

  const exercise = (at: Point, act: OceanPerson['act'], angle: number, seed: number, bar = 0) => {
    at.y += gym.surface;
    const athlete = person(at, gym.yaw + angle, act, sports[seed % 4]!, seed, team[seed % 5]!);
    athlete.floor = at.y;
    athlete.y += bar;
    parties.push(party(at, [athlete]));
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
  let id = OCEAN_ID;
  for (const group of parties) for (const a of group.people) a.id = id++;
  if (id > OCEAN_END) throw new Error('Ocean Drive cast exceeds its pedestrian id range');
  return parties;
}
