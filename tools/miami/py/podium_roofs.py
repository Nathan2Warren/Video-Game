"""The measured roof of every podium part the contamination rule fires on (MI8, #1422 AC2).

The rule (blockout.py podium_roof, tower-record.ts podiumRoofOf): a building part of at most 12 storeys whose roof
(lidar.py's class-6 P90 over the whole part) is over 60 m is a podium whose P90 caught the tower beside or over it. This
tool settles each one with the LiDAR itself: it reads the NOAA 2021 points over the part and looks only at the part's
plan at least CLEAR_M from every taller part of the same building (and INSET_M inside its own edge), where a tower's
roof, wall returns and overhang cannot reach. What it records per part:

    roofM       the class-6 (building) P50 there over the building's ground: the podium's own roof, what the blockout
                builds the part to
    p10M, p90M  the spread (a stepped podium has more than one level; one prism can only stand to one of them)
    over60      the share of those points over 60 m: 0 means no tower stands on the measured plan, so the part is a
                podium and its whole-part P90 was the tower's
    partOver60  the same share over the whole part (INSET_M inside its edge), tower and all: why its P90 was the
                tower's (over 0.1: more than a tenth of the part's roof points are the tower's, so the P90 is)
    storeysM    the rule's first answer (storeys x meta.levelM), kept for comparison and as the fallback for a part
                with too little clear plan to measure

Only NOAA OCM dataset 10338 (CC0) and the OSM outlines already in buildings.json are read. The windows are COPC range
requests (a few seconds a part), not whole tiles.

    python3 podium_roofs.py derive     # writes py/podium-roofs.json (committed: the reproducible record)

then blockout.py, `pnpm --filter @game/miami towers` and `pnpm miami:hash`.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

PODIUM_ROOFS_FILE = Path(__file__).resolve().parent / "podium-roofs.json"
BUILDINGS = Path(__file__).resolve().parents[3] / "assets" / "miami" / "buildings.json"
CONTAMINATED_LEVELS = 12
CONTAMINATED_ROOF_M = 60.0
CLEAR_M = 5.0        # measured this far from every taller part of the building
INSET_M = 2.0        # and this far inside the part's own edge (lidar.py ROOF_INSET)
MIN_POINTS = 200     # fewer class-6 points on the clear plan: not measured, the storeys stand
PAD_M = 4.0


def fires(part) -> bool:
    levels = part.get("levels")
    return levels is not None and levels <= CONTAMINATED_LEVELS and (part.get("roofM") or 0) > CONTAMINATED_ROOF_M


def window(poly):
    """Every LiDAR point over the polygon's box: x, z (packet-local), height (NAVD88), class."""
    import laspy
    import numpy as np

    import frame
    import lidar

    base, _ = lidar.lidar_tile_index()
    x0, z0, x1, z1 = poly.bounds
    xs, zs, ys, cs = [], [], [], []
    for name in lidar.lidar_tiles_for_box(x0 - PAD_M, z0 - PAD_M, x1 + PAD_M, z1 + PAD_M):
        corners = [frame.local_to_utm(x, z) for x in (x0 - PAD_M, x1 + PAD_M) for z in (z0 - PAD_M, z1 + PAD_M)]
        es, ns = [c[0] for c in corners], [c[1] for c in corners]
        reader = laspy.CopcReader.open(f"{base}{name}.copc.laz")
        pts = reader.query(bounds=laspy.copc.Bounds(mins=np.array([min(es), min(ns)]), maxs=np.array([max(es), max(ns)])))
        x, z = frame.utm_to_local(np.asarray(pts.x), np.asarray(pts.y))
        xs.append(x); zs.append(z); ys.append(np.asarray(pts.z)); cs.append(np.asarray(pts.classification))
    return np.concatenate(xs), np.concatenate(zs), np.concatenate(ys), np.concatenate(cs)


