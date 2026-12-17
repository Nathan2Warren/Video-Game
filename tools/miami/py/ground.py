"""#1338 offline half: the NOAA 2021 4 m bare-earth DEMs as per-tile ground heights (docs/miami/ARCHITECTURE.md section 3).

Reads the five handoff-2 GeoTIFFs in docs/miami-recreation/handoff-2/ground/ (EPSG:26917, 4 m cells, NAVD88 metres, NoData
-9999; Key Biscayne lies south of the Miami sea and isn't shipped) and writes

    assets/miami/ground/ground.bin    every tile's heights, one raw-deflate blob per tile, back to back
    assets/miami/ground/ground.json   the index: one entry per 256 m tile (packet-local tile index, offset, length, range)

Each tile is a 65 x 65 lattice of samples every 4 m on the tile's own corners (shared/world/miami/ground.ts
MiamiGroundField), so neighbouring tiles agree on the edge they share. A DEM sample is the bilinear blend of the DEM's
four nearest cell centres (a cell value is an area average centred half a cell in: the pixel-centre rule of the ticket,
local x = easting - ORIGIN_E, z = ORIGIN_N - northing). NoData never becomes ground: a sample with no land under it takes
the mean of its land neighbours for DILATE rings, faded linearly to sea level (the land polygons clip the drawn ground a
cell or so off the DEM's edge), and past that sits at sea level. Where the DEM says nothing (past every DEM's extent, north
of the South Beach mosaic; and on land, coast-data.ts, that an island mosaic clips out: South Pointe, the islets) the
ground instead fades from the DEM's edge to the game's datum over FILL samples, where the game reads ground off the table. Land is clamped to MSL + 0.1 m (ticket criterion 4).

The shipped heights are not the raw samples but the DEM SIMPLIFIED (simplify): a quadtree per tile of squares (4 m to
256 m) each split on its north-west to south-east diagonal into two planes, within TOLERANCE of the locally graded DEM at every land
sample outside a building footprint, with every corner that lies on a bigger neighbour's edge put on that edge (no
cracks, across tile edges too). The lattice holds that surface at every sample, so the game's per-cell triangle reading
(ground.ts sampleTile) is exactly it, and each tile's `leaves` (its quadtree, leaf_bits) lets a cut follow the squares
instead of every 4 m line: about eight times fewer collider and drawn triangles than the 4 m grid (#1338: a 4 m mesh
round a player was ~45 MB of server colliders). Heights are stored as NAVD88 in millimetres (the planes stay planar),
so a change of MSL_NAVD88 (frame.ts, the one place) needs only the land clamp re-run: the loader converts with
navd88ToGameY.

Tile indices are PACKET-LOCAL (the world tile minus floor(MIAMI_ORIGIN / 256)), so a move of MIAMI_ORIGIN by whole tiles
leaves the files untouched (reframe.py has nothing to shift here). Per tile: predictor left + up - up-left, zigzag
varint residuals, deflate (raw, level 9).

    cd tools/miami/py && python3 ground.py            # writes the two files and prints the report
    python3 ground_controls.py                        # then re-read the bridge survey's ground controls
    python3 ground.py --check                         # fails if the committed files are stale
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import sys
import zlib

import numpy as np
import tifffile

import frame
from walk_profiles import WALK_PROFILES

SRC = frame.ROOT / "docs" / "miami-recreation" / "handoff-2" / "ground"
OUT_DIR = frame.OUT / "ground"
GRIDS = [  # (id, file, area)
    ("southbeach", "terrain-southbeach-4m.tif"),
    ("brickell-downtown", "terrain-brickell-downtown-4m.tif"),
    ("islands-central", "terrain-islands-central-4m.tif"),
    ("islands-venetian", "terrain-islands-venetian-4m.tif"),
    ("islands-virginia", "terrain-islands-virginia-4m.tif"),
]
TILE = 256
STEP = 4
N = TILE // STEP          # 64 cells, 65 samples a side
QUANT = 0.001             # metres per stored step (the simplified surface's planes need millimetres to stay planar)
TOLERANCE = 0.25          # the shipped surface is within this of the DEM at every land sample outside a building
LEVELS = 6                # a leaf is 4 m << level: 4 m (0) to the whole 256 m tile (6)
NODATA = -9999.0
DILATE = 3
FILL = 12                 # samples: past every DEM's edge (no data at all, not water) the ground fades to the datum over this
MARGIN = FILL
CLAMP_ABOVE_MSL = 0.1
ROAD_CLEAR = 0.01         # m: the ground under a crossing road on land stays at least this under its surface (road_cut)
ROAD_TOLERANCE = 0.05     # m: under a road the cut surface keeps this close to the street the road was baked on
BATTER = 0.5              # the cut's side slope past the road's cells (1 up in 2 across)
BATTER_REACH = 12.0       # m past those the side slope may still lower a bank


def frame_ts() -> dict[str, float]:
    """MSL_NAVD88 and SEA_Y from shared frame.ts: the one place they live."""
    text = (frame.ROOT / "packages/shared/src/world/miami/frame.ts").read_text("utf-8")
    msl = float(re.search(r"export const MSL_NAVD88 = (-?[\d.]+)", text).group(1))
    sea = float(re.search(r"const SEA_Y = (-?[\d.]+)", text).group(1))
    # The game's datum (y 0, where MI3 laid everything and where the game reads ground off the table) in NAVD88.
    return {"msl": msl, "datum": msl - sea}


ORIGIN_TILE = (math.floor(frame.MIAMI_ORIGIN[0] / TILE), math.floor(frame.MIAMI_ORIGIN[1] / TILE))


def read_grids():
    out = []
    for gid, name in GRIDS:
        path = SRC / name
        with tifffile.TiffFile(path) as tif:
            a = tif.asarray().astype("f8")
            tags = tif.pages[0].tags
            x0, y0 = tags[33922].value[3:5]
            assert tags[33550].value[:2] == (4.0, 4.0), name
        a[a < -9000] = np.nan
        out.append({"id": gid, "file": name, "a": a, "lx": x0 - frame.ORIGIN_E, "lz": frame.ORIGIN_N - y0,
                    "sha": hashlib.sha256(path.read_bytes()).hexdigest()})
    return out


def lattice(g, tx: int, tz: int):
    """The NAVD88 samples of world tile (tx, tz) from one grid, MARGIN rings past the tile's edge on every side (so the
    dilation sees across the seam and two tiles agree on theirs): nan where no land cell is near."""
    h, w = g["a"].shape
    ks = np.arange(-MARGIN, N + 1 + MARGIN)
    gx = tx * TILE - frame.MIAMI_ORIGIN[0] + STEP * ks                      # packet-local x
    gz = tz * TILE - frame.MIAMI_ORIGIN[1] + STEP * ks
    u = (gx - g["lx"]) / STEP - 0.5                                         # fractional cell index (cell centres)
    v = (gz - g["lz"]) / STEP - 0.5
    i0 = np.floor(u).astype(int)
    j0 = np.floor(v).astype(int)
    S = N + 1 + 2 * MARGIN
    num = np.zeros((S, S))
    den = np.zeros((S, S))
    for dj in (0, 1):
        for di in (0, 1):
            ii, jj = i0 + di, j0 + dj
            wi = (1 - np.abs(u - ii)) * ((ii >= 0) & (ii < w))
            wj = (1 - np.abs(v - jj)) * ((jj >= 0) & (jj < h))
            cell = g["a"][np.clip(jj, 0, h - 1)][:, np.clip(ii, 0, w - 1)]
            wt = np.outer(wj, wi)
            ok = np.isfinite(cell) & (wt > 0)
            num += np.where(ok, cell * wt, 0)
            den += np.where(ok, wt, 0)
    return np.where(den > 0.5, num / np.maximum(den, 1e-9), np.nan)


def covered(g, tx: int, tz: int):
    """Whether each sample of world tile (tx, tz), MARGIN rings out as `lattice`, lies inside the grid's extent: NoData
    inside it is water (the DEMs are hydro-flattened to NoData), outside it the DEM says nothing."""
    h, w = g["a"].shape
    ks = np.arange(-MARGIN, N + 1 + MARGIN)
    gx = tx * TILE - frame.MIAMI_ORIGIN[0] + STEP * ks
    gz = tz * TILE - frame.MIAMI_ORIGIN[1] + STEP * ks
    inx = (gx >= g["lx"]) & (gx <= g["lx"] + STEP * w)
    inz = (gz >= g["lz"]) & (gz <= g["lz"] + STEP * h)
    return np.outer(inz, inx)


def tiles_of(g, pad: float = 0.0):
    h, w = g["a"].shape
    x0, x1 = g["lx"] + frame.MIAMI_ORIGIN[0] - pad, g["lx"] + STEP * w + frame.MIAMI_ORIGIN[0] + pad
    z0, z1 = g["lz"] + frame.MIAMI_ORIGIN[1] - pad, g["lz"] + STEP * h + frame.MIAMI_ORIGIN[1] + pad
    for tx in range(math.floor(x0 / TILE), math.floor((x1 - 1e-6) / TILE) + 1):
        for tz in range(math.floor(z0 / TILE), math.floor((z1 - 1e-6) / TILE) + 1):
            yield tx, tz


def dilate(t: np.ndarray, rings: int):
    """Land neighbours' mean carried `rings` samples out; returns (heights, ring) with ring 0 = real land, nan = beyond."""
    v = t.copy()
    ring = np.where(np.isfinite(t), 0, rings + 1)
    for r in range(1, rings + 1):
        p = np.pad(v, 1, constant_values=np.nan)
        nb = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
        c = (~np.isnan(nb)).sum(0)
        s = np.nansum(nb, 0)
        new = np.isnan(v) & (c > 0)
        ring = np.where(new, r, ring)
        v = np.where(new, s / np.maximum(c, 1), v)
    return v, ring


