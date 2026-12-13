"""Unit tests for planter_compare.py: the auto planter vs. normal garden comparison.

Run from commune_offline_community_suite/:  python3 -m unittest discover -s tests -v
(or tests/run_tests.sh, which also runs the API and browser tests).
"""

import datetime
import json
import math
import os
import shutil
import statistics
import sys
import tempfile
import time
import unittest

os.environ["TZ"] = "UTC"  # sensor readings are grouped by local day: pin it so the tests give the same answer anywhere
time.tzset()
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import planter_compare as pc  # noqa: E402

D = datetime.date
GAL = pc.ML_PER_GAL


class TempDir(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="cmp-test-")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def row(self, m, rid):
        return next(r for r in m["rows"] if r["id"] == rid)


# ------------------------------------------------------------------ crops and stages
class Crops(unittest.TestCase):
    def test_crop_key_matches_names_people_type(self):
        self.assertEqual(pc.crop_key("Lettuce"), "lettuce")
        self.assertEqual(pc.crop_key("tomatoes"), "tomato")
        self.assertEqual(pc.crop_key("Cherry tomatoes"), "tomato")
        self.assertEqual(pc.crop_key("beans"), "bean")
        self.assertEqual(pc.crop_key("Green onions"), "green onion")  # the longer name wins over "onion"
        self.assertEqual(pc.crop_key("Romaine lettuce"), "lettuce")
        self.assertIsNone(pc.crop_key("dragonfruit"))
        self.assertIsNone(pc.crop_key(""))
        self.assertIsNone(pc.crop_key(None))

    def test_crop_info_uses_your_price(self):
        self.assertEqual(pc.crop_info("lettuce")["price"], 2.50)
        self.assertTrue(pc.crop_info("lettuce")["known"])
        self.assertEqual(pc.crop_info("lettuce", {"prices": {"lettuce": 4.0}})["price"], 4.0)
        self.assertEqual(pc.crop_info("Romaine lettuce", {"prices": {"lettuce": 4.0}})["price"], 4.0)  # by the crop it matches
        self.assertEqual(pc.crop_info("romaine lettuce", {"prices": {"romaine lettuce": 5.0, "lettuce": 4.0}})["price"], 5.0)
        unknown = pc.crop_info("dragonfruit")
        self.assertFalse(unknown["known"])
        self.assertEqual(unknown["servingLb"], pc.GENERIC_CROP["servingLb"])
        self.assertEqual(pc.crop_info("dragonfruit", {"prices": {"dragonfruit": 9}})["price"], 9)

    def test_expected_stage_from_seed(self):
        p = {"crop": "tomato", "planted": "2026-01-01", "startedAs": "seed"}  # sprout 7, harvest 100 days, a fruiting crop
        at = lambda days: pc.expected_stage(p, D(2026, 1, 1) + datetime.timedelta(days=days))
        self.assertEqual(at(-3), "seed")
        self.assertEqual(at(0), "seed")
        self.assertEqual(at(6), "seed")
        self.assertEqual(at(7), "sprout")
        self.assertEqual(at(13), "sprout")
        self.assertEqual(at(20), "seedling")
        self.assertEqual(at(40), "sapling")
        self.assertEqual(at(70), "adult")
        self.assertEqual(at(85), "flowering")
        self.assertEqual(at(100), "harvesting")
        self.assertEqual(at(300), "harvesting")

    def test_expected_stage_leafy_crop_skips_flowering(self):
        p = {"crop": "lettuce", "planted": "2026-01-01", "startedAs": "seed"}  # harvest 45 days, not a fruiting crop
        self.assertEqual(pc.expected_stage(p, D(2026, 2, 10)), "adult")  # day 40 of 45
        self.assertEqual(pc.expected_stage(p, D(2026, 2, 15)), "harvesting")

    def test_expected_stage_from_seedling(self):
        p = {"crop": "tomato", "planted": "2026-01-01", "startedAs": "seedling"}  # 70 days from transplant
        self.assertEqual(pc.expected_stage(p, D(2025, 12, 30)), "seedling")
        self.assertEqual(pc.expected_stage(p, D(2026, 1, 11)), "seedling")
        self.assertEqual(pc.expected_stage(p, D(2026, 1, 31)), "sapling")
        self.assertEqual(pc.expected_stage(p, D(2026, 3, 11)), "flowering")
        self.assertEqual(pc.expected_stage(p, D(2026, 3, 12)), "harvesting")

    def test_expected_harvest(self):
        self.assertEqual(pc.expected_harvest({"crop": "lettuce", "planted": "2026-01-01", "startedAs": "seed"}), "2026-02-15")
        self.assertEqual(pc.expected_harvest({"crop": "tomato", "planted": "2026-01-01", "startedAs": "seedling"}), "2026-03-12")


