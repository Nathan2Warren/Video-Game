"""#1457, 398 NE 5th Street. Refresh only this landmark with python3 tools/miami/py/elser.py.

The main build calls add_parts after handfix. Coordinates here are packet-local, as in
handoff-3/facades/massing-additions-v2.csv. See the register for the survey and photo fit.
"""
import json

from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient

import frame

KEY = "elser-hotel-and-residences"
BUILDING = "dt-w952486637"


def finished_after_survey(lm):
    # The highest 2021 returns fail the normal 20 m clearance check on the unfinished slab.
    return (lm["key"] == KEY and (lm.get("yearBuilt") or 0) > 2021
            and lm.get("publishedHeightType") == "CVU architectural")


def add_parts(items, parts):
    tower = next(b for b in items if b["id"] == BUILDING)
    if tower["landmark"] != KEY or tower["roofSource"] != "published":
        raise ValueError("Verify the Elser footprint and published top before rebuilding its parts")
    if any(p.get("buildingId") == BUILDING and not p["id"].startswith("pt-elser-") for p in parts):
        raise ValueError("New Elser building parts available. Reconcile the 2024 roof plan first.")
    parts[:] = [p for p in parts if p.get("buildingId") != BUILDING]
    site = Polygon([frame.world_to_local(x, z) for x, z in tower["outline"]])

    def add(name, shape, bottom, roof, source="estimate", plan="estimate"):
        ring = orient(shape, sign=-1).exterior.coords[:-1]
        parts.append({
            "id": "pt-elser-" + name, "buildingId": BUILDING, "outlineSource": plan,
            "outline": [list(frame.placed_pair(round(x, 2), round(z, 2))) for x, z in ring],
            "minHeightM": bottom, "roofM": roof, "roofSource": source,
            "roofConfidence": {"published": "published", "usgs-2024": "measured", "estimate": "estimated"}[source],
        })

    # The lowest roof sets the full 16-corner base in blockout.py. The south return
    # ends here, before the adjoining 9.42 m building, whose geometry is untouched.
    west, north, east, south = site.bounds
    split = -402.7
    add("return", site.intersection(box(west, split, east, south)), 0, 6.8)
    deck = site.intersection(box(west, north, east, split))
    add("deck", deck, 6.8, 37.9, "usgs-2024", "usgs-2024-hand")

    # Hand fit to the >160 m surface in USGS LID2024_318451_0901. The angled
    # return on the bay side and the shorter east wing are visible from the park.
    cap = Polygon([(-5778.8, -440.3), (-5778, -408.3), (-5746, -409.3),
                   (-5737.5, -417.6), (-5718, -418.3), (-5724.9, -439.3),
                   (-5728.6, -442.1)]).intersection(site)
    glass = cap.buffer(-1.65, join_style="mitre")
    # Open amenity level. Keep the supporting walls well behind the column line.
    add("core", box(-5773, -436, -5749, -416), 37.9, 44.5)
    for i, (x, z) in enumerate([(-5740, -438), (-5729, -438), (-5725, -427),
                                (-5723, -421.5), (-5736, -421.1), (-5748, -413)]):
        add(f"pier-{i}", box(x - .75, z - .75, x + .75, z + .75), 37.9, 44.5)
    add("lounge", cap.buffer(-.45, join_style="mitre"), 44.5, 57.3)
    add("shaft", glass, 57.3, 169.3, plan="usgs-2024-hand")
    # The pale fascia sits just inside the balcony line and 0.4 m proud of the glass.
    # A larger overhang also masks the shaft in the kit's facade clearance test.
    add("cap", cap.buffer(-1.25, join_style="mitre"), 169.3, tower["roofM"], "published", "usgs-2024-hand")


def refresh():
    """Repeat the Elser steps on the committed tables without private MI0 caches."""
    import build
    import landmarks

    buildings = frame.OUT / "buildings.json"
    names = frame.OUT / "landmarks.json"
    meta = frame.OUT / "meta.json"
    doc = frame.load_placed(buildings)
    rows = json.loads(names.read_text())
    counts = json.loads(meta.read_text())
    tower = next(b for b in doc["items"] if b["id"] == BUILDING)
    row = next(l for l in rows["items"] if l["key"] == KEY)
    if not finished_after_survey(row) or row["buildingId"] != BUILDING:
        raise ValueError("Elser control changed")
    row.update(gameName=landmarks.DECO_NAMES[row["realName"]], gameNamePending=None)
    for totals in (doc["meta"]["counts"], counts["counts"]["heightSources"]):
        totals[tower["roofSource"]] -= 1
        totals["published"] += 1
    tower.update(roofM=row["publishedHeightM"], roofSource="published", roofConfidence="published")
    add_parts(doc["items"], doc["parts"])
    counts["counts"]["parts"] = len(doc["parts"])
    build.write(buildings, frame.unplace(doc, buildings))
    build.write(names, rows, pretty=True)
    build.write(meta, counts, pretty=True)


if __name__ == "__main__":
    refresh()
