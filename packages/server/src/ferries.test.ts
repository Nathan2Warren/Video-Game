import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Buttons, CITY_WITH_BASE, FERRY_COOLDOWN_S, FERRY_DOCKS, FERRY_FADE_TICKS, FishKind, initPhysics, MessageType, MoveMode,
  TICK_HZ, type FerryDock, type FerrySpot,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0 };
const isla = FERRY_DOCKS[0]!;
const marina = FERRY_DOCKS[2]!;
let room: Room;

afterEach(() => {
  vi.restoreAllMocks();
  room.dispose();
});

function onSpot(id: number, spot: FerrySpot): void {
  const p = room.state(id)!;
  Object.assign(p, { x: spot.x, z: spot.z, y: 0, vx: 0, vz: 0 });
  room.sim.physics.placeCharacter(id, p.x, p.y, p.z);
}

function rider(spot = isla.boarding[0]): number {
  const { id } = room.addPlayer();
  onSpot(id, spot);
  return id;
}

function step(ticks: number): void {
  for (let i = 0; i < ticks; i++) room.step();
}

function expectOnDeck(id: number, dock: FerryDock): void {
  const p = room.state(id)!;
  expect(Math.hypot(p.x - dock.arrival.x, p.z - dock.arrival.z), dock.id).toBeLessThanOrEqual(3);
  expect(dock.deck.some((d) => p.x > d.west && p.x < d.east && p.z > d.north && p.z < d.south)).toBe(true);
  expect(Math.abs(p.y)).toBeLessThanOrEqual(0.3);
  expect(p.y).toBeCloseTo(room.sim.physics.standingAt(p.x, p.z).feet!, 3);
  expect(p.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
}

const use = { seq: 1, buttons: Buttons.Use, yaw: 0, moveX: 0, moveZ: 0 };

describe('room water taxis', () => {
  it('rejects every ineligible Use and leaves the press available to other handlers', () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const id = room.addPlayer().id;
    const p = room.state(id)!;
    expect(room.ferries.use(id)).toBe(false); // A forged request at the ordinary spawn.
    onSpot(id, isla.boarding[0]);
    const standing = { ...p };
    for (const change of [{ x: p.x + 2.5 }, { y: 3 }, { vehicle: 5 }, { mode: MoveMode.Swim }, { ride: 1 }, { pilot: 2 }, { health: 0 }, { down: true }]) {
      Object.assign(p, change);
      expect(room.ferries.use(id), JSON.stringify(change)).toBe(false);
      Object.assign(p, { mode: 0, ride: 0, pilot: 0, down: false, ...standing });
    }
    vi.spyOn(room.fishMarket, 'bag').mockReturnValueOnce([{ kind: FishKind.Marlin, lengthCm: 300, trophy: false, bounty: false }]);
    expect(room.ferries.use(id)).toBe(false);
    vi.spyOn(room.smuggling, 'carried').mockReturnValueOnce(1);
    expect(room.ferries.use(id)).toBe(false);
    vi.spyOn(room.dogs, 'carrying').mockReturnValueOnce(1);
    expect(room.ferries.use(id)).toBe(false);
    vi.spyOn(room.casino, 'isInside').mockReturnValueOnce(true);
    expect(room.ferries.use(id)).toBe(false);
    Object.assign(room.police.sessions.get(id)!, { enabled: true, heat: 1 });
    const next = vi.spyOn(room.towers, 'use');
    room.receiveInputs(id, [use]);
    room.step();
    expect(next).toHaveBeenCalledWith(id);
    expect(room.ferries.active).toBe(false);
    expect(room.miami.active).toBe(false);
  });

  it('respects the input lock before consuming a booking', () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const id = rider();
    vi.spyOn(room.combat, 'stomping').mockReturnValue(true);
    room.receiveInputs(id, [use]);
    room.step();
    expect(room.ferries.active).toBe(false);
  });

  it('accepts the edge of the circle, ignores a queued backlog through T+24 and starts the 60s cooldown on arrival', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const id = rider();
    const p = room.state(id)!;
    p.x += 2;
    room.sim.physics.placeCharacter(id, p.x, p.y, p.z);
    const from = { x: p.x, z: p.z, yaw: p.yaw };
    const move = { ...use, buttons: 0, moveZ: 1, yaw: 1 };
    const fill = vi.spyOn(room.sim.physics, 'fillZone');
    const wake = vi.spyOn(room.miami, 'wakeFor');
    const place = room.sim.physics.placeCharacter.bind(room.sim.physics);
    let built = 0;
    vi.spyOn(room.sim.physics, 'placeCharacter').mockImplementation((player, x, y, z) => {
      if (Math.hypot(x - marina.arrival.x, z - marina.arrival.z) <= 3) {
        expect(room.miami.active).toBe(true);
        built = room.sim.physics.zoneBuilt('miami');
      }
      place(player, x, y, z);
    });
    room.receiveInputs(id, [use, { ...move, seq: 2 }, { ...move, seq: 3 }]);
    room.step();
    const start = room.tick;
    const send = vi.fn();
    room.ferries.flush(send);
    room.ferries.flush(send);
    expect(send).toHaveBeenCalledExactlyOnceWith(id, { type: MessageType.FerryTrip, from: 0, to: 2, arriveTick: start + 24 });
    await room.miami.ready();
    for (let i = 1; i < FERRY_FADE_TICKS; i++) {
      room.receiveInputs(id, [{ ...move, seq: i + 3 }]);
      room.step();
      expect(p).toMatchObject(from);
    }
    expect(room.players.get(id)!.ack).toBe(26);
    expect(room.miami.active).toBe(true); // Prefilled under the usual caps during the fade.
    room.step();
    expect(room.tick - start).toBe(24);
    expect(wake).toHaveBeenCalledWith(marina.arrival.x, marina.arrival.z, true);
    expect(fill.mock.calls.every((args) => Number.isFinite(args[5]))).toBe(true);
    expect(built).toBeGreaterThan(0);
    expectOnDeck(id, marina);
    onSpot(id, marina.boarding[0]);
    expect(room.ferries.use(id)).toBe(false);
    room.tick += FERRY_COOLDOWN_S * TICK_HZ - 1;
    expect(room.ferries.use(id)).toBe(false);
    room.tick++;
    expect(room.ferries.use(id)).toBe(true);
  });

  it('serves all eight routes at the promised tick and leaves every rider standing on their deck', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    await room.miami.ready();
    for (const dock of FERRY_DOCKS) for (const spot of dock.boarding) {
      const id = rider(spot);
      room.receiveInputs(id, [use]);
      room.step();
      expect(room.ferries.riding(id)).toBe(true);
      step(24);
      const dest = FERRY_DOCKS.find((d) => d.id === spot.to)!;
      expectOnDeck(id, dest);
      step(5 * TICK_HZ);
      expectOnDeck(id, dest);
      room.removePlayer(id);
    }
  }, 30_000);

  it('separates same-tick riders including repeated id slots and wakes their destination just once', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const ids = Array.from({ length: 9 }, () => rider());
    const wake = vi.spyOn(room.miami, 'wakeFor');
    for (const id of ids) expect(room.ferries.use(id)).toBe(true);
    await room.miami.ready();
    step(24);
    expect(wake).toHaveBeenCalledTimes(1);
    for (const id of ids) {
      expectOnDeck(id, marina);
      const p = room.state(id)!;
      for (const other of ids.filter((i) => i < id)) {
        const q = room.state(other)!;
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('keeps the place link clear when someone is waiting on the arrival point', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const id = rider();
    const observer = room.addPlayer().id;
    room.sim.setPlayer(observer, { ...room.state(observer)!, ...marina.arrival, y: 0 });
    await room.miami.ready();
    expect(room.ferries.use(id)).toBe(true);
    step(24);
    expectOnDeck(id, marina);
    const p = room.state(id)!;
    expect(Math.hypot(p.x - marina.arrival.x, p.z - marina.arrival.z)).toBeGreaterThanOrEqual(1);
  });

  it('cancels death or displacement without a move or cooldown', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const dead = rider(), away = rider();
    for (const id of [dead, away]) expect(room.ferries.use(id)).toBe(true);
    await room.miami.ready();
    step(10);
    const p = room.state(dead)!;
    p.health = 0;
    room.state(away)!.x += 6;
    step(14);
    expect(room.ferries.active).toBe(false);
    expect(p.x).toBeCloseTo(isla.boarding[0].x);
    expect(room.state(away)!.x).toBeCloseTo(isla.boarding[0].x + 6);
    p.health = 100;
    onSpot(away, isla.boarding[0]);
    for (const id of [dead, away]) expect(room.ferries.use(id)).toBe(true);
  });

  it('keeps the rider on the original dock across a resume when cold data misses the arrival tick', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const id = rider();
    expect(room.ferries.use(id)).toBe(true);
    // Synchronous stepping keeps the dynamic imports pending until after the booked tick.
    step(FERRY_FADE_TICKS / 2);
    room.resetConnection(id);
    step(FERRY_FADE_TICKS / 2);
    expect(room.miami.active).toBe(true);
    expect(room.ferries.riding(id)).toBe(true);
    expect(room.state(id)!.x).toBeCloseTo(isla.boarding[0].x);
    await room.miami.ready();
    // The prefill missed the fade. Respect the zone's per-tick limits while building
    // the landing, with no intermediate position between the two decks.
    for (let remaining = FERRY_FADE_TICKS; remaining > 0 && room.ferries.riding(id); remaining--) {
      expect(room.state(id)!.x).toBeCloseTo(isla.boarding[0].x);
      step(1);
    }
    expect(room.ferries.riding(id)).toBe(false);
    expect(room.sim.physics.zoneBuilt('miami')).toBeGreaterThan(0);
    expectOnDeck(id, marina);
  });

  it('keeps a pending trip on resume, resends it to the new socket and frees the room state on leaving', async () => {
    room = new Room(CITY_WITH_BASE, quiet);
    const id = rider();
    expect(room.ferries.use(id)).toBe(true);
    await room.miami.ready();
    const send = vi.fn();
    room.ferries.flush(send);
    step(12);
    room.resetConnection(id);
    room.ferries.flush(send);
    expect(send.mock.calls).toHaveLength(2);
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
    step(12);
    expectOnDeck(id, marina);
    const leaving = rider();
    expect(room.ferries.use(leaving)).toBe(true);
    room.removePlayer(leaving);
    expect(room.ferries.active).toBe(false);
  });
});
