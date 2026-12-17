import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { MoveMode } from '../movement';
import { Simulation } from '../sim';
import { LADDER_CLIMB_TICKS, SWIM_REST_Y } from '../swim';
import { SPEEDBOAT, boatSpec } from '../boat';
import { initPhysics, PhysicsWorld } from '../physics';
import { WATER_LEVEL, seabedY } from '../water';
import { insideLand, polygonDistance, polygonInside, type Bounds } from './block';
import { EAST_QUAY, MARINA_BERTHS, RENTAL_BERTHS } from './city';
import { dockLadders } from './dock-ladders';
import { FERRY_DOCKS } from './ferries';
import { mapPois, PoiKind } from './map';
import { resolvePlace } from './places';
import { groundFieldOf, liveGroundField, withMiamiGround } from './miami/ground';
import { CROSSING_Z, ISLA_WEST_SHORE } from './isla-larga';
import { CITY_WITH_BASE } from './military';
import { COAST_PIECES } from './miami/coast-data';
import { provideMiamiCoast } from './miami/coast-provide';
import { COAST_LANDINGS } from './miami/crossings-data';
import { miamiToLocal, miamiToWorld } from './miami/frame';
import { hullCorners, miamiMoorings, quadsOverlap, slabQuad } from './miami/harbour';
import { MIAMARINA_OUTLINE, MARINA_OUTLINE } from './miami/marina-data';

beforeAll(async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
});

const corners = (b: Bounds): [number, number][] => [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]];
const sites = CITY_WITH_BASE.lands;
const shore = sites.filter((l) => !FERRY_DOCKS.some((d) => d.deck.includes(l)));

