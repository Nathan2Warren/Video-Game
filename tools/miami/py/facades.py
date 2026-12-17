"""Join the pinned handoff-2 facade register to the existing landmarks (#1332).

    python3 tools/miami/py/facades.py [--check]

No network or MI0 caches needed. build.py also runs the join after matching footprints.
The photo register supplies later subject audits. The v3 CSV pair defines the packet scope.
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from pathlib import Path

import landmark_photos
from landmarks import apply_footprints

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / "assets/miami"
LANDMARKS = DATA / "landmarks.json"
REGISTER = ROOT / "docs/miami/approximations.md"
HANDOFF = ROOT / "docs/miami-recreation/handoff-2/facades"
FACADES = HANDOFF / "landmark-facades-v3.csv"
PHOTOS = HANDOFF / "landmark-photos-v3.csv"
PIN = "def08960cf98597108df51dc5e6b8f9cfb865a74"
START, END = "<!-- facades-1332 -->", "<!-- /facades-1332 -->"
HEIGHTS = {
    ("roof_above_ground", "measured"): "measuredRoofM",
    ("published_architectural_top", "published"): "publishedHeightM",
    ("planned_architectural_top", "published"): "plannedHeightM",
}
APPEARANCE = {"existing_completed": "existing", "future_complete": "future-complete",
              "cranes_unfinished_floors": "construction", "omit_proposed": "omit"}


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def sources(*cells):
    # Commons files belong to the separate photo register. A category is never evidence.
    return list(dict.fromkeys(s.strip() for cell in cells for s in cell.split("|")
                              if s.strip().startswith("https://") and "commons.wikimedia.org" not in s))


def parse(r):
    def number(field, kind=float):
        return kind(r[field]) if r[field] else None

    colours = r["main_colours_hex"].split() or None
    placeholder = any("/wiki/Category:" in r[k] for k in ("identity_source_url", "visual_source_url"))
    return {
        "floors": number("floors", int), "floorsBasis": r["floors_basis"] or None,
        "floorsSource": sources(r["floors_source_url"]) or None,
        "floorToFloorM": number("floor_to_floor_m"), "floorToFloorBasis": r["floor_to_floor_basis"] or None,
        "podiumHeightM": number("podium_height_m"), "podiumBasis": r["podium_height_basis"] or None,
        "setbacks": r["setbacks"] or None, "windowPattern": r["window_pattern"] or None,
        "glassTint": r["glass_tint"] or None, "coloursHex": colours,
        "coloursBasis": "illustrative" if colours else None,
        "signatureFeatures": r["signature_features"].split(" | ") if r["signature_features"] else None,
        "visualBasis": "placeholder" if placeholder else r["visual_basis"] or None,
        "groundFloorUse": r["ground_floor_use"] or None, "groundFloorBasis": r["ground_floor_basis"] or None,
        "roofReferenceM": number("roof_reference_m"), "roofReferenceType": r["roof_reference_type"] or None,
        "roofReferenceBasis": r["roof_reference_basis"] or None,
        "roofReferenceSource": sources(r["roof_reference_source_url"]) or None,
        "identityBasis": r["identity_basis"], "confidence": r["confidence"], "notes": r["notes"] or None,
        "sources": sources(*(v for k, v in r.items() if k.endswith("_source_url"))) or None,
    }


def apply(doc, buildings=None):
    """Patch just the facade fields. A newer observation or an existing art decision wins."""
    records = rows(FACADES)
    by_key = {r["landmark_id"]: r for r in records}
    keys = {item["key"] for item in doc["items"]}
    if len(records) != len(by_key) or len(keys) != len(doc["items"]):
        raise ValueError("Duplicate facade or landmark key")
    if missing := by_key.keys() - keys:
        raise ValueError(f"Unmatched facade keys: {sorted(missing)}")
    photo_rows = rows(PHOTOS)
    photos = Counter(p["landmark_id"] for p in photo_rows)
    expected = {k: int(r["photo_count"]) for k, r in by_key.items()}
    if photos.keys() - expected.keys() or any(photos[k] != n for k, n in expected.items()):
        raise ValueError("The handoff-2 photo ids or counts disagree with the facade register")

    doc["meta"]["sources"]["facades"] = f"{FACADES.relative_to(ROOT)} @ {PIN}"
    for item in doc["items"]:
        r = by_key.get(item["key"])
        item["facade"] = parse(r) if r else None
        item["appearanceProposal"] = (r["game_appearance_proposal"] or None) if r else None
        if not r:
            continue
        # Early packet rows used generic lobby categories as identity links.
        item["sources"] = [u for u in item["sources"] if "/wiki/Category:" not in u]
        if r["observed_2026_status"] and not item["status2026"]:
            item.update(status2026=r["observed_2026_status"], statusEvidenceDate="2026-12-10",
                        statusSources=sources(r["status_source_url"]))
        f = item["facade"]
        if f["roofReferenceM"] is not None:
            field = HEIGHTS[f["roofReferenceType"], f["roofReferenceBasis"]]
            if item[field] is None:
                item[field] = f["roofReferenceM"]
                if field == "measuredRoofM":
                    item["measuredRoofYear"] = 2021
                    item["roofSource"] = "lidar-2021 (handoff-2)"

    doc["meta"]["sources"]["photos"] = (
        f"{PHOTOS.relative_to(ROOT)} @ {PIN}. Credits from handoff-5b/photos/photo-attribution-v3.csv "
        f"@ {landmark_photos.ATTRIBUTION_PIN} and civic.json. Subject flags from photo-register.json.")
    landmark_photos.apply(doc, photo_rows, DATA)
    apply_footprints(doc["items"], buildings if buildings is not None else load_buildings())


def load_buildings():
    return {b["id"]: b for b in json.loads((DATA / "buildings.json").read_text("utf-8"))["items"]}


# Review a new unmatched high roof before it enters the register. These are
# explanations of current OSM features, not proposed new landmark records.
TALL = {
    "bk-w300486578": "Brickell World Plaza. Named in OSM, outside the 118 facade keys. Retain the measured massing.",
    "bk-w300486581": "Podium next to Brickell World Plaza. Its towerIds names bk-w300486578, not a second tower.",
    "bk-w1552890381": "Citadel HQ. OSM estimate only. [Construction resumed in October 2026]"
                      "(https://www.bisnow.com/news/national/construction-development/"
                      "after-rig-collapse-citadel-hq-project-resumes-with-safety-protocol-update). "
                      "No measured finished roof. Appearance unresolved, keep the existing massing.",
    "ot-w468023505": "Quantum on the Bay. Outer district, outside the facade register. Retain both LiDAR levels.",
    "ot-w927927331": "Aria on the Bay. Outer district, outside the facade register. Retain the measured massing.",
    "dt-w468023529": "Unnamed in the footprint data. Identity unresolved. Retain the measured massing.",
}


def tall_footprints(items, buildings):
    primary = {row.get("buildingId") for row in items}
    podiums = {pid: row for row in items for pid in row.get("podiumIds", [])}
    lines = ["#### Footprints at or above 150 m without a primary landmark", "",
             "Checked both roofM and roofTopM in buildings.json. The measured heights are NOAA 2021 LiDAR. "
             "OSM heights are estimates. Each link identifies the footprint.", "",
             "| Footprint | Roof (m) | Top (m) | Source | Explanation |", "| --- | ---: | ---: | --- | --- |"]
    for bid, b in sorted(buildings.items()):
        if bid in primary or max(b["roofM"], b.get("roofTopM") or 0) < 150:
            continue
        note = TALL.get(bid)
        if bid in podiums:
            row = podiums[bid]
            note = f"Podium of {row['key']}. The landmark now points to the shaft {row['buildingId']}."
        if not note:
            raise ValueError(f"Unexplained tall footprint: {bid}")
        kind = {"w": "way", "r": "relation"}[b["osm"][0]]
        url = f"https://www.openstreetmap.org/{kind}/{b['osm'][1:]}"
        lines.append(f"| [{bid}]({url}) | {b['roofM']} | {b.get('roofTopM', '')} | {b['roofSource']} | {note} |")
    return [*lines, ""]


def photo_coverage(items):
    def keys(rows):
        return ", ".join(f"`{row['key']}`" for row in rows) or "None"

    legacy = {r["name"]: r["photo_urls"].split("|") for r in rows(HANDOFF.parents[1] / "data/landmarks-southbeach.csv")}
    dropped = [f"- {i['key']} — {url}" for i in items for url in legacy.get(i["realName"], [])
               if url and url not in {p["url"] for p in i["photos"]}]
    # Omitted projects other than North Squared are still part of the research list.
    missing = [i for i in items if not i["photos"] and i["key"] != "brickell-city-centre-north-squared"]
    lines = ["#### Landmark photo evidence", "",
             "This is the original v3 inventory. [Current photo coverage](photo-coverage.md) tracks later "
             "candidates separately for #1345. North Squared needs no photo. The civic selection uses civic.json "
             "and excludes ortho tiles. The 5b credits and the later subject audits supersede the earlier "
             "assumptions. Night looks come from appearance.json (7b).", "",
             "All 159 packet links matched the 5b attribution register and the Commons file licences on "
             "2026-12-17. Eight files specify explicit attribution. Author labels that say assumed remain "
             "unresolved. Finished is an estimate from the capture year and available evidence. A view label "
             "alone does not establish daylight or completion. The three missing v3 years stay unknown "
             "here, including Delano and Marlin where the later register supplies candidate years.", "",
             "First-packet South Beach links dropped for lack of a matching v3 row", "", *(dropped or ["None."]), "",
             f"**No v3 photo ({len(missing)})** {keys(missing)}", ""]
    for view in ("front", "night"):
        absent = [i for i in items if not any(p["view"] == view and p["viewBasis"] in ("published", "estimated")
                                              for p in i["photos"])]
        lines += [f"**No packet {view} label ({len(absent)})** {keys(absent)}", ""]
    lines += ["Title estimates and rejected subjects are listed below. A rejected row is retained only for audit. "
              "Comparison views must also check each row’s flags for context, lighting and historical limitations.",
              "", "| Landmark | File | Review |", "| --- | --- | --- |"]
    for item in items:
        for p in item["photos"]:
            if not p["usable"] or p["viewBasis"] == "estimated-from-title":
                reason = "excluded: " + ", ".join(p["flags"]) if not p["usable"] else p["view"] + " estimated from title"
                lines.append(f"| {item['key']} | {p['url'].split('File:')[1]} | {reason} |")
    return [*lines, ""]


def register(doc, buildings, old):
    items = sorted((x for x in doc["items"] if x["facade"]), key=lambda x: x["key"])
    lines = [START, "### Landmark facades (#1332)", "",
             "Generated by `tools/miami/py/facades.py` from the two handoff-2 v3 registers. "
             "Floor counts marked as estimates and gross floor pitches are planning values. "
             "Podium heights are tentative. Swatches are illustrative. A blank is a gap.", "",
             "A placeholder flags a Commons category in the identity or visual evidence. "
             "The join excludes Commons links from dimension sources. See `photo-register.json` and "
             "`photo-credits.json` for the current photo evidence.", "",
             "| Landmark | Estimated floors | Gross pitch (m) | Estimated podium (m) | Swatches | Placeholder |",
             "| --- | ---: | ---: | ---: | --- | --- |"]
    conflicts, differences, choices = [], [], []
    for item in items:
        key, f = item["key"], item["facade"]
        floors = f["floors"] if f["floorsBasis"] == "estimated" else None
        cells = [floors, f["floorToFloorM"], f["podiumHeightM"], " ".join(f["coloursHex"] or []),
                 "yes" if f["visualBasis"] == "placeholder" else ""]
        if any(cells):
            lines.append(f"| {key} | " + " | ".join(f"{v:g}" if isinstance(v, float) else str(v or "") for v in cells) + " |")
        ref = f["roofReferenceM"]
        if ref is not None:
            field = HEIGHTS[f["roofReferenceType"], f["roofReferenceBasis"]]
            if abs(item[field] - ref) > .5:
                conflicts.append(f"| {key} | {field} | {item[field]} | {ref} |")

        b = buildings.get(item.get("buildingId"))
        proposal = item["appearanceProposal"]
        if proposal:
            proposed = APPEARANCE.get(proposal)
            if proposal == "undecided":
                proposed = "existing" if b and b["roofSource"] == "lidar-2021" else "omit"
            if proposal == "undecided" or proposed != item["appearance"]:
                choices.append(f"| {key} | {proposal} | {proposed} | {item['appearance']} |")

    for item in sorted(doc["items"], key=lambda x: x["key"]):
        b = buildings.get(item.get("buildingId"))
        if not b:
            continue
        after = ((item.get("yearBuilt") or 0) > 2021 or b["roofSource"] in ("published", "planned")
                 or item["status2026"] in ("under_construction", "structurally_topped_out"))
        measured = item.get("measuredRoofM")
        top = item.get("publishedHeightM") or item.get("plannedHeightM")
        use_top = top is not None and (after or measured is None)
        chosen = top if use_top else measured
        if chosen is not None and abs(chosen - b["roofM"]) > .5:
            why = ("post-2021 top" if after else "no measured roof") if use_top else "landmark LiDAR roof"
            if item["appearance"] == "omit":
                why += ", omitted project on earlier footprint"
            differences.append(f"| {item['key']} | {b['id']} | {b['roofM']} | {chosen} | {why} |")

    lines += ["", "#### Facade height conflicts", ""]
    lines += (["| Landmark | Field | Retained (m) | Packet (m) |", "| --- | --- | ---: | ---: |", *conflicts]
              if conflicts else ["No existing height differs from its corresponding packet field by more than 0.5 m."])
    lines += ["", "#### Facade controls and building roofs", "",
              "Landmarks whose selected height differs from the footprint roof by more "
              "than 0.5 m. A roof sample may fall on a tower within a larger footprint. Architectural tops stay separate.", "",
              "| Landmark | Footprint | Footprint roof (m) | Control (m) | Reason |",
              "| --- | --- | ---: | ---: | --- |", *differences, "",
              "#### Appearance proposals for review", "",
              "The table retains the existing art choices. For undecided proposals the default depends on whether "
              "the footprint has a 2021 LiDAR roof. That roof may belong to an earlier building.", "",
              "| Landmark | Proposal | Default | Retained |", "| --- | --- | --- | --- |", *choices, "",
              *tall_footprints(doc["items"], buildings), *photo_coverage(items), END]
    section = "\n".join(lines)
    if START in old:
        return old[:old.index(START)] + section + old[old.index(END) + len(END):]
    # Keep this in the phase notes, which build.py preserves between full rebuilds.
    anchor = "<!-- nightlife:begin"
    at = old.index(anchor) if anchor in old else len(old)
    return old[:at] + section + "\n\n" + old[at:]


def main(check):
    doc = json.loads(LANDMARKS.read_text("utf-8"))
    buildings = load_buildings()
    apply(doc, buildings)
    report = register(doc, buildings, REGISTER.read_text("utf-8"))
    result = json.dumps(doc, indent=1, ensure_ascii=False) + "\n"
    for path, content in [(LANDMARKS, result), (REGISTER, report)]:
        if path.read_text("utf-8") != content:
            if check:
                raise SystemExit(f"{path.name} is stale. Run python3 tools/miami/py/facades.py")
            path.write_text(content, encoding="utf-8")
    joined = [x["facade"] for x in doc["items"] if x["facade"]]
    print(f"{len(joined)} facades on {len(doc['items'])} landmarks, {len(result.encode())} bytes")
    print("Null cells", {k: sum(f[k] is None for f in joined) for k in joined[0]})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="report stale output without writing")
    main(parser.parse_args().check)
