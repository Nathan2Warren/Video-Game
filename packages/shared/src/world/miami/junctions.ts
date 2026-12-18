/** #1500. One read-only view per RoadNetwork, backed by the lazy Miami roads slab.
 * The lane id is the incoming lane. Interior median links never acquire a second stop. */
import { gatesDown, type BridgeState } from '../../bridge';
import { TICK_HZ } from '../../constants';
import { junctionOffset, signalLight, type SignalLight } from '../lanes';
import type { RoadGraph } from './road-network';

export const CONTROLS = ['none', 'yield', 'stop', 'allWayStop', 'signal'] as const;
export type ControlKind = (typeof CONTROLS)[number];
export type SignalGroup = 0 | 1;

// West to east in the OSM carriageway's station order. Leaf half lengths are
// estimates from the OSM bridge way sections, pending the #1485 operating profiles.
export const VENETIAN_SPANS = [
  { id: 874459, leaf: 16 },
  { id: 874460 },
  { id: 874461 },
  { id: 874463 },
  { id: 874465 },
  { id: 874466 },
  { id: 874471 },
  { id: 874472 },
  { id: 874473 },
  { id: 874474, leaf: 14 },
  { id: 874477 },
  { id: 874481 },
] satisfies { id: number; leaf?: number }[];

export function controlOffset(id: string): number {
  let seed = 0;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed, 31) + id.charCodeAt(i);
  return Math.floor(junctionOffset(seed) * TICK_HZ);
}

export function junctionLight(offset: number, group: SignalGroup, tick: number): SignalLight {
  return signalLight(group, (tick + offset) / TICK_HZ);
}

export interface Gate {
  lane: number;
  /** Front bumper station along the lane, in metres. */
  line: number;
  bridge: number;
}

export class JunctionControl {
  readonly gates = new Map<number, Gate>();
  constructor(private readonly graph: RoadGraph) {
    const { gates } = graph.data;
    for (let i = 0; i < gates.length; i += 3) {
      const lane = gates[i]!;
      this.gates.set(lane, { lane, line: gates[i + 1]!, bridge: gates[i + 2]! });
    }
  }

  /** For #1441 and walkers. Groups hold incoming lane indices. Offsets are ticks. */
  at(junction: number) {
    const { controls, arms } = this.graph.data;
    const k = junction * 5;
    return {
      junction,
      kind: CONTROLS[controls[k]!]!,
      offset: controls[k + 1]!,
      groups: [arms.subarray(controls[k + 2], controls[k + 3]), arms.subarray(controls[k + 3], controls[k + 4])] as const,
    };
  }

  /** Each signed rule stores ±(1 + control kind), negative for group 1. Zero is off junction. */
  kind(lane: number): ControlKind {
    return CONTROLS[Math.abs(this.graph.data.rules[lane]!) - 1] ?? 'none';
  }
  group(lane: number): SignalGroup {
    return this.graph.data.rules[lane]! < 0 ? 1 : 0;
  }
  light(lane: number, tick: number): SignalLight | undefined {
    if (this.kind(lane) !== 'signal') return undefined;
    const junction = this.graph.laneJunction(lane);
    return junctionLight(this.graph.data.controls[junction * 5 + 1]!, this.group(lane), tick);
  }

  /** #1229 occupies slot 4. #1485 supplies the two optional Venetian states by NBI id. */
  gateLine(lane: number, bridges: readonly BridgeState[], venetian?: ReadonlyMap<number, BridgeState>): number {
    const gate = this.gates.get(lane);
    if (!gate) return Infinity;
    const state = gate.bridge === 870759 ? bridges[4] : venetian?.get(gate.bridge);
    return state && gatesDown(state) ? gate.line : Infinity;
  }
}
