# Zombie Survival waves

The server counts living survivors when the countdown or breather ends. Each additional survivor adds 25% of the solo wave. A late join or a loss changes the following round. The current wave keeps its count.

| Wave | Solo | Two players | Four players | Regular spawn limit on the street | Specialist share |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 24 | 30 | 42 | 16 | 0% |
| 2 | 36 | 45 | 63 | 20 | 20% |
| 3 | 48 | 60 | 84 | 24 | 20% |
| 5 | 72 | 90 | 126 | 24 | 20% |
| 8 | 108 | 135 | 189 | 24 | 20% |
| 9 | 112 | 140 | 196 | 24 | 21% |
| 12 | 124 | 155 | 217 | 24 | 22% |
| 17 | 144 | 180 | 252 | 24 | 25% |
| 20 | 156 | 195 | 273 | 24 | 25% |

Wave 1 sends two enemies at a time solo and four at a time for four survivors, every 0.7 seconds when there is room. The server holds the rest in a queue. Converted bystanders can bring the live total to 32. The HUD shows 255+ when the remaining count reaches the one-byte limit, then counts down exactly below that.

If the squad moves too far from the streets, pending infected stay in the queue and the wave gives no clear bonus. Return to a street with a connected sidewalk corner 28–70 metres from the nearest survivor. Spawning resumes at the usual pace.

Solo waves add 12 arrivals each round through wave 8. After that they add four per wave before squad scaling. Health levels off at 2.75 times base health on wave 8. Normal bite damage tops out at 30 on wave 7.

## Harbor Key city clock

The server starts Outbreak at wave 1, Evacuation halfway through wave 2, Rolling blackouts at wave 4, Grid failure halfway through wave 5, Storm at wave 7 and Isolation halfway through wave 8. Isolation lasts for the rest of the run. Survival stays endless.

Halfway means the first tick with at least half the original arrivals resolved, rounding up. A scheduled infected resolves once on death or permanent distance removal. A failed placement stays queued. Converted civilians, officers and fallen players never advance the city. The remaining count includes pending arrivals, living infected of every origin and pending player rises. A pending rise can hold a clear until its four-second deadline.

The server records the wave 5 warning at 40%, each stage’s start tick and the rain intensity carried over from the previous stage. Breaks preserve the stage. A wipe takes priority over a transition or clear. Results preserve the final stage until reset. Client delivery, lighting, sound and weather effects are separate work.

## Who spawns

Wave 1 has only ordinary walkers and runners. From wave 2, each group of five has one specialist and one uncommon infected. After wave 8, an extra specialist replaces an ordinary spawn in selected groups. The increase reaches five extra specialists per hundred arrivals on wave 17. These slots rotate among Vault, Reeler, Hitch and Ram.

The percentages describe the rotation over 100 spawns. Actual waves can end partway through a group. A Brute takes the first specialist slot every fifth wave. A Collector takes an ordinary slot every sixth wave. Neither adds to the scheduled total. The runner roll applies only to ordinary spawns.

## Evacuation

The server limits moving traffic, walkers and fresh police responses to these percentages of the configured pools, rounding down. An empty pool stays empty. Casualties still count against the finite roster. Street and island pools drain separately as cars drive away and pedestrians flee.

| Stage | Moving traffic | Walkers | Fresh police |
| --- | ---: | ---: | ---: |
| Outbreak | 100 | 100 | 100 |
| Evacuation | 70 | 75 | 75 |
| Rolling blackouts | 35 | 40 | 40 |
| Grid failure | 10 | 15 | 0 |
| Storm | 0 | 5 | 0 |
| Isolation | 0 | 0 | 0 |

Parked transport remains available. Crime still generates heat. Existing pursuers keep their orders and the outbreak squad can withdraw out of sight from Grid failure onward. Normal recruitment resumes after results.

## Damage between waves

On Harbor Key and its beach, damaged buildings and broken windows last through the result screen, even if everyone drives away. Fire still burns out. A panel remains until destroyed, replaced or deprived of its support. Other districts keep their repair and unloading rules. The server restores the map before the next squad starts, including when the last player leaves after reconnect grace.