# ------------------------------------------------------------------ what's typed in
class Cleaning(TempDir):
    def test_planting_needs_bed_crop_count_and_date(self):
        ok = {"bed": "auto", "crop": "Kale", "count": 6, "planted": "2026-05-01"}
        for bad, msg in (({"bed": "porch"}, "Pick which bed"), ({"crop": " "}, "Type the crop"), ({"count": 0}, "How many"),
                         ({"count": 2.5}, "How many"), ({"count": "lots"}, "How many"), ({"planted": "May 1"}, "When was it planted")):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, msg):
                pc.add(self.dir, "planting", {**ok, **bad})
        p = pc.add(self.dir, "planting", ok)
        self.assertEqual((p["stage"], p["startedAs"], p["losses"]), ("seed", "seed", []))
        self.assertEqual(p["stages"], [{"stage": "seed", "date": "2026-05-01"}])
        p2 = pc.add(self.dir, "planting", {**ok, "startedAs": "seedling", "count": "4"})
        self.assertEqual((p2["stage"], p2["count"]), ("seedling", 4))

    def test_harvest_from_a_planting_takes_its_bed_and_crop(self):
        p = pc.add(self.dir, "planting", {"bed": "manual", "crop": "Beans", "count": 6, "planted": "2026-05-01"})
        h = pc.add(self.dir, "harvest", {"bed": "auto", "planting": p["id"], "date": "2026-07-01", "lb": "1.5"})
        self.assertEqual((h["bed"], h["crop"], h["lb"]), ("manual", "Beans", 1.5))
        with self.assertRaisesRegex(ValueError, "isn't in the list"):
            pc.add(self.dir, "harvest", {"planting": "nope", "date": "2026-07-01", "lb": 1})
        with self.assertRaisesRegex(ValueError, "Which crop"):
            pc.add(self.dir, "harvest", {"bed": "auto", "date": "2026-07-01", "lb": 1})
        for lb in (0, -1, "", None, 20000):
            with self.subTest(lb=lb), self.assertRaisesRegex(ValueError, "How many pounds"):
                pc.add(self.dir, "harvest", {"bed": "auto", "crop": "kale", "date": "2026-07-01", "lb": lb})

    def test_water_source_defaults_to_the_beds(self):
        self.assertEqual(pc.add(self.dir, "water", {"bed": "auto", "date": "2026-06-01", "gal": 1})["source"], "rain")
        self.assertEqual(pc.add(self.dir, "water", {"bed": "manual", "date": "2026-06-01", "gal": 1})["source"], "city")
        self.assertEqual(pc.add(self.dir, "water", {"bed": "manual", "date": "2026-06-01", "gal": 1, "source": "well"})["source"], "well")
        self.assertEqual(pc.add(self.dir, "water", {"bed": "manual", "date": "2026-06-01", "gal": 1, "source": ""})["source"], "city")
        with self.assertRaisesRegex(ValueError, "gallons"):
            pc.add(self.dir, "water", {"bed": "manual", "date": "2026-06-01", "gal": 0})

    def test_labor(self):
        r = pc.add(self.dir, "labor", {"bed": "auto", "date": "2026-06-01", "minutes": 15, "task": "juggling"})
        self.assertEqual((r["task"], r["minutes"]), ("other", 15))
        for m in (0, 1441, None):
            with self.subTest(m=m), self.assertRaisesRegex(ValueError, "minutes"):
                pc.add(self.dir, "labor", {"bed": "auto", "date": "2026-06-01", "minutes": m})

    def test_check_water_answers_count_only_when_the_water_was_looked_at(self):
        c = pc.add(self.dir, "check", {"bed": "auto", "date": "2026-06-01", "ph": "6.5", "algae": True, "larvae": True, "pests": "on"})
        self.assertEqual((c["algae"], c["larvae"], c["waterChecked"], c["pests"], c["ph"]), (False, False, False, True, 6.5))
        c = pc.add(self.dir, "check", {"bed": "auto", "date": "2026-06-01", "waterChecked": True, "algae": True})
        self.assertEqual((c["algae"], c["larvae"]), (True, False))
        c = pc.add(self.dir, "check", {"bed": "auto", "date": "2026-06-01", "ph": 15, "moisture": 101})
        self.assertEqual((c["ph"], c["moisture"]), (None, None))  # out of range: left out rather than stored wrong

    def test_cost_lifespan_defaults(self):
        base = {"bed": "auto", "date": "2026-06-01", "item": "x", "amount": 10}
        self.assertEqual(pc.add(self.dir, "cost", base)["lifespanYears"], 5.0)
        self.assertEqual(pc.add(self.dir, "cost", {**base, "kind": "replacement"})["lifespanYears"], 1.0)
        self.assertIsNone(pc.add(self.dir, "cost", {**base, "kind": "supplies", "lifespanYears": 3})["lifespanYears"])
        self.assertEqual(pc.add(self.dir, "cost", {**base, "lifespanYears": 8})["lifespanYears"], 8)
        self.assertEqual(pc.add(self.dir, "cost", {**base, "date": ""})["date"], datetime.date.today().isoformat())
        with self.assertRaisesRegex(ValueError, "What was bought"):
            pc.add(self.dir, "cost", {**base, "item": ""})
        with self.assertRaisesRegex(ValueError, "How much"):
            pc.add(self.dir, "cost", {**base, "amount": "free"})

    def test_household(self):
        ok = {"label": "Family A", "month": "2026-06", "group": "auto", "skippedMeals": 2}
        r = pc.add(self.dir, "household", ok)
        self.assertEqual((r["skippedMeals"], r["storeTrips"], r["worried"]), (2, None, False))
        for bad, msg in (({"group": "x"}, "Pick how this family"), ({"label": ""}, "family a code"), ({"month": "June"}, "Which month"),
                         ({"skippedMeals": None}, "at least one number"), ({"month": "2026-13"}, "Which month")):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, msg):
                pc.add(self.dir, "household", {**ok, **bad})

    def test_material(self):
        m = pc.add(self.dir, "material", {"part": "Funnel", "status": "maybe"})
        self.assertEqual(m["status"], "unknown")
        with self.assertRaisesRegex(ValueError, "Name the part"):
            pc.add(self.dir, "material", {"part": ""})

    def test_not_a_record(self):
        with self.assertRaisesRegex(ValueError, "Nothing to save"):
            pc.add(self.dir, "labor", "hello")
        with self.assertRaisesRegex(ValueError, "Unknown kind"):
            pc.add(self.dir, "dance", {})

    def test_settings(self):
        s = pc.clean_settings({"moistureLow": 90, "moistureHigh": 30, "phLow": "x", "lastSpringFrost": "13-40", "firstFallFrost": "11-01",
                               "from": "2026-09-01", "to": "2026-06-01", "prices": {" Lettuce ": "3.5", "kale": "free", "": 2},
                               "householdSize": 3, "bulkUnitCost": "", "laborRate": -5})
        self.assertEqual((s["moistureLow"], s["moistureHigh"]), (30, 90))
        self.assertEqual(s["phLow"], pc.DEFAULT_SETTINGS["phLow"])
        self.assertEqual((s["lastSpringFrost"], s["firstFallFrost"]), ("04-15", "11-01"))
        self.assertEqual((s["from"], s["to"]), ("2026-06-01", "2026-09-01"))
        self.assertEqual(s["prices"], {"lettuce": 3.5})
        self.assertEqual((s["householdSize"], s["bulkUnitCost"], s["laborRate"]), (3, None, 15.0))
        self.assertEqual(pc.clean_settings(None), pc.clean_settings({}))
        self.assertEqual(pc.clean_settings({"lastSpringFrost": "02-29"})["lastSpringFrost"], "02-29")

    def test_beds(self):
        b = pc.clean_beds([{"bed": "auto", "zones": [1]}, {"bed": "manual", "zones": [2, "3", 9, 0, 2], "areaSqFt": "8", "name": " Back bed "}])
        self.assertEqual([x["bed"] for x in b], ["auto", "manual"])
        self.assertEqual((b[1]["zones"], b[1]["areaSqFt"], b[1]["name"]), ([2, 3], 8, "Back bed"))
        self.assertEqual(b[0], {**pc.DEFAULT_BEDS[0], "zones": [1]})
        self.assertEqual(pc.clean_beds([{"bed": "manual", "name": "x"}])[0], pc.DEFAULT_BEDS[0])  # a bed left out keeps its defaults
        with self.assertRaisesRegex(ValueError, "Zone 2 can't measure both"):
            pc.clean_beds([{"bed": "auto", "zones": [1, 2]}, {"bed": "manual", "zones": [2]}])
        with self.assertRaisesRegex(ValueError, "one soil temperature probe"):
            pc.clean_beds([{"bed": "auto", "soilProbe": True}, {"bed": "manual", "soilProbe": True, "zones": []}])
        self.assertEqual(pc.clean_beds("junk"), pc.clean_beds(pc.DEFAULT_BEDS))


