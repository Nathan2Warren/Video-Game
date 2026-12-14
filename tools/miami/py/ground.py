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
cell or so off the DEM's edge), and past that sits at sea level. Land is clamped to MSL + 0.1 m (ticket criterion 4).

The shipped heights are not the raw samples but the DEM SIMPLIFIED (simplify): a quadtree per tile of squares (4 m to
256 m) each split on its north-west to south-east diagonal into two planes, within TOLERANCE of the DEM at every land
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
MARGIN = DILATE
CLAMP_ABOVE_MSL = 0.1


def frame_ts() -> dict[str, float]:
    """MSL_NAVD88 and SEA_Y from shared frame.ts: the one place they live."""
    text = (frame.ROOT / "packages/shared/src/world/miami/frame.ts").read_text("utf-8")
    msl = float(re.search(r"export const MSL_NAVD88 = (-?[\d.]+)", text).group(1))
    return {"msl": msl}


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


def build_tiles(grids, msl: float):
    tiles: dict[tuple[int, int], np.ndarray] = {}
    for g in grids:
        for key in tiles_of(g, MARGIN * STEP):
            t = lattice(g, *key)
            if not np.isfinite(t).any():
                continue
            if key in tiles:
                m = np.isnan(tiles[key])
                tiles[key][m] = t[m]
            else:
                tiles[key] = t
    floor = msl + CLAMP_ABOVE_MSL
    stats = {"tiles": 0, "samples": 0, "land": 0, "clamped": 0, "filledNear": 0}
    out = {}
    for key, t in sorted(tiles.items()):
        near, ring = (a[MARGIN:-MARGIN, MARGIN:-MARGIN] for a in dilate(t, DILATE))
        # fade the carried-out ground to sea level over the rings, so the shore has no cliff
        near = np.where(ring > 0, msl + (near - msl) * (1 - ring / (DILATE + 1)), near)
        t = t[MARGIN:-MARGIN, MARGIN:-MARGIN]
        land = np.isfinite(t)
        clamped = land & (t < floor)
        t = np.where(np.isfinite(near), np.maximum(near, floor), msl)
        stats["tiles"] += 1
        stats["samples"] += t.size
        stats["land"] += int(land.sum())
        stats["clamped"] += int(clamped.sum())
        stats["filledNear"] += int((np.isfinite(near) & ~land).sum())
        out[key] = (t, land)
    return out, stats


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


def simplify(tiles: dict, keep: dict):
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
    for (tx, tz), h in tiles.items():
        i0, j0 = (tx - tx0) * N, (tz - tz0) * N
        dem[j0:j0 + N + 1, i0:i0 + N + 1] = h
        mask[j0:j0 + N + 1, i0:i0 + N + 1] |= keep[tx, tz]
    dem = np.where(np.isnan(dem), 0.0, dem)
    # Cells of tiles outside the table are -1: no leaf, so they never pull a table tile's edge (the game puts them at the datum).
    lv = np.full((nz * N, nx * N), -1, np.int8)
    for tx, tz in tiles:
        i0, j0 = (tx - tx0) * N, (tz - tz0) * N
        lv[j0:j0 + N, i0:i0 + N] = LEVELS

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
        err = np.where(mask, np.abs(surf - dem), 0.0)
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
    kept = err[mask]
    report = {"leaves": int(leaves), "rounds": rounds, "toleranceM": TOLERANCE,
              "keptSamples": int(mask.sum()), "maxErrorM": round(float(kept.max()), 4),
              "meanErrorM": round(float(kept.mean()), 4), "p99ErrorM": round(float(np.quantile(kept, 0.99)), 4)}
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


def build():
    msl = frame_ts()["msl"]
    grids = read_grids()
    tiles, stats = build_tiles(grids, msl)
    keep_out = building_masks(tiles.keys())
    levels, heights, report = simplify({k: t for k, (t, _) in tiles.items()},
                                       {k: land & ~keep_out[k] for k, (_, land) in tiles.items()})
    blob, index = bytearray(), []
    for key in tiles:
        q = np.round(heights[key] / QUANT).astype(np.int64)
        enc = encode_tile(q)
        tx, tz = key
        index.append({"tx": tx - ORIGIN_TILE[0], "tz": tz - ORIGIN_TILE[1], "offset": len(blob), "bytes": len(enc),
                      "minQ": int(q.min()), "maxQ": int(q.max()), "leaves": leaf_bits(levels[key])})
        blob += enc
    meta = {
        "frame": "packet-local",
        "format": "ground.bin: per tile one raw-deflate blob of 65 x 65 zigzag-varint residuals (predictor left + up - up-left; "
                  "first row and column use the one neighbour; sample 0 against 0), row by row from the tile's north-west corner. "
                  "Value = q * scale metres NAVD88; game y = navd88ToGameY(value) (shared frame.ts) applied by the loader. "
                  "Each tile entry's `leaves` is its quadtree (leaf_bits): the heights are planar on each half of every leaf.",
        "surface": f"The DEM simplified to a crack-free quadtree of planar triangle pairs (simplify), within {TOLERANCE} m of the "
                   "DEM at every land sample outside a building footprint; read per 4 m cell as two triangles split north-west to "
                   "south-east (shared ground.ts sampleTile), which is this surface exactly.",
        "tileM": TILE, "stepM": STEP, "samplesPerSide": N + 1, "scale": QUANT, "datum": "NAVD88 (metres), NOAA 2021 bare earth, 4 m cells",
        "tileIndex": "packet-local: world tile minus floor(MIAMI_ORIGIN / 256), so a move of the origin by whole tiles changes nothing here",
        "source": "NOAA 2021 Miami-Dade 2 ft bare-earth DEM, 4 m area-averaged mosaics (docs/miami-recreation/handoff-2/ground), InPort 76039, CC0 1.0",
        "licence": "CC0 1.0", "vintage": 2021,
        "bareEarth": "No bridge decks, ramps or other structures: those come from crossings.json (#1339), never from here.",
        "msl": f"land clamped to MSL_NAVD88 {msl} + {CLAMP_ABOVE_MSL} m; no land within {DILATE} samples sits at MSL_NAVD88 (sea level)",
        "mslNavd88": msl, "mslSource": "tools/miami/py/msl.json (NOAA 8723214); shared frame.ts MSL_NAVD88",
        "dilateSamples": DILATE, "generator": "tools/miami/py/ground.py",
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
