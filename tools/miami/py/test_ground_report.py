"""Run from tools/miami/py with python3 -m unittest test_ground_report."""
import csv
import unittest

from ground_report import Dem, HAND2, bridges


class BridgeEnds(unittest.TestCase):
    def test_both_ends_match_the_survey_controls(self):
        # The approach file independently records the nearest deck height for each end.
        with (HAND2 / "bridge-approaches.csv").open() as src:
            controls = list(csv.DictReader(src))
        rows = bridges(Dem())
        self.assertEqual(len(rows), 92)
        self.assertEqual(len(rows), len(controls))
        self.assertEqual(sum(row["deckEnd"] is None for row in rows), 14)
        for row, control in zip(rows, controls):
            with self.subTest(span=control["span_id"], end=control["end"]):
                self.assertEqual(row["end"], control["end"])
                for key, field in [("deckEnd", "nearest_deck_m_navd88"), ("deckMin", "deck_min_m_navd88")]:
                    self.assertEqual(row[key], float(control[field]) if control[field] else None)
