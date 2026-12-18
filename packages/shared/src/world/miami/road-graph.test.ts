import { describe, expect, it } from 'vitest';
import { buildMiamiRoadGraph, type RoadInputs, type StreetTags, type Streets } from './road-graph';

const input: RoadInputs = { links: { ranges: [] }, islands: { items: [] }, crossings: { drivable: { crossings: [] }, crossings: [] } };
const tags: StreetTags = { ways: {}, nodes: [], restrictions: [], prohibited: {}, widths: {}, denied: {}, clips: {} };
const meta = { classDefaultsM: { residential: { oneWay: 4.5, twoWay: 7 } } };
const street = { class: 'residential', osm: 'w1', id: 'first' };
describe('road source ranges and turn rules', () => {
  it('keeps two clipped parts of one source apart, with original fractions on both sides of the gap', () => {
    const s: Streets = {
      meta,
      connectors: ['A', 'B', 'C', 'D'],
      items: [
        {
          ...street,
          id: 'first#0',
          clipped: true,
          points: [
            [0, 0],
            [20, 0],
          ],
          connectors: [
            [0, 0],
            [1, 0.1],
            [2, 0.9],
            [3, 1],
          ],
        },
        {
          ...street,
          id: 'first#1',
          clipped: true,
          points: [
            [80, 0],
            [100, 0],
          ],
          connectors: [
            [0, 0],
            [1, 0.1],
            [2, 0.9],
            [3, 1],
          ],
        },
      ],
    };
    const g = buildMiamiRoadGraph(
      s,
      {
        ...tags,
        clips: { 'first#0': [0, 0.2], 'first#1': [0.8, 1] },
        widths: { first: [[8, [0.1, 0.9]]] },
        denied: { first: [['backward', [0.1, 0.9]]] },
      },
      input,
    );
    expect(g.nodes.map((n) => n.id)).toEqual(['A', 'B', 'wall:first:0.2', 'wall:first:0.8', 'C', 'D']);
    expect(g.edges.map((e) => [e.widthM, e.back])).toEqual([
      [6.6, 1],
      [8, 0],
      [8, 0],
      [6.6, 1],
    ]);
    expect(g.nodes.filter((n) => n.wall).every((n) => n.edges.length === 1)).toBe(true);
    expect(g.edges.map((e) => e.length)).toEqual([10, 10, 10, 10]);
  });
  it('applies car restrictions at the actual connector even inside a grouped junction', () => {
    const s: Streets = {
      meta,
      connectors: ['A', 'B', 'C', 'D', 'E', 'F'],
      items: [
        {
          ...street,
          points: [
            [0, 0],
            [60, 0],
          ],
          connectors: [
            [0, 0],
            [1, 0.25],
            [2, 0.5],
            [3, 1],
          ],
        },
        {
          ...street,
          id: 'left',
          name: 'Divided',
          osm: 'w2',
          oneway: 'forward',
          points: [
            [15, 0],
            [15, -40],
          ],
          connectors: [
            [1, 0],
            [4, 1],
          ],
        },
        {
          ...street,
          id: 'right',
          name: 'Divided',
          osm: 'w3',
          oneway: 'forward',
          points: [
            [30, 0],
            [30, 40],
          ],
          connectors: [
            [2, 0],
            [5, 1],
          ],
        },
      ],
    };
    const g = buildMiamiRoadGraph(
      s,
      {
        ...tags,
        ways: { w1: { lanes: '3', 'lanes:forward': '1', 'lanes:backward': '1', 'parking:right': 'lane' } },
        prohibited: { first: [['forward', [['B', 'left']], 'forward']] },
        nodes: [{ id: 'n1', ways: ['w1'], x: 30, z: 0, highway: 'stop', stop: 'all' }],
        restrictions: [
          {
            id: 'r1',
            restriction: 'no_right_turn',
            members: [
              ['from', 'w1'],
              ['to', 'w3'],
              ['via', 'n1'],
            ],
            exceptModes: '',
          },
        ],
      },
      input,
    );
    expect(g.junctions).toHaveLength(1);
    expect(g.junctions[0]!.members.map((i) => g.nodes[i]!.id)).toEqual(['B', 'C']);
    expect(g.junctions[0]!.control).toBe(3);
    expect(g.edges[0]).toMatchObject({ count: 3, centre: 1, widthM: 12.3 });
    expect(g.lanes[0]!.turns).toEqual([2]);
    expect(g.lanes[2]!.turns).toEqual([4]);
  });
  it('honours raw reverse ways and holds a travel lane away from asymmetric parking', () => {
    const s: Streets = {
      meta,
      connectors: ['A', 'B'],
      items: [
        {
          ...street,
          points: [
            [0, 0],
            [40, 0],
          ],
          connectors: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
    };
    const g = buildMiamiRoadGraph(s, { ...tags, ways: { w1: { oneway: '-1', lanes: '1', 'parking:right': 'lane' } } }, input);
    expect(g.edges[0]).toMatchObject({ fwd: 0, back: 1, count: 1, widthM: 5.7 });
    expect(g.lanes[0]).toMatchObject({ start: 1, end: 0, offset: 1.2 });
  });
});
