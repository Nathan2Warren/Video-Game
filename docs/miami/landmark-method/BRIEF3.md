# MI6 finishing pass

Read `/home/user/mi6/BRIEF.md`, then `/home/user/mi6/BRIEF2.md`, then this page. The rules, commands, budgets, photo
method and order of authority (measured data, then photos, then the ticket) in those two all still apply. Where this
page differs, it wins.

## Where things stand

- A first agent built your hotel blind. A second agent rebuilt it against the reference photos; its work is in
  `/home/user/mi6/<key>/pass2/` (`photo-study.md`, `pending-kit.md`, `approximations.md`, scripts, photo crops) and
  its record is installed at `/home/user/Video-Game/assets/miami/facades/<key>.json`. Three of the four second-pass
  agents were cut off before they finished, so do not assume the record is complete, checked or tidy.
- **The kit upgrade has landed.** Read `/home/user/mi6/KIT-READY.md` (exact fields and limits) and the updated
  `docs/miami/facades.md`. There is no more waiting: `pending-kit.md` is now your to-do list.
- Your scratch folder is `/home/user/mi6/<key>/pass3/`. Copy the installed record there as `draft.json`.

## Your job

1. **Fresh eyes first.** Before reading the second agent's notes, look at every reference photo in
   `/home/user/mi6/photos/<key>/` (and any in `pass2/` it downloaded), take current game shots from the photos'
   viewpoints, put them side by side, and write your own list of differences (`pass3/differences.md`), most visible
   first. Then read `pass2/photo-study.md` and `pending-kit.md` and merge the lists.
2. **Apply the new kit features** the building needs (stripes, painted or vertical lettering, motifs, glazed square
   corners, flagpole, sign options, canopy without rods, day colours for tubes, wash colour, bulkhead position, parked
   car only if this page's specifics say your hotel gets one).
3. **Close the remaining differences** the kit can express, most visible first. Proportions and colour come before
   ornament: storey heights, bay rhythm, how white the walls render, the sign's size and place.
4. **Hunt ugliness** from every view by day and night, Low and Medium (BRIEF.md "done" item 2). Check the doors the
   kit now dims as service doors are really side or rear doors (`"service": false` where not).
5. **Walkability** (the integrator runs the collider tests on the installed record; make them pass by design):
   - every flight of steps has risers of at most 0.17 m and treads 0.3 m, and the entrance can be walked up from the
     sidewalk;
   - a player walking straight from the `?at=` place toward its look point (both are in
     `packages/shared/src/world/places.ts`, packet-local `mi(x, z)`) must end up stopped by something **drawn** (the
     front wall, a porch rail, a terrace wall) and never inside the building; if that straight line meets your steps,
     the player should climb them onto the porch;
   - nothing solid on the public sidewalk (BRIEF.md).
6. **Finish**: the BRIEF.md "done" list. Final screenshot set (five views, Low and Medium, 14 and 22) overwriting the old
   set in `/mnt/project-files/miami-island/MI6/<place>/`; final side-by-side composites as `compare-<name>.png` there
   (captioned with artist, year, licence), replacing older ones; delete stale close-ups by name; `wip/` gone. Install
   the final record. Write `pass3/approximations.md` as the complete register for this hotel (it replaces the earlier
   ones): one row per estimate or departure from the ticket.

Do not write a report file. Your final message is the report: the differences you found and which are closed; each
ticket criterion (met / not met / superseded, with evidence); departures from the ticket; triangles and signs; kit
features used; kit gaps that still matter; and an honest list of what still differs from the photos or looks wrong.
