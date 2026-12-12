/**
 * The shipped street lights and street trees stand clear of the hero hotels and their sites (#1440, #1445 against
 * MI5): no lamp post among a café's tables or hugging a hero's wall, no street tree through a terrace or a pool deck.
 * Their placements skip heroKeepOut's points (tools/miami/src/street-lights.ts, street-trees.ts); the mapped
 * OpenStreetMap lamps and trees stay where they were mapped and are not checked.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { heroKeepOut } from '../../../packages/shared/src/world/miami/hero-solids';
import { MIAMI_DATA_DIR } from './data';

const read = (name: string) => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name), 'utf8'));

describe('street lights and street trees keep off the hero hotels', () => {
  const keepOut = heroKeepOut();
  const on = (x: number, z: number) => {
    const w = miamiToWorld(x, z);
    return keepOut(w.x, w.z);
  };

  it('places no unmapped street light on a hero or its site', () => {
    const doc = read('street-lights.json') as { meta: { columns: string[] }; lamps: number[][] };
    const mapped = doc.meta.columns.indexOf('mapped');
    const bad = doc.lamps.filter((r) => r[mapped] !== 1 && on(r[0]!, r[1]!)).map((r) => `${r[0]},${r[1]}`);
    expect(bad).toEqual([]);
  });

  it('plants no unmapped street tree on a hero or its site', () => {
    const doc = read('street-trees.json') as { meta: { columns: string[]; sources_enum: string[] }; trees: number[][] };
    const source = doc.meta.columns.indexOf('source');
    const osm = doc.meta.sources_enum.indexOf('mapped');
    expect(source).toBeGreaterThan(-1);
    const bad = doc.trees.filter((r) => r[source] !== osm && on(r[0]!, r[1]!)).map((r) => `${r[0]},${r[1]}`);
    expect(bad).toEqual([]);
  });
});
