import { beforeAll, expect, it } from 'vitest';
import { TICK_DT, TICK_HZ } from '../constants';
import { MoveMode } from '../movement';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { coastWalls } from '../water';
import { FERRY_DOCKS, ferryBooth, ferryGangway } from './ferries';
import { CITY_WITH_BASE } from './military';
import { decodeBlockout } from './miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from './miami/blockout-data';
import { BlockoutColliders } from './miami/blockout-physics';
import { COAST_PIECES } from './miami/coast-data';
import { provideMiamiCoast } from './miami/coast-provide';
import { decodeCrossings, miamiCrossings, zoneCrossings } from './miami/crossings-code';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './miami/crossings-data';
import { withMiamiGround } from './miami/ground';
import { shippedGround } from './miami/shipped-ground.fixture';
import { shippedHeroParts } from './miami/hero-solids';
import { DOWNTOWN_MIAMI } from './miami/lands';

beforeAll(async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
});

it.each([false, true])('walks from shore onto each boarding platform and back without climbing or swimming (terrain %s)', (terrain) => {
  const field = terrain ? shippedGround((import.meta as unknown as { dirname: string }).dirname + '/../../../../assets/miami/ground') : null;
  const sim = new Simulation(field ? withMiamiGround(CITY_WITH_BASE, field) : CITY_WITH_BASE);
  try {
    const buildings = new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA), shippedHeroParts(), field);
    sim.physics.openZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
    for (const dock of FERRY_DOCKS) {
      if (dock.zone) {
        sim.physics.fillZone(dock.zone, [dock.arrival], Infinity, 0, 80);
        buildings.build(sim.physics, [dock.arrival], Infinity, 0, 80);
      }
      const booth = ferryBooth(dock);
      expect(sim.physics.standingAt(booth.x, booth.z).feet, dock.name).toBeCloseTo(booth.height, 2);
      const [walk, head] = dock.deck;
      const gangway = ferryGangway(walk);
      expect(gangway).toHaveLength(dock.zone ? 2 : 0);
      if (dock.zone) {
        // Midway down the outer panel, beyond the land. The tilted box carries the walker.
        const { x, z } = gangway[1]!;
        expect(sim.physics.standingAt(x, z).feet, dock.name).toBeCloseTo(0.25, 2);
      }
      const platform = (head.west + head.east) / 2;
      const out = Math.sign(platform - dock.arrival.x);
      const tie = out > 0 ? walk.west : walk.east;
      const inland = tie - out * 3;
      const { z } = dock.arrival;
      const { feet, clear } = sim.physics.standingAt(inland, z);
      expect(clear, dock.name).toBe(true);
      if (terrain && dock.zone) expect(feet, dock.name).toBeGreaterThan(0);
      else expect(feet, dock.name).toBeCloseTo(0, 1);
      sim.setPlayer(1, { x: inland, y: feet!, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      let seq = 0;
      for (const end of [platform, inland]) {
        const dir = end === platform ? out : -out;
        let p = sim.players.get(1)!;
        const limit = seq + 15 * TICK_HZ;
        while (seq < limit && (end - p.x) * dir > 0) {
          sim.applyInput(1, { seq: ++seq, moveX: dir, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
          p = sim.players.get(1)!;
          expect(p.mode ?? MoveMode.Walk, dock.name).toBe(MoveMode.Walk);
          const along = (p.x - tie) * out;
          if (!dock.zone || along >= 8 || (!terrain && along <= 0)) expect(Math.abs(p.y), dock.name).toBeLessThan(0.1);
          else if (along >= 3.5) expect(p.y, dock.name).toBeCloseTo((8 - along) / 11, 1);
        }
        expect(p.x, dock.name).toBeCloseTo(end, 0);
        expect(p.z, dock.name).toBeCloseTo(z, 0);
        if (end === platform) {
          // Continuing straight into the ticket window should stop at its near face.
          for (let i = 0; i < TICK_HZ; i++) sim.applyInput(1, { seq: ++seq, moveX: out, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
          const gap = out * (booth.x - sim.players.get(1)!.x) - booth.width / 2;
          expect(gap, dock.name).toBeGreaterThan(0);
          expect(gap, dock.name).toBeLessThan(0.5);
        }
      }
    }
    sim.physics.freeZone('miami');
    for (const dock of FERRY_DOCKS.filter((d) => d.zone)) {
      for (const { x, z } of [ferryBooth(dock), ...ferryGangway(dock.deck[0])]) {
        expect(sim.physics.standingAt(x, z).feet ?? -99, dock.name).toBeLessThan(0);
      }
    }
  } finally {
    sim.dispose();
  }
});

it('preserves the long Downtown seawall on both sides of the Bayside opening', () => {
  const [walk] = FERRY_DOCKS.find((d) => d.id === 'bayside')!.deck;
  const ring = DOWNTOWN_MIAMI.outline!;
  const walls = coastWalls(CITY_WITH_BASE.lands, DOWNTOWN_MIAMI);
  const gap = ring.findIndex(([x, z], i) => {
    const [, prevZ] = ring[(i + ring.length - 1) % ring.length]!;
    return x >= walk.west && x <= walk.east && Math.min(z, prevZ) === walk.north && Math.max(z, prevZ) === walk.south;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(walls[gap]).toBe(0);
  expect(walls[(gap + ring.length - 1) % ring.length]).toBeGreaterThan(0);
  expect(walls[(gap + 1) % ring.length]).toBeGreaterThan(0);
});
