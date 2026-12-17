"""Exercise the in-place civic merge on disposable copies of the shared tables."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import codex_civic as civic
import frame


class CivicMergeTest(unittest.TestCase):
    def test_reimport_keeps_other_landmark_passes(self):
        doc = frame.load_placed(civic.OUT_FILE)
        table = json.loads(civic.LANDMARKS_FILE.read_text("utf-8"))
        rows = {row["key"]: row for row in table["items"]}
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
                    self.assertEqual(len(result), len(rows))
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
