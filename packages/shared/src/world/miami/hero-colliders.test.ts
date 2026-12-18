import { miamiBaseY, miamiGroundY, withMiamiGround } from './ground';
import { shippedGround } from './shipped-ground.fixture';
import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { Simulation } from '../../sim';
import { TICK_DT } from '../../constants';
import type { InputCommand } from '../../input';
import { Buttons } from '../../movement';
import { CITY_WITH_BASE } from '../military';
import { PLACES } from '../places';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { clubEntrance } from './club-entrance';
import { BlockoutColliders, cityCentreParts, blockoutColliderParts as partsOf } from './blockout-physics';
import { HERO_KEEP_OUT, heroKeepOut, heroPartKey, heroPartsOf } from './hero-solids';
import { facadeLayout, heroColliders, insideRing, layoutRing, placeFacade, placeFootprint, ringDistance as ringGap, type HeroFootprint } from './deco-facade';
import { miamiToWorld as mi } from './frame';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { MIAMI_FACADE_HEROES } from './hero-list';
import { CITY_CENTRE, MIAMI_HERO_IDS } from './heroes';
import { lincolnParts } from './lincoln-site';
import { MIAMI_SITE_BUILDINGS } from './blockout-sites-data';
import { bayfrontParts } from './bayfront-park';
import BUILDINGS from '../../../../../assets/miami/buildings.json';

/**
 * Real Miami's hero hotels are solid as they are drawn (issue #1573): their own collider parts from their facade
 * records, not MI3's flat prisms, made and freed with the zone, and a player walking in from Ocean Drive is stopped by
 * each front and walks up onto the Brooklyner's pool deck. (The grid of rays against the drawn hotels is
 * client/src/miami/hero-colliders.test.ts.)
 */

beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const heroes = { records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS };
/** A hero's record and footprint placed in the world (both are packet-local as shipped). */
const record = (key: string) => placeFacade(MIAMI_HERO_RECORDS.find((r) => r.key === key)!);
const footprint = (id: string) => placeFootprint(MIAMI_HERO_FOOTPRINTS.find((f) => f.id === id)!);
/** Round Ocean Drive's hotels (packet-local metres from Ocean Drive and 5th, placed). */
const OCEAN_DRIVE = mi(100, -680);
/** A hero's drawn outline (rounded corners swept). */
const drawnRing = (key: string) => {
  const r = record(key);
  const fp = footprint(r.buildingId);
  return layoutRing(facadeLayout(r, fp.outline), fp.outline);
};
const ringDistance = (ring: readonly (readonly [number, number])[], x: number, z: number) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
};

// Hotels also extend up Collins, beyond Ocean Drive's 800 m physics fill.
// Exercise each named arrival with its own nearby geometry loaded.
const hotelArrivals = MIAMI_FACADE_HEROES.flatMap(({ place }) => {
  if (!place) return [];
  const at = PLACES.find((p) => p.id === place)!;
  return [{ x: at.x!, z: at.z! }];
});
const hotelZone = [OCEAN_DRIVE, mi(-799, -1740), ...hotelArrivals];

