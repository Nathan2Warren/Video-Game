import { describe, expect, it } from 'vitest';
import { segDistance } from '../../../packages/shared/src/world/miami/street-furniture';
import { edgeFrames, pointInRing, shaftProvenance } from '../../../packages/shared/src/world/miami/tower-record';
import { readPlaced, type Pt } from './data';
import { loadTowerInputs, towerEntries, towerPrisms } from './towers';

const data = loadTowerInputs();
const entries = towerEntries(data);
const boulevard = readPlaced<{ items: { name?: string; points: Pt[] }[] }>('streets.json').items.filter((s) => s.name === 'Biscayne Boulevard');

// South to north. Controls are NOAA part roofs above the base, distinct from architectural heights.
const controls = [
  ['marina-blue', 'dt-w319427739', 'pt-w1105396197', 182.95, '888'],
  ['900-biscayne-bay', 'dt-w319427738', 'pt-w992533619', 197.36, '900'],
  ['ten-museum-park', 'dt-w237435619', 'pt-w992524265', 161.08, '1040'],
  ['marquis', 'dt-w483326775', 'pt-w992530819', 212.88, '1100'],
] as const;

describe('Biscayne Boulevard at Museum Park (#1456)', () => {
  it.each(controls)('%s keeps its surveyed prisms and a numbered entrance on the boulevard', (key, id, part, roof, address) => {
    const owners = entries.filter((e) => e.id === id);
    expect(owners).toHaveLength(1);
    const entry = owners[0]!;
    expect(entry.key).toBe(key);
    const building = data.buildings.find((b) => b.id === id)!;
    const parts = data.parts.filter((p) => p.buildingId === id);
    const prisms = towerPrisms(data.blockout, data.blockout.ids.indexOf(id), building, parts, data.levelM, data.podiumRoofs);
    const landmark = data.landmarks.find((l) => l.key === key)!;
    expect(landmark.buildingId).toBe(id);
    expect(pointInRing(building.outline, ...landmark.site!)).toBe(true);
    expect(landmark.yearBuilt).toBeLessThanOrEqual(2021);
    expect(parts.find((p) => p.id === part)).toMatchObject({ roofM: roof, roofSource: 'lidar-2021' });

    const { tiers, canopies } = entry.podium;
    expect(entry.shafts).toHaveLength(1);
    const shaft = entry.shafts![0]!;
    const owned = [...tiers.map((t) => t.prism), ...shaft.prisms.map(([k]) => k)];
    expect(owned.sort((a, b) => a - b)).toEqual(prisms.map((p) => p.k));
    const main = shaft.prisms.findIndex(([k]) => prisms[k]!.part?.id === part);
    expect(main).toBeGreaterThanOrEqual(0);
    const frames = edgeFrames(prisms[shaft.prisms[main]![0]]!.ring);
    expect(frames.some((f, i) => f.nx > 0.5 && shaft.faces[main]![i] === 'F')).toBe(true);
    expect(shaftProvenance(shaft, 'roofM')).toBe('measured');
    expect(Math.abs(shaft.roofM - roof)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...prisms.map((p) => p.top))).toBeLessThanOrEqual(landmark.publishedHeightM!);
    expect(Math.abs(shaft.roofM / shaft.floorM - landmark.facade!.floors!)).toBeLessThanOrEqual(1);
    expect(shaft.use).toBe('residential');
    expect(entry.crown?.wave).toBeUndefined();
    expect(entry.night).toBeUndefined();

    const base = tiers[0]!;
    expect(base.y1).toBe(shaft.fromM);
    expect(base.faces.match(/L/g)).toHaveLength(1);
    const edge = base.faces.indexOf('L');
    expect(canopies.filter((c) => c.text)).toMatchObject([{ tier: 0, edge, text: address }]);
    const face = edgeFrames(prisms[base.prism]!.ring)[edge]!;
    expect(face.nx).toBeGreaterThan(0.95);
    const x = face.ax + face.dx * face.len / 2, z = face.az + face.dz * face.len / 2;
    expect(boulevard.some(({ points }) => points.some((p, i) => i > 0 && segDistance(x, z, ...points[i - 1]!, ...p) <= 45))).toBe(true);
  });

  it('keeps both Marina heights, wider turquoise bays, projecting grid and thin dark-slab balconies distinct', () => {
    const tower = (key: string) => entries.find((e) => e.key === key)!;
    const marina = tower('marina-blue'), marquis = tower('marquis');
    const sail = marina.shafts![0]!;
    expect(sail).toMatchObject({ type: 'sail', skin: 'ribbon', rail: 'glass' });
    const first = data.blockout.buildingPrism[data.blockout.ids.indexOf(marina.id)]!;
    const tops = sail.prisms.map(([k]) => data.blockout.prismTop[first + k]!);
    expect(tops.sort((a, b) => b - a)).toEqual([expect.closeTo(182.95, 0), expect.closeTo(164.36, 0)]);
    const wide = tower('900-biscayne-bay').shafts![0]!, grid = tower('ten-museum-park').shafts![0]!;
    expect(wide).toMatchObject({ type: 'stadium-condo', skin: 'fins', colours: { glass: '#2bc5b6' } });
    expect(wide.finM).toBeGreaterThan(grid.finM);
    expect(grid).toMatchObject({ type: 'chamfer-slab', skin: 'fins' });
    expect(grid.depthM).toBeGreaterThanOrEqual(0.6);
    expect(marquis.shafts).toMatchObject([{ type: 'blade-slab', skin: 'ribbon', rail: 'glass', colours: { glass: '#354c65' } }]);
    expect(marquis.podium.tiers).toMatchObject([{ y1: 38.3 }, { y1: 44.6 }]);
  });
});
