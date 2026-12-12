"""Run from tools/miami/py with python3 -m unittest test_facades."""
import copy
import json
import unittest

import facades


class Facades(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = json.loads(facades.LANDMARKS.read_text("utf-8"))
        cls.items = {l["key"]: l for l in cls.doc["items"]}

    def test_numeric_gaps_and_sources_by_landmark(self):
        for r in facades.rows(facades.FACADES):
            with self.subTest(key=r["landmark_id"]):
                l = self.items[r["landmark_id"]]
                f = l["facade"]
                for key, field in [("floors", "floors"), ("floorToFloorM", "floor_to_floor_m"),
                                   ("podiumHeightM", "podium_height_m"), ("roofReferenceM", "roof_reference_m")]:
                    self.assertEqual(f[key], float(r[field]) if r[field] else None)
                self.assertEqual(f["coloursHex"], r["main_colours_hex"].split() or None)
                self.assertEqual(f["confidence"], r["confidence"])
                self.assertEqual(f["identityBasis"], r["identity_basis"])
                self.assertEqual(f["notes"], r["notes"])
                self.assertEqual(l["appearanceProposal"], r["game_appearance_proposal"] or None)
                if r["observed_2026_status"]:
                    self.assertEqual(l["status2026"], r["observed_2026_status"])
                    self.assertEqual(set(l["statusSources"]), set(r["status_source_url"].split("|")))
                if any("/wiki/Category:" in r[k] for k in ["visual_source_url", "identity_source_url"]):
                    self.assertEqual(f["visualBasis"], "placeholder")

    def test_rebuild_is_lossless_for_photos_and_art(self):
        doc = copy.deepcopy(self.doc)
        for item in doc["items"]:
            item.pop("facade")
            item.pop("appearanceProposal")
            if item.get("roofSource") == "lidar-2021 (handoff-2)":
                item.pop("roofSource")
                item["measuredRoofM"] = None
                item["measuredRoofYear"] = None
        facades.apply(doc)
        self.assertEqual(doc, self.doc)
        facades.apply(doc)
        self.assertEqual(doc, self.doc)

    def test_conflicts_keep_existing_heights_and_are_reported(self):
        doc = copy.deepcopy(self.doc)
        for item in doc["items"]:
            if item["key"] == "clevelander":
                item["measuredRoofM"] = 19
            if item["key"] == "okan-tower":
                item["plannedHeightM"] = None
        facades.apply(doc)
        report = facades.register(doc, {}, "")
        self.assertIn("| clevelander | measuredRoofM | 19 | 20.68 |", report)
        self.assertEqual(facades.register(doc, {}, report), report)
        okan = next(x for x in doc["items"] if x["key"] == "okan-tower")
        self.assertEqual(okan["plannedHeightM"], 275.23)
        self.assertIsNone(okan["measuredRoofM"])
        self.assertIsNone(okan["publishedHeightM"])

    def test_missing_and_duplicate_keys_fail_the_join(self):
        doc = copy.deepcopy(self.doc)
        doc["items"].append(doc["items"][0])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            facades.apply(doc)
        doc["items"] = [item for item in self.doc["items"] if item["key"] != "colony"]
        with self.assertRaisesRegex(ValueError, "colony"):
            facades.apply(doc)