describe("Miami's hero colliders as zone parts (issue #1573)", () => {
  it("leaves every hero's prism out of MI3's parts, and makes each hero one part of its own, keyed by its id", () => {
    const heroIndex = new Set([...MIAMI_HERO_IDS].map((id) => d.ids.indexOf(id)));
    expect(heroIndex.has(-1)).toBe(false);
    for (const p of partsOf(d)) {
      expect('hero' in p).toBe(false);
      for (const b of p.buildings) expect(heroIndex.has(b), d.ids[b]).toBe(false);
      expect(p.key).toBeGreaterThanOrEqual(0);
    }
    // Every other building is still in a part (a big one split between its blocks: F4 #1572), but the lifeguard
    // stands, whose stations' colliders stand there (stations.ts, #1447).
    const all = new Set(partsOf(d).flatMap((p) => p.buildings));
    expect(all.size).toBe(d.ids.length - MIAMI_HERO_IDS.size - MIAMI_SITE_BUILDINGS.size);
    // The barrel's ids (heroes.ts, in the first download) are the table's (hero-list.ts, lazy).
    expect([...MIAMI_HERO_IDS]).toEqual([...MIAMI_FACADE_HEROES.map((h) => h.buildingId), CITY_CENTRE]);
    const parts = heroPartsOf(heroes);
    // Each hero's parts are keyed by its id and their number, in order, and no key repeats.
    for (const h of MIAMI_FACADE_HEROES) {
      const own = parts.filter((p) => p.heroId === h.buildingId);
      expect(own.length, h.key).toBeGreaterThan(0);
      expect(own.map((p) => p.key)).toEqual(own.map((_, n) => heroPartKey(h.buildingId, n)));
    }
    expect(new Set(parts.map((p) => p.key)).size).toBe(parts.length);
    for (const p of parts) {
      expect(p.key).toBeLessThan(0);
      expect(p.hero!.indices.length).toBeGreaterThan(0);
      expect(p.hero!.indices.length / 3).toBe(p.triangles);
      // Small enough to make in a tick, like the blockout's (one solid over the 200 is a part of its own).
      expect(p.triangles).toBeLessThan(320);
    }
    // The pool deck, its low walls and the steps are raised floors (a jump can't end inside them); the hotel isn't.
    const floors = parts.filter((p) => p.heroId === MIAMI_FACADE_HEROES.find((h) => h.key === 'clevelander')!.buildingId).flatMap((p) => p.hero!.floors ?? []);
    expect(floors.some((f) => Math.abs(f.top - 1.02) < 0.01)).toBe(true);
    expect(floors.every((f) => f.top <= 1.5)).toBe(true);
    // Worked out once a process, whatever room asks.
    expect(heroPartsOf(heroes)).toBe(parts);
    expect(() => heroPartsOf({ records: MIAMI_HERO_RECORDS.slice(1), footprints: MIAMI_HERO_FOOTPRINTS })).toThrow(/no facade record/);
    // And the colliders refuse to go without a hero's part (its prism being left out of the blockout's).
    expect(() => new BlockoutColliders(d, parts.filter((p) => p.heroId !== MIAMI_FACADE_HEROES[0]!.buildingId))).toThrow(/needs its collider parts/);
  });

  it('builds the heroes with the zone, nearest first like any part, and frees them with it', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    const before = physics.colliderCount;
    const colliders = new BlockoutColliders(d, heroPartsOf(heroes));
    expect(colliders.meshCount).toBe(partsOf(d).length + heroPartsOf(heroes).length + bayfrontParts(d, null).length + lincolnParts(d, null).length + cityCentreParts(d).length);
    physics.openZone('miami');
    // Around the hotel arrivals and Lincoln Road: every hero part comes with the first fill within `now`.
    colliders.build(physics, hotelZone, 0, 800);
    for (const p of heroPartsOf(heroes)) expect(physics.hasZoneMesh('miami', p.key), `${p.heroId} ${p.key}`).toBe(true);
    // Not twice.
    const count = physics.zoneMeshCount('miami');
    colliders.build(physics, hotelZone, 0, 800);
    expect(physics.zoneMeshCount('miami')).toBe(count);
    physics.freeZone('miami');
    for (const p of heroPartsOf(heroes)) expect(physics.hasZoneMesh('miami', p.key)).toBe(false);
    expect(physics.colliderCount).toBe(before);
    // And again on the next wake.
    physics.openZone('miami');
    colliders.build(physics, hotelZone, 0, 800);
    for (const p of heroPartsOf(heroes)) expect(physics.hasZoneMesh('miami', p.key)).toBe(true);
    physics.dispose();
  });
});

