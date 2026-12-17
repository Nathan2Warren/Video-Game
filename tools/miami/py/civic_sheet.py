"""Local G4 civic site sheets. No street photographs or aerial tiles go in the repo.

    python3 tools/miami/py/civic_sheet.py /tmp/miami-island/data/g4-civic

Reads windows from the three NOAA 2023 GeoTIFFs in civic.json. Pass --tiles DIR for local copies.
"""
import argparse
import csv
import json
import re
from contextlib import ExitStack
from html import escape
from pathlib import Path

import frame

NOAA = "https://coastalimagery.blob.core.windows.net/digitalcoast/MiamiFL_RGBN_2023_9996/"
HEAD = """<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Miami · Civic sites</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1140px;background:#f2f2ec;color:#163235;padding:20px;
font:16px/1.45 system-ui,sans-serif}a{color:#006064;text-underline-offset:3px}
h1,h2{font:normal clamp(30px,4vw,48px)/1.07 Georgia;margin:.3em 0}h2{font-size:30px}
nav{display:flex;flex-wrap:wrap;gap:6px 18px;margin:20px 0}p{margin:10px 0}
article{display:grid;grid-template-columns:1fr 1fr;gap:20px;background:white;margin:20px 0;
padding:20px;border-top:4px solid #127578;break-inside:avoid;overflow-wrap:anywhere}
svg{display:block;width:100%;height:auto;background:#133}polygon{stroke:#ffdf50;stroke-width:2;
vector-effect:non-scaling-stroke;fill:transparent}polygon:hover{fill:#ffdf5044}
.context{stroke:#97f4ff;stroke-dasharray:6 5}figure{margin:0}small,figcaption{font-size:13px;color:#416162}
ol,ul{padding-left:20px;margin:8px 0}li{margin:5px 0}strong{color:#94421d}
.palette{display:flex;gap:10px;flex-wrap:wrap}i{display:block;height:25px;border:1px solid #0002}
@media(max-width:780px){article{grid-template-columns:1fr;padding:12px}body{padding:10px}}
@media print{nav{display:none}article{break-before:page}*{print-color-adjust:exact}}
</style>
<header id="top"><small>MIAMI · G4 / 1346</small><h1>Civic sites</h1>
<p>North up · <a href="https://www.fisheries.noaa.gov/inport/item/71599">NOAA NGS, 21 October 2023</a> (CC0) ·
<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> via Overture (ODbL).
Yellow outlines show mapped features. Dashed blue shows context. Aerial roof displacement can differ from the ground outline.</p>
<p>Heights are in metres above local grade. Colours are illustrative. Links are for reference only.
View labels and review flags come from the civic register. <a href="https://goytheftauto.live/?at=miami">Miami in game</a></p></header>"""


def window(key, footprints, orthos):
    if key in orthos:
        row = orthos[key]
        return row["crop"], [u for u in (row["url"], row["adjacentTile"]) if u]
    # 4a only identified the Post Office footprint. Apply the same 12 m margin within the Police HQ tile.
    if key != "miami-beach-post-office":
        raise ValueError(f"No aerial reference for {key}")
    x, z = zip(*footprints[0]["outline"])
    return [[min(x)-12, min(z)-12], [max(x)+12, max(z)+12]], [orthos["miami-beach-police-hq"]["url"]]


def map_svg(key, footprints, orthos, tiles, dest):
    from rasterio.merge import merge
    from rasterio import open as raster_open

    ((x0, z0), (x1, z1)), urls = window(key, footprints, orthos)
    bounds = (*frame.local_to_utm(x0, z1), *frame.local_to_utm(x1, z0))
    rgb, geo = merge([tiles[u] for u in urls], bounds=bounds, indexes=[1, 2, 3], target_aligned_pixels=True)
    _, h, w = rgb.shape
    if not rgb.any() or not rgb[:, 0].any() or not rgb[:, -1].any():
        raise ValueError(f"Incomplete NOAA coverage for {key}")
    with raster_open(dest / f"{key}.png", "w", driver="PNG", count=3, width=w, height=h,
                     transform=geo, dtype=rgb.dtype) as output:
        output.write(rgb)
    yield f'<svg viewBox="0 0 {w} {h}" aria-label="{key} footprint overlay" role="img">'
    yield f'<image width="{w}" height="{h}" href="{key}.png"/>'
    for fp in footprints:
        points = [~geo * frame.local_to_utm(x, z) for x, z in fp["outline"]]
        css = "context" if fp["contextOnly"] else "site"
        if css == "site" and not all(0 <= x <= w and 0 <= y <= h for x, y in points):
            raise ValueError(f"Crop misses {fp['osm']}")
        coords = " ".join(f"{x:.2f},{y:.2f}" for x, y in points)
        yield f'<polygon class="{css}" points="{coords}"><title>{escape(fp["role"])}</title></polygon>'
    yield '</svg>'


