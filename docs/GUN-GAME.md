# Gun Game

**Lantern Point · 2–10 players · Six minutes**

> Nine stages. Each elimination with your stage weapon moves you up. An early knife elimination moves a rival down. On the last stage, it wins the round.

Pick **Gun Game** on the home screen, join friends or press **Play**, and race through the same nine stages on foot. Everyone is an opponent. An ordinary death costs time, never a stage. When the leader reaches the last stage, you can keep climbing or try to knock them back a stage.

Choose **Menu → Copy Gun Game link** to invite someone. Quick join with `?play=gungame` or enter a named room with `?room=gun-game-1`. Use **Q** on desktop or **WEAPON** on touch to switch between your stage item and Knife. Open **Room standings** from the menu or hold **Tab** to see the ladder.

[Desktop start inside Casa Luma](screenshots/gun-game-desktop.png) · [Touch view](screenshots/gun-game-touch.png)

## 1. One shared ladder

Nine scoring eliminations win a clean run. The RPG and Flamethrower follow Sniper and lead into the final Knife stage.

| Stage | Game item | Next |
| ---: | --- | --- |
| 1 | Sidearm | SMG |
| 2 | SMG | Shotgun |
| 3 | Shotgun | Carbine |
| 4 | Carbine | LMG |
| 5 | LMG | Sniper |
| 6 | Sniper | RPG |
| 7 | RPG | Flamethrower |
| 8 | Flamethrower | Knife |
| 9 | Knife | Round won |

A **stage** is the current assignment. **Eliminations** count credited opponent deaths this round, including setbacks. Standings rank by stage, so the player with the most eliminations can still be behind.

- **Advance.** On stages 1–8, a credited elimination with the assigned item automatically equips the next one, ready to play. Simultaneous eliminations advance you once. Keep position and health. Use the game's normal reloads with unlimited reserves. No pickups or loadout choices.
- **Setback.** On stages 1–8, switching to the optional Knife and earning an elimination drops the victim one stage, down to a minimum of 1. The attacker stays on their stage and returns to their assigned item with its previous ammo count. Against a stage 1 rival, only the elimination counts.
- **Finish.** On stage 9 the Knife is the only item. The first credited Knife elimination on this stage ends the round. Reaching stage 9 alone does not win. A finishing elimination has no setback effect. Players who finish on the same server tick share the win.
- **Delayed effects.** A projectile or burn keeps its original item, life, round and stage credit even if the player switches to Knife. A stale effect cannot promote a player again. Pauses freeze active effects. Results clear them. Both houses stay intact.
- **Death.** Respawn on the current stage. Self and environmental deaths add one death only. No credit for assists or nonparticipants, no bonuses for streaks or hit location.

**Example.** Jo reaches Knife. Sam is on stage 3 and gets a Knife elimination against Jo. Jo respawns on Flamethrower, Sam stays on Shotgun, and the lead is back in play. If Jo had scored the Knife elimination instead, the round would be over.

## 2. Round and roster

| Phase | What players see | Server transition |
| --- | --- | --- |
| Waiting | Explore the arena. “Waiting for one more player” and a room link. | No damage or scoring. Two connected players start the countdown. |
| Countdown | Five seconds at assigned starts, movement and attacks locked. | Cancel to waiting below two. Include new arrivals. At zero, start a fresh round at stage 1 with full health. |
| Live | Six minutes, unlimited respawns. | A finish wins. If time expires without one, declare a draw and show the leading stage. This keeps the final challenge mandatory. |
| Paused | “Waiting for an opponent” with time remaining. | Below two connected players, freeze play and the round clock. Resume at two. Allow 30 seconds of pause **total** per round, then end as no contest. |
| Results | Winner, shared win, draw or no contest, final standings and next-round timer. | Freeze the result for ten seconds. Stay for the next countdown or return home. Below two, go to waiting after results. |

**Who counts.** Count connected players, including those respawning. Apply joins and departures before each tick, then check population. Only live play permits damage and scoring. Pausing stops all gameplay timers. The pause budget runs on room ticks. At zero, any continued or new shortage ends the round without a winner.