# ------------------------------------------------------------------ storing and changing records
class Storage(TempDir):
    def test_new_file_has_defaults_and_the_parts_list(self):
        d = pc.load(self.dir)
        self.assertEqual(d["beds"], pc.DEFAULT_BEDS)
        self.assertEqual([m["part"] for m in d["materials"]], pc.DEFAULT_MATERIALS)
        self.assertEqual(d["grants"], {g["id"]: False for g in pc.GRANTS})
        for k in ("plantings", "harvests", "water", "labor", "checks", "costs", "households"):
            self.assertEqual(d[k], [])

    def test_corrupt_file_reads_as_empty(self):
        with open(os.path.join(self.dir, pc.FILE), "w") as f:
            f.write("{not json")
        self.assertEqual(pc.load(self.dir)["plantings"], [])
        with open(os.path.join(self.dir, pc.FILE), "w") as f:
            json.dump({"beds": [{"bed": "auto", "zones": [1]}, {"bed": "manual", "zones": [1]}], "plantings": [{"no": "id"}]}, f)
        d = pc.load(self.dir)
        self.assertEqual((d["beds"], d["plantings"]), (pc.DEFAULT_BEDS, []))

    def test_removed_parts_stay_removed(self):
        first = pc.load(self.dir)["materials"][0]
        pc.delete(self.dir, "material", first["id"])
        self.assertNotIn(first["part"], [m["part"] for m in pc.load(self.dir)["materials"]])

    def test_add_update_delete(self):
        r = pc.add(self.dir, "labor", {"bed": "auto", "date": "2026-06-01", "minutes": 10})
        u = pc.update(self.dir, "labor", r["id"], {"minutes": 25})
        self.assertEqual((u["id"], u["minutes"], u["bed"]), (r["id"], 25, "auto"))
        self.assertEqual(pc.load(self.dir)["labor"], [u])
        pc.delete(self.dir, "labor", r["id"])
        self.assertEqual(pc.load(self.dir)["labor"], [])
        with self.assertRaisesRegex(ValueError, "isn't there"):
            pc.delete(self.dir, "labor", r["id"])
        with self.assertRaisesRegex(ValueError, "isn't there"):
            pc.update(self.dir, "labor", "missing", {})

    def test_update_keeps_fields_not_sent(self):
        c = pc.add(self.dir, "check", {"bed": "manual", "date": "2026-06-01", "ph": 6.2, "pests": True})
        u = pc.update(self.dir, "check", c["id"], {"ec": 1.1})
        self.assertEqual((u["ph"], u["ec"], u["pests"]), (6.2, 1.1, True))
        h = pc.add(self.dir, "household", {"label": "A", "month": "2026-06", "group": "auto", "storeTrips": 4})
        self.assertEqual(pc.update(self.dir, "household", h["id"], {"skippedMeals": 1})["storeTrips"], 4)

    def test_planting_changes_follow_to_its_harvests(self):
        p = pc.add(self.dir, "planting", {"bed": "auto", "crop": "kale", "count": 3, "planted": "2026-05-01"})
        h = pc.add(self.dir, "harvest", {"planting": p["id"], "date": "2026-06-20", "lb": 1})
        pc.update(self.dir, "planting", p["id"], {"bed": "manual", "crop": "Chard"})
        got = pc.load(self.dir)["harvests"][0]
        self.assertEqual((got["bed"], got["crop"]), ("manual", "Chard"))
        pc.delete(self.dir, "planting", p["id"])
        got = pc.load(self.dir)["harvests"]
        self.assertEqual((len(got), got[0]["planting"], got[0]["crop"], got[0]["id"]), (1, "", "Chard", h["id"]))

    def test_stages(self):
        p = pc.add(self.dir, "planting", {"bed": "auto", "crop": "kale", "count": 3, "planted": "2026-05-01"})
        p = pc.next_stage(self.dir, p["id"], "2026-05-08")
        self.assertEqual(p["stage"], "sprout")
        p = pc.set_stage(self.dir, p["id"], "adult", "2026-06-10")
        self.assertEqual([s["stage"] for s in p["stages"]], ["seed", "sprout", "adult"])  # seedling and sapling skipped: no dates
        p = pc.set_stage(self.dir, p["id"], "sprout", "2026-05-09")  # moving back replaces its date and clears later stages
        self.assertEqual([s["stage"] for s in p["stages"]], ["seed", "sprout"])
        self.assertEqual(p["stages"][1]["date"], "2026-05-09")
        self.assertEqual(p["stage"], "sprout")
        pc.set_stage(self.dir, p["id"], "harvesting", note="first leaves picked")
        self.assertEqual(pc.load(self.dir)["plantings"][0]["stages"][-1]["note"], "first leaves picked")
        with self.assertRaisesRegex(ValueError, "already at its last stage"):  # harvesting is the last stage
            pc.next_stage(self.dir, p["id"])
        with self.assertRaisesRegex(ValueError, "before it was planted"):
            pc.set_stage(self.dir, p["id"], "adult", "2026-04-01")
        with self.assertRaisesRegex(ValueError, "Pick a stage"):
            pc.set_stage(self.dir, p["id"], "teenager")
        with self.assertRaisesRegex(ValueError, "isn't in the list"):
            pc.set_stage(self.dir, "nope", "adult")
        self.assertEqual(pc.load(self.dir)["plantings"][0]["stages"][-1]["date"], datetime.date.today().isoformat())

    def test_losses(self):
        p = pc.add(self.dir, "planting", {"bed": "auto", "crop": "kale", "count": 5, "planted": "2026-05-01"})
        p = pc.add_loss(self.dir, p["id"], 2, "pests", "2026-05-20")
        p = pc.add_loss(self.dir, p["id"], "1", "lightning")
        self.assertEqual([(x["count"], x["cause"]) for x in p["losses"]], [(2, "pests"), (1, "other")])
        with self.assertRaisesRegex(ValueError, "Only 2 of this planting are left"):
            pc.add_loss(self.dir, p["id"], 3, "heat")
        pc.add_loss(self.dir, p["id"], 1, "heat")
        with self.assertRaisesRegex(ValueError, "Only 1 of this planting is left"):
            pc.add_loss(self.dir, p["id"], 2, "heat")
        for n in (0, "two", 1.5):
            with self.subTest(n=n), self.assertRaisesRegex(ValueError, "How many plants died"):
                pc.add_loss(self.dir, p["id"], n, "heat")

    def test_materials_grants_settings_beds(self):
        ms = pc.load(self.dir)["materials"]
        ms[0]["status"], ms[0]["proof"] = "yes", "NSF/ANSI 61"
        saved = pc.set_materials(self.dir, ms[:3] + [{"part": "New tank"}])
        self.assertEqual([m["id"] for m in saved[:3]], [m["id"] for m in ms[:3]])
        self.assertEqual((saved[0]["status"], saved[0]["proof"], len(saved)), ("yes", "NSF/ANSI 61", 4))
        with self.assertRaisesRegex(ValueError, "Nothing to save"):
            pc.set_materials(self.dir, "x")
        g = pc.set_grants(self.dir, {"stem": True, "stormwater": "yes", "made-up": True})
        self.assertEqual(g, {**{x["id"]: False for x in pc.GRANTS}, "stem": True})
        self.assertEqual(pc.set_settings(self.dir, {"laborRate": 20})["laborRate"], 20)
        self.assertEqual(pc.load(self.dir)["settings"]["laborRate"], 20)
        self.assertEqual(pc.set_beds(self.dir, [{"bed": "auto", "name": "Planter"}])[0]["name"], "Planter")

    def test_act_dispatches_every_action(self):
        p = pc.act(self.dir, {"action": "add", "kind": "planting", "record": {"bed": "auto", "crop": "kale", "count": 2, "planted": "2026-05-01"}})
        self.assertEqual(pc.act(self.dir, {"action": "update", "kind": "planting", "id": p["id"], "record": {"count": 4}})["count"], 4)
        self.assertEqual(pc.act(self.dir, {"action": "next-stage", "id": p["id"]})["stage"], "sprout")
        self.assertEqual(pc.act(self.dir, {"action": "stage", "id": p["id"], "stage": "adult"})["stage"], "adult")
        self.assertEqual(len(pc.act(self.dir, {"action": "loss", "id": p["id"], "count": 1, "cause": "dry"})["losses"]), 1)
        self.assertEqual(pc.act(self.dir, {"action": "settings", "settings": {"tcoYears": 3}})["tcoYears"], 3)
        self.assertEqual(pc.act(self.dir, {"action": "beds", "beds": [{"bed": "manual", "zones": [2]}, {"bed": "auto", "zones": [1]}]})[1]["zones"], [2])
        self.assertTrue(pc.act(self.dir, {"action": "grants", "grants": {"stem": True}})["stem"])
        self.assertEqual(len(pc.act(self.dir, {"action": "materials", "materials": [{"part": "Only part"}]})), 1)
        pc.act(self.dir, {"action": "delete", "kind": "planting", "id": p["id"]})
        self.assertEqual(pc.load(self.dir)["plantings"], [])
        for bad in ({"action": "fly"}, {}, None):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, "Unknown action"):
                pc.act(self.dir, bad)


