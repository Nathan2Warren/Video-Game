import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics, MIAMI_SPAWNS, navd88ToGameY, miamiGroundY, miamiToWorld, yawTowards, onBoardwalk, isSwimming, MoveMode, PLACES, placeStart, POCKET_ZONE, TICK_DT, WATER_LEVEL } from '@game/shared';
import { MIAMI_LISTED_PLACES } from '@game/shared/miami-places';
import { miamiZoneCrossings } from './miami-zone';
import { Room } from './room';

beforeAll(() => initPhysics());

// South Miami's east deck runs north even though the baked carriageway id ends in "sb".
const crests = [
  { id: 'south-miami-avenue-bridge', deck: 's-miami-ave-sb', toward: 'north' },
  { id: 'brickell-avenue-bridge', deck: 'brickell-ave-bridge', toward: 'north' },
  { id: 'brickell-key-bridge', deck: 'brickell-key-in', toward: 'east' },
];

describe('place links (?at=)', () => {
  let room: Room;
  beforeAll(() => {
    room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
  });

  it('uses the South Beach lobby pose for ?at=miami and checks both Miami starts against resident ground', async () => {
    const [beach, downtown] = MIAMI_SPAWNS;
    const north = miamiToWorld(200, -400);
    expect(beach.id).toBe('south-beach');
    expect(beach).toMatchObject(miamiToWorld(185, 40));
    expect(beach.yaw).toBeCloseTo(yawTowards(beach.x, beach.z, north.x, north.z), 8);
    expect(downtown.id).toBe('downtown');
    for (const pose of MIAMI_SPAWNS) {
      const at = pose === beach ? 'miami' : `${pose.x},${pose.z},${pose.yaw}`;
      await room.prepareStart(at);
      const start = room.startAt(at)!;
      expect(start, pose.id).toMatchObject({ x: pose.x, z: pose.z, sea: false, exact: true });
      expect(start.yaw).toBeCloseTo(pose.yaw, 6);
      expect(start.y).toBeCloseTo(miamiGroundY(pose.x, pose.z), 1);
      expect(room.sim.physics.standingAt(pose.x, pose.z).clear).toBe(true);
    }
  });

  it('starts every named place on safe ground or a deck, clear of every solid, swimming only at sea spots', async () => {
    const layout = room.sim.layout;
    for (const spec of PLACES) {
      const want = placeStart(layout, spec.id);
      expect(want, spec.id).not.toBeNull();
      await room.prepareStart(spec.id);
      const got = room.startAt(spec.id);
      expect(got, spec.id).not.toBeNull();
      // At the place itself (no hunting round for a clear spot), facing the way the place says.
      expect(Math.hypot(got!.x - want!.x, got!.z - want!.z), spec.id).toBeLessThan(0.01);
      expect(got!.yaw, spec.id).toBeCloseTo(want!.yaw, 6);
      expect(got!.sea, spec.id).toBe(spec.sea === true);
      if (spec.id === 'macarthur') {
        // The high span is well above a street. Check the deck itself instead of the street-height limit.
        const deck = room.sim.physics.viaductUnder(got!.x, got!.z, got!.y)!;
        expect(Math.abs(got!.y - deck.h), spec.id).toBeLessThan(0.2);
        expect(room.sim.physics.standingAt(got!.x, got!.z).clear, spec.id).toBe(true);
      } else if (!got!.sea) {
        // On the ground, a deck or a mound: never under the water's surface by more than a wade, nor up on a roof.
        expect(got!.y, spec.id).toBeGreaterThan(WATER_LEVEL - 0.5);
        const bridge = crests.find((c) => c.id === spec.id);
        if (bridge) {
          const deck = miamiZoneCrossings().viaducts.find((v) => v.id === `miami:${bridge.deck}`)!;
          const crest = deck.points.reduce((high, p) => p.h > high.h ? p : high);
          expect(Math.hypot(got!.x - crest.x, got!.z - crest.z), spec.id).toBeLessThan(1);
          expect(Math.abs(got!.y - crest.h), spec.id).toBeLessThan(0.2);
        } else if (spec.id === 'icon-brickell') {
          // The east sidewalk south of the crest, beside the z=592.47 m survey sample (#1229).
          const deck = room.sim.physics.viaducts.surfaceAt(got!.x, got!.z, got!.y)!;
          expect(room.sim.physics.viaducts.viaducts[deck.viaduct]!.id).toBe('miami:brickell-ave-bridge');
          expect(Math.abs(got!.y - deck.h), spec.id).toBeLessThan(0.2);
          expect(Math.abs(got!.y - navd88ToGameY(9.321)), spec.id).toBeLessThan(0.2);
        } else expect(got!.y, spec.id).toBeLessThan(8);
        expect(room.sim.physics.standingAt(got!.x, got!.z).clear, spec.id).toBe(true);
        // Not inside a building's footprint.
        for (const b of layout.buildings) {
          const inside = Math.abs(got!.x - b.x) < b.w / 2 && Math.abs(got!.z - b.z) < b.d / 2;
          expect(inside, `${spec.id} in ${b.id}`).toBe(false);
        }
      }
    }
  });

  it('starts every listed Miami place (#1515) on its own spot on the ground, clear of every solid, facing what it names', async () => {
    const layout = room.sim.layout;
    const misses: string[] = [];
    for (const spec of MIAMI_LISTED_PLACES) {
      const want = placeStart(layout, spec.id, undefined, MIAMI_LISTED_PLACES)!;
      expect(want, spec.id).not.toBeNull();
      await room.prepareStart(spec.id);
      const got = room.startAt(spec.id);
      if (!got || Math.hypot(got.x - want.x, got.z - want.z) > 0.01 || got.sea || got.y > 8 || got.y < WATER_LEVEL - 0.5 || !room.sim.physics.standingAt(got.x, got.z).clear) {
        misses.push(`${spec.id} ${got ? `(${(got.x - want.x).toFixed(1)}, ${(got.z - want.z).toFixed(1)}) y ${got.y.toFixed(1)}${got.sea ? ' sea' : ''}` : 'null'}`);
        continue;
      }
      expect(got.yaw, spec.id).toBeCloseTo(want.yaw, 6);
    }
    expect(misses).toEqual([]);
  });

  it('keeps new arrivals on the bridge crests facing Downtown or Brickell Key', async () => {
    for (const { id, toward } of crests) {
      await room.prepareStart(id);
      const at = room.startAt(id)!;
      expect(at, id).not.toBeNull();
      // Forward is (-sin yaw, -cos yaw). North is -Z, east is +X.
      const forward = toward === 'north' ? Math.cos(at.yaw) : -Math.sin(at.yaw);
      expect(forward, id).toBeGreaterThan(0.98);
      if (id === 'brickell-avenue-bridge') expect(Math.abs(at.y - navd88ToGameY(9.671))).toBeLessThan(0.2);
      if (id === 'south-miami-avenue-bridge') expect(Math.abs(at.y - navd88ToGameY(9.736))).toBeLessThan(0.2);
      const player = room.addPlayer(at);
      for (let i = 0; i < Math.round(1 / TICK_DT); i++) room.step();
      const state = room.sim.players.get(player.id)!;
      expect(isSwimming(state), id).toBe(false);
      expect(Math.hypot(state.x - at.x, state.z - at.z), id).toBeLessThan(0.5);
      expect(Math.abs(state.y - at.y), id).toBeLessThan(0.2);
      room.removePlayer(player.id);
    }
  });

  it('names each place once, by an id a link can carry', () => {
    const ids = PLACES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
    for (const id of ['sawgrass', 'airboat', 'gators', 'boardwalk', 'hammock', 'camp', 'palazzo', 'casa-luma', 'casino', 'bank', 'marina', 'shipwreck', 'military', 'north-point', 'palm-cay', 'mangrove-key', 'turtle-rocks', 'whales']) expect(ids).toContain(id);
  });

  it('puts the sawgrass link on the ranger station mound and the boardwalk link out on the boardwalk', () => {
    const mound = room.startAt('sawgrass')!;
    expect(Math.hypot(mound.x - 1810, mound.z + 1070)).toBeLessThan(10);
    expect(mound.y).toBeGreaterThan(2);
    const walk = room.startAt('boardwalk')!;
    expect(onBoardwalk(walk.x, walk.z)).toBe(true);
    expect(walk.y).toBeGreaterThan(WATER_LEVEL);
  });

  it('refuses unknown places and spots off the map or inside the pocket rooms\' fence', () => {
    expect(room.startAt('nowhere')).toBeNull();
    expect(room.startAt('list')).toBeNull();
    expect(room.startAt('')).toBeNull();
    expect(room.startAt('99999,0')).toBeNull();
    // (On the Northgate backdrop, north of the bay and west of the channel to Miami.)
    expect(room.startAt('0,-3000')).toBeNull();
    expect(room.startAt(`${(POCKET_ZONE.west + POCKET_ZONE.east) / 2},${(POCKET_ZONE.north + POCKET_ZONE.south) / 2}`)).toBeNull();
    expect(room.startAt('1,2,3,4')).toBeNull();
    expect(room.startAt('1e3,2')).toBeNull();
    expect(room.startAt('Sawgrass')).toBeNull();
  });

  it('starts a coordinate link on top of what stands there, never inside it', () => {
    // The bank's middle: up on its roof, not in its walls or its rooms.
    const bank = room.sim.layout.buildings.find((b) => b.id === 'bank')!;
    const roof = room.startAt(`${bank.x},${bank.z},1.5`)!;
    expect(roof.y).toBeGreaterThan(bank.h - 1);
    expect(roof.yaw).toBeCloseTo(1.5);
    // Open water: swimming at the surface.
    expect(room.startAt('-60,-640')!.sea).toBe(true);
    // Plain street: on the ground where asked.
    const street = room.startAt('6.5,30')!;
    expect(street).toMatchObject({ x: 6.5, z: 30, sea: false });
    expect(street.y).toBeCloseTo(0, 1);
  });

  it('adds the player where the link says: on foot on the mound, swimming over the wreck', () => {
    const r = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    const walker = r.addPlayer(r.startAt('sawgrass')!).id;
    const w = r.sim.players.get(walker)!;
    expect(w.y).toBeGreaterThan(2);
    expect(w.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
    const diver = r.addPlayer(r.startAt('shipwreck')!).id;
    const d = r.sim.players.get(diver)!;
    expect(isSwimming(d)).toBe(true);
    // A few seconds on, both are still where they started (nobody falls through the deck or the mound).
    for (let k = 0; k < 90; k++) r.step();
    expect(r.state(walker)!.y).toBeGreaterThan(2);
    expect(Math.hypot(r.state(walker)!.x - 1806, r.state(walker)!.z + 1066)).toBeLessThan(1);
    r.dispose();
  });
});
