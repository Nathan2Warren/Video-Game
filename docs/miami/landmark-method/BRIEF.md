# MI6 landmark brief (read all of this first)

You are building ONE real South Beach Art Deco hotel for a browser game's 1:1 "real Miami" area, as a hand-written
**facade record**: one JSON file that the game's Deco kit turns into the drawn building and its colliders. No code. Another
agent builds each neighbouring hotel at the same time; an integrator (who started you) merges everything.

The owner's bar: **realistic, recognisable, not cartoonish, and no ugliness from any angle, day or night.** They recently
caught floating lamp heads in another piece of work and are tired of pointing out flaws. Hunt for them yourself.

## Read first (in this order)

1. `docs/miami/facades.md` in `/home/user/Video-Game`: the whole page. It is the authoring guide.
2. `FacadeRecord` and its parts in `packages/shared/src/world/miami/deco-facade.ts` (the type is the reference;
   `checkFacade` in the same file is what validates you).
3. The four shipped records in `assets/miami/facades/` (`colony.json`, `breakwater.json`, `cardozo.json`,
   `clevelander.json`) and what they look like: `/mnt/project-files/miami-island/mi5/<key>/<key>-<view>-<quality>-<time>.png`
   (look at 3 or 4 images, for instance colony front/corner by day and night, to learn what the kit's features produce).
4. Your ticket: `/home/user/mi6/tickets/issue-<n>.md`. Your landmark's row in `assets/miami/landmarks.json` (by key) and
   in `docs/miami-recreation/handoff-2/facades/landmark-facades-v3.csv` and `.../facades/landmark-photos-v3.csv`.

## Where the ticket is out of date (the architecture contract wins)

- **Destruction:** hero buildings are built solid and are not destructible yet (docs/miami/ARCHITECTURE.md section 9;
  their chunks come in phase MI14). Skip the ticket's "MI2 chunks" criterion. Say so in your report.
- **Base height:** the hero view stands the building on the shared ground height for you. Never write a ground height.
- **Registration is already done:** your key, footprint id and `?at=` place are in the hero table, with a stub record at
  `assets/miami/facades/<key>.json`. World coordinates in the ticket are in an old frame; ignore them. Records use
  **packet-local metres** (see facades.md) and your tools print them.
- **Photos:** the reference photos are on Wikimedia Commons, which this machine's network may refuse. Try once at the
  start and once before your final pass:
  `mkdir -p /home/user/mi6/<key>/photos && curl -sSL -A "landmark-reference/1.0" -o /home/user/mi6/<key>/photos/ref1.jpg "https://commons.wikimedia.org/wiki/Special:FilePath/<File name from the photos CSV>?width=1280"`
  (check with `file` that it is a JPEG, then look at it with the Read tool). If the host is refused, do not try other
  hosts: build from the ticket, the facade row, and what you reliably know of the real building, and say in your report
  that it was built without sight of the photos. Photos are never copied into the repository or the project files.
- Names: every sign reads the **parody name** (`gameName`), never the real one. Ticket hex colours and the measured roof
  height are binding. Storeys: the ticket's number unless the measured roof makes it implausible (say why).

## How you work

Your scratch folder is `/home/user/mi6/<key>/`. Keep your draft there as `draft.json`. Start from your own design, not
the stub.

```
# faces of your footprint (edge numbers, lengths, compass facing, where u = 0 is), plus validation, triangles and signs
cd /home/user/Video-Game/tools/miami && pnpm exec tsx /home/user/mi6/check-record.ts /home/user/mi6/<key>/draft.json

# screenshots from the real game (a dev server is already running on :5173; never start or stop one)
cd /home/user/Video-Game && flock /tmp/mi6-shots.lock node tools/miami/deco-shots.mjs \
  --record /home/user/mi6/<key>/draft.json --view front,corner-left --quality low --time 14 \
  --out /mnt/project-files/miami-island/MI6/<place>/wip/
```

- **Always take screenshots through `flock /tmp/mi6-shots.lock`**: four agents share this 4-CPU machine with software
  rendering, and one page at a time is all it can do. A Low page takes about 40 s plus 4 s a view, Medium about 60 s.
  You may wait a few minutes for the lock. Give Bash a timeout of 600000.
- Iterate on Low by day; check Low at night (`--time 22`) once the day look is right; then one Medium pass. Budget
  yourself about 12 screenshot rounds. Look at every image you take with the Read tool, critically.
- Use `--camera x,y,z,tx,ty,tz --name <name>` (packet-local x and z) for close-ups of anything doubtful: the porch,
  the sign, a corner, the roof from above, the back.
- `deco-shots.mjs --record ... --frames` also prints the faces.
- The shot may be taken before the grey neighbouring massing streams in; missing grey boxes are not your bug.

## Hard rules

- **Touch nothing in the repository** except, at the very end, replacing `assets/miami/facades/<key>.json` with your
  final record (keep `"frame": "packet-local"`, add `provenance` and `refs` like the shipped records). No git commands,
  no generators, no edits to code, tests, docs or other records. No `pnpm dev`, no killing processes.
- **The kit is fixed for you.** If the building needs something the kit cannot do, use the closest thing it can, and
  describe the gap in your report (what, where, why it matters) so the integrator can extend the kit once for everyone.
- **Sidewalk stays clear.** Porches, steps, decks, walls and furniture must stay on the lot, off the public sidewalk.
  Work out how much room there is between your front wall and the sidewalk from `assets/miami/streets.json` (Ocean
  Drive's centreline and `widthM`) and the neighbouring shipped heroes' porch depths, and write the numbers in your
  report. Overhangs (canopies, eyebrows, fins, signs, awnings) need 2.4 m clearance underneath.
- **Budgets:** about 20,000 triangles for the whole record (30,000 is a hard limit; the checker prints it). At most 3
  lettered signs, no larger than the real ones: every hotel in the district shares one 1024 px sign atlas. No new
  textures, lights or models. Site palms: only where the real lot has them, at most 4.
- Neighbours: Ocean Drive hotels stand shoulder to shoulder. Side walls that face a neighbour a metre or two away are
  plain party walls with a few windows; do not dress them like fronts. The back faces an alley: simple but not blank.

## What "done" looks like

1. `check-record.ts` says `checkFacade: ok`, triangles inside budget, no sign dropped or shrunk.
2. You have looked at the front, both corners, the aerial and the street view by day and by night on Low, and the same
   on Medium, and fixed what was wrong: parts floating or sunk, z-fighting or flicker patterns, windows cut by bands,
   fins or bay edges, signs that clip, read backwards or are illegible, lettering too big or small for the building,
   blank or repetitive walls, a roof that looks empty or cluttered from above, a porch nobody could walk onto, colours
   that read cartoonish or washed out, neon that is garish or invisible at night.
3. The building is recognisable as the real hotel to someone who knows Ocean Drive: its massing, symmetry, storey
   count, signature features and colours.
4. Final screenshots: the full default set (five views, Low and Medium, 14 and 22) in
   `/mnt/project-files/miami-island/MI6/<place>/` (run deco-shots with `--out` there and no `--view/--quality/--time`,
   about 6 minutes, through flock), plus any close-ups worth keeping. Delete your `wip/` folder.
5. `assets/miami/facades/<key>.json` replaced with the final record.
6. `/home/user/mi6/<key>/approximations.md`: one Markdown table row per estimate you made
   (`| item | what was built | basis | confidence |`): storey split, colours beyond the two ticket hexes, sign and fin
   sizes, night look, anything done without a photo.
7. `/home/user/mi6/<key>/REPORT.md`: what you built (a paragraph), each acceptance criterion of the ticket as
   met / not met / superseded with a line of evidence, the sidewalk numbers, triangles and signs, kit gaps, and an
   honest list of what still looks wrong or unlike the real building. Do not claim something you did not check.

Your final message back should be that report, short: what is done, what is not, kit gaps, known flaws.
