"""Each zone has its own settings (battery, drum warning, readings, reports, watering times). Older planter-wide
settings fill in every zone, and the planter-wide values older firmware reads are worked out from the zones."""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import planter  # noqa: E402


class ZoneSettings(unittest.TestCase):
    def test_old_planter_wide_settings_fill_every_zone(self):
        s = planter.clean_settings({"wakeMinutes": 30, "reportEveryWakes": 2, "wateringHours": [6, 18], "minBattery": 35,
                                    "warnAtWaterings": 3})
        for z in s["zones"]:
            self.assertEqual([z["wakeMinutes"], z["reportEveryWakes"], z["wateringHours"], z["minBattery"], z["warnAtWaterings"]],
                             [30, 2, [6, 18], 35, 3])

    def test_each_zone_keeps_its_own_and_the_board_takes_the_fastest(self):
        s = planter.clean_settings({"zones": [
            {"zone": 1, "mode": "schedule", "wakeMinutes": 120, "reportEveryWakes": 6, "minBattery": 40, "warnAtWaterings": 1, "wateringHours": [6]},
            {"zone": 2, "mode": "schedule", "wakeMinutes": 30, "reportEveryWakes": 2, "minBattery": 20, "warnAtWaterings": 4, "wateringHours": [20, 20, 99],
             "startDate": "2026-12-20"}]},
            used={1, 2})
        z1, z2 = s["zones"][0], s["zones"][1]
        self.assertEqual([z1["wakeMinutes"], z1["minBattery"], z1["wateringHours"]], [120, 40, [6]])
        self.assertEqual(z2["wateringHours"], [20])                      # once each, 0-23 only
        self.assertEqual([z2["startDate"], z1["startDate"]], ["2026-12-20", ""])
        self.assertEqual([s["wakeMinutes"], s["reportEveryWakes"], s["minBattery"], s["warnAtWaterings"], s["wateringHours"]],
                         [30, 2, 20, 4, [6, 20]])

    def test_soil_zones_have_no_times(self):
        # zones that water when the soil gets dry are checked at every reading: older firmware gets every hour
        s = planter.clean_settings({"zones": [{"zone": 1, "mode": "moisture"}, {"zone": 2, "mode": "moisture"}]}, used={1, 2})
        self.assertEqual(s["wateringHours"], list(range(24)))
        self.assertEqual(planter.clean_settings({"zones": [{"zone": 1, "startDate": "2026-02-30"}]})["zones"][0]["startDate"], "")

    def test_old_tank_names_become_water_drums(self):
        s = planter.clean_settings({"tanks": [{"tank": 1, "name": "Rain drum"}, {"tank": 2, "name": "Drum 2"}, {"tank": 3, "name": "Back fence"}]})
        self.assertEqual([t["name"] for t in s["tanks"][:3]], ["Water drum", "Water drum 2", "Back fence"])

    def test_zones_the_planter_doesnt_have_dont_set_its_pace(self):
        s = planter.clean_settings({"zones": [{"zone": 1, "wakeMinutes": 120}, {"zone": 2, "wakeMinutes": 120},
                                              {"zone": 5, "wakeMinutes": 5}]}, used={1, 2})
        self.assertEqual(s["wakeMinutes"], 120)


if __name__ == "__main__":
    unittest.main()
