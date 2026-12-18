"""MI3: Miami's blockout as compact game data (docs/MIAMI-ISLAND.md sections 8 and 10).

Reads the shipped buildings, streets and land use (assets/miami/*.json) and the game's Miami lands
(packages/shared/src/world/miami/coast-data.ts, written by coast.py) and writes
packages/shared/src/world/miami/blockout-data.ts: every building as solid massing (prisms), the street centrelines
with their widths, and the grass and sand polygons, clipped to the lands they stand on, quantised to 0.1 m and
varint-encoded as base64 strings. Deterministic: the same inputs give the same file, byte for byte.

    cd tools/miami/py && python3 blockout.py        # writes blockout-data.ts, prints counts and what it dropped
    python3 blockout.py --check                      # fails if blockout-data.ts or tiles/index.json is stale

What goes in (docs/miami/approximations.md, "Phase notes", lists what this approximates):
- Buildings of the districts south-beach, south-pointe, brickell and downtown, and `outer` ones on the mainland or
  Miami Beach (place 'mainland', 'miami-beach' or none). The bay's islands (Venetians, Palm, Hibiscus, Star, Fisher,
  Dodge, Virginia Key, Watson) stay bare until their research arrives. A building whose centroid is not on one of
  the built lands (LANDS below) is dropped and listed. A landmark whose appearance is 'omit' or 'cleared-lot' is dropped.
- Each building is one prism (its outline and holes, from the ground to roofM); one with OSM building parts is the
  base outline up to min(roofM, the lowest part's roof) and each part from max(its minHeightM, that) to its roof.
  A part of at most 12 storeys with a roof over 60 m is a podium whose roof sample is the tower's above it: it is built
  to its own roof as podium_roofs.py measured it clear of the tower (py/podium-roofs.json), else to its storeys at
  meta.levelM (podium_roof, #1422 AC2).
- 1428 Brickell's construction massing uses the documented frame in appearance.json. Its source roof stays planned.
- A landmark with a LiDAR roof window (measuredRoofM, the packet's 6x6 m sample of the main roof) builds the prism it
  names to it: its part (partId), else the building's tallest prism (unless the window is below that prism's foot; a row
  that only copies the footprint's own roof, as the #1333 South Beach additions do, is no window). The footprint P90 can catch a crown or rooftop
  plant (Brickell City Centre EAST +5 m, Jade +6 m) or miss a small top roof (Four Seasons -4.8 m); the spec's spot
  checks hold the built roof to the window within 0.5 m (docs/MIAMI-ISLAND.md section 6).
- Streets: every item on the built lands, cut where it is a bridge or a tunnel (bridgeAt, tunnelAt; whole items
  flagged bridge, tunnel or off level 0 without ranges), and clipped to the lands, so nothing runs over the water
  (causeways, piers, boardwalks): MI4 builds the crossings. Roads are asphalt; footways, paths, cycleways, steps,
  pedestrian streets and tracks are paving.
- Land use: parks, grass, gardens, pitches, playgrounds, recreation grounds, heath, scrub, woods, the cemetery and
  greenfield lots as grass, clipped to the lands less the
  beach's sand land (so Lummus Park's polygon gives its lawn, not the beach); beach and sand polygons as sand.

Encoding (decoded by shared world/miami/blockout.ts): each stream is unsigned LEB128 varints, signed values zigzagged,
coordinates in decimetres as steps from the previous coordinate written to the same stream.
- buildings: in tile order, per building: prisms, then per prism: bottom dm, top dm, rings, then per ring: vertices,
  steps. Each tile starts at (0, 0) so it can be read independently.
- streets: count, then per line: kind (0 asphalt, 1 paving, 2 Beachwalk paving, sidewalk dm above
  the two kind bits, bit 8 custom kerb, bit 9 widened Ocean Drive), width dm, points, steps. Then a run of turning apron centres.
- landuse: count, then per polygon: kind (0 grass, 1 sand), rings, then per ring: vertices, steps.
- ids: the buildings' ids, comma-separated, in order.
- offsets (#1361): tile count, then per tile its column and row as steps from the previous tile's, district index,
  building count, and byte lengths of the tile's building and ASCII id streams. Lengths encode successive offsets.
- cells (F1, #1569, grid.py): one byte per building in id order, its owner cell within the tile as (cz & 3) * 4 + (cx & 3).
- flags (#1574): one byte per building in this order, bit 0 = destructible (grid.py: every building but the heroes, which carry `destructible: false`).
- districts: `id:slot:chunk`, comma-separated, in slot order (grid.DISTRICTS).

Also writes assets/miami/tiles/index.json (tile_index): the districts as tile sets, and per tile its box, building count
and collider triangles. `--check` writes nothing and fails if either output would change (a byte-for-byte rerun).
"""
from __future__ import annotations

import base64
from collections import Counter
import json
import math
import re
import sys
from pathlib import Path

import shapely
from shapely.geometry import LineString, MultiLineString, Polygon
from shapely.ops import substring, unary_union

import frame
import grid
import podium_roofs
import waldorf

ROOT = Path(__file__).resolve().parents[3]
BUILDINGS = ROOT / "assets" / "miami" / "buildings.json"
STREETS = ROOT / "assets" / "miami" / "streets.json"
LANDUSE = ROOT / "assets" / "miami" / "landuse.json"
LANDMARKS = ROOT / "assets" / "miami" / "landmarks.json"
# The Museum Park museums' bespoke prisms (#1475, tools/miami/src/museum-park.ts): see museum_override.
MUSEUM_PARK = ROOT / "assets" / "miami" / "museum-park.json"
APPEARANCE = ROOT / "assets" / "miami" / "appearance.json"
COAST = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "coast-data.ts"
OUT = ROOT / "packages" / "shared" / "src" / "world" / "miami" / "blockout-data.ts"
TILE_INDEX = ROOT / "assets" / "miami" / "tiles" / "index.json"

