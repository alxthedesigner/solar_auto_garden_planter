"""Unit tests for pests and visitors in planter zones ("sightings"): what Garden identification adds to a zone, and
how it counts in the Compare and Log tabs (planter_compare.py), plus the finds the Planter page can pick from (planter.py).

Run from commune_app/:  python3 -m unittest discover -s tests -v
"""

import datetime
import os
import shutil
import sys
import tempfile
import time
import unittest

os.environ["TZ"] = "UTC"
time.tzset()
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import planter  # noqa: E402
import planter_compare as pc  # noqa: E402

D = datetime.date
TODAY = D(2026, 6, 30)
SPAN = {"from": "2026-06-01", "to": "2026-06-30"}


class TempDir(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="sight-test-")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def see(self, **kw):
        rec = {"zone": 1, "name": "Aphids", "kind": "pest", "date": "2026-06-10", **kw}
        return pc.add(self.dir, "sighting", rec)

    def manual_zone_2(self):
        pc.set_zone_setup(self.dir, 2, "manual")

    def metrics(self, span=SPAN):
        return pc.metrics(pc.load(self.dir), {}, TODAY, span)

    def row(self, m, rid):
        return next(r for r in m["rows"] if r["id"] == rid)


# ------------------------------------------------------------------ the record
class SightingRecord(TempDir):
    def test_saved_with_every_field(self):
        p = pc.add(self.dir, "planting", {"crop": "Kale", "count": 4, "planted": "2026-05-01", "zone": 1})
        s = self.see(count=12, planting=p["id"], notes="under the leaves", find={"upload": "u1", "entry": "a-001"})
        self.assertEqual(s["zone"], 1)
        self.assertEqual(s["bed"], "auto")  # zone 1 is in the auto planter by default
        self.assertEqual((s["name"], s["kind"], s["count"], s["date"]), ("Aphids", "pest", 12, "2026-06-10"))
        self.assertEqual(s["planting"], p["id"])
        self.assertEqual(s["find"], {"upload": "u1", "entry": "a-001"})
        self.assertEqual(s["notes"], "under the leaves")
        self.assertEqual(pc.load(self.dir)["sightings"], [s])

    def test_bed_follows_the_zone(self):
        self.manual_zone_2()
        self.assertEqual(self.see(zone=2)["bed"], "manual")
        self.assertEqual(self.see(zone=1, bed="manual")["bed"], "auto")  # the zone decides, not what was sent

    def test_needs_a_zone_a_name_and_a_date(self):
        for bad, msg in (({"zone": None}, "Which zone"), ({"zone": 9}, "Which zone"), ({"name": "  "}, "What did you see"),
                         ({"date": "June"}, "When did you see it")):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, msg):
                self.see(**bad)
        self.assertEqual(pc.load(self.dir)["sightings"], [])

    def test_kind_count_and_find_defaults(self):
        s = self.see(kind="dragon", count="lots", find={"upload": "u1"})
        self.assertEqual(s["kind"], "pest")  # unknown kind: a pest
        self.assertEqual(s["count"], 1)      # unreadable count: one
        self.assertIsNone(s["find"])         # a link needs both the upload and the find
        self.assertEqual(s["planting"], "")
        for k in pc.SIGHTING_KINDS:
            self.assertEqual(self.see(kind=k)["kind"], k)

    def test_a_planting_that_isnt_there_is_dropped(self):
        self.assertEqual(self.see(planting="nope")["planting"], "")

    def test_edit_moves_bed_with_the_zone_and_keeps_the_find(self):
        self.manual_zone_2()
        s = self.see(find={"upload": "u1", "entry": "a-001"})
        e = pc.update(self.dir, "sighting", s["id"], {"zone": 2, "count": 3})
        self.assertEqual((e["zone"], e["bed"], e["count"]), (2, "manual", 3))
        self.assertEqual(e["find"], {"upload": "u1", "entry": "a-001"})
        self.assertEqual(e["name"], "Aphids")

    def test_moving_a_zone_to_the_other_bed_moves_its_sightings(self):
        s = self.see(zone=2)
        self.assertEqual(s["bed"], "auto")
        self.manual_zone_2()
        self.assertEqual(pc.load(self.dir)["sightings"][0]["bed"], "manual")

    def test_removing_a_planting_keeps_its_sightings(self):
        p = pc.add(self.dir, "planting", {"crop": "Kale", "count": 4, "planted": "2026-05-01", "zone": 1})
        s = self.see(planting=p["id"])
        pc.delete(self.dir, "planting", p["id"])
        left = pc.load(self.dir)["sightings"]
        self.assertEqual([x["id"] for x in left], [s["id"]])
        self.assertEqual(left[0]["planting"], "")

    def test_delete(self):
        s = self.see()
        pc.delete(self.dir, "sighting", s["id"])
        self.assertEqual(pc.load(self.dir)["sightings"], [])
        with self.assertRaisesRegex(ValueError, "isn't there"):
            pc.delete(self.dir, "sighting", s["id"])

    def test_through_act_like_the_page(self):
        r = pc.act(self.dir, {"action": "add", "kind": "sighting", "record": {"zone": 1, "name": "Slugs", "date": "2026-06-02"}})
        self.assertEqual(r["name"], "Slugs")
        pc.act(self.dir, {"action": "delete", "kind": "sighting", "id": r["id"]})
        self.assertEqual(pc.load(self.dir)["sightings"], [])


