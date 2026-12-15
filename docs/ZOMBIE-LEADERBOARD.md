# Zombie Survival records

Last Crossing has separate rooms. Its results stay in the room and never enter the public Survival leaderboard.

Select Zombie Survival in the lobby or open the room standings during a game to see the all-time top ten across rooms. The result screen shows the highest wave and kill count alongside the existing room scores.

A squad ranks by the highest wave reached, then by total infected kills. The earliest finish wins an exact tie. The server records a game when the squad falls or the last player leaves after reconnect grace. A game needs a kill or a second wave to qualify. The same group can earn more than one spot.

The public board credits participants, including fallen teammates, up to room capacity. Guests appear as “Guest” without saving their room aliases. Signed-in players appear under their current username. Deleting an account replaces its credit with “Former player”, even if the squad finishes later. The server supplies the score, player count and finish time. The read-only endpoint is `GET /api/zombies/leaderboard`. Only ten results are retained.

A rescue keeps the original participant and score. Downed survivors receive no wave-clear points. The last standing survivor falling ends the run immediately, even with rescue time left. Only co-op runs qualify for this board. Playable infected remain reserved for explicitly opted-in Turned rooms with local results.

The larger-horde trial uses the same scores and ranking rules. Keep trial servers on an isolated records store so trial runs do not enter the public standings.

## Hosting

With the PostgreSQL account store enabled, the existing migration runner creates `survival_records` and `survival_record_accounts`. Instances using the same database share one board. Server-side writes run after simulation work. No browser can submit a score.

With accounts off, the standalone server uses `~/.video-game/zombie-records.json` by default. Set `ZOMBIE_RECORDS_FILE` to a writable file on a persistent volume for hosts with ephemeral disks. Use one server process per file. Servers with in-memory accounts also keep their records in memory. Embedded test servers use memory unless a store is provided.
