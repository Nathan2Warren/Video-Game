/**
 * MI3: the game's Miami coast (packages/shared/src/world/miami/coast-data.ts, written by py/coast.py) against the NOAA
 * CUSP shoreline it comes from (assets/miami/shoreline.json): every coast vertex the game has lies within 2 m of CUSP's
 * line (the spec's tolerance is 5 m, CUSP's own uncertainty), and every vertex of every CUSP piece the game keeps lies
 * within 2 m of the game's coast. The exceptions are what coast.py adds on purpose: the corners where the mainland is
 * filled out to the Miami sea's walls, and the line between Miami Beach's town and its beach (inland, not a coast).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { outlineSpans, polygonDistance } from '../../../packages/shared/src/world/block';
import { MIAMI_SEA, miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { BRICKELL_KEY, MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { MiamiWaterfrontIndex, type MiamiWaterfrontTable } from '../../../packages/shared/src/world/miami/waterfront';
import { MIAMI_DATA_DIR, MIAMI_ORIGIN, readPlaced, type Pt } from './data';

const TOLERANCE = 2;
const shore = readPlaced('shoreline.json') as { items: { id: string; points: Pt[] }[] };
const cusp = new Map(shore.items.map((it) => [it.id.replace('cusp-20261022-', ''), it.points]));

const segment = ([x, z]: Pt, [ax, az]: Pt, [bx, bz]: Pt): number => {
  const [ex, ez] = [bx - ax, bz - az];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
};
const toRing = (p: Pt, ring: readonly Pt[]): number => ring.reduce((best, a, i) => Math.min(best, segment(p, a, ring[(i + 1) % ring.length]!)), Infinity);
const area = (ring: readonly Pt[]): number => Math.abs(ring.reduce((s, [x, z], i) => s + (ring[(i + ring.length - 1) % ring.length]![0] * z - x * ring[(i + ring.length - 1) % ring.length]![1]) / 2, 0));
/** On one of the Miami sea's west, north or south walls (tools/miami/py/frame.py SEA_LOCAL, placed): where coast.py fills the mainland out to them. */
const onWall = ([x, z]: Pt): boolean => x === -8100 + MIAMI_ORIGIN[0] || z === -2200 + MIAMI_ORIGIN[1] || z === 3400 + MIAMI_ORIGIN[1];