# ------------------------------------------------------------------ Compare rows
class SightingMetrics(TempDir):
    def test_blank_until_anything_is_logged(self):
        m = self.metrics()
        for rid in pc.SIGHTING_ROWS:
            r = self.row(m, rid)
            self.assertEqual((r["auto"], r["manual"], r["winner"]), (None, None, None), rid)
        self.assertEqual(m["score"], {"auto": 0, "manual": 0, "tie": 0})

    def test_counts_each_time_seen_per_bed_and_kind(self):
        self.manual_zone_2()
        self.see(zone=1, name="Aphids", count=40)      # many at once still count as one time seen
        self.see(zone=1, name="Deer", kind="animal")
        self.see(zone=2, name="Aphids")
        self.see(zone=2, name="Slugs")
        self.see(zone=2, name="Snails")
        self.see(zone=2, name="Powdery mildew", kind="disease")
        self.see(zone=1, name="Green algae", kind="algae")
        self.see(zone=2, name="Bindweed", kind="weed")
        self.see(zone=1, name="Ladybugs", kind="helpful")
        self.see(zone=1, name="Bees", kind="helpful")
        m = self.metrics()
        cells = lambda rid: (self.row(m, rid)["auto"], self.row(m, rid)["manual"])
        self.assertEqual(cells("pestSightings"), (2, 3))      # pests and plant-eating animals together
        self.assertEqual(cells("diseaseSightings"), (0, 1))
        self.assertEqual(cells("algaeSightings"), (1, 0))
        self.assertEqual(cells("weedSightings"), (0, 1))
        self.assertEqual(cells("helpfulSightings"), (2, 0))
        self.assertEqual(m["beds"]["auto"]["sightings"], 5)
        self.assertEqual(m["beds"]["manual"]["sightings"], 5)

    def test_fewer_problems_win_and_more_helpers_win(self):
        self.manual_zone_2()
        self.see(zone=2, name="Slugs")
        self.see(zone=1, name="Bees", kind="helpful")
        m = self.metrics()
        self.assertEqual(self.row(m, "pestSightings")["winner"], "auto")      # 0 vs 1: lower is better
        self.assertEqual(self.row(m, "helpfulSightings")["winner"], "auto")   # 1 vs 0: higher is better
        self.assertEqual(self.row(m, "algaeSightings")["winner"], "tie")      # both 0, once anything is logged
        res = next(x for x in m["results"] if x["id"] == "pestSightings")
        self.assertEqual((res["mine"], res["other"], res["diff"], res["winner"]), (0, 1, -1, "auto"))

    def test_only_the_period_counts(self):
        self.see(date="2026-05-31")
        self.see(date="2026-06-01")
        self.see(date="2026-06-30")
        self.see(date="2026-07-01")
        self.assertEqual(self.row(self.metrics(), "pestSightings")["auto"], 2)
        self.assertEqual(self.row(self.metrics("all"), "pestSightings")["auto"], 3)  # all time ends today: not July 1

    def test_rows_show_under_conditions_after_the_first_six(self):
        self.see()
        m = self.metrics()
        cond = [r["id"] for r in m["rows"] if r["cat"] == "conditions"]
        self.assertEqual(cond[6:9], ["pestSightings", "diseaseSightings", "algaeSightings"])  # inside the first 10 rows shown
        self.assertIn("weedSightings", cond)
        self.assertIn("helpfulSightings", cond)
        r = self.row(m, "pestSightings")
        self.assertEqual((r["name"], r["unit"], r["better"], r["source"]), ("Pests and animals spotted", "times", "lower", "logged"))

    def test_in_the_report(self):
        self.see()
        v = pc.view(self.dir, {}, today=TODAY, span=SPAN)
        csv = pc.report_csv(v)
        self.assertIn("Pests and animals spotted", csv)
        self.assertIn("Aphids · pest", csv)


