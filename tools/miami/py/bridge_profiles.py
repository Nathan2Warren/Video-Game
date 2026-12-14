"""Physical structures for #1339. Built by crossings.py before the MI4 route bake.

Axis geometry comes only from OSM. Original sample positions are ephemeral: project once onto
the chosen axis, retaining just station and NOAA statistics. A second road on a single
structure contributes controls, not an extra deck or an extra set of inventory lanes.
"""
from __future__ import annotations

import csv
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Point
from shapely.ops import substring

import frame
from profile_ground import ground_sample
from profile_openings import opening

PACKET = frame.ROOT / "docs/miami-recreation"
H2 = PACKET / "handoff-2/crossings"
ISLANDS = PACKET / "data/islands"
NBI = Path(__file__).with_name("crossings-nbi.json")
NBI_URL = "https://www.fhwa.dot.gov/bridge/nbi/2026/GeoJSON/FL26.geojson"
SOURCES = [
    dict(id="osm", title="© OpenStreetMap contributors via Overture Maps", url="https://www.openstreetmap.org/copyright",
         licence="ODbL 1.0", vintage="2026-11-18.0"),
    dict(id="decks", title="NOAA 2021 LiDAR", url="https://www.fisheries.noaa.gov/inport/item/76028", licence="CC0", vintage=2021),
    dict(id="dem", title="NOAA bare earth", url="https://www.fisheries.noaa.gov/inport/item/76039", licence="CC0", vintage=2021),
    dict(id="nbi", title="FHWA National Bridge Inventory", url=NBI_URL, licence="Public domain", vintage=2026),
]

# Missing structure numbers in the 2026-11-18 transport snapshot. Keys are Overture
# segment + span (the three Venetian spans on 36673968 run east to west).
RECONCILED = {
    "36673968-1": "874477", "94701e96-1": "874481", "2513baa6-1": "876414", "e81f70fe-1": "876414",
    "93bfc772-1": "870077", "87885114-1": "870077", "367ad5ce-1": "870077",
}
NAMES = {
    "870771": "macarthur-wb", "870772": "macarthur-eb", "870077": "macarthur-east",
    "875000": "port-blvd-n", "875001": "port-blvd-s", "876733": "palm-link",
    "876414": "brickell-key-drive", "870759": "brickell-avenue",
}
LINKS = {"a72f3c6a": "hibiscus-link", "f2c79789": "terminal-link", "4255525f": "port-west-ramp",
         "7764b4b7": "port-east-ramp", "cd7063df": "port-east-ramp"}
# Order along the primary OSM way. The omitted intervals are the opposite lane of
# one deck or a fork (South Miami Ave). All still appear in the span crosswalk.
PRIMARY = {
    "870771": ["dcfe07e1", "ee5fd767", "8643da6b"],
    "870772": ["2a5772ca", "0f4a79b8", "434b78ca"],
    "874663": ["1b56fef7", "a49587bf"], "874545": ["ad99eeca"], "874544": ["osm-w426"],
    "876414": ["2513baa6"], "870077": ["93bfc772", "367ad5ce"],
    "port-east-ramp": ["cd7063df", "7764b4b7"],
}
INTERPOLATE = {"874663": "s-miami-ave-nb", "874541": "rickenbacker-eb", "874542": "rickenbacker-wb"}


def read_geo(path):
    return frame.read_packet_collection(path)["features"]


# Native OSM bridge ways. The transportation extract has class widths but omits lanes.
# Tuples are way id, version, lanes. No width tag on these bridges.
OSM_LANES = {
    "star-link": ("w34440368", 9, 2), "hibiscus-link": ("w38842698", 11, 2),
    "port-west-ramp": ("w43180752", 11, 1), "port-east-ramp": ("w352281862", 7, 2),
    "terminal-link": ("w206777803", 4, 1),
}


def csv_rows(path):
    with path.open(newline="") as f:
        return list(csv.DictReader(f))