QUANT = 0.1
DISTRICTS = {"south-beach", "south-pointe", "brickell", "downtown"}
OUTER_PLACES = {"mainland", "miami-beach", None}
BLOCKED = {"venetian-islands", "palm-island", "hibiscus-island", "star-island", "fisher-island", "dodge-island", "virginia-key", "watson-island"}
# The lands the blockout builds on: the mainland's three pieces, Miami Beach's town, beach and north end, Brickell Key.
LANDS = ["Miami Beach", "Miami Beach sand", "Miami Beach north of Collins Canal", "Downtown Miami", "Spring Garden", "Brickell", "Brickell Key"]
SAND_LANDS = {"Miami Beach sand"}
PAVING = {"footway", "cycleway", "path", "steps", "pedestrian", "track"}
# Lawns and parks, and the natural cover the blockout has no material of its own for yet (heath, scrub, woods, the
# cemetery, greenfield lots): grass until later phases plant them.
GRASS = {"grass", "park", "garden", "pitch", "dog_park", "playground", "recreation_ground", "village_green", "meadow", "heath", "scrub", "wood", "forest", "grave_yard", "greenfield"}
SAND = {"beach", "sand"}
# Pieces shorter than this (m) or smaller than this (m2) are dropped.
MIN_LINE = 1.0
MIN_AREA = 4.0


def lands():
    """The game's Miami lands (name -> polygon), decoded from coast-data.ts as lands.ts does."""
    text = COAST.read_text()
    out = {}
    for name, kind, d in re.findall(r'\{ name: "([^"]+)", kind: \'(\w+)\', source: "[^"]*", d: \'([-0-9,]+)\' \}', text):
        v = [int(s) for s in d.split(",")]
        x, z = v[0], v[1]
        ring = [(x / 10, z / 10)]
        for k in range(2, len(v) - 1, 2):
            x += v[k]
            z += v[k + 1]
            ring.append((x / 10, z / 10))
        out[name] = (kind, Polygon(ring))
    return out


class Stream:
    def __init__(self):
        self.buf = bytearray()
        self.x = 0
        self.z = 0

    def uint(self, v):
        assert v >= 0, v
        while True:
            b = v & 0x7F
            v >>= 7
            if v:
                self.buf.append(b | 0x80)
            else:
                self.buf.append(b)
                return

    def sint(self, v):
        self.uint((v << 1) if v >= 0 else ((-v << 1) - 1))

    def points(self, q):
        self.uint(len(q))
        for x, z in q:
            self.sint(x - self.x)
            self.sint(z - self.z)
            self.x, self.z = x, z

    def b64(self):
        return base64.b64encode(bytes(self.buf)).decode("ascii")


# On Brickell the mapped lines run through the roadside palm rows or behind
# the wall. Replace only the avenue segments, keeping their side-street joins.
# Match the Overture record AND the ends, since several ways wrap entire blocks.
BRICKELL_WALKS = {
    # West side, SE 8th to SE 10th. Pass the bus stop on its street side.
    "b3242e4d-160a-4fa4-aab1-9d454013b570": (
        (-5906.48, 991.63), (-5950.71, 1183.36),
        [(-5912.09, 1016.02), (-5915.61, 1030), (-5950.09, 1177.98)]),
    # East side, returning north. w821239077 goes round to SE 12th
    # before coming back to this corner. Its two-point sibling stays put.
    "f3f56e88-1592-4758-9067-09cb85518563": (
        (-5970.24, 1404.55), (-5919.9, 1183.36),
        [(-5955.2, 1338.32), (-5949.64, 1315.85), (-5932.62, 1240),
         (-5925.33, 1207.02), (-5920.08, 1184.7)]),
    # West side, SE 11th to SE 10th, behind both driveway lamps.
    "6e213eb9-d4a9-4982-8cd8-49bd8a054806": (
        (-5979.42, 1309.49), (-5954.57, 1201.43),
        [(-5981.25, 1307.8), (-5973.59, 1273), (-5967.98, 1250), (-5957.87, 1207)]),
    # East side, SE 12th Terrace to SE 12th Street.
    "bf470fa8-5241-44eb-8421-cd39c18a517d": (
        (-5982.68, 1457.46), (-5974.7, 1422.92), [(-5982.05, 1455.29)]),
    # Both sides of the last approach to SE 14th.
    "4210023d-81ab-4638-b201-ca4d299a3202": (
        (-6023.12, 1493.27), (-6047.86, 1611.32),
        [(-6023.49, 1498), (-6028.78, 1521.85), (-6049.1, 1609)]),
    "791b55c8-3e9f-4fac-923d-deea9e159437": (
        (-6004.79, 1549.72), (-6018.93, 1611.03), [(-6005.46, 1555), (-6017.96, 1609.5)]),
}


# Upper paving over South River Drive (#2064). Stop the ground ribbons
# at the west abutment of SW 1st Street (station 98.12), not on the slope
# beneath the deck. The last 8 mm of road otherwise round to a 90° kerb
# turn. Only trim the named end near the lip: the south walk loops back
# under the same bridge. Values are (endpoint index, packet-local z).
SW_FIRST_ABUTMENT = {
    "w86662980": (-1, 235.25),
    "w1253512894": (0, 227.73),
    "w1253512899": (0, 242.75),
}


def street_points(item):
    """Keep footways on the usable paving at Brickell and Chopin Plaza."""
    points = item["points"]
    if item.get("id") in BRICKELL_WALKS:
        first, last, bends = BRICKELL_WALKS[item["id"]]
        a = points.index(list(frame.placed_pair(*first)))
        b = points.index(list(frame.placed_pair(*last)), a + 1)
        points = points[:a + 1] + [frame.placed_pair(x, z) for x, z in bends] + points[b:]
        if item["osm"] == "w821239077":
            # The first segment of this same record starts on the other side
            # of the short join at SE 10th. Fit the path outside 801's podium.
            end = points.index(list(frame.placed_pair(-5875.03, 997.36)), 1)
            frontage = [(-5906.37, 1129.51), (-5893.71, 1074), (-5893.78, 1067.12),
                        (-5877.81, 999.37), (-5877.36, 997.36)]
            return [points[0], *(frame.placed_pair(x, z) for x, z in frontage), *points[end:]]
        return points
    if item.get("osm") != "w1225121659":
        return points
    # The source runs from the river to the park. Use the original joins so
    # a retrace can't silently move these bends to another part of the walk.
    south = points.index(list(frame.placed_pair(-5534.06, 390.55)))
    north = points.index(list(frame.placed_pair(-5526.1, 257.43)), south + 1)
    # Keep the palms and the bus stop between the path and Biscayne Boulevard.
    sidewalk = [(-5534, 362.3), (-5534.5, 323.3), (-5534.2, 298.9),
                (-5533.6, 293.1), (-5527.4, 268), (-5526, 261.4)]
    # Nearly 39 m ran through dt-w463472237. Cross the service lane onto
    # the park side instead of drawing the footway under its asphalt.
    west = points.index(list(frame.placed_pair(-5467.87, 265.36)), north + 1)
    east = points.index(list(frame.placed_pair(-5336.39, 250.99)), west + 1)
    detour = [(-5449, 263.9), (-5441.5, 241.5), (-5397, 241), (-5393, 250),
              (-5378.97, 252.04), (-5343.9, 251.9), (-5337.8, 251.6)]
    return (points[:south + 1] + [frame.placed_pair(x, z) for x, z in sidewalk]
            + points[north:west + 1] + [frame.placed_pair(x, z) for x, z in detour] + points[east:])


