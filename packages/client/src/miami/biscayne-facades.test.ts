import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { edgeFrames, type TowerEntry } from '@game/shared/miami-towers';
import { ShaftBuilder, ShaftStyle } from './shaft-kit';

const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const { towers } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] };
const base = 1.35;

function build(key: string) {
  const entry = towers.find((e) => e.key === key)!;
  const b = data.ids.indexOf(entry.id), first = data.buildingPrism[b]!;
  const shaft = entry.shafts![0]!;
  const shell = new ShaftBuilder(), full = new ShaftBuilder();
  // Identical blockout and record with a different owner. The extra faces belong to the ID alone.
  shell.add(data, b, { ...entry, id: 'other', of: entry.id }, base);
  const { triangles } = full.add(data, b, entry, base);
  const plain = shell.finish()!, part = full.finish()!;
  const ring = (k: number) => edgeFrames(prismRings(data, first + k)[0]!);
  const points = [];
  for (let i = plain.position.length / 3; i < part.position.length / 3; i++) {
    points.push({ x: part.position[3 * i]!, y: part.position[3 * i + 1]! - base, z: part.position[3 * i + 2]! });
  }
  return { b, entry, shaft, ring, part, plain, points, triangles };
}

describe('Museum Park elevation details', () => {
  it.each(['marina-blue', '900-biscayne-bay', 'ten-museum-park', 'marquis'])('%s stays within the owner run and surveyed height', (key) => {
    const { b, shaft, part, plain, points, triangles } = build(key);
    expect(triangles).toBeLessThan(4000);
    expect(part.runs.get(b)).toEqual([0, part.index.length]);
    expect(part.index.slice(0, plain.index.length)).toEqual(plain.index);
    expect(part.position.slice(0, plain.position.length)).toEqual(plain.position);
    expect(part.normal.every(Number.isFinite)).toBe(true);
    expect(points.length).toBeGreaterThan(0);
    expect(points.every(({ x, y, z }) => Number.isFinite(x + z) && y >= shaft.fromM - 0.001)).toBe(true);
    expect(Math.max(...points.map((p) => p.y))).toBeCloseTo(shaft.roofM, 1);
    for (let i = plain.position.length / 3; i < part.position.length / 3; i++) {
      if (part.look[4 * i] !== ShaftStyle.Solid) throw Error('New trim must leave the existing window and light channels alone');
    }
  });

  it('carries five full-height piers across both Ten Museum Park facets with paired-storey transoms', () => {
    const { shaft, points, ring } = build('ten-museum-park');
    const front = ring(1).filter((w) => w.nx > 0.98);
    expect(front).toHaveLength(2);
    const offsets = front.map((w) => points.filter((p) =>
      Math.abs((p.x - w.ax) * w.nx + (p.z - w.az) * w.nz - 1.83) < 0.003 && Math.abs(p.y - shaft.roofM) < 0.02
    ));
    // Two edges per upright. Both facets see the pier on the shared seam.
    const edges = offsets.map((row) => new Set(row.map((p) => p.z)));
    expect(edges.map((set) => set.size)).toEqual([8, 4]);
    expect(new Set(edges.flatMap((set) => [...set])).size).toBe(10);
    const w = front[0]!;
    const courses = new Set(points.filter((p) => Math.abs((p.x - w.ax) * w.nx + (p.z - w.az) * w.nz - 1.59) < 0.003)
      .map((p) => Math.round((p.y - shaft.fromM) / shaft.floorM)));
    expect([...courses].sort((a, b) => a - b)).toEqual(Array.from({ length: 19 }, (_, i) => 2 * (i + 1)));
  });

  it('turns the 900 terraces around the north end and carries the podium glass under them', () => {
    const { shaft, points, ring, entry } = build('900-biscayne-bay');
    const front = ring(0).flatMap((w, i) => w.nx > 0.7 && w.facing < 115 ? [i] : []);
    expect(front).toHaveLength(8);
    for (const i of front) expect(entry.podium.tiers[0]!.uppers![i]).toBe('g');
    for (const w of ring(1).filter((w) => w.nx > 0.7 && w.facing < 115)) {
      const rims = new Set(points.filter((p) =>
        Math.abs((p.x - w.ax) * w.nx + (p.z - w.az) * w.nz - 1.78) < 0.004 && p.y > shaft.fromM
      ).map((p) => Math.round((p.y - shaft.fromM) / shaft.floorM)));
      expect(rims.size).toBeGreaterThanOrEqual(47);
    }
  });

  it('aligns the pool-deck braces to the raised Marina terrace and trims both rooflines', () => {
    const { entry, points, shaft } = build('marina-blue');
    const deck = Math.max(...entry.podium.tiers.map((t) => t.y1));
    for (const h of [deck, deck + 2 * shaft.floorM, 164.4, 182.9]) expect(points.some((p) => Math.abs(p.y - h) < 0.01)).toBe(true);
  });

  it('projects Marquis terraces south on alternate floors, leaving the east face free', () => {
    const { points, shaft, ring } = build('marquis');
    const south = ring(1).find((w) => w.nz > 0.98 && w.len > 30)!;
    const levels = points.filter((p) => Math.abs((p.x - south.ax) * south.nx + (p.z - south.az) * south.nz - 2.95) < 0.003);
    const storeys = new Set(levels.map((p) => Math.round((p.y - shaft.fromM) / shaft.floorM)));
    expect(storeys.size).toBe(26);
    expect([...storeys].every((i) => i % 2 === 0)).toBe(true);
  });
});