def spans_by_structure():
    groups = defaultdict(list)
    for f in read_geo(H2 / "causeways.geojson"):
        p = f["properties"]
        if p["kind"] != "bridge_span":
            continue
        sid = p["id"].removeprefix("span-")
        head = sid[:8]
        key = p.get("nbi_id") or RECONCILED.get(head + "-" + sid[-1]) or LINKS[head]
        # stationing_axis describes the original LiDAR transect, not the GeoJSON line.
        if p["licence"] != "ODbL-1.0" or p["geometry_basis"] != "published":
            raise ValueError(f"Untrusted geometry for {sid}")
        groups[key].append(dict(id=sid, name=p["name"], corridor=p["corridor"],
                                ways=["w" + u.split("/")[-1] for u in p["source_urls"] if u.startswith("https://www.openstreetmap.org/way/")],
                                line=f["geometry"]["coordinates"], lanes=p["lanes"], laneBasis=p["lanes_basis"]))
    # Neither line is available as a span in handoff 2. Match the actual way, not
    # its nearest neighbour (the cycle path beside William Powell is on a different deck).
    streets = json.loads((frame.OUT / "streets.json").read_text())
    frame.require_local(streets, "streets")
    for key, way, corridor in [("star-link", "w34440368", "island-spurs"), ("874543", "w42677683", "rickenbacker-causeway")]:
        street, = (t for t in streets["items"] if t["osm"] == way)
        line = LineString(street["points"])
        ways = [way]
        if key == "star-link":
            (a, b), = street["bridgeAt"]
            line = substring(line, a, b, normalized=True)
            ways = [w for w, (u, v) in street["osmWays"] if v > a and u < b]
        groups[key].append(dict(id=key, name=street["name"], corridor=corridor, ways=ways,
                                line=[[round(x, 4), round(z, 4)] for x, z in line.coords], lanes=None, laneBasis=None))
    return groups


def inventory(path, ids):
    """Pin only the public fields needed for a network-free repeat build. SNBI uses feet."""
    rows = {}
    for feature in json.loads(path.read_text())["features"]:
        p = feature["properties"]
        nbi = p["BridgeNo_BID01"].lstrip("0")
        if nbi not in ids:
            continue
        lanes = [r["LanesOnHwy_BH08"] for r in p["Features"] if r["FeatureLocation_BF02"] == "C" and r["LanesOnHwy_BH08"]]
        rows[nbi] = dict(lengthFt=p["TotalBridgeLength_BG02"], widthFt=p["BridgeWidthOut_BG05"],
                         lanes=sum(lanes) or None, types=[s["SpanType_BSP06"] for s in p["SpanSets"]])
    if set(ids) - rows.keys() != {"874543"}:
        raise ValueError("Check changed NBI coverage (874543 is a retired roadway)")
    NBI.write_text(json.dumps(dict(source=NBI_URL, structures=rows), indent=2, sort_keys=True) + "\n")


def axis_for(key, parts):
    order = PRIMARY.get(key)
    primary = parts if not order else [p for head in order for p in parts if p["id"].startswith(head)]
    points = []
    for p in primary:
        seq = p["line"]
        if points and Point(points[-1]).distance(Point(seq[0])) > 15:
            raise ValueError(f"Unconnected primary segments in {key}")
        points.extend(seq[1:] if points and points[-1] == seq[0] else seq)
    return LineString(points)


def station(line, row):
    return round(line.project(Point(float(row["x_m"]), float(row["z_m"]))), 4)


def measured(line, source, row, island):
    if int(row["class_code"]) != 17 or int(row["survey_year"]) != 2021:
        raise ValueError(f"Unexpected survey or class in {source}")
    q25, q75 = float(row["q25_m_navd88"]), float(row["q75_m_navd88"])
    if island and (float(row["window_along_m"]), float(row["window_cross_m"])) != (6, 5):
        raise ValueError(f"Unexpected sample window in {source}")
    if int(row["points"]) < 25 or q75 - q25 > 1.3:
        return None
    return dict(s=station(line, row), deckTopNavd88=float(row["deck_top_m_navd88" if island else "deck_m_navd88"]),
                q25Navd88=q25, q75Navd88=q75, points=int(row["points"]), tile=row["copc_tiles" if island else "tile_ids"],
                basis="measured", confidence=row.get("confidence", "med"), source=source,
                lineage="reference-only-fallback" if row.get("legacy_reference_class") else "osm-axis")


