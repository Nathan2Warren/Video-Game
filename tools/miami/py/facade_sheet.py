"""Write an offline, links-only contact sheet of the landmark table (#1332).

    python3 tools/miami/py/facade_sheet.py path/to/index.html
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from html import escape
import json
from pathlib import Path
from urllib.parse import unquote

from facades import DATA, LANDMARKS

HEAD = """<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Miami · Landmark contact sheet</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1500px;padding:24px;background:#f3f4ef;color:#152f34;
font:15px/1.45 system-ui,sans-serif}a{color:#00696a;text-underline-offset:3px}header{border-top:5px solid #007575}
h1{font:600 clamp(32px,4vw,52px)/1.1 Georgia,serif;letter-spacing:-1px;margin:24px 0 10px}
p{margin:8px 0}header p{max-width:85ch}nav{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin:22px 0}
input,select{padding:10px;background:white;color:inherit;font:inherit;max-width:100%;border:1px solid #99aca7}
input{width:26em}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,390px),1fr));gap:15px}
article{background:white;border:1px solid #d7e0dc;padding:20px;overflow-wrap:anywhere}
small,code{color:#43615f;font-size:13px}h2{font:600 24px/1.2 Georgia,serif;margin:6px 0}
h3{font-size:14px;letter-spacing:.05em;text-transform:uppercase;margin:16px 0 6px;border-top:1px solid #dae4e2;padding-top:10px}
.palette{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}.palette i{display:block;height:26px;border:1px solid #0002}
.note{color:#94411e}summary{color:#00696a;cursor:pointer}details{margin:12px 0}output{margin-left:auto}
@media(max-width:540px){body{padding:12px}article{padding:16px}nav{gap:8px}}
@media print{nav{display:none}article{break-inside:avoid}*{print-color-adjust:exact}}
</style>
<header><h1>Miami landmark references</h1>
<p>Facade records, illustrative colours and credited file links for the <a href="https://goytheftauto.live/?at=miami">Miami view</a>.
Heights come from the landmark register. Floor pitch and podium heights are estimates.</p>
<p>Finished is an estimate, with daylight unresolved unless the file establishes it. Check flags before comparing.
Audit exclusions have no comparison link. Current night treatments are listed separately.</p></header>"""

FILTER = """<script>
const cards = [...document.querySelectorAll('article')];
function filter() {
  const q = document.querySelector('input').value.trim().toLowerCase();
  const stage = document.querySelector('select').value;
  for (const card of cards) {
    card.hidden = !card.textContent.toLowerCase().includes(q) ||
      (stage !== '' && !card.dataset.stages.split(' ').includes(stage));
  }
  document.querySelector('output').textContent = cards.filter(c => !c.hidden).length + ' of ' + cards.length;
}
document.querySelector('nav').addEventListener('input', filter);
filter();
</script></html>"""


def card(item, night):
    key, f = item["key"], item["facade"]
    groups = defaultdict(list)
    for p in item["photos"]:
        groups[p["view"], p["stage"] if p["usable"] else "excluded"].append(p)
    stages = " ".join(sorted({s for _, s in groups})) or "missing"
    yield f'<article id="{escape(key)}" data-stages="{escape(stages)}">'
    yield f'<small>{escape(item["district"].upper())}</small> · <code>{escape(key)}</code>'
    yield f'<h2>{escape(item["realName"])}</h2><p>{escape(item["realAddress"] or "")}</p>'
    if f:
        yield f'<p>{f["floors"] or "—"} floors · {f["floorToFloorM"] or "—"} m pitch · {f["podiumHeightM"] or "—"} m podium</p>'
        if f["coloursHex"]:
            yield '<div class="palette">'
            for colour in f["coloursHex"]:
                yield f'<code><i style="background:{escape(colour)}"></i>{escape(colour)}</code>'
            yield '</div>'
        details = [f["setbacks"], f["windowPattern"], f["glassTint"], *(f["signatureFeatures"] or [])]
        if any(details):
            yield '<details><summary>Facade details</summary>'
            for detail in filter(None, details):
                yield f'<p>{escape(detail)}</p>'
            yield '</details>'
    else:
        yield '<p>No handoff-2 facade record</p>'
    if night and not night.get("empty") and night.get("facade"):
        yield f'<details><summary>Night treatment · {escape(night["basis"])}</summary>{escape(night["facade"])}</details>'
    if not groups:
        yield '<p class="note">No photo in this selection</p>'
    for (view, stage), photos in sorted(groups.items()):
        yield f'<h3>{escape(view)} · {escape(stage)}</h3>'
        for p in photos:
            title = escape(unquote(p["url"].split("File:")[1]).replace("_", " "))
            if not p["usable"]:
                yield f'<p class="note">{title} · {escape(", ".join(p["flags"]))}</p>'
                continue
            licence = escape(p["licence"])
            if p["licenceUrl"]:
                licence = f'<a href="{escape(p["licenceUrl"])}">{licence}</a>'
            yield f'<p><a class="file" href="{escape(p["url"])}">{title}</a> · {p["year"] or "undated"}<br>'
            yield f'<small>{escape(p["attribution"])} · {licence} · {escape(p["viewBasis"] or "view unknown")}</small>'
            if p["flags"]:
                yield f'<br><span class="note">{escape(", ".join(p["flags"]))}</span>'
            yield '</p>'
    yield '</article>'


def render(items, nights):
    options = ["finished", "night", "dusk", "construction", "reopening", "unknown", "excluded", "missing"]
    controls = ['<nav><input type="search" placeholder="Find a name, key or district" aria-label="Search landmarks">',
                '<select aria-label="Filter by stage"><option value="">All stages</option>',
                *(f'<option value="{s}">{s.title()}</option>' for s in options),
                '</select><output></output></nav><main>']
    cards = (line for item in sorted(items, key=lambda i: (i["district"], i["key"]))
             for line in card(item, nights.get(item["key"])))
    return "\n".join([HEAD, *controls, *cards, "</main>", FILTER])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    path = parser.parse_args().output
    items = json.loads(LANDMARKS.read_text("utf-8"))["items"]
    nights = json.loads((DATA / "appearance.json").read_text("utf-8"))["nightLooks"]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(render(items, nights), encoding="utf-8")
    print(f"{len(items)} landmarks in {path}")