describe('water taxi landings', () => {
  it('keeps the four dock pins, arrivals and ladders on the layout with live terrain', () => {
    const field = liveGroundField();
    const layout = withMiamiGround(CITY_WITH_BASE, field);
    expect(groundFieldOf(layout.lands)).toBe(field);
    const pins = mapPois(layout).filter((p) => p.kind === PoiKind.Ferry);
    const ladders = dockLadders(layout.lands);
    expect(pins).toHaveLength(FERRY_DOCKS.length);
    for (const { place, name, arrival, deck, boarding } of FERRY_DOCKS) {
      expect(pins.find((p) => p.id === place), place).toMatchObject({ name });
      expect(resolvePlace(layout, place), place).toMatchObject({ ...arrival, sea: false });
      expect(ladders.some((l) => l.x === boarding[0].x && l.z === deck[1].north), place).toBe(true);
      for (const part of deck) {
        expect(layout.lands.includes(part), part.name).toBe(true);
      }
    }
  });

  it('anchors Isla Larga off the town and keeps East Quay and its boat turning circles clear', () => {
    const isla = FERRY_DOCKS.find((d) => d.id === 'isla')!;
    const city = FERRY_DOCKS.find((d) => d.id === 'city')!;
    for (const l of isla.deck) {
      expect(l.north).toBeGreaterThan(-75);
      expect(l.south).toBeLessThan(60);
      for (const [x, z] of corners(l)) expect(Math.hypot(x - ISLA_WEST_SHORE, z - CROSSING_Z)).toBeGreaterThan(40);
    }
    for (const l of city.deck) {
      expect(EAST_QUAY.some((q) => quadsOverlap(corners(q), corners(l)))).toBe(false);
      for (const b of [...MARINA_BERTHS, ...RENTAL_BERTHS]) {
        const spec = boatSpec(b);
        const distance = Math.hypot(Math.max(0, l.west - b.x, b.x - l.east), Math.max(0, l.north - b.z, b.z - l.south));
        expect(distance).toBeGreaterThan(Math.hypot(spec.halfWidth, spec.halfLength));
      }
    }
  });

  it('locates both Miami stops against the source coastline and keeps slips and moored boats clear', () => {
    const { boats, decks, slabs } = miamiMoorings();
    const alton = miamiToWorld(-876, 30);
    for (const d of FERRY_DOCKS.filter((d) => d.zone)) {
      const { x, z } = d.arrival;
      const local = miamiToLocal(x, z);
      if (d.id === 'miami-beach-marina') {
        expect(Math.hypot(x - alton.x, z - alton.z)).toBeLessThan(150);
        expect(polygonDistance(MARINA_OUTLINE, local.x, local.z)).toBeLessThan(20);
      } else {
        expect(polygonDistance(MIAMARINA_OUTLINE, local.x, local.z)).toBeLessThan(60);
      }
      const taxi = hullCorners({ ...d.berth, scale: 1, model: 'boat-speedboat' }, 0.5);
      for (const quad of [...d.deck.map(corners), taxi]) {
        expect(boats.some((boat) => quadsOverlap(quad, hullCorners(boat, 0.5))), d.id).toBe(false);
        expect(slabs.some((slab) => quadsOverlap(quad, slabQuad(slab))), d.id).toBe(false);
        for (const { ring } of decks) {
          expect(ring.some(([a, b]) => polygonInside(quad, a, b)) || quad.some(([a, b]) => polygonInside(ring, a, b)), d.id).toBe(false);
        }
      }
    }
  });

  it('gives every stop two distinct reciprocal routes, an unobstructed arrival, a shore tie and a ladder', () => {
    expect(new Set(FERRY_DOCKS.map((d) => d.id)).size).toBe(4);
    for (const d of FERRY_DOCKS) {
      const [walk, head] = d.deck;
      const a = d.arrival;
      expect(insideLand(walk, a.x, a.z)).toBe(true);
      const tie = walk.east === head.west ? walk.west : walk.east;
      expect(shore.some((l) => insideLand(l, tie, a.z)), d.id).toBe(true);
      expect(dockLadders(sites).some((l) => l.z === head.north && l.nz === -1), d.id).toBe(true);
      const [first, second] = d.boarding;
      expect(first.to).not.toBe(second.to);
      expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeGreaterThan(first.radius + second.radius);
      for (const s of d.boarding) {
        expect(s.radius).toBe(2);
        expect(Math.hypot(a.x - s.x, a.z - s.z)).toBeGreaterThan(s.radius);
        expect(Math.min(s.x - head.west, head.east - s.x, s.z - head.north, head.south - s.z)).toBeGreaterThanOrEqual(s.radius);
        const other = FERRY_DOCKS.find((p) => p.id === s.to)!;
        expect(other.zone).not.toBe(d.zone);
        expect(other.boarding.some((p) => p.to === d.id)).toBe(true);
      }
      // These are piled decks. Neither the platform nor the waiting taxi should sit on an artificial shelf.
      const hull = hullCorners({ ...d.berth, scale: 1, model: 'boat-speedboat' });
      for (const [x, z] of [...corners(head), ...hull]) {
        const bed = seabedY(shore, x, z);
        expect(WATER_LEVEL - bed, d.id).toBeGreaterThanOrEqual(2);
        expect(seabedY(sites, x, z), d.id).toBe(bed);
      }
      expect(Math.abs(first.x - d.berth.x)).toBeGreaterThan(SPEEDBOAT.halfWidth + (head.east - head.west) / 2);
    }
  });

  it('lets a swimmer reach dry land from the open end at all four stops', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    try {
      sim.physics.buildZone('miami');
      let seq = 0;
      for (const d of FERRY_DOCKS) {
        const x = d.boarding[0].x;
        const z = d.deck[1].north;
        sim.setPlayer(1, { x, y: SWIM_REST_Y, z: z - 2.2, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim });
        const advance = (moveZ: number) => {
          sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ, buttons: 0, yaw: 0 }, TICK_DT);
          return sim.players.get(1)!;
        };
        let p = advance(1);
        for (let i = 0; i < 60 && p.mode !== MoveMode.Climb; i++) p = advance(1);
        expect(p.mode, d.id).toBe(MoveMode.Climb);
        for (let i = 0; i < LADDER_CLIMB_TICKS && p.mode === MoveMode.Climb; i++) p = advance(0);
        expect(p.mode ?? 0, d.id).toBe(0);
        expect(p.y, d.id).toBeCloseTo(0);
        expect(insideLand(d.deck[1], p.x, p.z), d.id).toBe(true);
      }
    } finally {
      sim.dispose();
    }
  });

  it('supports passengers on the base decks immediately and on the Miami decks only with their zone', () => {
    const world = new PhysicsWorld(CITY_WITH_BASE);
    expect(-WATER_LEVEL).toBeGreaterThanOrEqual(0.6);
    expect(-WATER_LEVEL).toBeLessThanOrEqual(1.2);
    try {
      for (const d of FERRY_DOCKS) {
        const { x, z } = d.arrival;
        if (d.zone) expect(world.standingAt(x, z).feet ?? -99).toBeLessThan(WATER_LEVEL);
        else expect(world.standingAt(x, z).feet, d.id).toBeCloseTo(0, 2);
      }
      world.buildZone('miami');
      for (const d of FERRY_DOCKS) for (const { x, z } of [d.arrival, ...d.boarding]) {
        expect(world.standingAt(x, z).feet, d.id).toBeCloseTo(0, 2);
      }
    } finally {
      world.dispose();
    }
  });
});
