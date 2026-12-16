import type { BlockLayout } from '../block';
import { PoiKind, type MapPoi } from '../map';
import { PLACES, type PlaceSpec } from '../places';
import { miamiToWorld as mi } from './frame';
import { DOWNTOWN_MIAMI, MIAMI_BEACH } from './lands';
import { MIAMI_PLACE_ROWS } from './place-list-data';

/**
 * Real Miami's listed places (#1515): every landmark, venue, marina, park, beach, island and island sight worth
 * finding, one generated list (place-list-data.ts, from assets/miami by tools/miami/src/place-list.ts) feeding both its
 * `?at=` links and its map pins, so the two can't drift: a pin marks the row's source point (the landmark's footprint,
 * the marina's basin, the park's middle) and its link stands a player on the nearest sidewalk or path facing it.
 *
 * Subpath export @game/shared/miami-places, never the shared index: the server imports it with its Miami zone and
 * passes MIAMI_LISTED_PLACES to resolvePlace; the client loads it lazily (a Miami link, the map over Miami, `?at=list`),
 * so the ~160 rows stay out of the first download. The hand-placed Miami spots in places.ts keep their ids and
 * coordinates (#1515 AC8): where a row shares an id with one, the hand spot is the link and the row gives only the pin.
 */

/** The spec's place kinds. */
export type MiamiPlaceKind = 'landmark' | 'venue' | 'marina' | 'park' | 'beach' | 'public' | 'island' | 'view';

/** A row: id, kind, pin kind ('' = no pin), pin label, link-list name, note, pin point, stand spot, look-at point (packet-local). */
export type MiamiPlaceRow = readonly [
  id: string,
  kind: MiamiPlaceKind,
  pin: '' | 'hotel' | 'landmark' | 'club' | 'marina' | 'park' | 'town',
  label: string,
  name: string,
  note: string,
  source: readonly [number, number],
  stand: readonly [number, number],
  look: readonly [number, number],
];

/** Pins that crowd the full map when zoomed out: drawn there only from DETAIL_SCALE in (the minimap always shows them). */
const DETAIL: ReadonlySet<string> = new Set(['hotel', 'landmark', 'club']);

/** Every listed place a link can name, beyond the hand-placed ones in PLACES, in the order `?at=list` shows them. */
export const MIAMI_LISTED_PLACES: readonly PlaceSpec[] = (() => {
  const hand = new Set(PLACES.map((p) => p.id));
  return MIAMI_PLACE_ROWS.filter((r) => !hand.has(r[0])).map(([id, , , , name, , , stand, look]) => ({ id, name, ...mi(stand[0], stand[1]), look: mi(look[0], look[1]) }));
})();

/** The listed places' map pins, where the layout has real Miami (a city without it has none). */
export function miamiListedPois(layout: BlockLayout): MapPoi[] {
  // Live ground wraps each land (withMiamiGround). Match Downtown by zone and name
  // as mapPois does, keeping the two Vizcaína pins independent of the beach layout.
  const beach = layout.lands.includes(MIAMI_BEACH);
  const downtown = layout.lands.some((l) => l.zone === DOWNTOWN_MIAMI.zone && l.name === DOWNTOWN_MIAMI.name);
  if (!beach && !downtown) return [];
  return MIAMI_PLACE_ROWS.filter(([id, , pin]) =>
    pin !== '' && (id === 'vizcaina-north-tower' || id === 'vizcaina-south-tower' ? downtown : beach),
  ).map(([id, , pin, label, , note, source]) => ({
    id, kind: pin as PoiKind, name: label, ...(note ? { note } : {}), ...mi(source[0], source[1]), ...(DETAIL.has(pin) ? { detail: true } : {}),
  }));
}

export { MIAMI_PLACE_ROWS };
