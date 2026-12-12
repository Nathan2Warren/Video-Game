"""Run from tools/miami/py with python3 -m unittest test_seam_walls."""
import math
import unittest
from collections import Counter
from unittest.mock import Mock, call, patch

import seam_walls
import waterfront


LAND = [{"id": "ring", "points": [(0, 0), (100, 0), (100, 100), (0, 100)]}]


def wall(name, points, kind="seawall", ring="ring", crest=1.0):
    return dict(id=name, points=points, type=kind, shorelineId=ring, crestNavd88=crest,
                crestBasis="estimated", crestSource="rule:ring-median")


class SeawallSeams(unittest.TestCase):
    def test_corner_bisects_unit_normals_across_type_change(self):
        edges = [wall("shore", [(0, 3), (0, 0)], "natural", crest=None),
                 wall("wall", [(0, 0), (9, 0)])]
        dem = Mock()
        dem.at.return_value = 1.0
        counts, gaps = seam_walls._check(edges, LAND, dem)
        self.assertEqual(counts, dict(edges=1, vertices=2, passed=2, below=0, unchecked=0))
        self.assertEqual(gaps, [])
        x, z = dem.at.call_args_list[0].args
        self.assertAlmostEqual(x, math.sqrt(2))
        self.assertAlmostEqual(z, math.sqrt(2))
        self.assertEqual(dem.at.call_args_list[1], call(9, 2))

    def test_shared_corner_checks_both_crests_against_one_location(self):
        edges = [wall("left", [(0, 3), (0, 0)]), wall("top", [(0, 0), (9, 0)], crest=0.8)]
        dem = Mock()
        dem.at.return_value = 0.9
        counts, gaps = seam_walls._check(edges, LAND, dem)
        self.assertEqual(counts["vertices"], 4)
        self.assertEqual(dem.at.call_args_list[1], dem.at.call_args_list[2])
        self.assertEqual([row[:2] for row in gaps], [("top", 0), ("top", 1)])

    def test_inboard_trace_uses_landward_side_in_either_order(self):
        # Both sides are inside the shoreline at 2 m. A farther probe resolves the sign
        # without moving the DEM sample or looking at the seaward height.
        for points in ([(15, 5), (30, 5)], [(30, 5), (15, 5)]):
            dem = Mock()
            dem.at.return_value = 1.5
            edge = wall("trace", points, "quay", ring=None)
            counts, gaps = seam_walls._check([edge], LAND, dem)
            self.assertEqual(dem.at.call_args_list, [call(x, 7) for x, _ in points])
            self.assertEqual(counts["below"], 2)
            self.assertEqual(gaps[0], ("trace", 0, *points[0], 1.0, 1.5, 0.5, "estimated", "rule:ring-median", "below"))

    def test_step_uses_inclusive_length_fraction_and_keeps_tiny_gaps(self):
        edge = wall("cap", [(2, 0), (3, 0), (6, 0), (12, 0)], "bulkhead")
        edge["crestStep"] = dict(fromT=0.1, toT=0.4, crestNavd88=0.9999, crestBasis="measured",
                                 crestSource="delta-7c:cap")
        dem = Mock()
        dem.at.return_value = 1.0
        counts, gaps = seam_walls._check([edge], LAND, dem)
        self.assertEqual(counts["passed"], 2)
        self.assertEqual([g[1] for g in gaps], [1, 2])
        for row in gaps:
            self.assertAlmostEqual(row[6], 0.0001)
            self.assertEqual(row[7:], ("measured", "delta-7c:cap", "below"))

    def test_only_exact_quantized_sea_padding_is_unchecked(self):
        meta = {"msl": "land clamped to MSL_NAVD88 0.345 + 0.1 m", "scale": 0.125}
        dem = Mock()
        dem.at.side_effect = [0.375, math.nextafter(0.375, 1.0)]
        edge = wall("cap", [(5, 0), (6, 0)])
        with patch.object(waterfront, "load", return_value={"meta": meta}):
            counts, gaps = seam_walls._check([edge], LAND, dem)
        self.assertEqual(counts, dict(edges=1, vertices=2, passed=1, below=0, unchecked=1))
        self.assertEqual(gaps[0][1], 0)
        self.assertEqual(gaps[0][5:7], (None, None))
        self.assertEqual(gaps[0][-1], "sea-fill")

    def test_missing_evidence_never_passes(self):
        for name, z, crest, reason in (("off-grid", 0, 1, "no-dem"), ("outside", -3, 1, "outside-land"),
                                       ("ambiguous", 50, 1, "no-direction"), ("unmeasured", 0, None, "no-crest")):
            with self.subTest(name=name):
                dem = Mock()
                dem.at.return_value = None if name == "off-grid" else 0.1
                edge = wall(name, [(5, z), (6, z)], ring=None, crest=crest)
                counts, gaps = seam_walls._check([edge], LAND, dem)
                self.assertEqual(counts["unchecked"], 2)
                self.assertEqual([(g[6], g[-1]) for g in gaps], [(None, reason)] * 2)

    def test_shipped_hard_edges_and_packed_dem(self):
        edges = [e for e in waterfront.load(waterfront.OUT)["edges"] if e["type"] in waterfront.HARD]
        counts, gaps = seam_walls.audit()
        self.assertEqual(counts["edges"], len(edges))
        self.assertEqual(counts["vertices"], sum(len(e["points"]) for e in edges))
        self.assertEqual(counts["vertices"], counts["passed"] + len(gaps))
        self.assertEqual(counts["below"] + counts["unchecked"], len(gaps))
        self.assertEqual(Counter(row[-1] for row in gaps),
                         {"below": 681, "no-dem": 474, "outside-land": 12, "sea-fill": 226})
        rows = {row[:2]: row for row in gaps}
        self.assertEqual(len(rows), len(gaps))
        step = rows["sw-5c-venetian-057-010", 1]
        self.assertEqual(step[4], 0.842)
        self.assertAlmostEqual(step[5], 0.84797022)
        self.assertEqual(step[7], "measured")
        pilot = next(e for e in edges if e["crestSource"] == "h2-edge-top-control")
        self.assertEqual(pilot["crestNavd88"], 1.081)
        self.assertFalse(any(edge_id == pilot["id"] for edge_id, _ in rows))