def land_masks(keys):
    """Per tile, the lattice samples on Miami's land as the game has it (coast-data.ts, decoded as lands.ts decodes it)."""
    import shapely
    from shapely import STRtree, contains_xy

    from crossings_bake import coast_rings

    polys = []
    for _, _, ring in coast_rings():
        p = shapely.Polygon(ring)
        polys.append(p if p.is_valid else p.buffer(0))
    tree = STRtree(polys)
    out = {}
    for tx, tz in keys:
        xs = tx * TILE + STEP * np.arange(N + 1)
        zs = tz * TILE + STEP * np.arange(N + 1)
        gx, gz = np.meshgrid(xs, zs)
        inside = np.zeros(gx.shape, bool)
        for i in tree.query(shapely.box(xs[0] - 1, zs[0] - 1, xs[-1] + 1, zs[-1] + 1)):
            inside |= contains_xy(polys[i], gx, gz)
        out[tx, tz] = inside
    return out


def build_tiles(grids, msl: float, datum: float):
    tiles: dict[tuple[int, int], np.ndarray] = {}
    cover: dict[tuple[int, int], np.ndarray] = {}
    for g in grids:
        for key in tiles_of(g, MARGIN * STEP):
            t = lattice(g, *key)
            if not np.isfinite(t).any():
                continue
            if key in tiles:
                m = np.isnan(tiles[key])
                tiles[key][m] = t[m]
                cover[key] |= covered(g, *key)
            else:
                tiles[key] = t
                cover[key] = covered(g, *key)
    inner = slice(MARGIN, -MARGIN)
    on_land = land_masks(tiles.keys())
    # Where the DEM says nothing: past every DEM's extent (north of the South Beach mosaic), and on land an island mosaic
    # clips out (South Pointe, the islets). A NoData sample inside an extent and off the land is water.
    no_dem = {k: ~np.isfinite(t[inner, inner]) & (~cover[k][inner, inner] | on_land[k]) for k, t in tiles.items()}
    # A tile is in the table when DEM land lies within DILATE samples of it, or, where the DEM says nothing on some of
    # it, within FILL (the fade to the datum reaches it); a tile left out reads the datum, as its neighbours do there.
    d = MARGIN - DILATE
    tiles = {k: t for k, t in tiles.items() if np.isfinite(t[d:t.shape[0] - d, d:t.shape[1] - d]).any() or no_dem[k].any()}
    floor = msl + CLAMP_ABOVE_MSL
    stats = {"tiles": 0, "samples": 0, "land": 0, "clamped": 0, "filledNear": 0, "datum": 0}
    out = {}
    for key, t in sorted(tiles.items()):
        near, ring = (a[inner, inner] for a in dilate(t, DILATE))
        # fade the carried-out ground to sea level over the rings, so the shore has no cliff
        near = np.where(ring > 0, msl + (near - msl) * (1 - ring / (DILATE + 1)), near)
        # Where the DEM says nothing the ground fades from the DEM's edge to the datum, where the game reads ground off
        # the table: no land at sea level, and no step where a table tile meets one it leaves out. Water keeps the shore
        # fade to sea level.
        far, fring = (a[inner, inner] for a in dilate(t, FILL))
        far = np.where(np.isfinite(far), datum + (far - datum) * (1 - fring / (FILL + 1)), datum)
        nd = no_dem[key]
        t = t[inner, inner]
        land = np.isfinite(t)
        clamped = land & (t < floor)
        t = np.where(nd, np.maximum(far, floor), np.where(np.isfinite(near), np.maximum(near, floor), msl))
        stats["tiles"] += 1
        stats["samples"] += t.size
        stats["land"] += int(land.sum())
        stats["clamped"] += int(clamped.sum())
        stats["filledNear"] += int((np.isfinite(near) & ~land & ~nd).sum())
        stats["datum"] += int(nd.sum())
        out[key] = (t, land | nd, nd)
    return out, stats


