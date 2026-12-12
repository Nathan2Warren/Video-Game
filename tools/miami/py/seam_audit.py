"""Compare #1339 survey landings and #1341 crest vertices with the shipped #1338 DEM (#1217).

python3 tools/miami/py/seam_audit.py [--profiles PATH] [--check]
Coordinates in the reports are packet-local metres. No game data is changed.
"""
from __future__ import annotations

import argparse
from collections import Counter
import csv
import hashlib
from io import StringIO
import json
from pathlib import Path

import frame
from waterfront import Dem

INPUT = frame.ROOT / "docs/miami-recreation/handoff-2/crossings/bridge-approaches.csv"
OUT = frame.DOCS / "ground-seams"
END = ("start", "end")
TOLERANCE = 0.3


def compare(dem, approach):
    """Signed difference is ramp minus bare ground. Keep missing coverage distinct from sea level."""
    x, z = approach["outer"]
    height = approach["groundNavd88"]
    ground = dem.at(x, z)
    if approach.get("joinKind") == "continuous-deck":
        height, result = approach["continuationNavd88"], "over water"
    elif height is None:
        result = "no landing height"
    elif ground is None:
        result = "outside packed DEM"
    else:
        delta = height - ground
        return x, z, height, ground, delta, "step" if abs(delta) > TOLERANCE + 1e-9 else "within tolerance"
    return x, z, height, ground, None, result


def ramps(data, dem):
    """Preserve all 92 source ends. One span can be reversed or subdivide a continuous physical deck."""
    structures = data["crossings"]
    if not structures or not all("intervals" in d for d in structures):
        raise ValueError("The #1339 physical profiles are required. See docs/miami/ground-seams/README.md.")
    if data["meta"]["frame"] != "packet-local":
        raise ValueError("Wrong coordinate frame")
    by_id = {}
    originals = {}
    effective = []
    for deck in structures:
        for interval in deck["intervals"]:
            key = interval["id"]
            if key in by_id:
                raise ValueError(f"Duplicate interval {key}")
            by_id[key] = (deck, interval)
        for control in deck["approachControls"]:
            originals[control["control"], control["end"]] = control
        for a in deck["approaches"]:
            effective.append((deck["id"], a["end"], a.get("joinKind", a["rampBasis"]), a["groundSource"],
                              *compare(dem, a)))
    source = []
    with INPUT.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            key, end = row["span_id"], row["end"]
            deck, interval = by_id[key]
            # Use projected stations, not start/end strings, to handle reverse OSM ways.
            station = interval["stations"][END.index(end)]
            distance = min(abs(station), abs(deck["axisSpanM"] - station))
            edge = ("start" if station < deck["axisSpanM"] / 2 else "end") if distance < 1 else None
            original = originals.get((key, end))
            if bool(row["approach_outer_x_m"]) != bool(original):
                raise ValueError(f"Missing or unexpected source control for {key} {end}")
            if original:
                xy = [float(row[f"approach_outer_{k}_m"]) for k in "xz"]
                if original["outer"] != xy:
                    raise ValueError(f"Source point moved for {key} {end}")
            ref = (row["corridor"], key, end, deck["id"], station, edge or "interior")
            # Interior boundaries are not ramps. Record the raw control too if the handoff supplied one.
            planned = next((a for a in deck["approaches"] if a["end"] == edge), None)
            if planned is None and edge:
                raise ValueError(f"Missing effective landing for {key} {end}")
            raw = compare(dem, original) if original else (None,) * 5 + ("no original outer",)
            check = compare(dem, planned) if planned else (None,) * 5 + ("internal deck join",)
            source.append((*ref, *raw, *check))
    if len(source) != 92 or len({(r[1], r[2]) for r in source}) != 92:
        raise ValueError("Expected the 92 unique handoff ends")
    return source, effective


def table(keys, rows):
    out = StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(keys.split())
    for row in rows:
        w.writerow([round(x, 5) if isinstance(x, float) else x for x in row])
    return out.getvalue()


def report(profiles):
    from seam_walls import audit
    raw = profiles.read_bytes()
    dem = Dem()
    source, effective = ramps(json.loads(raw), dem)
    counts, gaps = audit(dem)
    fields = "x z top_navd88 dem_navd88 delta_m result"
    original = " ".join("source_" + c for c in fields.split())
    if len(gaps) != counts["below"] + counts["unchecked"] or counts["passed"] + len(gaps) != counts["vertices"]:
        raise ValueError("Every wall vertex must be counted exactly once")
    yield "approaches.csv", table(f"corridor span_id source_end structure station_m physical_end {original} {fields}", source)
    yield "landings.csv", table(f"structure end basis height_source {fields}", effective)
    yield "walls.csv", table("edge_id vertex x z crest_navd88 dem_navd88 deficit_m basis source result", gaps)
    summary = {
        "frame": "packet-local", "datum": "NAVD88 metres", "profiles_sha256": hashlib.sha256(raw).hexdigest(),
        "source_ends": Counter(r[-1] for r in source), "original_controls": Counter(r[-7] for r in source),
        "effective_landings": Counter(r[-1] for r in effective), "wall_vertices": counts,
        "wall_exceptions": Counter(row[-1] for row in gaps),
    }
    yield "summary.json", json.dumps(summary, sort_keys=True, indent=2) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profiles", type=Path, default=frame.OUT / "crossings.json")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if not args.check:
        OUT.mkdir(parents=True, exist_ok=True)
    for name, content in report(args.profiles):
        target = OUT / name
        if args.check:
            if not target.exists() or target.read_bytes() != content.encode():
                raise SystemExit(f"{target} differs. Inspect the changes and regenerate the audit.")
        else:
            target.write_bytes(content.encode())
        print(name, len(content.splitlines()) - 1 if name.endswith(".csv") else content)
