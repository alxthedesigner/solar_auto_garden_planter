"""Unit tests for what the Planter page's tabs need from planter_compare.py: zones and their plantings, the usual
pace, stages, watering presets, the new measures and Results, time spans, the changelog, plant journeys, the report
file and email reports.

Run from commune_offline_community_suite/:  python3 -m unittest discover -s tests -v
"""

import datetime
import os
import shutil
import sys
import tempfile
import time
import unittest

os.environ["TZ"] = "UTC"  # sensor readings are grouped by local day: pin it so the tests give the same answer anywhere
time.tzset()
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import planter_compare as pc  # noqa: E402

D = datetime.date
TODAY = D(2026, 6, 28)


def reading(t, z1=None, z2=None, **kw):
    zones = [z for z in ({"zone": 1, "moisture": z1}, {"zone": 2, "moisture": z2}) if z["moisture"] is not None]
    return {"time": t, "zones": zones, **kw}


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="pl-pages-")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def row(self, m, rid):
        return next(r for r in m["rows"] if r["id"] == rid)

    def two_zones(self):
        """Zone 1 waters the auto planter; zone 2's sensor measures the normal garden."""
        pc.set_beds(self.dir, [{"bed": "auto", "zones": [1], "soilProbe": True}, {"bed": "manual", "zones": [2]}])


# ------------------------------------------------------------------ the usual pace
class Pace(Base):
    def test_crop_stages_fruit_and_leafy(self):
        self.assertEqual(pc.crop_stages("kale"), ["seed", "sprout", "seedling", "sapling", "adult", "harvesting"])
        self.assertEqual(pc.crop_stages("Cherry tomato"), list(pc.FLOW))
        self.assertEqual(pc.FLOW[-1], "harvesting")  # harvesting is the last stage
        self.assertNotIn("finished", pc.FLOW)

    def test_builtin_pace_follows_the_crop_days(self):
        # kale: sprouts on day 7, first harvest on day 55
        self.assertEqual(pc.builtin_pace("kale"), {"seed": 0, "sprout": 7, "seedling": 14, "sapling": 17, "adult": 33, "harvesting": 55})
        t = pc.builtin_pace("tomato")
        self.assertEqual((t["flowering"], t["fruiting"], t["harvesting"]), (80, 90, 100))

    def test_builtin_pace_gives_the_same_expected_stage_as_before(self):
        """With no pace of your own, the expected stage is unchanged."""
        for crop in ("kale", "tomato", "radish", "mystery bean"):
            for days in range(0, 130, 3):
                p = {"crop": crop, "planted": "2026-03-01", "startedAs": "seed"}
                today = D(2026, 3, 1) + datetime.timedelta(days=days)
                self.assertIn(pc.expected_stage(p, today), pc.STAGES)
        self.assertIsNone(pc.custom_pace("kale", pc.DEFAULT_SETTINGS))

    def test_your_own_pace_changes_the_expected_stage_and_harvest(self):
        pc.add(self.dir, "planting", {"bed": "auto", "crop": "Kale", "count": 2, "planted": "2026-05-01"})
        table = pc.set_pace(self.dir, "Kale", {"sprout": 4, "seedling": 10, "sapling": 20, "adult": 30, "harvesting": 40})
        self.assertEqual([r["day"] for r in table], [0, 4, 10, 20, 30, 40])
        self.assertEqual([r["builtin"] for r in table], [0, 7, 14, 17, 33, 55])
        s = pc.load(self.dir)["settings"]
        self.assertEqual(s["pace"]["kale"]["harvesting"], 40)
        p = pc.load(self.dir)["plantings"][0]
        self.assertEqual(pc.expected_stage(p, D(2026, 5, 4), s), "seed")
        self.assertEqual(pc.expected_stage(p, D(2026, 5, 5), s), "sprout")
        self.assertEqual(pc.expected_stage(p, D(2026, 6, 1), s), "adult")
        self.assertEqual(pc.expected_stage(p, D(2026, 6, 10), s), "harvesting")
        self.assertEqual(pc.expected_harvest(p, s), "2026-06-10")
        # a transplant starts at the seedling stage's day
        t = {**p, "startedAs": "seedling"}
        self.assertEqual(pc.expected_stage(t, D(2026, 5, 1), s), "seedling")
        self.assertEqual(pc.expected_stage(t, D(2026, 5, 11), s), "sapling")
        self.assertEqual(pc.expected_harvest(t, s), "2026-05-31")

    def test_pace_days_never_go_backwards_and_reset(self):
        pc.set_pace(self.dir, "kale", {"sprout": 9, "seedling": 3})
        self.assertEqual(pc.load(self.dir)["settings"]["pace"]["kale"]["seedling"], 9)  # no earlier than the stage before
        pc.set_pace(self.dir, "kale", {})  # empty: back to the built-in pace
        self.assertNotIn("kale", pc.load(self.dir)["settings"]["pace"])
        pc.set_pace(self.dir, "kale", pc.builtin_pace("kale"))  # the same as built-in: nothing stored
        self.assertNotIn("kale", pc.load(self.dir)["settings"]["pace"])
        with self.assertRaisesRegex(ValueError, "Which crop"):
            pc.set_pace(self.dir, "", {"sprout": 3})

    def test_clean_settings_keeps_soil_temperature_and_pace(self):
        s = pc.clean_settings({"soilTempLow": 90, "soilTempHigh": 40, "pace": {"Kale": {"sprout": "5", "bogus": 3}, "": {"sprout": 1}, "x": "no"}})
        self.assertEqual((s["soilTempLow"], s["soilTempHigh"]), (40, 90))  # swapped into order
        self.assertEqual(s["pace"], {"kale": {"sprout": 5}})
        self.assertEqual(pc.clean_settings({})["soilTempLow"], 50)