# ------------------------------------------------------------------ Log tab and plant journey
class SightingLog(TempDir):
    def test_changelog_entry(self):
        p = pc.add(self.dir, "planting", {"crop": "Kale", "count": 4, "planted": "2026-05-01", "zone": 1})
        s = self.see(count=12, planting=p["id"])
        e = next(c for c in pc.changelog(pc.load(self.dir), None, {1: "Front"}) if c["kind"] == "sighting")
        self.assertEqual(e["kindLabel"], "Pest or visitor")
        self.assertEqual(e["text"], "Aphids · pest · 12 seen · on Kale")
        self.assertEqual(e["where"], "Zone 1 · Front · Auto planter")
        self.assertEqual((e["record"], e["rid"], e["zone"], e["bed"], e["pid"], e["date"]), ("sighting", s["id"], 1, "auto", p["id"], "2026-06-10"))

    def test_changelog_wording_per_kind(self):
        self.see(name="Bees", kind="helpful")
        self.see(name="Mildew", kind="disease")
        texts = {c["text"] for c in pc.changelog(pc.load(self.dir)) if c["kind"] == "sighting"}
        self.assertEqual(texts, {"Bees · helpful visitor", "Mildew · mold or disease"})

    def test_journey_counts_pests_on_the_plant_and_in_its_zone(self):
        p = pc.add(self.dir, "planting", {"crop": "Kale", "count": 4, "planted": "2026-05-01", "zone": 1})
        other = pc.add(self.dir, "planting", {"crop": "Lettuce", "count": 4, "planted": "2026-05-01", "zone": 1})
        self.see(planting=p["id"])                                     # on this plant: counts
        self.see(name="Deer", kind="animal")                           # in its zone, on no plant in particular: counts
        self.see(name="Mildew", kind="disease")                        # counts
        self.see(planting=other["id"])                                 # on another plant: doesn't
        self.see(name="Bees", kind="helpful")                          # helpful: doesn't
        self.see(name="Weeds", kind="weed")                            # not a pest: doesn't
        self.see(zone=2)                                               # another zone: doesn't
        self.see(date="2026-04-01")                                    # before it was planted: doesn't
        j = pc.journey(pc.load(self.dir), {}, p["id"], TODAY)
        self.assertEqual(j["me"]["pests"], 3)

    def test_view_lists_sightings_and_kinds(self):
        s = self.see()
        v = pc.view(self.dir, {}, today=TODAY, span=SPAN)
        self.assertEqual(v["sightings"], [s])
        self.assertEqual(list(v["sightingKinds"]), list(pc.SIGHTING_KINDS))


# ------------------------------------------------------------------ the finds the Planter page can pick from
def journal(*entries, upload="u1"):
    return {"uploads": [{"id": upload, "entries": list(entries)}]}


