# Miami River moorings (#1511)

## Landing checks

`tools/miami/py/marina.py` extracts the NOAA CUSP shoreline segments that
`assets/miami/waterfront.json` associates with an OSM Riverwalk promenade.
The game keeps a 4 m buffer around the whole moored hull against these
segments, including the endpoints. This reserves all 53 tagged reaches,
even where the exact landing limits are unknown.

| Bank | Mapped frontage | Treatment |
|---|---|---|
| Downtown | 39 reaches along OSM `w387368664`, 590.51 m | Leave clear from the mouth through the South Miami Avenue bend. |
| Brickell | 10 reaches along `w1036287051`, 168.41 m | Leave clear along the promenade between the two bridges. |
| Offshore | Four additional reaches tagged `w387368664`, 140 m | Leave the two mapped fender footprints clear too. The south fender `w992802528` under Brickell Avenue Bridge is excluded separately. |

These are conservative access estimates. Public landing status on the
other quays remains **unresolved**. In particular, `streets.json` has
additional footways named Riverwalk farther west (`w387368661`,
`w387368662`, `w1253704560`). Those paths do not establish dock access or
ownership. The unclassified walled edges remain eligible for scenery.

The layout has 62 moored boats on the river. At every accepted berth a
25 m strip extends along the full outboard side, including bow and stern.
The strip must clear both built banks, bridge supports, decks, gangways and all
other hulls. On the Brickell side of I-95, keep two metres around the
line through the three near-bank pier centres. These are the built
crossing boxes at (−6782.12, 512.71), (−6775.54, 515.11) and (−6756,
527.73), rounded to centimetres. The test independently checks every
crossing box at water level, including the rest of the I-95 spans. The navigation grid in #1506 remains outstanding. The regression
in `harbour.test.ts` checks the geometry directly against the built map.

## Yard and working boats

The yard is an estimate on the OSM brownfield parcel `w1363671585`, on
the south bank between Brickell Avenue and South Miami Avenue. Two dry
boats sit 10 m inland from its river-facing edge, 6 m apart, with their
keels 0.85 m above the local ground. The steel cradles and rubber pads
are estimates. Look toward packet-local (−6110, 590) from the water near
(−6131, 564). The existing RIB and speedboat share the moored instances
with movement and mast lights disabled ashore.

* The ochre boat at (−6110, 573) stands in for a tug. It reuses
  [SS Minnow III by gogiart](../../CREDITS.md#ss-minnow) at 1.12 times
  the Paloma's length, roughly 13 m. Its cabin silhouette is an
  approximation. Only its last LOD is used, out to 320 m.
* Six smaller freighters reuse [Small Cargo Ship by Styx](../../CREDITS.md#boat-freighter).
  The 45 m mesh is scaled to 38–44%, approximately 17–20 m long,
  to clear the closed bascules even at the top of the heave with the
  anchor light included. The tighter published clearance in
  `assets/miami/water/bridges.json` is South Miami Avenue's 6.401 m,
  versus Brickell Avenue's 6.98 m. The shorter hulls get more berth
  candidates, so the seeded freighter share is 40% off a yard and
  10% along other faces of 55 m or more.
* Both models already have CC BY 4.0 credits. No new model ships.
  Low uses the last freighter LOD. Two fixed meshes, two LOD draws each
  for speedboats and RIBs and one each for the tug and freighters give
  a maximum of eight Low draws in the downtown marina group.
