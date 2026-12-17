import { beforeAll, describe, expect, it } from 'vitest';
import { MIAMI_ZONE_LINGER, TICK_HZ, PALOMA, deckAt, gateLines, toLocal, toWorld, createVehicle, createBoat, vehicleActive, initPhysics, LEAF_OPEN, LeafPhase, MIN_CLOSED_TICKS, PHASE_TICKS, VehicleModel } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('the room\'s drawbridges', () => {
  it('open on their staggered schedule, the leaves up in the simulation, and the second some time after the first', () => {
    const room = new Room();
    const [first, second] = room.sim.bridgeStates.map((s) => s.since + PHASE_TICKS[LeafPhase.Closed]);
    expect(second! - first!).toBeGreaterThan(30 * 60);
    // Skip to just before the first opens.
    for (const s of room.sim.bridgeStates) s.since -= first! - room.tick - 2;
    for (let i = 0; i < 4; i++) room.step();
    expect(room.sim.bridgeStates[0]!.phase).toBe(LeafPhase.Warning);
    expect(room.sim.bridgeStates[1]!.phase).toBe(LeafPhase.Closed);
    for (let i = 0; i < PHASE_TICKS[LeafPhase.Warning] + PHASE_TICKS[LeafPhase.Raising] + 2; i++) room.step();
    expect(room.sim.bridgeStates[0]!.phase).toBe(LeafPhase.Open);
    expect(room.sim.physics.bridgeAngles[0]).toBe(LEAF_OPEN);
    expect(room.sim.physics.bridgeAngles[1]).toBe(0);
    room.dispose();
  }, 20_000);

  it('steps Brickell only while awake, opens for a waiting mast, holds and closes in the original slot (#1229)', async () => {
    const room = new Room(undefined, { traffic: 0, peds: 0, miamiLingerSeconds: 0 });
    const { physics, bridgeStates } = room.sim;
    const state = bridgeStates[4]!;
    const normal = PALOMA.airDraft;
    try {
      expect(bridgeStates).toHaveLength(5);
      room.step();
      expect(physics.bridges).toHaveLength(4);
      expect(physics.zoneGatesDown).toBe(false);
      expect(state).toEqual({ phase: LeafPhase.Closed, since: -1 });
      await room.prepareStart('brickell-avenue-bridge');
      const visitor = room.addPlayer(room.startAt('brickell-avenue-bridge')!);
      room.step();
      const draw = physics.bridges[4]!;
      const [x, z] = toWorld(draw, 26, 0);
      room.sim.setVehicle(createBoat(60_000, x, z, draw.survey!.yaw + Math.PI / 2));
      // All civilian hulls fit. Give this cruiser an 8 m mast for the call and hold.
      state.since = room.tick - MIN_CLOSED_TICKS + 2;
      room.step();
      expect(state.phase).toBe(LeafPhase.Closed);
      PALOMA.airDraft = 8;
      for (const phase of [LeafPhase.Warning, LeafPhase.Raising, LeafPhase.Open, LeafPhase.Lowering, LeafPhase.Clearing, LeafPhase.Closed]) {
        if (state.phase !== LeafPhase.Closed) room.tick = state.since + PHASE_TICKS[state.phase] - 1;
        room.step();
        if (phase === LeafPhase.Lowering) {
          expect(state.phase).toBe(LeafPhase.Open);
          expect(physics.bridgeAngles[4]).toBe(LEAF_OPEN);
          room.sim.removeVehicle(60_000);
          room.step();
        }
        expect(state.phase).toBe(phase);
        expect(physics.zoneGatesDown).toBe(phase !== LeafPhase.Closed);
      }
      expect(physics.bridgeAngles[4]).toBe(0);
      room.removePlayer(visitor.id);
      room.step();
      expect(physics.bridges).toHaveLength(4);
      expect(physics.zoneGatesDown).toBe(false);
      expect(bridgeStates[4]).toEqual({ phase: LeafPhase.Closed, since: -1 });
    } finally {
      PALOMA.airDraft = normal;
      room.dispose();
    }
  }, 60_000);

  it('keeps new crest arrivals on the deck through Raising, Open and Lowering (#1229)', async () => {
    const room = new Room(undefined, { traffic: 0, peds: 0 });
    try {
      const link = 'brickell-avenue-bridge';
      await room.prepareStart(link);
      const start = room.startAt(link)!;
      const players = [room.addPlayer(start).id];
      room.step();
      const draw = room.sim.physics.bridges[4]!;
      const state = room.sim.bridgeStates[4]!;
      Object.assign(state, { phase: LeafPhase.Raising, since: room.tick });
      for (const phase of [LeafPhase.Raising, LeafPhase.Open, LeafPhase.Lowering]) {
        for (let i = 0; i < PHASE_TICKS[phase]; i++) {
          if (i === PHASE_TICKS[phase] / 2) {
            expect(state.phase).toBe(phase);
            const spot = room.startAt(link)!;
            const [x, z] = toLocal(draw, spot.x, spot.z);
            expect(x).toBeGreaterThan(0);
            expect(spot.sea).toBe(false);
            expect(spot.yaw).toBe(start.yaw);
            expect(spot.y).toBeCloseTo(deckAt(draw, z, room.sim.physics.bridgeAngles[4])!.h, 1);
            players.push(room.addPlayer(spot).id);
          }
          room.step();
        }
      }
      for (let i = 0; i < PHASE_TICKS[LeafPhase.Clearing] + 2; i++) room.step();
      expect(state.phase).toBe(LeafPhase.Closed);
      for (const id of players) expect(room.sim.players.get(id)!.y).toBeCloseTo(start.y, 1);
    } finally {
      room.dispose();
    }
  }, 60_000);

  it('returns a persistent parked car and its box to road level when a raised draw sleeps (#1229)', async () => {
    const room = new Room(undefined, { traffic: 0, peds: 0, miamiLingerSeconds: 0 });
    try {
      const link = 'brickell-avenue-bridge';
      const { sim } = room;
      room.addPlayer();
      await room.prepareStart(link);
      const visitor = room.addPlayer(room.startAt(link)!);
      room.step();
      const b = sim.physics.bridges[4]!;
      const [x, z] = toWorld(b, -7, 10);
      sim.removeVehicle(1);
      sim.setVehicle({ ...createVehicle(1, x, z, b.survey!.yaw), y: b.survey!.baseY });
      const car = sim.vehicles.get(1)!;
      Object.assign(sim.bridgeStates[4]!, { phase: LeafPhase.Raising, since: room.tick });
      for (let i = 0; i <= PHASE_TICKS[LeafPhase.Raising]; i++) room.step();
      expect(car.y).toBeCloseTo(deckAt(b, 10, LEAF_OPEN)!.h, 2);
      room.removePlayer(visitor.id);
      room.step();
      expect(sim.physics.bridges).toHaveLength(4);
      expect(car.y).toBeCloseTo(b.survey!.baseY, 2);
      await room.prepareStart(link);
      room.addPlayer(room.startAt(link)!);
      for (let i = 0; i < 30; i++) room.step();
      expect(sim.vehicles.get(1)).toBe(car);
      expect(car.y).toBeCloseTo(sim.physics.carGround(x, z).y, 2);
      expect(sim.physics.raycast(x, car.y + 2, z, 0, -1, 0, 2)?.vehicle).toBe(car.id);
    } finally {
      room.dispose();
    }
  }, 60_000);

  it.each([
    { phase: LeafPhase.Raising, sleepTick: 4812, gap: true },
    { phase: LeafPhase.Open, sleepTick: 5281, gap: true },
    { phase: LeafPhase.Lowering, sleepTick: 5432, gap: true },
    { phase: LeafPhase.Lowering, sleepTick: 5455, gap: false },
    { phase: LeafPhase.Lowering, sleepTick: 5497, gap: false, settling: true },
    { phase: LeafPhase.Lowering, sleepTick: 5508, gap: false, settling: true },
  ])('keeps a parked car across the leaf tips when Miami sleeps at tick $sleepTick (#1229)', async ({ phase, sleepTick, gap, settling }) => {
    const room = new Room(undefined, { traffic: 0, peds: 0 });
    try {
      const link = 'brickell-avenue-bridge';
      const { sim } = room;
      await room.prepareStart(link);
      const visitor = room.addPlayer(room.startAt(link)!);
      room.addPlayer(); // The original city stays active while Miami sleeps.
      room.step();
      const b = sim.physics.bridges[4]!;
      const [x, z] = toWorld(b, 7, 0.1);
      sim.removeVehicle(3);
      sim.setVehicle({ ...createVehicle(3, x, z, b.survey!.yaw), y: b.survey!.baseY });
      const car = sim.vehicles.get(3)!;
      // The natural cycle starts on tick 1. Skip only the closed time before the
      // visitor leaves, keeping all 60 seconds of linger and the moving physics.
      sim.bridgeStates[4]!.since = 1 - (sleepTick - room.tick - MIAMI_ZONE_LINGER * TICK_HZ);
      room.removePlayer(visitor.id);
      for (let i = 0; i < MIAMI_ZONE_LINGER * TICK_HZ - 1; i++) room.step();
      expect(sim.bridgeStates[4]!.phase).toBe(phase);
      const middle = deckAt(b, toLocal(b, car.x, car.z)[1], sim.physics.bridgeAngles[4]);
      expect(middle === null).toBe(gap);
      if (settling) {
        // Back on the leaf. Even a little suspension motion keeps the empty car active.
        expect(car.y).toBeCloseTo(middle!.h, 2);
        expect(car.y - b.survey!.baseY).toBeLessThan(1);
        expect(car.vy).toBeUndefined();
        expect(vehicleActive(car)).toBe(true);
      } else {
        expect(car.y).toBeGreaterThan(b.survey!.baseY + (phase === LeafPhase.Open ? 6 : 2));
        expect(car.vy).toBeDefined(); // still rocking on its wheels, even as the gap closes
      }

      const [ax, az] = toWorld(b, -7, 0);
      sim.setVehicle(createVehicle(60_000, ax, az, b.survey!.yaw));
      const jumping = sim.vehicles.get(60_000)!;
      const launchY = car.y;
      Object.assign(jumping, { y: launchY, vy: 4, speed: phase === LeafPhase.Open ? 15 : 0 });
      sim.setVehicle(createBoat(60_001, ax, az, b.survey!.yaw + Math.PI / 2));
      const boat = sim.vehicles.get(60_001)!;
      const sea = boat.y;
      const [ux, uz] = toWorld(b, 0, 0);
      sim.setVehicle({ ...createVehicle(60_002, ux, uz, b.survey!.yaw), y: sea, vy: -0.4 });
      const below = sim.vehicles.get(60_002)!;
      const [mx, mz] = toWorld(b, -7, 11);
      sim.setVehicle({ ...createVehicle(60_003, mx, mz, b.survey!.yaw), y: deckAt(b, 11, sim.physics.bridgeAngles[4])!.h, speed: 6 });
      const moving = sim.vehicles.get(60_003)!;
      room.step();
      expect(room.miami.active).toBe(false);
      expect(below.y).toBeLessThan(b.survey!.baseY - 5);
      expect(moving.speed).toBeGreaterThan(5);
      expect(jumping.vy).toBeGreaterThan(0);
      expect(jumping.y).toBeGreaterThan(launchY);
      expect(boat.y).toBeCloseTo(sea, 2);
      expect(car.y).toBeCloseTo(b.survey!.baseY, 2);
      expect(car.vy).toBeUndefined();
      expect(vehicleActive(car)).toBe(false);
      sim.removeVehicle(moving.id);
      sim.removeVehicle(jumping.id);
      sim.removeVehicle(boat.id);
      sim.removeVehicle(below.id);
      // A draw in the original city must not disturb a car over an unloaded deck.
      Object.assign(sim.bridgeStates[0]!, { phase: LeafPhase.Raising, since: room.tick });
      for (let i = 0; i < 75; i++) room.step();
      expect(car.y).toBeCloseTo(b.survey!.baseY, 2);
      await room.prepareStart(link);
      room.addPlayer(room.startAt(link)!);
      for (let i = 0; i < 30; i++) room.step();
      expect(sim.vehicles.get(3)).toBe(car);
      expect(car.sinking || car.wrecked).toBeFalsy();
      expect(car.y).toBeCloseTo(sim.physics.carGround(car.x, car.z).y, 2);
      expect(sim.physics.raycast(x, car.y + 2, z, 0, -1, 0, 2)?.vehicle).toBe(car.id);
    } finally {
      room.dispose();
    }
  }, 60_000);

  it('stops player-driven tanks and cars at either gate and admits them on reopening (#1229)', async () => {
    const room = new Room(undefined, { traffic: 0, peds: 0 });
    try {
      const link = 'brickell-avenue-bridge';
      await room.prepareStart(link);
      const start = room.startAt(link)!;
      const id = room.addPlayer(start).id;
      room.step();
      const { sim } = room;
      const b = sim.physics.bridges[4]!;
      for (const side of [1, -1]) for (const model of [VehicleModel.Tank, VehicleModel.Cheetah]) {
        const [x, z] = toWorld(b, side * 7, side * 36);
        const yaw = b.survey!.yaw + (side === 1 ? 0 : Math.PI);
        const y = sim.physics.carGround(x, z).y;
        sim.setVehicle({ ...createVehicle(60_000, x, z, yaw), y, speed: 9, model, driver: id });
        const v = sim.vehicles.get(60_000)!;
        sim.setPlayer(id, { x, y, z, yaw, vx: 0, vz: 0, vehicle: v.id });
        const drive = (phase: LeafPhase, ticks: number) => {
          Object.assign(sim.bridgeStates[4]!, { phase, since: room.tick });
          for (let i = 0; i < ticks; i++) {
            room.receiveInputs(id, [{ seq: room.tick + 1, yaw, moveX: 0, moveZ: -1, buttons: 0 }]);
            room.step();
          }
          return side * toLocal(b, v.x, v.z)[1];
        };
        expect(drive(LeafPhase.Warning, 60)).toBeGreaterThan(gateLines(b).south);
        expect(drive(LeafPhase.Open, 30)).toBeGreaterThan(gateLines(b).south);
        expect(v.speed).toBe(0);
        expect(drive(LeafPhase.Closed, 100)).toBeLessThan(gateLines(b).south);
        sim.setPlayer(id, { ...start, vx: 0, vz: 0, vehicle: 0 });
        sim.removeVehicle(v.id);
      }
    } finally {
      room.dispose();
    }
  }, 60_000);

  it('opens early for the cruiser waiting at the opening', () => {
    const room = new Room();
    const b = room.sim.physics.bridges[0]!;
    room.sim.bridgeStates[0] = { phase: LeafPhase.Closed, since: room.tick - MIN_CLOSED_TICKS };
    room.sim.setVehicle(createBoat(60_000, b.x + 30, (b.openSouth + b.openNorth) / 2, Math.PI / 2, VehicleModel.Paloma));
    room.step();
    expect(room.sim.bridgeStates[0]!.phase).toBe(LeafPhase.Warning);
    room.dispose();
  });

  it('stay down in a room that holds them (BRIDGES=0, for tests that walk the causeway)', () => {
    const room = new Room(undefined, { drawbridges: false });
    for (const s of room.sim.bridgeStates) s.since -= PHASE_TICKS[LeafPhase.Closed];
    for (let i = 0; i < 30; i++) room.step();
    expect(room.sim.bridgeStates.every((s) => s.phase === LeafPhase.Closed)).toBe(true);
    expect(room.sim.physics.bridgeAngles.every((a) => a === 0)).toBe(true);
    room.dispose();
  }, 20_000);
});
