import { expect, it } from 'vitest';
import { checkFacade, heroColliders, placeFacade, placeFootprint, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { loadBuildings, readLocal } from './data';
import { southeastFinancial } from './southeast-financial';
import { heroFootprints } from './hero-footprints';

it('bakes only the surveyed Fiscal Center plate, steps and low roof enclosure (#1281)', () => {
  const source = loadBuildings();
  const doc = readLocal<FacadeRecord>('facades/southeast-financial-center.json');
  expect(doc).toEqual(southeastFinancial());
  const record = placeFacade(doc);
  const foot = placeFootprint(heroFootprints(source.items).items.find(b => b.id === record.buildingId)!);
  const tower = source.items.find(b => b.id === record.buildingId)!;
  expect(foot.roofM).toBe(233.28);
  expect(tower.destructible).toBe(false);
  expect(checkFacade(record, foot.outline, foot.roofM)).toEqual([]);
  const solids = heroColliders(record, foot);
  expect(Math.max(...solids.map(s => s.y1))).toBeCloseTo(foot.roofM, 4);
  expect([...new Set([record.floors, ...record.volumes!.map(v => v.floors)])].sort()).toEqual([43, 45, 48, 50, 53, 55]);
  const parts = ['pt-w1105085923', 'pt-w1105085924'].map(id => source.parts.find(p => p.id === id)!);
  expect(parts.map(p => p.roofM)).toEqual([233.05, 232.77]);
  for (const [i, survey] of [tower, ...parts].entries()) {
    const shape = i ? record.volumes![i - 1]!.outline! : foot.outline;
    expect(shape).toHaveLength(survey.outline.length);
    survey.outline.forEach(([x, z], j) => {
      const pt = shape[j]!;
      expect(Math.hypot(pt[0] - x, pt[1] - z)).toBeLessThan(0.5);
    });
  }
});
