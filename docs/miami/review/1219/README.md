# Miami River and Brickell Key • #1219

[Miami River](https://goytheftauto.live/?at=miami-river) · [Brickell Key](https://goytheftauto.live/?at=brickell-key) · [Water between the banks](https://goytheftauto.live/?at=-1220,4660,0)

The shipped terrain now meets the measured south-bank edge. The concrete faces on both banks and the Key extend below the bed. [Ground controls, uncertainties and edge types](../../approximations.md#river-quays-and-brickell-key-1219)

## Comparing the coast

The left half of each pair is the local game on Medium. The right half is NOAA imagery. The view looks straight down with north up. Each half spans 1,125 × 750 m at the waterline. Tall roofs and the space they obscure vary with camera perspective. The older photograph also shows buildings that have since changed. Use the shoreline for comparison.

### River mouth and Brickell Key

![River mouth and Brickell Key, game and reference](compare-key.jpg)

*NOAA orthophoto acquired 2023-10-21* · Packet centre (−5480, 836).

### Downtown bayfront

![Downtown, Port Boulevard and Miamarina, game and reference](compare-bay.jpg)

*NOAA orthophoto acquired 2023-10-21* · Packet centre (−5420, −397).

NOAA Digital Coast, Miami 2023 RGBN, CC0. The comparison uses the RGB channels from [579000e2853000n](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2853000n.tif) and [582000e2853000n](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/582000e2853000n.tif). The game uses CUSP for the waterline. Sampling both ways at intervals of at most 10 m gave a maximum distance of 1.908 m at the existing north-bank clearance and under 0.06 m at the Key.

## Player views

Each sheet shows **Low above Medium** and **14:00 left, 22:00 right**. Click an image for the full 1,080 × 720 frames. These are local Chromium WebGPU captures. The camera follows the player for the two place links and the cruiser. For the other views the game camera is set to the indicated position. The browser started in a quiet room with traffic, pedestrians, dogs and police off.

| [River arrival](miami-river.jpg) | [Key arrival](brickell-key.jpg) |
| --- | --- |
| ![South-bank arrival](miami-river.jpg) | ![Brickell Key arrival](brickell-key.jpg) |
| [Cruiser facing upstream](paloma.jpg) | [River mouth looking west](mouth.jpg) |
| ![Boarded Paloma](paloma.jpg) | ![River mouth](mouth.jpg) |
| [Along the measured quay](quay.jpg) | [South wall from the river](wall.jpg) |
| ![Quay beside the control](quay.jpg) | ![Waterline](wall.jpg) |
| [North of the Key](north.jpg) | [South of the Key](south.jpg) |
| ![North](north.jpg) | ![South](south.jpg) |
| [East of the Key](east.jpg) | [West of the Key](west.jpg) |
| ![East](east.jpg) | ![West](west.jpg) |
| [Bayfront from 300 m out](bayfront.jpg) | [West wall looking downriver](inland.jpg) |
| ![Bayfront](bayfront.jpg) | ![West wall](inland.jpg) |
| [River and Key overhead](aerial-key.jpg) | [Downtown overhead](aerial-bay.jpg) |
| ![Key overhead](aerial-key.jpg) | ![Bayfront overhead](aerial-bay.jpg) |

[Waterline before and after](waterline.jpg) shows the same camera and time with the previous ground on the left and the adjusted ground on the right. The wall foot is underwater. Its clearance was checked against the bed mesh separately.

Riverfront references on Commons, linked only — [Brickell Miami Florida Skyline 31 August 2023](https://commons.wikimedia.org/wiki/File:Brickell_Miami_Florida_Skyline_31_August_2023.jpg), Phillip Pessar, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), and [2010 Miami River](https://commons.wikimedia.org/wiki/File:2010_Miami_River.jpg), Nicholas Hartmann, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

## Checks

- The coordinate link starts the player swimming. For the boarding check a Paloma was placed beside that swimmer. The player boarded with E and drove upstream with W. The separate server tests steer a Paloma and a speedboat from the Atlantic through both I-95 decks at full throttle. These tests isolate clearance from fuel range.
- The river survey, the shallows and the CUSP rings are unchanged. The west Rickenbacker fill is already separate land. No new island connection was added.
- Keyboard drives on Low and Medium each covered about 70 m in the river and reached 10 m/s at the waterline. The longer routes in `miami-tables.test.ts` check both I-95 carriageways, ground contact, speed and hull lift on the streamed survey.
- On contact, the walking tests in `miami-tables.test.ts` follow the ground through the south control, the narrow gap beside the Epic podium on the north and the east bank of the Key. `ground-pack.test.ts` reads the five control heights from the decoded terrain. `coast.test.ts` covers both widths, enclosure, CUSP offsets, bank types and the west opening.