# ------------------------------------------------------------------ zones, stages and plantings
class Zones(Base):
    def test_a_planting_in_a_zone_takes_the_zone_bed(self):
        self.two_zones()
        a = pc.add(self.dir, "planting", {"crop": "kale", "count": 3, "planted": "2026-05-01", "zone": 1})
        m = pc.add(self.dir, "planting", {"crop": "kale", "count": 3, "planted": "2026-05-01", "zone": 2, "bed": "auto"})
        self.assertEqual((a["bed"], a["zone"], m["bed"], m["zone"]), ("auto", 1, "manual", 2))
        old = pc.add(self.dir, "planting", {"bed": "manual", "crop": "beet", "count": 1, "planted": "2026-05-01"})
        self.assertIsNone(old["zone"])  # plantings from before zones still work

    def test_changing_a_zone_setup_moves_its_plantings_and_harvests(self):
        self.two_zones()
        p = pc.add(self.dir, "planting", {"crop": "kale", "count": 3, "planted": "2026-05-01", "zone": 2})
        h = pc.add(self.dir, "harvest", {"planting": p["id"], "date": "2026-06-20", "lb": 1})
        self.assertEqual(h["bed"], "manual")
        beds = pc.set_zone_setup(self.dir, 2, "auto")
        self.assertEqual([b["zones"] for b in beds], [[1, 2], []])
        d = pc.load(self.dir)
        self.assertEqual((d["plantings"][0]["bed"], d["harvests"][0]["bed"]), ("auto", "auto"))
        pc.set_zone_setup(self.dir, 1, "manual")
        self.assertEqual([b["zones"] for b in pc.load(self.dir)["beds"]], [[2], [1]])
        with self.assertRaisesRegex(ValueError, "Pick a zone"):
            pc.set_zone_setup(self.dir, 0, "auto")
        with self.assertRaisesRegex(ValueError, "auto planter or the normal garden"):
            pc.set_zone_setup(self.dir, 1, "pond")

    def test_set_beds_and_update_follow_the_zone(self):
        self.two_zones()
        p = pc.add(self.dir, "planting", {"crop": "kale", "count": 3, "planted": "2026-05-01", "zone": 1})
        pc.set_beds(self.dir, [{"bed": "auto", "zones": []}, {"bed": "manual", "zones": [1, 2]}])
        self.assertEqual(pc.load(self.dir)["plantings"][0]["bed"], "manual")
        pc.set_beds(self.dir, [{"bed": "auto", "zones": [1]}, {"bed": "manual", "zones": [2]}])
        r = pc.update(self.dir, "planting", p["id"], {"zone": 2})
        self.assertEqual((r["zone"], r["bed"]), (2, "manual"))

    def test_bed_of_zone(self):
        beds = pc.clean_beds([{"bed": "auto", "zones": [1]}, {"bed": "manual", "zones": [2]}])
        self.assertEqual([pc.bed_of_zone(beds, z) for z in (1, 2, 3)], ["auto", "manual", "auto"])

    def test_next_stage_skips_stages_the_crop_doesnt_have(self):
        p = pc.add(self.dir, "planting", {"bed": "auto", "crop": "kale", "count": 1, "planted": "2026-05-01", "stage": "adult"})
        self.assertEqual(pc.next_stage(self.dir, p["id"], "2026-06-01")["stage"], "harvesting")  # kale doesn't flower or fruit
        t = pc.add(self.dir, "planting", {"bed": "auto", "crop": "tomato", "count": 1, "planted": "2026-05-01", "stage": "adult"})
        self.assertEqual(pc.next_stage(self.dir, t["id"], "2026-06-01")["stage"], "flowering")
        old = pc.add(self.dir, "planting", {"bed": "auto", "crop": "kale", "count": 1, "planted": "2026-05-01", "stage": "finished"})
        with self.assertRaisesRegex(ValueError, "last stage"):
            pc.next_stage(self.dir, old["id"])


