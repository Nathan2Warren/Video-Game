import { describe, expect, it } from 'vitest';
import { miamiToWorld } from '@game/shared';
import { treeRecordsOf } from '@game/shared/miami-tables';
import { auditPavement } from './pavement-audit';
import { treeWells, wellFoot } from './tree-wells';

const { plants, candidates, omitted } = await auditPavement();
function at(u: number, v: number) {
  const p = miamiToWorld(u, v);
  return plants.find(t => Math.hypot(t.x - p.x, t.z - p.z) < 0.02);
}

describe('Miami planting on the finished walking surfaces (#2024)', () => {
  it('keeps the three repaired sites clear on the decoded district tables', () => {
    // #2020: not just the southwest junction. The entire plaza retains
    // its planted lawn openings. #2022: keep the mapped connector palm.
    expect(plants.filter(t => t.source === 'park' && t.paths.has('Bayfront pedestrian plazas'))).toEqual([]);
    expect(at(-5512.15, -82.65)).toMatchObject({ source: 'mapped' });
    expect(at(-5512.15, -82.65)?.paths.size).toBe(0);
    expect(at(-5635.73, -1063.39)).toMatchObject({ source: 'mapped', species: 'royal' });
    expect(at(-5635.73, -1063.39)?.paths.size).toBe(0);
    // #2023: inspect all arms, even for a trunk that has a tree well.
    for (const [x, z] of [[-191.56, 1004.65], [86.36, 1132.39]] as const) {
      const p = miamiToWorld(x, z);
      const row = plants.filter(t => t.source === 'street' && Math.hypot(t.x - p.x, t.z - p.z) < 14);
      expect(row.length).toBeGreaterThanOrEqual(4);
      expect(row.filter(t => t.paths.size)).toEqual([]);
    }
  });

  it('keeps the Ferré hedge in the park and leaves the waterfront paving open', () => {
    expect(omitted).toBeGreaterThan(0);
    expect(plants.some(t => t.source === 'hedge' && t.paths.has('Ferré Park walks'))).toBe(false);
    expect(at(-5371.23, -1039.19)?.source).toBe('hedge');
    expect(at(-5313.97, -87.72)).toMatchObject({ source: 'mapped', bed: 'flush well' });
    expect(at(-5313.97, -87.72)?.paths.has('Bayfront Baywalk')).toBe(true);
  });

  it('keeps the Riverwalk, Key, Worldcenter and South of Fifth junctions open', () => {
    for (const [u, v] of [[-6148.81, 520.61], [-5155.06, 599.43], [-5989.06, -889.85], [84.68, 1072.37]] as const) {
      const p = miamiToWorld(u, v);
      const row = plants.filter(t => t.source === 'street' && Math.hypot(t.x - p.x, t.z - p.z) < 6);
      expect(row.length).toBeGreaterThan(0);
      expect(row.filter(t => t.paths.size > 1)).toEqual([]);
    }
    expect(at(-6147.6, 522.33)?.paths.size).toBe(0);
    expect(at(-5155.1, 597.33)?.paths.size).toBe(0);
    expect(candidates.every(t => t.url.includes(`?at=${t.x},${t.z}&`))).toBe(true);
  });

  it('preserves raised Lincoln Road beds and puts a well under the shop row', () => {
    expect(plants.some(t => t.bed === 'Lincoln Road planter' && t.source === 'street')).toBe(true);
    expect(at(-301.3, -1777.52)?.bed).toBe('flush well');
  });

  it('seats mapped rows and the broad paseo plantings while preserving their position', () => {
    for (const [u, v] of [[-5549.74, 98.44], [-5738.67, -672.65], [-19.29, -10.39]] as const) {
      expect(at(u, v)).toMatchObject({ source: 'mapped', bed: 'flush well' });
    }
    for (const [u, v] of [[-6054.47, 592.54], [-5220.39, 929.28], [-64.05, -1359.14]] as const) {
      expect(at(u, v)).toMatchObject({ source: 'street', bed: 'flush well' });
    }
  });

  it('follows Ocean Drive’s widened parking edges without claiming the adjacent landscaping', () => {
    expect(at(5.64, -59.12)?.sidewalks.size).toBeGreaterThan(0);
    expect(at(219.67, -1277.78)?.sidewalks.size).toBe(0);
  });

  it('rotates the soil with the off-centre base of a scaled oak', () => {
    const row = { x: 2, z: 3, species: 'oak', source: 'mapped', height: 13.39, lean: 0, leanYaw: 0, yaw: Math.PI / 2, solid: false };
    const bed = wellFoot(treeRecordsOf([row]), 0);
    expect(bed.x).toBeCloseTo(3.03);
    expect(bed.z).toBeCloseTo(3.584);
    expect(bed.radius).toBeGreaterThan(1);
  });

  it('draws only nearby ground wells, leaving raised decks to their own panels', () => {
    const p = miamiToWorld(-5155.1, 597.33);
    const row = { ...p, species: 'royal', source: 'street', height: 12, lean: 0, leanYaw: 0, yaw: 0, solid: false };
    const r = treeRecordsOf([row, { ...row, x: p.x + 2 }]);
    const wells = treeWells({ ...r, wells: [0, 1] }, null, x => x > p.x + 1)!;
    expect(wells.pick(p.x, p.z)).toBe(28);
    expect(wells.mesh.geometry.drawRange.count).toBe(84);
    expect(wells.pick(p.x + 150, p.z)).toBe(0);
    expect(wells.mesh.visible).toBe(false);
    wells.mesh.material.dispose();
    wells.mesh.geometry.dispose();
  });
});
