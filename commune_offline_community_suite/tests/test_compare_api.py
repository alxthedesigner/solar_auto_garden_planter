"""API tests for the Compare tab: the real Commune server, called over HTTP like the page does.

Run from commune_offline_community_suite/:  python3 -m unittest discover -s tests -v
"""

import datetime
import json
import os
import shutil
import sys
import tempfile
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import commune_test_server  # noqa: E402

TMP = SRV = PORT = None


def setUpModule():
    global TMP, SRV, PORT
    TMP = tempfile.mkdtemp(prefix="cmp-api-")
    SRV, PORT, _ = commune_test_server.start(TMP, commune_test_server.seed_planter)


def tearDownModule():
    SRV.shutdown()
    shutil.rmtree(TMP, ignore_errors=True)


def raw(path):
    """GET; returns (status, content type, bytes)."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", timeout=10) as r:
            return r.status, r.headers.get("Content-Type"), r.read()
    except urllib.error.HTTPError as ex:
        return ex.code, ex.headers.get("Content-Type"), ex.read()


def call(path, body=None, origin=None):
    """GET (no body) or POST JSON. Returns (status, json)."""
    headers = {"Content-Type": "application/json", "Origin": origin or f"http://127.0.0.1:{PORT}"}
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data=None if body is None else json.dumps(body).encode(),
                                 method="GET" if body is None else "POST", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as ex:
        return ex.code, json.loads(ex.read())


class CompareApi(unittest.TestCase):
    def setUp(self):
        try:
            os.remove(os.path.join(TMP, "planter", "compare.json"))
        except OSError:
            pass

    def post(self, body):
        st, v = call("/api/planter/compare", body)
        self.assertEqual(st, 200, v)
        return v

    def test_get_view(self):
        st, v = call("/api/planter/compare")
        self.assertEqual(st, 200)
        for k in ("beds", "plantings", "harvests", "water", "labor", "checks", "costs", "households", "materials", "grants",
                  "settings", "metrics", "zones", "crops", "stages", "grantList", "today"):
            self.assertIn(k, v)
        self.assertEqual([z["zone"] for z in v["zones"]], [1, 2])  # from the planter's reported layout
        self.assertEqual(v["metrics"]["beds"]["auto"]["moistureSource"], "sensor")  # zones 1 and 2 feed the auto bed by default
        self.assertAlmostEqual(v["metrics"]["beds"]["auto"]["sensorGal"], 3000 / 3785.41, places=4)
        self.assertIsNotNone(v["metrics"]["planter"]["batteryLow"])

    def test_page_and_script_are_served(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/compare.js", timeout=10) as r:
            self.assertIn(b"renderPlCompare", r.read())
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/", timeout=10) as r:
            html = r.read()
        for needle in (b'id="pl-compare"', b'data-pltab="compare"', b'data-pltab="log"', b'src="compare.js"', b'id="pl-zones"',
                       b'id="pl-journey"', b'id="cmp-impact"', b'id="cmp-results"', b'id="log-table"', b'id="log-list"', b'id="pl-modal"',
                       b'data-open="download"', b'data-open="email"', b'id="pl-connections"', b'id="pl-bridge"', b'id="pl-cards"'):
            self.assertIn(needle, html)

    def test_full_round_trip(self):
        v = self.post({"action": "beds", "beds": [{"bed": "auto", "zones": [1], "soilProbe": True}, {"bed": "manual", "zones": [2]}]})
        self.assertEqual([b["zones"] for b in v["beds"]], [[1], [2]])
        v = self.post({"action": "add", "kind": "planting", "record": {"bed": "auto", "crop": "kale", "count": 4, "planted": v["today"]}})
        pid = v["plantings"][0]["id"]
        self.assertEqual(v["plantings"][0]["expected"], "seed")
        v = self.post({"action": "next-stage", "id": pid})
        self.assertEqual(v["plantings"][0]["stage"], "sprout")
        v = self.post({"action": "stage", "id": pid, "stage": "adult"})
        self.assertEqual(v["plantings"][0]["stage"], "adult")
        v = self.post({"action": "loss", "id": pid, "count": 1, "cause": "pests"})
        self.assertEqual(v["plantings"][0]["left"], 3)
        v = self.post({"action": "add", "kind": "harvest", "record": {"planting": pid, "date": v["today"], "lb": 2}})
        hid = v["harvests"][0]["id"]
        row = lambda v, rid: next(r for r in v["metrics"]["rows"] if r["id"] == rid)
        self.assertEqual(row(v, "yield")["auto"], 2)
        v = self.post({"action": "update", "kind": "harvest", "id": hid, "record": {"lb": 3}})
        self.assertEqual(row(v, "yield")["auto"], 3)
        self.assertEqual(row(v, "moistureInRange")["manual"] is not None, True)  # zone 2's sensor measures the normal garden
        v = self.post({"action": "add", "kind": "household", "record": {"label": "A", "month": v["today"][:7], "group": "auto", "skippedMeals": 1}})
        self.assertEqual(row(v, "skippedMeals")["auto"], 1)
        v = self.post({"action": "settings", "settings": {**v["settings"], "laborRate": 22}})
        self.assertEqual(v["settings"]["laborRate"], 22)
        v = self.post({"action": "grants", "grants": {"stem": True}})
        self.assertTrue(v["grants"]["stem"])
        v = self.post({"action": "materials", "materials": [{**m, "status": "yes"} for m in v["materials"]]})
        self.assertTrue(all(m["status"] == "yes" for m in v["materials"]))   # kept, though the page no longer shows it
        v = self.post({"action": "delete", "kind": "harvest", "id": hid})
        self.assertEqual(v["harvests"], [])
        st, v2 = call("/api/planter/compare")
        self.assertEqual(v2["settings"]["laborRate"], 22)  # kept on disk

    def test_errors_come_back_as_plain_messages(self):
        st, v = call("/api/planter/compare", {"action": "add", "kind": "harvest", "record": {"bed": "auto", "crop": "kale", "date": "2026-06-01"}})
        self.assertEqual((st, v["error"]), (400, "How many pounds? (more than 0)"))
        st, v = call("/api/planter/compare", {"action": "beds", "beds": [{"bed": "auto", "zones": [1]}, {"bed": "manual", "zones": [1]}]})
        self.assertEqual(st, 400)
        self.assertIn("can't measure both beds", v["error"])
        st, v = call("/api/planter/compare", {"action": "nope"})
        self.assertEqual((st, v["error"]), (400, "Unknown action"))

    def test_other_websites_cant_change_it(self):
        st, v = call("/api/planter/compare", {"action": "grants", "grants": {"stem": True}}, origin="http://evil.example")
        self.assertEqual(st, 403)
        self.assertFalse(call("/api/planter/compare")[1]["grants"]["stem"])

    def test_works_without_a_drive(self):
        st, s = call("/api/state")
        self.assertEqual(st, 200)
        self.assertIsNone(s.get("drive"))
        self.post({"action": "add", "kind": "labor", "record": {"bed": "manual", "date": "2026-06-01", "minutes": 20}})


class PlanterPagesApi(unittest.TestCase):
    """The routes behind the Watering, Compare, Log and plant journey pages."""

    def setUp(self):
        for f in ("compare.json",):
            try:
                os.remove(os.path.join(TMP, "planter", f))
            except OSError:
                pass
        shutil.rmtree(os.path.join(TMP, "sdcard"), ignore_errors=True)
        st, self.settings = call("/api/planter")
        self.post = CompareApi.post.__get__(self)

    def plant(self, zone=1, crop="kale"):
        v = self.post({"action": "add", "kind": "planting", "record": {"crop": crop, "count": 3, "planted": datetime.date.today().isoformat(), "zone": zone}})
        return v["plantings"][-1]

    def test_time_spans_from_the_page(self):
        today = datetime.date.today().isoformat()
        st, v = call("/api/planter/compare?all=1")
        self.assertEqual((st, v["span"]), (200, "all"))
        st, v = call(f"/api/planter/compare?from=2026-01-01&to={today}")
        self.assertEqual((v["metrics"]["period"]["from"], v["metrics"]["period"]["to"]), ("2026-01-01", today))
        v = self.post({"action": "view", "span": {"from": "2026-02-01", "to": "2026-02-10"}})
        self.assertEqual(v["metrics"]["period"], {"from": "2026-02-01", "to": "2026-02-10", "days": 10})
        self.assertIn("changelog", v)
        self.assertFalse(v["emailReady"])   # no mail server in the tests

    def test_journey(self):
        p = self.plant()
        st, j = call(f"/api/planter/journey?id={p['id']}")
        self.assertEqual(st, 200)
        self.assertEqual((j["me"]["id"], j["me"]["zone"], j["me"]["zoneName"]), (p["id"], 1, "Zone 1"))
        self.assertTrue(all(set(x) == {"day", "value"} and x["day"] >= 0 for x in j["me"]["moisture"]))  # zone 1 readings since planting
        self.assertEqual(len(j["airTemp"]), len(j["soilTemp"]))
        self.assertEqual(j["stages"][-1], "harvesting")
        st, e = call("/api/planter/journey?id=nope")
        self.assertEqual((st, e["error"]), (400, "That planting isn't in the list any more"))

    def test_report_file(self):
        self.plant()
        st, ctype, body = raw("/api/planter/report.csv?what=both&all=1")
        self.assertEqual((st, ctype), (200, "text/csv; charset=utf-8"))
        text = body.decode()
        self.assertIn("Metrics log,", text)
        self.assertIn("Changelog,", text)
        self.assertIn("kale · 3 seeds", text)
        self.assertNotIn("Changelog,", raw("/api/planter/report.csv?what=metrics&all=1")[2].decode())
        self.assertNotIn("Metrics log,", raw("/api/planter/report.csv?what=changes&all=1")[2].decode())

    def test_report_onto_the_sd_card(self):
        st, v = call("/api/planter/report/card", {"path": "/nowhere", "what": "both"})
        self.assertEqual((st, v["error"]), (400, "Plug in the planter's SD card first"))
        card = os.path.join(TMP, "sdcard")
        os.makedirs(card)
        st, v = call("/api/planter/report/card", {"path": card, "what": "metrics", "span": "all"})
        self.assertEqual(st, 200, v)
        with open(os.path.join(card, v["file"]), encoding="utf-8") as f:
            self.assertIn("Metrics log,", f.read())
        self.assertEqual(call("/api/planter")[1]["cards"][0]["name"], "PLANTER-SD")

    def test_a_preset_sets_the_zone_watering_on_the_planter(self):
        v = self.post({"action": "use-preset", "zone": 2, "id": "tomato"})
        self.assertEqual(v["zonePresets"], {"2": "Cherry tomato"})
        z = next(z for z in call("/api/planter")[1]["settings"]["zones"] if z["zone"] == 2)
        self.assertEqual((z["mode"], z["moistureBelow"], z["ml"], z["maxMlPerDay"]), ("moisture", 35, 800, 3000))
        st, e = call("/api/planter/compare", {"action": "use-preset", "zone": 2, "id": "durian"})
        self.assertEqual((st, e["error"]), (400, "Pick a preset and a zone"))
        # changing that zone's watering by hand: it no longer follows the preset
        s = call("/api/planter")[1]["settings"]
        for x in s["zones"]:
            if x["zone"] == 2:
                x["ml"] = 900
        st, r = call("/api/planter/settings", {"settings": s})
        self.assertEqual(st, 200)
        self.assertEqual(call("/api/planter/compare")[1]["zonePresets"], {})

    def test_zone_setup_and_plantings_follow(self):
        p = self.plant(zone=2)
        v = self.post({"action": "zone-setup", "zone": 2, "setup": "manual"})
        self.assertEqual(next(z for z in v["zones"] if z["zone"] == 2)["setup"], "manual")
        self.assertEqual(next(x for x in v["plantings"] if x["id"] == p["id"])["bed"], "manual")
        self.post({"action": "zone-setup", "zone": 2, "setup": "auto"})

    def test_email_reports_send_when_a_mail_server_is_set(self):
        import offgrid
        self.assertEqual(offgrid.planter_send_emails(), 0)  # no mail server: nothing goes out
        self.post({"action": "email-add", "email": {"addr": "a@b.org", "freq": "range", "from": "2026-01-01", "to": "2026-01-31", "what": "metrics"}})
        sent = []
        os.environ["COMMUNE_SMTP_HOST"] = "mail.example.org"
        real = offgrid.smtp_send
        offgrid.smtp_send = lambda cfg, *a: sent.append((cfg["host"],) + a)
        try:
            self.assertTrue(call("/api/planter/compare")[1]["emailReady"])
            self.assertEqual(offgrid.planter_send_emails(), 1)
            self.assertEqual(offgrid.planter_send_emails(), 0)  # sent once
        finally:
            offgrid.smtp_send = real
            del os.environ["COMMUNE_SMTP_HOST"]
        host, addr, subject, body, name, text = sent[0]
        self.assertEqual((host, addr, name), ("mail.example.org", "a@b.org", "planter-metrics-2026-01-01-to-2026-01-31.csv"))
        self.assertIn("Metrics log, 2026-01-01 to 2026-01-31", text)


if __name__ == "__main__":
    unittest.main()


class GardenSightingsApi(unittest.TestCase):
    """Pests and visitors added to a zone from Garden identification count in the Compare and Log tabs."""

    def setUp(self):
        try:
            os.remove(os.path.join(TMP, "planter", "compare.json"))
        except OSError:
            pass
        self.post = CompareApi.post.__get__(self)

    def test_planter_page_lists_identified_garden_finds(self):
        st, r = call("/api/field/sample", {})
        self.assertEqual(st, 200, r)
        st, v = call("/api/planter")
        self.assertEqual(st, 200)
        names = {f["name"]: f for f in v["gardenFinds"]}
        self.assertEqual(names["Black-tailed deer"]["kind"], "pest")       # the sample says it's a pest to plants
        self.assertEqual(names["Black-tailed deer"]["upload"], "commune-sample")
        self.assertEqual(names["Turkey tail"]["kind"], "disease")
        self.assertEqual(names["Common yarrow"]["kind"], "weed")
        self.assertNotIn("Spanish", names)                                # not a garden find
        self.assertTrue(names["Common yarrow"]["identified"])
        self.assertTrue(any(not f["identified"] for f in v["gardenFinds"]))  # unidentified ones can be added too
        self.assertTrue(all(f["category"] in ("plant", "fungus", "animal") for f in v["gardenFinds"]))

    def test_a_pest_added_to_a_zone_counts_in_compare_and_log(self):
        today = datetime.date.today().isoformat()
        v = self.post({"action": "add", "kind": "sighting", "record": {"zone": 1, "name": "Black-tailed deer", "kind": "pest",
                       "date": today, "find": {"upload": "commune-sample", "entry": "a-001"}}})
        self.assertEqual(len(v["sightings"]), 1)
        s = v["sightings"][0]
        self.assertEqual((s["bed"], s["find"]), ("auto", {"upload": "commune-sample", "entry": "a-001"}))
        row = next(r for r in v["metrics"]["rows"] if r["id"] == "pestSightings")
        self.assertEqual((row["auto"], row["manual"], row["winner"]), (1, 0, "manual"))
        entry = next(c for c in v["changelog"] if c["kind"] == "sighting")
        self.assertEqual((entry["text"], entry["record"], entry["rid"]), ("Black-tailed deer · pest", "sighting", s["id"]))
        self.assertIn("pestSightings", {r["id"] for r in v["metrics"]["rows"] if r["cat"] == "conditions"})
        # the Log tab's report has it too
        st, ctype, body = raw("/api/planter/report.csv?all=1")
        self.assertEqual(st, 200)
        self.assertIn("Black-tailed deer · pest", body.decode())
        # and deleting it takes it out again
        v = self.post({"action": "delete", "kind": "sighting", "id": s["id"]})
        self.assertEqual(v["sightings"], [])

    def test_a_sighting_without_a_name_says_whats_needed(self):
        st, v = call("/api/planter/compare", {"action": "add", "kind": "sighting", "record": {"zone": 1, "date": "2026-06-01"}})
        self.assertEqual(st, 400)
        self.assertRegex(v["error"], "What did you see")