# ------------------------------------------------------------------ watering presets
class Presets(Base):
    def test_the_built_in_presets(self):
        d = pc.load(self.dir)
        self.assertEqual([p["name"] for p in d["presets"]], [p["name"] for p in pc.DEFAULT_PRESETS])
        self.assertTrue(all(p["builtin"] and not p["edited"] for p in d["presets"]))
        self.assertEqual(d["zonePresets"], {})

    def test_add_edit_and_delete(self):
        own = pc.save_preset(self.dir, {"name": "Okra", "moistureBelow": 45, "ml": 700, "maxMlPerDay": 2500})
        self.assertFalse(own["builtin"])
        with self.assertRaisesRegex(ValueError, "already a preset called Okra"):
            pc.save_preset(self.dir, {"name": "okra"})
        with self.assertRaisesRegex(ValueError, "Name the plant"):
            pc.save_preset(self.dir, {"name": " "})
        kale = pc.save_preset(self.dir, {"id": "kale", "moistureBelow": 50})
        self.assertEqual((kale["moistureBelow"], kale["ml"], kale["edited"]), (50, 500, True))
        with self.assertRaisesRegex(ValueError, "can be edited but not deleted"):
            pc.delete_preset(self.dir, "kale")
        pc.delete_preset(self.dir, own["id"])
        self.assertNotIn("Okra", [p["name"] for p in pc.load(self.dir)["presets"]])
        with self.assertRaisesRegex(ValueError, "isn't there"):
            pc.delete_preset(self.dir, own["id"])

    def test_preset_for_finds_by_id_name_or_crop(self):
        d = pc.load(self.dir)
        self.assertEqual(pc.preset_for(d, "kale")["name"], "Kale")
        self.assertEqual(pc.preset_for(d, "cherry TOMATO")["id"], "tomato")
        self.assertEqual(pc.preset_for(d, "Tomatoes")["id"], "tomato")  # the same crop, typed differently
        self.assertIsNone(pc.preset_for(d, "durian"))

    def test_apply_preset_changes_only_that_zone(self):
        s = {"wateringHours": [7], "zones": [{"zone": 1, "name": "Front", "enabled": True, "mode": "schedule", "ml": 1}, {"zone": 2, "name": "Back", "ml": 9}]}
        out = pc.apply_preset(s, 1, {"moistureBelow": 40, "ml": 500, "maxMlPerDay": 1500})
        self.assertEqual(out["zones"][0], {"zone": 1, "name": "Front", "enabled": True, "mode": "moisture", "ml": 500, "moistureBelow": 40, "maxMlPerDay": 1500})
        self.assertEqual(out["zones"][1]["ml"], 9)
        self.assertEqual(s["zones"][0]["mode"], "schedule")  # the original is left alone
        self.assertEqual(pc.apply_preset({}, 3, {"moistureBelow": 1, "ml": 2, "maxMlPerDay": 3})["zones"][0]["zone"], 3)

    def test_a_zone_changed_by_hand_no_longer_follows_its_preset(self):
        pc.set_zone_preset(self.dir, 1, "Kale")
        pc.set_zone_preset(self.dir, 2, "Basil")
        before = {"zones": [{"zone": 1, "ml": 500}, {"zone": 2, "ml": 300}]}
        left = pc.clear_hand_changed_presets(self.dir, before, {"zones": [{"zone": 1, "ml": 600}, {"zone": 2, "ml": 300, "name": "renamed"}]})
        self.assertEqual(left, {"2": "Basil"})  # a new name isn't a watering change
        pc.set_zone_preset(self.dir, 2, "")
        self.assertEqual(pc.load(self.dir)["zonePresets"], {})
        with self.assertRaisesRegex(ValueError, "Pick a zone"):
            pc.set_zone_preset(self.dir, 9, "Kale")


