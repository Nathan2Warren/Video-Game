# Hero facade records (MI5)

Real Miami’s landmark hotels are hand-written **facade records**, one JSON file per hero in `assets/miami/facades/<key>.json`. The Deco kit builds each record on the unscaled footprint in `assets/miami/buildings.json`, keyed by `buildingId`.

Add the record and its entry in `MIAMI_HEROES` (`hero-list.ts`), its id in `MIAMI_HERO_IDS` (`heroes.ts`) and a place in `PLACES`. Run `pnpm --filter @game/miami hero-footprints`. The generator writes the packet-local footprints, the complete offline reference in `hero-data.ts`, stripped shared collision geometry and lazy district and record modules in `hero-records/`. The generator tests check the grid owners, collision parity, source freshness and the place outside the footprint.

On approach, `HeroDistricts` requests the district once and its module imports each facade. Each district shares one material set. Each 256 m owner tile merges each material once, with its own frustum bounds, palm instances and detail range (150/300/450 m). A delayed import cannot restore a departed district. Leaving releases the buffers, instances, atlas and owned materials. The asset library retains the original palm and kit materials.

The schema is `FacadeRecord` in `packages/shared/src/world/miami/deco-facade.ts` (the type is the reference; this page explains it). `checkFacade()` validates a record against its footprint, and `tools/miami/src/facades.test.ts` runs it on every file in the folder.

## Frames and units

- Metres. Each footprint edge `i` (from `outline[i]` to `outline[i + 1]`) is one **face**.
- A face's own frame: `u` runs along the wall from its **left end as seen from outside, facing it** (0 to the edge's length); `y` is up from the ground; `out` is outward from the wall plane (negative is a recess). `faceFrames(outline)` gives each face's left end, directions, length and compass `facing` (0 N, 90 E).
- To find which edge is which: `node tools/miami/deco-shots.mjs --key <hero> --frames` (or `--id <footprint id>`) prints every edge's length, compass facing and which vertex its `u` 0 is. Ocean Drive fronts face about 90 to 100 degrees; the screenshot presets frame the face looking nearest east.
- `site` items and blocks' `outline`s are in **packet-local metres** (x east, z south, from Ocean Drive and 5th Street; world = local + `MIAMI_ORIGIN`, `docs/miami/ARCHITECTURE.md` section 3), never world coordinates, so moving Miami touches no record. `assets/miami/hero-footprints.json` (and the generated `hero-data.ts`) hold the heroes' outlines packet-local too. Every reader places them first with `placeFacade` and `placeFootprint` (`shared/world/miami/deco-facade.ts`): the hero view, `heroPartsOf` (the colliders), the tests. To turn a world point (say, from `?at=` or the debug camera) into a record's: subtract `MIAMI_ORIGIN` (`miamiToLocal`).
- Storeys: storey 0 is the ground floor (`groundM` tall); storey `s` starts at `groundM + (s - 1) * floorToFloorM`. The roof (top of parapet) is `groundM + (floors - 1) * floorToFloorM + parapetM` and must match the footprint's measured `roofM` within 0.5 m (with `volumes`, the tallest roof built, towers aside, must).
- M3 and Twirl author `entrance.wallStart` as the packet-local left endpoint of the Washington wall. The generator resolves that endpoint to an edge and applies the face marked `"edge": "entrance"`. This keeps Twirl's dressing and threshold on the same wall when #1271 splits off the diner. The lazy `@game/shared/miami-club-entrance` subpath exports `clubEntrance(record, footprint, field)` to place the door and sidewalk queue in world metres, including the local ground height and the door's outward bearing.

## A record by example

```json
{
  "key": "colony",
  "buildingId": "sb-w435587753",
  "frame": "packet-local",
  "gameName": "The Coloni",
  "floors": 3, "groundM": 4.0, "floorToFloorM": 2.9, "parapetM": 1.45,
  "windowPattern": "punched",
  "colours": { "wall": "#f4f2ec", "trim": "#2f6fb5", "glass": "#4d6873", "frame": "#e9e6df", "neon": "#3f8cff", "porch": "#d8cfc0" },
  "groundUse": "cafe",
  "litShare": 0.4,
  "faces": [
    {
      "edge": 1,
      "bays": [
        { "w": 0, "windows": ["shopfront", "pair"] },
        { "w": 5.2, "windows": ["door", "triple"], "colour": "#f4f2ec" },
        { "w": 0, "windows": ["shopfront", "pair"] }
      ],
      "features": [
        { "type": "fin", "u": 19.2, "w": 0.45, "out": 1.4, "y0": 4.4, "y1": 13.5, "colour": "wall", "sign": { "text": "Coloni", "colour": "neon" } },
        { "type": "canopy", "u0": 16.6, "u1": 21.8, "y": 3.1, "out": 2.8, "thick": 0.7, "neon": "neon", "sign": { "text": "Coloni", "colour": "neon" } },
        { "type": "eyebrow", "storeys": [1, 2], "out": 0.5 },
        { "type": "porch", "out": 3.0, "h": 0.45, "cafe": 4 }
      ]
    }
  ],
  "provenance": { "floors": "photo", "colours": "photo", "fin": "estimated" },
  "refs": { "photos": ["https://commons.wikimedia.org/wiki/File:..."] }
}
```

