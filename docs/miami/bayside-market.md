# Baysight Marketplace and Miamarina · #1476

[Market arrival](https://goytheftauto.live/?at=bayside) · [Night](https://goytheftauto.live/?at=bayside&time=22) · [Gallery](../screenshots/miami-island/bayfront/bayside/)

The west approach crosses the arcade between the retail bays and turns north at the central portal. From the timber walk follow the quay east past the octagonal pavilion, then north to the last gangway. The long finger pier is the existing w958820158. The arrival uses the same ID, stand point (−5289.3, −247.4) and target (−5371.8, −267.6) as the generated listing in #1837. Its list resolver defers to a hand-placed ID.

## Sources and estimates

All coordinates are packet-local metres. The two-storey civic row, building footprints, tree and place records and OSM pier polygons are already in the repository. The marina reuses the existing slips, boats, dock meshes and water taxi infrastructure.

| Element | Evidence | Approximation |
| --- | --- | --- |
| North and south market halls | OSM dt-r7417722 and dt-r7417722-1. NOAA LiDAR roofs 15.08 and 14.39 m above ground. | The two published floors use the estimated 4.5 ± 1.5 m interval. Podium levels, clerestory, stepped gables, roof seams, open arcades, awnings, balcony rails, column pitch and shop modules are inferred. The recessed glazing and displays use solid colours. |
| Finishes | Civic palette #EDDDC7, #B25D49 and #527B80, mostly clear shopfronts and open courts. | The brand, tenant names and palette come from the civic and place tables. Their typography, sign locations, individual shop assignments, display details, trim, warm lighting and light intensity are estimates. No timed colour program. |
| Point | OSM dt-w263238667 octagon, 11.15 m LiDAR roof and former-hard-rock-parapet control #9B4940. | Stepped eaves, clerestory, rib spacing, roof slopes, arcaded terrace and glazing are estimates. Both waterfront panels read **Rock Hard Cafe**, the owner's parody of the former restaurant. The main entrance keeps **Baysight Marketplace**. The real successor and retained signage are unknown. |
| Annex | OSM dt-w484563422, 5.17 m LiDAR roof | Service kiosk use, counter, canopy, surface finishes and Miamarina lettering are estimates. |
| Basin and pier | OSM w160029012 concession, w958820158 north pier and the existing NOAA bank. City record reports 125 wet slips. The four finger-pier polygons carry scenery boats and two reserved player berths on w958820154. | Existing individual berth spacing, occupancy and boat types are estimates. Low thins alternate berths beyond 150 m. Only the nearest six vessels can use the high-detail mesh. Beyond 435 m from the basin the distant view keeps the quays and piers. |
| Boardwalk | #1341 control 6c-bayfront-092-001-cap measures 0.662 m NAVD88 along an 18 m section. | Extending the crest to the rest of the quay is estimated. Deck thickness, plank pitch, 4.8 m walk, 19 m bollard spacing and finishes are inferred. Fifteen galvanised ladders follow the actual bank with clear approaches. The longest interval is 52 m. |

## Taking a boat at Miamarina · #1511

Start at [the boardwalk](https://goytheftauto.live/?at=miamarina), cross the short ramp and follow the pier. The first two full bays on the right are **C1** (cabin cruiser) and **C2** (speedboat). Walk up to the stern and use the boarding action. Both bows point into the fairway. Swim toward the ladder at the end of the finger between them to climb back out. An abandoned boat returns to its own free berth after 180 seconds with nobody within 70 m of either the boat or the berth.

The server regression in `miami-tables.test.ts` joins here with shipped terrain, walks to each boat from a fresh start, takes the helm, drives at least 16 m, disembarks, swims to the ladder, climbs and walks away. It checks that the boat stays out before the interval and returns at sea level with its original heading. `miami-boats.test.ts` checks sleep, re-entry and restocking. `harbour.test.ts` checks independent layouts, the full departure path, ferry and ladder clearance, and the river lane. See [river moorings](river-moorings.md) for the yard and landing decisions.

[Gameplay gallery and measurements](https://github.com/BigOleHealz/Video-Game/blob/codex/miamarina-1511-captures/docs/screenshots/miami-island/MI12/bayside-river-boats/README.md) · [Brickell Avenue Bridge](https://goytheftauto.live/?at=brickell-bridge) · [River boats](https://goytheftauto.live/?at=miami-river-boats)

## Reference views

The four photos linked by the civic row are historical comparisons. The camera positions and lenses are approximate. The active tenant and roof sign cannot be inferred from the old restaurant photo.

| Source | Game view |
| --- | --- |
| [Front by Marc Averette](https://commons.wikimedia.org/wiki/File:Bayside_Marketplace_front.jpg) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [West entrance](../screenshots/miami-island/bayfront/bayside/medium-14-front.jpg) |
| [Bayside305 by Dwayne](https://commons.wikimedia.org/wiki/File:Bayside305.jpg) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [Across the basin at night](../screenshots/miami-island/bayfront/bayside/medium-22-night.jpg) |
| [Waterside by Baysidemarketplace](https://commons.wikimedia.org/wiki/File:Bayside_Marketplace_Waterside.jpg) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Two tiers from the water](../screenshots/miami-island/bayfront/bayside/medium-14-market.jpg) |
| [Point by Jared](https://commons.wikimedia.org/wiki/File:Hard_Rock_Cafe_Miami_-_Bayside_Marketplace,_Miami,_Florida.jpg) · [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [The pavilion](../screenshots/miami-island/bayfront/bayside/medium-14-point.jpg) |
