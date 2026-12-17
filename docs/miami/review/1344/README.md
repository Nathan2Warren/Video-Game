# Miami boat passage (#1344)

The owner chose navigability for AC8 and AC9. The Paloma draws 0.78 m and the speedboat 0.60 m. The shared game bed provides a minimum depth of 1 m along the direct bay approach past Brickell Key and along South Beach. Deeper readings and the original survey are unchanged. See [clearance widths and survey limits](../../approximations.md#boat-clearance-1344).

![The Paloma passing the shoal at Brickell Key](paloma-approach.png)

The local game client held forward across the shoal at 10 m/s. The server sampled 0.618 m of surveyed water and 1 m of playable water at the capture point. Client and server agreed on the waterline. Before the adjustment the Paloma contacted the bed for 119 simulation ticks on the direct route. Afterward both boats cleared the direct approach, the northern approach and a 22-waypoint Atlantic route without grounding.

## Trips with player input

A local game room received steering and throttle input every tick after boarding. These trips used the clearance adjustment. The boats stayed at full speed after acceleration.

| Boat | Route | Distance | Speed | Fuel left |
| --- | --- | ---: | ---: | ---: |
| Paloma | Inside Government Cut to the Miami River | 6.03 km | 10 m/s | 3.2% |
| Speedboat | Atlantic approach through the Cut and bay to the river | 7.46 km | 16 m/s | 25.0% |

The longer trip exceeds the Paloma’s range on one tank. Starting farther out, it ran out of fuel after 6.27 km and stayed afloat. Fuel use is unchanged. On a separate full-throttle pass south of the port, the speedboat met a 0.138 m shoal and slowed from 16 to 7.3 m/s.

## Local browser review

The owner authorized local headless Playwright. These route views were taken during integration before the final clearance adjustment and rebase. The Paloma frame above was taken after the adjustment. For each browser segment the server positioned a seated driver, then the browser applied forward input. Day and night views show different points as the boat coasted. The HUD was hidden.

| Location | Low day | Low night | Medium day | Medium night |
| --- | --- | --- | --- | --- |
| Government Cut | [14:00](cut-low-14.png) | [22:00](cut-low-22.png) | [14:00](cut-medium-14.png) | [22:00](cut-medium-22.png) |
| Biscayne Bay | [14:00](bay-low-14.png) | [22:00](bay-low-22.png) | [14:00](bay-medium-14.png) | [22:00](bay-medium-22.png) |
| Miami River | [14:00](channel-low-14.png) | [22:00](channel-low-22.png) | [14:00](channel-medium-14.png) | [22:00](channel-medium-22.png) |
| Flats | [14:00](flats-low-14.png) | [22:00](flats-low-22.png) | [14:00](flats-medium-14.png) | [22:00](flats-medium-22.png) |

Local starting views with the development client on port 5444 and game server on port 8844 are [Miami](http://127.0.0.1:5444/?at=miami&quality=low&time=22&webgl&server=http%3A%2F%2F127.0.0.1%3A8844), [MacArthur](http://127.0.0.1:5444/?at=macarthur&quality=medium&time=22&webgl&server=http%3A%2F%2F127.0.0.1%3A8844) and [Miami River](http://127.0.0.1:5444/?at=miami-river&quality=medium&time=14&webgl&server=http%3A%2F%2F127.0.0.1%3A8844). These open the area. The boat setup is separate.

## Survey and route

The map plots the original 10 m grid, chart soundings, dredged areas and the direct speedboat route. The dots and lines describe the source and the game test. The gameplay minimum is excluded from the survey plot.

![Miami survey depths and the speedboat route](depth-map.png)
