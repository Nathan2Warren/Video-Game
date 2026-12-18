"""#1450. Join only the Miami OSM ways to the pinned Overture street release.
The PBF is local, never a game asset. Run from py after overture.py (or --fetch for just segments).
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path

import osmium as osm
import shapely
from shapely.geometry import Point

import frame
import overture
import overture_fetch as of

WAY_KEYS = {"lanes", "lanes:forward", "lanes:backward", "lanes:both_ways", "width", "oneway",
            "access", "vehicle", "motor_vehicle", "motorcar", "barrier", "junction", "maxspeed"}
NODE_KEYS = {"highway", "traffic_signals:direction", "direction", "stop", "crossing", "access", "motor_vehicle", "barrier"}


def supplement(streets):
    # #1450. Keep MI0's published indices unchanged for other bakes. Use full-line fractions
    # for every source range, including on a clipped part. Endpoints come from the unsimplified line.
    by_id = defaultdict(list)
    for it in streets:
        by_id[it["id"].split("#")[0]].append(it)
    cuts, access, widths, bans = {}, {}, {}, {}
    for r in of.load("transportation", "segment").to_pylist():
        key = r["id"]
        if key not in by_id:
            continue
        for it in by_id[key]:
            if it.get("clipped"):
                line = overture.to_local(shapely.from_wkb(r["geometry"]))
                ends = [round(line.project(Point(it["points"][i]), normalized=True), 8) for i in (0, -1)]
                assert ends[0] < ends[1], key
                cuts[it["id"]] = ends
        for rule in r["access_restrictions"] or []:
            w = rule["when"] or {}
            if w.get("mode") and not set(w["mode"]).intersection(["motor_vehicle", "vehicle", "motorcar"]):
                continue
            if any(w.get(k) for k in ("during", "using", "vehicle", "recognized")):
                continue
            if rule["access_type"] == "denied":
                access.setdefault(key, []).append([w.get("heading") or "both", rule.get("between") or [0, 1]])
        for rule in r["width_rules"] or []:
            widths.setdefault(key, []).append([rule["value"], rule.get("between") or [0, 1]])
        for p in r["prohibited_transitions"] or []:
            seq = [[s["connector_id"], s["segment_id"]] for s in p["sequence"]]
            bans.setdefault(key, []).append([(p.get("when") or {}).get("heading"), seq, p["final_heading"]])
        del by_id[key]
    assert not by_id, "refresh Overture segments"
    return dict(clips=cuts, denied=access, widths=widths, prohibited=bans)


def extract(pbf, streets):
    wanted = {int(w[1:]) for it in streets for w in [it["osm"], *(k for k, _ in it.get("osmWays", []))] if w.startswith("w")}
    ways, refs, restrictions = {}, defaultdict(list), []
    for w in osm.FileProcessor(pbf, osm.osm.WAY).with_filter(osm.filter.IdFilter(wanted)):
        tags = {t.k: t.v for t in w.tags if t.k in WAY_KEYS or t.k.startswith(("turn:lanes", "parking:"))}
        key = f"w{w.id}"
        ways[key] = tags
        for n in w.nodes:
            refs[n.ref].append(key)
    via = set()
    for r in osm.FileProcessor(pbf, osm.osm.RELATION).with_filter(osm.filter.KeyFilter("restriction")):
        if not any(m.type == "w" and m.ref in wanted for m in r.members):
            continue
        members = [[m.role, f"{m.type}{m.ref}"] for m in r.members]
        via.update(m.ref for m in r.members if m.type == "n" and m.role == "via")
        restrictions.append(dict(id=f"r{r.id}", restriction=r.tags["restriction"], members=members, exceptModes=r.tags.get("except", "")))
    nodes = []
    # Filter in libosmium before crossing into Python, without indexing all Florida locations.
    west, south, east, north = frame.sea_bbox_lonlat()
    for n in osm.FileProcessor(pbf, osm.osm.NODE).with_filter(osm.filter.IdFilter(set(refs) | via)):
        if not (west <= n.location.lon <= east and south <= n.location.lat <= north):
            continue
        if not (n.id in via or n.tags.get("highway") in ("traffic_signals", "stop", "give_way", "crossing")
                or "crossing" in n.tags or "barrier" in n.tags):
            continue
        x, z = frame.lonlat_to_local(n.location.lon, n.location.lat)
        tags = {t.k: t.v for t in n.tags if t.k in NODE_KEYS or t.k.startswith("crossing:")}
        nodes.append(dict(id=f"n{n.id}", x=round(x, 2), z=round(z, 2), ways=sorted(set(refs[n.id])), **tags))
    return dict(ways=ways, nodes=nodes, restrictions=restrictions,
                missing=sorted(f"w{i}" for i in wanted if f"w{i}" not in ways))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pbf", type=Path)
    parser.add_argument("--source", required=True, help="Dated Geofabrik URL (follow the latest redirect)")
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    if args.fetch:
        of.fetch("transportation", "segment", frame.sea_bbox_lonlat())
    streets = json.loads((frame.OUT / "streets.json").read_text())["items"]
    with args.pbf.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    doc = dict(meta=dict(frame="packet-local", source=args.source, sha256=digest,
                         license="© OpenStreetMap contributors, ODbL 1.0 via Geofabrik and Overture Maps",
                         release=of.RELEASE, generator="street_tags.py"),
               **supplement(streets), **extract(args.pbf, streets))
    print({k: len(v) for k, v in doc.items()})
    (frame.OUT / "street-tags.json").write_text(json.dumps(doc, sort_keys=True, ensure_ascii=False, separators=(",", ":")) + "\n")
