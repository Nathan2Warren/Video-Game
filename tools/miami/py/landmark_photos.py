"""Links only. Reproduce handoff 5b attribution and apply the later per-subject audits offline."""
from __future__ import annotations

import json
import re
from collections import defaultdict
from urllib.parse import unquote

COMMONS = "https://commons.wikimedia.org/wiki/File:"
LICENCE = re.compile(r"CC0|Public domain|CC BY(?:-SA)? (?:1\.0|2\.0|2\.5|3\.0|4\.0)")
ATTRIBUTION_PIN = "617f71e282fa1a661328e01227fe9a432a1b8db2"
# File-specific extmetadata.Attribution from Commons (checked 2026-12-17).
# All eight match handoff-5b/photos/photo-attribution-v3.csv. The remaining
# v3 rows use that register's file title — author (licence) format.
ATTRIBUTION = {
    "50biscaynefountain.jpg": "Averette at English Wikipedia",
    "Carlyle_hotel_(South_Beach,_Florida)_001.jpg": "Leonard J. DeFrancisci",
    "Infinity_at_Brickell_at_dusk.jpg": "Jedi94 at English Wikipedia",
    "MarinaBlue,_June_2015.jpg": "Jedi94 at English Wikipedia",
    "Marquis_Miami_20090208.jpg": "Averette at English Wikipedia",
    "Santamariabuilding.jpg": "Averette at English Wikipedia",
    "Southeast_Financial_Center,_June_2016.jpg": "Jedi94 at English Wikipedia",
    "Wells_Fargo_Center_Miami,_2017_west.jpg": "Jedi94 at English Wikipedia",
}
VIEWS = (("night", "night"), ("dusk", "dusk"), ("aerial", "aerial"),
         ("skyline", "skyline"), ("street", "street"))


def validate(p):
    if not p["url"].startswith(COMMONS) or not LICENCE.fullmatch(p["licence"]):
        raise ValueError(f"Not an allowed Commons reference: {p['url']} {p['licence']}")
    if not p["artist"].strip() or not p["attribution"].strip():
        raise ValueError(f"Missing artist or credit: {p['url']}")
    if p["licence"] != "Public domain":
        path = ("publicdomain/zero/1.0" if p["licence"] == "CC0" else
                "licenses/" + p["licence"][3:].lower().replace(" ", "/"))
        if (p["licenceUrl"] or "").removesuffix("deed.en").rstrip("/") != "https://creativecommons.org/" + path:
            raise ValueError(f"Missing or conflicting licence URL: {p['url']}")


def stage(item, p, title):
    if not p["year"]:
        return "unknown", "undated"
    if not p["usable"]:
        return "unknown", "subject-audit"
    notes = (p["notes"] or "").lower()
    if "reopen" in notes:
        return "reopening", "notes"
    if p["year"] < (item.get("yearBuilt") or 0):
        return "construction", "before-completion"
    if item.get("status2026") in ("under_construction", "structurally_topped_out"):
        return "construction", "status2026"
    if p["view"] == "construction" or re.search(r"construction|under renovation|topped out", title):
        return "construction", "view" if p["view"] == "construction" else "title"
    # A packet 'night' view can explicitly show dusk.
    if "dusk" in title or "dusk" in notes:
        return "dusk", "title" if "dusk" in title else "notes"
    if p["view"].startswith("night"):
        return "night", "view"
    return "finished", "estimated"


def finish(item, p):
    validate(p)
    title = unquote(p["url"][len(COMMONS):]).replace("_", " ").lower()
    if not p["view"]:
        p["view"] = next((v for word, v in VIEWS if re.search(rf"\b{word}\b", title)), "unlabelled")
        p["viewBasis"] = "estimated-from-title" if p["view"] != "unlabelled" else None
    p["stage"], p["stageBasis"] = stage(item, p, title)
    return p


def packet_photo(item, r, ref, credit):
    key, url = item["key"], r["photo_url"]
    artist, licence = r["artist"], r["licence"]
    code = {"CC0": "CC0-1.0", "Public domain": "PD"}.get(licence, licence.replace(" ", "-"))
    if (ref["author"], ref["license"], ref["quality"]["codexHttp"]) != (artist, code, "200"):
        raise ValueError(f"Check register against packet for {key}: {url}")
    # Excluded subjects have no game credit. Keep the evidence and exclusion together.
    if ref["usable"] and (not credit or key not in credit["landmarks"] or
                          (credit["author"], credit["license"], credit["source"]) != (artist, code, url)):
        raise ValueError(f"Missing or conflicting credit for {key}: {url}")
    file = url[len(COMMONS):]
    title = unquote(file).replace("_", " ").rsplit(".", 1)[0]
    attribution = ATTRIBUTION.get(file)
    return finish(item, {
        "url": url, "licence": licence,
        "licenceUrl": credit["licenseUrl"] if credit else r["licence_url"].replace("http:", "https:") or None,
        "artist": artist, "attribution": attribution or f"{title} — {artist} ({licence})",
        "attributionBasis": "commons" if attribution else "handoff-5b",
        "view": r["view"], "viewBasis": r["view_basis"] or None,
        "year": int(r["year_taken"]) if r["year_taken"] else None,
        "metadataBasis": r["metadata_basis"], "confidence": r["confidence"], "notes": r["notes"] or None,
        "usable": ref["usable"], "flags": ref["quality"]["flags"],
    })


def civic_photos(item, civic):
    """Keep the existing civic selection. No orthos, crops or additions from the gap lane."""
    refs = {p["url"]: p for p in civic["photos"] if p["landmark"] == item["key"] and p["kind"] == "photo"}
    urls = next(x["photos"] for x in civic["landmarks"] if x["key"] == item["key"])
    return [finish(item, {
        "url": p["url"], "licence": "CC0" if p["licence"] == "CC0 1.0" else p["licence"],
        "licenceUrl": p["licenceUrl"].replace("http:", "https:"),
        "artist": p["author"], "attribution": p["attribution"], "attributionBasis": "civic",
        "view": p["view"], "viewBasis": "civic", "year": p["year"],
        "metadataBasis": "civic", "confidence": p["confidence"], "notes": p.get("notes"),
        "usable": p["quality"] == "good" and p.get("use") != "link-only", "flags": p["flags"],
    }) for p in (refs[u] for u in urls)]


def apply(doc, rows, data):
    register = json.loads((data / "photo-register.json").read_text("utf-8"))["landmarks"]
    credits = json.loads((data / "photo-credits.json").read_text("utf-8"))["credits"]
    civic = json.loads((data / "civic.json").read_text("utf-8"))
    by_key = defaultdict(list)
    for r in rows:
        by_key[r["landmark_id"]].append(r)
    for item in doc["items"]:
        key = item["key"]
        if item["facade"]:
            refs = {p["url"]: p for p in register[key]["photos"]}
            item["photos"] = [packet_photo(item, r, ref, credits.get(ref["id"]))
                              for r in by_key[key] for ref in [refs[r["photo_url"]]]]
        elif item.get("origin") == "codex-civic":
            item["photos"] = civic_photos(item, civic)