describe("Miami's coast as game land (MI3) against NOAA CUSP", () => {
  const rings = MIAMI_LANDS.map((l) => l.outline as readonly Pt[]);
  const sand = MIAMI_LANDS.find((l) => l.kind === 'sand')!;
  const town = MIAMI_LANDS.find((l) => l.name === 'Miami Beach')!;
  const shared = new Set((sand.outline as readonly Pt[]).filter(([x, z]) => (town.outline as readonly Pt[]).some(([a, b]) => a === x && b === z)).map(String));

  it("keeps every CUSP piece it uses: Miami Beach, the mainland's pieces, Brickell Key and the unclipped islands over 2,000 m2", () => {
    const kept = [...cusp].filter(([id, pts]) => !id.startsWith('28613-1-1#') && area(pts) >= 2000);
    expect(kept.length).toBe(MIAMI_LANDS.length - 1);
    for (const [id, pts] of kept) {
      for (const p of pts) {
        const d = Math.min(...rings.map((r) => toRing(p, r)));
        expect(d, `${id} ${p}`).toBeLessThanOrEqual(TOLERANCE);
      }
    }
  });

  it('puts no coast vertex further than 2 m from CUSP but the wall fills and the town-beach line', () => {
    const all = [...cusp].filter(([id]) => !id.startsWith('28613-1-1#')).map(([, pts]) => pts);
    for (const l of MIAMI_LANDS) {
      for (const p of l.outline as readonly Pt[]) {
        if (onWall(p) || shared.has(String(p))) continue;
        const d = Math.min(...all.map((r) => toRing(p, r)));
        expect(d, `${l.name} ${p}`).toBeLessThanOrEqual(TOLERANCE);
      }
    }
  });

  it('matches both directions of each mainland and Key shoreline and types the built edges (#1219)', () => {
    const table = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'waterfront.json'), 'utf8')) as MiamiWaterfrontTable;
    const waterfront = new MiamiWaterfrontIndex(table);
    for (const [name, id] of [
      ['Downtown Miami', '261455-1-1#0'], ['Spring Garden', '261455-1-1#1'], ['Brickell', '261455-1-2'],
      ['Brickell Key', '28615-1-1'], ['Rickenbacker Causeway west', '28593-1-1'],
    ] as const) {
      const land = MIAMI_LANDS.find((l) => l.name === name)!.outline as readonly Pt[];
      const source = cusp.get(id)!;
      for (const [from, to] of [[land, source], [source, land]] as const) {
        let worst = 0;
        from.forEach((a, i) => {
          const b = from[(i + 1) % from.length]!;
          // Clip lines and the triangles coast.py adds out to the sea walls are inland.
          if (onWall(a) && onWall(b)) return;
          const dx = b[0] - a[0], dz = b[1] - a[1];
          const count = Math.ceil(Math.hypot(dx, dz) / 10);
          for (let j = 0; j < count; j++) {
            const t = (j + 0.5) / count;
            const p: Pt = [a[0] + t * dx, a[1] + t * dz];
            worst = Math.max(worst, toRing(p, to));
            if (from !== land) continue;
            const { x, z } = miamiToLocal(...p);
            const hit = waterfront.edgeAt(x, z, 2);
            expect(hit?.edge.type, `${name} at ${x}, ${z}`).toMatch(/^(seawall|bulkhead|quay|riprap|natural|beach)$/);
          }
        });
        expect(worst, name).toBeLessThanOrEqual(TOLERANCE);
      }
    }
  });

  // #1219 AC2/3: the CUSP controls in docs/miami-recreation/data/requirements.md, in packet-local UTM metres.
  // Latitude and longitude lines tilt in this projection. Rotate the shore onto the measured line before cutting it.
  function section(start: Pt, end: Pt) {
    const a = miamiToWorld(...start);
    const b = miamiToWorld(...end);
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / length;
    const dz = (b.z - a.z) / length;
    return MIAMI_LANDS.flatMap(({ name, outline }) => {
      const ring = outline!.map(([x, z]): Pt => [(x - a.x) * dx + (z - a.z) * dz, (z - a.z) * dx - (x - a.x) * dz]);
      return outlineSpans(ring, 'x', 0)
        .filter(([from, to]) => from < length && to > 0)
        .map(([from, to]) => ({ name, from: Math.max(0, from), to: Math.min(length, to) }));
    }).sort((p, q) => p.from - q.from);
  }

  it('reaches the north, south and west walls with open water for the river to the west (#1219)', () => {
    const { north, south, west } = MIAMI_SEA;
    const downtown = MIAMI_LANDS.find((l) => l.name === 'Downtown Miami')!;
    const brickell = MIAMI_LANDS.find((l) => l.name === 'Brickell')!;
    expect(downtown.outline).toContainEqual([west, north]);
    expect(brickell.outline).toContainEqual([west, south]);
    const banks = section([-8099, -900], [-8099, -600]);
    expect(banks.map((s) => s.name)).toEqual(['Spring Garden', 'Brickell']);
    expect(banks[1]!.from - banks[0]!.to).toBeGreaterThan(50);
  });

  it('measures Brickell Key across latitude 25.767°', () => {
    const key = section([-6019.11, 886.42], [-4815.74, 878.99]).filter((s) => s.name === BRICKELL_KEY.name);
    expect(key).toHaveLength(1);
    expect(Math.abs(key[0]!.to - key[0]!.from - 317)).toBeLessThanOrEqual(10);
  });

  it('keeps the Miami River open between its banks at longitude −80.189°', () => {
    const banks = section([-5716.91, 1106.07], [-5723.72, -1.4]);
    expect(banks.map((s) => s.name)).toEqual(['Brickell', 'Downtown Miami']);
    expect(Math.abs(banks[1]!.from - banks[0]!.to - 59)).toBeLessThanOrEqual(5);
  });

  it('keeps water around the entire Brickell Key shoreline, including under the bridge', () => {
    const key = BRICKELL_KEY.outline!;
    for (const land of MIAMI_LANDS) {
      if (land === BRICKELL_KEY) continue;
      let gap = Infinity;
      key.forEach(([x, z], i) => {
        const [bx, bz] = key[(i + 1) % key.length]!;
        // Cover the edge with pieces up to 10 m long. Subtracting half a piece from its midpoint's signed
        // distance gives a lower bound on clearance everywhere on it, including between samples.
        const length = Math.hypot(bx - x, bz - z);
        const n = Math.ceil(length / 10);
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n;
          gap = Math.min(gap, polygonDistance(land.outline!, x + t * (bx - x), z + t * (bz - z)) - length / (2 * n));
        }
      });
      expect(gap, land.name).toBeGreaterThan(0);
    }
  });

  it('is small enough for the first download', () => {
    const bytes = readFileSync(join(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/coast-data.ts')).length;
    expect(bytes).toBeLessThan(40_000);
  });
});