describe('walking into the hero hotels from Ocean Drive (issue #1573)', () => {
  const sim = new Simulation(CITY_WITH_BASE);
  let seq = 0;
  beforeAll(() => {
    sim.physics.buildZone('miami');
    new BlockoutColliders(d, heroPartsOf(heroes)).build(sim.physics, [mi(120, -680), ...hotelArrivals], 0, 800);
  });
  const put = (x: number, z: number, y = 0) => sim.setPlayer(1, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  const me = () => sim.players.get(1)!;
  /** Walks heading `yaw` (0 north, -pi/2 east) for `seconds`. */
  const walk = (yaw: number, seconds: number) => {
    for (let i = 0; i < seconds / TICK_DT; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 } satisfies InputCommand, TICK_DT);
  };
  const toward = (x: number, z: number) => Math.atan2(-(x - me().x), -(z - me().z));

  it.each(['m2', 'twist'])('%s stops a player approaching the future interior threshold', (key) => {
    const r = MIAMI_HERO_RECORDS.find(r => r.key === key)!;
    const fp = MIAMI_HERO_FOOTPRINTS.find(f => f.id === r.buildingId)!;
    const { door } = clubEntrance(r, fp)!;
    const angle = door.facing * Math.PI / 180;
    put(door.x + 12 * Math.sin(angle), door.z - 12 * Math.cos(angle));
    const yaw = toward(door.x, door.z);
    walk(yaw, 7);
    expect(insideRing(footprint(r.buildingId).outline, me().x, me().z)).toBe(false);
    expect(Math.hypot(me().x - door.x, me().z - door.z)).toBeLessThan(0.6);
    const { x, z } = me();
    walk(yaw, 1);
    expect(Math.hypot(me().x - x, me().z - z)).toBeLessThan(0.05);
  });

  for (const h of MIAMI_FACADE_HEROES.filter((x) => x.place)) {
    if (h.key === 'four-seasons') {
      it(`${h.place}: walks between the porte-cochère columns to the lobby glazing`, () => {
        const place = PLACES.find(p => p.id === h.place)!;
        const ring = drawnRing(h.key);
        const wall = ring[3]!, end = ring[4]!;
        const x = (wall[0] + end[0]) / 2, z = (wall[1] + end[1]) / 2;
        put(place.x!, place.z!);
        const yaw = toward(x, z);
        walk(yaw, 7);
        expect(insideRing(ring, me().x, me().z)).toBe(false);
        expect(ringDistance(ring, me().x, me().z)).toBeLessThan(0.7);
      });
      continue;
    }
    if (record(h.key).villa) {
      it(`${h.place}: walks from the place through the gates and passage, across the pool, then stops at the rear wall`, () => {
        const place = PLACES.find((p) => p.id === h.place)!;
        const r = record(h.key);
        const fp = footprint(r.buildingId);
        const solids = heroColliders(r, fp);
        const pool = solids.find((s) => s.kind === 'pool')!;
        const rear = solids.filter((s) => s.kind === 'mass' && s.y0 < 0);
        put(place.x!, place.z!);
        const yaw = toward(place.look!.x, place.look!.z);
        walk(yaw, 8);
        expect(me().y).toBeCloseTo(0.84, 1);
        walk(yaw, 4);
        expect(insideRing(pool.rings[0]!, me().x, me().z)).toBe(true);
        expect(me().y).toBeCloseTo(pool.y1, 1);
        walk(yaw, 4);
        const { x, z } = me();
        expect(me().y).toBeCloseTo(0.84, 1);
        expect(rear.every((s) => !insideRing(s.rings[0]!, x, z))).toBe(true);
        expect(Math.min(...rear.map((s) => ringDistance(s.rings[0]!, x, z)))).toBeLessThan(0.42);
        walk(yaw, 1);
        expect((me().x - x) * -Math.sin(yaw) + (me().z - z) * -Math.cos(yaw)).toBeLessThan(0.05);
      });
      continue;
    }
    it(`${h.place}: walks across the street and is stopped at the ${h.key}'s front, outside it`, () => {
      const place = PLACES.find((p) => p.id === h.place)!;
      put(place.x!, place.z!);
      const ring = drawnRing(h.key);
      // Straight at the hotel's front (its ?at= look point), up any porch steps on the way, for long enough to cross.
      const yaw = toward(place.look!.x, place.look!.z);
      walk(yaw, 14);
      const at = { x: me().x, z: me().z };
      walk(yaw, 1);
      // Stopped (no further along the heading: it may slide along an oblique wall), outside the drawn walls, at the wall
      // or its porch rail, not short of the hotel by an invisible one.
      const ahead = (me().x - at.x) * -Math.sin(yaw) + (me().z - at.z) * -Math.cos(yaw);
      expect(ahead, `${h.key} still moving`).toBeLessThan(0.05);
      expect(insideRing(ring, me().x, me().z), `${h.key}: walked into it`).toBe(false);
      const gap = ringDistance(ring, me().x, me().z);
      const r = record(h.key);
      const porch = heroColliders(r, footprint(r.buildingId)).find((s) => s.kind === 'porch');
      const walls = (r.site ?? []).flatMap((it) => (it.type === 'wall' ? [it.points] : []));
      // A proud bay stands the wall's face this far out of the drawn ring.
      const proud = Math.max(0, ...(r.faces ?? []).flatMap((f) => (f.bays ?? []).map((b) => b.out ?? 0)));
      if (h.key === 'panorama-tower') {
        // The mixed-use lobby meets the sidewalk at grade, with no hotel porch.
        expect(porch).toBeUndefined();
        expect(gap).toBeCloseTo(0.3, 1);
      } else if (!porch && walls.length) {
        // A front behind its own forecourt or deck (the Brooklyner's pool deck, Casa Casualina's garden wall, the
        // Carlysle's terrace): the walker is stopped by the low wall, or walks in at a gap and up to the building.
        const wallGap = Math.min(...walls.flatMap((pts) => pts.slice(1).map((b, i) => ringDistance([pts[i]!, b], me().x, me().z))));
        expect(Math.min(wallGap - 0.6, gap - 0.4 - proud), `${h.key}: stopped ${wallGap.toFixed(2)} m from its site wall and ${gap.toFixed(2)} m from the building`).toBeLessThan(0);
      } else {
        // At the wall: the body's radius (0.3 m) and a proud bay's depth (up to 0.3 m) from the drawn face.
        expect(gap, `${h.key}: stopped ${gap.toFixed(2)} m from its wall`).toBeLessThan(0.7);
        // Up its porch steps: standing on the record's own porch top (0.30 m at the Avalone to 0.6 m and more at others).
        expect(porch, `${h.key}: has a porch`).toBeDefined();
        expect(porch!.y1, `${h.key}: a porch you step up onto`).toBeGreaterThan(0.2);
        expect(me().y, `${h.key}: up its porch steps`).toBeCloseTo(porch!.y1, 1);
      }
    });
  }

  /** Every mass (main block and wings) of a hero as its colliders have them. */
  const masses = (key: string) => {
    const r = record(key);
    return heroColliders(r, footprint(r.buildingId)).filter((s) => s.kind === 'mass').map((s) => s.rings[0]!);
  };
  it('walks north along the Breakwaiter terrace, past the entrance without an invisible wall', () => {
    const start = mi(103.5, -580);
    const hotel = record('breakwater');
    const terrace = heroColliders(hotel, footprint(hotel.buildingId)).find((s) => s.kind === 'porch')!;
    put(start.x, start.z, terrace.y1);
    for (let i = 0; i < 22; i++) {
      walk(-0.2, 0.1);
      expect(insideRing(terrace.rings[0]!, me().x, me().z)).toBe(true);
      expect(me().y).toBeCloseTo(terrace.y1, 1);
    }
    expect(me().z).toBeLessThan(start.z - 6);
  });

  /** The Brooklyner's pool deck (seated), with its top. */
  const deck = () => {
    const r = record('clevelander');
    const d = heroColliders(r, footprint(r.buildingId)).find((s) => s.kind === 'deck')!;
    return { ring: d.rings[0]!, holes: d.rings.slice(1), top: d.y1 };
  };
  /** Feet below the deck's top over its plan (off the pool): inside its hollow shell. */
  const inDeck = (dk: ReturnType<typeof deck>) => insideRing(dk.ring, me().x, me().z) && !dk.holes.some((h) => insideRing(h, me().x, me().z)) && me().y < dk.top - 0.02;
  /** Heads `yaw` with Space tapped every `every` ticks (0: never), sprinting or not. */
  const hop = (yaw: number, seconds: number, every: number, sprint = false) => {
    for (let i = 0; i < seconds / TICK_DT; i++) {
      const buttons = (sprint ? Buttons.Sprint : 0) | (every && i % every === 0 ? Buttons.Jump : 0);
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons } satisfies InputCommand, TICK_DT);
    }
  };
  /** Hopping at a wall from (x, z): straight on, then veering either way, as a player does pushing into a corner. */
  const hopAt = (x: number, z: number, yaw: number, sprint: boolean) => {
    put(x, z, 1.5);
    hop(yaw, 0.6, 0);
    hop(yaw, 0.4, 0, sprint);
    hop(yaw, 2.5, 11, sprint);
    hop(yaw + 0.6, 1, 7, sprint);
    hop(yaw - 0.6, 1, 9, sprint);
    hop(yaw, 1, 5, sprint);
  };

  it("can't be squeezed into the Brooklyner by jumping over its deck's low wall from 10th Street (the headless player)", () => {
    // The user's jump: from the 10th Street sidewalk, north-west over the deck's low wall into its corner with the west
    // wing. With the deck and wall stopping short of the wing, the slot between them put the player through the wing's
    // wall into its hollow inside, where the hotel's walls hid all but their legs.
    const inside = masses('clevelander');
    const start = mi(92, -649);
    hopAt(start.x, start.z, Math.PI / 4, false);
    expect(inside.some((m) => insideRing(m, me().x, me().z)), `inside the hotel at ${me().x.toFixed(2)}, ${me().z.toFixed(2)}`).toBe(false);
    expect(inDeck(deck()), `inside the deck at ${me().x.toFixed(2)}, ${me().y.toFixed(2)}, ${me().z.toFixed(2)}`).toBe(false);
  });

  it("finds no way into the Brooklyner hopping round either end of its deck's west side", () => {
    const inside = masses('clevelander');
    const dk = deck();
    const ends: string[] = [];
    // Both ends of the slot that was there: the 10th Street corner and the notch under the north building.
    for (const [cx, cz] of [[88.5, -651], [94, -679]] as const) {
      for (let dx = -2.5; dx <= 2.5; dx += 1) {
        for (let dz = -2.5; dz <= 2.5; dz += 1) {
          const at = mi(cx + dx, cz + dz);
          // Starting clear of the walls (a body put down overlapping one is past it already).
          if (inside.some((m) => insideRing(m, at.x, at.z) || ringGap(m, at.x, at.z) < 0.5)) continue;
          for (let k = 0; k < 8; k++) {
            hopAt(at.x, at.z, (k / 8) * Math.PI * 2, k % 2 === 1);
            if (inside.some((m) => insideRing(m, me().x, me().z)) || inDeck(dk)) ends.push(`from ${at.x.toFixed(1)}, ${at.z.toFixed(1)} heading ${k}: ${me().x.toFixed(2)}, ${me().z.toFixed(2)}`);
          }
        }
      }
    }
    expect(ends).toEqual([]);
  });

  // One metre through the gap in the low wall, under the south shade and short of the bar counter.
  const southLanding = mi(104.74, -649.14);

  it("walks up the Brooklyner's south steps from 10th Street and onto the shaded deck", () => {
    const start = mi(103.49, -643.27);
    put(start.x, start.z);
    const yaw = toward(southLanding.x, southLanding.z);
    for (let i = 0; i < 3 / TICK_DT && me().z > southLanding.z; i++) walk(yaw, TICK_DT);
    expect(Math.hypot(me().x - southLanding.x, me().z - southLanding.z)).toBeLessThan(0.25);
    expect(me().y).toBeCloseTo(1.02, 1);
  });

  it("keeps the Brooklyner's south shade at the surveyed roof, with open space below", () => {
    const buildings = (BUILDINGS as unknown as { items: HeroFootprint[] }).items;
    const way = buildings.find((b) => b.id === 'sb-w435737146')!;
    const i = d.ids.indexOf(way.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(partsOf(d).some((part) => part.buildings.includes(i))).toBe(false);
    const r = record('clevelander');
    const column = heroColliders(r, footprint(r.buildingId)).filter((s) => insideRing(s.rings[0]!, southLanding.x, southLanding.z));
    expect(column.map((s) => s.kind).sort()).toEqual(['canopy', 'deck']);
    const shade = column.find((s) => s.kind === 'canopy')!;
    const floor = column.find((s) => s.kind === 'deck')!;
    expect(floor.y1).toBeCloseTo(1.02);
    expect(shade.y0 - floor.y1).toBeCloseTo(2.18);
    expect(shade.y1).toBeCloseTo(way.roofM);
    expect(shade.rings).toEqual([placeFootprint(way).outline]);
  });

  it("climbs the Brooklyner's deck steps from Ocean Drive's sidewalk and stands on the pool deck", () => {
    const deck = record('clevelander').site!.find((s) => s.type === 'deck')!;
    const h = deck.type === 'deck' ? deck.h! : 0;
    // On the sidewalk east of the deck's Ocean Drive steps, walking straight up them (square to the gap in its wall:
    // the gap is 3.6 m wide, and a heading across it walks into the wall's end instead).
    const flight = record('clevelander').site!.find((s) => s.type === 'steps')!;
    const [[ax, az], [bx, bz]] = flight.type === 'steps' ? flight.points : [[0, 0], [0, 0]];
    const [cx, cz] = [(ax + bx) / 2, (az + bz) / 2];
    const len = Math.hypot(bx - ax, bz - az);
    // The gap's normal toward the street (east, +x).
    const [nx, nz] = ((bz - az) / len > 0 ? [(bz - az) / len, -(bx - ax) / len] : [-(bz - az) / len, (bx - ax) / len]) as [number, number];
    put(cx + nx * 6, cz + nz * 6);
    walk(toward(cx - nx * 3, cz - nz * 3), 3);
    expect(me().x).toBeLessThan(mi(117, 0).x);
    expect(deck.type === 'deck' && insideRing(deck.outline, me().x, me().z)).toBe(true);
    expect(me().y).toBeCloseTo(h, 1);
    // And north across the deck, down into the pool (a step deep) and out up the far side.
    const poolside = mi(105.3, -663.5);
    put(poolside.x, poolside.z, h);
    walk(0, 1.2);
    const pool = record('clevelander').site!.find((s) => s.type === 'pool')!;
    let lowest = Infinity;
    for (let i = 0; i < 40; i++) {
      walk(-0.2, 0.1);
      if (pool.type === 'pool' && insideRing(pool.outline, me().x, me().z)) lowest = Math.min(lowest, me().y);
    }
    expect(lowest).toBeLessThan(h - 0.15);
    expect(lowest).toBeGreaterThan(0);
    expect(pool.type === 'pool' && insideRing(pool.outline, me().x, me().z)).toBe(false);
    expect(me().y).toBeCloseTo(h, 1);
    expect(me().z).toBeLessThan(mi(0, -674.5).z);
  });
});

