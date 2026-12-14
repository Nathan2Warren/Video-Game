"""Re-reads the bridge survey's ground controls from the shipped ground (#1338) after `ground.py` changes it.

crossings.json (#1339, written by crossings.py through bridge_profiles.py) records, at each approach's outer end, the
ground height it lands on: `groundNavd88` / `demNavd88` with `groundSource: "ground.bin"` where that came from the
shipped ground (profile_ground.ground_sample, the game's own sampling). Rebuilding the whole survey needs the network
(NBI, NOAA tiles), so this refreshes only those values in place, every other field untouched, and the tables test
(`tools/assets/src/miami/tables.test.ts`) checks they match the game's ground.

    cd tools/miami/py && python3 ground.py && python3 ground_controls.py      # --check: fail if stale
"""
from __future__ import annotations

import json
import sys

import frame
from profile_ground import ground_sample

PATH = frame.OUT / "crossings.json"
KEYS = ("approachControls", "approaches")


def refresh(doc: dict) -> int:
    changed = 0
    for c in doc["crossings"]:
        for key in KEYS:
            for r in c.get(key) or []:
                if r.get("groundSource") != "ground.bin":
                    continue
                height, source = ground_sample(*r["outer"])
                if source != "ground.bin":
                    raise ValueError(f"{c['id']} {key}: {r['outer']} is no longer on the shipped ground")
                if r.get("demNavd88") != height or r.get("groundNavd88") != height:
                    changed += 1
                r["demNavd88"] = height
                r["groundNavd88"] = height
    return changed


def main() -> None:
    text = PATH.read_text("utf-8")
    doc = json.loads(text)
    changed = refresh(doc)
    out = json.dumps(doc, separators=(",", ":")) + "\n"
    if "--check" in sys.argv:
        print("crossings ground controls: up to date" if out == text else "crossings ground controls: STALE, run python3 ground_controls.py")
        sys.exit(0 if out == text else 1)
    PATH.write_text(out, "utf-8")
    print(f"{changed} ground controls re-read from the shipped ground")


if __name__ == "__main__":
    main()
