/**
 * The crossings' decks and ramps for the street placements (lamps, trees, furniture: shared world/miami/deck-clear.ts),
 * and the ground the game stands their items on: Miami's shipped ground (assets/miami/ground, #1338), as the server's
 * and the client's tables decode it. The crossings are baked on that same ground (crossings_bake.py), so a ramp that
 * starts on an embankment the LiDAR took for ground starts on it in the game too, and reads as down where it is.
 */
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { MiamiDeckIndex, miamiDecks } from '../../../packages/shared/src/world/miami/deck-clear';
import { miamiGroundY } from '../../../packages/shared/src/world/miami/ground';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { MIAMI_DATA_DIR } from './data';

export function deckClear(): { decks: MiamiDeckIndex; groundY: (x: number, z: number) => number } {
  const field = shippedGround(`${MIAMI_DATA_DIR}/ground`);
  return { decks: new MiamiDeckIndex(miamiDecks(MIAMI_CROSSINGS_DATA)), groundY: (x, z) => miamiGroundY(x, z, field) };
}