describe('the heroes keep street lights and street trees off their buildings and sites (heroKeepOut)', () => {
  const keepOut = heroKeepOut();
  const records = MIAMI_HERO_RECORDS.map((r) => placeFacade(r));

  it('covers every footprint, every umbrella and the ground near a wall, and not the street beyond', () => {
    for (const f of MIAMI_HERO_FOOTPRINTS) {
      const fp = placeFootprint(f);
      const [x, z] = fp.outline.reduce(([sx, sz], [px, pz]) => [sx + px / fp.outline.length, sz + pz / fp.outline.length], [0, 0]);
      if (insideRing(fp.outline, x, z)) expect(keepOut(x, z), f.id).toBe(true);
      // A point just outside the middle of each wall is kept clear; one 8 m further out than the whole site is not.
      for (let i = 0; i < fp.outline.length; i++) {
        const [a, b] = [fp.outline[i]!, fp.outline[(i + 1) % fp.outline.length]!];
        const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 2) continue;
        const [nx, nz] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
        const out = insideRing(fp.outline, mx + nx * 0.1, mz + nz * 0.1) ? -1 : 1;
        expect(keepOut(mx + out * nx * (HERO_KEEP_OUT - 0.1), mz + out * nz * (HERO_KEEP_OUT - 0.1)), `${f.id} edge ${i}`).toBe(true);
      }
    }
    for (const r of records) for (const it of r.site ?? []) if (it.type === 'umbrella') expect(keepOut(it.x, it.z), `${r.key} umbrella`).toBe(true);
    // The Brooklyner's pool deck, and Ocean Drive's carriageway in front of the Coloni.
    const deck = records.find((r) => r.key === 'clevelander')!.site!.find((it) => it.type === 'deck');
    if (deck?.type === 'deck') {
      const [x, z] = deck.outline.reduce(([sx, sz], [px, pz]) => [sx + px / deck.outline.length, sz + pz / deck.outline.length], [0, 0]);
      expect(keepOut(x, z)).toBe(true);
    }
    const road = mi(48, -330);
    expect(keepOut(road.x + 30, road.z)).toBe(false);
  });
});