def road_cut(tiles: dict):
    """Cuts the DEM down where it comes up through a crossing's road on land (assets/miami/crossings.json: each
    carriageway's `land` sections, its baked line and height, crossings.ts carriagewayPath and roadY): every sample of a
    4 m cell the road crosses is held ROAD_CLEAR under the road, and past those a bank comes down to that at BATTER. The
    DEM's embankments don't always lie under OSM's line (the MacArthur on Watson Island: the crest stands 4 to 24 m right
    of it, up through the road's right half), and a road is one height across. Only lowers, and only ground above the
    road: where nothing comes through, nothing changes. Returns, per tile, each sample's ceiling (nan where no road
    holds it), which simplify keeps the shipped surface under, and the stats. The roads are baked on the surface before the
    cut (street_surface), so the cut never moves them."""
    from crossings_bake import game_y, interp, normals, resample, shifted

    keys = list(tiles)
    tx0, tz0 = min(k[0] for k in keys), min(k[1] for k in keys)
    nx, nz = max(k[0] for k in keys) - tx0 + 1, max(k[1] for k in keys) - tz0 + 1
    dem = np.full((nz * N + 1, nx * N + 1), np.nan)
    for (tx, tz), t in tiles.items():
        dem[(tz - tz0) * N:(tz - tz0 + 1) * N + 1, (tx - tx0) * N:(tx - tx0 + 1) * N + 1] = t
    raw = dem.copy()
    ceil = np.full(dem.shape, np.inf)
    bind = np.full(dem.shape, np.inf)
    datum = frame_ts()["datum"]             # game y 0 in NAVD88: the tiles are NAVD88, the roads game y
    X0, Z0 = tx0 * TILE, tz0 * TILE
    cell = STEP * math.sqrt(2)

    def road_y(cw, s):
        for run in cw["road"]:
            if run[0][0] - 0.01 <= s <= run[-1][0] + 0.01:
                return interp(run, s)
        return game_y(interp(cw["profile"], s))

    doc = frame.load_placed(frame.OUT / "crossings.json")["drivable"]
    for c in doc["crossings"]:
        for cw in c["carriageways"]:
            land = [(a, b) for a, b, k in cw.get("sections", []) if k == "land"]
            if not land:
                continue
            path0 = resample(cw["points"])
            shift = [interp(cw["shift"], p[2]) if cw.get("shift") and cw["shift"][0][0] <= p[2] <= cw["shift"][-1][0] else 0.0
                     for p in path0]
            path = shifted(path0, normals(path0), shift)
            # Each sample takes the road at its nearest point on this carriageway (a round cap past a station would
            # otherwise reach 14 m along the road and hold its centre to the road further down the grade).
            pad = max(cw["widthM"] * max([cw["lanes"]] + [n for _, _, n in cw.get("laneRuns", [])]) / cw["lanes"] / 2
                      + cell + BATTER_REACH, 0.0)
            xs, zs = [p[0] for p in path], [p[1] for p in path]
            I0 = max(0, math.floor((min(xs) - pad - X0) / STEP))
            I1 = min(dem.shape[1] - 1, math.ceil((max(xs) + pad - X0) / STEP))
            J0 = max(0, math.floor((min(zs) - pad - Z0) / STEP))
            J1 = min(dem.shape[0] - 1, math.ceil((max(zs) + pad - Z0) / STEP))
            if I1 < I0 or J1 < J0:
                continue
            dist = np.full((J1 - J0 + 1, I1 - I0 + 1), np.inf)
            top = np.zeros(dist.shape)
            inn = np.zeros(dist.shape)
            for (ax, az, sa), (bx, bz, sb) in zip(path, path[1:]):
                if not any(a <= (sa + sb) / 2 <= b for a, b in land):
                    continue
                lanes = next((n for a, b, n in cw.get("laneRuns", []) if a <= (sa + sb) / 2 <= b), cw["lanes"])
                inner = cw["widthM"] * lanes / cw["lanes"] / 2 + cell
                reach = inner + BATTER_REACH
                i0 = max(I0, math.floor((min(ax, bx) - reach - X0) / STEP))
                i1 = min(I1, math.ceil((max(ax, bx) + reach - X0) / STEP))
                j0 = max(J0, math.floor((min(az, bz) - reach - Z0) / STEP))
                j1 = min(J1, math.ceil((max(az, bz) + reach - Z0) / STEP))
                if i1 < i0 or j1 < j0:
                    continue
                gx, gz = np.meshgrid(X0 + STEP * np.arange(i0, i1 + 1), Z0 + STEP * np.arange(j0, j1 + 1))
                dx, dz = bx - ax, bz - az
                f = np.clip(((gx - ax) * dx + (gz - az) * dz) / (dx * dx + dz * dz or 1.0), 0.0, 1.0)
                d = np.hypot(gx - (ax + dx * f), gz - (az + dz * f))
                ya, yb = road_y(cw, sa), road_y(cw, sb)
                w = (slice(j0 - J0, j1 - J0 + 1), slice(i0 - I0, i1 - I0 + 1))
                closer = d < dist[w]
                dist[w] = np.where(closer, d, dist[w])
                top[w] = np.where(closer, ya + (yb - ya) * f - ROAD_CLEAR + datum, top[w])
                inn[w] = np.where(closer, inner, inn[w])
            W = (slice(J0, J1 + 1), slice(I0, I1 + 1))
            near = dist <= inn + BATTER_REACH
            ceil[W] = np.where(near, np.minimum(ceil[W], top + np.maximum(0.0, dist - inn) * BATTER), ceil[W])
            on = dist <= inn
            bind[W] = np.where(on, np.minimum(bind[W], top), bind[W])
    poke = np.isfinite(raw) & (raw > ceil)
    dem = np.where(poke, ceil, dem)
    cut = np.where(poke, raw - ceil, 0.0)
    stats = {"poking": int(poke.sum()), "maxCutM": round(float(cut.max()), 3)}
    # Only the road's own cells bind the simplified surface (a bank past them may round off within TOLERANCE as before).
    ceilings = {}
    for (tx, tz) in keys:
        sl = (slice((tz - tz0) * N, (tz - tz0 + 1) * N + 1), slice((tx - tx0) * N, (tx - tx0 + 1) * N + 1))
        # Only the samples the cut lowered (a sample two tiles share keeps each tile's own value elsewhere).
        tiles[tx, tz] = np.where(poke[sl], np.minimum(tiles[tx, tz], dem[sl]), tiles[tx, tz])
        ceilings[tx, tz] = np.where(np.isfinite(bind[sl]), bind[sl], np.nan)
    return ceilings, stats