def interpolated(s, h):
    return dict(s=round(s, 4), deckTopNavd88=round(h, 3), q25Navd88=None, q75Navd88=None, points=None, tile=None,
                basis="interpolated", confidence="low", lineage="osm-axis")


def interpolate_controls(line, route):
    """For wholly unsampled structures, interpolate the independent MI4 NOAA profile.
    Keep the named exemptions even where the other survey has returns."""
    road = LineString(route["points"])
    s, h = zip(*[(s, h) for s, h, code in route["profile"] if code in ("G", "D")])
    return [interpolated(t, float(np.interp(road.project(line.interpolate(t)), s, h)))
            for t in np.linspace(0, line.length, int(line.length / 10) + 2).tolist()]


def deck_height(deck, s):
    return round(float(np.interp(s, [p["s"] for p in deck], [p["deckTopNavd88"] for p in deck])), 3)


def ramp(line, deck, end, control=None):
    start = end == "start"
    join = list(line.coords[0 if start else -1])
    if control:
        join = [float(control[f"deck_join_{k}_m"]) for k in "xz"]
    if control and control["outer_basis"]:
        outer = [float(control[f"approach_outer_{k}_m"]) for k in "xz"]
    else:
        # Open ends without packet controls: continue the tangent 25 m landward.
        inside = line.interpolate(5 if start else line.length - 5)
        outer = [round(a + 5 * (a - b), 2) for a, b in zip(join, inside.coords[0])]
    height, source = ground_sample(*outer)
    return dict(end=end, outer=outer, join=join, outerBasis="estimated", rampBasis="estimated",
                groundNavd88=height if height > frame.MSL_NAVD88 + 0.05 else None, demNavd88=height, groundSource=source,
                deckTopNavd88=deck_height(deck, line.project(Point(join))), confidence="low",
                control=control["span_id"] if control and control["outer_basis"] else None)