it('keeps the Brooklyner deck and pool clear of shipped terrain, lands a jump on the deck and walks through the pool', () => {
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const ground = (x: number, z: number) => miamiGroundY(x, z, field);
  const r = record('clevelander');
  const fp = footprint(r.buildingId);
  const base = Math.min(...fp.outline.map(([x, z]) => ground(x, z)));
  const solids = heroColliders(r, fp);
  const deck = solids.find((s) => s.kind === 'deck')!;
  const pool = solids.find((s) => s.kind === 'pool')!;
  const bars = solids.filter((s) => s.kind === 'bar');
  expect(bars).toHaveLength(6);
  for (const bar of bars) {
    expect(bar.y0).toBeCloseTo(deck.y1);
    expect(bar.y1 - deck.y1).toBeCloseTo(1.16);
  }
  expect(deck.y1 - pool.y1).toBeCloseTo(0.27);
  for (const s of [deck, pool]) {
    const ring = s.rings[0]!;
    const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
    let clearance = Infinity;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.2) {
      for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.2) {
        if (insideRing(ring, x, z)) clearance = Math.min(clearance, base + s.y1 - ground(x, z));
      }
    }
    expect(Number.isFinite(clearance)).toBe(true);
    expect(clearance, s.kind).toBeGreaterThan(0.03);
  }

  // The north sidewalk sits well above the hotel's lowest corner. Jump from its actual height.
  const start = mi(105, -683.3);
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  try {
    sim.physics.openZone('miami');
    sim.physics.fillZone('miami', [start], Infinity, 100, 100);
    new BlockoutColliders(d, heroPartsOf(heroes), field).build(sim.physics, [start], Infinity, 100, 100);
    const top = base + deck.y1;
    const me = () => sim.players.get(1)!;
    let seq = 0;
    sim.setPlayer(1, { ...start, y: ground(start.x, start.z), yaw: 0, vx: 0, vz: 0, vehicle: 0 });
    for (let i = 0; i < 2.5 / TICK_DT; i++) {
      const buttons = Buttons.Sprint | (i === 5 ? Buttons.Jump : 0);
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.PI, buttons }, TICK_DT);
      const { x, z, y, move } = me();
      if (!move && insideRing(deck.rings[0]!, x, z) && !insideRing(pool.rings[0]!, x, z)) {
        expect(y, 'stood inside the deck').toBeGreaterThanOrEqual(top - 0.02);
      }
    }
    expect(insideRing(deck.rings[0]!, me().x, me().z)).toBe(true);
    expect(me().y).toBeCloseTo(top, 2);

    const poolside = mi(105.3, -663.5);
    sim.setPlayer(1, { ...poolside, y: top, yaw: 0, vx: 0, vz: 0, vehicle: 0 });
    let lowest = Infinity;
    for (let i = 0; i < 5.2 / TICK_DT; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: i < 1.2 / TICK_DT ? 0 : -0.2, buttons: 0 }, TICK_DT);
      if (insideRing(pool.rings[0]!, me().x, me().z)) lowest = Math.min(lowest, me().y);
    }
    expect(lowest).toBeCloseTo(base + pool.y1, 1);
    expect(insideRing(pool.rings[0]!, me().x, me().z)).toBe(false);
    expect(me().z).toBeLessThan(mi(0, -674.5).z);
    expect(me().y).toBeCloseTo(top, 1);
  } finally {
    sim.physics.dispose();
  }
});