def building_masks(keys):
    """Per tile, the lattice samples inside a building's footprint (assets/miami/buildings.json): ground nobody sees or
    stands on, so the simplified surface doesn't have to follow the DEM's interpolation under a roof."""
    import shapely
    from shapely import STRtree, contains_xy

    items = frame.load_placed(frame.OUT / "buildings.json")["items"]
    polys = []
    for b in items:
        if len(b["outline"]) < 3:
            continue
        p = shapely.Polygon(b["outline"])
        polys.append(p if p.is_valid else p.buffer(0))
    tree = STRtree(polys)
    out = {}
    for tx, tz in keys:
        xs = tx * TILE + STEP * np.arange(N + 1)
        zs = tz * TILE + STEP * np.arange(N + 1)
        gx, gz = np.meshgrid(xs, zs)
        inside = np.zeros(gx.shape, bool)
        for i in tree.query(shapely.box(xs[0] - 1, zs[0] - 1, xs[-1] + 1, zs[-1] + 1)):
            inside |= contains_xy(polys[i], gx, gz)
        out[tx, tz] = inside
    return out


def simplify(tiles: dict, keep: dict, ceilings: dict | None = None, start: dict | None = None):
    """The DEM as a quadtree of planar triangle pairs (shared/world/miami/ground.ts sampleTile, ground-mesh.ts cut): each
    tile is the root, a leaf is a square of 4 m << level cells split on its north-west to south-east diagonal, and the
    surface is within TOLERANCE of the DEM at every `keep` sample (land outside a building). A leaf corner that lies on a
    bigger neighbour's edge takes that edge's height, so the surface has no cracks, across tile edges too. Returns, per
    tile, the leaf level of every 4 m cell and the surface at every lattice sample (heights elsewhere follow the planes,
    so the game's per-cell triangle sampling of the lattice is exactly this surface)."""
    xs = [k[0] for k in tiles]
    zs = [k[1] for k in tiles]
    tx0, tz0 = min(xs), min(zs)
    nx, nz = max(xs) - tx0 + 1, max(zs) - tz0 + 1
    dem = np.full((nz * N + 1, nx * N + 1), np.nan)
    mask = np.zeros(dem.shape, bool)
    ceil = np.full(dem.shape, np.inf)       # road_cut: a road's cells never come up past its surface
    for (tx, tz), h in tiles.items():
        i0, j0 = (tx - tx0) * N, (tz - tz0) * N
        dem[j0:j0 + N + 1, i0:i0 + N + 1] = h
        mask[j0:j0 + N + 1, i0:i0 + N + 1] |= keep[tx, tz]
        if ceilings:
            c = ceilings[tx, tz]
            ceil[j0:j0 + N + 1, i0:i0 + N + 1] = np.where(np.isfinite(c), np.minimum(ceil[j0:j0 + N + 1, i0:i0 + N + 1], c),
                                                          ceil[j0:j0 + N + 1, i0:i0 + N + 1])
    dem = np.where(np.isnan(dem), 0.0, dem)
    # Cells of tiles outside the table are -1: no leaf, so they never pull a table tile's edge (the game puts them at the datum).
    lv = np.full((nz * N, nx * N), -1, np.int8)
    for tx, tz in tiles:
        i0, j0 = (tx - tx0) * N, (tz - tz0) * N
        # From the whole tile, or from `start`'s leaves (road_cut: the uncut surface, split only where the cut needs it,
        # so everywhere else the shipped ground is the street the roads were baked on, to the millimetre).
        lv[j0:j0 + N, i0:i0 + N] = start[tx, tz] if start else LEVELS

    def origins(level):
        k = 1 << level
        jj, ii = np.nonzero(lv[::k, ::k] == level)
        return jj * k, ii * k

    def surface():
        r = dem.copy()
        for level in range(LEVELS, 0, -1):          # biggest first: a hanging corner reads an already-final edge
            k = 1 << level
            j0, i0 = origins(level)
            a, b, c, d = r[j0, i0], r[j0, i0 + k], r[j0 + k, i0], r[j0 + k, i0 + k]
            for t in range(1, k):
                f = t / k
                r[j0, i0 + t] = a + (b - a) * f
                r[j0 + k, i0 + t] = c + (d - c) * f
                r[j0 + t, i0] = a + (c - a) * f
                r[j0 + t, i0 + k] = b + (d - b) * f
        out = r.copy()
        for level in range(LEVELS, 0, -1):
            k = 1 << level
            j0, i0 = origins(level)
            a, b, c, d = r[j0, i0], r[j0, i0 + k], r[j0 + k, i0], r[j0 + k, i0 + k]
            for v in range(1, k):
                for u in range(1, k):
                    fu, fv = u / k, v / k
                    out[j0 + v, i0 + u] = a + (b - a) * fu + (d - b) * fv if fu >= fv else a + (c - a) * fv + (d - c) * fu
        return out

    rounds = 0
    while True:
        rounds += 1
        surf = surface()
        plain = np.where(mask, np.abs(surf - dem), 0.0)
        # Up past a road's surface counts as past TOLERANCE (the cut DEM is ROAD_CLEAR under it, so a 4 m leaf always is;
        # held to the cut itself instead, the cut's planes cost 6.7 % more leaves, to the surface 4.6 %).
        err = np.where(surf > ceil + ROAD_CLEAR, 2 * TOLERANCE,
                       np.where(np.isfinite(ceil), plain * (TOLERANCE / ROAD_TOLERANCE), plain))
        new = lv.copy()
        split = 0
        for level in range(LEVELS, -1, -1):
            k = 1 << level
            j0, i0 = origins(level)
            worst = np.zeros(len(j0))
            for v in range(k + 1):
                for u in range(k + 1):
                    worst = np.maximum(worst, err[j0 + v, i0 + u])
            for jj, ii in zip(j0[worst > TOLERANCE], i0[worst > TOLERANCE]):
                split += 1
                if level > 0:
                    new[jj:jj + k, ii:ii + k] = level - 1
                    continue
                # A 4 m leaf is the DEM at its corners unless one hangs on a bigger neighbour's edge: split that one.
                for dj in (-1, 0, 1):
                    for di in (-1, 0, 1):
                        y, x = jj + dj, ii + di
                        if 0 <= y < lv.shape[0] and 0 <= x < lv.shape[1] and lv[y, x] > 0:
                            kk = 1 << int(lv[y, x])
                            yy, xx = y - y % kk, x - x % kk
                            new[yy:yy + kk, xx:xx + kk] = np.minimum(new[yy:yy + kk, xx:xx + kk], lv[y, x] - 1)
        lv = new
        if not split:
            break
    leaves = sum(len(origins(level)[0]) for level in range(LEVELS + 1))
    levels, heights = {}, {}
    for tx, tz in tiles:
        i0, j0 = (tx - tx0) * N, (tz - tz0) * N
        levels[tx, tz] = lv[j0:j0 + N, i0:i0 + N].copy()
        heights[tx, tz] = surf[j0:j0 + N + 1, i0:i0 + N + 1].copy()
    kept = plain[mask]
    report = {"leaves": int(leaves), "rounds": rounds, "toleranceM": TOLERANCE,
              "keptSamples": int(mask.sum()), "maxErrorM": round(float(kept.max()), 4),
              "meanErrorM": round(float(kept.mean()), 4), "p99ErrorM": round(float(np.quantile(kept, 0.99)), 4),
              "overRoadSamples": int((surf > ceil + ROAD_CLEAR).sum())}
    return levels, heights, report