def riverwalk_sections(points, width):
    """Split w387368664 at the path west of Brickell Avenue Bridge.

    The source's last 237 m fit between the solid podiums and the river only
    as a narrower walk. Keep the joins, including the path under the bridge,
    and pass inland of the lamp and tree rows. See miami/approximations.md.
    """
    west = points.index(list(frame.placed_pair(-5931.12, 507.01)))
    bridge = points.index(list(frame.placed_pair(-5841.68, 527.86)), west + 1)
    if points[-1] != list(frame.placed_pair(-5700.69, 516.28)):
        raise ValueError("recheck the Riverwalk join at the Bayfront approach")
    upriver = [(-5928.2, 507.3), (-5918.5, 512.4), (-5912, 515.3), (-5908, 516.9),
               (-5903.7, 518.4), (-5897, 518.4), (-5890, 518.8), (-5870, 521.9), (-5847.7, 525.5)]
    downriver = [(-5812.8, 531.1), (-5806.5, 531.8), (-5786.7, 531.9), (-5774, 531.5),
                 (-5766.5, 530.5), (-5756, 530.1), (-5738, 529.2), (-5715, 520.4), (-5703, 515.6)]
    route = [points[west], *(frame.placed_pair(x, z) for x, z in upriver), points[bridge],
             *(frame.placed_pair(x, z) for x, z in downriver), points[-1]]
    return [(LineString(points[:west + 1]), width), (LineString(route), 1.6)]


def qring(coords, closed=True):
    """Coordinates to decimetres, repeats (and the closing point) dropped."""
    q = []
    for x, z in coords:
        p = (round(x / QUANT), round(z / QUANT))
        if not q or q[-1] != p:
            q.append(p)
    while closed and len(q) > 1 and q[0] == q[-1]:
        q.pop()
    return q


def polys(g):
    if g.is_empty:
        return []
    if g.geom_type == "Polygon":
        return [g]
    return [p for p in getattr(g, "geoms", []) for p in polys(p)]


def lines(g):
    if g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    return [p for p in getattr(g, "geoms", []) for p in lines(p)]


def kasaya_override(out, design):
    """Open the OSM eaves from below. Keep the surveyed outline and roof, then append
    the solid lobby, plaza, stairs and canopy supports in the shared design's order."""
    if len(out) != 1:
        raise ValueError("Kasaya has new OSM parts: reconcile them with the arena survey")
    _, top, rings = out[0]
    return [(design["soffit"], top, rings), *(
        (p["bottom"], p["top"], [p["ring"]]) for p in design["prisms"]
    )]


def arsht_override(out, venue):
    """Keep the OSM podium and high part in their original slots. Add the shells,
    Carnival Arts Bridge, approaches and Sears tower as the view reads them."""
    out[0] = (0, venue["podium"], out[0][2])
    out.extend((p["bottom"], p["top"], [p["ring"]]) for p in venue["prisms"])


def olympia_override(out, design, building_id):
    """The readerboard is its own OSM way above the sidewalk. Keep both
    original OSM roofs and plans, with the kiosk under the hood and the blade on the office."""
    if len(out) != 1:
        raise ValueError("Reconcile Olympia's new OSM parts with the marquee before baking")
    if building_id == design["marquee"]:
        _, roof, rings = out[0]
        out[0] = (design["soffit"], roof, rings)
    out.extend((part["bottom"], part["top"], [part["ring"]]) for part in design["prisms"]
               if part["owner"] == building_id)


def museum_override(out, named, m):
    """A building with bespoke prisms (assets/miami/museum-park.json, #1475): its own prisms less the `cuts` outlines,
    every part from the ground but those in `drop` (the parts in `partTops` to that height), the base only where no part stands, then the
    bespoke prisms in their order (the client's drawing counts them from the end)."""
    def placed(ring):
        return [frame.placed_pair(x, z) for x, z in ring]

    # A little over the cut: OSM parts drawn to the same corners leave slivers along its sides otherwise.
    cut = unary_union([valid(placed(c)).buffer(0.3, join_style="mitre") for c in m["cuts"]])
    part_at = {k: pid for pid, k in named.items()}
    parts = unary_union([valid(rs[0]) for k, (_, _, rs) in enumerate(out) if k])
    new = []
    for k, (lo, hi, rs) in enumerate(out):
        shape = valid(rs[0])
        for hole in rs[1:]:
            shape = shape.difference(valid(hole))
        shape = shape.difference(cut)
        if k == 0:
            shape = shape.difference(parts)
        if part_at.get(k) in m["drop"]:
            continue
        top = m["partTops"].get(part_at.get(k), hi)
        for piece in polys(shape):
            if piece.area < 5.0 or piece.buffer(-0.6).is_empty:
                continue
            new.append((0.0 if k else lo, top, [list(piece.exterior.coords), *(list(i.coords) for i in piece.interiors)]))
    new.extend((p["bottom"], p["top"], [placed(p["ring"])]) for p in m["prisms"])
    return new


def valid(points):
    p = Polygon(points)
    return p if p.is_valid else shapely.make_valid(p)


# MI8 (#1422 AC2): a building part of at most this many storeys whose measured roof is over CONTAMINATED_ROOF_M is a
# podium whose P90 roof sample is the tower's or a canopy's above it (Brickell City Centre's three retail blocks read
# 155 to 158 m at 9 to 11 storeys).
CONTAMINATED_LEVELS = 12
CONTAMINATED_ROOF_M = 60.0