it('keeps Casa Casualina’s pool and passage above the shipped terrain and walkable from the place', () => {
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const ground = (x: number, z: number) => miamiGroundY(x, z, field);
  const r = record('casa-casuarina');
  const fp = footprint(r.buildingId);
  const base = Math.min(...fp.outline.map(([x, z]) => ground(x, z)));
  const solids = heroColliders(r, fp);
  const pool = solids.find((s) => s.kind === 'pool')!;
  const deck = solids.find((s) => s.kind === 'deck')!;
  // Check the entire inset, not just the four corners of the building used to seat it.
  for (const s of solids.filter((s) => s.kind === 'deck' || s.kind === 'pool')) {
    const xs = s.rings[0]!.map(([x]) => x), zs = s.rings[0]!.map(([, z]) => z);
    let clearance = Infinity;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.25)
      for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.25)
        if (insideRing(s.rings[0]!, x, z)) clearance = Math.min(clearance, base + s.y1 - ground(x, z));
    expect(Number.isFinite(clearance)).toBe(true);
    expect(clearance, s.kind).toBeGreaterThan(0.03);
  }

  const p = PLACES.find((place) => place.id === 'casa-casualina')!;
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  try {
    const at = [{ x: p.x!, z: p.z! }];
    sim.physics.openZone('miami');
    sim.physics.fillZone('miami', at, Infinity, 100, 100);
    new BlockoutColliders(d, heroPartsOf(heroes), field).build(sim.physics, at, Infinity, 100, 100);
    const yaw = Math.atan2(p.x! - p.look!.x, p.z! - p.look!.z);
    sim.setPlayer(1, { x: p.x!, z: p.z!, y: ground(p.x!, p.z!), yaw, vx: 0, vz: 0, vehicle: 0 });
    let crossed = false, emerged = false;
    for (let seq = 1; seq <= 17 / TICK_DT; seq++) {
      sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      const { x, z, y } = sim.players.get(1)!;
      if (insideRing(pool.rings[0]!, x, z)) {
        if (Math.abs(y - (base + pool.y1)) < 0.06) crossed = true;
      } else if (crossed && Math.abs(y - (base + deck.y1)) < 0.06) emerged = true;
    }
    expect(crossed).toBe(true);
    expect(emerged).toBe(true);
  } finally {
    sim.physics.dispose();
  }
});

