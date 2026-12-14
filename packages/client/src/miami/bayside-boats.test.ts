import { expect, it } from 'vitest';
import { miamiToWorld } from '@game/shared';
import { harbourLayout } from '@game/shared/miami-crossings-code';
import { provideCoast } from './coast';
import { BaysideBoats } from './bayside-boats';

it('keeps the nearest hulls detailed, the basin occupied and the river unchanged', () => {
  provideCoast();
  const all = harbourLayout().boats;
  const boats = all.filter((b) => /^w95882015[2468]:/.test(b.id));
  const river = all.find((b) => !boats.includes(b))!;
  const basin = miamiToWorld(-5301.53, -412.34);
  const low = new BaysideBoats(all, true);
  const medium = new BaysideBoats(all, false);
  const p = miamiToWorld(-5289.3, -247.4);
  const d = (b: typeof river) => Math.hypot(b.x - p.x, b.z - p.z);
  for (const view of [low, medium]) {
    view.pick(basin.x, basin.z);
    expect(boats.filter((b) => view.level(b, 0, 90) === 'near')).toHaveLength(6);
    view.pick(p.x, p.z);
    expect(view.level(river, 10, 60)).toBe('near');
  }
  expect(boats.filter((b) => medium.level(b, d(b), 90) !== 'skip').length).toBeGreaterThanOrEqual(42);
  expect(boats.some((b) => low.level(b, d(b), 60) === 'skip')).toBe(true);
  medium.pick(basin.x - 450, basin.z);
  expect(boats.every((b) => medium.level(b, 120, 90) === 'skip')).toBe(true);
  expect(medium.level(river, 220, 90)).toBe('far');
});