def find(eid, category, name, status="identified", captured="2026-06-01T10:00:00Z", **details):
    return {"id": eid, "category": category, "name": name, "status": status, "captured": captured, "details": details}


class GardenFinds(unittest.TestCase):
    def test_sighting_kind(self):
        k = planter.sighting_kind
        self.assertEqual(k("animal", "Aphid", {"pestToPlants": "Yes, sucks sap"}), "pest")
        self.assertEqual(k("animal", "Deer", {"pestToPlants": True}), "pest")
        self.assertEqual(k("animal", "Ladybug", {"pestToPlants": "No", "purposes": ["Pest control", "Learning"]}), "helpful")
        self.assertEqual(k("animal", "Robin", {"pestToPlants": "No"}), "animal")  # harmless, but not pest control
        self.assertEqual(k("animal", "Beetle", {}), "animal")                     # not known: an animal
        self.assertEqual(k("animal", "Mosquito larvae", {}), "algae")             # standing water problems go together
        self.assertEqual(k("plant", "Green algae", {}), "algae")
        self.assertEqual(k("fungus", "Turkey tail", {}), "disease")
        self.assertEqual(k("plant", "Powdery mildew", {}), "disease")
        self.assertEqual(k("plant", "Bindweed", {}), "weed")
        self.assertEqual(k("plant", "Yarrow", None), "weed")

    def test_plants_fungi_and_animals_newest_first(self):
        j = journal(find("a1", "animal", "Aphid", captured="2026-06-01T08:00:00Z", pestToPlants="Yes"),
                    find("f1", "fungus", "Gray mold", captured="2026-06-03T08:00:00Z"),
                    find("p1", "plant", "Bindweed", captured="2026-06-02T08:00:00Z"),
                    find("l1", "language", "Spanish"), find("h1", "hardware", "Raspberry Pi"))  # not garden finds
        out = planter.garden_finds(j)
        self.assertEqual([f["entry"] for f in out], ["f1", "p1", "a1"])
        self.assertEqual([f["kind"] for f in out], ["disease", "weed", "pest"])
        self.assertEqual(out[2], {"upload": "u1", "entry": "a1", "name": "Aphid", "scientific": None, "category": "animal",
                                  "captured": "2026-06-01T08:00:00Z", "identified": True, "kind": "pest"})

    def test_finds_that_still_need_identifying_can_be_added_too(self):
        guessed = find("a2", "animal", None, status="needs", captured="2026-06-05T08:00:00Z")
        guessed["candidates"] = [{"name": "Slug", "confidence": 0.4}, {"name": "Snail", "confidence": 0.3}]
        j = journal(guessed,
                    find("a3", "animal", "Cabbage worm", status="needs", captured="2026-06-04T08:00:00Z"),  # unsure name
                    find("p2", "plant", None, status="needs", captured="2026-06-03T08:00:00Z"),            # no idea
                    find("f2", "fungus", None, status="needs", captured="2026-06-02T08:00:00Z"))
        out = planter.garden_finds(j)
        self.assertEqual([(f["entry"], f["name"], f["identified"]) for f in out],
                         [("a2", "Slug", False), ("a3", "Cabbage worm", False),
                          ("p2", "Unknown plant", False), ("f2", "Unknown mold or fungus", False)])
        self.assertEqual([f["kind"] for f in out], ["animal", "animal", "weed", "disease"])

    def test_empty_journal(self):
        self.assertEqual(planter.garden_finds({}), [])
        self.assertEqual(planter.garden_finds({"uploads": [{"id": "u", "entries": []}]}), [])