it('keeps the Delayno pool floor above the highest shipped terrain under the water', () => {
  const field = shippedGround((import.meta as unknown as { dirname: string }).dirname + '/../../../../../assets/miami/ground');
  const r = record('delano');
  const fp = footprint(r.buildingId);
  const base = Math.min(...fp.outline.map(([x, z]) => miamiGroundY(x, z, field)));
  const solids = heroColliders(r, fp);
  const pool = solids.find((s) => s.kind === 'pool')!;
  const ring = pool.rings[0]!;
  const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
  const deck = solids.find((s) => s.kind === 'deck' && insideRing(s.rings[0]!, ...ring[0]!))!;
  expect(deck.y1 - pool.y1).toBeCloseTo(0.27);
  let clearance = Infinity;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.2) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.2) {
      if (insideRing(ring, x, z)) clearance = Math.min(clearance, base + pool.y1 - miamiGroundY(x, z, field));
    }
  }
  expect(Number.isFinite(clearance)).toBe(true);
  expect(clearance).toBeGreaterThan(0.03);
  const first = r.site!.findIndex((it) => it.type === 'pool') + 1;
  const heights = r.site!.slice(first, first + 7).map((it) => it.type === 'deck' ? it.h! : NaN);
  const flight = [deck.y1, ...heights, 0];
  for (let j = 1; j < flight.length; j++) {
    const rise = flight[j - 1]! - flight[j]!;
    expect(rise).toBeGreaterThan(0);
    expect(rise).toBeLessThanOrEqual(0.170001);
  }
});

