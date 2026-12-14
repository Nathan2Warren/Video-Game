"""Read the same bare-earth controls used by ground-pack.ts in NAVD88 metres.
Outside the packed extent, consult the supplemental 4 m NOAA rasters directly.
"""
from functools import lru_cache
import json
import hashlib
from pathlib import Path
import math
import zlib

import frame
import grid

GROUND = frame.OUT / "ground"
INDEX = json.loads((GROUND / "ground.json").read_text())
TILES = {(t["tx"], t["tz"]): t for t in INDEX["tiles"]}
META = INDEX["meta"]


@lru_cache(maxsize=64)
def heights(tx, tz):
    t = TILES[tx, tz]
    with (GROUND / "ground.bin").open("rb") as f:
        f.seek(t["offset"])
        data = zlib.decompress(f.read(t["bytes"]), -15)
    side = META["samplesPerSide"]
    out = []
    x = shift = 0
    for b in data:
        x |= (b & 127) << shift
        if b & 128:
            shift += 7
            continue
        row, col = divmod(len(out), side)
        pred = (out[-1] if col else 0) + (out[-side] if row else 0) - (out[-side-1] if row and col else 0)
        out.append(pred + ((x >> 1) ^ -(x & 1)))
        x = shift = 0
    if len(out) != side ** 2 or shift:
        raise ValueError("Truncated ground tile")
    return out


def ground_sample(x, z):
    wx, wz = frame.local_to_world(x, z)
    tx, tz = grid.tile_of_cell(*grid.cell_of(wx, wz))
    ox, oz = grid.tile_of_cell(*frame.origin_cell(frame.segment_at(z)))
    key = tx - ox, tz - oz
    if key in TILES:
        data = heights(*key)
        u, v = (wx - tx * grid.TILE) / META["stepM"], (wz - tz * grid.TILE) / META["stepM"]
        i, j = math.floor(u), math.floor(v)
        at = j * META["samplesPerSide"] + i

        # The game's sampling (shared ground.ts sampleTile): two flat triangles a cell, split north-west to south-east.
        fu, fv, side = u - i, v - j, META["samplesPerSide"]
        a, d = data[at], data[at + side + 1]
        y = a + (data[at + 1] - a) * fu + (d - data[at + 1]) * fv if fu >= fv else a + (data[at + side] - a) * fv + (d - data[at + side]) * fu
        packed = round(y * META["scale"], 3)
        # The pack uses sea level for cells without any terrain. These need a source check.
        if packed > frame.MSL_NAVD88 + 0.05:  # the pack holds sea level (MSL) where it has no terrain
            return packed, "ground.bin"

    import rasterio
    point = frame.local_to_utm(x, z)
    for path in sorted((frame.ROOT / frame.PACKET_DIR / "islands").glob("terrain-*-4m.tif")):
        with rasterio.open(path) as src:
            value = next(src.sample([point], indexes=1))[0]
            if value != src.nodata and math.isfinite(value):
                return round(float(value), 3), path.name
    from pyproj import Transformer
    source_xy = Transformer.from_crs(26917, 6438, always_xy=True).transform(*point)
    for path in source_tiles():
        with rasterio.open(path) as src:
            value = next(src.sample([source_xy], indexes=1))[0]
            if value != src.nodata and math.isfinite(value):
                return round(float(value) * 1200 / 3937, 3), path.name
    raise ValueError(f"Missing DEM coverage at {(x, z)}")


@lru_cache(maxsize=1)
def source_tiles():
    """Small, checksum-pinned NOAA DEM tiles for controls beyond the packed land field."""
    from urllib.request import urlopen
    source = json.loads(Path(__file__).with_name("profile-dem.json").read_text())
    folder = frame.CACHE / "profile-dem"
    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    for key, digest in source["sha256"].items():
        path = folder / f"{key}.tif"
        if path.exists():
            data = path.read_bytes()
        else:
            with urlopen(source["url"].format(tile=key), timeout=45) as response:
                data = response.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f"NOAA DEM changed: {key}")
        if not path.exists():
            path.write_bytes(data)
        paths.append(path)
    return paths
