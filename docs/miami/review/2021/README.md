# Miami public walks · grade and traversal review

The largest repaired crossfall was at the east Bayfront junction. Across a
2.5 m walk the edges differed by **1.72 m**. The same section now peaks at
**11 cm**. The Lummus crossing near (4664, −8468) went from **66 cm to
7 cm** across 2 m. Both still descend.

[East Bayfront comparison](east.jpg) · [Lummus comparison](dune.jpg) ·
[Estimates and constraints](../../approximations.md#public-walks-at-lummus-bayfront-ferré-and-brickell-park-2021)

## Repeat the screen

From the repo root with workspace dependencies installed, run

```sh
pnpm --filter @game/miami exec tsx src/walk-grades.ts > /tmp/walk-grades.csv
pnpm test --maxWorkers=1 tools/miami/src/walk-grades.test.ts
```

To compare terrain, pass the absolute path to another directory containing
`ground.bin` and `ground.json` after the script name. This keeps the route
geometry fixed. Compare nearby world coordinates, since a street rebuild
can renumber paths. For a full map revision, run on both checkouts.

- Sample every curved path and both sidewalks of each street with a mapped
  width. Use intervals up to 1 m along the edges, centre and intermediate
  lines, also across each row. **Span** is the full-width height difference
  divided by width. **Across** catches short local tilts. Values are absolute
  rise/run in percent. Sample pedestrian polygons on a 1 m grid in both
  compass directions, omitting holes. Include custom Lincoln and Ferré
  paving and ground under the Baywalk.
- The CSV keeps the largest sample per route, axis and 4 m cell, worst first.
  The district is the containing tile or `unassigned` near a boundary.
  In the pass with #2048, 7,717,763 measurements covered 8,374 distinct
  identifiers. South Beach had 1,361, Downtown 3,517, Brickell 3,444,
  boundary tiles 200 and crossings 31. A route may cross tiles and districts.
- Review high spans, sudden changes along a walk and overlapping surfaces.
  A large number can reflect the side of a retaining wall. Ground under a
  bridge, a closed edge or a raised coping does not describe the surface
  above it. Deck rows separately use each span's height profile, constant
  across the deck. Tiny kerb bevels and stair treads are outside the terrain
  measure. Tree clearance belongs to #2024.
- The 2021 bare-earth DEM is coarser than these paths. I checked the
  [2023 NOAA orthophotos](../../../miami-recreation/geography/south-beach-sand-profiles.md)
  in tiles 579000e2853000n, 579000e2850000n and 585000e2853000n for the dune openings,
  amphitheatre, stairs, museum lawn, arena, park edges, terraces and bridge approaches. The
  photos show alignments. The design heights are estimates. Map data © OpenStreetMap
  contributors via Overture Maps.

## Reading the evidence

The links place a player at the two approaches in current world coordinates.
Live terrain depends on deployment. Each comparison shows approach A before
and after, then B before and after. Rows are Low 14:00, Low 22:00, Medium
14:00 and Medium 22:00. Survey-only pairs use Low at 14:00. The shots use
local WebGL2 at 1.62 m above the surface with the HUD hidden, time held
and ambient actors off. The player can be seen at the shared Lummus fork.

**High** indicates a severe fold or a missing connection between levels.
**Medium** indicates a pronounced bank with a usable line. **Low** indicates
a smaller defect or a nearby transition checked for side effects. **Keep**
indicates an intended grade, separate surface or a clean control. Percent
pairs below are peak full-width crossfalls near each site unless
otherwise specified.

## South Beach · #1542–1544

Site and directions | In game | Severity | Finding and disposition
---|---|---|---
Lummus w313194234 · [A](https://goytheftauto.live/?at=4657,-8473,-2.415) / [B](https://goytheftauto.live/?at=4673,-8453,0.629) | [Views](dune.jpg) | High | 32.5% → 3.6%. Eased the diagonal climb on the reported south branch.
Lummus w313194235 · [A](https://goytheftauto.live/?at=4655,-8473,-1.292) / [B](https://goytheftauto.live/?at=4672,-8479,1.951) | [Views](twin.jpg) | Medium | 27.1% → 2.8%. Balanced the paired north branch at the shared fork.
Lummus w313194270 · [A](https://goytheftauto.live/?at=4681,-8604,-2.326) / [B](https://goytheftauto.live/?at=4707,-8579,0.785) | [Views](dune3.jpg) | Medium | 24.1% → 3.8%. Kept the crest between Beachwalk and sand.
Lummus w313194269 · [A](https://goytheftauto.live/?at=4702,-8691.7,-2.287) / [B](https://goytheftauto.live/?at=4721,-8673,0.733) | [Views](dune2.jpg) | Medium | 23.6% → 2.1%. Regraded the pinched bend.
Lummus w313194268 · [A](https://goytheftauto.live/?at=4698,-8694.6,-1.398) / [B](https://goytheftauto.live/?at=4716,-8700,1.951) | [Views](twonorth.jpg) | Low | Matched the adjoining fork to the revised branch, keeping the dune climb.
Lummus w313194255 · [A](https://goytheftauto.live/?at=4774,-9139,-1.406) / [B](https://goytheftauto.live/?at=4797,-9148,2.138) | [Views](fork.jpg) | Medium | 19.8% → 3.8%. Eased the northern split beside #2025.
Lummus w313194254 · [A](https://goytheftauto.live/?at=4783,-9137,-2.232) / [B](https://goytheftauto.live/?at=4802,-9118,0.695) | [Views](control.jpg) | Keep | Preserved #2049. Across 608 sections the maximum height difference still measures 5 cm.
Lummus w313194246 · [A](https://goytheftauto.live/?at=4808,-9401,-2.078) / [B](https://goytheftauto.live/?at=4824,-9388,0.719) | [Views](north.jpg) | Medium | 19.6% → 1.0%. Eased the diagonal over the crest.
Lummus w313194247 · [A](https://goytheftauto.live/?at=4808.3,-9400.8,-1.071) / [B](https://goytheftauto.live/?at=4824,-9410,2.129) | [Views](farnorth.jpg) | Low | Checked the adjacent climb at the shared entrance. The crest and the opening remain.
South Pointe promenade · [A](https://goytheftauto.live/?at=4341,-7169,-1.983) / [B](https://goytheftauto.live/?at=4357,-7162,1.158) | [Views](pointe.jpg) | Keep | Both 6 m walks are level on the shipped surface. No dune interpolation needed.
Lincoln Road east crossing · [A](https://goytheftauto.live/?at=4408,-9967,-1.571) / [B](https://goytheftauto.live/?at=4426,-9968,1.681) | [Views](lincoln.jpg) | Keep | Continuous paved transition. Grid grades within 10% near the crossing.
Lincoln Road west crossing · [A](https://goytheftauto.live/?at=3663,-9947,-1.515) / [B](https://goytheftauto.live/?at=3683,-9948,1.616) | [Views](mall.jpg) | Keep | Under 4% across and along the walk here. Retain the street crown.
6th between Alton and West · [A](https://goytheftauto.live/?at=3575,-8319,1.071) / [B](https://goytheftauto.live/?at=3556,-8333,-2.356) | [Views](west.jpg) | Medium | A 40% pitch crosses the park path network. Resolve both levels with the adjacent pavilion in [#2059](https://github.com/BigOleHealz/Video-Game/issues/2059).

## Downtown · #1546

Site and directions | In game | Severity | Finding and disposition
---|---|---|---
Bayfront east w11113831 · [A](https://goytheftauto.live/?at=-852,-8363,-2.034) / [B](https://goytheftauto.live/?at=-829,-8352,1.138) | [Views](east.jpg) | High | 66.8% → 4.4%. Along the walk, 28.9% → 9.8%. Matched the high walk to the circle.
Amphitheatre east circle · [A](https://goytheftauto.live/?at=-869,-8377,-2.226) / [B](https://goytheftauto.live/?at=-848,-8360,0.852) | [Views](east2.jpg) | High | Removed the twisted entry. The elevated plaza and low lane remain distinct. Tree placement stays with #2024.
Eastern landing · [A](https://goytheftauto.live/?at=-830,-8352.4,-1.994) / [B](https://goytheftauto.live/?at=-815.6,-8346,1.158) | [Views](landing.jpg) | High | Eased the descent to the stair head and retained its level change to the lower path.
Stair flight toward the bay · [A](https://goytheftauto.live/?at=-817.5,-8347,-0.423) / [B](https://goytheftauto.live/?at=-808.5,-8367.2,2.726) | [Views](step.jpg) | Keep | Deliberate climb. Peak longitudinal grade in the landing area fell from 65% to 23%.
Lane at the foot of the slope · [A](https://goytheftauto.live/?at=-850,-8384,-1.914) / [B](https://goytheftauto.live/?at=-819,-8372,1.180) | [Views](lane.jpg) | Keep | Stayed below the amphitheatre. The route remains continuous past the stair foot.
North entry w1381272852 · [A](https://goytheftauto.live/?at=-870.3,-8394.3,2.431) / [B](https://goytheftauto.live/?at=-878.2,-8385,-0.699) | [Views](wing.jpg) | Medium | The short climb beside the seating is deliberate. Eased the fold at the top while keeping the lower lane and seating level.
North rim · [A](https://goytheftauto.live/?at=-920,-8401,-1.670) / [B](https://goytheftauto.live/?at=-899,-8397,1.305) | [Views](rim.jpg) | Keep | The large polygon sample is on the flank of the hill. The upper path follows the rim.
Southwest r10091151 · [A](https://goytheftauto.live/?at=-1006,-8279,-3.051) / [B](https://goytheftauto.live/?at=-1006,-8255,-0.077) | [Views](plaza.jpg) | Keep | Preserved #2047. Across the original 8 m line at z = −8268 the height difference remains 1.2 cm.
Ferré museum walk · [A](https://goytheftauto.live/?at=-1055,-9285,-1.144) / [B](https://goytheftauto.live/?at=-1034,-9295,2.034) | [Views](upper.jpg) | Medium | 12.8% → 4.3%. Kept this 4.6 m walk higher than the parallel lawn route.
Ferré lawn w318160647 · [A](https://goytheftauto.live/?at=-1055,-9277,-1.144) / [B](https://goytheftauto.live/?at=-1033,-9287.5,2.034) | [Views](ferre.jpg) | Medium | 18.5% → 10.8%. Reduced the lean while preserving the lateral fall to the lawn.
Ferré lower junction · [A](https://goytheftauto.live/?at=-1063,-9273.3,-1.138) / [B](https://goytheftauto.live/?at=-1046,-9281.4,2.026) | [Views](high.jpg) | Low | The branch meets the lower walk without a new lip.
Ferré w414284602 · [A](https://goytheftauto.live/?at=-1059,-9284,-2.554) / [B](https://goytheftauto.live/?at=-1053,-9273,0.381) | [Views](stairs.jpg) | Keep | The short connector between levels still climbs. The high side now blends into the wider walk.
Ferré seawall · [A](https://goytheftauto.live/?at=-860.9,-9122,-3.052) / [B](https://goytheftauto.live/?at=-860,-9103,0.000) | [Views](rail.jpg) | Keep | Steep readings include the coping and return. Keep the level pedestrian strip inside the edge.
Arena service edge · [A](https://goytheftauto.live/?at=-1086,-8831,3.142) / [B](https://goytheftauto.live/?at=-1086,-8808,0.000) | [Views](arena.jpg) | Keep | The arena platform ends over service access. An 88% north–south grade crosses the edge of a separate level.
NW 1st Avenue · [A](https://goytheftauto.live/?at=-1926.8,-9068,0.054) / [B](https://goytheftauto.live/?at=-1927.8,-9090,-3.105) | [Views](central.jpg) | Keep | The 98% local tilt is on the bank beside a traversable strip. Preserve the lower route.
NW 11th Street junction · [A](https://goytheftauto.live/?at=-2304.6,-9276,-3.092) / [B](https://goytheftauto.live/?at=-2303.6,-9253,0.036) | [Views](path.jpg) | Keep | Steep paving follows the cut. A walkable line remains by the street. See the second kerb check below.

## Brickell · #1545

Site and directions | In game | Severity | Finding and disposition
---|---|---|---
Brickell Park w618950092 · [A](https://goytheftauto.live/?at=-1136.7,-7376,-0.058) / [B](https://goytheftauto.live/?at=-1136,-7393,3.142) | [Views](park.jpg) | Low | 8.1% → 5.9% at the north bend. Adjusted only the inland side. The waterfront grade stays in place.
Brickell Park southern dip · [A](https://goytheftauto.live/?at=-1145,-7315,-0.197) / [B](https://goytheftauto.live/?at=-1141.5,-7335,2.993) | [Views](park2.jpg) | Keep | The lane descends to a low point and climbs evenly. Retained the drainage fall.
South Riverwalk w992922853 · [A](https://goytheftauto.live/?at=-1361,-7598,-1.789) / [B](https://goytheftauto.live/?at=-1345,-7590.5,0.905) | [Views](river.jpg) | High | Bank at the bridge meets a separate lower level. The Riverwalk and stepped landings belong to [#1466](https://github.com/BigOleHealz/Video-Game/issues/1466).
Mainland Baywalk w354196357 · [A](https://goytheftauto.live/?at=-1143.5,-7141,3.050) / [B](https://goytheftauto.live/?at=-1145.5,-7119,-0.090) | [Views](quay.jpg) | High | The terrace tilts into the waterfront. Preserve the hard edge and connect the two levels in [#2060](https://github.com/BigOleHealz/Video-Game/issues/2060).
Brickell Key north w117628016 · [A](https://goytheftauto.live/?at=-949,-7576.4,-1.628) / [B](https://goytheftauto.live/?at=-933,-7576,1.571) | [Views](key.jpg) | Medium | The lower strip passes a steep retaining bank. The island promenade and hard edge belong to [#1467](https://github.com/BigOleHealz/Video-Game/issues/1467).
Brickell Key east landing · [A](https://goytheftauto.live/?at=-896,-7195,-1.480) / [B](https://goytheftauto.live/?at=-876,-7197,1.681) | [Views](keybridge.jpg) | Keep | The path continues off the bridge with less than 4% local grade. Preserve the deck.

## Island and port approaches · #1547 and #1549

Site and directions | In game | Severity | Finding and disposition
---|---|---|---
Venetian east approach · [A](https://goytheftauto.live/?at=3235,-10073,-1.460) / [B](https://goytheftauto.live/?at=3253,-10075,1.681) | [Views](venetian.jpg) | Keep | Road approach to the crossings. The deck is separate from the land beneath it.
MacArthur north w230521237 · [A](https://goytheftauto.live/?at=-915,-9553,-1.446) / [B](https://goytheftauto.live/?at=-898,-9555,1.681) | [Views](mac.jpg) | High | The cycle path climbs onto the approach bank. Resolve both edges with [#2062](https://github.com/BigOleHealz/Video-Game/issues/2062).
MacArthur south w230521236 · [A](https://goytheftauto.live/?at=-908,-9505.8,-1.480) / [B](https://goytheftauto.live/?at=-893.8,-9507,1.633) | [Views](macsouth.jpg) | Medium | The paired path needs the southern abutment transition in [#2062](https://github.com/BigOleHealz/Video-Game/issues/2062).
Commodore Trail w135234445 · [A](https://goytheftauto.live/?at=-2619,-5424,-2.498) / [B](https://goytheftauto.live/?at=-2607,-5408,0.644) | [Views](rick.jpg) | High | The bank cuts across the trail on the mainland. Join the two paths in [#2063](https://github.com/BigOleHealz/Video-Game/issues/2063).
Rickenbacker Trail w135234458 · [A](https://goytheftauto.live/?at=-2585,-5234,-2.356) / [B](https://goytheftauto.live/?at=-2573,-5222,0.785) | [Views](trail.jpg) | Medium | The shared approach crosses the fill. Preserve the drainage and deck join in [#2063](https://github.com/BigOleHealz/Video-Game/issues/2063).
Port Boulevard w1425055937 · [A](https://goytheftauto.live/?at=-902,-8796,-1.571) / [B](https://goytheftauto.live/?at=-887,-8796,1.571) | [Views](port.jpg) | High | Mainland footway ends at the bank beside the rising deck. Resolve the endpoint in [#2061](https://github.com/BigOleHealz/Video-Game/issues/2061).

Peak longitudinal deck grades in the screen were 7.84% on MacArthur,
6.52% on Port Boulevard, 6.22% on Venetian, 7.10% on Rickenbacker and
3.88% on Brickell Key Drive. These figures describe the sampled deck profiles.
Bridge acceptance remains with the respective tickets.

Brickell Key has public ground paths. The reviewed map has no separate
public interior footway network on the Venetian islands, Watson, Star,
Palm, Hibiscus, Monument, Fisher or Virginia Key, or through the terminals
and wharves on Dodge Island. The causeway roads, bridge spans and mainland
approaches do not establish pedestrian access to those interiors.

## Additional sidewalks · mainland streets from #2048

Site and directions | In game | Severity | Finding and disposition
---|---|---|---
Bayfront lower sidewalk · [A](https://goytheftauto.live/?at=-875.5,-8401.85,-1.997) / [B](https://goytheftauto.live/?at=-859.3,-8394.52,1.147) | [Views](kerb2592.jpg) | Medium | 20.2% → 17.5% under the north entry. Fitted the corner the two surfaces share so the lower path does not take the extra rise.
South River Drive and West Flagler · [A](https://goytheftauto.live/?at=-2448.8,-7959,-2.741) / [B](https://goytheftauto.live/?at=-2439.2,-7934,0.334) | [Views](kerb2783.jpg) | High | A patch of lower pavement comes through the bridge. Preserve both street levels. See [#2064](https://github.com/BigOleHealz/Video-Game/issues/2064).
NW 1st Avenue at NW 10th · [A](https://goytheftauto.live/?at=-1932.08,-9163.34,0.039) / [B](https://goytheftauto.live/?at=-1932.7,-9179.32,-3.103) | [Views](kerb1660.jpg) | Keep | Grade is concentrated on the bank beside the railway. Keep the street-side line below the tracks. [#1557](https://github.com/BigOleHealz/Video-Game/issues/1557) covers the separate rail level.
NW 3rd Avenue at NW 11th · [A](https://goytheftauto.live/?at=-2316.2,-9254.99,0.044) / [B](https://goytheftauto.live/?at=-2316.9,-9270.97,-3.098) | [Views](kerb1371.jpg) | Keep | The ground rises beside the track crossing. Keep the lower line through the cut. See [#1557](https://github.com/BigOleHealz/Video-Game/issues/1557).
Brickell Avenue north approach · [A](https://goytheftauto.live/?at=-1314.87,-7686.32,0.029) / [B](https://goytheftauto.live/?at=-1315.33,-7702.32,-3.113) | [Views](kerb3227.jpg) | High | A strip of paving climbs beside the bridge. Connect the river and bridge walks on separate levels under [#1466](https://github.com/BigOleHealz/Video-Game/issues/1466).
Brickell Avenue south approach · [A](https://goytheftauto.live/?at=-1306.6,-7539,0.032) / [B](https://goytheftauto.live/?at=-1307.45,-7568,-3.116) | [Views](kerb3434.jpg) | High | High deck and lower bank sampled together. South landing belongs with the other bridge steps in [#1466](https://github.com/BigOleHealz/Video-Game/issues/1466).
SW 1st Street · [A](https://goytheftauto.live/?at=-2320.85,-7979.19,-1.491) / [B](https://goytheftauto.live/?at=-2304.91,-7980.47,1.651) | [Views](kerb2795.jpg) | High | The sidewalk runs into the deck underside at the river. Preserve the crossing and carry the lower line under the bridge in [#1465](https://github.com/BigOleHealz/Video-Game/issues/1465).
NW 3rd Avenue near NW 1st · [A](https://goytheftauto.live/?at=-2227.84,-8186.48,0.355) / [B](https://goytheftauto.live/?at=-2233.4,-8201.48,-2.787) | [Views](kerb2798.jpg) | Medium | Bank beside the raised road. The low side follows the verge and the high side follows the ramp. Retain the two levels.
NW 14th Street · [A](https://goytheftauto.live/?at=-2727,-9619.93,1.615) / [B](https://goytheftauto.live/?at=-2742.98,-9619.23,-1.527) | [Views](kerb980.jpg) | Keep | The deck above and ground approach below cross at different levels. Keep the viaduct clearance in [#1233](https://github.com/BigOleHealz/Video-Game/issues/1233).
South Miami Avenue approach · [A](https://goytheftauto.live/?at=-1640.73,-7791.49,-1.773) / [B](https://goytheftauto.live/?at=-1625.05,-7788.27,1.368) | [Views](kerb3166.jpg) | High | The approach flank meets the lower walk at the river. Carry the bank walk below [#1228](https://github.com/BigOleHealz/Video-Game/issues/1228) as part of [#1465](https://github.com/BigOleHealz/Video-Game/issues/1465).

## Checks

- Positive controls used the terrain at `0e65a3eab`, before #2047 and #2049.
  The screen caught the southwest plaza fold and Lummus tilt. The original
  3.54 m drop over 8 m became 0.012 m. The largest edge difference on
  w313194254 changed from 58.9 cm to 5.0 cm.
- Original game comparisons used `1f0f3ab65` and the corresponding repaired
  surface. The lower sidewalk pair and additional sidewalk survey used
  `7b8607bf8` after sidewalks landed. The north entry was recaptured after
  adjusting the corner it shares with the lower sidewalk. Eight of 535
  terrain tiles changed, with 303 distinct changed lattice positions and
  six repeated boundary entries. Regenerating the crossing ground controls,
  deck links, waterfront and Bayfront collider data produced no changes.
- In the real server Room, 68 input-driven walks covered 2.19 km with
  full health, including 38 passes through the repaired sites and adjoining
  paths. A car placed at each approach drove Bayfront, the two Ferré
  paths and the Brickell Park bend in both directions. All 1,442 ticks
  stayed grounded. These were controlled drives at about 6 m/s. The
  bollarded 2 m dune paths were tested on foot only.
- The browser joined the Lummus south fork, east Bayfront, both Ferré
  levels and the Brickell bend. Keyboard walks went out and back before
  and after a full page reload. All 20 runs finished at full health with
  no frame errors. On the lower Bayfront sidewalk a straight return hit
  the existing hydrant at (−865.19, −8397.20). Following the clear side
  of the same sidewalk passed all four runs. No props were moved.
- The extra sidewalk survey deliberately crossed several levels. In a
  separate set of straight probes the two West Flagler attempts stalled
  (#2064), and one return on the Brickell south approach stalled near
  (−1306, −7539). At NW 14th, SW 1st and both Brickell bridge approaches
  a player started on the deck above the sampled terrain. The ground comparison excludes
  those deck probes. The landings need the separate
  work linked in the table. The other five pairs, including the lower
  Bayfront sidewalk, completed on the ground. The lower sidewalk browser
  route followed the uphill side of the hydrant with a maximum foot-to-ground
  difference of 1.4 cm on the server.
- For each graphics tier, intersect the actual near paving triangles
  with cross sections at intervals up to 20 cm. Sample five points
  across the paths and four across the lower sidewalk, inside the bevel.
  Include the centre line at the stair landing. After the intentional
  lifts (29, 35 or 59 mm), no paving was missing in 30,648 checks and
  the largest residual was 0.5 mm. Where sand overlapped the path, the
  paving cleared it by at least 9 mm. Repeating the mesh checks on the
  six approaches, including the lower sidewalk, gave the same coverage
  and bound at 6,600 points per load.
- The repaired camera set peaked at 215 draws and 763,847
  triangles on Low and 538 MB of textures on Medium. The production
  Medium first-download and both real Miami Low camera tests passed.
  These are local checks. They do not cover every possible camera or
  interactions with traffic.
