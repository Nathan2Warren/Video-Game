"""Run from tools/miami/py with python3 -m unittest test_facades."""
import copy
import hashlib
import json
import unittest

import facades
import facade_sheet
import landmark_photos as photos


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
            if item["facade"]:
                item["photos"] = []
            if item.get("roofSource") == "lidar-2021 (footprint)":
                item["measuredRoofM"] = None
                item["measuredRoofYear"] = None
                item.pop("roofSource")
            if "podiumIds" in item:
                item["buildingId"] = item.pop("podiumIds")[0]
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

    def test_photo_metadata_and_view_preservation(self):
        source = facades.rows(facades.PHOTOS)
        linked = {(i["key"], p["url"]): p for i in self.items.values() if i["facade"] for p in i["photos"]}
        self.assertEqual(len(linked), len(source))
        # Digest of the 159 matching handoff-5b/photo-attribution-v3.csv rows at
        # ATTRIBUTION_PIN (landmark_id, photo_url, artist, licence, attribution_text).
        credits = sorted((k, u, p["artist"], p["licence"], p["attribution"]) for (k, u), p in linked.items())
        self.assertEqual(hashlib.sha256(json.dumps(credits).encode()).hexdigest(),
                         "e2760d2b3a4a547bf7c297dabc645e4261bd539f34d95a27c3cea0ba94f3b58a")
        for r in source:
            p = linked[r["landmark_id"], r["photo_url"]]
            self.assertEqual((p["artist"], p["licence"], p["metadataBasis"], p["confidence"], p["notes"]),
                             (r["artist"], r["licence"], r["metadata_basis"], r["confidence"], r["notes"] or None))
            if r["view"]:
                self.assertEqual((p["view"], p["viewBasis"]), (r["view"], r["view_basis"]))
            self.assertEqual(p["year"], int(r["year_taken"]) if r["year_taken"] else None)
        self.assertEqual(photos.stage({}, {"year": 2026, "usable": True, "notes": "Early reopening"}, ""),
                         ("reopening", "notes"))

    def test_rejects_unlicensed_links_and_incomplete_credits(self):
        p = self.items["1010-brickell"]["photos"][0]
        for licence in ["CC BY-NC 4.0", "CC BY-ND 3.0", "GFDL", "Fair use", "All rights reserved", "CC BY 9.0"]:
            with self.subTest(licence=licence), self.assertRaises(ValueError):
                photos.validate(dict(p, licence=licence))
        for key, value in [("url", "https://commons.wikimedia.org/wiki/Category:hotel"),
                           ("licenceUrl", "https://creativecommons.org/licenses/by-nc/2.0"),
                           ("licenceUrl", None), ("artist", " "), ("attribution", "")]:
            with self.subTest(field=key), self.assertRaises(ValueError):
                photos.validate({**p, key: value})

    def test_unexplained_high_roof_or_top_fails(self):
        for roof, top in [(150, None), (12, 150)]:
            with self.assertRaisesRegex(ValueError, "Unexplained"):
                facades.tall_footprints([], {"new": {"roofM": roof, "roofTopM": top}})

    def test_sheet_links_only_to_usable_files_and_escapes_labels(self):
        items = copy.deepcopy(self.doc["items"])
        items[0]["realName"] = "<img src=x>"
        sheet = facade_sheet.render(items, {})
        self.assertNotIn("<img", sheet)
        self.assertIn("&lt;img src=x&gt;", sheet)
        self.assertIn("?at=miami", sheet)
        self.assertEqual(sheet.count("<article "), len(items))
        self.assertEqual(sheet.count('class="file"'), sum(p["usable"] for i in items for p in i["photos"]))
        self.assertNotIn("File:Miamibeachrescue.jpg", sheet)
        self.assertIn("night · dusk", sheet)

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