def leaf_bits(lv: np.ndarray) -> str:
    """A tile's quadtree as hex: pre-order from the whole tile, a 1 for a square split into its four (north-west,
    north-east, south-west, south-east), a 0 for a leaf; 4 m squares are always leaves and take no bit. MSB first."""
    bits: list[int] = []

    def node(level, i0, j0):
        if level == 0:
            return
        if lv[j0, i0] == level:
            bits.append(0)
            return
        bits.append(1)
        k = 1 << (level - 1)
        for dj, di in ((0, 0), (0, k), (k, 0), (k, k)):
            node(level - 1, i0 + di, j0 + dj)

    node(LEVELS, 0, 0)
    bits += [0] * (-len(bits) % 8)
    return bytes(int("".join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)).hex()


def leaf_levels(hex_bits: str) -> np.ndarray:
    """leaf_bits back to a level per 4 m cell (tests; shared ground-pack.ts decodeGroundLeaves is the game's)."""
    data = bytes.fromhex(hex_bits)
    lv = np.zeros((N, N), np.int8)
    at = 0

    def bit():
        nonlocal at
        b = (data[at >> 3] >> (7 - (at & 7))) & 1
        at += 1
        return b

    def node(level, i0, j0):
        k = 1 << level
        if level == 0 or not bit():
            lv[j0:j0 + k, i0:i0 + k] = level
            return
        h = k >> 1
        for dj, di in ((0, 0), (0, h), (h, 0), (h, h)):
            node(level - 1, i0 + di, j0 + dj)

    node(LEVELS, 0, 0)
    return lv


def varint(vals) -> bytes:
    b = bytearray()
    for x in vals:
        while x >= 128:
            b.append(128 | (x & 127))
            x >>= 7
        b.append(x)
    return bytes(b)


