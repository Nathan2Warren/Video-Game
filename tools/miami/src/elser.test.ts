import { describe, expect, it } from 'vitest';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { edgeFrames, pointInRing, shaftProvenance } from '../../../packages/shared/src/world/miami/tower-record';
import { readPlaced, type Pt } from './data';
import { loadTowerInputs, towerEntries, towerPrisms } from './towers';

const id = 'dt-w952486637';
const south = 'dt-w952486636';
const key = 'elser-hotel-and-residences';
const data = loadTowerInputs();
const entries = towerEntries(data);
const entry = entries.find((e) => e.id === id)!;
const row = data.landmarks.find((r) => r.key === key)!;
const item = data.buildings.find((b) => b.id === id)!;
const parts = data.parts.filter((p) => p.buildingId === id);
const buildingIndex = data.blockout.ids.indexOf(id);
const solids = towerPrisms(data.blockout, buildingIndex, item, parts, data.levelM, data.podiumRoofs);

describe('The Elsewhere, NE 5th Street (#1457)', () => {
  it('keeps the original footprint and site on NE 5th and one named tower with its existing low annex', () => {
    expect(row).toMatchObject({ buildingId: id, gameName: 'The Elsewhere Hotel & Residences', gameNamePending: null });
    expect(data.landmarks.filter((l) => l.gameName === row.gameName)).toHaveLength(1);
    expect(entries.filter((e) => e.id === id || e.key === key)).toEqual([entry]);
    expect(entries.filter((e) => e.id === south)).toMatchObject([{ of: id, podium: { tiers: [{ y1: 9.4 }] } }]);
    expect(data.records.has(south)).toBe(false);
    expect(solids[0]!.ring).toHaveLength(16);
    expect(pointInRing(solids[0]!.ring, ...row.site!)).toBe(true);
    const canopy = entry.podium.canopies.find((c) => c.text === 'THE ELSEWHERE')!;
    const front = edgeFrames(solids[0]!.ring)[canopy.edge]!;
    expect(front.nz).toBeLessThan(-0.98);
    expect(entry.podium.tiers[0]!.faces[canopy.edge]).toBe('L');
    const u = (canopy.u0 + canopy.u1) / 2;
    const x = front.ax + u * front.dx, z = front.az + u * front.dz;
    const streets = readPlaced<{ items: { name?: string; points: Pt[] }[] }>('streets.json');
    const distances = streets.items.filter((s) => s.name === 'Northeast 5th Street').flatMap(({ points }) =>
      points.slice(1).map(([bx, bz], i) => {
        const [ax, az] = points[i]!;
        const dx = bx - ax, dz = bz - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - ax - t * dx, z - az - t * dz);
      }));
    expect(Math.min(...distances)).toBeLessThan(45);
  });

  it('resolves a walkable terrace, folded slab and solid cap within the completed architectural height', () => {
    expect(row).toMatchObject({ yearBuilt: 2022, publishedHeightM: 174.65, publishedHeightType: 'CVU architectural' });
    expect(item).toMatchObject({ roofSource: 'published', roofM: row.publishedHeightM, levels: 49 });
    const top = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      return Math.max(...solids.filter((s) => pointInRing(s.ring, p.x, p.z)).map((s) => s.top));
    };
    expect(top(-5724, -395)).toBe(6.8); // South return within this footprint.
    expect(top(-5730, -410)).toBe(37.9); // Open deck in the eastern notch.
    expect(top(-5752, -427)).toBeCloseTo(174.65, 0);
    expect(Math.max(...solids.map((s) => s.top))).toBeLessThanOrEqual(174.65);
    const hotel = entry.shafts!.find((s) => !s.part)!;
    expect(hotel).toMatchObject({ use: 'hotel', skin: 'ribbon', type: 'blade-slab', fromM: 57.3, roofM: 169.3, floors: 32 });
    expect(shaftProvenance(hotel, 'floors')).toBe('published');
    const cap = entry.shafts!.find((s) => s.part === 'pt-elser-cap')!;
    expect(cap.faces).toEqual([expect.stringMatching(/^S+$/)]);
    expect(cap.fromM).toBe(hotel.roofM);
    // A solid part above its own datum is clipped as a rooftop enclosure by shaftPrisms.
    expect(cap.roofM).toBe(row.publishedHeightM);
    const capIndex = data.blockout.buildingPrism[buildingIndex]! + cap.prisms[0]![0];
    expect(cap.roofM).toBeGreaterThanOrEqual(data.blockout.prismTop[capIndex]!);
    expect(hotel.faces).toEqual(['P'.repeat(solids[hotel.prisms[0]![0]]!.ring.length)]);
    expect(entry.shafts!.find((s) => s.part === 'pt-elser-lounge')).toMatchObject({ skin: 'curtain', fromM: 44.5, roofM: 57.3, floors: 3 });
  });

  it('limits light gray to the thin floor lines and keeps the glass dark and the roof white', () => {
    const hotel = entry.shafts!.find((s) => !s.part)!;
    // A projected solid guard would repeat the lip colour across the entire rail.
    expect(hotel).toMatchObject({
      rail: 'none', depthM: 0, bandM: 0.15, floorM: 3.5,
      colours: { frame: '#a4abb0', glass: '#020d23', spandrel: '#16283b' },
    });
    expect(shaftProvenance(hotel, 'rail')).toBe('estimated');
    expect(entry.shafts!.find((s) => s.part === 'pt-elser-cap')!.colours.frame).toBe('#ffffff');
  });
});
