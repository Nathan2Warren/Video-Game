import { beforeAll, describe, expect, it } from 'vitest';
import { AIRBOAT_BERTHS, CITY_WITH_BASE, createBoat, createVehicle, gatesToTake, initPhysics, MessageType, RACE_COUNTDOWN_TICKS, RACE_FINISH_PAY, RACE_JOIN_RADIUS, RACE_LIMIT_TICKS, RACE_LOBBY_TICKS, RACE_OUT_TICKS, RACE_PURSE, RACE_RESET_COOLDOWN_TICKS, RACE_TRIAL_PAY, RaceActionCode, RacePhase, RACE_ROUTES, routeGates, routesIn, Simulation, TICK_DT, TICK_HZ, VehicleModel, type RaceStateMessage } from '@game/shared';
import { Races } from './races';

beforeAll(() => initPhysics());

const loop = RACE_ROUTES.find((r) => r.id === 'harbor-loop')!;
const sawgrass = RACE_ROUTES.find((r) => r.id === 'sawgrass-run')!;
const start = loop.waypoints[0]!;
const gates = routeGates(loop);

function setup() {
  const sim = new Simulation(CITY_WITH_BASE);
  const paid: { id: number; amount: number; reason: string }[] = [];
  const races = new Races(sim, { give: (id, amount, reason) => void paid.push({ id, amount, reason }) }, routesIn(CITY_WITH_BASE.lands));
  let tick = 0;
  const states = new Map<number, RaceStateMessage>();
  /** A player at the wheel of a car at (x, z). */
  function driver(id: number, x = start.x, z = start.z + id * 0.1, model?: number) {
    sim.setVehicle({ ...createVehicle(800 + id, x, z, 0), driver: id, speed: 5, ...(model ? { model } : {}) });
    sim.setPlayer(id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 800 + id });
  }
  const put = (id: number, x: number, z: number) => {
    const v = sim.vehicles.get(800 + id)!;
    v.x = x;
    v.z = z;
    const p = sim.players.get(id)!;
    p.x = x;
    p.z = z;
  };
  const step = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      tick++;
      races.step(tick);
      races.flush((id, m) => states.set(id, m));
    }
  };
  /** Moves a driver in 1.5 m steps through one gate's ring: from 4 m behind it to 4 m past it. */
  const through = (id: number, gateIndex: number) => {
    const g = gates[gateIndex % gates.length]!;
    for (let s = -4; s <= 4; s += 1.5) {
      put(id, g.x + g.nx * s, g.z + g.nz * s);
      step();
    }
  };
  const lap = (id: number, from = 0, to = gates.length) => {
    for (let i = from; i < to; i++) through(id, i);
  };
  const goRacing = () => step(RACE_LOBBY_TICKS + RACE_COUNTDOWN_TICKS + 2);
  return { sim, races, paid, states, driver, put, step, through, lap, goRacing, tick: () => tick };
}