| Roster change | Rule |
| --- | --- |
| Fresh join | Enter live or paused rounds at stage 1 with full health. Count toward resumption. During results, wait for the next round. |
| Connection lost | Remove the player from combat. Hold their slot for the existing reconnect grace (default 30 seconds). Live respawn and protection timers keep ticking while away. |
| Valid resume | Restore same-round stage, stats, health, position and inventory. Relocate if blocked. Grant no new protection unless a respawn came due. During results, show the frozen result. |
| Leave or grace expires | Remove the player and their progress. Preserve frozen results. Clear the match immediately when no occupied or held slots remain. |
| New round | Clear previous round data, including for held slots. A later resume follows the fresh join rule. |

## 3. Lantern Point arena

Use the city’s fixed afternoon lighting (`FROZEN_DAY_HOUR`). The central intersection connects Lantern Park, Caffè Lanterna, Palazzo Mare and Casa Luma. Players can cross both motor courts, enter either house on foot and take the stairs to the upper floors.

- Enclose all four blocks of [Lantern Point](../packages/shared/src/world/city.ts) at `x −68…66, z −490…−378` metres. Keep the café, houses, gardens and pools inside. Keep the docks and bridge outside. Estate activities and payouts stay disabled.
- Show the perimeter on the minimap and in the world with temporary event barriers. Share the boundary between prediction and the server. Block exits and return an escaped player to their last valid position without a score change. Keep scenery intact across rounds.
- Use 36 starts. Keep the 18 street starts and add five inside each house (three downstairs and two upstairs), six on the estate grounds, one in the park and one in the café. Check the intended floor and standing clearance against real colliders so indoor players never land on the roof. Space starts so one player can block at most one. Assign distinct seeded starts for the countdown.
- For respawns and live joins, prefer an unobserved free start. Rotate through the shuffled starts from the player’s previous position in the list, treating every spot at least 40 metres from the nearest living opponent as equally far. When none meets that distance, use the farthest spot in the preferred group. Reserve simultaneous placements in player ID order. Reject an invalid layout before opening the room. If a runtime placement still fails, retry for one second, then end as no contest and log the blocked starts.
- Respawn after **two seconds** at full health with the assigned item. Give mid-round joins and respawns **1.5 seconds** of visible damage immunity, ending as soon as the server accepts their first attack, before it resolves. No protection at countdown release. Shorten the local death camera to fit the two-second delay. Avoid changing other modes' four-second respawn.

## 4. What the player sees

Home card copy is **“Race through nine weapons. Finish with the knife.”** Use the existing room browser, quick join, invite links and capacity limits. A full server shows the usual unavailable message.

| During play | Example |
| --- | --- |
| Compact HUD | **3/9 · Shotgun** → Carbine · Leader 5/9 · 03:42 |
| Knife selected early | **Setback** · Rival loses 1 stage (minimum 1) · You stay at 3/9 |
| Promotion or setback | **Stage 4 · Carbine** or **Set back by Sam · 9 → 8** |
| Player reaches the final stage | **Jo is on Knife** for the room. Jo sees **One elimination to win**. |
| Death | **Back in 2s · Sniper** with a countdown to the actual respawn |

Use **Q** or the phone **WEAPON** button to toggle between the assignment and Knife. Hide the toggle on stage 9. Limit direct selection and the menu to the same legal choices. Keep current movement and camera controls. Use text and icons alongside color, with no overlay over the phone controls.

**Room standings** (hold **Tab**) shows stage, item, eliminations, deaths and connection status alongside existing ping and mute controls. Equal stages share rank, with stable player ID order within ties. Show away players separately and exclude them from the lead. Pin finishers above all other players in results. Hide city economy, wanted level and unrelated activity prompts.

## 5. Server contract and integration

The round controller lives in [server GunGame](../packages/server/src/gun-game.ts), the ladder in [shared rules](../packages/shared/src/gun-game.ts), and the display in [GunGameView](../packages/client/src/gun-game-view.ts). Paths below start at `packages/`.