class Resolved(TempDir):
    """"Resolved?" on Garden identification: how a problem in a zone ended, and whether what you did is working."""
    FIND = {"upload": "u1", "entry": "e1"}

    def test_marks_every_open_time_resolved_and_needs_a_remedy_when_fixed(self):
        self.see(find=self.FIND, date="2026-06-02")
        self.see(find=self.FIND, zone=2, date="2026-06-05")
        self.see(find=self.FIND, kind="helpful", name="Ladybugs")   # helpful visitors aren't problems
        with self.assertRaisesRegex(ValueError, "Pick what happened"):
            pc.resolve(self.dir, self.FIND, "")
        with self.assertRaisesRegex(ValueError, "Say what you did"):
            pc.resolve(self.dir, self.FIND, "fixed", "  ")
        with self.assertRaisesRegex(ValueError, "200 words or fewer \\(it's 201 now\\)"):
            pc.resolve(self.dir, self.FIND, "fixed", "word " * 201)
        self.assertEqual(pc.resolve(self.dir, self.FIND, "fixed", "Sprayed neem oil", "2026-06-20"), 2)
        s = pc.load(self.dir)["sightings"]
        self.assertEqual([x["resolved"] for x in s if x["kind"] == "pest"],
                         [{"date": "2026-06-20", "how": "fixed", "remedy": "Sprayed neem oil"}] * 2)
        self.assertIsNone(next(x for x in s if x["kind"] == "helpful").get("resolved"))
        with self.assertRaisesRegex(ValueError, "Nothing is open"):              # already resolved
            pc.resolve(self.dir, self.FIND, "own")

    def test_one_logged_by_hand_is_resolved_by_its_ids(self):
        a = self.see(name="Slugs")                                              # not from Garden ID: no find
        b = self.see(name="Slugs", date="2026-06-12")
        c = self.see(name="Slugs", zone=2)
        self.assertEqual(pc.resolve(self.dir, None, "loss", ids=[a["id"], b["id"]]), 2)
        left = {x["id"]: x.get("resolved") for x in pc.load(self.dir)["sightings"]}
        self.assertEqual(left[a["id"]]["how"], "loss")
        self.assertIsNone(left[c["id"]])

    def test_a_remedy_is_kept_only_when_you_fixed_it(self):
        self.see(find=self.FIND)
        pc.resolve(self.dir, self.FIND, "own", "ignored text", "2026-06-20")
        self.assertEqual(pc.load(self.dir)["sightings"][0]["resolved"], {"date": "2026-06-20", "how": "own", "remedy": ""})

    def test_compare_shows_how_often_you_fixed_it_and_the_log_lists_it(self):
        other = {"upload": "u1", "entry": "e2"}
        self.see(find=self.FIND)
        self.see(find=other, name="Slugs")
        self.see(name="Bindweed", kind="weed", find={"upload": "u1", "entry": "e3"})
        m = self.metrics()
        self.assertIsNone(self.row(m, "fixedShare")["auto"])                      # nothing has ended yet
        pc.resolve(self.dir, self.FIND, "fixed", "Hand-picked them at dusk", "2026-06-20")
        pc.resolve(self.dir, other, "loss", date="2026-06-21")
        m = self.metrics()
        self.assertEqual(self.row(m, "fixedShare")["auto"], 50)
        self.assertEqual(self.row(m, "lostShare")["auto"], 50)
        log = [c for c in pc.changelog(pc.load(self.dir)) if c["kind"] == "resolved"]
        self.assertEqual(sorted(c["text"] for c in log),
                         ["Aphids · fixed: Hand-picked them at dusk", "Slugs · never solved, ended in a loss"])


class HomePestCount(unittest.TestCase):
    """The landing page's Garden ID card counts pests with the same rule as the Garden ID page (gardenGroup)."""
    def test_is_pest(self):
        import offgrid
        pest = lambda cat, v: offgrid.is_pest({"category": cat, "details": {"pestToPlants": v}})
        self.assertTrue(pest("animal", "Yes, eats leaves"))
        self.assertTrue(pest("animal", True))
        self.assertTrue(pest("animal", ["yes", "to tomatoes"]))
        self.assertFalse(pest("animal", "No"))
        self.assertFalse(pest("animal", None))
        self.assertFalse(pest("plant", "yes"))
        self.assertFalse(offgrid.is_pest({"category": "animal"}))


if __name__ == "__main__":
    unittest.main()