# ------------------------------------------------------------------ the numbers
def reading(t, z1=None, z2=None, **kw):
    zones = [z for z in ({"zone": 1, "moisture": z1} if z1 is not None else None, {"zone": 2, "moisture": z2} if z2 is not None else None) if z]
    return {"device": "p1", "time": t, "zones": zones, **kw}


class Metrics(TempDir):
    """One four-week season (June 1–28, 2026) logged for both beds, with every number worked out by hand."""
    TODAY = D(2026, 6, 28)

    def setUp(self):
        super().setUp()
        d = self.dir
        pc.set_settings(d, {"from": "2026-06-01", "to": "2026-06-28", "prices": {"lettuce": 3.0}})
        pc.set_beds(d, [{"bed": "auto", "name": "Auto planter", "areaSqFt": 10, "zones": [1], "soilProbe": True, "waterSource": "rain"},
                        {"bed": "manual", "name": "Normal garden", "areaSqFt": 10, "zones": [2], "soilProbe": False, "waterSource": "city"}])
        a = pc.add(d, "planting", {"bed": "auto", "crop": "Lettuce", "count": 10, "planted": "2026-05-01", "stage": "harvesting"})
        m = pc.add(d, "planting", {"bed": "manual", "crop": "Lettuce", "count": 10, "planted": "2026-05-01", "stage": "adult"})
        pc.add_loss(d, a["id"], 1, "disease")
        pc.add_loss(d, m["id"], 2, "pests")
        pc.add_loss(d, m["id"], 1, "heat")
        pc.add(d, "harvest", {"planting": a["id"], "date": "2026-06-05", "lb": 4})
        pc.add(d, "harvest", {"planting": a["id"], "date": "2026-06-20", "lb": 6})
        pc.add(d, "harvest", {"planting": a["id"], "date": "2026-07-15", "lb": 10})  # after the period: left out
        pc.add(d, "harvest", {"planting": m["id"], "date": "2026-06-20", "lb": 5})
        pc.add(d, "water", {"bed": "manual", "date": "2026-06-05", "gal": 10})
        pc.add(d, "water", {"bed": "manual", "date": "2026-06-12", "gal": 10})
        pc.add(d, "water", {"bed": "auto", "date": "2026-06-15", "gal": 1})  # a top-up from the rain drum
        pc.add(d, "water", {"bed": "manual", "date": "2026-05-15", "gal": 50})  # before the period: left out
        for day in ("2026-06-01", "2026-06-15"):
            pc.add(d, "labor", {"bed": "auto", "date": day, "minutes": 30})
        for day in ("2026-06-01", "2026-06-08", "2026-06-15", "2026-06-22"):
            pc.add(d, "labor", {"bed": "manual", "date": day, "minutes": 60})
        pc.add(d, "check", {"bed": "auto", "date": "2026-06-10", "ph": 6.5, "ec": 1.0, "waterChecked": True})
        pc.add(d, "check", {"bed": "auto", "date": "2026-06-20", "ph": 8.0, "waterChecked": True, "larvae": True, "cleaned": True})
        pc.add(d, "check", {"bed": "manual", "date": "2026-06-10", "ph": 6.8, "pests": True, "soilTempF": 75, "moisture": 50})
        pc.add(d, "check", {"bed": "manual", "date": "2026-06-20", "disease": True, "soilTempF": 77})
        pc.add(d, "cost", {"bed": "auto", "date": "2026-04-01", "item": "Planter kit", "amount": 200, "kind": "hardware", "lifespanYears": 5})
        pc.add(d, "cost", {"bed": "auto", "date": "2026-04-01", "item": "Soil sensor", "amount": 6, "kind": "replacement", "lifespanYears": 2})
        pc.add(d, "cost", {"bed": "auto", "date": "2026-06-01", "item": "Seeds", "amount": 3, "kind": "supplies"})
        pc.add(d, "cost", {"bed": "manual", "date": "2026-04-01", "item": "Bed and can", "amount": 40, "kind": "hardware", "lifespanYears": 10})
        pc.add(d, "cost", {"bed": "manual", "date": "2026-06-01", "item": "Seeds", "amount": 3, "kind": "supplies"})
        pc.add(d, "cost", {"bed": "manual", "date": "2026-05-01", "item": "Old seeds", "amount": 99, "kind": "supplies"})  # before: left out
        pc.add(d, "cost", {"bed": "manual", "date": "2026-07-01", "item": "Later tool", "amount": 99, "kind": "hardware"})  # after: left out
        pc.add(d, "household", {"label": "F1", "month": "2026-04", "group": "baseline", "skippedMeals": 8, "storeTrips": 10, "foodSpend": 400, "worried": True})
        pc.add(d, "household", {"label": "F2", "month": "2026-04", "group": "baseline", "skippedMeals": 4, "storeTrips": 6, "foodSpend": 300})
        pc.add(d, "household", {"label": "F1", "month": "2026-06", "group": "auto", "skippedMeals": 2, "storeTrips": 6, "gardenMeals": 12})
        pc.add(d, "household", {"label": "F2", "month": "2026-06", "group": "manual", "skippedMeals": 3, "storeTrips": 5, "gardenMeals": 6, "worried": True})
        ms = pc.load(d)["materials"]
        for x in ms[:2]:
            x["status"] = "yes"
        pc.set_materials(d, ms)
        self.journal = {
            "readings": [
                reading("2026-05-20T12:00:00Z", 0, 0, airTemp=50, battery=1),  # before the period: left out
                reading("2026-06-02T12:00:00Z", 50, 30, soilTemp=20, airTemp=30, battery=90, solarV=5.0),
                reading("2026-06-02T18:00:00Z", 60, 90, soilTemp=22, airTemp=33, battery=85, solarV=0.5),
                reading("2026-06-03T12:00:00Z", 40, 85, soilTemp=18, airTemp=-1, battery=60, charging=False, solarV=0.2),
                reading("2026-06-04T12:00:00Z", 50, 88, airTemp=20, battery=55, solarV=0.1),
            ],
            "events": [
                {"device": "p1", "time": "2026-05-20T07:00:00Z", "type": "watered", "zone": 1, "ml": 99 * GAL},
                {"device": "p1", "time": "2026-06-02T07:00:00Z", "type": "watered", "zone": 1, "ml": 2 * GAL},
                {"device": "p1", "time": "2026-06-10T07:00:00Z", "type": "watered", "zone": 1, "ml": GAL},
                {"device": "p1", "time": "2026-06-03T07:00:00Z", "type": "low-battery"},
                {"device": "p1", "time": "2026-06-04T07:00:00Z", "type": "skipped", "zone": 1, "reason": "Battery too low"},
                {"device": "p1", "time": "2026-06-05T07:00:00Z", "type": "skipped", "zone": 1, "reason": "soil is wet"},
            ]}
        self.m = pc.metrics(pc.load(d), self.journal, self.TODAY)
        self.A, self.M = self.m["beds"]["auto"], self.m["beds"]["manual"]
        self.months = 28 / pc.DAYS_PER_MONTH
        self.year = 28 / 365

    def test_period(self):
        self.assertEqual(self.m["period"], {"from": "2026-06-01", "to": "2026-06-28", "days": 28})

    def test_food_supply(self):
        A, M = self.A, self.M
        self.assertEqual((A["lb"], M["lb"]), (10, 5))
        self.assertAlmostEqual(A["lbPerSqFt"], 1.0)
        self.assertAlmostEqual(M["lbPerSqFt"], 0.5)
        self.assertAlmostEqual(A["lbPerSqFtMonth"], 1.0 / self.months)
        self.assertAlmostEqual(A["servings"], 10 / 0.15)
        self.assertAlmostEqual(M["servings"], 5 / 0.15)
        self.assertAlmostEqual(A["familyMeals"], 10 / (4 * 0.25))
        self.assertAlmostEqual(A["value"], 30.0)  # your lettuce price, $3/lb
        self.assertAlmostEqual(M["value"], 15.0)
        self.assertEqual((A["survival"], M["survival"]), (90, 70))
        self.assertEqual((A["pestLoss"], M["pestLoss"]), (10, 20))  # disease and pests count; heat doesn't
        self.assertEqual((A["onSchedule"], M["onSchedule"]), (100, 0))  # day 58 of lettuce: should be ready to harvest
        self.assertEqual((A["harvestWeeks"], M["harvestWeeks"]), (2, 1))
        self.assertEqual((A["seasonWeeks"], M["seasonWeeks"]), (0, 0))
        self.assertEqual((A["turnaround"], M["turnaround"]), (35, 50))

    def test_season_extension(self):
        data = pc.load(self.dir)
        data["settings"]["lastSpringFrost"] = "06-10"  # the June 5 harvest is before the last frost
        m = pc.metrics(data, self.journal, self.TODAY)
        self.assertEqual((m["beds"]["auto"]["seasonWeeks"], m["beds"]["manual"]["seasonWeeks"]), (1, 0))
        data["settings"]["firstFallFrost"] = "06-15"
        m = pc.metrics(data, self.journal, self.TODAY)
        self.assertEqual((m["beds"]["auto"]["seasonWeeks"], m["beds"]["manual"]["seasonWeeks"]), (2, 1))

    def test_soil_from_sensors_and_checks(self):
        A, M = self.A, self.M
        self.assertEqual((A["moistureSource"], M["moistureSource"]), ("sensor", "sensor"))
        self.assertEqual(A["moistureInRange"], 100)
        self.assertAlmostEqual(A["moistureSwing"], statistics.pstdev([50, 60, 40, 50]))
        self.assertEqual((A["dryDays"], A["wetDays"]), (0, 0))
        self.assertEqual(M["moistureInRange"], 0)
        self.assertAlmostEqual(M["moistureSwing"], statistics.pstdev([30, 90, 85, 88]))
        self.assertEqual((M["dryDays"], M["wetDays"]), (1, 2))
        self.assertEqual(A["soilTempSource"], "sensor")
        self.assertAlmostEqual(A["soilTempF"], 68.0)  # 20 °C
        self.assertEqual(M["soilTempSource"], "logged")
        self.assertAlmostEqual(M["soilTempF"], 76.0)
        self.assertEqual((A["phInRange"], A["ecInRange"], M["phInRange"], M["ecInRange"]), (50, 100, 100, None))
        self.assertEqual((A["pestChecks"], M["pestChecks"]), (0, 100))
        self.assertEqual((A["waterClean"], M["waterClean"]), (50, None))
        self.assertEqual(A["lastCleaned"], "2026-06-20")

    def test_moisture_falls_back_to_checks_without_a_sensor(self):
        data = pc.load(self.dir)
        data["beds"][1]["zones"] = []
        M = pc.metrics(data, self.journal, self.TODAY)["beds"]["manual"]
        self.assertEqual((M["moistureSource"], M["moistureInRange"], M["moistureSwing"], M["dryDays"]), ("logged", 100, 0, 0))

    def test_water(self):
        A, M = self.A, self.M
        self.assertAlmostEqual(A["sensorGal"], 3.0)
        self.assertAlmostEqual(A["waterGal"], 4.0)
        self.assertAlmostEqual(M["waterGal"], 20.0)
        self.assertEqual((A["waterSource"], M["waterSource"]), ("sensor", "logged"))
        self.assertAlmostEqual(A["galPerLb"], 0.4)
        self.assertAlmostEqual(M["galPerLb"], 4.0)
        self.assertEqual((A["rainShare"], M["rainShare"]), (100, 0))
        self.assertAlmostEqual(A["drumDays"], 5.3 / (3 / 28))
        self.assertIsNone(M["drumDays"])
        self.assertAlmostEqual(self.m["headlines"]["waterLessPct"], 90.0)

    def test_work(self):
        A, M = self.A, self.M
        self.assertAlmostEqual(A["hoursPerWeek"], 0.25)
        self.assertAlmostEqual(M["hoursPerWeek"], 1.0)
        self.assertAlmostEqual(A["minutesPerLb"], 6.0)
        self.assertAlmostEqual(M["minutesPerLb"], 48.0)
        self.assertEqual((A["visitGap"], M["visitGap"]), (14, 7))
        self.assertAlmostEqual(self.m["headlines"]["hoursSavedWeek"], 0.75)
        self.assertAlmostEqual(A["laborValue"], 15.0)
        self.assertAlmostEqual(M["laborValue"], 60.0)

    def test_costs(self):
        A, M, y = self.A, self.M, self.year
        self.assertEqual((A["upfront"], M["upfront"]), (200, 40))
        self.assertAlmostEqual(A["runningYear"], 3 / y + 6 / 2)
        self.assertAlmostEqual(M["runningYear"], (3 + 20 * 0.01) / y)  # seeds and 20 gal of city water
        self.assertAlmostEqual(A["periodCost"], 200 / 5 * y + 3 * y + 3)
        self.assertAlmostEqual(M["periodCost"], 40 / 10 * y + 3 + 0.2)
        self.assertAlmostEqual(A["costPerLb"], A["periodCost"] / 10)
        self.assertAlmostEqual(M["costPerLb"], M["periodCost"] / 5)
        self.assertAlmostEqual(A["storePerLb"], 3.0)
        self.assertAlmostEqual(A["tco"], 200 + A["runningYear"] * 5)
        self.assertAlmostEqual(M["tco"], 40 + M["runningYear"] * 5)
        self.assertEqual((A["yearsToReplace"], M["yearsToReplace"]), (5, 10))
        monthly = (30 - A["runningYear"] / 12 * self.months) / self.months + (4 - 1) * 15 / self.months
        self.assertAlmostEqual(A["payback"], 200 / monthly)
        self.assertAlmostEqual(M["payback"], 40 / ((15 - M["runningYear"] / 12 * self.months) / self.months))
        self.assertAlmostEqual(self.m["headlines"]["paybackMonths"], round(A["payback"], 2))

    def test_total_cost_counts_hardware_bought_again(self):
        pc.add(self.dir, "cost", {"bed": "manual", "date": "2026-04-01", "item": "Hose", "amount": 10, "lifespanYears": 2})
        M = pc.metrics(pc.load(self.dir), self.journal, self.TODAY)["beds"]["manual"]
        self.assertAlmostEqual(M["tco"], 40 + 10 + 10 * 2 + M["runningYear"] * 5)  # a 2-year hose is bought 3 times in 5 years
        self.assertEqual(M["yearsToReplace"], 2)

    def test_payback_edge_cases(self):
        data = pc.load(self.dir)
        data["harvests"] = []
        m = pc.metrics(data, self.journal, self.TODAY)
        self.assertIsNotNone(m["beds"]["auto"]["payback"])  # the work it saves still pays it back
        data["labor"] = []
        m = pc.metrics(data, self.journal, self.TODAY)
        self.assertIsNone(m["beds"]["auto"]["payback"])  # no food and no work saved: it never pays back
        data["costs"] = [c for c in data["costs"] if c["bed"] == "auto"]
        data["costs"].append({**data["costs"][0], "id": "x", "bed": "manual", "amount": 0})
        self.assertEqual(pc.metrics(data, self.journal, self.TODAY)["beds"]["manual"]["payback"], 0)

    def test_planter_health(self):
        P = self.m["planter"]
        self.assertAlmostEqual(P["sunDays"], 100 / 3)
        self.assertEqual(P["cloudyStreak"], 2)
        self.assertAlmostEqual(P["uptime"], 3 / 27 * 100)  # June 2 (first reading) to June 28
        self.assertEqual(P["batteryLow"], 55)
        self.assertEqual(P["lowPowerSkips"], 2)
        self.assertAlmostEqual(P["coldestF"], 30.2)
        self.assertAlmostEqual(P["hottestF"], 91.4)
        self.assertEqual((P["heatDays"], P["freezeDays"]), (1, 1))

    def test_no_planter_zones_means_no_planter_rows(self):
        data = pc.load(self.dir)
        data["beds"][0]["zones"] = data["beds"][1]["zones"] = []
        m = pc.metrics(data, self.journal, self.TODAY)
        self.assertEqual(m["planter"], {})
        self.assertIsNone(self.row(m, "sunDays")["auto"])
        self.assertAlmostEqual(m["beds"]["auto"]["sensorGal"], 0)

    def test_families(self):
        F = self.m["families"]
        self.assertEqual((F["baseline"]["skippedMeals"], F["baseline"]["storeTrips"], F["baseline"]["foodSpend"]), (6, 8, 350))
        self.assertEqual((F["baseline"]["worried"], F["baseline"]["checkins"], F["baseline"]["families"]), (50, 2, 2))
        self.assertEqual((F["auto"]["skippedMeals"], F["auto"]["storeTrips"], F["auto"]["gardenMeals"], F["auto"]["worried"]), (2, 6, 12, 0))
        self.assertEqual((F["manual"]["skippedMeals"], F["manual"]["worried"]), (3, 100))
        self.assertIsNone(F["auto"]["foodSpend"])
        H = self.m["headlines"]
        self.assertEqual((H["fewerSkippedMeals"], H["fewerStoreTrips"], H["comparedWith"]), (4, 2, "baseline"))
        r = self.row(self.m, "skippedMeals")
        self.assertEqual((r["baseline"], r["auto"], r["manual"], r["winner"]), (6, 2, 3, "auto"))
        self.assertEqual(self.row(self.m, "storeTrips")["winner"], "manual")

    def test_families_without_a_baseline_compare_with_the_normal_garden(self):
        data = pc.load(self.dir)
        data["households"] = [h for h in data["households"] if h["group"] != "baseline"]
        H = pc.metrics(data, self.journal, self.TODAY)["headlines"]
        self.assertEqual((H["fewerSkippedMeals"], H["fewerStoreTrips"], H["comparedWith"]), (1, -1, "manual"))

    def test_scoreboard_rows_and_winners(self):
        m = self.m
        ids = [r["id"] for r in m["rows"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual({r["group"] for r in m["rows"]}, {"food", "quality", "self", "cost", "family"})
        for r in m["rows"]:
            self.assertIn(r["source"], ("sensor", "logged", "calculated"))
            self.assertIn(r["better"], ("higher", "lower", None))
            self.assertTrue(r["needs"], r["id"])
        expect = {"yield": "auto", "survival": "auto", "turnaround": "auto", "pestLoss": "auto", "galPerLb": "auto",
                  "hoursPerWeek": "auto", "upfront": "manual", "costPerLb": "auto", "seasonWeeks": "tie", "visitGap": "auto",
                  "soilTempF": None, "drumDays": None, "phInRange": "manual", "rainShare": "auto", "tco": "manual"}
        for rid, w in expect.items():
            with self.subTest(rid=rid):
                self.assertEqual(self.row(m, rid)["winner"], w)
        self.assertNotIn("foodSafe", [r["id"] for r in m["rows"]])  # food-safe parts aren't part of the comparison any more
        s = m["score"]
        self.assertEqual(s["auto"] + s["manual"] + s["tie"], sum(1 for r in m["rows"] if r["winner"]))
        self.assertGreater(s["auto"], s["manual"])
        self.assertEqual(m["headlines"]["moreFood"], 5)
        json.dumps(m)  # it goes to the page as JSON

    def test_winner(self):
        self.assertEqual(pc._winner(2, 1, "higher"), "auto")
        self.assertEqual(pc._winner(2, 1, "lower"), "manual")
        self.assertEqual(pc._winner(1.001, 1.004, "lower"), "tie")  # equal to the cent
        self.assertIsNone(pc._winner(None, 1, "lower"))
        self.assertIsNone(pc._winner(1, 2, None))

    def test_empty_comparison(self):
        m = pc.metrics(pc.load(tempfile.mkdtemp(dir=self.dir)), {}, self.TODAY)
        self.assertEqual(m["period"], {"from": "2026-03-31", "to": "2026-06-28", "days": 90})
        self.assertEqual(m["score"], {"auto": 0, "manual": 0, "tie": 0})
        self.assertTrue(all(r["auto"] is None and r["manual"] is None for r in m["rows"] if r["id"] != "familyMeals"))
        self.assertTrue(all(v is None for k, v in m["headlines"].items() if k != "comparedWith"))

    def test_period_defaults_to_the_first_record(self):
        data = pc.load(self.dir)
        data["settings"]["from"] = data["settings"]["to"] = ""
        self.assertEqual(pc.period(data, D(2026, 8, 1)), ("2026-05-01", "2026-08-01", 93))

    def test_view(self):
        layout = {"zones": [{"zone": 1, "tank": 1}, {"zone": 2, "tank": 1}]}
        settings = {"zones": [{"zone": 1, "name": "Front", "enabled": True}, {"zone": 2, "name": "Back", "enabled": False}]}
        v = pc.view(self.dir, self.journal, layout, settings, self.TODAY)
        self.assertEqual(v["zones"], [{"zone": 1, "name": "Front", "watering": True, "setup": "auto"},
                                      {"zone": 2, "name": "Back", "watering": False, "setup": "manual"}])
        p = v["plantings"][0]
        self.assertEqual((p["expected"], p["expectedHarvest"], p["left"], p["cropKnown"]), ("harvesting", "2026-06-15", 9, True))
        self.assertEqual(v["today"], "2026-06-28")
        self.assertEqual(v["crops"]["lettuce"]["price"], 3.0)
        self.assertEqual(v["stages"], pc.STAGES)
        self.assertIn("metrics", v)
        self.assertNotIn("expected", pc.load(self.dir)["plantings"][0])  # worked out for the page, never stored
        self.assertEqual(pc.view(self.dir, {}, None, None, self.TODAY)["zones"], [])


if __name__ == "__main__":
    unittest.main()
