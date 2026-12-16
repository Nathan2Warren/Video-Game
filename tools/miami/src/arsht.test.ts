import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CARNIVAL_AXIS } from '../../../packages/shared/src/world/miami/arsht';
import { arshtJson } from './arsht';
import { readLocal } from './data';

it('keeps the Arsht generator current and takes the bridge route from OSM w199543159 (#1478)', () => {
  expect(readFileSync(new URL('../../../assets/miami/arsht.json', import.meta.url), 'utf8')).toBe(arshtJson());
  const streets = readLocal<{ items: { osm: string; points: number[][] }[] }>('streets.json');
  expect(CARNIVAL_AXIS).toEqual(streets.items.find((s) => s.osm === 'w199543159')!.points);
});