def podium_roof(part, level_m, measured=None):
    """The roof (m) a part is built to where the contamination rule fires, else None: its own roof measured on the plan
    clear of the tower (podium_roofs.py: the class-6 P50 5 m from every taller part, `measured` by part id), else its
    storeys at the data's storey height (an estimate). Both are listed in docs/miami/approximations.md.
    tower-record.ts podiumRoofOf repeats it (a test lists every part it fires on and checks the blockout against it)."""
    levels = part.get("levels")
    if levels is None or levels > CONTAMINATED_LEVELS or part["roofM"] <= CONTAMINATED_ROOF_M:
        return None
    if measured and part.get("id") in measured:
        return measured[part["id"]]
    return round(levels * level_m, 2)


def courthouse_override(out, design):
    """The P90 falls on the pyramid. Keep the three surveyed rings in their
    original kit slots, lowering the outer walls to their own roof levels."""
    prisms = design["prisms"]
    if len(out) != 3 or any(p["ring"] != rs[0] for p, (_, _, rs) in zip(prisms, out)):
        raise ValueError("Regenerate the Historic Courthouse from the current OSM parts")
    return [(p["bottom"], p["top"], [p["ring"]]) for p in prisms]


# Level-zero covered public ways. The tunnel tags here denote short
# passages through a building/station, not a road under the ground. Preserve
# the full surveyed roof and support it on either side of the passage.
COVERED = {
    "w834177495": "dt-w436123238",
    "w1170421098": "bk-w644378878",  # SW 5th Street
    "w1041291404": "bk-w1296756252",  # SW 2nd Court and its service bay
    "w132683355": None,              # cross-block link, no building
    "w907910069": "dt-w444351432",    # NE Miami Place
    "w1121236884": "dt-w704206422",   # NE 11th Street
    "w230852029": "dt-w652081849",    # NE 1st Avenue
}


# Other public streets run beneath joined upper floors without an OSM
# tunnel tag. The building polygon spans both blocks across the street.
OVERHANGS = {
    "w793665657": "bk-w813418718",  # Brickell City Centre, South Miami Avenue
    "w159220175": "bk-w813418718",  # SE 7th Street
    "w373870700": "dt-w583609776",  # MiamiCentral, NW 1st Avenue
    "w996949781": "dt-w583609776",  # NW 5th Street
    "w190680598": "dt-w583609776",  # NW 6th Street
    "w135335311": "dt-w454118783",  # NW 1st Avenue
    "w161932686": "dt-r6719022",    # NE 4th Street
    "w1067911621": "dt-w995322725", # South Miami Avenue
    "w190557248": "dt-w652081847",  # South Miami Avenue
    "w49234656": "dt-w301421310",   # SE 4th Street
}


def passages(items):
    cuts = {}
    for it in items:
        building = COVERED.get(it["osm"]) if it.get("tunnelAt") else OVERHANGS.get(it["osm"])
        if building:
            walk = 3.4 if it["osm"] == "w793665657" else 1.5
            cut = LineString(it["points"]).buffer(it["widthM"] / 2 + walk, join_style="mitre")
            if it["osm"] == "w1041291404":
                service = next(i for i in items if i["osm"] == "w1296756250")
                bay = LineString(service["points"]).buffer(4.1, quad_segs=4)
                cut = cut.union(bay)
            cuts[building] = cuts[building].union(cut) if building in cuts else cut
    return cuts


def knight_opening(cuts):
    """#1280. Keep the station bay open to the street. Its west portal
    clips the triangular garage next door. No beam or station geometry."""
    rail = frame.load_placed(BUILDINGS.with_name("rail.json"))
    way = next(r for r in rail["items"] if r["osm"] == "w38962072")
    west, north, east, south = LineString(way["points"]).bounds
    # Room for the platform south of the alignment and its approach.
    opening = shapely.box(west - 4, north - 7.5, east + 4, south + 14)
    for building in ("dt-w300232868", "dt-w300232869"):
        cuts[building] = opening


def paramoon_terraces(out, named):
    """#1456. Split three overlapping roof returns at the upper terraces.

    The large polygons contain the crest. Keep all three P90 elevations on
    the high portion and split off the stepped ends visible in the photos.
    As on the kit, 52 residential levels run from the deck to the main roof.
    """
    if len(out) != 4 or [named.get(f"pt-w110539{n}") for n in (1698, 1699, 1700)] != [1, 2, 3]:
        raise ValueError("Recheck Paramoon's three surveyed roof plates")
    deck, wide, oval, core = out
    if [round(p[1], 1) for p in out] != [27.9, 205, 207.1, 207.9]:
        raise ValueError("Recheck Paramoon's roof controls")
    body, crown = valid(wide[2][0]), valid(oval[2][0])
    w, n, e, _ = body.bounds

    def north(poly, stop):
        part = poly.intersection(shapely.box(w - 1, n - 1, e + 1, stop))
        if part.geom_type != "Polygon" or part.interiors:
            raise ValueError("Recheck Paramoon's north wing")
        return [list(part.exterior.coords)]

    # The oval encloses the high core. Step collision under its sloping screen.
    z = (crown.bounds[1] + crown.bounds[3]) / 2

    def y(floor):
        return round(round(deck[1], 1) + floor * (core[1] - round(deck[1], 1)) / 52, 1)

    return [
        deck,
        # Stack only the exposed part of each return on the roof below.
        # Extending all three to the podium duplicates the occupied floors.
        (y(47), wide[1], north(crown, z + 11)),
        (wide[1], oval[1], north(crown, z + 7)),
        (oval[1], core[1], core[2]),
        (wide[0], y(41), wide[2]),
        (y(41), y(46), north(body, z)),
        (y(41), y(47), oval[2]),
    ]


