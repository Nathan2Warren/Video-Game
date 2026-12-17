/**
 * #1338 offline half: the 4 m DEMs as per-tile ground heights (tools/miami/py/ground.py, assets/miami/ground/). Decoded
 * through the game's own decoder (shared world/miami/ground-pack.ts) into a MiamiGroundField and read with miamiGroundY.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { curvedRows } from '../../../packages/client/src/miami/smooth-outline';
import { MIAMI_ORIGIN, MSL_NAVD88, miamiToWorld, navd88ToGameY } from '../../../packages/shared/src/world/miami/frame';
import { decodeGroundLeaves, decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from '../../../packages/shared/src/world/miami/ground-pack';
import { miamiGroundY, type MiamiGroundField } from '../../../packages/shared/src/world/miami/ground';
import { makeGroundField } from '../../../packages/shared/src/world/miami/ground-mesh';
import { MIAMI_TILE, tileAt, tileKey } from '../../../packages/shared/src/world/miami/grid';
import { MIAMI_DATA_DIR } from './data';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data';
import { COAST_LANDINGS } from '../../../packages/shared/src/world/miami/crossings-data';
import { provideMiamiCoast } from '../../../packages/shared/src/world/miami/coast-provide';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { coastGrid, coastSigned } from '../../../packages/shared/src/world/coast-grid';

const dir = join(MIAMI_DATA_DIR, 'ground');
const bin = readFileSync(join(dir, 'ground.bin'));
const index = JSON.parse(readFileSync(join(dir, 'ground.json'), 'utf8')) as {
  meta: GroundPackMeta & { bytes: number; stats: Record<string, number>; simplified: { leaves: number; toleranceM: number; maxErrorM: number } };
  tiles: (GroundPackTile & { leaves: string })[];
};
const tiles = new Map<number, Float32Array>();
const leaves = new Map<number, Uint8Array>();
for (const t of index.tiles) {
  tiles.set(groundPackTileKey(t), decodeGroundTile(inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), index.meta));
  leaves.set(groundPackTileKey(t), decodeGroundLeaves(Buffer.from(t.leaves, 'hex'), index.meta.samplesPerSide - 1));
}
const field: MiamiGroundField = makeGroundField(index.meta.stepM, tiles, leaves);
const at = (lx: number, lz: number) => {
  const w = miamiToWorld(lx, lz);
  return miamiGroundY(w.x, w.z, field);
};
const navd = (lx: number, lz: number) => at(lx, lz) - navd88ToGameY(0);

describe('ground tables (#1338)', () => {
  it('is a packet-local 256 m tile table small enough to ship lazily', () => {
    expect(index.meta.tileM).toBe(MIAMI_TILE);
    expect(index.meta.stepM).toBe(4);
    expect(index.meta.samplesPerSide).toBe(65);
    expect(index.tiles.length).toBe(index.meta.stats.tiles);
    expect(bin.length).toBe(index.meta.bytes);
    // (Millimetre steps since the quadtree, #1338: the planes must stay planar. Lazy: only the Miami chunk fetches it.)
    expect(bin.length).toBeLessThan(900_000);
    expect(index.tiles.reduce((s, t) => s + t.bytes, 0)).toBe(bin.length);
    expect(new Set(index.tiles.map((t) => `${t.tx},${t.tz}`)).size).toBe(index.tiles.length);
  });

  it('every tile decodes to finite heights between the sea and the highest DEM ground', () => {
    const sea = navd88ToGameY(MSL_NAVD88);
    const top = navd88ToGameY(17.3);
    const landFloor = navd88ToGameY(MSL_NAVD88 + 0.1);
    let bad = 0;
    for (const h of tiles.values()) {
      expect(h.length).toBe(65 * 65);
      for (let k = 0; k < h.length; k++) {
        const y = h[k]!;
        // water samples sit at MSL exactly; land (and its fade to the sea) is at or above MSL + 0.1 m or on the fade
        if (!Number.isFinite(y) || y < sea - 0.03 || y >= top) bad++;
      }
    }
    expect(bad).toBe(0);
    expect(landFloor).toBeGreaterThan(sea);
  });

  it('neighbouring tiles agree on the edge they share', () => {
    let pairs = 0;
    for (const [key, h] of tiles) {
      const { tx, tz } = { tx: Math.floor(key / 65536) - 32768, tz: (key % 65536) - 32768 };
      const east = tiles.get(tileKey(tx + 1, tz));
      if (east) {
        pairs++;
        for (let j = 0; j < 65; j++) expect(h[j * 65 + 64]).toBeCloseTo(east[j * 65]!, 4);
      }
      const south = tiles.get(tileKey(tx, tz + 1));
      if (south) {
        pairs++;
        for (let i = 0; i < 65; i++) expect(h[64 * 65 + i]).toBeCloseTo(south[i]!, 4);
      }
    }
    expect(pairs).toBeGreaterThan(500);
  });

  it('is a crack-free quadtree of planar triangle pairs within the tolerance of the DEM (ground.py simplify)', () => {
    expect(index.meta.simplified.toleranceM).toBeLessThanOrEqual(0.25);
    expect(index.meta.simplified.maxErrorM).toBeLessThanOrEqual(index.meta.simplified.toleranceM);
    const n = index.meta.samplesPerSide - 1;
    let count = 0;
    let worst = 0;
    for (const [key, lv] of leaves) {
      const h = tiles.get(key)!;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const k = 1 << lv[j * n + i]!;
          if (i % k || j % k) continue;
          count++;
          // Every sample of the square on the plane of its half (NE of the north-west to south-east diagonal, or SW).
          const at = (u: number, v: number) => h[(j + v) * (n + 1) + i + u]!;
          const [a, b, c, d] = [at(0, 0), at(k, 0), at(0, k), at(k, k)];
          for (let v = 0; v <= k; v++) {
            for (let u = 0; u <= k; u++) {
              const [fu, fv] = [u / k, v / k];
              const plane = fu >= fv ? a + (b - a) * fu + (d - b) * fv : a + (c - a) * fv + (d - c) * fu;
              worst = Math.max(worst, Math.abs(at(u, v) - plane));
            }
          }
        }
      }
    }
    expect(count).toBe(index.meta.simplified.leaves);
    expect(worst).toBeLessThan(0.003); // millimetre storage
    // About eight times fewer pieces than 4 m cells for the colliders and the drawn ground.
    expect(count * 6).toBeLessThan(index.meta.stats.land!);
  });

  it('keeps Canopy Park’s two levels, lawn fall and 6th Street tie-ins (#2059)', () => {
    const entrance = navd(-936, -132);
    const bend = navd(-944, -145);
    const lawn = navd(-936, -152);
    expect(entrance - bend).toBeGreaterThan(0.45);
    expect(entrance - bend).toBeLessThan(1);
    expect(bend - lawn).toBeGreaterThan(0.1);
    expect(navd(-948, -164) - lawn).toBeGreaterThan(0.45);
    // Original 6th Street levels west, at the service drive and east.
    expect(navd(-968, -106)).toBeCloseTo(1.365, 2);
    expect(navd(-943, -113)).toBeCloseTo(1.668, 2);
    expect(navd(-916, -107)).toBeCloseTo(0.773, 2);
  });

  it('keeps each island\'s ground: median within 0.15 m of the DEM summary (island-terrain-summary.csv, #1338 criterion 9)', () => {
    const islands = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'islands.json'), 'utf8')) as { items: { id: string; outline: [number, number][]; groundNavd88: { p50: number }; beyondSea: boolean }[] }).items;
    const inside = (ring: [number, number][], x: number, z: number) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i]!;
        const [xj, zj] = ring[j]!;
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    let checked = 0;
    for (const isl of islands) {
      if (isl.beyondSea) continue;
      const ring = isl.outline;
      const p50 = isl.groundNavd88.p50;
      const [w, e] = [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[0]))];
      const [no, so] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))];
      const ys: number[] = [];
      for (let z = no + 2; z < so; z += 4) for (let x = w + 2; x < e; x += 4) if (inside(ring, x, z)) ys.push(navd(x, z));
      if (ys.length < 50) continue;
      ys.sort((a, b) => a - b);
      expect(Math.abs(ys[ys.length >> 1]! - p50), isl.id).toBeLessThan(0.15);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(14);
  });

  it('keeps the measured south quay top above the river fade and follows the banks inland (#1219)', () => {
    // The 4 m mosaic has NoData at the quay. This is the 2 x 0.5 m LiDAR strip, not the DEM pixel 20 m inland.
    expect(Math.abs(at(-5720.1, 587.25) - navd88ToGameY(1.081))).toBeLessThanOrEqual(0.1);
    expect(navd(-5720.1, 580)).toBeLessThan(navd(-5720.1, 587.25));
    expect(Math.abs(navd(-5734, 602) - 1.081)).toBeLessThan(0.3);
    // Handoff 2 seawalls.geojson near_bank_ground_control, in packet-local metres.
    for (const [x, z, height] of [
      [-5465.25, 883.04, 1.20], [-5157.96, 880.99, 1.16],
      [-5720.46, 523.18, 1.81], [-5720.10, 591.75, 0.91],
    ] as const) {
      expect(Math.abs(at(x, z) - navd88ToGameY(height)), `${x}, ${z}`).toBeLessThanOrEqual(0.3);
    }
  });

  it('keeps the mainland Baywalk level across the Brickell Key Drive turn and both approaches (#2060)', () => {
    // w354196357, packet-local. Follow the same 2.5 m ribbon as the mesh from the bridge to the next junction.
    const line = new Float64Array([-5679.7, 1039.1, -5643.4, 1046.9, -5662.4, 1240.7, -5691.7, 1233.9, -5693.2, 1241.5]);
    type Point = readonly [number, number];
    const mix = (a: Point, b: Point, t: number): Point => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const grade = (a: Point, b: Point) => Math.abs(at(...a) - at(...b)) / distance(a, b);
    let across = 0, along = 0;
    for (let p = 0; p < 3; p++) {
      const rows = curvedRows(line, p, 0, 4, 1.25);
      for (let i = 1; i < rows.length; i++) {
        const [a, b] = rows[i - 1]!;
        const [c, d] = rows[i]!;
        const steps = Math.ceil(Math.max(distance(a, c), distance(b, d)) * 4);
        let previous: Point[] = [];
        for (let j = 0; j <= steps; j++) {
          const left = mix(a, c, j / steps), right = mix(b, d, j / steps);
          const row = [0, 0.25, 0.5, 0.75, 1].map((t) => mix(left, right, t));
          for (const [k, point] of row.entries()) {
            if (k) across = Math.max(across, grade(row[k - 1]!, point));
            if (j) along = Math.max(along, grade(previous[k]!, point));
          }
          previous = row;
        }
      }
    }
    expect(across).toBeLessThan(0.025);
    expect(along).toBeLessThan(0.055);
    expect(navd(-5645, 1062)).toBeCloseTo(1.04, 1);
    expect(navd(-5656, 1060)).toBeGreaterThan(5); // terrace above the walk
  });

  it('matches the 2021 DEM beach controls within 0.5 m (coastal sections, local coordinates)', () => {
    const controls: [number, number, number][] = [
      [148.47, -39.54, 2.72], [200.47, -39.54, 1.91], [257.11, -594.19, 3.46],
      [324.11, -594.19, 1.48], [402.79, -1702.59, 3.8],
      // (458.79, -1702.59) lies past the south-beach grid's east edge (x 440): no DEM there
    ];
    for (const [x, z, want] of controls) expect(Math.abs(navd(x, z) - want)).toBeLessThan(0.5);
  });

  // the DEM's own foreshore drops up to 0.5 m per 4 m (1.57, 1.06, 0.59, 0.11 at 10th Street); the shore fade adds no step beyond that
  it('beach slopes gently: no cliff: no step over 0.6 m between adjacent 4 m samples from the dune to the water at 8th-12th Street', () => {
    for (const z of [-150, -250, -350, -450]) {
      let worst = 0;
      let where = 0;
      for (let x = 210; x < 360; x += 4) { const d = Math.abs(at(x + 4, z) - at(x, z)); if (d > worst) { worst = d; where = x; } }
      expect(worst, `z ${z} x ${where}`).toBeLessThan(0.6);
    }
  });

  it('leaves tiles with no land out, and open water at the datum fallback', () => {
    // Open Biscayne Bay south of the Venetian Islands, no land within reach. (-2000, -1900) was, until the islet north of it,
    // which the island mosaic clips out, got the datum fill (ground.py `noDem`) and brought its tile into the table.
    const w = miamiToWorld(-2000, -2100);
    expect(field.tiles.has(tileKey(tileAt(w.x, w.z).tx, tileAt(w.x, w.z).tz))).toBe(false);
    expect(miamiGroundY(w.x, w.z, field)).toBe(0);
  });

  // #1338 part 2: the DEMs' extents end on land (north of the South Beach mosaic, South Pointe, the islets). The table
  // held sea level there, a metre under the datum it meets where a tile is left out: a step on land at the tile's edge.
  it('past every DEM\'s extent, holds land at the datum, never at sea level, with no step where a tile is left out', () => {
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    const grids = MIAMI_LANDS.map((l) => ({ l, g: coastGrid(l.outline!) }));
    const inland = (x: number, z: number, by: number) =>
      grids.some(({ l, g }) => x > l.west && x < l.east && z > l.north && z < l.south && coastSigned(g, x, z, by) <= -by);
    const step = index.meta.stepM;
    const sea = navd88ToGameY(MSL_NAVD88);
    let edges = 0;
    let low = 0;
    let land = 0;
    for (const t of index.tiles) {
      const { tx, tz } = { tx: t.tx + tileAt(MIAMI_ORIGIN.x, MIAMI_ORIGIN.z).tx, tz: t.tz + tileAt(MIAMI_ORIGIN.x, MIAMI_ORIGIN.z).tz };
      const [x0, z0] = [tx * MIAMI_TILE, tz * MIAMI_TILE];
      // Every 16 m: land 12 m in from the coast (past the shore's own fade) never sits at sea level.
      for (let j = 0; j <= 64; j += 4)
        for (let i = 0; i <= 64; i += 4) {
          const [x, z] = [x0 + i * step, z0 + j * step];
          if (!inland(x, z, 12)) continue;
          land++;
          if (miamiGroundY(x, z, field) < sea + 0.05) low++;
        }
      // A border sample on land whose neighbour tile is left out reads what the game reads there: the datum.
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (field.tiles.has(tileKey(tx + dx, tz + dz))) continue;
        for (let k = 0; k <= 64; k++) {
          const x = x0 + (dx === 0 ? k * step : dx > 0 ? MIAMI_TILE : 0);
          const z = z0 + (dz === 0 ? k * step : dz > 0 ? MIAMI_TILE : 0);
          if (!inland(x, z, 4)) continue;
          edges++;
          expect(Math.abs(miamiGroundY(x - dx * 1e-3, z - dz * 1e-3, field)), `${x}, ${z}`).toBeLessThan(0.01);
        }
      }
    }
    expect(land).toBeGreaterThan(10_000);
    expect(edges).toBeGreaterThan(100);
    expect(low).toBe(0);
  });

  // #1338 part 2 spot checks (game y on the shipped surface; the 4 m DEM cells round each read within 0.1 m of these).
  it('reads Ocean Drive at 8th, 10th and 12th, Brickell Avenue at SE 8th and 13th, and Watson Island\'s median as the DEM does', () => {
    const y = (x: number, z: number) => miamiGroundY(x, z, field);
    // The street centrelines' crossings (streets.json), world metres.
    expect(y(4572.42, -8553.36)).toBeCloseTo(0.966, 1); // Ocean Drive and 8th Street: 1.59 m NAVD88
    expect(y(4623.66, -8822.61)).toBeCloseTo(0.996, 1); // and 10th Street
    expect(y(4672.52, -9077.05)).toBeCloseTo(1.135, 1); // and 12th Street
    expect(y(-1396.52, -7212.57)).toBeCloseTo(2.389, 1); // Brickell Avenue and SE 8th Street: 3.0 m NAVD88
    expect(y(-1495.44, -6713.19)).toBeCloseTo(-0.055, 1); // and SE 13th Street: 0.53 m NAVD88, the DEM's own low
    provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
    const watson = MIAMI_LANDS.find((l) => l.name === 'Watson Island')!;
    const g = coastGrid(watson.outline!);
    const hs: number[] = [];
    for (let x = watson.west; x < watson.east; x += 8)
      for (let z = watson.north; z < watson.south; z += 8) if (coastSigned(g, x, z, 12) <= -12) hs.push(y(x, z) - navd88ToGameY(0));
    hs.sort((a, b) => a - b);
    expect(hs.length).toBeGreaterThan(1000);
    expect(Math.abs(hs[hs.length >> 1]! - 1.71)).toBeLessThan(0.15);
  });

  it('is stored against packet-local tile indices, so a whole-tile move of the origin leaves it alone', () => {
    const { tx: ox, tz: oz } = tileAt(MIAMI_ORIGIN.x, MIAMI_ORIGIN.z);
    for (const t of index.tiles) expect(groundPackTileKey(t)).toBe(tileKey(t.tx + ox, t.tz + oz));
  });
});