def derive() -> int:
    # The measuring needs numpy, shapely and laspy; reading the record (blockout.py) needs none of them.
    import numpy as np
    import shapely
    from shapely import affinity
    from shapely.geometry import Polygon
    from shapely.ops import unary_union

    import frame

    data = json.loads(BUILDINGS.read_text())
    if frame.frame_of(data) != "packet-local":
        raise SystemExit("buildings.json is not packet-local")
    level_m = float(data["meta"]["levelM"])
    shift = tuple(json.loads((Path(__file__).resolve().parent / "handfix.json").read_text())["meta"]["lidarShift"])
    items = {b["id"]: b for b in data["items"]}
    by_building = {}
    for p in data["parts"]:
        by_building.setdefault(p.get("buildingId"), []).append(p)
    out = {}
    for p in sorted((p for p in data["parts"] if fires(p)), key=lambda p: p["id"]):
        b = items[p["buildingId"]]
        ground = float(b["groundNavd88"])
        poly = Polygon(p["outline"], p.get("holes") or []).buffer(0)
        taller = [Polygon(q["outline"]).buffer(0) for q in by_building[p["buildingId"]] if q["id"] != p["id"] and not fires(q) and (q.get("roofM") or 0) > CONTAMINATED_ROOF_M]
        tall = unary_union(taller) if taller else None
        clear = poly.buffer(-INSET_M)
        if tall is not None:
            clear = clear.difference(tall.buffer(CLEAR_M))
        # The LiDAR sits lidarShift east and south of the OSM outlines (meta.json): sample where the roof really is.
        moved = affinity.translate(clear, shift[0], shift[1])
        x, z, y, c = window(affinity.translate(poly, shift[0], shift[1]))
        sel = (c == 6) & shapely.contains_xy(moved, x, z) if not moved.is_empty else np.zeros(x.size, bool)
        h = y[sel] - ground
        whole = y[(c == 6) & shapely.contains_xy(affinity.translate(poly.buffer(-INSET_M), shift[0], shift[1]), x, z)] - ground
        rec = {
            "buildingId": p["buildingId"],
            "name": b.get("name"),
            "levels": p["levels"],
            "storeysM": round(p["levels"] * level_m, 2),
            "partRoofM": p["roofM"],
            "partAreaM2": round(poly.area, 1),
            "tallerParts": sorted(q["id"] for q in by_building[p["buildingId"]] if q["id"] != p["id"] and not fires(q) and (q.get("roofM") or 0) > CONTAMINATED_ROOF_M),
            "overlapM2": round(poly.intersection(tall).area, 1) if tall is not None else 0.0,
            "clearAreaM2": round(clear.area, 1),
            "points": int(h.size),
            "partOver60": round(float(np.mean(whole > CONTAMINATED_ROOF_M)), 4) if whole.size else None,
        }
        if h.size >= MIN_POINTS:
            p10, p50, p90 = (float(v) for v in np.percentile(h, [10, 50, 90]))
            rec.update({"roofM": round(p50, 2), "p10M": round(p10, 2), "p90M": round(p90, 2), "over60": round(float(np.mean(h > CONTAMINATED_ROOF_M)), 4)})
        out[p["id"]] = rec
        print(f"{p['id']} ({b.get('name') or p['buildingId']}): {p['levels']} storeys = {rec['storeysM']} m, part P90 {p['roofM']} m; "
              f"clear plan {rec['clearAreaM2']} m2, {h.size} points: " + (f"P50 {rec['roofM']} m (P10 {rec['p10M']}, P90 {rec['p90M']}), {100 * rec['over60']:.1f}% over 60 m" if "roofM" in rec else "too few to measure"))
    doc = {
        "meta": {
            "frame": "none (heights only)",
            "source": "NOAA OCM dataset 10338, 2021 Miami-Dade ITD Lidar (CC0), class 6; OSM part outlines from assets/miami/buildings.json",
            "rule": f"parts of at most {CONTAMINATED_LEVELS} storeys with a roof over {CONTAMINATED_ROOF_M:g} m",
            "method": f"class-6 P50 over the building's ground, on the part's plan {INSET_M:g} m inside its edge and {CLEAR_M:g} m clear of every taller part of the building; outlines moved by lidarShift {list(shift)}",
            "levelM": level_m,
            "tool": "tools/miami/py/podium_roofs.py derive",
        },
        "parts": out,
    }
    PODIUM_ROOFS_FILE.write_text(json.dumps(doc, indent=1) + "\n")
    print(f"{len(out)} parts -> {PODIUM_ROOFS_FILE}")
    return 0


def load_podium_roofs() -> dict:
    """Part id -> measured podium roof (m over the building's ground), for the parts that have one."""
    if not PODIUM_ROOFS_FILE.exists():
        return {}
    return {k: v["roofM"] for k, v in json.loads(PODIUM_ROOFS_FILE.read_text())["parts"].items() if "roofM" in v}


if __name__ == "__main__":
    if sys.argv[1:] != ["derive"]:
        raise SystemExit(__doc__)
    sys.exit(derive())