it('keeps the Nationale pool floor above the highest shipped terrain under the water', () => {
  const field = shippedGround((import.meta as unknown as { dirname: string }).dirname + '/../../../../../assets/miami/ground');
  const r = record('national');
  const fp = footprint(r.buildingId);
  const base = Math.min(...fp.outline.map(([x, z]) => miamiGroundY(x, z, field)));
  const solids = heroColliders(r, fp);
  const pool = solids.find((s) => s.kind === 'pool')!;
  const ring = pool.rings[0]!;
  const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
  const deck = solids.find((s) => s.kind === 'deck' && insideRing(s.rings[0]!, ...ring[0]!))!;
  expect(deck.y1 - pool.y1).toBeCloseTo(0.27);
  let clearance = Infinity;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.2) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.2) {
      if (insideRing(ring, x, z)) clearance = Math.min(clearance, base + pool.y1 - miamiGroundY(x, z, field));
    }
  }
  expect(Number.isFinite(clearance)).toBe(true);
  expect(clearance).toBeGreaterThan(0.03);
  const first = r.site!.findIndex((it) => it.type === 'pool') + 1;
  const heights = r.site!.slice(first, first + 11).map((it) => it.type === 'deck' ? it.h! : NaN);
  const flight = [deck.y1, ...heights, 0];
  for (let j = 1; j < flight.length; j++) {
    const rise = flight[j - 1]! - flight[j]!;
    expect(rise).toBeGreaterThan(0);
    expect(rise).toBeLessThanOrEqual(0.170001);
  }
});

it('keeps the Sagamoor pool floor above the highest shipped terrain under the water', () => {
  const field = shippedGround((import.meta as unknown as { dirname: string }).dirname + '/../../../../../assets/miami/ground');
  const r = record('sagamore');
  const fp = footprint(r.buildingId);
  const base = Math.min(...fp.outline.map(([x, z]) => miamiGroundY(x, z, field)));
  const solids = heroColliders(r, fp);
  const pool = solids.find((s) => s.kind === 'pool')!;
  const ring = pool.rings[0]!;
  const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
  const deck = solids.find((s) => s.kind === 'deck' && insideRing(s.rings[0]!, ...ring[0]!))!;
  expect(deck.y1 - pool.y1).toBeCloseTo(0.27);
  let clearance = Infinity;
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.2) {
    for (let z = Math.min(...zs); z <= Math.max(...zs); z += 0.2) {
      if (insideRing(ring, x, z)) clearance = Math.min(clearance, base + pool.y1 - miamiGroundY(x, z, field));
    }
  }
  expect(Number.isFinite(clearance)).toBe(true);
  expect(clearance).toBeGreaterThan(0.03);
  const first = r.site!.findIndex((it) => it.type === 'pool') + 1;
  const heights = r.site!.slice(first, first + 7).map((it) => it.type === 'deck' ? it.h! : NaN);
  const flight = [deck.y1, ...heights, 0];
  for (let j = 1; j < flight.length; j++) {
    const rise = flight[j - 1]! - flight[j]!;
    expect(rise).toBeGreaterThan(0);
    expect(rise).toBeLessThanOrEqual(0.170001);
  }
});

it('keeps the Fillmoor drive open under the separately surveyed canopy', () => {
  const r = record('fillmore');
  const centre = mi(-86.8, -2024.7);
  const overhead = heroColliders(r, footprint(r.buildingId)).filter((s) => insideRing(s.rings[0]!, centre.x, centre.z));
  expect(overhead.some((s) => s.kind === 'canopy')).toBe(true);
  expect(Math.min(...overhead.map((s) => s.y0))).toBeCloseTo(4.16);
  const i = d.ids.indexOf('sb-w1029423236');
  expect(i).toBeGreaterThanOrEqual(0);
  expect(partsOf(d).some((part) => part.buildings.includes(i))).toBe(false);
});

it('walks across the level 40 terrace on the shipped terrain and stops at the skyline rail (#1284)', () => {
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const start = mi(-6081, 924);
  const y = miamiBaseY(d, d.ids.indexOf(CITY_CENTRE), field) + 152.28;
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  try {
    sim.physics.openZone('miami');
    sim.physics.fillZone('miami', [start], Infinity, 100, 100);
    new BlockoutColliders(d, heroPartsOf(heroes), field).build(sim.physics, [start], Infinity, 100, 100);
    sim.setPlayer(1, { ...start, y, yaw: 0, vx: 0, vz: 0, vehicle: 0 });
    let stopped = 0;
    for (let seq = 1; seq <= 10 / TICK_DT; seq++) {
      sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw: -Math.PI / 2, buttons: 0 }, TICK_DT);
      const me = sim.players.get(1)!;
      expect(Math.abs(me.y - y)).toBeLessThan(0.08);
      if (seq === Math.floor(8 / TICK_DT)) stopped = me.x;
    }
    expect(stopped).toBeGreaterThan(start.x + 10);
    expect(sim.players.get(1)!.x).toBeCloseTo(stopped, 1);
  } finally {
    sim.dispose();
  }
});
