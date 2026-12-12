"""Regression checks for the #1217 bridge seam register, independent of which bridge branch is checked out."""
import csv
from pathlib import Path
import unittest
from unittest.mock import Mock

from seam_audit import compare, ramps, OUT, INPUT


class TestLandings(unittest.TestCase):
    def test_signed_threshold_in_both_directions(self):
        terrain = Mock()
        terrain.at.return_value = 1.0
        for h, wanted in [(1.3, "within tolerance"), (0.7, "within tolerance"), (1.301, "step"), (0.699, "step")]:
            result = compare(terrain, dict(outer=[7, 2], groundNavd88=h))
            self.assertEqual(result[-1], wanted)
            self.assertAlmostEqual(result[-2], h - 1.0)
        terrain.at.assert_called_with(7, 2)

    def test_never_treats_missing_ground_or_continuous_decks_as_zero(self):
        terrain = Mock()
        terrain.at.return_value = None
        landing = dict(outer=[1, 2], groundNavd88=0.0)
        self.assertEqual(compare(terrain, landing)[-2:], (None, "outside packed DEM"))
        landing.update(groundNavd88=None, joinKind="continuous-deck", continuationNavd88=1.5)
        self.assertEqual(compare(terrain, landing)[2:], (1.5, None, None, "over water"))
        with self.assertRaisesRegex(ValueError, "physical profiles"):
            ramps({"crossings": [{"carriageways": []}]}, terrain)

    def test_every_source_end_occurs_once_and_maps_to_the_correct_landing(self):
        def read(path: Path):
            with path.open(encoding="utf-8", newline="") as f:
                return list(csv.DictReader(f))
        rows = read(OUT / "approaches.csv")
        self.assertCountEqual([(p["span_id"], p["source_end"]) for p in rows],
                              [(p["span_id"], p["end"]) for p in read(INPUT)])
        effective = {(p["structure"], p["end"]): p for p in read(OUT / "landings.csv")}
        self.assertTrue(any(p["physical_end"] == "end" and p["source_end"] == "start" for p in rows))
        for row in rows:
            if row["physical_end"] == "interior":
                self.assertEqual(row["result"], "internal deck join")
                continue
            point = effective[row["structure"], row["physical_end"]]
            for key in ("x", "z", "top_navd88", "dem_navd88", "delta_m", "result"):
                self.assertEqual(row[key], point[key])


if __name__ == "__main__":
    unittest.main()
