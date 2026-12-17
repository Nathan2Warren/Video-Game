# South Beach streets · #1220

[Ocean Drive at 8th](https://goytheftauto.live/?at=ocean-drive) · [Lummus lawn](https://goytheftauto.live/?at=lummus-park) · [Washington at Española](https://goytheftauto.live/?at=washington-ave) · [Española Way](https://goytheftauto.live/?at=espanola-way) · [Lincoln Road](https://goytheftauto.live/?at=lincoln-road)

These links select the places on a running build. The ticket's [old numeric link](https://goytheftauto.live/?at=4440,3540,0) falls south of Española even after the move. Use the named Washington start for that intersection.

## Route

A player driving south from 15th reaches 5th Street through eleven blocks, including the bend at the south end. Before the fix a parked car blocked the run near the Brooklyner, about 776 m in. The six place cars now face south in separate west bays. The room test starts with the car or bicycle positioned at the chosen end and ambient traffic off. It uses player inputs over the full 1,475 m with the shipped colliders loaded. It checks the four car corners against the road and ground, driver, health and forward progress. The northbound bicycle and walk follow the park-side corridor.

The [street audit](../../../../tools/miami/src/south-beach-streets.test.ts) covers 1,114 ways and 2,228 ends. It reaches all 596 public ways and 487 service ways in both directions, lists the other 31 service ways and checks 2,474 pairs of connector arms. There are 1,986 junction ends, 213 service ends, nine public dead ends and 20 map cuts. See the [widths and limitations](../../approximations.md#south-beach-street-surfaces-and-ends-1220). The third coastal line lies north of Ocean Drive and Lummus Park.

## Grid comparison

| NOAA orthophoto, October 21, 2023 | Production game, Low at 14:00 |
| --- | --- |
| ![NOAA survey](noaa.png) | ![Game grid](grid-low-14.jpg) |

The bend in the grid, the narrow courts behind Collins and the shifted intersections west of Washington line up. Buildings outside the detailed strips retain their blockout forms. The orthophoto is an RGB crop from [NOAA Digital Coast](https://www.fisheries.noaa.gov/inport/item/71599), [tile 585000e2853000n](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/585000e2853000n.tif), CC0, EPSG:6346, bounds 586657.5–587273.25 E and 2851497.5–2851844 N. The review crop is outside the game assets.

Street references by P. Hughes on Wikimedia Commons are [Ocean Drive, 2023](https://commons.wikimedia.org/wiki/File:Miami_Beach_-_Ocean_Drive_(2023).jpg) (CC BY 4.0) for parking and the green cycle lane, and [Lummus Park and hotels, 2011](https://commons.wikimedia.org/wiki/File:Miami_Beach_-_Lummus_Park_and_hotels.jpg) (CC BY-SA 4.0) for the lawn and hotel frontage.

## Game views

Local headless Chrome, production client and server, WebGPU, 960 × 540. Each tier uses fresh joins at the two named starts with the player camera. The remaining angles use the game review camera in connected sessions with 14:00 and 22:00 lighting. The minimap stays with the player. Select any image for its full resolution.

| View | Low day | Low night | Medium day | Medium night |
| --- | --- | --- | --- | --- |
| Ocean Drive player start | [![Ocean Drive player start, low 14:00](ocean-drive-low-14.jpg)](ocean-drive-low-14.jpg) | [![Ocean Drive player start, low 22:00](ocean-drive-low-22.jpg)](ocean-drive-low-22.jpg) | [![Ocean Drive player start, medium 14:00](ocean-drive-medium-14.jpg)](ocean-drive-medium-14.jpg) | [![Ocean Drive player start, medium 22:00](ocean-drive-medium-22.jpg)](ocean-drive-medium-22.jpg) |
| Lummus Park player start | [![Lummus Park player start, low 14:00](lummus-park-low-14.jpg)](lummus-park-low-14.jpg) | [![Lummus Park player start, low 22:00](lummus-park-low-22.jpg)](lummus-park-low-22.jpg) | [![Lummus Park player start, medium 14:00](lummus-park-medium-14.jpg)](lummus-park-medium-14.jpg) | [![Lummus Park player start, medium 22:00](lummus-park-medium-22.jpg)](lummus-park-medium-22.jpg) |
| 8th Street looking north from the west sidewalk | [![8th Street looking north from the west sidewalk, low 14:00](west-low-14.jpg)](west-low-14.jpg) | [![8th Street looking north from the west sidewalk, low 22:00](west-low-22.jpg)](west-low-22.jpg) | [![8th Street looking north from the west sidewalk, medium 14:00](west-medium-14.jpg)](west-medium-14.jpg) | [![8th Street looking north from the west sidewalk, medium 22:00](west-medium-22.jpg)](west-medium-22.jpg) |
| 8th Street looking north from the park | [![8th Street looking north from the park, low 14:00](east-low-14.jpg)](east-low-14.jpg) | [![8th Street looking north from the park, low 22:00](east-low-22.jpg)](east-low-22.jpg) | [![8th Street looking north from the park, medium 14:00](east-medium-14.jpg)](east-medium-14.jpg) | [![8th Street looking north from the park, medium 22:00](east-medium-22.jpg)](east-medium-22.jpg) |
| 10th Street from the lawn toward the walk | [![10th Street from the lawn toward the walk, low 14:00](lawn-low-14.jpg)](lawn-low-14.jpg) | [![10th Street from the lawn toward the walk, low 22:00](lawn-low-22.jpg)](lawn-low-22.jpg) | [![10th Street from the lawn toward the walk, medium 14:00](lawn-medium-14.jpg)](lawn-medium-14.jpg) | [![10th Street from the lawn toward the walk, medium 22:00](lawn-medium-22.jpg)](lawn-medium-22.jpg) |
| 10th Street looking north along Beachwalk | [![10th Street looking north along Beachwalk, low 14:00](walk-low-14.jpg)](walk-low-14.jpg) | [![10th Street looking north along Beachwalk, low 22:00](walk-low-22.jpg)](walk-low-22.jpg) | [![10th Street looking north along Beachwalk, medium 14:00](walk-medium-14.jpg)](walk-medium-14.jpg) | [![10th Street looking north along Beachwalk, medium 22:00](walk-medium-22.jpg)](walk-medium-22.jpg) |
| Collins Avenue at 14th Street looking south | [![Collins Avenue at 14th Street looking south, low 14:00](collins-low-14.jpg)](collins-low-14.jpg) | [![Collins Avenue at 14th Street looking south, low 22:00](collins-low-22.jpg)](collins-low-22.jpg) | [![Collins Avenue at 14th Street looking south, medium 14:00](collins-medium-14.jpg)](collins-medium-14.jpg) | [![Collins Avenue at 14th Street looking south, medium 22:00](collins-medium-22.jpg)](collins-medium-22.jpg) |
| Washington Avenue looking into Lincoln Road | [![Washington Avenue looking into Lincoln Road, low 14:00](lincoln-low-14.jpg)](lincoln-low-14.jpg) | [![Washington Avenue looking into Lincoln Road, low 22:00](lincoln-low-22.jpg)](lincoln-low-22.jpg) | [![Washington Avenue looking into Lincoln Road, medium 14:00](lincoln-medium-14.jpg)](lincoln-medium-14.jpg) | [![Washington Avenue looking into Lincoln Road, medium 22:00](lincoln-medium-22.jpg)](lincoln-medium-22.jpg) |
| Flamingo Park from Meridian Avenue | [![Flamingo Park from Meridian Avenue, low 14:00](meridian-low-14.jpg)](meridian-low-14.jpg) | [![Flamingo Park from Meridian Avenue, low 22:00](meridian-low-22.jpg)](meridian-low-22.jpg) | [![Flamingo Park from Meridian Avenue, medium 14:00](meridian-medium-14.jpg)](meridian-medium-14.jpg) | [![Flamingo Park from Meridian Avenue, medium 22:00](meridian-medium-22.jpg)](meridian-medium-22.jpg) |
| Washington Avenue looking into Española Way | [![Washington Avenue looking into Española Way, low 14:00](espanola-low-14.jpg)](espanola-low-14.jpg) | [![Washington Avenue looking into Española Way, low 22:00](espanola-low-22.jpg)](espanola-low-22.jpg) | [![Washington Avenue looking into Española Way, medium 14:00](espanola-medium-14.jpg)](espanola-medium-14.jpg) | [![Washington Avenue looking into Española Way, medium 22:00](espanola-medium-22.jpg)](espanola-medium-22.jpg) |
| Adjacent turnarounds on Jefferson Avenue and Española Way | [![Adjacent turnarounds on Jefferson Avenue and Española Way, low 14:00](turn-low-14.jpg)](turn-low-14.jpg) | [![Adjacent turnarounds on Jefferson Avenue and Española Way, low 22:00](turn-low-22.jpg)](turn-low-22.jpg) | [![Adjacent turnarounds on Jefferson Avenue and Española Way, medium 14:00](turn-medium-14.jpg)](turn-medium-14.jpg) | [![Adjacent turnarounds on Jefferson Avenue and Española Way, medium 22:00](turn-medium-22.jpg)](turn-medium-22.jpg) |
| Washington Avenue turn below the northern cut | [![Washington Avenue turn below the northern cut, low 14:00](edge-low-14.jpg)](edge-low-14.jpg) | [![Washington Avenue turn below the northern cut, low 22:00](edge-low-22.jpg)](edge-low-22.jpg) | [![Washington Avenue turn below the northern cut, medium 14:00](edge-medium-14.jpg)](edge-medium-14.jpg) | [![Washington Avenue turn below the northern cut, medium 22:00](edge-medium-22.jpg)](edge-medium-22.jpg) |
| West parking, motor lane and protected cycleway | [![West parking, motor lane and protected cycleway, low 14:00](tenth-low-14.jpg)](tenth-low-14.jpg) | [![West parking, motor lane and protected cycleway, low 22:00](tenth-low-22.jpg)](tenth-low-22.jpg) | [![West parking, motor lane and protected cycleway, medium 14:00](tenth-medium-14.jpg)](tenth-medium-14.jpg) | [![West parking, motor lane and protected cycleway, medium 22:00](tenth-medium-22.jpg)](tenth-medium-22.jpg) |
| North-up street grid | [![North-up street grid, low 14:00](grid-low-14.jpg)](grid-low-14.jpg) | [![North-up street grid, low 22:00](grid-low-22.jpg)](grid-low-22.jpg) | [![North-up street grid, medium 14:00](grid-medium-14.jpg)](grid-medium-14.jpg) | [![North-up street grid, medium 22:00](grid-medium-22.jpg)](grid-medium-22.jpg) |

## Performance at the player starts

Peak counts across four settled frames per hour at 14:00 and 22:00. The number of light key changes remained zero. The curb and path geometry uses the existing near batches and releases with them.

| Start | Tier | Draws | Triangles | Texture MB |
| --- | --- | ---: | ---: | ---: |
| Ocean Drive player start | Low | 198 | 681,835 | 162.9 |
| Ocean Drive player start | Medium | 371 | 1,695,613 | 475.0 |
| Lummus Park player start | Low | 192 | 642,622 | 152.2 |
| Lummus Park player start | Medium | 360 | 1,477,057 | 482.1 |
