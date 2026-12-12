"""Review the #1339 survey (optional matplotlib, rasterio). See tools/miami/README.md."""
import argparse
from collections import defaultdict
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import rasterio
from rasterio.enums import Resampling

from bridge_profiles import H2, ISLANDS, csv_rows, station
from shapely.geometry import LineString
import frame


def charts(dest, sources):
    data = json.loads((frame.OUT / "crossings.json").read_text())
    groups = defaultdict(list)
    samples = defaultdict(list)
    for c in data["crossings"]:
        groups[c["corridor"]].append(c)
    for r in csv_rows(H2 / "bridge-deck-samples.csv"):
        samples[r["span_id"]].append(r)
    for r in csv_rows(ISLANDS / "island-bridge-decks.csv"):
        samples["island-" + r["bridge_id"]].append(r)
    dest.mkdir(parents=True, exist_ok=True)
    for corridor, records in groups.items():
        cols = min(3, len(records))
        rows = (len(records) + cols - 1) // cols
        fig, axes = plt.subplots(rows, cols, squeeze=False, figsize=(max(9, 6 * cols), 3.4 * rows + .8), layout="constrained")
        fig.suptitle(corridor.replace("-", " ").title() + "  /  deck elevations", size=16, weight="bold")
        for ax in axes.flat:
            ax.set_visible(False)
        for ax, c in zip(axes.flat, records):
            ax.set_visible(True)
            line = LineString(c["axis"])
            knots = [(q["s"], q["deckTopNavd88"]) for q in c["deck"]]
            if all(p["basis"] == "interpolated" for p in c["intervals"]):
                ax.axvspan(0, line.length, color="#fee8b7")
            ax.plot(*zip((0, knots[0][1]), *knots, (line.length, knots[-1][1])), color="#13616a", lw=1.6)
            if c["measurements"]:
                adjusted = [(p["s"], p["deckTopNavd88"]) for p in c["deck"] if p["basis"] == "interpolated"]
                if adjusted:
                    ax.scatter(*zip(*adjusted), color="#172233", marker="_", zorder=5, s=28)
            for r in c["approaches"]:
                sign = -1 if r["end"] == "start" else 1
                a = 0 if sign < 0 else line.length
                b = a + sign * LineString(r["points"]).length
                ax.axvspan(a, b, color="#fee8b7")
                ax.plot([a, b], [r["deckTopNavd88"], r.get("continuationNavd88", r["groundNavd88"])], color="#97520b", ls="--")
            for sid in [i["id"] for i in c["intervals"]] + ["island-" + c["id"]]:
                for r in samples[sid]:
                    ax.scatter(station(line, r), float(r.get("deck_m_navd88") or r["deck_top_m_navd88"]),
                               marker="x" if int(r["points"]) < 25 else "o", s=12, zorder=4,
                               color="#d4501a" if "bridge_id" in r else "#2980bc", linewidth=.9)
            ax.set(title=c["id"], xlabel="Metres along OSM axis", ylabel="NAVD88 (m)")
            ax.spines[["top", "right"]].set_visible(False)
            ax.grid(axis="y", alpha=.18)
        fig.supxlabel("Blue   2021 NOAA controls  ·  Orange   island controls  ·  Gold   estimated  ·  —   grade fit  ·  ×   check only", fontsize=8)
        fig.savefig(dest / (corridor + ".png"), dpi=125)
        plt.close(fig)

    fig, ax = plt.subplots(figsize=(15, 14), layout="constrained")
    ax.set_facecolor("#243348")
    for path in sources:
        with rasterio.open(path) as src:
            e, n, ee, nn = src.bounds
            x0, z0 = frame.utm_to_local(e, nn)
            x1, z1 = frame.utm_to_local(ee, n)
            rgb = src.read([1, 2, 3], out_shape=(3, 1350, 1350), resampling=Resampling.average)
            ax.imshow(rgb.transpose(1, 2, 0), extent=[x0, x1, z1, z0], alpha=np.any(rgb > 0, axis=0).astype(float))
    ax.text(-3050, 4520, "Bear Cut · outside NOAA 2023 image coverage", color="white", fontsize=11)
    for color, (name, records) in zip(["#ffb801", "#ffee55", "#62ffdc", "#ffa6ea", "#ff8c57", "#74ff67", "#89edff", "#e5c7ff"], sorted(groups.items())):
        for i, c in enumerate(records):
            x, z = zip(*c["axis"])
            ax.plot(x, z, lw=4, color="#13243b")
            ax.plot(x, z, lw=2.2, color=color, label=None if i else name.replace("-", " ").title())
    ax.legend(loc="lower left", facecolor="#13243b", labelcolor="white", framealpha=.95, fontsize=11)
    ax.set(xlim=(-7450, -600), ylim=(5350, -2150), xlabel="Packet east (m)", ylabel="Packet south (m)")
    ax.set_title("Miami  /  OSM bridge axes on NOAA 2023 imagery", loc="left", size=16, pad=12, weight="bold")
    fig.supxlabel("© OpenStreetMap contributors, ODbL 1.0 via Overture 2026-11-18.0   •   NOAA OCM InPort 71599, CC0", fontsize=10)
    fig.savefig(dest / "plan.jpg", dpi=175)
    plt.close(fig)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("tiles", type=Path, nargs="+")
    args = parser.parse_args()
    charts(args.output, args.tiles)