1. **Routing.** Append `gungame` to `GAME_MODES` in `shared/src/net/session-codec.ts`. Preserve all existing indices. Add **Gun Game** to the client lobby, home and room standings, and `server/src/room-manager.ts`. Support `?play=gungame` and `?room=gun-game-1` including `modeOfRoomId`. Handle `?play=gungame` before the client’s `?at` shortcut and ignore custom arrival positions on the server. Preserve access checks and shared room limits.
2. **Room isolation.** Give `gameRoomOptions` and `Room` an explicit arena policy. Audit existing non-zombie defaults. Disable vehicles, traffic, NPCs, police, squads' gameplay benefits, shops, pickups, gear, missions, damage to scenery and world activities. Reject disallowed commands server-side, including queued input. Keep names, looks, friends, chat and mutes.
3. **Accounts.** Keep sign-in and session replacement. In `server/src/game-server.ts` restore appearance only. Add read-only sessions in `server/src/accounts/sessions.ts`. Skip room saves for periodic updates, leave, replacement and shutdown, including time played and lifetime stats. Preserve pending city saves and retries. Never write a zeroed city save.
4. **Authority.** Put the ordered `Weapon` constants, arena bounds and timings in shared code (`Weapon.Rifle` displays as Sniper). One server controller per Gun Game room owns phase, round ID, timers, spawns, per-player stage and round totals. Use simulation ticks and seeded randomness. Give each spawn a new life ID and each assignment change a new stage revision. Restrict both owned and selectable items, including the default Fists fallback. Clear queued actions, pending damage, timers and inventory on round reset. No extra per-tick work in other modes.
5. **Credit.** Carry the source item, round, attacker life and stage revision from the accepted action through `Combat.hurt` to `Room`. The current death notice reads the item held at death, which can differ from the source. Validate against live opponents and the originating assignment. Reject stale actions. Deduplicate deaths by round, victim and victim life. Never score from the client, kill feed or saved tallies.
6. **Ordering.** Resolve all valid deaths in a live tick using pre-tick stages. Count each credited elimination but allow at most one advance per player per tick. Apply advances, then setbacks, even on trades. A player who earns both in one tick respawns on the original stage. If any finish is valid, count that tick's eliminations and deaths but skip stage changes and timeout. All distinct finishers on that tick share the win. Score the last live tick, then expire the clock. Ignore later events.
7. **Sync.** Send reliable full mode state on join, resume and each discrete change. Send round ID, increasing state revision, server tick, phase, phase time left, remaining live time and pause budget. Include participant IDs, stages, totals, presence, protection and respawn time left. Report all times in ticks. Extrapolate locally between messages, freezing gameplay timers while paused. Include event reasons and actor IDs for notices. Freeze named standings, outcome and winner IDs at the end. Ignore duplicate or older revisions within a round and all earlier rounds. Reset the revision check on a fresh connection and suppress notices on initial sync. Bump `PROTOCOL_VERSION` and round-trip every phase.

## 6. Regression checks

| Step | Exit check |
| --- | --- |
| 1. Rules and protocol | Seeded tests cover the nine-elimination run, stage-1 floor, 9 → 8 setback, trades, duplicate deaths, stale actions, simultaneous finishes, final tick, timeout and pause exhaustion. Codec tests preserve existing mode bytes and reject invalid state. |
| 2. Room and arena | Exercise real collisions at every start, the intersection, café doorway and both estates’ entrances and stairs. Verify spawn selection, protection cancellation and input restrictions. Compare a signed-in player's city progress before and after a match, reconnect, account replacement and shutdown. |
| 3. Lobby and match UI | Two real browser clients join by different routes, trigger a setback, finish and rematch. Both see identical results and reset. Check a third late join, a reconnect in each phase, a phone viewport, and untouched Free Roam, Night and Zombie Survival. |
| 4. Release checks | Run focused tests, typecheck, lint, full tests and multiplayer e2e. Include desktop and phone captures. Require CI and full-ci for the network and server changes. Test mixed full rooms under existing performance budgets. |

## 7. Open threads for playtesting

Use these checks to tune the prototype before release.

- **Can players finish?** In ten rounds each at 2, 4 and 10 players, target at least eight finishes per group and a median of 2–5 minutes. Record stage duration and setbacks locally. If rounds stall, compare the same ladder without early setbacks before changing the shared items.
- **Is the intersection too crowded?** Review the full-room sessions for blocked starts, repeated deaths within three seconds of spawning and players unable to cross between halves. Adjust starts or bounds before adding a second arena. The arena still needs human balance testing at these player counts.

**Outside this release** are teams, bots, custom ladders, extra arenas, new items, rewards and persistent rankings. Revisit variants after the first arena passes. Persistent rankings would require a separate storage and abuse-review design. No first-release match history would be available to backfill.
