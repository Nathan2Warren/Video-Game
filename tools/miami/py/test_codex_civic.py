"""Exercise the in-place civic merge on disposable copies of the shared tables."""
import csv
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

    def test_reviewed_rows_match_the_register_and_reject_conflicting_evidence(self):
        doc = json.loads(civic.OUT_FILE.read_text("utf-8"))
        sites = {fp["landmark"] for fp in doc["footprints"]}
        register = civic.SITE_PHOTOS.relative_to(frame.ROOT).as_posix()
        existing = {(p["landmark"], p["url"]): p for p in doc["photos"] if p["register"] != register}
        added = {(p["landmark"], p["url"]): p for p in doc["photos"] if p["register"] == register}
        rows = civic.reviewed_photos(sites, existing)
        self.assertEqual(len(rows), len(added))
        for row in rows:
            photo = added[row["landmark_id"], row["photo_url"]]
            for src, dst in (("notes", "notes"), ("source_date", "sourceDate"), ("licence_url", "licenceUrl"),
                             ("artist", "author"), ("attribution_text", "attribution"), ("use", "use"), ("view", "view")):
                self.assertEqual(row[src], photo[dst])
            self.assertEqual(photo["scope"], "site")
            self.assertEqual(row["people"], photo.get("people", ""))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            civic.reviewed_photos(sites, added)
        flickr = next(row for row in rows if "www.flickr.com" in row["photo_url"])
        alias = "https://www.flickr.com/photos/alias/" + flickr["photo_url"].rstrip("/").split("/")[-1]
        with self.assertRaisesRegex(ValueError, "duplicate"):
            civic.reviewed_photos(sites, {(flickr["landmark_id"], alias): {}})
        with tempfile.TemporaryDirectory() as tmp, patch.object(civic, "SITE_PHOTOS", Path(tmp) / "test.csv"):
            for change in ({"licence": "CC BY-NC 4.0"}, {"licence_url": "https://example.com"},
                           {"landmark_id": "adjacent-hotel"}, {"year_taken": "1900"}, {"verified_http": "404"},
                           {"people": "visitor", "use": "reference-only"}, {"source_date": "2099-01-01"}, {"image_url": "https://example.com/raw.jpg"},
                           {"photo_url": "https://example.com/image", "source_url": "https://example.com/image"}):
                with self.subTest(change=change):
                    with civic.SITE_PHOTOS.open("w", encoding="utf-8", newline="") as stream:
                        writer = csv.DictWriter(stream, fieldnames=rows[0])
                        writer.writeheader()
                        writer.writerow(rows[0] | change)
                    with self.assertRaises(ValueError):
                        civic.reviewed_photos(sites, {})

    def test_combined_selection_counts_only_distinct_eligible_site_links(self):
        doc = json.loads(civic.OUT_FILE.read_text("utf-8"))
        keys = {fp["landmark"] for fp in doc["footprints"]}
        rows = [r for r in json.loads(civic.LANDMARKS_FILE.read_text("utf-8"))["items"] if r["key"] in keys]
        with tempfile.TemporaryDirectory() as tmp:
            civic_sheet.write_selection(Path(tmp), doc["photos"], rows)
            path = Path(tmp) / "photos/landmark-photos-additions.csv"
            self.assertEqual(path.read_bytes(), (frame.DOCS / "civic/photos" / path.name).read_bytes())
            with path.open(encoding="utf-8") as stream:
                selection = list(csv.DictReader(stream))
        self.assertEqual({p["landmark_id"] for p in selection}, keys)
        for key in keys:
            photos = [p for p in selection if p["landmark_id"] == key]
            self.assertIn(len(photos), range(3, 6))
            views = {p["view"] for p in photos}
            self.assertIn("front", views, key)
            self.assertTrue(views & {"side", "corner"}, key)
            self.assertEqual(len(photos), len({p["photo_url"] for p in photos}))
            for photo in photos:
                self.assertTrue(all(photo.values()), photo)
                self.assertIn(photo["view"], ("front", "corner", "side", "night", "detail", "aerial"))
                self.assertNotIn("mapillary", photo["photo_url"])
        self.assertTrue(any(p["landmark_id"] == "perez-art-museum" and p["view"] == "night"
                            and "link-only" in p["notes"] for p in selection))

    def test_palace_sheet_distinguishes_the_street_front_from_the_combined_roof(self):
        doc = json.loads(civic.OUT_FILE.read_text("utf-8"))
        landmarks = json.loads(civic.LANDMARKS_FILE.read_text("utf-8"))["items"]
        row = next(r for r in landmarks if r["key"] == "palace")
        facade = next(f for f in doc["facades"] if f["id"] == "palace")
        html = "".join(civic_sheet.card(row, facade, [], doc["photos"], ""))
        self.assertIn("Street frontage · 5.49 ± 0.25 m", html)
        self.assertIn("Combined roof P90 · 19.96 m", html)
        self.assertNotIn("Facade height · 19.96", html)
        self.assertIn("2026-01-28", html)
        self.assertIn("Congress blade", html)
        self.assertIn("link-only", html)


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
