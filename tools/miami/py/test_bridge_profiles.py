"""Run from tools/miami/py with python3 -m unittest test_bridge_profiles."""
import json
from pathlib import Path
import tempfile
import unittest

from pyproj import Transformer
import rasterio

import bridge_profiles
import frame
from profile_ground import source_tiles


class ProfileTests(unittest.TestCase):
    def test_missing_and_displaced_frame(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "wrong.geojson"
            for origin in [None, {"horizontal_crs": "EPSG:26917", "utm_origin_easting_m": frame.ORIGIN_E + 1,
                                  "utm_origin_northing_m": frame.ORIGIN_N}]:
                file.write_text(json.dumps({"features": [], "metadata": {"coordinate_frame": origin}}))
                with self.assertRaises(SystemExit):
                    bridge_profiles.read_geo(file)

    def test_source_dem_outside_ground_pack(self):
        crossings = json.loads((frame.OUT / "crossings.json").read_text())["crossings"]
        direct = [a for c in crossings for a in c["approachControls"] if a["groundSource"] != "ground.bin"]
        self.assertEqual(len(direct), 19)
        landings = [a for c in crossings for a in c["approaches"] if a["groundSource"] != "ground.bin"]
        self.assertEqual(len(landings), 15)
        transform = Transformer.from_crs(26917, 6438, always_xy=True)
        tiles = {p.name: p for p in source_tiles()}
        for r in direct + landings:
            if r["groundSource"].startswith("terrain-"):
                path = frame.ROOT / frame.PACKET_DIR / "islands" / r["groundSource"]
                with rasterio.open(path) as src:
                    row, col = src.index(*frame.local_to_utm(*r["outer"]))
                    value = src.read(1, window=((row, row + 1), (col, col + 1)))[0, 0]
                    self.assertNotEqual(value, src.nodata)
                    self.assertAlmostEqual(r["groundNavd88"], float(value), delta=0.001)
                continue
            with rasterio.open(tiles[r["groundSource"]]) as src:
                row, col = src.index(*transform.transform(*frame.local_to_utm(*r["outer"])))
                feet = src.read(1, window=((row, row + 1), (col, col + 1)))[0, 0]
                self.assertNotEqual(feet, src.nodata)
                self.assertAlmostEqual(r["demNavd88"], float(feet) * 1200 / 3937, delta=0.001)
                self.assertEqual(r["groundNavd88"] is None, r["demNavd88"] <= frame.MSL_NAVD88 + 0.05)

    def test_profiles_rebuild_exactly(self):
        doc = json.loads((frame.OUT / "crossings.json").read_text())
        self.assertEqual(bridge_profiles.build(doc["drivable"]), doc)
