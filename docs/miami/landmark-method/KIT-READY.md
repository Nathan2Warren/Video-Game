# Deco kit: what is ready for the MI6 records

Landed on `miami-ocean-drive-first-landmarks` (commits `a21e406`, `5641833`, `276fa26`, `57a9e86`). Everything below
is live in the dev game, has a `checkFacade` rule and a unit test, and is described in `docs/miami/facades.md`. Every
new field appears once in the fixture `packages/client/src/miami/__fixtures__/deco-sample.json`: copy from there.

Frame reminder: `u` runs along a face from its left end seen from outside, `y` is up from the ground, `out` is outward
from the face's plane. Site items are packet-local `x, z`. Colours are a record colour name or `#rrggbb`.

Close-ups of each feature (day and night): `/mnt/project-files/miami-island/MI6/_kit/cardozo-c-*.png` and `cardozo-d-*.png`.

---

## P1

### 1. Vertical stripe, vertical neon line: feature `stripe`

```json
{ "type": "stripe", "u": 11.6, "y0": 4.5, "y1": 14.8, "w": 0.14, "colour": "#2f5fd0" }
{ "type": "stripe", "u": 16.1, "y0": 4.5, "y1": 14.8, "colour": "neon2", "neon": true, "day": "#e8eef2" }
```

