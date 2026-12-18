import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRng } from '@game/shared';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { HERO_DISTRICTS } from '@game/shared/miami-hero-records';
import { edgeFrames, shaftProvenance, SHAFT_MULLION_M, SHAFT_PROV_FIELDS, SHAFT_SLAB_MIN_M, TOWER_TYPE_IDS, type ShaftSkin, type TowerEntry, type TowerShaft, type TowerUseName } from '@game/shared/miami-towers';
import { activityFor, packUse, TOWER_TYPES, TowerUse, type TowerPiece } from '../skyline-towers';
import { PodiumBuilder } from './podium-kit';
import { iconSkin } from './icon-brickell';
import { DetailKind, fitPitch, packColour, RAIL_M, SHAFT_USE, ShaftBuilder, ShaftDetailBuilder, shaftPrisms, ShaftStyle, slabLevels, type ShaftDetailStats, type ShaftPrism, type ShaftSkinPart } from './shaft-kit';

/** The towers as they ship: the tower tables' source (tests may read it; game code reads the built tables by id). */
const MIAMI_TOWERS = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] }).towers;
const LANDMARKS = (JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/landmarks.json'), 'utf8')) as { items: { key: string; buildingId?: string | null; nightNotes?: string | null }[] }).items;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const index = new Map(d.ids.map((id, b) => [id, b]));

it('keeps Paramoon, its pool deck and near balconies within the Low tower budget', () => {
  const entry = MIAMI_TOWERS.find((e) => e.key === 'paramount-worldcenter')!;
  const b = index.get(entry.id)!;
  const podium = new PodiumBuilder({ coarse: true }).add(d, b, entry, 1.35);
  const stats = new ShaftBuilder().add(d, b, entry, 1.35);
  const close = new ShaftDetailBuilder({ coarse: true });
  const detail = close.add(d, b, entry, 1.35);
  expect(stats.triangles).toBeLessThan(850);
  const trim = close.finish()!;
  expect(trim.uv.some((v, i) => i % 4 === 0 && v === -DetailKind.Fin)).toBe(true);
  expect(trim.position.every(Number.isFinite)).toBe(true);
  const wings = MIAMI_TOWERS.filter((other) => other.of === entry.id);
  const surfaces = [podium, ...wings.map((w) => new PodiumBuilder({ coarse: true }).add(d, index.get(w.id)!, w, 1.35))];
  const triangles = stats.triangles + detail.triangles +
    surfaces.reduce((n, p) => n + Object.values(p.triangles).reduce((a, b) => a + b), 0);
  expect(triangles).toBeLessThan(25_000);
});

it('wraps only One Thousand Muses in solid ribs from its measured podium to the roof on all four sides', () => {
  const framed = MIAMI_TOWERS.filter((e) => e.shafts?.some((s) => s.exoskeleton));
  expect(framed.map((e) => e.key)).toEqual(['one-thousand-museum']);
  const entry = framed[0]!;
  expect(MIAMI_TOWERS.filter((e) => e.id === 'dt-r9396621')).toEqual([entry]);
  expect(entry.podium.tiers).toMatchObject([{ prism: 0, basis: 'lidar', y1: 25.7 }]);
  expect(entry.podium.canopies).toMatchObject([{ text: 'One Thousand Muses' }]);
  expect(entry.shafts).toMatchObject([{
    type: 'taper-frame', exoskeleton: 'muses', skin: 'curtain', use: 'residential',
    prisms: [[1, 25.7], [2, 25.7]], colours: { glass: '#2f475a' },
  }]);
  const shaft = entry.shafts![0]!;
  expect(shaftProvenance(shaft, 'roofM')).toBe('measured');
  expect(Math.abs(shaft.roofM - 214.12)).toBeLessThan(0.5);
  expect(Math.round(shaft.roofM / shaft.floorM)).toBe(60);
  const b = index.get(entry.id)!;
  const base = 1.35;
  const builder = new ShaftBuilder();
  const stats = builder.add(d, b, entry, base);
  const part = builder.finish()!;
  expect(stats.triangles).toBeLessThan(40_000);
  expect(part.runs.get(b)).toEqual([0, part.index.length]);
  expect(part.normal.every(Number.isFinite)).toBe(true);
  const sides = edgeFrames(prismRings(d, d.buildingPrism[b]! + 1)[0]!);
  const spans = sides.map(() => new Set<number>());
  for (let i = 0; i < part.position.length / 3; i++) {
    const y = part.position[i * 3 + 1]! - base;
    if (y > 214.62 || y < shaft.fromM - 0.01) throw new Error(`Outside tower limits at ${y} m`);
    if (part.look[4 * i] !== ShaftStyle.Solid || part.look3[4 * i + 2] !== packColour('#edebe6')) continue;
    const x = part.position[3 * i]!, z = part.position[3 * i + 2]!;
    sides.forEach(({ ax, az, nx, nz, dx, dz, len }, j) => {
      const along = (x - ax) * dx + (z - az) * dz;
      const out = (x - ax) * nx + (z - az) * nz;
      if (out > 0.5 && along > 0 && along < len) spans[j]!.add(Math.round((y - shaft.fromM) / (shaft.roofM - shaft.fromM) * 10));
    });
  }
  for (const bands of spans) expect(bands.size).toBe(11);
});

it('keeps the orange wave on the park side of 50 Biscayne, in the same cut as its tower', () => {
  const entry = MIAMI_TOWERS.find((e) => e.key === '50-biscayne')!;
  const b = index.get(entry.id)!;
  const base = 1.35;
  const plain = new ShaftBuilder(), withTrim = new ShaftBuilder();
  plain.add(d, b, { ...entry, crown: {} }, base);
  const before = plain.finish()!;
  const stats = withTrim.add(d, b, entry, base);
  const part = withTrim.finish()!;
  expect(part.runs.get(b)).toEqual([0, part.index.length]);
  expect(part.index.slice(0, before.index.length)).toEqual(before.index);
  expect(part.position.slice(0, before.position.length)).toEqual(before.position);
  expect(stats.triangles - before.index.length / 3).toBe(132);
  const roof = stats.shafts[0]!.floors.roofM;
  const heights: number[] = [];
  for (let i = before.position.length / 3; i < part.position.length / 3; i++) {
    const height = part.position[3 * i + 1]! - base;
    expect(height).toBeLessThan(168.86);
    if (part.look[i * 4] !== ShaftStyle.LitTrim) continue;
    expect(part.normal[3 * i]).toBeGreaterThan(0.99);
    const [r, g, blue] = part.color.slice(3 * i, 3 * i + 3);
    expect(r).toBe(1);
    expect(g!).toBeGreaterThan(blue!);
    heights.push(height - roof);
  }
  expect(Math.max(...heights)).toBeCloseTo(0.42);
  expect(Math.min(...heights)).toBeCloseTo(-2.17);
  expect(heights[1]).toBeCloseTo(heights.at(-1)!);
  expect(heights[1]).toBeLessThan(0);
  // Check winding of the soffit, lit face, pale lip, roof return and both end caps.
  for (let i = before.index.length; i < part.index.length; i += 3) {
    const [a, b, c] = Array.from(part.index.slice(i, i + 3), (j) => j * 3) as [number, number, number];
    const p = part.position, n = part.normal;
    const u = (j: number) => p[b + j]! - p[a + j]!;
    const v = (j: number) => p[c + j]! - p[a + j]!;
    const cross = (j: number, k: number) => u(j) * v(k) - u(k) * v(j);
    expect(cross(1, 2) * n[a]! + cross(2, 0) * n[a + 1]! + cross(0, 1) * n[a + 2]!).toBeGreaterThan(0);
  }
});

it('keeps Vizcayne’s staggered balcony runs on the surveyed shafts and the enclosures solid', () => {
  const entry = MIAMI_TOWERS.find((e) => e.id === 'dt-w1105389913')!;
  const b = index.get(entry.id)!;
  const stats = new ShaftBuilder().add(d, b, entry, 0);
  expect(stats.shafts).toHaveLength(2);
  for (const [i, { walls, floors }] of stats.shafts.entries()) {
    const shaft = entry.shafts![i]!;
    const prisms = shaftPrisms(d, b, shaft);
    const cap = prisms.filter((p) => !p.finish && /^S+$/.test(p.faces));
    expect(cap).toHaveLength(1);
    expect(cap[0]!.faces).toEqual('S'.repeat(16));
    expect(cap[0]!.from).toBeCloseTo(floors.roofM);
    expect(cap[0]!.top - cap[0]!.from).toBeCloseTo(3.2, 0);
    expect(prisms.every((p) => p.top <= cap[0]!.top)).toBe(true);
    const k = shaft.prisms.find((_, j) => shaft.faces[j] === 'FFFF')![0];
    const outline = prismRings(d, d.buildingPrism[b]! + k)[0]!;
    const sections = prisms.filter((p) => p.levels);
    expect(sections.map((p) => p.from)).toEqual([0, 17, 28, 35].map((n) => floors.fromM + n * floors.floorM));
    expect(sections.flatMap((p) => p.levels!)).toEqual(Array.from({ length: 37 }, (_, n) => floors.fromM + (n + 1) * floors.floorM));
    expect(new Set(sections.map((p) => p.faces)).size).toBe(4);
    for (const p of sections) {
      expect(p.parapetAt).toBeCloseTo(floors.roofM);
      expect(p.depths).toHaveLength(p.faces.length);
      for (const role of 'WPF') expect(p.faces).toContain(role);
      if (p !== sections.at(-1)) {
        for (const corner of outline) expect(p.rings[0]).toContainEqual(corner);
      }
    }
    // The last three levels pull away from the corners, leaving two slim,
    // six-sided screened ends above the apartments on each rotated tower.
    const upper = sections.at(-1)!;
    for (const corner of outline) expect(upper.rings[0]).not.toContainEqual(corner);
    const screens = prisms.filter((p) => p.finish && p.faces === 'SSSSSS');
    expect(screens).toHaveLength(2);
    for (const screen of screens) {
      expect(screen.from).toBeCloseTo(floors.roofM);
      expect(cap[0]!.top - screen.top).toBeCloseTo(0.08);
      expect(screen.top - upper.from).toBeGreaterThan(12);
      for (const point of screen.rings[0]!.slice(1, -1)) expect(upper.rings[0]).toContainEqual(point);
    }
    const windows = walls.filter((w) => w.style !== ShaftStyle.Solid);
    expect(windows.some((w) => w.style === ShaftStyle.Punched)).toBe(true);
    expect(windows.some((w) => w.style === ShaftStyle.Ribbon)).toBe(true);
    expect(Math.max(...windows.map((w) => w.top))).toBeCloseTo(floors.roofM);
    expect(Math.min(...windows.map((w) => w.from))).toBeCloseTo(floors.fromM);
  }
  for (const coarse of [true, false]) {
    const detail = new ShaftDetailBuilder({ coarse }).add(d, b, entry, 0);
    expect(detail.slabs).toBeGreaterThan(700);
    expect(stats.triangles + detail.triangles).toBeLessThan(25_000);
  }
});

/** A test footprint: a 42 m by 24 m slab from 20 m (its podium's roof) to 120 m, its long faces the ones with depth. */
const RING: [number, number][] = [[0, 0], [42, 0], [42, 24], [0, 24]];
const prism = (faces = 'FPFP'): ShaftPrism => ({ rings: [RING], from: 20, top: 120, raised: false, faces });
const shaft = (skin: ShaftSkin, over: Partial<TowerShaft> = {}): TowerShaft => ({
  prisms: [[0, 20]],
  faces: ['FPFP'],
  type: 'blade-slab',
  use: 'residential',
  skin,
  floors: 32,
  floorM: 3.125,
  floorBasis: 'floors',
  fromM: 20,
  roofM: 120,
  mullionM: SHAFT_MULLION_M,
  bandM: skin === 'ribbon' ? 0.2 : 1.1,
  depthM: skin === 'ribbon' ? 1.8 : skin === 'punched' ? 0.3 : skin === 'fins' ? 0.6 : 0,
  rail: skin === 'ribbon' ? 'glass' : 'none',
  finM: skin === 'fins' ? 1.5 : 0,
  colours: { frame: '#e8e6e0', spandrel: '#3a4a55', glass: '#5a7d8c' },
  prov: 'e'.repeat(SHAFT_PROV_FIELDS.length),
  ...over,
});
const built = (s: TowerShaft, prisms: ShaftPrism[] = [prism(s.faces[0])], seed = 'test:0') => {
  const b = new ShaftBuilder();
  const stats = b.shaft(prisms, s, 2, seed);
  return { stats, part: b.finish()! };
};
const detailOf = (s: TowerShaft, prisms: ShaftPrism[] = [prism(s.faces[0])], coarse = false) => {
  const b = new ShaftDetailBuilder({ coarse });
  const stats: ShaftDetailStats = { triangles: 0, slabs: 0, slabDepthM: 0, slabEdgeM: 0, fins: 0, finDepthM: 0, finPitches: [] };
  b.shaft(prisms, s, 2, stats, 'test:0');
  return { stats, part: b.finish() };
};
/** The wall vertices of a skin part (those whose normal is level), as [x, y, z, u, v, look..., look2..., look3...]. */
const wallVertices = (p: ShaftSkinPart) => {
  const out: { x: number; y: number; z: number; u: number; v: number; look: number[]; look2: number[]; look3: number[] }[] = [];
  for (let i = 0; i < p.position.length / 3; i++) {
    if (Math.abs(p.normal[i * 3 + 1]!) > 0.5) continue;
    out.push({ x: p.position[i * 3]!, y: p.position[i * 3 + 1]!, z: p.position[i * 3 + 2]!, u: p.uv[i * 2]!, v: p.uv[i * 2 + 1]!, look: [...p.look.subarray(i * 4, i * 4 + 4)], look2: [...p.look2.subarray(i * 4, i * 4 + 4)], look3: [...p.look3.subarray(i * 4, i * 4 + 4)] });
  }
  return out;
};

describe("the tower kit's shaft skins (MI8, #1385)", () => {
  it('keeps both Vizcayne glass ends and balcony doors bluer than the small windows, with pale slab edges', () => {
    const entry = MIAMI_TOWERS.find((e) => e.id === 'dt-w1105389913')!;
    const b = index.get(entry.id)!;
    for (const s of entry.shafts!) {
      const skin = built(s, shaftPrisms(d, b, s), entry.id).part;
      const blue = new Set<number>();
      for (let i = 0; i < skin.position.length / 3; i++) {
        if (skin.look[i * 4] !== ShaftStyle.Ribbon) continue;
        blue.add(skin.color[i * 3 + 2]!);
      }
      expect(blue.size).toBe(1);
      const inset = skin.look.findIndex((style, j) => j % 4 === 0 && style === ShaftStyle.Punched) / 4;
      expect(inset).toBeGreaterThanOrEqual(0);
      expect(Math.min(...blue)).toBeGreaterThan(skin.color[inset * 3 + 2]!);
    }
    for (const coarse of [true, false]) {
      const builder = new ShaftDetailBuilder({ coarse });
      builder.add(d, b, entry, 0);
      const { paint, uv } = builder.finish()!;
      const slab = uv.findIndex((kind, j) => j % 4 === 0 && kind === DetailKind.Slab);
      const edge = uv.findIndex((kind, j) => j % 4 === 0 && kind >= 4);
      expect(paint[slab + 2]).toBeLessThan(paint[slab + 10]!); // Wall to outer edge.
      expect(paint[slab + 10]).toBeGreaterThan(paint[slab + 8]!);
      expect(paint[edge]).toBeGreaterThan(0.9);
      expect(Math.floor((uv[edge]! - 4) / (1024 * 128)) / 100).toBeCloseTo(entry.shafts![0]!.bandM);
    }
  });

  it('matches every shipped glass rail to the same pane pitch, wall seed, slab and activity as the skin', () => {
    let fronts = 0, returns = 0;
    for (const entry of MIAMI_TOWERS) {
      if (!entry.shafts?.some(s => s.skin === 'ribbon' && s.rail === 'glass')) continue;
      const b = index.get(entry.id)!;
      const skin = new ShaftBuilder(), detail = new ShaftDetailBuilder();
      skin.add(d, b, entry, 0);
      detail.add(d, b, entry, 0);
      const rails = detail.finish();
      if (!rails) continue;
      const { look, look2, look3 } = skin.finish()!;
      const faces = new Set<string>();
      for (let i = 0; i < look.length; i += 4) {
        if (look[i] !== ShaftStyle.Ribbon || Math.abs(look2[i + 2]!) !== 1) continue;
        faces.add([Math.round(look3[i]! * 997), look3[i + 1], Math.round(look[i + 1]! * 1000), Math.round(look2[i]! * 100)].join());
      }
      // Four vertices per detail quad. Packed glass uses codes >= 4. A plain
      // GlassFront means the face fell outside the layout's representable range.
      const unmatched = new Set<string>();
      for (let i = 0; i < rails.uv.length; i += 16) {
        const code = Math.abs(rails.uv[i]!);
        if (code === DetailKind.GlassFront) unmatched.add('unprojected');
        if (code < 4) continue;
        const seed = (code - 4) % 1024, edge = Math.floor((code - 4) / (1024 * 128));
        const face = [seed, Math.abs(rails.uv[i + 1]!), Math.floor(rails.paint[i + 3]! / 4096), edge].join();
        if (!faces.has(face)) unmatched.add(face);
        if (rails.uv[i + 3]! < 0) returns++;
        else fronts++;
      }
      expect([...unmatched], entry.id).toEqual([]);
    }
    expect(fronts).toBeGreaterThan(0);
    expect(returns).toBeGreaterThan(0);
  });

  it('opts only coated ribbon glazing and its glass rail into the reflective finish', () => {
    const s = shaft('ribbon', { rail: 'glass', depthM: 1.8 });
    const plate = { ...prism(), levels: [20] };
    const normals = RING.map(() => [1, 0, 0]);
    const coated = { ...plate, silvered: { foot: normals, head: normals } };
    const plain = built(s, [plate]).part;
    const finished = built(s, [coated]).part;
    expect(finished.index).toEqual(plain.index);
    expect(finished.position).toEqual(plain.position);
    expect(finished.look2.map(Math.abs)).toEqual(plain.look2);
    expect(wallVertices(finished).filter((v) => v.look2[2] === -1)).toHaveLength(8);
    const rails = detailOf(s, [coated]).part!;
    expect(rails.uv.map((v, i) => i % 4 ? v : Math.abs(v))).toEqual(detailOf(s, [plate]).part!.uv);
    expect(rails.uv.some((code, i) => i % 4 === 0 && code <= -4)).toBe(true);
    expect(wallVertices(built({ ...s, rail: 'solid' }, [coated]).part).every((v) => v.look2[2]! >= 0)).toBe(true);
    expect(detailOf({ ...s, rail: 'solid' }, [coated]).part!.uv.some((code, i) => i % 4 === 0 && code < 0)).toBe(false);
  });

  it('joins storeys without intermediate parapets, matches slab corners and isolates solid trim', () => {
    const s = shaft('ribbon', { rail: 'glass', depthM: 1.8 });
    const floor = { ...prism('FFFF'), top: 23.125, openTop: true, parapetAt: 120, levels: [20], depths: [1, 2, 2, 1] };
    const skin = built(s, [floor]).part;
    expect(skin.index.length).toBe(24);
    expect(wallVertices(skin).every((v) => v.look2[3] === 120 && v.look2[1] === (v.x === 0 ? 1 : 2))).toBe(true);
    const detail = detailOf(s, [floor]);
    expect(detail.stats.slabs).toBe(4);
    const divided = detailOf(s, [{ ...floor, dividers: [false, true, false, true] }]);
    expect(divided.part!.index.length).toBe(detail.part!.index.length + 12);
    expect(divided.stats.slabs).toBe(detail.stats.slabs);
    const xs = detail.part!.position.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBe(-1);
    expect(Math.max(...xs)).toBe(44);
    const rim = { ...prism('SSSS'), raised: true, finish: '#2f3438' };
    const trim = built(s, [rim]).part;
    expect(trim.index.length).toBe(36);
    expect(trim.look3.every((v, i) => i % 4 !== 2 || v === packColour(rim.finish))).toBe(true);
    expect(detailOf(s, [rim]).part).toBeNull();
  });

  it('builds each of the four skins on a test footprint: mullions, spandrels, slabs with rails, recessed openings, fins (AC2)', () => {
    // A curtain wall: a mullion grid at the record's pitch (1.5 m by default) fitted to each face, a spandrel band a floor.
    const cw = built(shaft('curtain'));
    expect(cw.stats.walls.length).toBe(4);
    for (const w of cw.stats.walls) {
      expect(w.style).toBe(ShaftStyle.Curtain);
      expect(w.mullionM).toBeCloseTo(SHAFT_MULLION_M, 5);
      // A whole number of panes a face: none ends short at a corner.
      expect(w.len / w.mullionM).toBeCloseTo(Math.round(w.len / w.mullionM), 6);
    }
    for (const v of wallVertices(cw.part)) {
      expect(v.look[0]).toBe(ShaftStyle.Curtain);
      expect(v.look2[0]).toBeCloseTo(1.1, 5);
      expect(v.look2[0]).toBeLessThan(v.look[2]!);
    }
    // A pitch the record gives is the pitch drawn (fitted to the face).
    expect(built(shaft('curtain', { mullionM: 2 })).stats.walls[0]!.mullionM).toBeCloseTo(2, 5);
    expect(fitPitch(40, 1.5)).toBeCloseTo(40 / 27, 6);
    // No geometry stands proud of a curtain wall.
    expect(detailOf(shaft('curtain')).part).toBeNull();

    // Ribbon: a slab edge a floor, at least 0.15 m (it reads from 50 m), a slab 1.8 m deep under a glass rail.
    const rb = shaft('ribbon');
    const ribbon = built(rb);
    const railed = wallVertices(ribbon.part).filter((v) => v.look2[2]! > 0);
    expect(railed.length).toBe(8);
    for (const v of railed) expect(v.look2.slice(0, 3)).toEqual([expect.closeTo(0.2, 5), expect.closeTo(1.8, 5), 1]);
    const balconies = detailOf(rb);
    const levels = slabLevels(rb, 20, 120);
    expect(balconies.stats.slabs).toBe(2 * levels.length);
    expect(balconies.stats.slabEdgeM).toBeGreaterThanOrEqual(SHAFT_SLAB_MIN_M);
    expect(balconies.stats.slabDepthM).toBe(1.8);
    const dp = balconies.part!;
    // Every slab reaches 1.8 m out of its face (the long faces lie on z = 0 and z = 24), and every front carries a rail.
    let [zMin, zMax, fronts] = [Infinity, -Infinity, 0];
    for (let i = 0; i < dp.position.length / 3; i++) {
      [zMin, zMax] = [Math.min(zMin, dp.position[i * 3 + 2]!), Math.max(zMax, dp.position[i * 3 + 2]!)];
      if (dp.uv[i * 4]! >= 4) fronts++;
    }
    expect(zMin).toBeCloseTo(-1.8, 5);
    expect(zMax).toBeCloseTo(25.8, 5);
    // Medium: a front a slab, and the two ends of each run (its faces either side have no balcony).
    expect(fronts).toBe(4 * 3 * balconies.stats.slabs);
    const railTop = Math.max(...Array.from({ length: dp.uv.length / 4 }, (_, i) => {
      const code = dp.uv[i * 4]!, up = dp.uv[i * 4 + 1]!;
      if (code < 4) return up;
      const edge = Math.floor((code - 4) / (1024 * 128)) / 100;
      return up > 0 ? RAIL_M + edge : 0;
    }));
    expect(railTop).toBeCloseTo(0.2 + RAIL_M, 5);
    // Low drops the end caps: two quads a slab, four triangles.
    const low = detailOf(rb, undefined, true);
    expect(low.part!.index.length / 3).toBe(4 * low.stats.slabs);
    expect(dp.index.length / 3).toBe(8 * balconies.stats.slabs);
    // A solid rail is a different front; an office's ribbon (no rail) has strip windows and no balconies at all.
    expect(detailOf(shaft('ribbon', { rail: 'solid' })).part!.uv.some((kind, i) => i % 4 === 0 && kind === DetailKind.SolidFront)).toBe(true);
    expect(detailOf(shaft('ribbon', { rail: 'none', depthM: 0, bandM: 1.3 })).part).toBeNull();

    // Punched: every wall carries its reveal's depth (the material sets the glass that far back in each opening).
    const punched = built(shaft('punched', { mullionM: 3.6 }));
    for (const v of wallVertices(punched.part)) {
      expect(v.look[0]).toBe(ShaftStyle.Punched);
      expect(v.look2[1]).toBeCloseTo(0.3, 5);
    }
    // (42 m of 3.6 m bays: twelve of 3.5 m.)
    expect(punched.stats.walls[0]!.mullionM).toBeCloseTo(3.5, 5);
    expect(detailOf(shaft('punched')).part).toBeNull();

    // Fins: on the F faces, one at every fitted pitch, standing 0.6 m out of the face.
    const fn = shaft('fins');
    const fins = built(fn);
    expect(fins.stats.walls.filter((w) => w.finM > 0).map((w) => w.face)).toEqual(['F', 'F']);
    expect(fins.stats.walls.find((w) => w.face === 'F')!.finM).toBeCloseTo(1.5, 5);
    const blades = detailOf(fn);
    expect(blades.stats.finDepthM).toBe(0.6);
    expect(blades.stats.finPitches).toEqual([expect.closeTo(1.5, 5), expect.closeTo(1.5, 5)]);
    // (The two ends of a face included: 28 bays, 29 fins.)
    expect(blades.stats.fins).toBe(2 * 29);
    const fp = blades.part!;
    let [fMin, fMax] = [Infinity, -Infinity];
    for (let i = 0; i < fp.position.length / 3; i++) [fMin, fMax] = [Math.min(fMin, fp.position[i * 3 + 2]!), Math.max(fMax, fp.position[i * 3 + 2]!)];
    expect(fMin).toBeCloseTo(-0.6, 5);
    expect(fMax).toBeCloseTo(24.6, 5);
    // The blades of one face stand a pitch apart along it.
    const xs = [...new Set(Array.from({ length: fp.position.length / 3 }, (_, i) => (fp.position[i * 3 + 2]! < -0.59 && fp.uv[i * 4] === DetailKind.Fin ? Math.round(fp.position[i * 3]! * 1000) / 1000 : NaN)).filter((x) => !Number.isNaN(x)))].sort((a, b) => a - b);
    const middles = xs.filter((_, i) => i % 3 === 1);
    expect(middles.length).toBe(29);
    for (let i = 1; i < middles.length; i++) expect(middles[i]! - middles[i - 1]!).toBeCloseTo(1.5, 2);
  });

  it('lines the floors up: every wall of a shaft counts its storeys from the same datum, and they land on the roof (AC3)', () => {
    // Two prisms of one shaft, one starting higher: both carry the shaft's floor height and datum.
    const s = shaft('ribbon', { prisms: [[0, 20], [1, 32.5]], faces: ['FPFP', 'FPFP'] });
    const two = built(s, [prism(), { ...prism(), rings: [[[60, 0], [80, 0], [80, 24], [60, 24]]], from: 32.5, top: 95 }]);
    for (const v of wallVertices(two.part)) {
      expect(v.look[2]).toBeCloseTo(3.125, 5);
      expect(v.look[3]).toBe(20);
      // The facade metres' height is the height over the base, so the material's lines are level across the shaft.
      expect(v.v).toBeCloseTo(v.y - 2, 4);
    }
    expect(two.stats.floors).toEqual({ fromM: 20, floorM: 3.125, count: 32, roofM: 120 });
    // Balconies stand on the floor lines of both prisms: the same heights wherever both have one.
    const [a, b] = [slabLevels(s, 20, 120), slabLevels(s, 32.5, 95)];
    for (const y of [...a, ...b]) expect((y - 20) / 3.125).toBeCloseTo(Math.round((y - 20) / 3.125), 6);
    for (const y of b) expect(a.some((x) => Math.abs(x - y) < 1e-6)).toBe(true);
    // Every shipped shaft: storeys of floorM from fromM land on roofM, and the count the material draws from the
    // ground is within one of the building's own where the record gives one.
    let checked = 0;
    for (const e of MIAMI_TOWERS) {
      for (const sh of e.shafts ?? []) {
        expect(sh.fromM + sh.floors * sh.floorM, e.id).toBeCloseTo(sh.roofM, 1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('builds all 13 skyline types with a skin, their silhouettes unchanged (AC4)', () => {
    expect(TOWER_TYPES.map((t) => t.id).sort()).toEqual([...TOWER_TYPE_IDS].sort());
    const styles = { glass: 1, condo: 2, crown: 3, plant: 4, beacon: 5 };
    const spec = () => ({ w: 46, d: 34, h: 180, y0: 24, front: 0, rng: createRng(7), coarse: false, styles });
    const skins: ShaftSkin[] = ['curtain', 'ribbon', 'punched', 'fins'];
    for (const [ti, type] of TOWER_TYPES.entries()) {
      const before: TowerPiece[] = type.build(spec());
      const skin = type.use === TowerUse.Residential ? 'ribbon' : skins[ti % skins.length]!;
      const use = (Object.keys(SHAFT_USE) as TowerUseName[]).find((u) => SHAFT_USE[u] === type.use)!;
      // Each piece as a prism: its outline, from its foot to its top, tapering where the type tapers.
      const prisms: ShaftPrism[] = before.map((p) => ({
        rings: [p.outline.map(([x, z]) => [x, z] as [number, number])],
        ...(p.taper !== undefined && p.taper !== 1 ? { topRing: p.outline.map(([x, z]) => [x * p.taper!, z * p.taper!] as [number, number]) } : {}),
        from: p.y0,
        top: p.y0 + p.h,
        raised: false,
        faces: 'P'.repeat(p.outline.length),
      }));
      const s = shaft(skin, { use, type: type.id as TowerShaft['type'], prisms: prisms.map((_, k) => [k, 0]), faces: prisms.map((p) => p.faces), fromM: 24, roofM: 204, floors: 45, floorM: 4 });
      const b = new ShaftBuilder();
      const stats = b.shaft(prisms, s, 0, type.id);
      const part = b.finish()!;
      expect(stats.walls.length, type.id).toBeGreaterThan(0);
      // The type's own output is what it was: skinning read it and changed nothing.
      expect(type.build(spec()), type.id).toEqual(before);
      // And the skin stands exactly on it: every wall vertex is a vertex of a piece's outline at its foot, or of its
      // (tapered) outline at its top; and every outline vertex of every piece is in the skin.
      const want = new Set<string>();
      const at = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
      for (const p of before) {
        const k = p.taper ?? 1;
        const n = p.outline.length;
        for (let i = 0; i < n; i++) {
          const [x, z] = p.outline[i]!;
          const [nx, nz] = p.outline[(i + 1) % n]!;
          // A zero-length edge builds no wall.
          if (Math.hypot(nx - x, nz - z) < 1e-3 && Math.hypot(x - p.outline[(i + n - 1) % n]![0], z - p.outline[(i + n - 1) % n]![1]) < 1e-3) continue;
          want.add(at(x, p.y0, z));
          want.add(at(x * k, p.y0 + p.h, z * k));
        }
      }
      const got = new Set(wallVertices(part).map((v) => at(v.x, v.y, v.z)));
      expect([...got].filter((v) => !want.has(v)), type.id).toEqual([]);
      expect([...want].filter((v) => !got.has(v)), type.id).toEqual([]);
      // Its height is the type's.
      let top = -Infinity;
      for (let i = 1; i < part.position.length; i += 3) top = Math.max(top, part.position[i]!);
      expect(top, type.id).toBeCloseTo(Math.max(...before.map((p) => p.y0 + p.h)), 3);
    }
  });

  it('lights windows by who uses the tower and ignores unverified colour flags (AC5)', async () => {
    // look3.y is the use and tonight's activity, as the far skyline packs them: nothing else of the night is in a skin.
    const seedOf = (s: TowerShaft) => wallVertices(built(s, undefined, 'bk-w1:0').part)[0]!.look3[1]!;
    for (const use of ['office', 'residential', 'hotel'] as const) {
      const night = seedOf(shaft('curtain', { use }));
      expect(Math.floor(night)).toBe(SHAFT_USE[use]);
      const act = night - Math.floor(night);
      // One of the activities activityFor gives that use.
      const [lo, hi] = use === 'office' ? [0.02, 0.65] : use === 'hotel' ? [0.3, 0.5] : [0.05, 0.4];
      expect(act).toBeGreaterThanOrEqual(lo - 1e-6);
      expect(act).toBeLessThanOrEqual(hi + 1e-6);
    }
    expect(packUse(TowerUse.Hotel, activityFor(TowerUse.Hotel, 0.5, 0.5))).toBeCloseTo(2.4, 6);
    // Miami over: most office towers have most of their floors dark (the material lights a floor where a roll is
    // under 1.25 x the activity), and homes and hotels are lit by the flat and the room, never past half.
    const acts: Record<TowerUseName, number[]> = { office: [], residential: [], hotel: [] };
    const builder = new ShaftBuilder();
    for (const e of MIAMI_TOWERS) {
      if (!e.shafts) continue;
      const stats = builder.add(d, index.get(e.id)!, e, 0);
      for (const s of stats.shafts) {
        expect(Math.floor(s.night), e.id).toBe(SHAFT_USE[s.use]);
        acts[s.use].push(s.night - Math.floor(s.night));
      }
    }
    expect(acts.office.length).toBeGreaterThan(40);
    expect(acts.office.filter((a) => a * 1.25 < 0.5).length / acts.office.length).toBeGreaterThan(0.9);
    for (const a of [...acts.residential, ...acts.hotel]) expect(a).toBeLessThanOrEqual(0.5);
    // A landmark's night notes and generic light flags leave any explicitly modelled trim intact and change nothing the
    // skin builder makes. Every landmark the kit skins is built with and without them: the same arrays to the byte.
    // The three Icon shafts still use the same builder through their district's facade records.
    const brickell = (await HERO_DISTRICTS.find(h => h.id === 'brickell')!.load()).filter(h => h.record.key.startsWith('icon-brickell-'));
    const noted = LANDMARKS.filter((l) => l.buildingId && l.nightNotes &&
      (MIAMI_TOWERS.some((e) => e.id === l.buildingId && e.shafts) || brickell.some(h => h.record.buildingId === l.buildingId)));
    expect(noted.length).toBeGreaterThan(20);
    expect(noted.some((l) => l.key === 'miami-tower' || l.key === 'freedom-tower')).toBe(true);
    for (const l of noted) {
      const [plain, programmed] = [new ShaftBuilder(), new ShaftBuilder()];
      const night = { notes: l.nightNotes, program: 'colour-wash', colours: ['#ff00aa', '#00ffee'] };
      const hero = brickell.find(h => h.record.buildingId === l.buildingId);
      if (hero) {
        const stray = { ...hero.record, night, crown: { lit: true } };
        iconSkin(hero, 0, plain, new ShaftDetailBuilder());
        iconSkin({ ...hero, record: stray }, 0, programmed, new ShaftDetailBuilder());
      } else {
        const e = MIAMI_TOWERS.find((x) => x.id === l.buildingId)!;
        const b = index.get(e.id)!;
        plain.add(d, b, { ...e, night: 'windows' }, 0);
        const stray = { ...e, night, crown: { ...e.crown, lit: true } };
        programmed.add(d, b, stray as unknown as TowerEntry, 0);
      }
      const [p, q] = [plain.finish()!, programmed.finish()!];
      for (const k of ['position', 'normal', 'uv', 'color', 'look', 'look2', 'look3'] as const) expect(q[k], `${l.key} ${k}`).toEqual(p[k]);
      // Seven attributes even with the optional programme marker in the face seed.
      expect(Object.keys(p).sort()).toEqual(['color', 'index', 'look', 'look2', 'look3', 'normal', 'position', 'runs', 'uv']);
    }
  });

  it('packs a colour so that it survives a value a hair off, and gives every shipped shaft its own skin from the record', () => {
    expect(packColour('#ffffff')).toBe(127 * 16384 + 127 * 128 + 127);
    expect(packColour('#000000')).toBe(0);
    expect(packColour('#804020')).toBe(64 * 16384 + 32 * 128 + 16);
    // Each skin the record names is the style its walls paint (a slab's end walls punched, plant on a roof solid).
    const styleOf: Record<ShaftSkin, number> = { curtain: ShaftStyle.Curtain, ribbon: ShaftStyle.Ribbon, punched: ShaftStyle.Punched, fins: ShaftStyle.Fins };
    const seen = new Set<ShaftSkin>();
    for (const e of MIAMI_TOWERS) {
      if (!e.shafts) continue;
      const stats = new ShaftBuilder().add(d, index.get(e.id)!, e, 0);
      stats.shafts.forEach((s, i) => {
        seen.add(s.skin);
        for (const w of s.walls) {
          if (w.style === ShaftStyle.LitTrim) {
            expect(e.key).toBe('four-seasons');
            expect(w.face).toBe('S');
            expect(w.from).toBeGreaterThan(234);
          } else if (w.face === 'S') expect(w.style, e.id).toBe(ShaftStyle.Solid);
          else if (w.face === 'W') expect(w.style, e.id).toBe(ShaftStyle.Punched);
          else if (e.id === 'dt-w992535952' && w.face === 'P' && w.from <= d.prismTop[d.buildingPrism[index.get(e.id)!]! + 6]!) expect(w.style).toBe(ShaftStyle.Curtain);
          else expect(w.style, e.id).toBe(styleOf[e.shafts![i]!.skin]);
        }
      });
    }
    expect([...seen].sort()).toEqual(['curtain', 'fins', 'punched', 'ribbon']);
  });
});
