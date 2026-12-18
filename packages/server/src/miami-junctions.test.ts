import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LeafPhase, TICK_HZ, type BridgeState } from '@game/shared';
import { RoadGraph, RoadNetwork, type ControlKind } from '@game/shared/miami-roads';
import { approach, permittedAdvance, precedes } from './miami-junctions';

const file = (ext: string) => readFileSync(new URL('../../../assets/miami/road-graph.' + ext, import.meta.url));
const graph = new RoadGraph(file('bin'), JSON.parse(file('json').toString()).meta.lengths);
const roads = new RoadNetwork(graph, [], null);
const table = roads.junctionControl;
function lane(kind: ControlKind) {
  const id = graph.data.rules.findIndex((_, i) => table.kind(i) === kind && graph.lane(i).public && graph.lane(i).length > 28);
  expect(id).toBeGreaterThanOrEqual(0);
  return id;
}

describe('Miami approach simulation #1500', () => {
  it('stops a three-car queue on amber, holds on red and moves the queue on green', () => {
    const id = lane('signal');
    let tick = 0;
    while (tick < 900 && table.light(id, tick) !== 'amber') tick++;
    const cars = [0, 1, 2].map((i) => ({ ...approach(roads, id), front: 10 - i * 7 }));
    const line = cars[0]!.line;
    for (let t = 0; t < 600; t++, tick++) {
      const light = table.light(id, tick);
      for (const [i, car] of cars.entries()) {
        if (i) car.gap = cars[i - 1]!.front - 4.6 - car.front;
        car.front += permittedAdvance(car, tick, 10 / TICK_HZ, []);
        if (i && cars[i - 1]!.front - car.front < 6.09) throw Error('Queue overlap');
        if (light !== 'green' && car.front > line) throw Error('Crossed before green');
      }
      if (t === 14 * TICK_HZ) expect(cars[0]!.front).toBeCloseTo(line);
    }
    expect(cars[2]!.front).toBeGreaterThan(line);
  });
  it('yields on green left turns, and at a service exit without a mandatory wait', () => {
    for (const kind of ['signal', 'yield'] as const) {
      const car = approach(roads, lane(kind));
      car.front = car.line;
      let tick = 0;
      while (kind === 'signal' && tick < 900 && table.light(car.lane, tick) !== 'green') tick++;
      car.left = car.oncoming = kind === 'signal';
      car.conflicting = kind === 'yield';
      expect(permittedAdvance(car, tick, 1, [])).toBe(0);
      car.conflicting = car.oncoming = false;
      expect(permittedAdvance(car, tick, 1, [])).toBe(1);
    }
  });
  it.each(['stop', 'allWayStop'] as const)('counts a full second at the %s line only, then waits for clearance', (kind) => {
    const car = approach(roads, lane(kind));
    car.front = car.line - 4;
    car.gap = 1.5;
    for (let t = 0; t < 60; t++) car.front += permittedAdvance(car, t, 1, []);
    expect(car.stoppedAt).toBe(-1);
    car.gap = Infinity;
    car.front += permittedAdvance(car, 60, 6, []);
    expect(car.front).toBe(car.line);
    for (let t = 61; t < 61 + TICK_HZ; t++) expect(permittedAdvance(car, t, 1, [])).toBe(0);
    const other = { ...car };
    car.conflicting = precedes(other, 1, car, 2);
    expect(permittedAdvance(car, 91, 1, [])).toBe(0);
    car.conflicting = precedes(other, 2, car, 1);
    expect(permittedAdvance(car, 92, 1, [])).toBe(1);
  });
  it('respects every approach through warning, raising, open, lowering and clearing, then releases on Closed', () => {
    const states: BridgeState[] = Array.from({ length: 5 }, () => ({ phase: LeafPhase.Closed, since: 0 }));
    const islands = new Map<number, BridgeState>();
    for (const gate of table.gates.values()) {
      const state = states[4]!;
      if (gate.bridge !== 870759) islands.set(gate.bridge, state);
      const car = approach(roads, gate.lane);
      car.front = gate.line - 7;
      for (const phase of [LeafPhase.Warning, LeafPhase.Raising, LeafPhase.Open, LeafPhase.Lowering, LeafPhase.Clearing]) {
        state.phase = phase;
        for (let t = 0; t < 60; t++) car.front += permittedAdvance(car, t, 0.4, states, islands);
        expect(car.front).toBeCloseTo(gate.line);
        expect(car.front).toBeLessThanOrEqual(gate.line);
        expect(permittedAdvance({ ...car, front: gate.line + 0.1 }, 60, 0.4, states, islands)).toBe(0.4);
      }
      state.phase = LeafPhase.Closed;
      expect(permittedAdvance(car, 61, 0.4, states, islands)).toBe(0.4);
    }
    expect(table.gates.size).toBe(9);
  });
});