def selected(p):
    """AC4 selection from the reference archive. Keep the two 7a panoramas on the sheets only."""
    return (p["kind"] == "photo" and p.get("scope") == "site" and p["quality"] != "not-a-photo"
            and p["url"].startswith(("https://commons.wikimedia.org/wiki/File:", "https://www.flickr.com/photos/"))
            and p["view"] != "construction" and "predates-current-design" not in p["flags"]
            and not (p["landmark"] == "miami-beach-botanical-garden" and p["year"] < 2011)
            and not (p["landmark"] == "1111-lincoln-road" and p["view"] == "detail")
            and not (p["view"] == "night" and "distant" in p["flags"]))


def write_selection(dest, photos, rows):
    """Export the combined handoff and AC4 references with the original 14 columns from #1345."""
    path = dest / "photos/landmark-photos-additions.csv"
    path.parent.mkdir(exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["landmark_id", "name", "address", "photo_url", "licence", "view", "year_taken", "artist",
                         "licence_url", "metadata_basis", "view_basis", "source_url", "confidence", "notes"])
        for row in sorted(rows, key=lambda r: r["key"]):
            refs = [p for p in photos if p["landmark"] == row["key"] and selected(p)]
            if not 3 <= len(refs) <= 5 or len({p["url"] for p in refs}) != len(refs):
                raise ValueError(f'Check photo selection for {row["key"]}')
            for p in refs:
                view = "night" if p["view"] == "night-bayside-stair" else p["view"]
                notes = [p["attribution"], p.get("notes"), p.get("use"), p.get("people"), *p["flags"]]
                if p["quality"] != "good":
                    notes.append("review")
                writer.writerow([p["landmark"], row["realName"], row["realAddress"], p["url"], p["licence"],
                                 view, p["year"], p["author"], p["licenceUrl"], p["metadataBasis"], p["viewBasis"],
                                 p["url"], p["confidence"], " · ".join(n for n in notes if n)])


def card(row, f, fps, photos, svg):
    key = row["key"]
    yield f'<article id="{key}"><figure>{svg}<figcaption>OSM outlines over NOAA imagery · north ↑</figcaption><ul>'
    for fp in fps:
        roof = f' · {fp["roofM"]} m' if "roofM" in fp else ""
        yield f'<li><code>{fp.get("buildingId", fp["osm"])}</code>{roof} · {escape(fp["role"])}</li>'
    yield '</ul></figure><div>'
    yield f'<small>{escape(row["realAddress"])} · {escape(row["district"])}</small>'
    yield f'<h2>{escape(row["gameName"])}</h2>'
    if row["realName"] != row["gameName"]:
        yield f'<p>{escape(row["realName"])}</p>'
    yield f'<p>{escape(f["signatureFeatures"])}</p><div class="palette">'
    for hex_code in f["colours"]:
        if not re.fullmatch("#[A-Fa-f0-9]{6}", hex_code):
            raise ValueError(hex_code)
        yield f'<code><i style="background:{hex_code}"></i>{hex_code}</code>'
    yield '</div>'
    street = key == "palace"
    for label, field in (("Street frontage" if street else "Base", "podium"), ("Floor intervals", "floorToFloor")):
        value = f.get(field)
        if value and value["basis"] != "not_applicable":
            length = str(value["m"]) if "m" in value else ""
            if not length and "minM" in value and "maxM" in value:
                length = f'{value["minM"]}–{value["maxM"]}'
            if "uncertaintyM" in value:
                length += f' ± {value["uncertaintyM"]}'
            if length:
                label += f" · {length} m"
            yield f'<p><b>{label} · {escape(value["basis"])}</b><br>{escape(value.get("notes", ""))}</p>'
    if f.get("roofReference"):
        ref = f["roofReference"]
        label = "Combined roof P90" if ref["type"] == "lidar_combined_roof_p90" else ref["type"].replace("_", " ")
        yield f'<p><b>{escape(label)} · {ref["m"]} m</b></p>'
    if row.get("heightNote"):
        yield f'<p>{escape(row["heightNote"])}</p>'
    refs = [p for p in photos if p["landmark"] == key and p.get("scope") == "site" and p["quality"] != "not-a-photo"]
    if key != "miami-beach-post-office" and len(refs) != f["sitePhotoCount"]:
        raise ValueError(f"Photo count mismatch for {key}")
    yield f'<p><b>Site references · {len(refs)}</b></p><ol>'
    for p in refs:
        warning = "" if selected(p) else " · additional context"
        if p["quality"] != "good":
            warning += " · review"
        if p.get("use"):
            warning += " · " + p["use"]
        if p.get("people"):
            warning += " · " + p["people"]
        date = p.get("sourceDate") or p["year"] or "undated"
        note = f'<br><small>{escape(p["notes"])}</small>' if p.get("notes") else ""
        yield (f'<li><a href="{escape(p["url"])}">{escape(p["view"])} · {date}</a>'
               f' · {escape(p["author"])} · {escape(p["licence"])}<strong>{escape(warning)}</strong>{note}</li>')
    yield '</ol>'
    built = frame.OUT / "facades" / f"{key}.json"
    if built.exists():
        seen = {p["url"] for p in photos if p["landmark"] == key}
        more = [url for url in json.loads(built.read_text("utf-8"))["refs"]["photos"]
                if url.startswith("https://commons.wikimedia.org/wiki/File:") and url not in seen]
        if more:
            yield '<details><summary>Additional build references · excluded from count</summary><ul>'
            for url in more:
                name = url.split("File:")[-1].replace("_", " ")
                yield f'<li><a href="{escape(url)}">{escape(name)}</a></li>'
            yield '</ul></details>'
    yield '<a href="#top">All sites ↑</a></div></article>'


