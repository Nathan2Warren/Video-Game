import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { edgeFrames, offsetRing, type TowerEntry } from '@game/shared/miami-towers';
import { CityGlass, crestProfile } from './paramoon';
import { ShaftBuilder, ShaftDetailBuilder, shaftPrisms, ShaftStyle } from './shaft-kit';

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
  it('steps the two balcony shoulders below a sloped glass crest on Paramoon', () => {
    const { b, shaft, part, plain, points, triangles } = build('paramount-worldcenter');
    expect(part.runs.get(b)).toEqual([0, part.index.length]);
    expect(part.index.slice(0, plain.index.length)).toEqual(plain.index);
    expect(triangles).toBeLessThan(4000);
    expect(part.normal.every(Number.isFinite)).toBe(true);
    expect(points.every(({ x, y, z }) => Number.isFinite(x + z) && y >= shaft.fromM - 0.001)).toBe(true);
    const peak = Math.max(...points.map((p) => p.y));
    expect(peak).toBeCloseTo(213.06, 2);
    const markers = new Set<number>();
    const panels = [];
    for (let i = plain.position.length / 3; i < part.position.length / 3; i++) {
      if (part.look[4 * i] === ShaftStyle.LitTrim && part.color[3 * i]! > 1.5 && part.color[3 * i + 1]! < 0.05) {
        expect(part.position[3 * i + 1]! - base).toBeGreaterThan(210);
        markers.add(Math.sign(part.normal[3 * i]!));
      }
      if (part.look[4 * i] !== ShaftStyle.Curtain) continue;
      if (part.look2[4 * i + 2] === CityGlass.Silver) continue;
      expect(part.look2[4 * i + 2]).toBe(CityGlass.Cobalt);
      panels.push({ z: part.position[3 * i + 2]!, y: part.position[3 * i + 1]! - base });
    }
    expect(markers).toEqual(new Set([-1, 1]));
    const south = Math.max(...panels.map((p) => p.z));
    expect(Math.max(...panels.filter((p) => p.z > south - 1).map((p) => p.y))).toBeLessThan(193);
    expect(panels.some((p) => p.y > 212 && p.z < south - 60)).toBe(true);
    const wings = shaftPrisms(data, b, shaft).slice(3, 5);
    expect(wings.map((p) => Math.round(p.top))).toEqual([170, 187]);
    for (const p of wings) {
      expect(p.faces).toContain('F');
      expect(p.coatings).toContain(CityGlass.Cobalt);
      expect(p.faces.split('').some((f, i) => f === 'P' && p.coatings?.[i] === CityGlass.Silver)).toBe(true);
    }
  });

  it('keeps the glass fronts on the original projection and sets the doors 11 ft behind them', () => {
    const { b, shaft, entry, part } = build('paramount-worldcenter');
    const depth = 11 * 0.3048;
    for (const p of shaftPrisms(data, b, shaft).slice(3, 5)) {
      const walls = edgeFrames(p.rings[0]!);
      const rim = edgeFrames(p.terraceRim!);
      const returns = walls.filter((_, i) => p.faces[i] === 'S');
      expect(returns.length).toBeGreaterThan(0);
      for (const w of returns) expect(w.len + shaft.depthM).toBeCloseTo(depth, 4);
      for (const [i, w] of walls.entries()) {
        if (p.faces[i] !== 'F') continue;
        const x = w.ax + w.nx * (depth - shaft.depthM), z = w.az + w.nz * (depth - shaft.depthM);
        expect(rim.some((r) => w.nx * r.nx + w.nz * r.nz > 0.9999 &&
          Math.abs((x - r.ax) * r.nx + (z - r.az) * r.nz) < 0.001)).toBe(true);
      }
    }
    const doors = part.look2.filter((v, i) => i % 4 === 1 && v > 0 && part.look[i - 1] === ShaftStyle.Ribbon);
    expect(new Set(doors)).toEqual(new Set([Math.fround(depth)]));
    const detail = new ShaftDetailBuilder();
    expect(detail.add(data, b, entry, base).slabDepthM).toBeCloseTo(depth, 4);
    const rails = detail.finish()!.uv;
    const packed = rails.filter((v, i) => i % 4 === 3 && v > 0 && rails[i - 3]! >= 4);
    expect(new Set(packed.map((v) => v % 4096))).toEqual(new Set([3353]));
  });

  it('rounds the crest between survey corners without changing the three roof returns', () => {
    const { b, shaft, part, plain } = build('paramount-worldcenter');
    const prism = (index: number) => data.buildingPrism[b]! + shaft.prisms[index]![0];
    const outer = offsetRing(prismRings(data, prism(5))[0]!, 0.24);
    const { height, tips } = crestProfile(outer);
    const samples = new Set<number>();
    const walls = edgeFrames(outer);
    let rounded = 0;
    for (let i = plain.position.length / 3; i < part.position.length / 3; i++) {
      if (part.look2[4 * i + 2] !== CityGlass.Cobalt || i % 4 < 2) continue;
      const z = part.position[3 * i + 2]!;
      expect(part.position[3 * i + 1]! - base + 0.14).toBeCloseTo(height(z), 2);
      samples.add(z);
      const x = part.position[3 * i]!;
      if (walls.every((w) => Math.abs((x - w.ax) * w.nx + (z - w.az) * w.nz) > 0.025)) rounded++;
    }
    expect(samples.size).toBeGreaterThan(outer.length * 2);
    expect(rounded).toBeGreaterThan(outer.length);
    const z = outer.map((p) => p[1]), north = Math.min(...z), south = Math.max(...z);
    const middle = height((north + south) / 2);
    // Part of the high roof remains visible from the east, while the
    // screen still hides the lower roof at mid-span.
    expect(middle).toBeLessThan(data.prismTop[prism(2)]!);
    expect(middle).toBeGreaterThan(data.prismTop[prism(0)]!);
    const tip = Math.min(...tips.map((p) => p[1]));
    expect(height(tip)).toBeCloseTo(213.06, 4);
    expect(height(tip) - height(tip + 2)).toBeGreaterThan(0.65);
    expect(height(south)).toBeCloseTo(191.36, 3);
    const returns = shaftPrisms(data, b, shaft).slice(0, 3);
    expect(returns.map((p) => p.top)).toEqual(returns.map((_, i) => data.prismTop[prism(i)]));
  });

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
