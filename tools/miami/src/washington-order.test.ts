import { expect, it } from 'vitest';
import { readLocal, type Pt } from './data';

it('orders the Washington Avenue sites from 10th to 17th and puts the museum east of both carriageways', () => {
  const { items } = readLocal<{ items: { key: string; site: Pt }[] }>('landmarks.json');
  const sites = new Map(items.map((item) => [item.key, item.site]));
  const [x, z] = sites.get('wolfsonian')!;
  const { places } = readLocal<{ places: { category: string; buildingId: string; z: number }[] }>('places.json');
  // Both mapped diner storefronts share Twirl's lot. No separate diner landmark key yet.
  const diners = places.filter((p) => p.buildingId === 'sb-w827412345' && p.category === 'diner');
  expect(diners.length).toBeGreaterThan(0);
  const north = ['miami-beach-police-hq', 'old-city-hall', 'm2', 'miami-beach-post-office', 'fillmore'];
  for (const diner of diners) {
    const zs = [z, sites.get('twist')![1], diner.z, ...north.map((key) => sites.get(key)![1])];
    for (let j = 1; j < zs.length; j++) expect(zs[j]!).toBeLessThan(zs[j - 1]!);
  }

  const streets = readLocal<{ items: { name?: string; class: string; points: Pt[] }[] }>('streets.json');
  const lanes: number[] = [];
  for (const street of streets.items) {
    if (street.name !== 'Washington Avenue' || street.class !== 'secondary') continue;
    const points = street.points;
    for (let j = 1; j < points.length; j++) {
      const [ax, az] = points[j - 1]!;
      const [bx, bz] = points[j]!;
      if ((az > z) !== (bz > z)) lanes.push(ax + (bx - ax) * (z - az) / (bz - az));
    }
  }
  expect(lanes).toHaveLength(2);
  expect(x).toBeGreaterThan(Math.max(...lanes));
});