def encode_tile(q: np.ndarray) -> bytes:
    pred = np.zeros_like(q)
    pred[1:, 1:] = q[1:, :-1] + q[:-1, 1:] - q[:-1, :-1]
    pred[0, 1:] = q[0, :-1]
    pred[1:, 0] = q[:-1, 0]
    # the first sample is stored whole as its own residual against 0
    r = q - pred
    zz = np.where(r >= 0, 2 * r, -2 * r - 1)
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(varint(zz.ravel().tolist())) + c.flush()


def decode_tile(blob: bytes) -> np.ndarray:
    raw = zlib.decompress(blob, -15)
    vals, x, shift = [], 0, 0
    for byte in raw:
        x |= (byte & 127) << shift
        if byte & 128:
            shift += 7
        else:
            vals.append(x)
            x, shift = 0, 0
    zz = np.array(vals, dtype=np.int64).reshape(N + 1, N + 1)
    r = np.where(zz & 1, -((zz + 1) >> 1), zz >> 1)
    q = np.zeros_like(r)
    for j in range(N + 1):
        for i in range(N + 1):
            if j == 0 and i == 0:
                p = 0
            elif j == 0:
                p = q[0, i - 1]
            elif i == 0:
                p = q[j - 1, 0]
            else:
                p = q[j, i - 1] + q[j - 1, i] - q[j - 1, i - 1]
            q[j, i] = r[j, i] + p
    return q


def area_stats(grids, msl: float):
    """Per source grid (ticket #1338 criteria 4 and 5): its land cells, the NoData holes inside land that the fill closes
    (5 or more land cells of the 8 round them), and the land cells below MSL + CLAMP_ABOVE_MSL that were lifted to it."""
    out = []
    for g in grids:
        a = g["a"]
        land = np.isfinite(a)
        p = np.pad(land, 1)
        around = sum(p[1 + dj:p.shape[0] - 1 + dj, 1 + di:p.shape[1] - 1 + di].astype(int)
                     for dj in (-1, 0, 1) for di in (-1, 0, 1) if dj or di)
        out.append({"id": g["id"], "file": g["file"], "sourceSha256": g["sha"], "cols": int(a.shape[1]), "rows": int(a.shape[0]),
                    "cellM": STEP, "originLocal": {"x": round(g["lx"], 3), "z": round(g["lz"], 3)},
                    "validCells": int(land.sum()), "filledCells": int((~land & (around >= 5)).sum()),
                    "clampedCells": int((land & (a < msl + CLAMP_ABOVE_MSL)).sum())})
    return out


def street_surface():
    """The shipped surface as it is before road_cut, in stored steps (QUANT), per packet-local tile, rows from the
    north-west corner: the street the crossings' roads are baked on (crossings_bake.py ground_y). The bake reads this,
    never the cut ground, so the cut (which reads the baked roads) can't feed back into them: one pass of each settles."""
    ft = frame_ts()
    tiles, _ = build_tiles(read_grids(), ft["msl"], ft["datum"])
    keep_out = building_masks(tiles.keys())
    _, heights, _ = simplify({k: t for k, (t, _, _) in tiles.items()},
                             {k: keep & ~keep_out[k] for k, (_, keep, _) in tiles.items()})
    return {(tx - ORIGIN_TILE[0], tz - ORIGIN_TILE[1]): np.round(h / QUANT).astype(np.int64).ravel().tolist()
            for (tx, tz), h in heights.items()}


def brickell_baywalk():
    """Mainland w354196357 from the bridge approach to the next inland junction (#2060).

    Fit the 2.5 m ribbon and its rounded corners to the low seawall bench.
    Heights are estimates in metres NAVD88 and positions are packet-local.
    See approximations.md for the landing and building controls.
    """
    # Turn off the approach below the fixed road cut, down to the first low reach.
    for x, north, south, h in [
        (-5680, 1036, 1044, 1.29), (-5676, 1036, 1044, 1.39), (-5672, 1036, 1044, 1.48),
        (-5668, 1040, 1044, 1.56), (-5664, 1040, 1044, 1.60), (-5660, 1040, 1048, 1.55),
        (-5656, 1040, 1048, 1.40), (-5652, 1040, 1048, 1.24), (-5648, 1044, 1048, 1.10),
        (-5644, 1044, 1048, 1.04), (-5640, 1048, 1048, 1.04),
    ]:
        for z in range(north, south + STEP, STEP):
            yield x, z, h

    # Rise to the higher landing at w300206094 and ease back to the south bend.
    stations = [1048, 1096, 1104, 1140, 1160, 1180, 1208, 1212, 1232]
    heights = [1.04, 1.04, 1.06, 2.72, 2.72, 2.40, 1.09, 1.02, 1.32]
    for x, north, south in [
        (-5640, 1052, 1068), (-5644, 1052, 1108), (-5648, 1052, 1148),
        (-5652, 1080, 1192), (-5656, 1120, 1232), (-5660, 1160, 1232), (-5664, 1200, 1232),
    ]:
        for z in range(north, south + STEP, STEP):
            yield x, z, float(np.interp(z, stations, heights))

    # Preserve the Blue Parrot Grill base where its east corner shares a
    # triangle with the walk. These two inland samples sit on the podium.
    yield -5664, 1176, 4.910
    yield -5664, 1180, 4.997

    # Return west to the footway junction at w387368674.
    for z, west, east in [
        (1232, -5692, -5680), (1236, -5692, -5660), (1240, -5688, -5660), (1244, -5668, -5660),
    ]:
        for x in range(west, east + STEP, STEP):
            yield x, z, float(np.interp(x, [-5692, -5676], [1.802, 1.32]))