def build(dest, local):
    import rasterio

    civic, buildings, lm = (json.loads((frame.OUT / name).read_text("utf-8"))
                            for name in ("civic.json", "buildings.json", "landmarks.json"))
    for doc in (civic, buildings, lm):
        frame.require_local(doc, "site sheet")
    outlines = {b["id"]: b["outline"] for b in buildings["items"] + buildings["parts"]}
    facades = {f["id"]: f for f in civic["facades"]}
    orthos = {p["landmark"]: p for p in civic["photos"] if p["kind"] == "ortho-tile"}
    keys = {fp["landmark"] for fp in civic["footprints"]}
    rows = sorted((r for r in lm["items"] if r["key"] in keys), key=lambda r: (r["district"], r["gameName"]))
    dest.mkdir(parents=True, exist_ok=True)
    if len(rows) != len(keys):
        raise ValueError("Missing landmark for a civic footprint")
    write_selection(dest, civic["photos"], rows)
    html = [HEAD, '<p><a href="photos/landmark-photos-additions.csv">AC4 selection (CSV)</a> · '
            'Additional context stays on these sheets.</p>', '<nav>']
    for row in rows:
        html.append(f'<a href="#{row["key"]}">{escape(row["gameName"])}</a>')
    html.append('</nav>')
    with ExitStack() as stack, rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="3"):
        tiles = {}
        for url in sorted({u for p in orthos.values() for u in (p["url"], p["adjacentTile"]) if u}):
            if not re.fullmatch(re.escape(NOAA) + r"\d+e\d+n\.tif", url):
                raise ValueError(url)
            tile = stack.enter_context(rasterio.open(local / Path(url).name if local else "/vsicurl/" + url))
            if tile.crs.to_epsg() != 6346 or tile.res != (0.25, 0.25):
                raise ValueError(f"Unexpected NOAA grid for {url}")
            tiles[url] = tile
        for row in rows:
            key = row["key"]
            fps = [fp for fp in civic["footprints"] if fp["landmark"] == key]
            for fp in fps:
                if fp["inBuildings"]:
                    fp["outline"] = outlines[fp["buildingId"]]
            f = facades.get(key)
            if key == "miami-beach-post-office":
                f = {"signatureFeatures": "Placeholder · " + " ".join(row["facade"]["signatureFeatures"]),
                     "colours": row["facade"]["coloursHex"]}
            svg = "".join(map_svg(key, fps, orthos, tiles, dest))
            html.extend(card(row, f, fps, civic["photos"], svg))
            print(key, flush=True)
    (dest / "index.html").write_text("\n".join(html) + "\n</html>\n", "utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--tiles", type=Path)
    args = parser.parse_args()
    build(args.output, args.tiles)
