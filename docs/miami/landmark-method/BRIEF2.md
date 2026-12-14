# MI6 second pass: match the real photos

Read `/home/user/mi6/BRIEF.md` first: its commands, hard rules, budgets and "done" list all still apply, except where
this page says otherwise.

## What happened

A first agent built your hotel **without seeing any photo** (the photo host was blocked) from research notes. The host
is open now, and the photos show the research notes were wrong about signature features of these hotels (a sign blade
that does not exist, the wrong colours, the wrong storey count). Your job is to make the building **look like the real
one in the photos**. Keep whatever the first pass got right; rewrite what it got wrong. Do not defend the first pass.

Inputs for you:
- the first-pass record, installed at `/home/user/Video-Game/assets/miami/facades/<key>.json` (copy it to your scratch
  folder `/home/user/mi6/<key>/pass2/draft.json` and work there);
- the first-pass screenshots in `/mnt/project-files/miami-island/MI6/<place>/`;
- reference photos already downloaded to `/home/user/mi6/photos/<key>/` (look at every one with the Read tool);
- the ticket, as before.

## Who wins when sources disagree

1. **Measured data**: the footprint and the LiDAR roof height. Binding, as before.
2. **The photos**: massing, storey count, composition, window rhythm, colours, ornament, where and how the name is
   written, the porch, the roof line. Sign text is still the parody name, in the real sign's place, style and colour
   (a real "X HOTEL" sign becomes "<PARODY> HOTEL").
3. **The ticket and the research row**: only where the photos are silent. Where a photo contradicts the ticket (its
   hex colours included: several were sampled from sunset photos), build the photo and write the departure down as a
   row in your `approximations.md`.

Judge colours from surfaces in neutral daylight, not sunset glow or deep shade. Sample them with a few lines of Python
(PIL) rather than by eye, then check the game's render against the photo and adjust: the game's lighting warms and
darkens paint, and what must match is the rendered look, not the hex.

## More photos

You may fetch up to 4 more from Wikimedia Commons if a face of the building is not covered. The site rate-limits this
machine hard, and all agents share the limit:
- search: `curl -sS -A "LandmarkReference/1.0 (game art reference; curl)" -G "https://commons.wikimedia.org/w/api.php" --data-urlencode action=query --data-urlencode list=search --data-urlencode srnamespace=6 --data-urlencode srlimit=15 --data-urlencode "srsearch=<words>" --data-urlencode format=json`
- download (thumbnail only, never the original): `curl -sSL -A "LandmarkReference/1.0 (game art reference; curl)" -o <file> "https://commons.wikimedia.org/wiki/Special:FilePath/<File_name_with_underscores>?width=1280"`, then `file <file>` to check it is an image;
- wait 10 s between requests; on an error page (HTTP 429) wait 40 s and retry at most twice; never loop.
- Other hosts are blocked: do not try them.
Put each photo's Commons URL, author, year and licence in the record's `refs` (the file page or the API's
`prop=imageinfo&iiprop=extmetadata` has them). Photos never go into the repository.

## Method

1. **Photo study first.** Write `/home/user/mi6/<key>/pass2/photo-study.md`: which face each photo shows and from
   where; storeys counted on the photo; the bay rhythm of each visible face as fractions of its width (then metres, from
   the measured edge lengths); heights by proportion to the measured roof; sampled colours; every sign (text, place,
   size, colour, lit or painted); ornament; the porch and what stands on it; the roof line and anything on the roof; and
   a list of **what the first pass has wrong**.
2. **Rebuild the record** to the study. Storey heights: fit the photo's storey count to the measured roof.
3. **Compare like with like.** Take a game shot from the photo's viewpoint (`--camera`, see BRIEF.md) and put it beside
   the photo in one image (PIL, both scaled to the same height) with a caption strip under the photo giving artist,
   year and licence. Look at it critically, list the differences, fix the ones the kit can express, repeat. Do this for
   at least one day photo (and the night photo if there is one). Save the final composites as
   `/mnt/project-files/miami-island/MI6/<place>/compare-<name>.png`.
4. Then the BRIEF.md "done" list: all five views, day and night, Low and Medium; fix ugliness; final screenshot set
   (overwrite the first-pass set, and delete first-pass close-ups that no longer apply, naming each file); install the
   final record; `approximations.md` rewritten for this pass in `/home/user/mi6/<key>/pass2/`.

## A kit upgrade is landing while you work

Another agent is extending the Deco kit right now. Expected in about 60 to 90 minutes: **when the file
`/home/user/mi6/KIT-READY.md` exists, the upgrade is live**; read it for the exact field names. Planned:
vertical stripes and vertical neon lines on a wall; vertical and painted (unlit) lettering on a wall; runs of small
relief motifs (discs, diamonds, chevrons, scallops); glazed square corners and projecting corner window bays; a roof
flagpole; a parked classic car as a site item; canopies without hanger rods; a day colour for neon tubes; side and rear
doors that do not glow like a café; a corner window that lights as one room; fins closed at the back and top; openings
and discs on raised bays; a roof sign without a backing board; a night wash colour.

Until then build everything else, and keep a list (`pending-kit.md`) of exactly which of those you will add and where.
Check for `KIT-READY.md` before each screenshot round. When it lands, the game server may restart once: if a screenshot
run fails, wait 60 s and retry once. If the upgrade has not landed by the time everything else is finished and checked,
finish without it and put the pending list in your report. If the upgrade lacks something you need, use the closest
thing and report the gap.

## Report

Do not write a report file. Your final message is the report: what the photos showed, what you changed from the first
pass, each ticket criterion (met / not met / superseded, with evidence), departures from the ticket, triangles and
signs, sidewalk numbers if the porch changed, kit features used and still missing, and an honest list of what still
differs from the photos. Do not claim a match you did not check in a side-by-side.