(Illustrative numbers, not the Colony's measured ones.) The full test fixture, which uses every feature and window kind, is `packages/client/src/miami/__fixtures__/deco-sample.json` (on the Cardozo's footprint; it is not a real hotel's look and never ships).

## From the research CSV

| Research column | Record field | Notes |
| --- | --- | --- |
| floors | `floors` | Whole storeys including the ground floor. |
| floor_to_floor_m | `floorToFloorM` | Upper storeys. The ground floor is `groundM` (usually taller: 3.8 to 4.5 m). Fit `groundM` and `parapetM` so the roof matches `roofM` within 0.5 m. |
| podium height / setbacks | `faces[].bays[].top`, `out`, `setback` | A bay with `top` above the roof is a tower bay or frontispiece; `top` below the roof steps the wall above back by `setback` (default 2.5 m). Wings of another height and blocks or towers on the roof: `volumes` (see Stacked massing). |
| window pattern | `windowPattern` and per bay `windows` | `punched`, `ribbon` or `corner-wrap` for faces with no spec; bays name a `WindowKind` per storey (below). |
| glass tint | `colours.glass` | The glazing colour by day. Frames are `colours.frame`. |
| main colours | `colours.wall`, `colours.trim`, `colours.accent`, `colours.accent2` | Plus `neon`, `neon2`, `awning`, `porch`, `base` (a plinth band along the ground). Parts name these or give a `#rrggbb`. |
| signature features | `faces[].features`, `corners`, `site` | Fins, eyebrows, bands, portholes, crowns, signs, canopies, porches, rounded corners, pools. |
| ground-floor use | `groundUse` | `cafe`, `bar`, `restaurant` light the shopfronts fully at night; `lobby` and `shop` a little less. |

## Bays and windows

A face is split left to right into `bays` (`w` metres; `w: 0` shares out what the others leave; widths must add up to the edge length within 0.3 m). A bay may be set out or in (`out`), coloured (`colour`), raised (`top`), and names a window per storey in `windows` (one value for every storey, or a list from the ground up; a short list repeats its last value). Faces with no bays space windows along the wall every `spacing` metres (`windows`, `windowW`, `windowH`). Faces with no spec at all get `defaultFace`, or the record's `windowPattern`.

| WindowKind | Built as |
| --- | --- |
| `none` | Plain wall |
| `single`, `pair`, `triple` | 0.9 / 1.75 / 2.6 m casements with a transom bar, set 17 cm into the wall: reveals, metal frame and mullions, a projecting sill. `windowW`, `windowH` override the size. |
| `wide` | A 2.3 m picture window in three lights |
| `ribbon` | A strip across the whole bay; it runs on unbroken into a neighbouring ribbon bay |
| `corner` | A ribbon that wraps round the corner at the bay's end: curved round a rounded corner (`corners`), or glass to glass with a slim corner post at a sharp square one (below); on the ground floor, shopfront glass that does the same |
| `porthole` | A round window with a metal ring and a raised trim ring |
| `glassblock` | A glass-block panel (pale glass with white mortar lines) |
| `door` | A glazed double door with a transom (ground floor) |
| `shopfront` | Ground-floor glazing from the bulkhead to the sign band, mullions every 1.6 m |
| `arch` | An arched opening (an arcade on the ground floor, arched windows above) |

**Glazed square corners.** Where two faces meet in a sharp corner and both end bays name `corner` for a storey, the glass runs to the corner on both faces and meets at a slim post: no stucco pier. Both panes are one room, so they light together at night (a rounded corner's flat panes and its curved one do too). This is built for **convex corners within 3° of square, on one volume, with both end bays at the same `out`** (flush, or proud by the same amount); `checkFacade` names any other pair of `corner` bays that meet at a sharp corner (a skewed or concave corner, a wing's end, unequal or recessed bays). A `corner` bay whose neighbour round the corner is anything else ends at a pier, as before.

**Projecting corner bays.** When the two end bays at such a corner are proud by the same `out` and have the same `top`, they run on to meet at the corner: one projecting corner bay, drawn (wall, plinth, coping, its tower when raised) and solid (`layoutCornerFill`). With `corner` windows it is a glazed projecting corner. Unequal bays keep to their own faces, with the notch between them they always had.

```json
{ "edge": 1, "bays": [{ "w": 0, "windows": ["none", "single"] }, { "w": 2.4, "out": 0.2, "windows": "corner" }] },
{ "edge": 2, "bays": [{ "w": 2.4, "out": 0.2, "windows": "corner" }, { "w": 0, "windows": ["arch", "single"] }] }
```

**Storeys above the roof on a raised bay.** A bay with `top` above the roof normally gets the face's storeys and a blank tower above them. A `windows` list longer than the face has storeys adds one storey above the roof per extra entry, cut in the bay's own surface, as far as each fits whole under `top`: `{ "w": 0, "out": 0.35, "top": 15.2, "windows": ["door", "triple", "triple", "pair"] }` on a three-storey face puts a `pair` in the tower. `checkFacade` fails a list that names a storey that is not built, and says why (no raised `top`, or the storey tops out over it). A short list still repeats its last value only up to the face's storeys, so no shipped bay changes.

**Service doors.** A `door` on a face with no shopfront, corner glazing or arcade on its ground floor and no porch (a side or rear wall) is a service door: at night a dim room shows behind it instead of the café. `"service": false` on the face makes its doors front doors again, `"service": true` makes them service doors whatever else is on it, and the same field on a bay overrides the face for that bay.

## Features

Positions are in the face's frame (`u`, `y` metres; `out` outward).

| Feature | Fields |
| --- | --- |
| `eyebrow` | A thin ledge over windows: `storeys` (placed just over that storey's window heads) or `y` list; `out`, `thick`, `u0..u1` (default the whole run); `wrap` carries it this far round a sharp corner, or all the way round a rounded one. |
| `band` | Horizontal colour band `y0..y1`, proud by `out`; `lines` adds that many speed lines. |
| `fin` | Vertical blade at `u`, `w` thick, standing `out` from the wall, `y0..y1`; `shape` plain, stepped or round; `sign` puts vertical letters on it, where `signFace` says: up both flanks (`flanks`, default), down its front edge to the street (`front`, as wide as the blade: make it 0.9 m or more), or `both`; `neon` runs tubes up its edge (`neonDay`: their colour unlit). `from: 'bay'` measures `out` from the surface of the proud bay it stands on instead of the face's plane (drawn and solid); `closed: true` builds its back face, for a fin that rises above the roof and is seen from behind. |
| `pylon` | A frontispiece `u0..u1` up to `y1` (above the roof), proud by `out`, running `depth` back into the building (default 0.9 m); `steps` (`[{ inset, h }]`) stack a stepped top on it, each tier `inset` narrower each side. |
| `sign` | Flat sign centred at `u`, bottom at `y`, `w` by `h`; `mount: 'roof'` stands it on posts on the roof, and there `board: false` leaves out the backing board: open letters on a light frame, reading from both sides. `sign.vertical` stacks the letters down a tall sign; `sign.glow: 0` is flat painted lettering (below). |
| `canopy` | Entrance slab `u0..u1`, underside at `y`, `out` deep, `thick`; `neon` edge tube (`neonDay`: its colour unlit); `sign` on its fascia (or standing on it when thinner than 0.5 m). Pools light on the sidewalk at night. `rods: false` leaves out the diagonal hanger rods (a cantilevered slab). |
| `awning` | Canvas awning attached at `y`, `out` deep, dropping `drop`; `stripe` alternates a second colour. |
| `porch` | Raised terrazzo terrace `u0..u1`, `out` deep, `h` high, with `rail`, `steps`, `columns` and `cafe` tables; `umbrellas` stands a café umbrella (colour `umbrella`, default `awning`) over that many of the tables, where the storey above leaves room (not under a canopy or awning: put sidewalk umbrellas in `site` instead). `wrap` (m) carries it round the rounded corner at each end its run reaches (leave `u0`/`u1` out at that end) and that far on along the next face: a wrap-around porch. |
| `porthole`, `glassblock` | Cut into the wall wherever they sit (keep them clear of the windows). A porthole with `lit: false` is a decorative metal disc instead (in `colour`, default `frame`), on the surface it is on: a proud bay's or a pylon's face, not the plane behind it. Metal mirrors the sky, so it goes dark at night: for a disc that keeps its paint, use a `motif` disc. |
| `neonLine` | A horizontal neon tube `u0..u1` at `y`. `day` is its colour unlit (below). |
| `crown` | Stepped (ziggurat) parapet crown on the roof line, `steps` each `inset` narrower and `h` taller. |
| `rail` | Tubular balcony or terrace rail standing on `y`. |
| `stripe` | A vertical stripe at `u` from `y0` to `y1`, in `colour`: painted, `w` wide (default 0.12 m), `out` proud (default 0.015 m); or with `neon: true` a neon tube (`w` its diameter, default 0.045 m; `glow`, default 3; `day`). |
| `motif` | A run of small relief shapes: `shape` (`disc`, `diamond`, `chevron`, `scallop`, `octagon`, `square`, or a list cycled along the run), `count` of them evenly from (`u0`, `y0`) to (`u1`, `y1`), each `size` wide and `h` tall (default `size`), in `colour`, `out` proud (default 0.02 m). `point` (`down`, `up`, `left`, `right`) turns chevrons and scallops; `thick` is their stroke; `glow` lights them, and `day` is their colour unlit. |
| `flagpole` | A slim pole with a small static flag: its foot at `u`, `out` from the face's plane (negative is back on the roof; default -1), at `y` (default the roof deck), `h` tall (default 5 m, 1 to 15); `colour` the pole (default `frame`), `flag` the flag (default `accent`). |

**Vertical stripes.** A `stripe` is the painted racing stripe or the single neon line up a frontispiece. Painted, it is a flat strip of stucco a few millimetres proud of the wall (15 mm by default, enough never to z-fight), shaded up its height as the wall behind it is; give it more than 3 cm of `out` and it becomes a relief rib with flanks. With `neon: true` it is a tube like `neonLine` stood on end: emissive, with its halo. Either way it sits on the surface at its `u` (a proud bay's or a pylon's face). `checkFacade` wants `y1` above `y0`, a width up to 3 m (a tube up to 0.2 m), and `day` or `glow` only on a neon stripe. `{ "type": "stripe", "u": 11.6, "y0": 4.5, "y1": 14.8, "w": 0.14, "colour": "#2f5fd0" }`

**Motif runs.** Discs down a pier, chevrons up a pylon, a row of scallops under a parapet, octagons in a spandrel. Each shape is a flat polygon of painted stucco on the surface it is on (a pylon's or a proud bay's face included), 2 cm proud by default; from 4 cm of `out` the convex shapes (disc, octagon, diamond, square) get a rim. They are cheap: a disc is 8 triangles, an octagon 6, a diamond or square 2, a chevron 4, a scallop 16. One shape sits at the first point; a run of more needs its far end (`u1`, `y1`). A chevron is a V and a scallop a U (a half ring, `thick` wide): both point down unless `point` says otherwise. `glow` over 0 moves them to the neon slot, emissive in `colour` with no halo: all day, like a neon tube, or with `day` (their paint unlit) only at night. A lit `square` with a `day` colour behind `glow: 0` lettering is a backlit sign band: the letters stand dark against it at night. `checkFacade` checks the shape names, `count` (1 to 200) and the size (up to 12 m). `{ "type": "motif", "shape": ["disc", "diamond"], "u0": 2.6, "y0": 4.8, "u1": 2.6, "y1": 10.4, "count": 9, "size": 0.32, "colour": "trim" }`

**Flagpoles.** A six-sided pole a few centimetres thick and a flag of three slightly rippled panels drawn both sides (0.9 to 1.8 m long by the pole's height), flying along the face. Detail geometry (dropped from far views), nothing horizontal, no collider. On a face it stands on the roof behind the parapet; as a site item (below) it stands at a point. `{ "type": "flagpole", "u": 21, "out": -1.2, "h": 4.5, "flag": "neon2" }`

Sign text is always the parody name (`gameName`), never the real one. `glow` (default 3) is how hard it shines at night; 0 is painted lettering. Lit signs are channel letters: by day their faces show `day` (default a deep shade of `colour`; on a `panel`, a pale tint of it), so a name reads on a pale wall; at night the faces and the neon tube round each letter glow in `colour`, which keeps its hue in the core (the halo carries the spill). `sign.tube: false` leaves the tube's outline off: flat letters in `day` by day (brushed steel, a painted name), their faces lit in `colour` at night.

**Painted and vertical lettering on a wall.** A `sign` with `sign.glow: 0` is paint: flat letters in `colour` on the wall (no `panel` needed), no tube, no glow and no halo, lit only by what lights the wall. `sign.vertical: true` stacks the letters top to bottom, so give the sign a tall `h` and a narrow `w` (about one letter wide); `checkFacade` fails a vertical sign that is wider than it is tall, and any sign with no size. A lit vertical sign works the same way with its glow. `{ "type": "sign", "u": 1.5, "y": 4.6, "w": 0.95, "h": 6.2, "sign": { "text": "Sample", "colour": "#1f7a6c", "vertical": true, "glow": 0 } }`

**A neon tube's day colour.** Unlit glass tube is pale, not the colour it glows. `day` on a `neonLine` or a neon `stripe`, and `neonDay` on a `fin` or a `canopy` (their edge tubes), is the tube's colour by day (`"day": "#e9f3f1"`); at night it glows in `colour` as before. Opt-in: a tube with no day colour shows its lit colour all day, as the shipped records' do. Each day colour takes a 32 px swatch in the district's sign atlas.

Site items (`site`, packet-local metres; each stands on a `deck` it is inside, otherwise on the ground):

| Item | Fields |
| --- | --- |
| `pool` | `outline`; sunk into a `deck` that contains it, otherwise raised with a low wall. `coping`. |
| `deck` | `outline`, `h` (default 0.3), `colour` (default `porch`). |
| `bar` | Counter at `x, z`, `w` by `d`, turned `yaw`, with a `neon` edge; `front: 'glassblock'` builds its sides of glass block lit from within at night. |
| `wall` | A low wall along `points`, `h` tall, with a coping (`coping`: its colour, default `trim`). `holes: { size, spacing, y?, colour? }` pierces it with a row of square openings `size` across every `spacing` metres, centred `y` up (default mid-height): dark painted insets on both sides, the wall still one solid. |
| `palm` | The game's own palm (the city's street palm model, instanced: one draw per part, two on Low), `h` tall (default 9 m), turned `yaw` (default from its place), in a small planter kerb. |
| `umbrella` | A café or pool umbrella: eight panels `r` across (default 1.3 m) on a pole `h` tall (default 2.4 m), in `colour`, alternating `stripe`; `table: true` sets a café table and two chairs under it along `yaw`. |
| `canopy` | A flat shade roof on posts over `outline` (a bar's), its underside `h` above the ground or deck, `thick` (default 0.22), `colour` (default `awning`). |
| `car` | A parked car at `x, z` (its centre), its nose along `yaw` (radians about +y as a bar's: 0 points it along +x), painted `colour` (default a dark grey). |
| `flagpole` | A flagpole standing at `x, z`, `h` tall (default 5 m), its foot `y` up (default the ground or the deck it is on); `colour`, `flag` as the face feature. No collider. |
| `steps` | A flight of steps down from a deck's edge, along `points` (two points on the edge, in a gap of its walls): treads 0.3 m deep stepping down away from the deck, risers of at most 0.17 m. A deck higher than 0.3 m needs them: the character controller climbs no higher a riser (`h` overrides the height, default the deck's beside it). |

**Parked cars.** A `car` is the game's own sedan (`traffic-sedan`, the model traffic already downloads on every tier; its far cut on Low), not a new asset and not a period car: the game has no classic model, and the taxi's livery can't be repainted. The view instances it like the palms: the model's parts are merged by material, so a tile's cars cost one draw per material (eight) however many there are, the paint takes each car's `colour`, and the merged geometry and instances are freed with the view (the model and its materials are the library's). It is scenery, not a vehicle: nobody can enter or move it, and it is solid as a box 4.84 by 2.0 m and 1.35 m high (`HERO_CAR`). Keep it off the road and the lanes traffic drives; the street-light and tree placements keep clear of it like any hero solid. `{ "type": "car", "x": 189.6, "z": -1050, "yaw": 1.433, "colour": "#1c1d20" }`

## Colliders

Every hero is solid as it is drawn (`heroColliders` in `shared/world/miami/deco-facade.ts`, from the same `facadeLayout` the kit builds on): the main mass and each wing to its own roof deck, parapets, blocks and towers, the stair bulkhead and AC units, proud and tower bays, pylons, fins, crowns and canopies; porches with their steps, rails and columns (round their wraps); decks, pools (the floor no deeper than 0.27 m under the rim, so a player walks out again: the pools are too shallow to swim), deck steps, bars, site walls, palms, parked cars (a box, `HERO_CAR`) and shade canopies with their posts. A projecting corner bay's fill and a fin's offset from its bay (`from: 'bay'`) are solid as drawn, and a bulkhead stood at a point is solid there. Eyebrows, awnings, wall signs, neon, stripes, motifs, flagpoles, sills and furniture have none (overhead, out of reach or too thin). Decks and low site walls are seated against the building (`seatFacade`): a deck edge along the building that stops up to 1.5 m short of its wall, and a wall end that stops short of it, run 0.5 m into the wall, drawn and solid alike. A traced deck that stops a hand's width short leaves a slot too narrow to stand in, and a player jumping into it was squeezed through the wall into the building's hollow inside (the Brooklyner's deck against its west wing, from 10th Street); `hero-colliders.test.ts` replays that jump and hops round both ends of the deck. A record change changes its collider with no code: re-run `pnpm --filter @game/miami hero-footprints`, which also writes the records the server and the prediction world read (`shared/world/miami/hero-data.ts`). Colliders are hollow shells, and a jump comes down at its take-off height whatever is under it (`jump.ts`), so a jump that ended over the 0.45 m pool deck left the player inside the deck, and from there through the wing: the real cause of the headless player. So every solid that stands on the ground and is no taller than 1.5 m (`HERO_FLOOR_MAX`: decks, pools, low walls, steps, bars) is also a **raised floor** (`heroFloors` in `hero-solids.ts`, carried on its mesh as `floors`): `PhysicsWorld.floorAt` stands anyone inside one on its top, and a landing comes down on it. The blockout's flat prism is left out for every `MIAMI_HEROES` id (`partsOf` in `blockout-physics.ts`); each hero's solids are cut into collider parts of about 200 triangles like the blockout's (`heroPartsOf`), keyed `heroPartKey(id, n)`, that load and free with their 256 m tile (F4).

## Stacked massing (`volumes`)

One footprint, several heights. `volumes` (optional) lists parts whose roof differs from the record's main one; storeys keep the record's `groundM` and `floorToFloorM`, and a volume's roof is `groundM + (floors - 1) * floorToFloorM + parapetM` (its `parapetM` defaults to the record's).

- **Wing** `{ "from": 1, "to": 8, "floors": 4 }`: the outline from vertex `from` round to vertex `to`, closed by the straight chord from `to` back to `from` (it must run inside the footprint). Its faces (edges `from` .. `to - 1`) build to the wing's storeys and roof, so their features should stop at its top storey; the rest keeps the record's. Where the two roofs differ the taller side's wall stands on the chord over the lower roof, with windows on the storeys that clear it. Lower or taller than the main. Wings may not share edges, and a rounded corner may not sit on a wing's end vertex.
- **Block** `{ "outline": [[x, z], ...], "floors": 6 }` (packet-local metres like `site`, inside the footprint): stands on the roof under it (a wing's if its centre is in one, else the main) and rises to its own roof with walls and windows on every side: a rooftop addition, a stair or lift tower, a stepped tower (overlap neighbouring blocks by 0.2 m so their parapets hide inside each other). Keep it a little inside the outline (0.3 m clears the parapet).
- **Tower** (a block with `"tower": true`): like fins and pylons it may rise past the measured roof, so the roof check leaves it out. All towers together may cover at most a tenth of the footprint: the LiDAR roof is the P90 of the roof points, so anything bigger would have set it.
- `windows` (one kind, default `single`) and `spacing` (default 3.1 m) dress a volume's own walls; `colour` its stucco; `rooftop` its furniture (a wing defaults to the record's, a block to one AC unit). Roof furniture keeps off blocks.

`checkFacade` checks the tallest roof built (main or volume, towers aside) against the footprint's `roofM`, so a record can't hide a wrong main roof under a taller volume, or rise past the LiDAR outside a slim tower. The Brooklyner (`clevelander.json`) uses all three: a four-storey west wing, a six-storey block at the measured 20.7 m roof, and a stepped tower to 24.8 m.

Extensions added by the kit (all optional): `Bay.windowH`, `Bay.setback`, `FaceSpec.windowW`, `FaceSpec.windowH`, `fin.neon`, `rooftop { units, bulkhead, colour }` (default three AC units and a stair bulkhead, placed from the building id). The record's generated collision copy keeps only the fields colliders read (`COLLISION_FIELDS` in `tools/miami/src/hero-footprints.ts`); the MI6 fields that move a collider reuse names already on that list, so the generator needed no change. Review 2 added `fin.signFace`, `pylon.depth`, `pylon.steps`, `porch.umbrellas`, `porch.umbrella`, `porch.wrap`, `porthole.lit`, `SignSpec.day`, `bar.front` and the site items `palm`, `umbrella` and `canopy`, and ground-floor `corner` glazing. F5 (#1573) added the site item `steps`. MI6 added the features `stripe`, `motif` and `flagpole`, the site items `car` and `flagpole`, glazed and projecting square corners, a raised bay's storeys above the roof, `Bay.service`, `FaceSpec.service`, `fin.from`, `fin.closed`, `sign.board`, `SignSpec.tube`, `canopy.rods`, `neonLine.day`, `fin.neonDay`, `canopy.neonDay`, `motif.day`, `wall.coping`, `wall.holes`, `wash` and a placed bulkhead: `rooftop.bulkhead` may be a `[x, z]` point (packet-local metres, on that roof) instead of `true`, to stand the stair bulkhead where the photos show it (`checkFacade` fails a point off the footprint; the AC units keep off it).

**Clay-tile roof.** `"rooftop": { "units": 0, "bulkhead": false, "tile": { "rise": 1.1, "run": 2.8, "overhang": 0.55, "colour": "#a44a32" } }` replaces the flat roof's coping with a pitched tile roof (Casa Casualina, the one Mediterranean Revival house on Ocean Drive): slopes rise `rise` m (default 1; 0.3 to 3) over `run` m in from the walls (default 2.6; 0.5 to 6) to a flat tiled top, and the eaves overhang the walls by `overhang` (default 0.5; up to 1.5). `colour` is the tile (default `accent`). The slopes are cut into courses in two tones, so they read as rows of barrel tile without a texture (they stay in the stucco's draw; about six triangles per metre of eave). It covers the deck, so `checkFacade` wants `units: 0` and `bulkhead: false`. Solid as drawn: the slopes are terraces a walker climbs (`heroColliders`). On a record's main roof, a wing's or a block's. Not done: gables, ridges, a roof that follows a courtyard.

## Day look

The heroes' stucco is their own material over the city kit's stucco maps (shared): the grain boosted and a coarse second sample of the map mottling the paint over about 12 m, so the walls read as rendered stucco at street distance. The fronts face east, in shade from noon, where the sky's blue image light alone turned cream walls blue-grey and the tone mapping washed them out: a hero wall takes half the sky's image light (`aoNode`: it sees half the sky) and gets the other half back as a warm bounce off the street (emissive by day, about a tenth of its colour; never a light). The kit bakes shading into the vertex colour: grime at the foot of the walls, the wall darker under eyebrows, canopies, awnings and deep bands (fading over about 1.5 times their depth), undersides and window reveals darker, and every face a slightly different tint (blended round rounded corners). Decks and terrazzo get the same treatment on the kit's tile maps. Colours in a record are the paint as it is: the lighting makes them read warm.

## Night

Rooms are held at 14:00 unless the server runs with `DAYNIGHT=1`; `?time=22` shows night locally. A share of the windows (`litShare`, default 0.35) light up with warm or cool rooms and drawn curtains (the city kit's glass shader), the ground floor glows by `groundUse` as a café seen through the glass (a warm bulb held to 0.6, a lit ceiling over a darker floor, pools under pendant lamps every 2.4 m, the dark band of tables and people low down), canopies and porches throw light pools on the pavement, and neon glows through additive halo cards in its own colour (full strength on Low, which has no bloom; weaker on Medium and High, where bloom adds to them). Glass-block bars glow from within. The stucco is floodlit, as Ocean Drive's fronts are: an emissive uplight wash strongest at the foot of the walls and fading up them (undersides catch more), in a warm white tinted a little by the hotel's accent (`washOf` in the kit). A record's `wash: { "colour": "#e6ecff", "strength": 0.85 }` sets the wash's own colour (taken as given: a cool white, a green) and scales it (0 to 1; 0 leaves the walls unlit). Neon and the wash are emissive only, never lights.

The 57 west-side fronts in `OCEAN_DRIVE_HEROES` use the same materials as Collins Avenue. At night their neon tubes and sign art use 3.5× and 5.5× emission respectively, and the original halos use 2.25×. Lit storefronts have a stronger interior glow. The street-facing stucco picks up a saturated version of the neon hue, with local colors for six façades in `FACADE_LIGHTS`. The wash attribute packs the color and height relative to the storeys. This keeps ledges bright and the wall between floors darker. Rear-facing surfaces use the ordinary wash. A zero wash strength skips the floodlighting and pavement projection.

Each lit front casts two overlapping pools of its neon color. A broad pool centered 4.2 m from the building lights the café sidewalk and fades into the street. It stops at the wall. The original pool remains centered 8.5 m out in the parking lane. Both share the halo draw, follow the terrain and use the same depth offset as the road markings. Nearby street palms share an instanced wrap that follows the trunk transform and fades before 65 m. Park clumps stay dark. The effect adds no dynamic lights and leaves the global sky, exposure and bloom settings alone. [Compare the previous and revised frames on Low and Medium](review/2080/README.md).

Signs in each district share one 1024 px atlas (fins' tall signs lie on their side in it). If they ever outgrow it, all signs shrink together (to 30% at most), and past that the sign that still doesn't fit is left out and named in the view's `problems` (`window.__game.miami.heroProblems`); the other heroes keep theirs. The shipped records' signs must fit at full size (`deco-kit.test.ts`).

## Previewing and screenshots

With the game running locally (`pnpm assets` once, then `pnpm dev`):

```
node tools/miami/deco-shots.mjs --key breakwater                      # every view, Low and Medium, 14:00 and 22:00
node tools/miami/deco-shots.mjs --key breakwater --view front --quality low --time 22
node tools/miami/deco-shots.mjs --record /tmp/breakwater-draft.json   # a draft not in assets/miami/facades yet
node tools/miami/deco-shots.mjs --key colony --camera 60,8,-290,30,6,-310 --name porch   # x, z packet-local
```

Views: `front`, `corner-left`, `corner-right`, `aerial`, `street`, framed on the hero's front face (the one looking nearest east). Shots go to `/mnt/project-files/miami-island/mi5/<key>/` as `<key>-<view>-<quality>-<time>.png`, with draw calls and triangles printed for each. One page load per quality and time takes about 25 s on Low and 45 s on Medium on the cloud box (4 CPUs, software GL), each view about 4 s more; the full set (5 views, Low and Medium, day and night) about 6 minutes. A record edited in `assets/miami/facades` hot-reloads in a running dev page; `--record` injects one through `window.__decoRecords` (dev builds only).

In the browser: `http://localhost:5173/?at=<x>,<z>,<yaw>&quality=low&time=22`.

## Ocean Drive's generic frontage

Every building on Ocean Drive's west side (5th to 15th Street) that has no hand-built record has a generated one: `pnpm --filter @game/miami frontage` (`tools/miami/src/frontage.ts`) writes `assets/miami/facades/<key>.json` and `packages/shared/src/world/miami/frontage-list.ts` (spread into `MIAMI_HEROES`; add new ids to `MIAMI_HERO_IDS` by hand, the script prints them), then run the usual steps (`hero-footprints`, `grid.py`, `blockout.py`, `miami:lamps`, `miami:trees`, `miami:hash`, `kit`). Each record is seeded by its footprint id: storeys fitted to the LiDAR roof (uppers 2.8 to 4.2 m), white and cream walls from the facade-row palette (the landmark row's colours and floors where there is one), eyebrows, a speed-line band, a stepped crown, a plain neon-edged fin, a canopy or parapet name sign (parody names: landmarks.json `gameName`, else the script's `NAMES`), a railed porch café where the sidewalk is deep enough, windows on faces seen from a street, blank party and back walls. The kit classifier's `condo-slab` buildings get ribbon glass and balcony bands instead of Deco relief, and keep their kit type in `kit.json` (they stand in for #1349's kit).

A generated record's `refs.notes` starts with `GENERATED`. A photo-first record (MI6) replaces it: write the hand record under the landmark key, and the script leaves that building out of its list from then on (it never overwrites a record without the mark). Their signs stay small (3 m canopies, 0.5 m parapet letters) so South Beach's signs fit one 2048 x 1024 atlas; per-tile atlases are due before the photo-first rebuilds add big signs.

## Limits (what the kit doesn't do yet)

- Stacked massing is by `volumes` (wings bounded by outline vertices and a chord, blocks on a roof). A setback that doesn't fall on outline vertices still needs a bay `top` below the roof, whose terrace sits under the roof's edge (reads as a loggia). Face features (signs, neon lines) can reach a block's walls by `out` (negative, measured from the face's plane); bands and eyebrows can't.
- Rounded corners only on convex corners; the tangent length is capped at half of each edge.
- Glazed and projecting sharp corners are built for convex square corners (within 3°) of one volume whose two end bays have the same `out` (and, to project, the same `top`). Skewed or concave corners, a wing's end, and unequal bays are not wrapped: `checkFacade` says so.
- A bay is proud or recessed for its whole height: a glazed band that projects on one storey only, a ground-floor-only recess (a loggia behind columns) and a door off-centre in its bay are not built. Windows have a transom bar but no further horizontal glazing bars.
- A raised bay's extra storeys are windows in the bay's front; a tower's flanks above the roof stay blank.
- Motifs are flat shapes: chevrons and scallops have no rim, and a lit motif has no halo card (a backlit band behind painted lettering is a hard-edged lit panel, not a soft glow).
- A neon tube's day colour is for `neonLine`, neon `stripe`, fins and canopies, not a site bar's edge tube.
- Parked cars are one model (the sedan) in any paint; they are static boxes, never vehicles.
- Eyebrows that wrap a sharp corner onto a face that has its own eyebrow at the same height will overlap: give the wrap to one face only.
- Heroes are not destructible and have no colliders yet: they get them when the MI3 blockout (branch `miami-blockout`) lands, which keeps a solid collider for every footprint, heroes included.
- Café tables are simple stand-ins (a disc and two chairs); real café furniture can replace them. Umbrellas are simple eight-panel cones.
- The baked shading is per vertex: it follows ledges and canopies along a face, not round fins or onto neighbouring buildings (no real contact shadows).
- A porch wrap and an eyebrow wrap don't check what is already on the next face: give a wrap to one face only.

**Street lights and trees keep clear.** The street-light and street-tree placements (#1440, #1445) skip `heroKeepOut` (`hero-solids.ts`): every hero solid and footprint plus `HERO_KEEP_OUT` (0.75 m), and each café umbrella with its table. So no generated lamp post or tree stands on a terrace, deck or pool, or hugs a hero wall. Mapped OpenStreetMap lamps and trees stay where they were mapped. After a record's site changes, run `pnpm miami:lamps` and `pnpm miami:trees`. `tools/miami/src/hero-keep-out.test.ts` fails while a placed lamp or tree is in the way.

## Courtyard villa

The optional `villa` envelope is the three-storey Casa Casualina layout. It replaces the usual filled mass, faces and rooftop. Keep the surveyed footprint, place, colours, wash and normal site records. The ground API supplies the base height. This layout is specific to a street wing and a deeper rectangular rear wing with a south return.

- `edge` selects the street face. In that frame `u` centres the pedestrian passage and `w` is its clear width. The plan leaves the ground floor open between its jambs.
- `u0` and `u1` bound the courtyard along the front. `from` and `to` are positive distances behind the facade. Gallery slabs, piers and the garden use the same face frame. Site decks, steps, pool outline and palms still use packet-local coordinates.
- The record roof is the high hip ridge. Subtract `rise` for the south eaves and `step` again for the lower wing. `h` is the top of the narrow campanile, separate from the measured main ridge.
- `villaPlan` supplies boxes and hip sections to both the client and `heroColliders`. Slopes have walkable steps of at most 0.17 m. The common deck height above 0.3 m sets the plinth beneath the fittings. Check clearance against the ground pack. Keep the deck continuous through the passage and leave the pool inside a single deck. Check both the 0.5 m ray grid and the walk from the named place.
- Clay and foliage are merged by tile. The view borrows the 512 px house and garden maps, instances the library props, and releases the textures and instance buffers on departure. The pool inlay uses the existing tile batch. The ironwork and lighting require no sign entries.