def passage_prisms(out, cut, building):
    _, top, rings = out[0]
    # Keep the full height of existing podium storefronts (tower records).
    storey = {"bk-w813418718": 6.8, "dt-w583609776": 8, "dt-r6719022": 6.8,
              "dt-w300232868": 20.4, "dt-w300232869": 20.4}
    soffit = min(storey.get(building, 5.5), round(top - 0.4, 1))
    supports = Polygon(rings[0], rings[1:]).difference(cut)
    if soffit < 3.5 or supports.is_empty:
        raise ValueError("Recheck height and supports of covered street")
    return [(soffit, top, rings), *out[1:], *(
        (0, soffit, [part.exterior.coords, *(h.coords for h in part.interiors)])
        for part in polys(supports) if part.area >= 1
    )]


def street_walks(items, land, picked):
    """#1220, #1221. Use metres per side from the installed street section, else class."""
    furniture = json.loads(STREETS.with_name("street-furniture.json").read_text())
    estimates = {sid: section["sidewalkWidthM"] for section in furniture["sections"]
                 for sid in section["streetIds"] if section["sidewalkWidthM"]}
    ocean = next(s["streetIds"] for s in furniture["sections"] if s["id"] == "streetscape-02")
    mainland = unary_union([land[name][1] for name in ("Downtown Miami", "Spring Garden", "Brickell")])
    beach = unary_union([land[name][1] for name in ("Miami Beach", "Miami Beach sand", "Miami Beach north of Collins Canal")])
    buildings = shapely.STRtree([grid.footprint(b) for _, b in picked])
    arms = Counter()
    for it in items:
        if it["class"] not in PAVING:
            for connector, t in it["connectors"]:
                arms[connector] += 1 if t in (0, 1) else 2
    walks, aprons = {}, []
    pairs = {}
    for it in items:
        if it["class"] in PAVING or it.get("level", 0) or it["class"] == "motorway":
            continue
        line = LineString(it["points"])
        mid = line.interpolate(0.5, normalized=True)
        x, z = frame.world_to_local(mid.x, mid.y)
        if -7524 <= x <= -4950 and -1912 <= z <= 2945 and mainland.contains(mid):
            area = mainland
        elif -1100 <= x <= 600 and -2250 <= z <= 900 and beach.intersects(line):
            area = beach
        else:
            continue
        # Garage entries turn in their lots. A clipped drive at the north
        # edge needs turning space too, even if the original road continues.
        clipped = area is beach and it.get("clipped")
        if it["class"] == "service" and not clipped:
            continue
        # The section table also tags the stub south of 5th. Only widen
        # the ten one-way blocks and the 14th Place to 15th approach.
        widened = it["id"] in ocean and (it.get("oneway") or it["osm"] == "w535444898")
        widths = estimates.get(it["id"]) if it["id"] not in ocean or widened else None
        widths = widths or furniture["classDefaults"][it["class"]]["sidewalkWidthM"]
        if widths:
            # SE 8th–14th already has hand-placed kerbs around palm beds and driveways.
            custom = it.get("name") == "Brickell Avenue" and 975 <= z <= 1623
            walks[it["id"]] = round(sum(widths) / 2 / QUANT) | (64 if custom else 128 if widened else 0)
        for i in (0, -1):
            if clipped:
                if it["points"][i][1] != beach.bounds[1]:
                    continue
            elif arms[it["connectors"][i][0]] != 1 or it.get("clipped") or it.get("oneway"):
                continue
            # Leave braking room before the world limit. The two Washington
            # carriageways and the Collins forecourt need extra clearance
            # around the planted median and lamps (south-beach-streets.test).
            setback = 0
            if clipped:
                setback = {"w190659958": 26, "w287648873": 26, "w612306507": 38}.get(it["osm"], 22)
            for back in range(setback, min(50, int(line.length)) + 1):
                site = line.interpolate(back if i == 0 else line.length - back)
                if area.contains(site) and site.distance(area.boundary) > 4.1 and not len(
                    buildings.query(site, predicate="dwithin", distance=4.1)
                ):
                    aprons.append((round(site.x / QUANT), round(site.y / QUANT)))
                    if clipped and it["class"] != "service" and it.get("oneway"):
                        pairs.setdefault(it["name"], []).append(site)
                    break
            else:
                raise ValueError(f'No turn at {it["osm"]}')
    # Join paired carriageways inside the playable edge. The two source
    # endpoints needn't share a connector (Alton), and a shared connector
    # may actually be outside the clipped data (Washington).
    for name, (a, b) in pairs.items():
        link = LineString([a, b])
        if link.length > 14 or link.distance(beach.boundary) <= 4.1 or len(
            buildings.query(link, predicate="dwithin", distance=4.1)
        ):
            raise ValueError(f"Recheck the north turn at {name}")
        centre = link.interpolate(0.5, normalized=True)
        aprons.append((round(centre.x / QUANT), round(centre.y / QUANT)))
    return walks, aprons


