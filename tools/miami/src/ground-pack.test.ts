/**
 * #1338 offline half: the 4 m DEMs as per-tile ground heights (tools/miami/py/ground.py, assets/miami/ground/). Decoded
 * through the game's own decoder (shared world/miami/ground-pack.ts) into a MiamiGroundField and read with miamiGroundY.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MIAMI_ORIGIN, MSL_NAVD88, miamiToWorld, navd88ToGameY } from '../../../packages/shared/src/world/miami/frame';
import { decodeGroundLeaves, decodeGroundTile, groundPackTileKey, type GroundPackMeta, type GroundPackTile } from '../../../packages/shared/src/world/miami/ground-pack';
import { miamiGroundY, type MiamiGroundField } from '../../../packages/shared/src/world/miami/ground';
import { makeGroundField } from '../../../packages/shared/src/world/miami/ground-mesh';
import { MIAMI_TILE, tileAt, tileKey } from '../../../packages/shared/src/world/miami/grid';
import { MIAMI_DATA_DIR } from './data';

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

  it('samples at pixel centres: the Miami River south bank reads 1.081 m NAVD88 (ticket control)', () => {
    // The ticket's control (UTM E 581322.3, N 2850428.5 = local (-5720.1, 587.3)) falls on a NoData river cell of the 4 m
    // mosaic; the 1.081 m cell is 12 m west and 16 m south of it, whose centre is local (-5734, 602) (finding on #1338).
    expect(Math.abs(navd(-5734, 602) - 1.081)).toBeLessThan(0.3);
    expect(navd(-5720.1, 587.3)).toBeLessThan(1.081); // the river cell fades to the sea, never up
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
    const w = miamiToWorld(-2000, -1900); // open Biscayne Bay between Brickell and the islands, no DEM land within reach
    expect(field.tiles.has(tileKey(tileAt(w.x, w.z).tx, tileAt(w.x, w.z).tz))).toBe(false);
    expect(miamiGroundY(w.x, w.z, field)).toBe(0);
  });

  it('is stored against packet-local tile indices, so a whole-tile move of the origin leaves it alone', () => {
    const { tx: ox, tz: oz } = tileAt(MIAMI_ORIGIN.x, MIAMI_ORIGIN.z);
    for (const t of index.tiles) expect(groundPackTileKey(t)).toBe(tileKey(t.tx + ox, t.tz + oz));
  });
});
