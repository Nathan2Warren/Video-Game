import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BAYFRONT_FILE, bayfrontGroundSource } from './bayfront-ground';

it('ships only the samples the Bayfront colliders read from the current DEM', () => {
  expect(readFileSync(BAYFRONT_FILE, 'utf8'), 'Run pnpm miami:bayfront then pnpm miami:hash').toBe(bayfrontGroundSource());
});
