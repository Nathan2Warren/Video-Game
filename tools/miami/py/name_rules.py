"""Adds `nameRule` to every row of assets/miami/landmarks.json (#1515, spec section 8 Names, SPEC-8-38).

    python3 tools/miami/py/name_rules.py            # patch landmarks.json in place (idempotent)
    python3 tools/miami/py/name_rules.py --check    # exit 1 if a row's rule is missing or stale

`brand`  a hotel, club, restaurant, shop or named (developer- or company-branded) tower: the game shows its parody
         `gameName`, never the real one. Every named tower counts until the owner says otherwise.
`public` a public building or place (or one whose real name the data keeps on purpose, `realNameKept`): real name.
`plain`  a tower named only by its address ("830 Brickell"): the owner decides at review.

Run after every step that writes landmark rows (landmarks.py, codex_civic.py, codex_sb_landmarks.py, nightlife.py):
their merges rebuild rows and drop the field. tools/miami/src/place-list.test.ts fails while a row has no rule.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

LANDMARKS_FILE = Path(__file__).resolve().parents[3] / "assets" / "miami" / "landmarks.json"
PUBLIC_KINDS = {"public", "street", "lifeguard-station"}


def name_rule(row: dict) -> str:
    if row.get("realNameKept"):
        return "public"
    if row.get("kind") in PUBLIC_KINDS and row.get("gameName") == row.get("realName"):
        return "public"
    if row.get("kind") == "tower" and str(row.get("realName", "")).lstrip()[:1].isdigit():
        return "plain"
    return "brand"


def main() -> int:
    check = "--check" in sys.argv[1:]
    doc = json.loads(LANDMARKS_FILE.read_text("utf-8"))
    stale = [r["key"] for r in doc["items"] if r.get("nameRule") != name_rule(r)]
    if check:
        if stale:
            print("nameRule missing or stale:", ", ".join(stale))
        return 1 if stale else 0
    if not stale:
        return 0
    # Keep each row's key order and put the rule beside the names.
    items = []
    for r in doc["items"]:
        out: dict = {}
        for k, v in r.items():
            if k == "nameRule":
                continue
            out[k] = v
            if k == "gameNamePending":
                out["nameRule"] = name_rule(r)
        out.setdefault("nameRule", name_rule(r))
        items.append(out)
    doc["items"] = items
    LANDMARKS_FILE.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", "utf-8")
    print(f"nameRule set on {len(stale)} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