def grade_walks(target: dict, levels: dict, surface: dict, ceilings: dict):
    """Pin surveyed or graded walks to the 4 m lattice.
    Packet-local (x, z) and design heights in metres NAVD88. See approximations.md.
    Keep unpinned samples on the original plane or below the road cut,
    including hanging points when we subdivide a coarse leaf.
    """
    # Keep w313194254's climb but ease the crossfall on the two-metre dune path (#2025).
    controls = [
        (280, -952, 2.76), (284, -952, 2.92),
        (284, -948, 3.17), (288, -948, 3.44),
        (284, -944, 3.33), (288, -944, 3.81), (292, -944, 4.16),
        (292, -940, 4.39), (296, -940, 4.50),
        (292, -936, 4.49), (296, -936, 4.48), (300, -936, 4.29),
        (296, -932, 4.29), (304, -932, 3.95),
        (300, -928, 3.95), (304, -928, 3.81), (308, -928, 3.67),
        (304, -924, 3.67), (308, -924, 3.44),
    ]
    # Miami River south quay (#1219). The 2021 LiDAR strip at (-5720.1, 587.25)
    # falls on a NoData cell in the 4 m DEM. Carry its level across the supporting
    # triangles and ease the two ends into the existing bank. Keep the inland row
    # at z=592 on the DEM and let CUSP clip the water side as before.
    controls.extend([
        (-5728, 588, 0.84), (-5712, 588, 0.92), (-5712, 584, 0.82),
        *((x, z, 1.081) for x in (-5724, -5720, -5716) for z in (584, 588)),
    ])
    controls.extend(brickell_baywalk())
    controls.extend(WALK_PROFILES)
    pins = {}
    for x, z, y in controls:
        wx, wz = frame.local_to_world(x, z)
        assert wx % STEP == wz % STEP == 0
        tx, i = divmod(int(wx) // STEP, N)
        tz, j = divmod(int(wz) // STEP, N)
        assert i and j  # all controls lie strictly inside a tile
        key = tx, tz
        assert (key, j, i) not in pins, (x, z)
        pins[key, j, i] = y
        lv = levels[key]
        for row in (j - 1, j):
            for col in (i - 1, i):
                # Subdivide large leaves in stages. A single pin at the edge
                # of the bay would otherwise force 1,024 cells over the water.
                # Split at most a 32 m block directly to 4 m cells, keeping
                # the road cut when restoring the original plane.
                while lv[row, col]:
                    size = 1 << int(lv[row, col])
                    r, c = row - row % size, col - col % size
                    lv[r:r + size, c:c + size] = int(lv[row, col]) - 1 if size > 8 else 0
                    block = np.s_[r:r + size + 1, c:c + size + 1]
                    target[key][block] = np.fmin(surface[key][block], ceilings[key][block])
    for (key, j, i), y in pins.items():
        # A pinned sample above a road cannot be resolved by further splits.
        ceiling = ceilings[key][j, i]
        if np.isfinite(ceiling) and y > ceiling + ROAD_CLEAR:
            raise ValueError(f"Walk control at {key}, row {j}, column {i} would pierce a road")
        target[key][j, i] = y


def grade_path_rows(heights, levels, ceilings, rows):
    """Refine just the leaves incident to the fitted path samples (#2062)."""

    added = 0
    for z, start, *row in rows:
        for offset, mm in enumerate(row):
            wx, wz = frame.local_to_world(start + STEP * offset, z)
            assert wx % STEP == wz % STEP == 0
            # At a tile boundary the same vertex lives in both tiles.
            for tx in range((wx - 1) // TILE, wx // TILE + 1):
                for tz in range((wz - 1) // TILE, wz // TILE + 1):
                    i, j = (wx - tx * TILE) // STEP, (wz - tz * TILE) // STEP
                    ceiling = ceilings[tx, tz][j, i]
                    y = mm / 1000
                    assert np.isnan(ceiling) or y <= ceiling, (wx, wz, y, ceiling)
                    heights[tx, tz][j, i] = y
                    # Split each touching square down to this corner, preserving
                    # its other samples on their existing planes.
                    lv = levels[tx, tz]
                    for r in range(max(0, j - 1), min(N, j + 1)):
                        for c in range(max(0, i - 1), min(N, i + 1)):
                            while lv[r, c]:
                                size = 1 << int(lv[r, c])
                                a, b = r - r % size, c - c % size
                                lv[a:a + size, b:b + size] -= 1
                                added += 3
    return added


def bayfront_plaza(target: dict) -> None:
    """Grade the southwest amphitheatre junction on r10091151 (#2020).

    The bare-earth returns inside the triangular recess are not a walkable
    surface. Interpolate between the upper path and the lower fork, easing
    the east walk into the slope. Rows are packet-local z, the two limits
    of the graded strip and estimated NAVD88 levels (west, centre, east).
    Blend back to the survey through the adjacent grass before simplifying.
    """
    sections = [
        (-96, -5508, -5484, 6.55, 6.58, 6.35),
        (-88, -5512, -5480, 6.18, 6.15, 6.20),
        (-76, -5512, -5464, 5.21, 5.19, 5.58),
        (-68, -5512, -5464, 4.55, 4.52, 4.82),
        (-60, -5512, -5476, 3.89, 3.84, 3.84),
        (-52, -5520, -5476, 3.23, 3.18, 2.98),
        (-48, -5532, -5476, 2.76, 2.97, 2.80),
        (-44, -5528, -5484, 2.65, 2.83, 2.77),
        (-40, -5528, -5484, 2.57, 2.72, 2.74),
    ]
    zs, *columns = np.array(sections).T
    shoulder = 16
    xmin = min(row[1] for row in sections) - shoulder
    xmax = max(row[2] for row in sections) + shoulder
    for z in range(sections[0][0], sections[-1][0] + STEP, STEP):
        west, east, left, middle, right = (np.interp(z, zs, col) for col in columns)
        for x in range(xmin, xmax, STEP):
            blend = 1 - max(west - x, x - east, 0) / shoulder
            if blend <= 0:
                continue
            y = np.interp(x, [west, -5496, east], [left, middle, right])
            wx, wz = frame.local_to_world(x, z)
            # A tile boundary belongs to both of its neighbours.
            for tx in range((wx - 1) // TILE, wx // TILE + 1):
                for tz in range((wz - 1) // TILE, wz // TILE + 1):
                    tile = target[tx, tz]
                    i, j = (wx - tx * TILE) // STEP, (wz - tz * TILE) // STEP
                    tile[j, i] += blend * (y - tile[j, i])


def build():
    ft = frame_ts()
    msl = ft["msl"]
    grids = read_grids()
    tiles, stats = build_tiles(grids, msl, ft["datum"])
    keep_out = building_masks(tiles.keys())
    heights0 = {k: t for k, (t, _, _) in tiles.items()}
    keep = {k: kp & ~keep_out[k] for k, (_, kp, _) in tiles.items()}
    street, surface0, _ = simplify(dict(heights0), keep)    # the uncut surface (street_surface)
    ceilings, stats["roadCut"] = road_cut(heights0)
    # Under a road the cut follows the street the road was baked on (to ROAD_TOLERANCE), cut down to the road where it
    # comes up through it; elsewhere the cut DEM (to TOLERANCE, as before).
    target = {k: np.where(np.isfinite(c), np.minimum(surface0[k], c), heights0[k]) for k, c in ceilings.items()}
    grade_walks(target, street, surface0, ceilings)
    bayfront_plaza(target)
    levels, heights, report = simplify(target, keep, ceilings, start=street)
    from macarthur_paths import PATH_ROWS
    report["leaves"] += grade_path_rows(heights, levels, ceilings, PATH_ROWS)
    # South Miami Avenue southbound (#1228). The square ramp end crosses
    # the outside through lane obliquely. Continue its 6.25% plane under
    # a49587bf until the bank catches up. Packet z, first x, then estimated
    # NAVD88 millimetres every 4 m, 1 cm below the running surface.
    report["leaves"] += grade_path_rows(heights, levels, ceilings, [
        (732, -6192, 2862, 2967),
        (736, -6196, 2531, 2636, 2741),
        (740, -6196, 2305, 2409),
        (744, -6200, 1973, 2078, 2183),
        (748, -6200, 1746),
    ])
    blob, index = bytearray(), []
    for key in tiles:
        q = np.round(heights[key] / QUANT).astype(np.int64)
        enc = encode_tile(q)
        tx, tz = key
        index.append({"tx": tx - ORIGIN_TILE[0], "tz": tz - ORIGIN_TILE[1], "offset": len(blob), "bytes": len(enc),
                      "minQ": int(q.min()), "maxQ": int(q.max()), "leaves": leaf_bits(levels[key])})
        if tiles[key][2].any():
            # Offline readers only (waterfront.py): the samples past every DEM's extent, the datum fill, not the DEM.
            index[-1]["noDem"] = np.packbits(tiles[key][2].ravel()).tobytes().hex()
        blob += enc
    meta = {
        "frame": "packet-local",
        "format": "ground.bin: per tile one raw-deflate blob of 65 x 65 zigzag-varint residuals (predictor left + up - up-left; "
                  "first row and column use the one neighbour; sample 0 against 0), row by row from the tile's north-west corner. "
                  "Value = q * scale metres NAVD88; game y = navd88ToGameY(value) (shared frame.ts) applied by the loader. "
                  "Each tile entry's `leaves` is its quadtree (leaf_bits): the heights are planar on each half of every leaf.",
        "surface": f"The DEM simplified to a crack-free quadtree of planar triangle pairs (simplify), within {TOLERANCE} m of the "
                   "locally graded DEM (crossing roads, public walks, Brickell Baywalk, MacArthur paths, Miami River south quay and Bayfront southwest plaza) "
                   "at every land sample outside a building "
                   "footprint; read per 4 m cell as two triangles split north-west to "
                   "south-east (shared ground.ts sampleTile), which is this surface exactly.",
        "tileM": TILE, "stepM": STEP, "samplesPerSide": N + 1, "scale": QUANT, "datum": "NAVD88 (metres), NOAA 2021 bare earth, 4 m cells",
        "tileIndex": "packet-local: world tile minus floor(MIAMI_ORIGIN / 256), so a move of the origin by whole tiles changes nothing here",
        "source": "NOAA 2021 Miami-Dade 2 ft bare-earth DEM, 4 m area-averaged mosaics (docs/miami-recreation/handoff-2/ground), InPort 76039, CC0 1.0",
        "licence": "CC0 1.0", "vintage": 2021,
        "bareEarth": "No bridge decks, ramps or other structures: those come from crossings.json (#1339), never from here.",
        "msl": f"land clamped to MSL_NAVD88 {msl} + {CLAMP_ABOVE_MSL} m; no land within {DILATE} samples sits at MSL_NAVD88 (sea level); "
               f"where the DEM says nothing (past its extents, or on land it clips out) the ground fades to the game's datum "
               f"(NAVD88 {ft['datum']:.3f}) over {FILL} samples (`noDem`, per tile: those samples)",
        "mslNavd88": msl, "mslSource": "tools/miami/py/msl.json (NOAA 8723214); shared frame.ts MSL_NAVD88",
        "dilateSamples": DILATE, "fillSamples": FILL, "generator": "tools/miami/py/ground.py",
        "sources": [{"id": g["id"], "file": g["file"], "sha256": g["sha"]} for g in grids],
        "areas": area_stats(grids, msl),
        "simplified": report,
        "stats": stats, "bytes": len(blob),
    }
    return bytes(blob), {"meta": meta, "tiles": index}, heights


def main():
    blob, idx, tiles = build()
    text = json.dumps(idx, separators=(",", ":"), sort_keys=True) + "\n"
    bin_path, json_path = OUT_DIR / "ground.bin", OUT_DIR / "ground.json"
    if "--check" in sys.argv:
        ok = bin_path.exists() and bin_path.read_bytes() == blob and json_path.read_text("utf-8") == text
        print("ground: up to date" if ok else "ground: STALE, run python3 ground.py")
        sys.exit(0 if ok else 1)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    bin_path.write_bytes(blob)
    json_path.write_text(text, "utf-8")
    m = idx["meta"]
    print(f"{m['stats']['tiles']} tiles, {len(blob) / 1e6:.2f} MB, stats {m['stats']}, surface {m['simplified']}")


if __name__ == "__main__":
    main()
