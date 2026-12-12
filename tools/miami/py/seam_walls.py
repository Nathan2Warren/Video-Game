"""#1217 AC3. Compare each hard-edge vertex in waterfront.json with the packed DEM 2 m inland.

Coordinates are packet-local x,z metres. Both heights are metres NAVD88. Check both records
at a shared endpoint because their crest heights or sources can differ.
"""
from __future__ import annotations

import math
import re
from collections import defaultdict
from itertools import accumulate, pairwise

from shapely import contains_xy, prepare
from shapely.geometry import Polygon
from shapely.ops import unary_union

import frame
import waterfront

INLAND_M = 2.0


def _normals(edges):
    """Bisect corners using incident *unit* normals, even across type changes on a CUSP ring.
    Waterfront follows the CUSP ring in order. Independent traces have their own winding
    and use only their own segments. At an open end use the one incident normal.
    """
    normals = defaultdict(list)
    for edge in edges:
        key = edge["shorelineId"] or edge["id"]
        for (x, z), (u, v) in pairwise(edge["points"]):
            if (x, z) != (u, v):
                normal = waterfront.unit(z - v, u - x)
                normals[key, x, z].append(normal)
                normals[key, u, v].append(normal)
    return normals


def _sea_fill():
    # ground.py clamps land above MSL but pads empty cells with MSL. Use the datum
    # recorded at packing time and the same quantization as build_tiles().
    meta = waterfront.load(frame.OUT / "ground" / "ground.json")["meta"]
    match = re.search(r"MSL_NAVD88\s+([-+]?\d+(?:\.\d+)?)\s+\+", meta["msl"])
    if not match:
        raise ValueError("Missing packed ground MSL_NAVD88 value")
    scale = meta["scale"]
    return round(float(match[1]) / scale) * scale


def _ground(dem, land, on_ring, x, z, normals, sea_fill):
    if not 1 <= len(normals) <= 2:
        return None, "no-direction"
    nx, nz = waterfront.unit(sum(dx for dx, _ in normals), sum(dz for _, dz in normals))
    # Determine the sign geometrically, never by picking the higher or lower DEM value.
    # Probe close to the CUSP first on narrow corners. Independent caps can be well
    # behind the mapped toe (up to 19 m on Brickell Key), so look farther for the sign.
    for distance in ((0.5, 1, 2) if on_ring else (2, 4, 8, 16, 32)):
        plus = contains_xy(land, x + nx * distance, z + nz * distance)
        minus = contains_xy(land, x - nx * distance, z - nz * distance)
        if plus != minus:
            offset = INLAND_M if plus else -INLAND_M
            px, pz = x + nx * offset, z + nz * offset
            # The packed field extends into water. A filled cell there cannot prove a pass.
            if not contains_xy(land, px, pz):
                return None, "outside-land"
            height = dem.at(px, pz)
            if height is None or not math.isfinite(height):
                return None, "no-dem"
            if height == sea_fill:
                return None, "sea-fill"
            return height, None
    return None, "no-direction"


def _check(edges, shoreline, dem):
    # Match waterfront.py's repair of the clipped CUSP polygons.
    rings = {item["id"]: Polygon(item["points"]).buffer(0) for item in shoreline}
    land = unary_union(list(rings.values()))
    for polygon in [*rings.values(), land]:
        prepare(polygon)
    sea_fill = _sea_fill()
    normals = _normals(edges)
    counts = dict(edges=0, vertices=0, passed=0, below=0, unchecked=0)
    gaps = []
    for edge in edges:
        if edge["type"] not in waterfront.HARD:
            continue
        counts["edges"] += 1
        ring = edge["shorelineId"]
        polygon = rings[ring] if ring else land
        points = edge["points"]
        along = list(accumulate((math.dist(a, b) for a, b in pairwise(points)), initial=0.0))
        step = edge.get("crestStep")
        for i, (x, z) in enumerate(points):
            counts["vertices"] += 1
            # Match shared/world/miami/waterfront.ts crestAt, including both step boundaries.
            t = along[i] / along[-1] if along[-1] else 0.0
            source = step if step and step["fromT"] <= t <= step["toT"] else edge
            crest = source["crestNavd88"]
            ground, reason = _ground(dem, polygon, bool(ring), x, z, normals[ring or edge["id"], x, z], sea_fill)
            if crest is None:
                reason = "no-crest"
            if reason:
                counts["unchecked"] += 1
                gap = None
            elif ground > crest:
                counts["below"] += 1
                reason = "below"
                gap = ground - crest
            else:
                counts["passed"] += 1
                continue
            gaps.append((edge["id"], i, x, z, crest, ground, gap, source["crestBasis"], source["crestSource"], reason))
    return counts, gaps


def audit(dem=None):
    """Return counts and all exceptions as (edge id, zero-based vertex, vertex x, z, crest,
    ground, ground minus crest, crest basis, crest source, reason). An unchecked gap is None.
    """
    table = waterfront.load(waterfront.OUT)
    shore = waterfront.load(frame.OUT / "shoreline.json")
    frame.require_local(table, "waterfront.json")
    frame.require_local(shore, "shoreline.json")
    return _check(table["edges"], shore["items"], waterfront.Dem() if dem is None else dem)
