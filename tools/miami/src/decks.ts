/**
 * The crossings' decks and ramps for the street placements (lamps, trees, furniture: shared world/miami/deck-clear.ts),
 * and the ground the client stands their items on (miami-view.ts: groundFieldOf(MIAMI_LANDS); the datum until the real
 * ground lands, #1217). Not the DEM table (assets/miami/ground/): its LiDAR ground takes a ramp's embankment for ground,
 * so a ramp would read as down on the street and keep the lamps standing in it.
 */
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { MiamiDeckIndex, miamiDecks } from '../../../packages/shared/src/world/miami/deck-clear';
import { groundFieldOf, miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';

export function deckClear(): { decks: MiamiDeckIndex; groundY: (x: number, z: number) => number } {
  const field = groundFieldOf(MIAMI_LANDS);
  return { decks: new MiamiDeckIndex(miamiDecks(MIAMI_CROSSINGS_DATA)), groundY: (x, z) => miamiGroundY(x, z, field) };
}
