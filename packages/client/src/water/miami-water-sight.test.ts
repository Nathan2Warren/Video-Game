import { describe, expect, it, vi } from 'vitest';
import * as shared from '@game/shared';
import { provideCoast } from '../miami/coast';
import { dryMiamiGround } from './miami-water-sight';

provideCoast();

// A sight ray that missed the Lummus sidewalk collider reached the water plane here.
const sidewalk = shared.miamiToWorld(195.9171, -1014.2192);
const atlantic = shared.miamiToWorld(480, -1014.2192);
const level = shared.WATER_LEVEL;

function terrain({ x, z }: typeof sidewalk, height: number) {
  const field = shared.liveGroundField();
  const { tx, tz } = shared.tileAt(x, z);
  const key = shared.tileKey(tx, tz);
  const side = shared.MIAMI_TILE / field.step + 1;
  field.tiles.set(key, new Float32Array(side * side).fill(height));
  field.pending = (k) => !field.tiles.has(k);
  return { field, key };
}

describe('Miami water sight', () => {
  it('rejects a water hit under the dry Lummus sidewalk only while its tile is loaded', () => {
    const { field, key } = terrain(sidewalk, 1.08);
    const { x, z } = sidewalk;
    expect(dryMiamiGround(field, x, z, level)).toBe(true);
    // Keep a neighbouring tile loaded. A missing tile reads as datum 0, above sea level.
    field.tiles.set(key + 1, field.tiles.get(key)!);
    field.tiles.delete(key);
    expect(dryMiamiGround(field, x, z, level)).toBe(false);
  });

  it('keeps water visible until the real coast replaces the temporary hulls', () => {
    const { field } = terrain(sidewalk, 1.08);
    const ready = vi.spyOn(shared, 'miamiCoastReady').mockReturnValue(false);
    try {
      expect(dryMiamiGround(field, sidewalk.x, sidewalk.z, level)).toBe(false);
    } finally {
      ready.mockRestore();
    }
  });

  it.each([level - 1, level, level + 0.04])('keeps submerged and waterline samples visible at %f m', (height) => {
    const { field } = terrain(sidewalk, height);
    expect(dryMiamiGround(field, sidewalk.x, sidewalk.z, level)).toBe(false);
  });

  it('keeps the Atlantic visible even when its tile has high ground samples', () => {
    const { field } = terrain(atlantic, 1.08);
    const { x, z } = atlantic;
    expect(shared.miamiDistance(x, z)).toBeGreaterThan(0);
    expect(dryMiamiGround(field, x, z, level)).toBe(false);
  });
});