# ------------------------------------------------------------------ email reports
class Emails(Base):
    def test_add_checks_the_address_and_dates(self):
        with self.assertRaisesRegex(ValueError, "email address"):
            pc.add_email(self.dir, {"addr": "nope"})
        with self.assertRaisesRegex(ValueError, "both dates"):
            pc.add_email(self.dir, {"addr": "a@b.org", "freq": "range", "from": "2026-06-01"})
        e = pc.add_email(self.dir, {"addr": "a@b.org", "what": "metrics", "freq": "month"}, TODAY)
        self.assertEqual((e["what"], e["freq"], e["on"], e["lastSent"]), ("metrics", "month", True, "2026-06-28"))
        r = pc.add_email(self.dir, {"addr": "a@b.org", "freq": "range", "from": "2026-06-20", "to": "2026-06-01", "what": "x"})
        self.assertEqual((r["from"], r["to"], r["what"], r["lastSent"]), ("2026-06-01", "2026-06-20", "both", None))

    def test_toggle_and_delete(self):
        e = pc.add_email(self.dir, {"addr": "a@b.org"})
        self.assertFalse(pc.toggle_email(self.dir, e["id"])["on"])
        self.assertTrue(pc.toggle_email(self.dir, e["id"])["on"])
        pc.delete_email(self.dir, e["id"])
        self.assertEqual(pc.load(self.dir)["emails"], [])
        for fn in (pc.toggle_email, pc.delete_email):
            with self.assertRaisesRegex(ValueError, "isn't there"):
                fn(self.dir, e["id"])

    def test_when_each_kind_is_due(self):
        e = lambda freq, last, **kw: {"freq": freq, "on": True, "lastSent": last, **kw}
        self.assertEqual(pc.email_due(e("day", "2026-06-27"), TODAY), ("2026-06-27", "2026-06-27"))
        self.assertIsNone(pc.email_due(e("day", "2026-06-28"), TODAY))
        self.assertIsNone(pc.email_due(e("week", "2026-06-22"), TODAY))
        self.assertEqual(pc.email_due(e("week", "2026-06-21"), TODAY), ("2026-06-21", "2026-06-27"))
        self.assertIsNone(pc.email_due(e("month", "2026-06-02"), TODAY))
        self.assertEqual(pc.email_due(e("month", "2026-05-31"), D(2026, 6, 1)), ("2026-05-01", "2026-05-31"))
        self.assertEqual(pc.email_due(e("year", "2025-12-31"), D(2026, 1, 1)), ("2025-01-01", "2025-12-31"))
        self.assertIsNone(pc.email_due(e("year", "2026-01-01"), TODAY))
        self.assertEqual(pc.email_due(e("range", None, **{"from": "2026-06-01", "to": "2026-06-10"}), TODAY), ("2026-06-01", "2026-06-10"))
        self.assertIsNone(pc.email_due(e("range", "2026-06-11", **{"from": "2026-06-01", "to": "2026-06-10"}), TODAY))
        self.assertIsNone(pc.email_due({**e("day", None), "on": False}, TODAY))

    def test_next_send_in_words(self):
        self.assertEqual(pc.email_next({"freq": "month", "on": True, "lastSent": "2026-06-28"}, TODAY), "Next: 2026-07-01")
        self.assertEqual(pc.email_next({"freq": "day", "on": True, "lastSent": "2026-06-28"}, TODAY), "Next: 2026-06-29")
        self.assertEqual(pc.email_next({"freq": "day", "on": False}, TODAY), "Paused")
        self.assertIn("next time this computer is online", pc.email_next({"freq": "range", "on": True, "lastSent": None}, TODAY))

    def test_sending_marks_sent_and_a_failure_stays_due(self):
        pc.add_email(self.dir, {"addr": "a@b.org", "freq": "day", "what": "changes"}, D(2026, 6, 27))
        pc.add_email(self.dir, {"addr": "c@d.org", "freq": "month"}, TODAY)
        sent = []
        n = pc.send_due_emails(self.dir, TODAY, lambda what, f, t: f"{what},{f},{t}", lambda *a: sent.append(a))
        self.assertEqual(n, 1)
        addr, subject, body, name, text = sent[0]
        self.assertEqual((addr, name, text), ("a@b.org", "planter-changes-2026-06-27-to-2026-06-27.csv", "changes,2026-06-27,2026-06-27"))
        self.assertIn("changelog", subject)
        self.assertEqual(pc.send_due_emails(self.dir, TODAY, lambda *a: "", lambda *a: sent.append(a)), 0)  # already sent today

        def boom(*a):
            raise OSError("no internet")
        with self.assertRaises(OSError):
            pc.send_due_emails(self.dir, D(2026, 6, 29), lambda *a: "", boom)
        self.assertEqual(pc.load(self.dir)["emails"][0]["lastSent"], "2026-06-28")  # still due next time


