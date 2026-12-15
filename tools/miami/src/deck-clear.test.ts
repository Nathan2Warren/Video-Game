/**
 * Street dressing kept off Miami's crossings (shared world/miami/deck-clear.ts; the 2026-12-13 report: palms planted
 * under a ramp grew their crowns up through the road). The rule on made-up decks, then every shipped tree, lamp and
 * furniture item against the real decks.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { MiamiDeckIndex, miamiDecks, type MiamiDeck } from '../../../packages/shared/src/world/miami/deck-clear';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_FURNITURE_KINDS, MIAMI_FURNITURE_ON_ROAD, MIAMI_FURNITURE_SPECS } from '../../../packages/shared/src/world/miami/street-furniture';
import { LAMP_ON_ROAD, MIAMI_LAMP_SPECS, MIAMI_LAMP_TYPES } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TREE_CROWN, MIAMI_TREE_DECK_MARGIN, MIAMI_TREE_ON_ROAD, MIAMI_TREE_SPECIES, MIAMI_TREE_SPECS } from '../../../packages/shared/src/world/miami/street-trees';
import { MIAMI_DATA_DIR } from './data';
import { deckClear } from './decks';

/** A straight 12 m wide deck along +x from 0 to 100, its road at `h`, all of one kind. */
const deck = (h: number, kind: MiamiDeck['kinds'][number]): MiamiDeck => ({
  points: [
    { x: 0, z: 0, h },
    { x: 100, z: 0, h },
  ],
  width: 12,
  depth: 2.2,
  kinds: [kind],
});

describe('deck clearance rule', () => {
  it('a palm under a 7 m ramp, or beside it with its crown over the road, clashes', () => {
    const d = new MiamiDeckIndex([deck(7, 'bridge')]);
    // Under the deck: a 10 m palm's top (10) is over the soffit (4.8).
    expect(d.clash(50, 0, 10, 0, 1, 4.5)).toBe(true);
    // 3 m out from the edge, its crown reaches 4.5 m: over the road.
    expect(d.clash(50, 9, 10, 0, 1, 4.5)).toBe(true);
    // 6 m out: clear.
    expect(d.clash(50, 12, 10, 0, 1, 4.5)).toBe(false);
  });

  it('something short enough fits under a high bridge, never inside an embankment', () => {
    expect(new MiamiDeckIndex([deck(12, 'bridge')]).clash(50, 0, 3, 0)).toBe(false);
    expect(new MiamiDeckIndex([deck(12, 'bridge')]).clash(50, 0, 10, 0)).toBe(true);
    expect(new MiamiDeckIndex([deck(3, 'land')]).clash(50, 0, 1, 0)).toBe(true);
    expect(new MiamiDeckIndex([deck(3, 'fill')]).clash(50, 5.9, 1, 0)).toBe(true);
  });

  it('where the crossing is down on the street, the street placement rules, but nothing asked off the road stands on it', () => {
    const d = new MiamiDeckIndex([deck(0.3, 'land')]);
    expect(d.clash(50, 9, 10, 0, 1, 4.5)).toBe(false);
    expect(d.clash(50, 0, 10, 0, 1, 4.5)).toBe(false);
    expect(d.clash(50, 0, 10, 0, 1, 4.5, -0.5)).toBe(true);
    expect(d.clash(50, 5.8, 10, 0, 1, 4.5, -0.5)).toBe(false);
  });
});

describe('shipped Miami dressing stays off the decks and ramps', () => {
  const { decks, groundY } = deckClear();
  const read = (f: string) => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, f), 'utf8'));
  const world = (r: number[]) => miamiToWorld(r[0]!, r[1]!);

  it('the decks cover every crossing', () => {
    expect(miamiDecks(MIAMI_CROSSINGS_DATA).length).toBeGreaterThan(20);
  });

  it('no tree stands on, under or through a deck', () => {
    const bad: string[] = [];
    for (const r of read('street-trees.json').trees as number[][]) {
      const w = world(r);
      const model = MIAMI_TREE_SPECS[MIAMI_TREE_SPECIES[r[3]!]!].model;
      // The file rounds positions to 1 cm and heights to 0.1 m: held to the rule less that.
      if (decks.clash(w.x, w.z, r[4]! - 0.05, groundY(w.x, w.z), MIAMI_TREE_DECK_MARGIN - 0.02, MIAMI_TREE_CROWN[model] - 0.02, MIAMI_TREE_ON_ROAD - 0.02)) bad.push(`${w.x.toFixed(1)},${w.z.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });

  it('no lamp post stands in a deck or reaches one', () => {
    const bad: string[] = [];
    for (const r of read('street-lights.json').lamps as number[][]) {
      const w = world(r);
      const spec = MIAMI_LAMP_SPECS[MIAMI_LAMP_TYPES[r[3]!]!];
      if (decks.clash(w.x, w.z, spec.height, groundY(w.x, w.z), 0, spec.arm, LAMP_ON_ROAD - 0.02)) bad.push(`${w.x.toFixed(1)},${w.z.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });

  it('no furniture stands in a deck or reaches one (the mapped stops stand where they are mapped)', () => {
    const bad: string[] = [];
    for (const r of read('street-furniture-poses.json').items as number[][]) {
      if (r[5]) continue;
      const w = world(r);
      const spec = MIAMI_FURNITURE_SPECS[MIAMI_FURNITURE_KINDS[r[3]!]!];
      if (decks.clash(w.x, w.z, spec.height, groundY(w.x, w.z), 0, 0, MIAMI_FURNITURE_ON_ROAD - 0.02)) bad.push(`${w.x.toFixed(1)},${w.z.toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });
});