describe('checkpoint races', () => {
  it('does not enter a player who just sat in a parked car near the start line', () => {
    const { races, driver, step, sim } = setup();
    driver(1);
    sim.vehicles.get(801)!.speed = 0;
    step(5);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Idle);
    sim.vehicles.get(801)!.speed = 6;
    step();
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Lobby);
  });

  it('opens a lobby when a car drives up to the start line, counts down, holds everyone on the line, then runs', () => {
    const { races, driver, step, sim, states } = setup();
    driver(1);
    step();
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Lobby);
    expect(states.get(1)).toMatchObject({ phase: RacePhase.Lobby, racers: 1 });
    driver(2);
    step(RACE_LOBBY_TICKS - 5);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Lobby);
    step(10);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Countdown);
    // Floored, but held.
    sim.vehicles.get(801)!.speed = 30;
    step();
    expect(sim.vehicles.get(801)!.speed).toBe(0);
    step(RACE_COUNTDOWN_TICKS);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Running);
    expect(states.get(1)).toMatchObject({ phase: RacePhase.Running, racers: 2, gate: 0, lap: 1 });
  });

  it('a late joiner keeps the lobby open for at least ten more seconds', () => {
    const { races, driver, step } = setup();
    driver(1);
    step(RACE_LOBBY_TICKS - 30);
    driver(2);
    step(40);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Lobby);
  });

  it('pays the first, second and third to finish the purse, a fourth a little, and times them from the server', () => {
    const { races, paid, driver, step, lap, goRacing, states } = setup();
    for (const id of [1, 2, 3, 4]) driver(id);
    goRacing();
    // Everyone takes every gate on both laps; 1 first, then 2, 3, 4.
    const total = gatesToTake(loop);
    for (const id of [1, 2, 3, 4]) {
      for (let l = 0; l < loop.laps; l++) lap(id);
      step(20);
      expect(races.racerOf(id)!.finish).toBeGreaterThan(0);
    }
    expect(total).toBe(gates.length * 2);
    expect(paid.map((p) => [p.id, p.amount])).toEqual([[1, RACE_PURSE[0]], [2, RACE_PURSE[1]], [3, RACE_PURSE[2]], [4, RACE_FINISH_PAY]]);
    expect(states.get(1)).toMatchObject({ phase: RacePhase.Done, cash: RACE_PURSE[0], place: 1 });
    expect(states.get(1)!.results.map((r) => r.player)).toEqual([1, 2, 3, 4]);
    expect(states.get(2)!.finish).toBeGreaterThan(states.get(1)!.finish);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Done);
  });

  it('only counts the gates in order: skipping one counts nothing past it', () => {
    const { races, driver, goRacing, through, put, step } = setup();
    driver(1);
    goRacing();
    // (Teleported through empty space between gates, so no straight jump crosses a ring on the way.)
    const far = () => {
      put(1, 500, 500);
      step();
    };
    through(1, 0);
    far();
    through(1, 2);
    far();
    through(1, 3);
    far();
    expect(races.racerOf(1)!.gate).toBe(1);
    through(1, 1);
    through(1, 2);
    expect(races.racerOf(1)!.gate).toBe(3);
  });

  it('a lone driver is a time trial: paid inside the target, nothing outside it, and not twice in a row', () => {
    const a = setup();
    a.driver(1);
    a.goRacing();
    for (let l = 0; l < loop.laps; l++) a.lap(1);
    a.step(5);
    expect(a.paid).toEqual([{ id: 1, amount: RACE_TRIAL_PAY, reason: expect.stringContaining('time trial') }]);
    // The board clears, and the same driver tries again straight away: no second payout.
    a.put(1, 500, 500);
    a.step(30 * 15);
    expect(a.races.phaseOf('harbor-loop')).toBe(RacePhase.Idle);
    a.put(1, start.x, start.z);
    a.step();
    a.goRacing();
    for (let l = 0; l < loop.laps; l++) a.lap(1);
    a.step(5);
    expect(a.paid).toHaveLength(1);
    // Too slow pays nothing: the clock runs past the target before the last gate.
    const b = setup();
    b.driver(1);
    b.goRacing();
    b.step(30 * (loop.targetSeconds + 5));
    for (let l = 0; l < loop.laps; l++) b.lap(1);
    b.step(5);
    expect(b.paid).toEqual([]);
  });

  it('only lets a vehicle of the route\'s class in', () => {
    const { races, driver, step } = setup();
    driver(1, start.x, start.z, VehicleModel.JetSki);
    step();
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Idle);
    expect(races.racerOf(1)).toBeUndefined();
  });

  it('keeps an ordinary race in progress through a brief reboarding', () => {
    const { sim, races, driver, goRacing, step, through } = setup();
    driver(1);
    goRacing();
    through(1, 0);
    sim.players.get(1)!.vehicle = 0;
    step(RACE_OUT_TICKS - 1);
    sim.players.get(1)!.vehicle = 801;
    through(1, 1);
    expect(races.racerOf(1)).toMatchObject({ gate: 2, out: 0, dnf: false });
    sim.dispose();
  });

  it('restricts Sawgrass to airboats through entry, reboarding and reset without excluding them from Bay Dash', () => {
    const { races, driver, sim, put, goRacing, step, paid, states } = setup();
    const line = sawgrass.waypoints[0]!;
    const first = routeGates(sawgrass)[0]!;
    const bay = RACE_ROUTES.find((r) => r.id === 'bay-dash')!.waypoints[0]!;
    driver(1, line.x, line.z, VehicleModel.JetSki);
    driver(2, line.x, line.z, VehicleModel.Rib);
    driver(3, bay.x, bay.z, VehicleModel.Airboat);
    step();
    expect(races.phaseOf(sawgrass.id)).toBe(RacePhase.Idle);
    expect(races.phaseOf('bay-dash')).toBe(RacePhase.Lobby);
    driver(4, line.x, line.z, VehicleModel.Airboat);
    goRacing();
    expect(states.get(4)).toMatchObject({ route: RACE_ROUTES.indexOf(sawgrass), phase: RacePhase.Running, racers: 1 });
    const boat = sim.vehicles.get(804)!;
    boat.model = VehicleModel.JetSki;
    put(4, first.x + first.nx, first.z + first.nz);
    step();
    races.action(4, RaceActionCode.Reset);
    expect(boat.z).toBeCloseTo(first.z + first.nz);
    boat.model = VehicleModel.Airboat;
    step();
    expect(races.racerOf(4)!.gate).toBe(0);
    boat.model = VehicleModel.Rib;
    step(RACE_OUT_TICKS);
    expect(races.racerOf(4)!.dnf).toBe(true);
    expect(paid).toEqual([]);
    sim.dispose();
  });

  it('can drive an airboat from the ranger berth through every Sawgrass gate within the solo target', () => {
    const { sim, races, states, paid, tick, step } = setup();
    const berth = AIRBOAT_BERTHS[0]!;
    const line = sawgrass.waypoints[0]!;
    const course = routeGates(sawgrass);
    sim.setVehicle({ ...createBoat(801, berth.x, berth.z, berth.yaw, VehicleModel.Airboat), driver: 1 });
    const v = sim.vehicles.get(801)!;
    sim.setPlayer(1, { x: v.x, y: v.y, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: v.id });
    // Include the lazy hammock colliders. Use normal helm input, hull sweeps, fuel burn and the server's gate tests.
    for (const g of course) sim.physics.buildIslesNear(g.x, g.z, 180);
    const drive = (x: number, z: number, throttle: number) => {
      const error = v.yaw - Math.atan2(v.x - x, v.z - z);
      const steer = 2.5 * Math.atan2(Math.sin(error), Math.cos(error)) - 0.5 * v.spin;
      sim.applyInput(1, { seq: tick(), moveX: Math.max(-1, Math.min(1, steer)), moveZ: -throttle, yaw: v.yaw, buttons: 0 }, TICK_DT);
      step();
    };
    expect(Math.hypot(v.x - line.x, v.z - line.z)).toBeGreaterThan(RACE_JOIN_RADIUS);
    while (tick() < 20 * TICK_HZ && races.phaseOf(sawgrass.id) === RacePhase.Idle) {
      if (v.z < -1007) drive(1774, -990, 0.45);
      else drive(line.x, line.z, 0.45);
    }
    expect(races.phaseOf(sawgrass.id)).toBe(RacePhase.Lobby);
    step(RACE_LOBBY_TICKS + RACE_COUNTDOWN_TICKS);
    // A reset also proves the starting gate faces back up the creek. Its penalty is part of the time trial.
    races.action(1, RaceActionCode.Reset);
    const racer = races.racerOf(1)!;
    expect(racer.penalty).toBeGreaterThan(0);
    for (let t = 0; t < RACE_LIMIT_TICKS && !racer.finish; t++) {
      const gate = course[racer.gate]!;
      const next = course[(racer.gate + 1) % course.length]!;
      // Lead turns a little to allow for the flat hull's sideways slide.
      const lead = Math.max(0, 26 - Math.hypot(v.x - gate.x, v.z - gate.z));
      const fraction = lead / Math.hypot(next.x - gate.x, next.z - gate.z);
      drive(gate.x + fraction * (next.x - gate.x), gate.z + fraction * (next.z - gate.z), 1);
    }
    expect(racer.gate, `stopped at ${v.x},${v.z}`).toBe(course.length);
    expect(states.get(1)).toMatchObject({ phase: RacePhase.Done, cash: RACE_TRIAL_PAY });
    expect(racer.finish * TICK_DT).toBeLessThanOrEqual(sawgrass.targetSeconds);
    expect(paid).toHaveLength(1);
    sim.dispose();
  });

  it('someone not at the wheel, or far from the line, does not join', () => {
    const { races, driver, step, sim } = setup();
    driver(1, start.x + 60, start.z);
    driver(2);
    sim.vehicles.get(802)!.driver = 0;
    step();
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Idle);
  });

  it('a racer out of their car for ten seconds is out; the others finish and are paid', () => {
    const { races, paid, driver, step, lap, goRacing, sim } = setup();
    driver(1);
    driver(2);
    goRacing();
    sim.players.get(2)!.vehicle = 0;
    step(RACE_OUT_TICKS + 5);
    expect(races.racerOf(2)!.dnf).toBe(true);
    for (let l = 0; l < loop.laps; l++) lap(1);
    step(5);
    expect(paid.map((p) => p.id)).toEqual([1]);
  });

  it('a race nobody finishes ends, and a racer who leaves the room is out', () => {
    const { races, driver, step, goRacing } = setup();
    driver(1);
    driver(2);
    goRacing();
    races.remove(2);
    expect(races.racerOf(2)!.dnf).toBe(true);
    step(30 * 60 * 5 + 5);
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Done);
  });

  it('quit leaves the lobby; reset puts the car back at the last gate with a penalty and a cooldown', () => {
    const { races, driver, step, sim, through, goRacing, put, tick, states } = setup();
    driver(1);
    step();
    races.action(1, RaceActionCode.Quit);
    expect(races.racerOf(1)).toBeUndefined();
    expect(races.phaseOf('harbor-loop')).toBe(RacePhase.Idle);
    // They get one Idle state so their overlay goes, and staying on the line does not put them straight back in.
    step();
    expect(states.get(1)).toMatchObject({ phase: RacePhase.Idle });
    expect(races.racerOf(1)).toBeUndefined();
    step(30 * 11);
    expect(races.racerOf(1)).toBeDefined();
    races.action(1, RaceActionCode.Quit);
    step(30 * 11);
    races.remove(1);
    driver(1);
    goRacing();
    through(1, 0);
    put(1, 500, 500);
    races.action(1, RaceActionCode.Reset);
    const v = sim.vehicles.get(801)!;
    expect(Math.hypot(v.x - gates[0]!.x, v.z - gates[0]!.z)).toBeLessThan(0.5);
    expect(races.racerOf(1)!.penalty).toBeGreaterThan(0);
    put(1, 500, 500);
    races.action(1, RaceActionCode.Reset);
    expect(Math.hypot(v.x - 500, v.z - 500)).toBeLessThan(0.5);
    void tick;
    void RACE_RESET_COOLDOWN_TICKS;
  });

  it('sends nothing to anyone not racing', () => {
    const { driver, step, states } = setup();
    driver(1, start.x + 200, start.z);
    step(60);
    expect(states.size).toBe(0);
    expect(MessageType.RaceState).toBe(52);
  });
});