# ------------------------------------------------------------------ the numbers on the page
class Numbers(Base):
    def setUp(self):
        super().setUp()
        d = self.dir
        self.two_zones()
        pc.set_settings(d, {**pc.DEFAULT_SETTINGS, "heatF": 90, "freezeF": 32})
        self.a = pc.add(d, "planting", {"crop": "kale", "count": 4, "planted": "2026-06-01", "zone": 1})
        self.m = pc.add(d, "planting", {"crop": "kale", "count": 4, "planted": "2026-06-01", "zone": 2})
        pc.add_loss(d, self.m["id"], 1, "heat", "2026-06-11")       # the day after a hot day
        pc.add(d, "harvest", {"planting": self.a["id"], "date": "2026-06-20", "lb": 2})
        pc.add(d, "harvest", {"planting": self.m["id"], "date": "2026-06-25", "lb": 1})
        pc.add(d, "water", {"bed": "manual", "date": "2026-06-12", "gal": 10, "source": "city"})
        pc.add(d, "water", {"bed": "manual", "date": "2026-06-13", "gal": 2, "source": "rain"})
        pc.add(d, "check", {"bed": "manual", "date": "2026-06-15", "waterChecked": True, "algae": True, "soilTempF": 95})
        pc.add(d, "check", {"bed": "manual", "date": "2026-06-16", "waterChecked": True, "soilTempF": 70})
        pc.add(d, "labor", {"bed": "auto", "date": "2026-06-15", "minutes": 30})
        pc.set_grants(d, {"stem": True, "offgrid": True})
        # air: hot on June 10 (93°F); freezing on June 3 (30°F); the soil probe is in the auto bed
        self.journal = {"readings": [
            reading("2026-06-03T06:00:00Z", 50, 40, airTemp=-1.1, soilTemp=20),
            reading("2026-06-10T15:00:00Z", 45, 30, airTemp=34, soilTemp=31),
            reading("2026-06-20T12:00:00Z", 60, 20, airTemp=25, soilTemp=21)],
            "events": [{"time": "2026-06-10T07:00:00Z", "type": "watered", "zone": 1, "ml": pc.ML_PER_GAL},
                       {"time": "2026-06-11T07:00:00Z", "type": "skipped", "reason": "battery low"}]}
        self.data = pc.load(d)

    def test_new_rows(self):
        m = pc.metrics(self.data, self.journal, TODAY)
        hot, cold = self.row(m, "hotSurvived"), self.row(m, "freezeSurvived")
        self.assertEqual((hot["auto"], hot["of"]["auto"], hot["manual"], hot["of"]["manual"], hot["winner"]), (1, 1, 0, 1, "auto"))
        self.assertEqual((cold["auto"], cold["manual"]), (1, 1))
        self.assertAlmostEqual(self.row(m, "soilTempSafe")["auto"], 200 / 3, places=2)   # 68, 87.8 (too hot), 69.8 °F
        self.assertEqual(self.row(m, "soilTempSafe")["manual"], 50)           # checks: 95 (too hot), 70
        self.assertEqual(self.row(m, "algaeFound")["manual"], 50)
        rain_year = 2 * 0.01 / (28 / 365)
        self.assertAlmostEqual(self.row(m, "waterBillSaved")["manual"], round(rain_year, 3))
        self.assertAlmostEqual(self.row(m, "waterBillSaved")["auto"], round(1 * 0.01 / (28 / 365), 3))
        self.assertNotIn("grantsFit", [r["id"] for r in m["rows"]])   # grants aren't part of the comparison any more

    def test_categories_names_and_order(self):
        m = pc.metrics(self.data, self.journal, TODAY)
        self.assertEqual([c["id"] for c in m["cats"]], ["conditions", "cost", "harvest", "household", "resources"])  # A to Z
        firsts = {}
        for r in m["rows"]:
            firsts.setdefault(r["cat"], []).append(r["id"])
        self.assertEqual(firsts["harvest"][:7], ["survival", "yieldSqFt", "seasonWeeks", "turnaround", "hotSurvived", "freezeSurvived", "familyMeals"])
        self.assertEqual(firsts["resources"][:5], ["sunDays", "hoursPerWeek", "galPerLb", "pestChecks", "algaeFound"])
        self.assertEqual(firsts["conditions"][:6], ["moistureInRange", "soilTempSafe", "phInRange", "heatDays", "freezeDays", "rainShare"])
        self.assertEqual(firsts["cost"][:5], ["costPerLb", "tco", "payback", "waterBillSaved", "upfront"])
        self.assertEqual(firsts["household"][0], "skippedMeals")
        self.assertEqual(self.row(m, "survival")["name"], "Plants that lived")
        self.assertEqual(self.row(m, "tco")["name"], "Total over 5 years")
        self.assertEqual([c["cat"] for c in []], [])
        cats = [r["cat"] for r in m["rows"]]
        self.assertEqual(cats, sorted(cats, key=["conditions", "cost", "harvest", "household", "resources"].index))
        heat = self.row(m, "heatDays")
        self.assertTrue(heat["shared"])  # the same weather for both beds
        self.assertEqual(heat["auto"], 1)

    def test_results_come_from_the_same_rows(self):
        m = pc.metrics(self.data, self.journal, TODAY)
        res = {x["id"]: x for x in m["results"]}
        surv = res["survival"]
        self.assertEqual((surv["mine"], surv["other"], surv["diff"], surv["vs"], surv["winner"]), (100, 75, 25, "in the normal garden", "auto"))
        self.assertEqual(res["heatDays"]["vs"], "same weather in both beds")
        self.assertIsNone(res["heatDays"]["diff"])
        self.assertEqual(res["drumDays"]["other"], None)   # only the planter has a drum
        for x in m["results"]:
            r = self.row(m, x["id"])
            self.assertEqual(x["mine"], r["auto"])

    def test_household_results_compare_with_before_the_garden(self):
        pc.add(self.dir, "household", {"label": "F1", "month": "2026-04", "group": "baseline", "skippedMeals": 5})
        pc.add(self.dir, "household", {"label": "F1", "month": "2026-06", "group": "auto", "skippedMeals": 2})
        pc.add(self.dir, "household", {"label": "F2", "month": "2026-06", "group": "manual", "skippedMeals": 4})
        m = pc.metrics(pc.load(self.dir), self.journal, TODAY)
        x = next(x for x in m["results"] if x["id"] == "skippedMeals")
        self.assertEqual((x["mine"], x["other"], x["diff"], x["vs"], x["winner"]), (2, 5, -3, "before the garden", "auto"))

    def test_time_spans(self):
        self.assertEqual(pc.period(self.data, TODAY, "all")[:2], ("2026-06-01", "2026-06-28"))
        self.assertEqual(pc.period(self.data, TODAY, {"from": "2026-06-20", "to": "2026-06-10"})[:2], ("2026-06-10", "2026-06-20"))
        self.assertEqual(pc.period(self.data, TODAY, {"from": "2026-06-15", "to": ""}), ("2026-06-15", "2026-06-28", 14))
        self.data["settings"]["from"] = "2026-06-20"
        self.assertEqual(pc.period(self.data, TODAY)[0], "2026-06-20")          # Settings' dates when nothing is picked
        self.assertEqual(pc.period(self.data, TODAY, "all")[0], "2026-06-01")   # "All time" ignores them
        self.assertIsNone(pc.clean_span("bogus"))
        m = pc.metrics(self.data, self.journal, TODAY, {"from": "2026-06-21", "to": "2026-06-28"})
        self.assertEqual(self.row(m, "yield")["auto"], None)    # the June 20 harvest is outside
        self.assertEqual(self.row(m, "yield")["manual"], 1)

    def test_changelog(self):
        c = pc.changelog(self.data, self.journal, {1: "Front", 2: "Back"})
        kinds = [x["kind"] for x in c]
        for k in ("planting", "loss", "harvest", "water", "check", "labor", "planter"):
            self.assertIn(k, kinds)
        dates = [x["date"] for x in c]
        self.assertEqual(dates, sorted(dates, reverse=True))   # newest first
        first = c[0]
        self.assertEqual((first["kind"], first["date"]), ("harvest", "2026-06-25"))
        self.assertEqual(first["text"], "kale · 1 lb")
        self.assertEqual((first["record"], first["pid"]), ("harvest", self.m["id"]))
        loss = next(x for x in c if x["kind"] == "loss")
        self.assertEqual((loss["text"], loss["where"], loss.get("record")), ("kale · 1 lost to heat", "Zone 2 · Back · Normal garden", None))
        ev = next(x for x in c if x["kind"] == "planter" and x["zone"] == 1)
        self.assertEqual((ev["text"], ev["where"]), ("Watered · 3785.41 ml", "Zone 1 · Front"))
        skip = next(x for x in c if x["kind"] == "planter" and not x["zone"])
        self.assertEqual((skip["text"], skip["where"]), ("Skipped a watering · battery low", "Whole planter"))
        self.assertEqual(len({x["key"] for x in c}), len(c))
        pc.set_stage(self.dir, self.a["id"], "sprout", "2026-06-08", "first leaves")
        st = next(x for x in pc.changelog(pc.load(self.dir)) if x["kind"] == "stage")
        self.assertEqual(st["text"], "kale · reached sprout · first leaves")

    def test_journey(self):
        pc.set_stage(self.dir, self.a["id"], "sprout", "2026-06-06")
        pc.set_stage(self.dir, self.m["id"], "sprout", "2026-06-09")
        J = pc.journey(pc.load(self.dir), self.journal, self.a["id"], TODAY, {1: "Front", 2: "Back"})
        me, pa = J["me"], J["partner"]
        self.assertEqual((me["zone"], me["zoneName"], me["bed"], me["age"], me["left"], me["lb"], me["firstHarvestDay"]), (1, "Front", "auto", 27, 4, 2, 19))
        self.assertEqual([(h["stage"], h["day"]) for h in me["history"]], [("seed", 0), ("sprout", 5)])
        self.assertEqual((pa["id"], pa["zone"], pa["left"], pa["lb"]), (self.m["id"], 2, 3, 1))
        self.assertEqual([p["value"] for p in me["moisture"]], [50, 45, 60])
        self.assertEqual([p["day"] for p in me["moisture"]], [2, 9, 19])
        self.assertAlmostEqual(me["moistInRange"], 100)
        self.assertAlmostEqual(pa["moistInRange"], 100 / 3, places=0)  # 40 in range; 30 and 20 too dry
        self.assertEqual((me["waterGal"], pa["waterGal"], me["workHours"]), (1, 12, 0.5))
        self.assertEqual(J["stages"], ["seed", "sprout", "seedling", "sapling", "adult", "harvesting"])
        self.assertEqual([round(p["value"]) for p in J["airTemp"]], [30, 93, 77])
        self.assertFalse(J["paceCustom"])
        self.assertEqual(round(me["meals"], 2), 2)
        with self.assertRaisesRegex(ValueError, "isn't in the list"):
            pc.journey(self.data, self.journal, "nope", TODAY)
        alone = pc.add(self.dir, "planting", {"crop": "okra", "count": 1, "planted": "2026-06-01", "zone": 1})
        self.assertIsNone(pc.journey(pc.load(self.dir), {}, alone["id"], TODAY)["partner"])

    def test_report_file(self):
        v = pc.view(self.dir, self.journal, None, None, TODAY, "all")
        both = pc.report_csv(v, "both")
        self.assertIn("Metrics log, 2026-06-01 to 2026-06-28", both)
        self.assertIn("Changelog, 2026-06-01 to 2026-06-28", both)
        self.assertIn("Plants that lived", both)
        self.assertIn("Results · Harvest", both)
        self.assertIn("kale · 1 lost to heat", both)
        self.assertNotIn("Changelog", pc.report_csv(v, "metrics"))
        self.assertNotIn("Metrics log", pc.report_csv(v, "changes"))
        short = pc.report_csv(pc.view(self.dir, self.journal, None, None, TODAY, {"from": "2026-06-20", "to": "2026-06-28"}), "changes")
        self.assertNotIn("2026-06-12", short)   # changes outside the span are left out
        self.assertIn("2026-06-25", short)

    def test_view_and_act(self):
        layout = {"zones": [{"zone": 1, "tank": 1}, {"zone": 2, "tank": 1}]}
        v = pc.view(self.dir, self.journal, layout, {"zones": [{"zone": 1, "name": "Front", "enabled": True}]}, TODAY, {"from": "2026-06-10", "to": ""}, True)
        self.assertEqual((v["span"], v["emailReady"], v["flow"]), ({"from": "2026-06-10", "to": ""}, True, pc.FLOW))
        self.assertEqual([z["setup"] for z in v["zones"]], ["auto", "manual"])
        p = next(x for x in v["plantings"] if x["id"] == self.a["id"])
        self.assertEqual((p["next"], p["stagesList"][-1]), ("sprout", "harvesting"))
        self.assertEqual(v["metrics"]["period"]["from"], "2026-06-10")
        self.assertTrue(v["changelog"])
        d = self.dir
        self.assertEqual(pc.act(d, {"action": "zone-setup", "zone": 2, "setup": "auto"})[0]["zones"], [1, 2])
        self.assertEqual(pc.act(d, {"action": "pace", "crop": "kale", "days": {"harvesting": 45}})[-1]["day"], 45)
        own = pc.act(d, {"action": "preset-save", "preset": {"name": "Okra"}})
        pc.act(d, {"action": "preset-delete", "id": own["id"]})
        self.assertEqual(pc.act(d, {"action": "zone-preset", "zone": 1, "name": "Kale"}), {"1": "Kale"})
        e = pc.act(d, {"action": "email-add", "email": {"addr": "a@b.org"}})
        self.assertFalse(pc.act(d, {"action": "email-toggle", "id": e["id"]})["on"])
        pc.act(d, {"action": "email-delete", "id": e["id"]})
        self.assertEqual(pc.act(d, {"action": "stage", "id": self.a["id"], "stage": "seedling", "date": "2026-06-12", "note": "n"})["stages"][-1]["note"], "n")


if __name__ == "__main__":
    unittest.main()
