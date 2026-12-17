# Bayfront Park · #1468

This slice uses metres in the packet-local frame. The [park entrance](https://goytheftauto.live/?at=bayfront-park) and Downtown respawn share the lawn at (−5500, 63), facing the Pepper Fountain. The site is inside the bounds (−5680, −547) to (−5190, 258).

## Evidence and approximations

| Element | Source | What was estimated |
| --- | --- | --- |
| Lawns and plazas | OSM r17832054, r10091151, w730272243, w730272244 via Overture. The park covers 117,404 m². The main paved area has a 67,663 m² outer ring with 41,473 m² of holes. | Paver colour, wear, joints and course direction. MI3 supplies the smaller grass, path and sand outlines. |
| Trees and furniture | The district tables already place all 383 mapped trunks. The existing split is 244 coconuts, 35 royals and 104 live oaks. | Species, lean, trunk height and canopy size follow the existing Miami tree estimates. Seat clearances around mapped trees are approximate. The client excludes five decorative trees on the fountain paving and two along the Baywalk, as well as the 16 sea-grape bushes previously hidden there. All mapped trees and solid trunks stay in place. |
| Bayfront Park Amphitheater | OSM dt-w301237024, NOAA LiDAR 13.36 m. NOAA Miami 2023 imagery tile 579000e2853000n, 4 m DEM and grade break gb5-bay-amph-01. | Northwest facing arc, 10 and 12 rows between radii 17 and 43 m, nominal 10.7 cm risers, 0.58 m seats, aisle widths, a 2.5 m transition over the shoulder and a 5.87 m nominal rise. Each tier clears the highest sampled bearing. The entry ramp, truss, speakers, light housings, step markers and colours are estimates. |
| Solar canopy | OSM pedestrian relation r10091151. [Installation coverage](https://newsroom.fpl.com/Party-under-the-Panels-FPL-Solar-Installation-Takes-Center-Stage-at-Bayfront-Park-in-Advance-of-Big-Game) and [manufacturer gallery](https://lumossolar.com/projects/miami-bayfront-park/). | The 120.75 m centreline follows the paved arc behind the lawn. The roof width, slope, white steel supports, panel spacing and blue LED placement are [estimates](approximations.md#amphitheater-and-solar-canopy). |
| Band Shell | dt-w435845981, NOAA LiDAR 6.86 m and gb5-bay-hills-01 through 04. The four surveyed rises are 32, 31, 32 and 39 cm. | The three white vaults, framing, timber acoustic panels, stair layout, tread depths, deck, finishes and downlights are inferred. |
| Pepper Fountain | OSM n5613530547 and w587693059. The fitted 24.37 m radius is within 0.5 m of every basin vertex. [Restored fountain](https://www.bayfrontparkmiami.com/bayfront-park). | Centre (−5369.86, 62.10), coping, tile, shallow floor, three paving courses, 49 animated plumes, 40 arcs, 720 fan jets (360 on Low) and three submerged rings. Emissive colours follow a continuous cycle after dark. |
| Torch of Friendship | [OSM 4595581949](https://www.openstreetmap.org/node/4595581949), (−5589.08, −295.80). The [State Archives of Florida](https://floridamemory.com/items/show/87557) give a 5.49 m column and a 12.19 × 2.44 m curved wall. The [Smithsonian](https://www.si.edu/es/object/torch-friendship-sculpture%3Asiris_ari_302196) describes the conical torch and materials. | The name follows the curve facing Biscayne Boulevard. [Twenty round plaques and one empty space](approximations.md#torch-of-friendship) replace the square blocks. The stone courses, bronze relief, lettering, flame and lighting are estimates. |
| Baywalk | NOAA CUSP bank, #1341 records 5c-bayfront-092-008 and -029 and the shipped 4 m DEM. | Interpolated **estimated** crest from 1.352 to 1.333 m NAVD88 through the shared datum. The pavement is 5 m wide and flares behind the kiosks. Crossfall, two-metre paving bays, the 4 m inland transition, coping, finish, gate gaps and railing are estimates. |
| Baywalk lighting | [Miami DDA installation count](https://www.miamidda.com/Urban-Planning/Urban-Design/Baywalk-Riverwalk-Lighting-Initiative) and [Bayfront pole dimensions on sheet 71](https://codehub.gridics.com/sites/default/files/2021-10/Miami_Waterfront_Materials_Index.pdf#page=71). | The 36 curved aluminium lights face inland. [Pole locations, bend, strip colours and light spread](approximations.md#baywalk-lighting) are estimates. Each warm pool follows the sloping pavement beneath its lens. |
| Baywalk seating | [Installation photos](https://www.infinityal.com/projects/miami-bayfront) show green seating and bins along the promenade. | [Nine pairs of benches and five bins](approximations.md#baywalk-seating) occupy the inland edge. Count, locations, orientation and dimensions are estimates. The fountain approach stays open. |
| Piers | OSM w925596949, w925596950, w484563419, w301237011, w301237031 and w301237033. Miamarina already owns w484563418. Two open shelters use dt-w301237018 and dt-w301237028 with LiDAR heights of 3.54 and 3.5 m. | New 2.6 m decks follow the lines with piles at up to 5 m intervals. The three south landings transition from pavement to timber at the estimated inner edge of the coping, keeping the sloped approach clear. Shelter columns and fascia, the short approach ramp, timber, plank pitch, section and landing levels are estimates. Existing marine growth supplies the tide marks. |
| Recreation | OSM playground w441835954 and dog run w1161844915 | Fence sections, gates, safety surface, play towers, slides, connectors and dog agility poles are schematic. |

The two stages and two pier shelters replace their solid blockout prisms in drawing, collision and polygon destruction together. The walkable surfaces share geometry with the prediction and server meshes. Seat backs and small trim are visual detail. The district owns the trees, mapped furniture and draw resources. The park mesh adds the Baywalk benches and bins as visual detail. The Freedom Tower and boulevard remain separate work.

## View toward Downtown

Open `?at=bayfront-skyline&time=14` or `?at=bayfront-skyline&time=22` on a build containing this pass. The arrival on the waterfront plaza faces west across the fountain, 35 m east and 6 m south of its centre. From left to right, the five towers are One Biscayne Tower, 50 Biscayne, 100 Biscayne, Vizcayne South and Vizcayne North. See the [height controls and estimates](approximations.md#biscayne-boulevard-from-bayfront-park-2026-12-15). Use a fresh join for the initial upward tilt. For a second angle, walk 3 m north along the plaza with the camera still facing the boulevard. Both positions put the five roofs between the nearby tree crowns. The regular `?at=bayfront-park` arrival still faces the bay.

## View toward the Miami River

Open `?at=bayfront-river&time=14` or `?at=bayfront-river&time=22` on a fresh join. The outer corner of the northern pier loop (OSM w301237011) looks south along the deck toward the Riverwalk marker at the river mouth. The water is on the left and the park is on the right. One Miami and the Southeast Financial Center frame the central view. From the southern landings the nearest hotel blocks this angle.

Walk forward 10 m, then turn right at the bend to return to the promenade. At each of the five bends a timber corner fills the gap between the ends of adjacent spans. When sprinting, start turning about 2 m early or ease off before the bend. Momentum can carry you into the water if you wait until the edge. The existing `?at=miami-river` starts on the opposite bank in Brickell.

For the southern exit, start at `?at=-824,-7958,3.14159`. Walk south about 25 m past the last lamp, then turn around and walk back into the park. The last three paving panels slope down over 5.9 m to the lower waterfront path (OSM w50433794). The narrow strip under the lamp stays level with the seawall.

To reach the north bank, keep the bay on your left, follow the waterfront around the hotel and take the short jog toward the water onto w995059088. The route from the northern pier via the south gate to the end of that path is about 986 m each way.

The inland route via Chopin Plaza is about 1.05 km each way. At the south exit turn right. Cross the service lane onto the park side, follow the path west past the hotel corner, then cross back. Turn left at Biscayne Boulevard and pass behind the bus stop with the palms on your right. Both walks meet at the same jog toward the river. For a shorter check, start at `?at=-854,-7936.1,1.57` and follow the paving west.

### Following the north bank

Start at `?at=bayfront-riverwalk&time=14` or `?at=bayfront-riverwalk&time=22` to look up at the Brickell skyline. The seawall hides the water from this low angle. To look upriver along the water, use `?at=-1180,-7680,1.93` or turn right, lower the camera and follow the glass frontage with the river on your left. The fork is about 146 m from the skyline view.

For the Riverwalk, stay beside the water at the end of w995059088. Follow the narrow paving between the podiums and the seawall, pass under Brickell Avenue Bridge and continue to the short spur by the water (w464455068). The spur is about 237 m west along the path. Turn back here for a 2.50 km loop from the north pier via Chopin Plaza and back along the waterfront. See the [shoreline and paving estimates](approximations.md#north-bank-of-the-miami-river).

### Continuing across the Miami River

At the end of w995059088, turn right onto the short path between the towers (w465520734). Walk north to SE 4th Street, turn left and follow the sidewalk west. For the shorter loop, cross at the north end of Brickell Avenue Bridge to its west sidewalk and turn south. Follow the bend onto the Brickell bank. Retrace the crossing and take the waterfront path back to the park.

This loop from the north pier is about 2.95 km. The SE 4th Street turn leads to the bridge deck. The Riverwalk stays on the north bank below it.

#### Both sides of the bridge and the south bank

Start on foot at [SE 4th Street by day](https://goytheftauto.live/?at=bayfront-crossing&time=14) or [at night](https://goytheftauto.live/?at=bayfront-crossing&time=22) to face the Brickell skyline along the east sidewalk.

For a 3.40 km loop, stay on the east side at SE 4th Street and turn left onto the bridge. Follow the pale strip inside the parapet, including the lighter steel plates on the drawbridge. Stay on the ramp until it meets the sidewalk. The path below the east side is several metres lower.

At the south end, follow the hairpin left, walk back towards the river below the bridge approach and turn east along the water. The [river mouth](https://goytheftauto.live/?at=miami-river) is about 230 m from the hairpin. Return to the hairpin, cross Brickell Avenue at the south end (w856861633 and w856861630), then take the west sidewalk back to Downtown. Cross back to SE 4th Street and follow the waterfront home. See [how the walks fit the bridge](approximations.md#walking-across-brickell-avenue-bridge).

#### South on Brickell Avenue

At the south end of the bridge, stay on the east sidewalk and go straight across SE 5th Street. For a shorter start, join here on [High at 2 p.m.](https://goytheftauto.live/?at=brickell-southbound&time=14&quality=high&resolution=sharp) or [High at 10 p.m.](https://goytheftauto.live/?at=brickell-southbound&time=22&quality=high&resolution=sharp). Keep the avenue on your right. Pass the bus stop and stay on the sidewalk where the Baywalk branches left.

The northeast corner of SE 8th Street is 260 m from the bridge landing. [Look southwest across the junction](https://goytheftauto.live/?at=-1368.21,-7219.32,2.33&time=14&quality=high&resolution=sharp). Turn right to cross the two halves of Brickell Avenue, then left across SE 8th to the [Brickell Avenue start](https://goytheftauto.live/?at=brickell-ave). The median interrupts the white bars. Watch for traffic on both sides.

For a 3.52 km loop from Bayfront's north pier, take Chopin Plaza, SE 4th and the east bridge walk on the way out. From the Brickell Avenue start, cross SE 8th again, keep to the building side of the palms on the west sidewalk, and continue north across SE 7th, SE 6th and SE 5th. Take the west bridge walk back to Downtown. Return via SE 4th and the waterfront. See the [road paint and clearance estimates](approximations.md#brickell-avenue-from-se-5th-to-se-8th).

#### Brickell Avenue from SE 8th to SE 14th

The [Brickell Avenue start](https://goytheftauto.live/?at=brickell-ave&time=14&quality=high&resolution=sharp) still faces Downtown. Turn around or [start facing south](https://goytheftauto.live/?at=-1407.24,-7196.37,2.914&time=14&quality=high&resolution=sharp). Keep the avenue on your left. Pass between the signed bus stop and the curb, then follow the paving on the building side of the palms. Near the end of the block the lamp stands back from the walking line.

- **450 m loop.** Cross both carriageways at the north end of [SE 10th](https://goytheftauto.live/?at=-1450.09,-7010.02,-0.231&time=14&quality=high&resolution=sharp). Turn left and follow the east sidewalk north. At the [south corner of the long entrance wing](https://goytheftauto.live/?at=-1393.72,-7113.8,-0.23&time=22&quality=high&resolution=sharp), stay between the wall and the road. Follow the southern crossing at SE 8th west to the starting corner.
- **1.34 km loop.** Stay on the west side across SE 10th instead. Pass the driveways on the building side of the lamps. Continue along the avenue past [SE 11th](https://goytheftauto.live/?at=-1481.62,-6878.51,2.916&time=14&quality=high&resolution=sharp), then cross the west leg of SE 13th. Cross the avenue on the north side of SE 14th. [Look back toward Downtown](https://goytheftauto.live/?at=-1518.48,-6576.17,-0.226&time=22&quality=high&resolution=sharp) and take the east sidewalk back. SE 13th on this side is south of its west leg. Cross it first, then SE 12th Terrace and SE 12th Street. Keep following the avenue to the shorter loop.
- **4.87 km from Bayfront and back.** Insert the longer walk at the southwest corner of SE 8th on the 3.52 km pier route above. After coming back across the avenue, continue north on the west sidewalk to the river.

Crossing patterns south of SE 8th are estimates. Watch both carriageways, including the slip lane by SE 12th Terrace. See [sources and clearances](approximations.md#brickell-avenue-from-se-8th-to-se-14th).

## Ground on first arrival

The server and client can build the site collision meshes before the Downtown terrain streams in. Those meshes keep their original heights. `bayfront-ground-data.ts` supplies the missing samples from the same DEM for that build only. It does not load or retain a live ground tile. The small table covers the park and the adjoining market because they share one collision builder.

After changing solid geometry or the DEM, run `pnpm miami:bayfront`, then `pnpm miami:hash`. The generator records which grid samples the normal interpolation reads. Tests compare the site meshes with no tiles, one tile and all tiles loaded, then walk from the skyline arrival toward the bay in a room that loaded the blockout first.

## Southwest plaza

[Approach from the northwest](https://goytheftauto.live/?at=-1003,-8281,-2.45&quality=medium&time=14) and walk southeast to the middle of the junction. Turn left for the east path, or keep heading downhill to the lower fork. [Look uphill at night](https://goytheftauto.live/?at=-994,-8229.5,0.12&quality=medium&time=22). The [plaza grade](approximations.md#southwest-plaza-at-bayfront-park-amphitheater-2020) is part of the shared terrain. The pedestrian relation keeps its lawn openings and the generated park trees stay off the tile here.

## Amphitheater review route

Start at `?at=-972.186,-8367.086,-2.3562&time=14` to look down the lawn at the stage. At `?at=-962.287,-8357.187,0.7854&time=22` the camera looks up the centre aisle toward the canopy. Walk uphill to check both sides of the columns. The eastern end of the front row is at `?at=-931.067,-8339.603,0.0873`.