def structure(key, parts, samples, controls, fhwa, routes):
    line = axis_for(key, parts)
    sid = NAMES.get(key, key)
    ids = [p["id"] for p in parts]
    rows = [r for part in ids for r in samples[part]]
    deck = [m for source, row, island in rows if (m := measured(line, source, row, island))]
    if key in INTERPOLATE:
        deck = interpolate_controls(line, routes[INTERPOLATE[key]])
    # Opposite carriageways can supply two deck-top medians at almost the same
    # station. Keep all observations unmodified. Fit the midpoint of the lower
    # and upper 7.8% grade envelopes (the same slope bound as the MI4 bake).
    # Unlike averaging a rolling window, this leaves a consistent crest alone.
    observations = sorted(deck, key=lambda p: (p["s"], p.get("source", "")))
    deck = []
    for p in observations:
        if deck and p["s"] == deck[-1]["s"]:
            continue
        lo = max(q["deckTopNavd88"] - 0.078 * abs(q["s"] - p["s"]) for q in observations)
        hi = min(q["deckTopNavd88"] + 0.078 * abs(q["s"] - p["s"]) for q in observations)
        h = round((lo + hi) / 2, 7)
        if h == p["deckTopNavd88"]:
            deck.append(dict(p))
        else:
            deck.append(dict(interpolated(p["s"], h), deckTopNavd88=h, lineage=p["lineage"]))
    if len(deck) < 2 or any(abs(deck_height(deck, r["s"]) - r["deckTopNavd88"]) > 0.3 for r in observations):
        raise ValueError(f"Check deck stations for {key}")
    ends = [r for part in ids for r in controls[part]]
    approaches = []
    for end, xy in zip(("start", "end"), (line.coords[0], line.coords[-1])):
        # The old fishing pier terminates in open water. No ramp at the channel end.
        if key == "874543" and end == "end":
            continue
        def distance(r):
            return Point(xy).distance(Point(float(r["deck_join_x_m"]), float(r["deck_join_z_m"])))
        near = min(ends, key=distance, default=None)
        approaches.append(ramp(line, deck, end, near if near and distance(near) < 0.5 else None))
    # Keep controls on the opposite carriageway and internal OSM boundaries for
    # auditing. They do not pull the middle of a continuous deck down to grade.
    original = [ramp(line, deck, r["end"], r) for r in ends if r["outer_basis"]]
    for approach in approaches:
        if key in ("terminal-link", "874541", "874542"):
            approach["rampBasis"] = "interpolated"
    nbi = key if key.isdigit() else ""
    facts = fhwa.get(key)
    lanes = width = lane_tag = None
    if facts:
        lanes = facts["lanes"]
        width = round(facts["widthFt"] * 0.3048, 3)
    elif key in OSM_LANES:
        way, version, lanes = OSM_LANES[key]
        if not any(way in p["ways"] for p in parts):
            raise ValueError(f"Missing lane source {way} on {key}")
        lane_tag = f"https://www.openstreetmap.org/way/{way[1:]}/history/{version}"
        width = round(lanes * 3.3 + 2 * 0.2, 2)
    length = round(facts["lengthFt"] * 0.3048, 3) if facts else round(line.length, 3)
    switch = facts and "M02" in facts["types"]
    opening_data = opening(nbi, sid)
    x0, z0, x1, z1 = frame.SEA_LOCAL
    intervals = []
    for p in parts:
        span = LineString(p["line"])
        nearest = [float(r["nearest_deck_m_navd88"]) if r["nearest_deck_m_navd88"] else None for r in controls[p["id"]]]
        intervals.append(dict(id=p["id"], stations=[round(line.project(Point(xy)), 4) for xy in (span.coords[0], span.coords[-1])],
                              nearestDeckNavd88=nearest,
                              lanes=p["lanes"], lanesBasis=p["laneBasis"] or "open-osm-fallback",
                              confidence="med" if p["laneBasis"] == "published" else "low",
                              basis="interpolated" if key in INTERPOLATE else "measured"))
    return dict(id=sid, corridor=parts[0]["corridor"], name=parts[0]["name"], nbi=[nbi] if nbi else [],
                osmWays=sorted({w for p in parts for w in p["ways"]}), axis=[list(p) for p in line.coords],
                lengthM=length, lengthSource="fhwa" if facts else "osm-axis", axisSpanM=round(line.length, 4),
                widthM=width, widthSource="fhwa" if facts else "osm-lanes" if lanes else None,
                lanes=lanes, lanesBasis="fhwa" if facts else "osm" if lane_tag else "open-osm-fallback", laneTag=lane_tag,
                movable="bascule" if switch else None, movableSource="FHWA 2026 BSP06" if facts else None,
                deck=deck, measurements=[q for q in observations if q["basis"] == "measured"], approaches=approaches, approachControls=original, intervals=intervals, **opening_data,
                estimate=True, confidence="low" if key in INTERPOLATE or not facts else "med",
                beyondSea=any(not (x0 <= x <= x1 and z0 <= z <= z1) for x, z in line.coords),
                notes="Estimated ramps. Inventory dimensions cover the entire structure." if facts else "Estimated ramps. No active inventory dimensions.")