- Painted: `w` wide (default 0.12, up to 3), `out` proud (default 0.015). `out` over 0.03 makes it a relief rib with
  flanks (the Majestique's pink ribs and flutes).
- `neon: true`: a tube with a halo. `w` is the tube's diameter (default 0.045, up to 0.2), `glow` its strength
  (default 3), `day` its colour unlit (leave out and it shows its lit colour all day).
- It sits on the surface at its `u`: a proud bay's or a pylon's face, not the plane behind.
- Several lines on one stripe: put thin stripes on a wide one with a larger `out` (0.02 on 0.015).
- Not done: a stripe is straight and vertical. Horizontal ones are `band` and `neonLine`.

### 2. Painted and vertical lettering: feature `sign`

```json
{ "type": "sign", "u": 1.5, "y": 4.6, "w": 0.95, "h": 6.2, "sign": { "text": "Sample", "colour": "#1f7a6c", "vertical": true, "glow": 0 } }
```

- `sign.glow: 0` is flat paint in `colour`: no tube, no glow, no halo. `sign.vertical: true` stacks the letters, so
  give a tall `h` and a `w` about one letter wide. `checkFacade` fails a vertical sign that is wider than tall.
- `sign.tube: false` (new) on a lit sign: flat letters in `sign.day` by day (brushed steel), faces lit at night.
- A backlit band behind unlit letters (the Deacon): a lit `motif` `square` with a `day` colour behind the sign
  (see 3). It is a hard-edged lit panel, not a soft glow.
- Not done: text along a curve or at an angle.

### 3. Motif runs: feature `motif`; pierced site wall: `wall.holes`

```json
{ "type": "motif", "shape": ["disc", "diamond"], "u0": 2.6, "y0": 4.8, "u1": 2.6, "y1": 10.4, "count": 9, "size": 0.32, "colour": "trim" }
{ "type": "motif", "shape": "chevron", "u0": 31, "y0": 11.6, "u1": 31, "y1": 13.2, "count": 3, "size": 1.1, "h": 0.5, "colour": "accent2" }
{ "type": "motif", "shape": "scallop", "u0": 2.5, "y0": 10.9, "u1": 13.5, "y1": 10.9, "count": 8, "size": 0.9, "colour": "neon", "glow": 2, "day": "#5fb7c9" }
{ "type": "wall", "points": [[154.6, -1041.4], [154.2, -1038.0]], "h": 1.6, "coping": "accent", "holes": { "size": 0.4, "spacing": 0.9, "y": 0.9 } }
```

- `shape`: `disc`, `diamond`, `chevron`, `scallop`, `octagon`, `square`, or a list cycled along the run.
- `count` shapes (default 1, up to 200), centres evenly from (`u0`, `y0`) to (`u1`, `y1`); one shape needs no far end.
- `size` wide, `h` tall (default `size`; each up to 12). `out` proud (default 0.02); from 0.04 the disc, octagon,
  diamond and square get a rim.
- `point`: `down` (default), `up`, `left`, `right` turns chevrons (a V) and scallops (a U, a half ring); `thick` is
  their stroke.
- `glow` over 0 lights them (no halo): all day like a tube, or only at night when `day` (their paint unlit) is given.
- They sit on the surface there (pylon, proud bay). Triangles each: disc 8, octagon 6, diamond 2, square 2,
  chevron 4, scallop 16.
- Wall: `coping` is the cap's colour. `holes` are dark painted insets on both sides, `size` across every `spacing`
  metres, centred `y` up (default mid-height), `colour` (default near black). The wall stays one solid.
- Not done: chevrons and scallops have no rim; the holes are not see-through; no octagonal window (a dark `octagon`
  motif stands in for an unlit one).

### 4. Glazed square corners and projecting corner bays: `corner` windows on both end bays

```json
{ "edge": 1, "bays": [{ "w": 0, "windows": ["none", "single"] }, { "w": 2.4, "out": 0.2, "windows": "corner" }] },
{ "edge": 2, "bays": [{ "w": 2.4, "out": 0.2, "windows": "corner" }, { "w": 0, "windows": ["arch", "single"] }] }
```

- No new field. Where both end bays at a sharp corner name `corner` for a storey, the glass runs to the corner on
  both faces and meets at a slim post. Per storey: `["corner", "pair", "corner"]` wraps only where both say `corner`.
- Both end bays proud by the same `out` and with the same `top`: they run on to meet at the corner, one projecting
  corner bay, drawn and solid. With `windows: "none"` it is a plain proud corner pier.
- **Limit: convex corners within 3° of square, on one volume, equal `out`** (flush or proud). `checkFacade` names
  `corner` bays that meet at any other sharp corner (skewed, concave, a wing's end, unequal or recessed bays).
- Not done: a band that projects on one storey only (Park Centrale's level 2 band: the whole bay projects or none
  of it); a corner between a wing and the main block.

### 5. Openings and discs on raised and proud bays

```json
{ "w": 0, "out": 0.35, "top": 15.2, "colour": "accent", "windows": ["door", "triple", "triple", "pair"] }
{ "type": "porthole", "u": 31, "y": 10.4, "r": 0.3, "lit": false, "colour": "accent" }
```

- Storeys above the roof: a `windows` list LONGER than the face has storeys adds one storey above the roof per extra
  entry (here the fourth, on a three-storey face), as far as each fits whole under `top`. `checkFacade` fails a list
  that names a storey that is not built and says why. A short list is unchanged (it repeats its last value only up
  to the face's storeys).
- An unlit porthole disc, stripes and motifs now sit on a proud bay's or a pylon's surface.
- The metal disc mirrors the sky and is black at night. For a disc that keeps its paint use a `motif` `disc`.
- Not done: windows on a tower bay's flanks; lit portholes cut into a pylon.

### 6. Flagpole: feature `flagpole`, site item `flagpole`

```json
{ "type": "flagpole", "u": 21.0, "out": -1.2, "h": 4.5, "flag": "neon2" }
{ "type": "flagpole", "x": 171.0, "z": -1033.5, "h": 6 }
```

- Face: foot at `u`, `out` from the face's plane (negative is back on the roof, default -1; positive stands it out
  on a bracket), `y` its foot's height (default the roof deck: for the Avalone's bracket give `y`), `h` 1 to 15
  (default 5). `colour` the pole (default `frame`), `flag` the flag (default `accent`).
- Site: at `x, z`, `y` up (default the ground or deck).
- A slim pole and a small static flag. No collider. Detail geometry (dropped beyond the tier's detail range).
- Not done: a moving flag, a flag design.

### 7. Parked car: site item `car`

```json
{ "type": "car", "x": 189.6, "z": -1050.0, "yaw": 1.433, "colour": "#1c1d20" }
```

- `x, z` its centre, `yaw` its nose's turn about +y (0 points along +x, as a bar's), `colour` its paint (default dark grey).
- It is the game's own sedan (`traffic-sedan`), instanced like the palms. **Not a classic car**: the game has no
  period model, and none was sourced. One paint colour (no two-tone: the Avalone's white roof is not possible).
- Solid: a box 4.84 by 2.0 m, 1.35 m high. Static scenery, not a vehicle. Keep it off the carriageway and the lanes
  traffic drives. Street lamps and trees keep clear of it once `pnpm miami:lamps` and `pnpm miami:trees` are re-run.
- Cost: up to eight draws per 256 m tile that has cars (one per material), however many cars.

---

## P2

- **8. Service doors.** Automatic: a `door` on a face with no shopfront, corner glazing or arcade on its ground floor
  and no porch shows a dim room at night. Override with `"service": false` or `true` on the face, or on a bay.
  Today this dims doors on all four MI6 records (Majestique 4, the others 1 each): check they are the right ones.
- **9. One room.** A corner window's panes on both faces and round the curve light together, as the brightest of
  them. No field.
- **10. `"rods": false`** on a `canopy`: no hanger rods.
- **11. Neon day colour.** `"day"` on `neonLine` and neon `stripe`; `"neonDay"` on `fin` and `canopy` (edge tubes);
  `"day"` on a lit `motif`. Opt-in. Not on a site bar's tube.
- **12. Fins.** `"closed": true` builds the back face (a fin above the roof seen from behind). `"from": "bay"`
  measures `out` from the proud bay it stands on (drawn and solid). Both opt-in.
- **13. Roof sign, wash, bulkhead.**
  `{ "type": "sign", "mount": "roof", "board": false, ... }`: open letters on a light frame, reading from both sides.
  `"wash": { "colour": "#e6ecff", "strength": 0.85 }` on the record: the night wash's colour and strength (0 to 1;
  0 is an unlit facade). One wash for the whole building.
  `"rooftop": { "units": 4, "bulkhead": [150, -1058] }`: the stair bulkhead at that point (packet-local, on the roof).
- **14. Also:** `sign.tube: false`, `wall.coping`, `wall.holes`, `motif.day`, the backlit band (see 2).

## Not done (from the four `pending-kit.md` files)

- A glazed band projecting on one storey only (Park Centrale level 2).
- A ground-floor-only recess or loggia behind columns (Park Centrale, the Avalone).
- A lower rear part where the footprint has no vertices to cut a wing at (Park Centrale).
- A door off the centre of its bay; horizontal glazing bars on sashes (the Avalone).
- Octagonal windows (Park Centrale): a dark `octagon` motif or a round porthole stands in.
- A soft halo behind unlit letters (the Deacon): the lit panel in 2 is the closest.
- A wash that differs between parts of a facade (the Avalone's green spandrels under dark upper walls).
- A classic car, and two-tone paint.

## After editing a record

`pnpm --filter @game/miami hero-footprints` (colliders and generated modules), then `pnpm miami:lamps` and
`pnpm miami:trees` if the site changed. The collision whitelist in the generator needed no change for the new fields.
