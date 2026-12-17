# Brickell and Downtown streets · #1221

[Brickell Avenue](https://goytheftauto.live/?at=brickell-ave) · [Biscayne Boulevard](https://goytheftauto.live/?at=-1300,4500,3.14) · [SW 2nd Avenue](https://goytheftauto.live/?at=-2075,4795,0)

These links use the place name or the first Miami frame. The pictures are from local production builds on 1565f3c71 with the #1221 changes, before integration. Chrome used WebGPU at 960 × 540. The game joined at Brickell Avenue and the camera moved to each position. The minimap stays with the player. The closed signs are the existing limit on the Rickenbacker stub.

The separate server tests board a car and drive on loaded street geometry with steering and throttle. They cover Brickell Avenue from the south bridge landing to South Dixie past Rickenbacker (3,032 m), Biscayne from the river to NE 13th (1,975 m), South Miami Avenue through City Centre (295 m) and NW 5th under MiamiCentral (149 m). The test room turns off ambient events and traffic. See [street estimates and exceptions](../../approximations.md#brickell-and-downtown-streets-1221).

## What changed at City Centre

The first pass still drew a solid retail wall across the avenue. The ground floor now follows three separate wings under the continuous upper floor.

| Before the clearance fix | After |
|---|---|
| ![South Miami Avenue blocked by the podium](centre-before.jpg) | ![South Miami Avenue through the podium](centre-low-14.jpg) |

## South Miami Avenue through Brickell City Centre

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![South Miami Avenue through Brickell City Centre, low at 14:00](centre-low-14.jpg) | ![South Miami Avenue through Brickell City Centre, low at 22:00](centre-low-22.jpg) |
| Medium | ![South Miami Avenue through Brickell City Centre, medium at 14:00](centre-medium-14.jpg) | ![South Miami Avenue through Brickell City Centre, medium at 22:00](centre-medium-22.jpg) |

## NW 5th Street under MiamiCentral

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![NW 5th Street under MiamiCentral, low at 14:00](central-low-14.jpg) | ![NW 5th Street under MiamiCentral, low at 22:00](central-low-22.jpg) |
| Medium | ![NW 5th Street under MiamiCentral, medium at 14:00](central-medium-14.jpg) | ![NW 5th Street under MiamiCentral, medium at 22:00](central-medium-22.jpg) |

## Brickell Avenue looking north from SE 8th Street

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![Brickell Avenue looking north from SE 8th Street, low at 14:00](brickell-low-14.jpg) | ![Brickell Avenue looking north from SE 8th Street, low at 22:00](brickell-low-22.jpg) |
| Medium | ![Brickell Avenue looking north from SE 8th Street, medium at 14:00](brickell-medium-14.jpg) | ![Brickell Avenue looking north from SE 8th Street, medium at 22:00](brickell-medium-22.jpg) |

## Biscayne Boulevard at Flagler Street

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![Biscayne Boulevard at Flagler Street, low at 14:00](biscayne-low-14.jpg) | ![Biscayne Boulevard at Flagler Street, low at 22:00](biscayne-low-22.jpg) |
| Medium | ![Biscayne Boulevard at Flagler Street, medium at 14:00](biscayne-medium-14.jpg) | ![Biscayne Boulevard at Flagler Street, medium at 22:00](biscayne-medium-22.jpg) |

## SW 2nd Avenue from the south approach

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![SW 2nd Avenue from the south approach, low at 14:00](approach-low-14.jpg) | ![SW 2nd Avenue from the south approach, low at 22:00](approach-low-22.jpg) |
| Medium | ![SW 2nd Avenue from the south approach, medium at 14:00](approach-medium-14.jpg) | ![SW 2nd Avenue from the south approach, medium at 22:00](approach-medium-22.jpg) |

## SW 2nd Avenue from the Miami River

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![SW 2nd Avenue from the Miami River, low at 14:00](river-low-14.jpg) | ![SW 2nd Avenue from the Miami River, low at 22:00](river-low-22.jpg) |
| Medium | ![SW 2nd Avenue from the Miami River, medium at 14:00](river-medium-14.jpg) | ![SW 2nd Avenue from the Miami River, medium at 22:00](river-medium-22.jpg) |

## Rickenbacker at the end of the playable causeway

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![Rickenbacker at the end of the playable causeway, low at 14:00](closure-low-14.jpg) | ![Rickenbacker at the end of the playable causeway, low at 22:00](closure-low-22.jpg) |
| Medium | ![Rickenbacker at the end of the playable causeway, medium at 14:00](closure-medium-14.jpg) | ![Rickenbacker at the end of the playable causeway, medium at 22:00](closure-medium-22.jpg) |

## The river and the street grid, north up

Compare the two road crossings and the bend between them with the [NOAA 2023 Miami orthophoto](https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/579000e2853000n.tif). The 800 × 450 m window is centred at packet-local (−6120, 550). South Miami Avenue is left of centre, Brickell Avenue is on the right. The camera is perspective, so the towers lean away from the centre. The aerial reference is separate from the game assets.

| Quality | 14:00 | 22:00 |
|---|---|---|
| Low | ![The river and the street grid, north up, low at 14:00](grid-low-14.jpg) | ![The river and the street grid, north up, low at 22:00](grid-low-22.jpg) |
| Medium | ![The river and the street grid, north up, medium at 14:00](grid-medium-14.jpg) | ![The river and the street grid, north up, medium at 22:00](grid-medium-22.jpg) |

## Camera samples

Draw calls and triangles at the unmodified place camera, followed by the largest individual counters across all 36 captures. No light key changes occurred.

| Quality | Camera | Draw calls | Triangles | Texture MB |
|---|---|---:|---:|---:|
| Low | 14:00 | 175 | 333,736 | 117.9 |
| Low | 22:00 | 222 | 500,424 | 134.5 |
| Low | All views, maximum | 222 | 503,251 | 152.4 |
| Medium | 14:00 | 328 | 899,175 | 337.9 |
| Medium | 22:00 | 405 | 1,139,567 | 472.5 |
| Medium | All views, maximum | 599 | 1,494,745 | 494.5 |