def connect_landings(index):
    # Two unmeasured tangents and the short Brickell bend would exceed the
    # drivable bake's 7.8% grade. Follow the actual adjacent OSM streets instead.
    # Retain all supplied controls separately, including the SE 4th St junction.
    roads = {s["osm"]: s["points"] for s in json.loads((frame.OUT / "streets.json").read_text())["items"]}
    for key, end, way, distance in [("874541", "start", "w801315868", 40),
                                    ("874664", "start", "w756212657", 35),
                                    ("brickell-avenue", "end", "w11130903", 15)]:
        landing, = [a for a in index[key]["approaches"] if a["end"] == end]
        join = landing["join"]
        if end == "start":
            path = roads[way][::-1]
            ways = [way]
        else:
            bridge = roads["w293375992"]
            assert bridge[-1] == landing["outer"] == roads[way][0]
            path = bridge[bridge.index(join):] + roads[way][1:]
            distance += LineString(bridge[bridge.index(join):]).length
            ways = ["w293375992", way]
        assert path[0] == join
        line = substring(LineString(path), 0, distance)
        points = [[round(x, 3), round(z, 3)] for x, z in line.coords]
        height, source = ground_sample(*points[-1])
        landing.update(outer=points[-1], points=points, osmWays=ways, groundNavd88=height,
                       groundSource=source, demNavd88=height, control=None)
    for c in index.values():
        for a in c["approaches"]:
            a.setdefault("points", [a["join"], a["outer"]])
            rise = a["deckTopNavd88"] - a.get("continuationNavd88", a["groundNavd88"])
            if abs(rise) > 0.078 * LineString(a["points"]).length:
                raise ValueError(f"Excess approach grade at {c['id']} {a['end']}")


def build(drivable, refresh=None):
    # Validate both packets, using no island geometry (not even the endpoints).
    read_geo(ISLANDS / "island-bridge-axes.geojson")
    groups = spans_by_structure()
    if refresh:
        inventory(Path(refresh), {k for k in groups if k.isdigit()})
    fhwa = json.loads(NBI.read_text())["structures"]
    samples, controls = defaultdict(list), defaultdict(list)
    for row in csv_rows(H2 / "bridge-approaches.csv"):
        controls[row["span_id"]].append(row)
    for row in csv_rows(H2 / "bridge-deck-samples.csv"):
        sid = ":".join(row[k] for k in ("span_id", "station_m", "deck_m_navd88"))
        samples[row["span_id"]].append((sid, row, False))
    by_id = {NAMES.get(key, key): parts[0]["id"] for key, parts in groups.items()}
    for row in csv_rows(ISLANDS / "island-bridge-decks.csv"):
        sid = ":".join(row[k] for k in ("bridge_id", "axis_distance_m", "deck_top_m_navd88"))
        samples[by_id[row["bridge_id"]]].append((sid, row, True))
    routes = {w["id"]: w for c in drivable["crossings"] for w in c["carriageways"]}
    physical = [structure(key, parts, samples, controls, fhwa, routes) for key, parts in sorted(groups.items())]
    # The estimated 50 m termini overlap in three short gaps. Keep the originals
    # as evidence but use one shared control, never an underwater landing.
    index = {p["id"]: p for p in physical}
    for west, east in [("874461", "874463"), ("874465", "874466"), ("874471", "874472")]:
        a, b = index[west]["approaches"][0], index[east]["approaches"][1]
        midpoint = [round((x + z) / 2, 3) for x, z in zip(a["join"], b["join"])]
        height, source = ground_sample(*midpoint)
        over_water = height <= frame.MSL_NAVD88 + 0.05
        for end in (a, b):
            end.update(outer=midpoint, demNavd88=height, groundSource=source, control=None,
                       groundNavd88=None if over_water else height,
                       joinKind="continuous-deck" if over_water else "shared-fill")
            if over_water:
                end["continuationNavd88"] = round((a["deckTopNavd88"] + b["deckTopNavd88"]) / 2, 3)
    connect_landings(index)
    return dict(meta=dict(generator="tools/miami/py/crossings.py", frame=frame.FRAME, packetFrame=frame.packet_frame(),
                          sources=SOURCES, vintage=2021, datum="NAVD88 metres", signature=opening("", "i-395")),
                crossings=physical, drivable=drivable)
