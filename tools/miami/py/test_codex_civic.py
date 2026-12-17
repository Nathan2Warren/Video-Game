"""Exercise the in-place civic merge on disposable copies of the shared tables."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import civic_sheet
import codex_civic as civic
import frame


class CivicEvidenceTest(unittest.TestCase):
    def test_restricted_pitch_drops_the_entire_range_and_note(self):
        row = {"floor_to_floor_source_url": "https://www.miamidade.gov/plan.pdf",
               "floor_to_floor_min_m": "3", "floor_to_floor_max_m": "5", "floor_to_floor_uncertainty_m": "1",
               "floor_to_floor_basis": "estimated", "floor_to_floor_notes": "Restricted measurement"}
        scrubbed = civic.scrub_row(row, "fixture", civic.Rejects())
        self.assertIsNone(civic.measure(scrubbed, "floor_to_floor"))
        self.assertFalse(scrubbed["floor_to_floor_notes"])

    def test_checks_source_ring_and_id_before_rounding(self):
        reader = Mock()
        reader.json.return_value = {"features": [{
            "properties": {"landmark_id": "fixture", "footprint_id": "sb-w1", "osm_way": "w1"},
            "geometry": {"coordinates": [[[0, 0], [0, 5], [5, 5], [5, 0], [0, 0]]]},
        }]}
        building = {"id": "sb-w1", "osm": "w1"}
        data = {"items": [building], "parts": []}
        for offset in (0.5, 0.5004):
            building["outline"] = [[x + civic.ORIGIN[0] + offset, z + civic.ORIGIN[1]]
                                   for x, z in [(0, 0), (0, 5), (5, 5), (5, 0)]]
            if offset == 0.5:
                self.assertEqual(civic.footprints(reader, data, civic.Rejects())[0]["deviationM"], 0.5)
            else:
                with self.assertRaisesRegex(ValueError, "limit"):
                    civic.footprints(reader, data, civic.Rejects())
        building["outline"] = [civic.frame.placed_pair(x, z) for x, z in [(0, 0), (0, 5), (5, 5), (5, 0)]]
        ring = reader.json.return_value["features"][0]["geometry"]["coordinates"][0]
        for offset in (0.5, 0.5004, 0.5049):
            ring[:] = [[x + offset, z] for x, z in [(0, 0), (0, 5), (5, 5), (5, 0), (0, 0)]]
            if offset == 0.5:
                self.assertEqual(civic.footprints(reader, data, civic.Rejects())[0]["deviationM"], 0.5)
            else:
                with self.assertRaisesRegex(ValueError, "limit"):
                    civic.footprints(reader, data, civic.Rejects())
        building["osm"] = "w2"
        with self.assertRaisesRegex(ValueError, "expected w1"):
            civic.footprints(reader, data, civic.Rejects())
        with self.assertRaisesRegex(ValueError, "Missing civic footprint"):
            civic.footprints(reader, {"items": [], "parts": []}, civic.Rejects())

    def test_palace_sheet_distinguishes_the_street_front_from_the_combined_roof(self):
        doc = json.loads(civic.OUT_FILE.read_text("utf-8"))
        landmarks = json.loads(civic.LANDMARKS_FILE.read_text("utf-8"))["items"]
        row = next(r for r in landmarks if r["key"] == "palace")
        facade = next(f for f in doc["facades"] if f["id"] == "palace")
        html = "".join(civic_sheet.card(row, facade, [], doc["photos"], ""))
        self.assertIn("Street frontage · 5.49 ± 0.25 m", html)
        self.assertIn("Combined roof P90 · 19.96 m", html)
        self.assertNotIn("Facade height · 19.96", html)


class CivicMergeTest(unittest.TestCase):
    def test_clean_civic_order_matches_shared_landmarks(self):
        rows = json.loads(civic.LANDMARKS_FILE.read_text("utf-8"))["items"]
        self.assertEqual([r["key"] for r in civic.landmark_items()],
                         [r["key"] for r in rows if r.get("origin") == "codex-civic"])

    def test_reimport_keeps_other_landmark_passes(self):
        doc = frame.load_placed(civic.OUT_FILE)
        table = json.loads(civic.LANDMARKS_FILE.read_text("utf-8"))
        rows = {row["key"]: row for row in table["items"]}
        original_buildings = civic.BUILDINGS_FILE.read_bytes()
        post = rows["miami-beach-post-office"]
        post.update(facade={"floors": 1}, appearanceProposal="existing")
        hall = rows["miami-beach-city-hall"]
        hall.update(facade=None, appearanceProposal=None, measuredRoofM=-1)
        with tempfile.TemporaryDirectory() as directory:
            buildings = Path(directory) / "buildings.json"
            landmarks = Path(directory) / "landmarks.json"
            shutil.copyfile(civic.BUILDINGS_FILE, buildings)
            landmarks.write_text(json.dumps(table), encoding="utf-8")
            fields = {landmarks.resolve(): frame.fields_of(civic.LANDMARKS_FILE)}
            with patch.multiple(civic, BUILDINGS_FILE=buildings, LANDMARKS_FILE=landmarks), \
                    patch.dict(frame.PLACED_FIELDS, fields):
                for _ in range(2):
                    civic.merge(doc)
                    result = json.loads(landmarks.read_text("utf-8"))["items"]
                    merged = {row["key"]: row for row in result}
                    self.assertEqual(buildings.read_bytes(), original_buildings)
                    self.assertEqual([row["key"] for row in result], list(rows))
                    self.assertEqual(list(merged[hall["key"]]), list(hall))
                    self.assertEqual(merged[post["key"]], post)
                    for key, row in rows.items():
                        if row.get("siteSource") == "osm-outline":
                            self.assertEqual(merged[key]["site"], row["site"], key)
                        self.assertEqual(merged[key]["photos"], row["photos"], key)
                    self.assertIsNone(merged[hall["key"]]["facade"])
                    self.assertIsNone(merged[hall["key"]]["appearanceProposal"])
                    self.assertEqual(merged[hall["key"]]["measuredRoofM"], 17.13)


if __name__ == "__main__":
    unittest.main()
