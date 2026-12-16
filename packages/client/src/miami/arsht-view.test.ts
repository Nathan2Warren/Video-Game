import { describe, expect, it } from 'vitest';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { arshtParts, CARNIVAL_AXIS, KNIGHT, ZIFF } from '@game/shared/miami-arsht';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import type { MassingSink } from './freedom-tower';
import { arshtView } from './arsht-view';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

describe('Arsht Center (#1478)', () => {
  it('draws every collider roof at its exact height and footprint, including all stair treads', () => {
    let triangles = 0;
    for (const id of [ZIFF, KNIGHT]) {
      const b = d.ids.indexOf(id);
      const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
      const base = 2.25;
      const details = arshtView(out, d, b, base, uniform(0), null);
      expect(details).toHaveLength(1);
      const detail = details[0]!;
      const { geometry } = detail;
      triangles += (out.idx.length + geometry.index!.count) / 3;
      const glow = geometry.getAttribute('glow');
      expect(glow.count).toBe(geometry.getAttribute('position').count);
      expect(glow.array.some((x) => x > 1)).toBe(true);
      expect(out.pos.every(Number.isFinite)).toBe(true);
      expect(out.pos.length).toBe(out.nrm.length);
      const roofs = new Set<string>();
      let highest = -Infinity;
      for (let v = 0; v < out.pos.length; v += 3) {
        if (out.nrm[v + 1] !== 1) continue;
        highest = Math.max(highest, out.pos[v + 1]! - base);
        roofs.add([out.pos[v], out.pos[v + 1], out.pos[v + 2]].join(','));
      }
      expect(Math.abs(highest - (id === ZIFF ? 44.73 : 39.61))).toBeLessThan(0.1);
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        for (const [x, z] of prismRings(d, p)[0]!) {
          expect(roofs.has([x, base + d.prismTop[p]!, z].join(',')), id + ' prism ' + p).toBe(true);
        }
      }
      geometry.dispose();
      detail.material.dispose();
    }
    expect(triangles).toBeLessThan(12000);
  });

  it('retains the stepped Sears octagon and follows the Carnival span, with two complete approachable flights', () => {
    const parts = arshtParts(ZIFF);
    const tower = parts.filter((p) => p.role === 'sears');
    expect(tower.map((p) => p.ring.length)).toEqual([8, 8]);
    expect(tower[1]!.top).toBe(22.2);
    const decks = parts.filter((p) => p.role === 'deck');
    expect(decks).toHaveLength(5);
    expect(decks[2]!.bottom).toBe(6.3);
    const length = CARNIVAL_AXIS.slice(1).reduce((n, [x, z], i) => n + Math.hypot(x - CARNIVAL_AXIS[i]![0], z - CARNIVAL_AXIS[i]![1]), 0);
    expect(length).toBeCloseTo(43.44, 1);
    const treads = parts.filter((p) => p.role === 'tread');
    expect(treads).toHaveLength(66);
    for (const flight of [treads.slice(0, 33), treads.slice(33)]) {
      let height = 6.8;
      for (const tread of flight) {
        expect(height - tread.top).toBeCloseTo(0.2);
        height = tread.top;
      }
    }
  });

  it('reproduces each designed prism on the decimetre lattice in both halls', () => {
    for (const id of [ZIFF, KNIGHT]) {
      const b = d.ids.indexOf(id);
      const extras = arshtParts(id);
      const first = d.buildingPrism[b]! + (id === ZIFF ? 1 : 2);
      expect(d.buildingPrism[b + 1]).toBe(first + extras.length);
      extras.forEach(({ bottom, top, ring }, index) => {
        const p = first + index, actual = prismRings(d, p)[0]!;
        expect(Math.abs(d.prismTop[p]! - top)).toBeLessThanOrEqual(0.051);
        expect(Math.abs(d.prismBottom[p]! - bottom)).toBeLessThanOrEqual(0.051);
        expect(actual.length).toBe(ring.length);
        ring.forEach(([x, z], i) => {
          const w = miamiToWorld(x, z);
          expect(Math.hypot(actual[i]![0] - w.x, actual[i]![1] - w.z)).toBeLessThan(0.08);
        });
      });
    }
  });
});