def main(check: bool = False) -> int:
    land = lands()
    built = unary_union([land[n][1] for n in LANDS])
    lawn_ground = unary_union([land[n][1] for n in LANDS if n not in SAND_LANDS])
    prepared_built = shapely.prepared.prep(built)

    data = frame.load_placed(BUILDINGS)
    # #1552: retain the source way for existing place joins. The theatre owns
    # all of its area, so the second way cannot add a prism or collider.
    m3_overlap = "sb-w1180472157"
    duplicate = next((b for b in data["items"] if b["id"] == m3_overlap), None)
    if duplicate is not None:
        theatre = next(b for b in data["items"] if b["id"] == "sb-w381111126")
        if not valid(theatre["outline"]).covers(valid(duplicate["outline"])):
            raise ValueError("Recheck the M3 overlap: sb-w1180472157 has an area outside the theatre")
    kasaya = {b["id"]: b for b in frame.load_placed(BUILDINGS.with_name("kasaya.json"))["buildings"]}
    courthouse = frame.load_placed(BUILDINGS.with_name("courthouse.json"))
    arsht = {a["id"]: a for a in frame.load_placed(BUILDINGS.with_name("arsht.json"))["buildings"]}
    olympia = frame.load_placed(BUILDINGS.with_name("olympia.json"))
    museum = json.loads(MUSEUM_PARK.read_text("utf-8"))
    frame.require_local(museum, MUSEUM_PARK.name)
    marks = frame.load_placed(LANDMARKS)["items"]
    appear = {it["key"]: it.get("appearance") for it in marks}
    # #1223 AC8: 1428 is the sole construction-stage tower with a footprint. The 3.92 m floor pitch is the
    # estimate in handoff-2/facades/landmark-facades-v3.csv. Keep future-complete towers at their planned roofs.
    frame_roofs = {}
    for it in marks:
        if it["key"] == "1428-brickell" and it.get("appearance") == "construction":
            stage = frame.load_placed(APPEARANCE)["constructionStages"][it["key"]]
            pitch = (it.get("facade") or {}).get("floorToFloorM") or 3.92
            frame_roofs[it["buildingId"]] = stage["framedFloor"] * pitch
    # Roof windows: building id -> [(part id or None for the tallest prism, roof m)].
    windows = {}
    for it in marks:
        # A footprint P90 copied for the landmark register is not a separate roof
        # window. Applying it to a part would change the silhouette of a complex.
        if it.get("roofSource") == "lidar-2021 (footprint)":
            continue
        if it.get("measuredRoofM") is not None and it.get("buildingId"):
            windows.setdefault(it["buildingId"], []).append((it.get("partId"), float(it["measuredRoofM"])))
    parts_of = {}
    level_m = float(data["meta"]["levelM"])
    measured_roofs = podium_roofs.load_podium_roofs()
    for p in data["parts"]:
        # MI8 (#1422 AC2): a podium part whose P90 roof is the tower's or a canopy's over it is built to its own storeys.
        fixed = podium_roof(p, level_m, measured_roofs)
        parts_of.setdefault(p["buildingId"], []).append(p if fixed is None else {**p, "roofM": fixed})

    picked, dropped, skipped = [], [], {"district": 0, "landmark": 0, "trace": 0}
    for b in data["items"]:
        if b["id"] == m3_overlap:
            continue
        # #1337's LiDAR traces are low-confidence shapes: the island build tickets place them, not the MI3 blockout.
        if b.get("footprintSource") == "lidar-trace":
            skipped["trace"] += 1
            continue
        place = b.get("place")
        ok = b["district"] in DISTRICTS or (b["district"] == "outer" and place in OUTER_PLACES)
        if not ok or place in BLOCKED:
            skipped["district"] += 1
            continue
        if b.get("landmark") and appear.get(b["landmark"]) in ("omit", "cleared-lot"):
            skipped["landmark"] += 1
            continue
        c = valid(b["outline"]).centroid
        if not prepared_built.contains(c):
            dropped.append((b["id"], round(c.x, 1), round(c.y, 1), b.get("place") or b["district"]))
            continue
        picked.append((c, b))
    # In tile order (F1, #1569: the tile of the building's shipped owner cell), so each tile's buildings are a run.
    tile_of = {b["id"]: grid.tile_of_cell(*b["cell"]) for _, b in picked}
    picked.sort(key=lambda cb: (tile_of[cb[1]["id"]][1], tile_of[cb[1]["id"]][0], cb[1]["id"]))

    items = frame.load_placed(STREETS)["items"]
    # The MI12 index carries per-part fractions. No county widths enter the strips.
    road_widths = json.loads(STREETS.with_name("road-graph.json").read_text())["widths"]
    cuts = passages(items)
    knight_opening(cuts)
    bs = Stream()
    ids = []
    prisms = 0
    vertices = 0
    roofed = 0
    # Per tile (F1): its buildings, the box round their prisms (x0, z0, x1, z1, top) and the collider triangles they make
    # (blockout-physics.ts prismTriangles: two a wall edge, and a roof, plus an underside off the ground, of about a
    # triangle a vertex).
    tiles = {}
    for _, b in picked:
        ids.append(b["id"])
        tile = tiles.setdefault(tile_of[b["id"]], {"buildings": [], "box": [math.inf, math.inf, -math.inf, -math.inf, 0.0], "tris": 0})
        if not tile["buildings"]:
            tile["offset"] = len(bs.buf)
            bs.x = bs.z = 0
        tile["buildings"].append(b)
        box = tile["box"]
        rings = [b["outline"], *(b.get("holes") or [])]
        out = []
        roof = frame_roofs.get(b["id"], b["roofM"])
        ps = parts_of.get(b["id"], [])
        base = min([roof, *(p["roofM"] for p in ps)])
        out.append((0, base, rings))
        named = {}
        for p in sorted(ps, key=lambda p: p["id"]):
            lo = max(p.get("minHeightM") or 0.0, base)
            if p["roofM"] - lo >= 0.3:
                named[p["id"]] = len(out)
                out.append((lo, p["roofM"], [p["outline"], *(p.get("holes") or [])]))
        for part, window in windows.get(b["id"], []):
            if not part and ps and abs(window - roof) < 0.005:
                # The row copies the footprint's own P90 roof (the South Beach additions, #1333): no window, so the
                # measured parts stand (the Fillmore's fly tower part is 26.29 m over a 24.74 m footprint P90).
                continue
            k = named.get(part) if part else max(range(len(out)), key=lambda i: out[i][1])
            if k is None:
                continue
            lo, _, rs = out[k]
            if window - lo < 0.3:
                # The sample is a lower roof than this prism stands on (a civic row naming no part, e.g. the
                # Alfred I. duPont Building's 75.5 m main roof under its 80.6 m tower part): leave the prism.
                continue
            out[k] = (lo, window, rs)
            roofed += 1
        if b["id"] == "dt-w992535952":
            out = paramoon_terraces(out, named)
        if b["id"] in kasaya:
            out = kasaya_override(out, kasaya[b["id"]])
        if b["id"] == courthouse["id"]:
            out = courthouse_override(out, courthouse)
        if b["id"] in arsht:
            arsht_override(out, arsht[b["id"]])
        if b["id"] in (olympia["id"], olympia["marquee"]):
            olympia_override(out, olympia, b["id"])
        if b["id"] == museum["buildingId"]:
            out = museum_override(out, named, museum)
        if b["id"] == waldorf.BUILDING:
            out = waldorf.prisms(out, next(it for it in marks if it["key"] == "waldorf-astoria"))
        if b["id"] in cuts:
            out = passage_prisms(out, cuts[b["id"]], b["id"])
        bs.uint(len(out))
        for lo, hi, rs in out:
            qs = [q for q in (qring(r) for r in rs) if len(q) >= 3]
            qlo, qhi = round(lo / QUANT), max(round(hi / QUANT), round(lo / QUANT) + 1)
            edges = sum(len(q) for q in qs)
            tile["tris"] += edges * 2 + edges * (2 if qlo > 0 else 1)
            for q in qs:
                for qx, qz in q:
                    box[0], box[1], box[2], box[3] = min(box[0], qx), min(box[1], qz), max(box[2], qx), max(box[3], qz)
            box[4] = max(box[4], qhi)
            bs.uint(qlo)
            bs.uint(qhi)
            bs.uint(len(qs))
            for q in qs:
                bs.points(q)
                vertices += len(q)
            prisms += 1

    # Streets.
    ss = Stream()
    walks, aprons = street_walks(items, land, picked)
    kept = []
    cut = {"bridge": 0, "tunnel": 0, "level": 0, "water": 0}
    for it in items:
        if it.get("bridge") and not it.get("bridgeAt"):
            cut["bridge"] += 1
            continue
        if it.get("tunnel") and not it.get("tunnelAt"):
            cut["tunnel"] += 1
            continue
        if it.get("level") not in (None, 0):
            cut["level"] += 1
            continue
        # Keep even the 0.93 m arc of the w475883944 roundabout. The
        # general one-metre filter is for clipped fragments, not a whole
        # street arm with junctions at both ends.
        minimum = QUANT if it["id"] in walks and not it.get("clipped") else MIN_LINE
        line = LineString(street_points(it))
        if line.length < minimum:
            continue
        # The fractions along the line that are on the ground (not a bridge's or a tunnel's).
        tunnels = [] if it["osm"] in COVERED else it.get("tunnelAt") or []
        gone = sorted([*(it.get("bridgeAt") or []), *tunnels])
        keep, t = [], 0.0
        for a, b in gone:
            if a > t:
                keep.append((t, a))
            t = max(t, b)
        if t < 1:
            keep.append((t, 1.0))
        if gone:
            cut["bridge" if it.get("bridgeAt") else "tunnel"] += 1
        if it["id"] in road_widths:
            pieces = [(substring(line, max(a, lo), min(b, hi), normalized=True), width)
                      for a, b in keep for lo, hi, width in road_widths[it["id"]]
                      if min(b, hi) - max(a, lo) > 1e-6]
        elif it.get("osm") == "w387368664" and not gone:
            pieces = riverwalk_sections(it["points"], it["widthM"])
        else:
            pieces = [(substring(line, a, b, normalized=True), it["widthM"]) for a, b in keep if b - a > 1e-6]
        if it["osm"] == "w1425055937":
            # The north walk climbs on Port Boulevard. Its mapped bridge cut
            # is already outside the parapet, on the bare-earth bank (#2061).
            # Keep the island piece as cut. Lead only the mainland end onto
            # the open deck at station 1625, before the levels separate.
            west = it["points"][-2:]
            if west[0] != list(frame.placed_pair(-5552.44, -591.58)) or len(pieces) != 2:
                raise ValueError("Recheck the Port Boulevard mainland sidewalk")
            join = [(-5465.9, -598.1), (-5470, -599.3), (-5477, -599.7)]
            pieces[-1] = (LineString([*(frame.placed_pair(x, z) for x, z in join), *west]), it["widthM"])
        kind = 1 if it["class"] in PAVING else 0
        # The same paving continues to the 17th Street turn, where the next OSM way begins.
        # Keep the 6 m section north of 14th Place at its recorded width.
        if kind and (it.get("name") == "Lummus Park Boardwalk" or it.get("osm") == "w150750994"):
            kind = 2
        for piece, metres in pieces:
            width = round(metres / QUANT)
            if piece.geom_type != "LineString" or piece.length < minimum:
                continue
            end = SW_FIRST_ABUTMENT.get(it.get("osm"))
            if end:
                index, z = end
                lip = shapely.Point(frame.placed_pair(-6968.4, z))
                if lip.distance(shapely.Point(piece.coords[index])) < 3:
                    at = piece.project(lip)
                    piece = substring(piece, at, piece.length) if index == 0 else substring(piece, 0, at)
            on = lines(piece.intersection(built))
            if sum(l.length for l in on) < piece.length - 0.5:
                cut["water"] += 1
            for l in on:
                q = qring(l.coords, closed=False)
                if len(q) >= 2 and l.length >= minimum:
                    kept.append((kind, width, q, walks.get(it["id"], 0)))
    # Asphalt first, then paving; each in a stable order (by first point).
    kept.sort(key=lambda k: (k[0], k[2][0][1] // 2560, k[2][0][0] // 2560, k[2]))
    ss.uint(len(kept))
    for kind, width, q, walk in kept:
        ss.uint(kind | (walk << 2))
        ss.uint(width)
        ss.points(q)
    ss.points(aprons)

    # Land use.
    uses = frame.load_placed(LANDUSE)["items"]
    ls = Stream()
    shapes = []
    for it in uses:
        cls = it.get("class")
        if "outline" not in it or (cls not in GRASS and cls not in SAND):
            continue
        p = valid(it["outline"]) if not it.get("holes") else shapely.make_valid(Polygon(it["outline"], it["holes"]))
        if it.get("osm") == "w463476228":
            # The mainland's default tiled surface would still read as a
            # second sidewalk on the slope below the new deck walk (#2061).
            # Carry the existing verge to the north kerb, clear of the underpass.
            bank = [(-5478, -603), (-5477, -598.3), (-5450, -600.4),
                    (-5410, -602.4), (-5384, -602.4), (-5376, -610.9),
                    (-5392.29, -610.6), (-5435.23, -609.04)]
            p = p.union(Polygon([frame.placed_pair(x, z) for x, z in bank]))
        on = p.intersection(lawn_ground if cls in GRASS else built)
        for piece in polys(on):
            if piece.area < MIN_AREA:
                continue
            piece = shapely.set_precision(piece, QUANT)
            for pp in polys(piece):
                rings = [qring(pp.exterior.coords), *(qring(r.coords) for r in pp.interiors)]
                rings = [r for r in rings if len(r) >= 3]
                if rings and pp.area >= MIN_AREA:
                    shapes.append((1 if cls in SAND else 0, rings))
    shapes.sort(key=lambda s: (s[0], s[1][0][0][1] // 2560, s[1][0][0][0] // 2560, s[1]))
    ls.uint(len(shapes))
    for kind, rings in shapes:
        ls.uint(kind)
        ls.uint(len(rings))
        for r in rings:
            ls.points(r)

    # Each stream is contiguous in tile order. The compact directory is all a random read needs before the tile.
    district = grid.district_of_tiles({t: v["buildings"] for t, v in tiles.items()})
    directory, cs = Stream(), Stream()
    directory.uint(len(tiles))
    ptx = ptz = 0
    ends = [v["offset"] for v in tiles.values()][1:] + [len(bs.buf)]
    for ((tx, tz), v), end in zip(tiles.items(), ends):
        directory.sint(tx - ptx)
        directory.sint(tz - ptz)
        ptx, ptz = tx, tz
        directory.uint(district[(tx, tz)])
        directory.uint(len(v["buildings"]))
        directory.uint(end - v["offset"])
        directory.uint(len(",".join(b["id"] for b in v["buildings"]).encode("ascii")))
        for b in v["buildings"]:
            cx, cz = b["cell"]
            cs.uint((cz & 3) * 4 + (cx & 3))
    fs = Stream()
    for _, b in picked:
        fs.uint(1 if b.get("destructible", True) else 0)
    districts = ",".join(f"{d['id']}:{d['slot']}:{d['chunk']}" for d in grid.DISTRICTS)
    streams = {"buildings": bs.b64(), "streets": ss.b64(), "landuse": ls.b64(), "ids": ",".join(ids),
               "cells": cs.b64(), "flags": fs.b64(), "offsets": directory.b64(), "districts": districts}
    index = tile_index(tiles, district)
    lines_out = [
        "/**",
        " * Real Miami's blockout (docs/MIAMI-ISLAND.md, MI3): every built building as solid massing, the streets and the",
        " * grass and sand, on the lands Miami's zone builds. GENERATED by tools/miami/py/blockout.py: do not edit, rerun it.",
        " *",
        " * Not exported from the shared index and not in the client's first download: the client imports it inside its",
        " * lazy Miami chunk, the server when its Miami zone first wakes (`@game/shared/miami-blockout`). Decoded by",
        " * blockout.ts (the encoding is described there and in the generator).",
        " */",
        f"export const MIAMI_BLOCKOUT_DATA = {{",
    ]
    for k, v in streams.items():
        lines_out.append(f"  {k}: '{v}',")
    lines_out.append("} as const;")
    lines_out.append("")
    module = "\n".join(lines_out)
    if check:
        stale = [p.name for p, text in ((OUT, module), (TILE_INDEX, index)) if not p.exists() or p.read_text("utf-8") != text]
        if stale:
            print(f"stale: {', '.join(stale)} (run python3 blockout.py)", file=sys.stderr)
            return 1
        print(f"blockout-data.ts and tiles/index.json are current ({len(picked)} buildings in {len(tiles)} tiles)")
        return 0
    OUT.write_text(module)
    TILE_INDEX.parent.mkdir(parents=True, exist_ok=True)
    TILE_INDEX.write_text(index, "utf-8")
    size = OUT.stat().st_size
    print(f"buildings: {len(picked)} ({prisms} prisms, {vertices} vertices, {roofed} built to a landmark roof window); skipped {skipped}; dropped off the lands: {len(dropped)}")
    for d in dropped:
        print(f"  dropped {d[0]} at ({d[1]}, {d[2]}) [{d[3]}]")
    print(f"streets: {len(kept)} lines ({sum(1 for k in kept if k[0] == 0)} asphalt, {sum(1 for k in kept if k[0] != 0)} paving), {sum(len(k[2]) for k in kept)} points; items cut: {cut}")
    print(f"landuse: {len(shapes)} polygons ({sum(1 for s in shapes if s[0] == 0)} grass, {sum(1 for s in shapes if s[0] == 1)} sand)")
    print(f"stream bytes: " + ", ".join(f"{k} {len(v)}" for k, v in streams.items()) + f"; file {size} bytes")
    print(f"tiles: {len(tiles)}; by district: " + ", ".join(f"{d['id']} {sum(1 for t in tiles if district[t] == i)}" for i, d in enumerate(grid.DISTRICTS)))
    return 0


def tile_index(tiles, district) -> str:
    """assets/miami/tiles/index.json (docs/miami/ARCHITECTURE.md section 4): the districts as sets of tiles, and per tile
    its district, the box round its buildings' prisms ([x0, z0, x1, z1, top], world metres), its building count and its
    collider triangles. Generated with blockout-data.ts, in world tiles and metres like it (a move re-runs this:
    reframe.py); records the origin it was written at (`worldOrigin`, which reframe.py checks a move against). One
    tile a line, so a diff reads."""
    def num(v):
        return repr(round(v / 10, 1)) if v % 10 else str(v // 10)
    rows = []
    for (tx, tz), v in sorted(tiles.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        b = v["box"]
        rows.append(f'{{"t":[{tx},{tz}],"district":{district[(tx, tz)]},"bounds":[{",".join(num(n) for n in b)}],"buildings":{len(v["buildings"])},"colliderTris":{v["tris"]}}}')
    ds = []
    views = grid.view_tiles(district)
    for i, d in enumerate(grid.DISTRICTS):
        ts = sorted((t for t in tiles if district[t] == i), key=lambda t: (t[1], t[0]))
        view = sorted((t for t in views if views[t] == i), key=lambda t: (t[1], t[0]))
        ds.append(f'{{"id":"{d["id"]}","slot":{d["slot"]},"chunk":"{d["chunk"]}","tiles":[{",".join(f"[{x},{z}]" for x, z in ts)}],'
                  f'"viewTiles":[{",".join(f"[{x},{z}]" for x, z in view)}]}}')
    return (
        f'{{"version":1,"cell":{grid.CELL},"tile":{grid.TILE},"worldOrigin":[{frame.MIAMI_ORIGIN[0]!r},{frame.MIAMI_ORIGIN[1]!r}],\n'
        '"districts":[\n' + ",\n".join(ds) + '\n],\n"tiles":[\n' + ",\n".join(rows) + "\n]}\n"
    )


if __name__ == "__main__":
    sys.exit(main("--check" in sys.argv[1:]))
