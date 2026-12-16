import { frost, FROST_PRISM_COUNT } from './frost';
import type { MassingSink } from './massing-builder';
import { pamm, PAMM_PRISM_COUNT } from './pamm';

/**
 * Museum Park's two museums share one OSM building (shared world/miami/museum-park.ts MUSEUM_PARK_BUILDING): its last
 * prisms are their colliders, Frost's then PAMM's (museumParkPrisms), and frost.ts and pamm.ts draw them in its massing.
 */
export const MUSEUM_PARK_PRISM_COUNT = FROST_PRISM_COUNT + PAMM_PRISM_COUNT;

/** Draws both museums (the building's base at y `base`) into a tile's massing arrays. */
export function museumPark(out: MassingSink, base: number) {
  const light = frost(out, base);
  pamm(out, base);
  return light.mesh();
}
