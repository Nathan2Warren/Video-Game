# Zombie Survival records

Select Zombie Survival in the lobby or open the room standings during a game to see the all-time top ten across rooms. The result screen shows the highest wave and kill count alongside the existing room scores.

A squad ranks by the highest wave reached, then by total infected kills. The earliest finish wins an exact tie. The server records a game when the squad falls or the last player leaves after reconnect grace. A game needs a kill or a second wave to qualify. The same group can earn more than one spot.

The public board shows guest and signed-in display names, including fallen teammates, up to room capacity. The server supplies the score, player count and finish time. The read-only endpoint is `GET /api/zombies/leaderboard`. Only ten results are retained.

## Hosting

With the PostgreSQL account store enabled, the existing migration runner creates `survival_records`. Instances using the same database share one board. Server-side writes run after simulation work. No browser can submit a score.

The standalone server uses `~/.video-game/zombie-records.json` by default. Set `ZOMBIE_RECORDS_FILE` to a writable file on a persistent volume for hosts with ephemeral disks. Use one server process per file. Embedded test servers use memory unless a store is provided.
