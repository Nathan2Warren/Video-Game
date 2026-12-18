/**
 * Miami's street trees and palms (#1445): the shipped assets/miami/street-trees.json is exactly the shared placement's
 * output (miamiTreePoses, re-run here), and the placement keeps the ticket's rules: every mapped tree at its place, no
 * default tree near one, street pits clear of footprints, carriageways, lamps, crossings and stops, Brickell Avenue's
 * royal palm rows, planting density from the hint and never from points, heights per species.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heroKeepOut } from '../../../packages/shared/src/world/miami/hero-solids';
import { OD_CAFE } from '../../../packages/shared/src/world/miami/ocean-drive-cafes';
import { oceanDriveWestClearance } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { MIAMI_CELL, miamiCellKey, miamiCellOf } from '../../../packages/shared/src/world/miami/grid';
import { Footprints, PointGrid, SegGrid, segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import {
  MIAMI_DEFAULT_DENSITY,
  MIAMI_PLANTING,
  MIAMI_TREE_CROSSWALK_CLEAR,
  MIAMI_TREE_DECK_MARGIN,
  MIAMI_TREE_ON_ROAD,
  MIAMI_TREE_KERB_SETBACK,
  MIAMI_TREE_LAMP_CLEAR,
  MIAMI_TREE_MAPPED_CLEAR,
  MIAMI_TREE_SPECS,
  MIAMI_TREE_STOP_CLEAR,
  MIAMI_TRUNK_RADIUS,
} from '../../../packages/shared/src/world/miami/street-trees';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { computeStreetTrees, formatStreetTrees, placeStreetTrees, STREET_TREES_FILE, streetTreesInput } from './street-trees';

const input = streetTreesInput();
const trees = placeStreetTrees(input);
const mapped = trees.filter((t) => t.source === 'mapped');
const street = trees.filter((t) => t.source === 'street');

describe('Miami street trees (#1445)', () => {
  it('ships exactly what the shared placement makes, and the placement is the same twice', () => {
    const again = placeStreetTrees(streetTreesInput());
    expect(readFileSync(STREET_TREES_FILE, 'utf8')).toBe(formatStreetTrees(computeStreetTrees(again)));
    expect(again.length).toBe(trees.length);
    expect(again.every((t, i) => t.x === trees[i]!.x && t.z === trees[i]!.z && t.species === trees[i]!.species && t.height === trees[i]!.height && t.yaw === trees[i]!.yaw)).toBe(true);
  });

  it('stands every OpenStreetMap tree clear of the crossings within 0.1 m of its place, with no default tree within 4 m of one', () => {
    expect(input.mapped.length).toBe(3542);
    // In file order; the ones left out stand under or by a crossing's deck or ramp (deck-clear.ts: their crowns would
    // come through it), so even the tallest, widest tree there would clash.
    let j = 0;
    const dropped: string[] = [];
    for (const [x, z] of input.mapped) {
      if (j < mapped.length && Math.hypot(mapped[j]!.x - x, mapped[j]!.z - z) < 0.1) j++;
      else {
        dropped.push(`${x.toFixed(1)},${z.toFixed(1)}`);
        expect(input.decks!.clash(x, z, 22, input.groundY!(x, z), MIAMI_TREE_DECK_MARGIN, 5.5, MIAMI_TREE_ON_ROAD), `${x},${z}`).toBe(true);
      }
    }
    expect(j).toBe(mapped.length);
    expect(dropped.length).toBeLessThan(150);
    const grid = new PointGrid(8);
    for (const m of mapped) grid.add(m.x, m.z);
    // (Lummus Park's clump mates stand round their mapped palm by design: lummus.test.ts checks them.)
    const near = trees.filter((t) => t.source !== 'mapped' && t.source !== 'lummus' && grid.any(t.x, t.z, MIAMI_TREE_MAPPED_CLEAR));
    expect(near.length).toBe(0);
  });

  it.each([
    { x: 4308.44, z: -7183.35, count: 4, ways: ['w117915449', 'w293376011'] },
    { x: 4586.36, z: -7055.61, count: 5, ways: ['w266301726', 'w293376011', 'w810116898'] },
  ])('keeps the South Pointe palm row off every arm of the junction near $x, $z (#2023)', ({ x, z, count, ways }) => {
    const paths = input.streets.filter((s) => s.osm && ways.includes(s.osm));
    expect(paths).toHaveLength(ways.length);
    const row = street.filter((t) => Math.hypot(t.x - x, t.z - z) < 14);
    expect(row).toHaveLength(count);
    expect(row.filter((t) => t.species === 'coconut')).toHaveLength(3);
    for (const tree of row) {
      for (const path of paths) {
        for (let i = 1; i < path.points.length; i++) {
          const distance = segDistance(tree.x, tree.z, ...path.points[i - 1]!, ...path.points[i]!);
          expect(distance - path.widthM / 2, `${tree.x}, ${tree.z} by ${path.osm}`).toBeGreaterThan(MIAMI_TRUNK_RADIUS);
        }
      }
    }
  });

  it('leaves a passing lane between Ocean Drive’s west-side trunks and the hotel steps', () => {
    const blocks = heroKeepOut(undefined, OD_CAFE.kerbside.clear + MIAMI_TRUNK_RADIUS, 2.2);
    const pits = street.filter((t) => oceanDriveWestClearance(t.x, t.z) <= MIAMI_TREE_KERB_SETBACK + 0.05);
    expect(pits.length).toBeGreaterThan(50);
    for (const t of pits) expect(blocks(t.x, t.z), `tree at ${t.x}, ${t.z}`).toBe(false);
  });

  it('keeps street pits in the furniture band, out of footprints, carriageways, crosswalk landings, stops and clear of lamps', () => {
    const d = input.blockout;
    const asphalt = new SegGrid(16);
    for (let i = 0; i < d.streetKind.length; i++) {
      if (d.streetKind[i] !== 0) continue;
      const half = d.streetWidth[i]! / 2;
      for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) asphalt.add(d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!, half, half + 2);
    }
    const footprints = new Footprints(d);
    const lamps = new PointGrid(8);
    for (const [x, z] of input.lamps) lamps.add(x, z);
    const landings = new PointGrid(8);
    for (const s of input.streets) {
      if (s.subclass !== 'crosswalk' && s.subclass !== 'driveway') continue;
      for (const p of [s.points[0]!, s.points[s.points.length - 1]!]) landings.add(p[0], p[1]);
    }
    const stops = new PointGrid(8);
    for (const p of input.furniture.points) {
      if (p.kind === 'street-lamp') continue;
      const w = miamiToWorld(p.x, p.z);
      stops.add(w.x, w.z);
    }
    let bad = 0;
    for (const t of street) {
      let edge = Infinity;
      for (const i of asphalt.near(t.x, t.z)) edge = Math.min(edge, asphalt.clearance(i, t.x, t.z));
      if (edge < 0.25) bad++;
      if (footprints.inside(t.x, t.z)) bad++;
      if (lamps.any(t.x, t.z, MIAMI_TREE_LAMP_CLEAR)) bad++;
      if (landings.any(t.x, t.z, MIAMI_TREE_CROSSWALK_CLEAR)) bad++;
      if (stops.any(t.x, t.z, MIAMI_TREE_STOP_CLEAR)) bad++;
    }
    expect(bad).toBe(0);
    // The pits stand the setback from their own street's kerb: most street trees are within 0.3 m of it from some street.
    const byId = new Map(input.streets.map((s) => [s.id, s] as const));
    let banded = 0;
    for (const t of street.slice(0, 2000)) {
      for (const s of byId.values()) {
        if (Math.abs(s.points[0]![0] - t.x) > 600) continue;
        let dmin = Infinity;
        for (let i = 1; i < s.points.length; i++) dmin = Math.min(dmin, segDistance(t.x, t.z, s.points[i - 1]![0], s.points[i - 1]![1], s.points[i]![0], s.points[i]![1]));
        if (Math.abs(dmin - (s.widthM / 2 + MIAMI_TREE_KERB_SETBACK)) < 0.3) {
          banded++;
          break;
        }
      }
    }
    expect(banded / 2000).toBeGreaterThan(0.9);
  });

  it('lines Brickell Avenue (streetscape-09) with royal palm rows on both kerbs', () => {
    const sec = input.furniture.sections.find((s) => s.id === 'streetscape-09')!;
    const ids = new Set(sec.streetIds);
    const lines = input.streets.filter((s) => ids.has(s.id));
    const along = trees.filter((t) => t.source !== 'park' && lines.some((s) => s.points.some((p, i) => i > 0 && segDistance(t.x, t.z, s.points[i - 1]![0], s.points[i - 1]![1], p[0], p[1]) < s.widthM / 2 + 3)));
    const royal = along.filter((t) => t.species === 'royal');
    expect(royal.length).toBeGreaterThan(150);
    expect(royal.length / along.length).toBeGreaterThan(0.75);
    // Both sides: the trees' side of their nearest centreline splits.
    let left = 0;
    let right = 0;
    for (const t of royal.filter((r) => r.source === 'street')) {
      let best = Infinity;
      let side = 0;
      for (const s of lines) {
        for (let i = 1; i < s.points.length; i++) {
          const [a, b] = [s.points[i - 1]!, s.points[i]!];
          const dd = segDistance(t.x, t.z, a[0], a[1], b[0], b[1]);
          if (dd < best) {
            best = dd;
            side = Math.sign((b[0] - a[0]) * (t.z - a[1]) - (b[1] - a[1]) * (t.x - a[0]));
          }
        }
      }
      if (side > 0) left++;
      else right++;
    }
    expect(Math.min(left, right)).toBeGreaterThan(30);
    // The median: Brickell is two carriageways, and the palms on their inner kerbs stand between them.
    const dist = (t: { x: number; z: number }, s: (typeof lines)[number]) => Math.min(...s.points.slice(1).map((p, i) => segDistance(t.x, t.z, s.points[i]![0], s.points[i]![1], p[0], p[1])));
    const median = royal.filter((t) => t.source === 'street' && lines.filter((s) => dist(t, s) < 15).length >= 2);
    expect(median.length).toBeGreaterThan(30);
  });

  it('sizes every tree within its species range, the royal palms upright', () => {
    for (const t of trees) {
      const s = MIAMI_TREE_SPECS[t.species];
      expect(t.height).toBeGreaterThanOrEqual(s.height[0]);
      expect(t.height).toBeLessThanOrEqual(s.height[1]);
      expect(t.lean).toBeLessThanOrEqual(s.lean + 1e-9);
    }
    expect(MIAMI_TREE_SPECS.royal.lean).toBeLessThan((3 * Math.PI) / 180);
  });

  it('plants areas from the density hint, never past the class maximum, and never at a source point (provenance)', () => {
    // Per cell, the planted trees are at most the hint times the densest class's maximum over the cell (one spare).
    const perCell = new Map<number, number>();
    for (const t of trees) {
      if (t.source !== 'park') continue;
      const c = miamiCellOf(t.x, t.z);
      const k = miamiCellKey(c.cx, c.cz);
      perCell.set(k, (perCell.get(k) ?? 0) + 1);
    }
    const densest = Math.max(...Object.values(MIAMI_PLANTING).filter((p) => p.source === 'park').map((p) => p.perM2));
    for (const [k, n] of perCell) expect(n).toBeLessThanOrEqual(Math.ceil((input.density.get(k) ?? MIAMI_DEFAULT_DENSITY) * densest * MIAMI_CELL * MIAMI_CELL) + 2);
    // A placed tree's position never equals an input point it didn't come from (the density cells' centres included).
    const points = new Set<string>();
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    for (const [x, z] of input.mapped) points.add(key(x, z));
    for (const t of trees) if (t.source !== 'mapped') expect(points.has(key(t.x, t.z))).toBe(false);
    expect(trees.filter((t) => t.source === 'park').length).toBeGreaterThan(1000);
    expect(trees.filter((t) => t.species === 'seagrape').length).toBeGreaterThan(100);
    expect(trees.filter((t) => t.source === 'yard').length).toBeGreaterThan(1000);
  });
});
