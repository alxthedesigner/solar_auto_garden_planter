// Tests planter_logic.h (settings and the watering rules) on a computer, with no ESP32. Run ./run.sh.
//
//   planter_test                run the tests
//   planter_test apply ZONES    read settings JSON on stdin (planter.json from Commune, the SD card's settings.json, or
//                               what the phone page posts), apply it the way the planter does, and print the
//                               settings the planter would then use (and report back), for a planter with ZONES zones
#include <stdio.h>
#include <iostream>
#include <iterator>
#include <string>

#include "../../src/planter_logic.h"

static int failures = 0, checks = 0;
#define CHECK(cond)                                                     \
  do {                                                                  \
    checks++;                                                           \
    if (!(cond)) { failures++; printf("FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond); } \
  } while (0)

static const int HOURS[] = {7, 19};
static const int ZONE_TANK_2[] = {1, 1};
static const int ZONE_TANK_8[] = {1, 1, 2, 2, 3, 3, 4, 4};

static Settings fresh() {
  Settings c;
  defaultSettings(c, HOURS, 2);
  return c;
}
static bool apply(Settings &c, const char *json) {
  JsonDocument d;
  if (deserializeJson(d, json)) return false;
  return applySettings(c, d.as<JsonVariantConst>());
}
static ZoneInput dry(int moisture = 20) { return {moisture, false, 80, 0, 100, -1000}; }

static void testDefaults() {
  Settings c = fresh();
  for (int z = 0; z < MAX_ZONES; z++) {
    CHECK(c.zones[z].hours == ((1UL << 7) | (1UL << 19)));
    CHECK(c.zones[z].wakeMinutes == 60 && c.zones[z].reportEvery == 3 && c.zones[z].minBattery == 25 && c.zones[z].warnWaterings == 1);
    CHECK(c.zones[z].enabled && !c.zones[z].schedule);
    CHECK(c.zones[z].moistureBelow == 40 && c.zones[z].ml == 1000 && c.zones[z].maxMlPerDay == 4000);
  }
}

// What Commune writes (planter.json): extra keys like names, tanks and growing are ignored by the planter.
static void testCommuneSettings() {
  Settings c = fresh();
  CHECK(apply(c, R"({"communePlanterSettings":1,"settingsChanged":"2026-11-22T09:00:00-08:00","utcOffset":-28800,
    "wakeMinutes":30,"reportEveryWakes":2,"wateringHours":[19,6,7,7,30,-1],"minBattery":35,
    "tanks":[{"tank":1,"name":"Rain drum"}],
    "zones":[{"zone":1,"name":"Tomatoes","enabled":true,"mode":"moisture","everyDays":1,"moistureBelow":35,"ml":1500,"maxMlPerDay":3000},
             {"zone":2,"name":"Herbs","enabled":false,"mode":"schedule","everyDays":3,"moistureBelow":30,"ml":500,"maxMlPerDay":1000},
             {"zone":9,"ml":1},{"zone":0,"ml":1}],
    "growing":{"1":[{"name":"Tomato"}]}})"));
  // the older planter-wide format: the top level applies to every zone
  CHECK(c.zones[0].wakeMinutes == 30 && c.zones[1].reportEvery == 2 && c.zones[7].minBattery == 35 && c.utcOffset == -28800);
  CHECK(c.zones[0].hours == ((1UL << 6) | (1UL << 7) | (1UL << 19)));  // once each, 0-23 only
  CHECK(c.zones[0].moistureBelow == 35 && c.zones[0].ml == 1500 && c.zones[0].maxMlPerDay == 3000 && !c.zones[0].schedule);
  CHECK(!c.zones[1].enabled && c.zones[1].schedule && c.zones[1].everyDays == 3 && c.zones[1].ml == 500);
  CHECK(c.zones[2].ml == 1000);  // zones not sent keep theirs
}

// The phone page sends only what's on it; the rest stays.
static void testPartialAndRanges() {
  Settings c = fresh();
  CHECK(apply(c, R"({"wateringHours":[8],"zones":[{"zone":2,"ml":250}]})"));
  CHECK(c.zones[0].hours == (1UL << 8) && c.zones[0].wakeMinutes == 60);
  CHECK(c.zones[1].ml == 250 && c.zones[1].moistureBelow == 40 && c.zones[0].ml == 1000);
  CHECK(apply(c, R"({"wakeMinutes":1,"minBattery":200,"zones":[{"zone":1,"ml":999999,"everyDays":0,"moistureBelow":-5}]})"));
  CHECK(c.zones[1].wakeMinutes == 5 && c.zones[1].minBattery == 90);
  CHECK(c.zones[0].ml == 20000 && c.zones[0].everyDays == 1 && c.zones[0].moistureBelow == 0);
  CHECK(apply(c, R"({"wateringHours":[]})") && c.zones[0].hours == 0);  // no watering hours: never waters
  CHECK(!apply(c, "[1,2]") && !apply(c, "not json"));
}

static void testRoundTrip(int zones, const int *zoneTank, int tanks) {
  Settings a = fresh();
  CHECK(apply(a, R"({"wateringHours":[5,6,7,8],"zones":[{"zone":1,"mode":"schedule","everyDays":7,"ml":300},{"zone":8,"enabled":false}]})"));
  Layout l = {zones, tanks, zoneTank, false, false};
  JsonDocument d;
  settingsToJson(a, l, d.to<JsonObject>());
  CHECK(d["zones"].size() == (size_t)zones);
  CHECK(d["layout"]["zones"].size() == (size_t)zones && d["layout"]["tanks"].size() == (size_t)tanks);
  CHECK(d["layout"]["zones"][zones - 1]["tank"] == zoneTank[zones - 1]);
  Settings b = fresh();
  CHECK(applySettings(b, d.as<JsonVariantConst>()));
  CHECK(b.zones[0].hours == 0x1E0 && b.zones[0].schedule && b.zones[0].everyDays == 7 && b.zones[0].ml == 300);
  CHECK(b.zones[zones - 1].enabled == a.zones[zones - 1].enabled);
}

// Each zone has its own settings; the board wakes and reports at the most frequent zone's pace.
static void testPerZone() {
  Settings c = fresh();
  CHECK(apply(c, R"({"zones":[{"zone":1,"wakeMinutes":120,"reportEveryWakes":6,"minBattery":40,"warnAtWaterings":3,"wateringHours":[6]},
                              {"zone":2,"wakeMinutes":30,"reportEveryWakes":2,"minBattery":20,"warnAtWaterings":1,"wateringHours":[20]}]})"));
  CHECK(c.zones[0].wakeMinutes == 120 && c.zones[0].minBattery == 40 && c.zones[0].hours == (1UL << 6));
  CHECK(c.zones[1].wakeMinutes == 30 && c.zones[1].hours == (1UL << 20));
  CHECK(boardWakeMinutes(c, 2) == 30 && boardReportEvery(c, 2) == 2);
  CHECK(boardMinBattery(c, 2) == 20 && boardBatteryWarn(c, 2) == 40);
  // the battery limit is each zone's own
  ZoneInput in = dry(); in.battery = 30;
  CHECK(decideZone(c, 0, in).reason == R_BATTERY && decideZone(c, 1, in).water);
  // each zone waters at its own hours
  uint32_t day = 1763769600;
  apply(c, R"({"zones":[{"zone":1,"mode":"schedule"},{"zone":2,"mode":"schedule"}]})");
  CHECK(wateringSlot(c, 0, true, day + 6 * 3600) >= 0 && wateringSlot(c, 1, true, day + 6 * 3600) == -1);
  CHECK(wateringSlot(c, 1, true, day + 20 * 3600) >= 0);
  CHECK(secondsToNextWateringHour(c, 2, day + 7 * 3600) == 13 * 3600 + 20);  // zone 2 at 20:00
  // a drum warns at the earliest warning of the zones it feeds
  Layout l = {2, 1, ZONE_TANK_2, false, false};
  CHECK(tankWarnWaterings(c, l, 1) == 3);
  // written back per zone, with what the board does overall at the top
  JsonDocument d;
  settingsToJson(c, l, d.to<JsonObject>());
  CHECK(d["zones"][0]["wakeMinutes"] == 120 && d["zones"][1]["minBattery"] == 20 && d["zones"][0]["wateringHours"][0] == 6);
  CHECK(d["wakeMinutes"] == 30 && d["reportEveryWakes"] == 2 && d["warnAtWaterings"] == 3);
  Settings b = fresh();
  CHECK(applySettings(b, d.as<JsonVariantConst>()) && b.zones[0].wakeMinutes == 120 && b.zones[1].wakeMinutes == 30 && b.zones[0].hours == (1UL << 6));
}

static void testCommuneOnlyWhenChanged() {
  CHECK(communeSettingsAreNew("2026-11-22T09:00:00Z", ""));
  CHECK(!communeSettingsAreNew("2026-11-22T09:00:00Z", "2026-11-22T09:00:00Z"));  // a phone change stays
  CHECK(communeSettingsAreNew("2026-11-23T10:00:00Z", "2026-11-22T09:00:00Z"));
  CHECK(!communeSettingsAreNew("", "x") && !communeSettingsAreNew(nullptr, ""));
}

static void testSlots() {
  Settings c = fresh();  // 7 and 19, UTC
  apply(c, R"({"zones":[{"zone":1,"mode":"schedule"},{"zone":2,"mode":"schedule"}]})");  // watering hours are for schedules
  uint32_t day = 1763769600;  // 2025-11-22 00:00 UTC
  CHECK(wateringSlot(c, 0, true, day + 7 * 3600 + 30) >= 0);
  CHECK(wateringSlot(c, 0, true, day + 8 * 3600) == -1);
  CHECK(wateringSlot(c, 0, true, day + 7 * 3600) == wateringSlot(c, 0, true, day + 7 * 3600 + 3599));  // once per hour
  CHECK(secondsToNextWateringHour(c, 2, day + 8 * 3600) == 11 * 3600 + 20);
  c.utcOffset = -8 * 3600;  // 7:00 local is 15:00 UTC
  CHECK(wateringSlot(c, 0, true, day + 15 * 3600) >= 0 && wateringSlot(c, 0, true, day + 7 * 3600) == -1);
  CHECK(wateringSlot(c, 0, false, 1000) == 0 && wateringSlot(c, 0, false, 50000) == 1);  // no clock: every 12 hours
  apply(c, R"({"wateringHours":[]})");
  CHECK(secondsToNextWateringHour(c, 2, day) == 0);
  // When the soil gets dry: no watering hours, any hour can water (once an hour)
  Settings m = fresh();
  CHECK(wateringSlot(m, 0, true, day + 8 * 3600) >= 0 && wateringSlot(m, 0, true, day + 13 * 3600) >= 0);
  CHECK(wateringSlot(m, 0, true, day + 8 * 3600) == wateringSlot(m, 0, true, day + 8 * 3600 + 1800));
  CHECK(boardHours(m, 2) == 0 && secondsToNextWateringHour(m, 2, day) == 0);  // nothing to wake early for
}

// On a schedule with a start date: that day, then every everyDays days.
static void testStartDate() {
  CHECK(parseDate("1970-01-01") == -1 && parseDate("2026-12-14") == daysFromCivil(2026, 12, 14) && parseDate("nope") == -1);
  char buf[11]; formatDate(daysFromCivil(2027, 3, 1), buf);
  CHECK(strcmp(buf, "2027-03-01") == 0);
  Settings s = fresh();
  CHECK(apply(s, R"({"zones":[{"zone":1,"mode":"schedule","everyDays":3,"startDate":"2026-12-20"}]})"));
  int32_t start = daysFromCivil(2026, 12, 20);
  CHECK(s.zones[0].startDay == start);
  ZoneInput in = dry(90); in.lastWaterDay = -1000;
  in.today = start - 1; ZoneDecision d = decideZone(s, 0, in);
  CHECK(!d.water && d.reason == R_NOT_TODAY && d.b == 1);      // not started yet
  in.today = start; CHECK(decideZone(s, 0, in).water);
  in.today = start + 1; CHECK(decideZone(s, 0, in).reason == R_NOT_TODAY);
  in.today = start + 3; CHECK(decideZone(s, 0, in).water);
  Layout l = {2, 1, ZONE_TANK_2, false, false};
  JsonDocument out; settingsToJson(s, l, out.to<JsonObject>());
  CHECK(strcmp(out["zones"][0]["startDate"] | "", "2026-12-20") == 0 && out["zones"][1]["startDate"].isNull());
  CHECK(apply(s, R"({"zones":[{"zone":1,"startDate":""}]})") && s.zones[0].startDay == -1);  // cleared
}

static void testDecisions() {
  Settings c = fresh();
  ZoneDecision d = decideZone(c, 0, dry());
  CHECK(d.water && d.ml == 1000);
  d = decideZone(c, 0, dry(55));
  CHECK(!d.water && d.reason == R_MOIST && d.a == 55 && d.b == 40);
  ZoneInput in = dry();
  in.tankLow = true;
  CHECK(decideZone(c, 0, in).reason == R_TANK);
  in = dry(); in.battery = 10;
  d = decideZone(c, 0, in);
  CHECK(!d.water && d.reason == R_BATTERY && d.a == 10 && d.b == 25);
  in = dry(); in.battery = -1;  // unknown battery doesn't block watering
  CHECK(decideZone(c, 0, in).water);
  in = dry(); in.mlToday = 3500;
  d = decideZone(c, 0, in);
  CHECK(d.water && d.ml == 500);  // tops up to the daily limit
  in.mlToday = 4000;
  CHECK(decideZone(c, 0, in).reason == R_DAILY_MAX);
  CHECK(decideZone(c, 0, dry(-1)).reason == R_NO_SENSOR);
  apply(c, R"({"zones":[{"zone":1,"enabled":false},{"zone":2,"ml":0}]})");
  CHECK(!decideZone(c, 0, dry()).water && decideZone(c, 0, dry()).reason == R_NONE);
  CHECK(!decideZone(c, 1, dry()).water && decideZone(c, 1, dry()).reason == R_NONE);

  // Schedule: waters whatever the soil says, every N days.
  Settings s = fresh();
  apply(s, R"({"zones":[{"zone":1,"mode":"schedule","everyDays":3,"ml":400}]})");
  in = dry(90);  // soaking wet, still waters
  in.today = 100; in.lastWaterDay = -1000;
  d = decideZone(s, 0, in);
  CHECK(d.water && d.ml == 400);
  in.lastWaterDay = 100;  // already watered today: the evening hour waters too
  CHECK(decideZone(s, 0, in).water);
  in.today = 101;
  d = decideZone(s, 0, in);
  CHECK(!d.water && d.reason == R_NOT_TODAY && d.b == 2);
  in.today = 103;
  CHECK(decideZone(s, 0, in).water);
  in.tankLow = true;
  CHECK(decideZone(s, 0, in).reason == R_TANK);  // a schedule still stops for an empty tank
}

// The reserve under a float: 2 zones of 1000 ml on one drum, 10 L under the float.
static void testReserve() {
  Settings c = fresh();
  Layout l = {2, 1, ZONE_TANK_2, false, false};
  CHECK(roundMl(c, l, 1) == 2000);
  CHECK(tankStage(c, l, 1, false, 0) == TS_OK && wateringsLeft(c, l, 1, false, 0) == -1);  // the float has water
  CHECK(tankStage(c, l, 1, true, 10000) == TS_LOW && wateringsLeft(c, l, 1, true, 10000) == 5);
  CHECK(tankStage(c, l, 1, true, 4000) == TS_LOW && wateringsLeft(c, l, 1, true, 4000) == 2);
  CHECK(tankStage(c, l, 1, true, 3999) == TS_LAST && wateringsLeft(c, l, 1, true, 3999) == 1);  // 1 watering left: warn
  CHECK(tankStage(c, l, 1, true, 1500) == TS_LAST);   // less than a round, but one zone can still have its ml
  CHECK(tankStage(c, l, 1, true, 999) == TS_EMPTY);   // no zone can have its ml
  CHECK(tankCanGive(true, 1000, 1000) && !tankCanGive(true, 999, 1000) && tankCanGive(false, 0, 1000));
  // Warned at 1 watering left by default; warnAtWaterings moves the warning earlier.
  CHECK(c.zones[0].warnWaterings == 1);
  Settings w = fresh();
  CHECK(apply(w, R"({"warnAtWaterings":3})") && w.zones[0].warnWaterings == 3);
  CHECK(tankStage(w, l, 1, true, 6000) == TS_LAST && tankStage(w, l, 1, true, 8000) == TS_LOW);
  CHECK(apply(w, R"({"warnAtWaterings":0})") && w.zones[0].warnWaterings == 1);  // pulled into range
  JsonDocument out;
  settingsToJson(w, l, out.to<JsonObject>());
  CHECK(out["warnAtWaterings"] == 1);
  // A switched-off zone doesn't count, and a different ml changes the count.
  apply(c, R"({"zones":[{"zone":2,"enabled":false},{"zone":1,"ml":2500}]})");
  CHECK(roundMl(c, l, 1) == 2500 && wateringsLeft(c, l, 1, true, 10000) == 4);
  CHECK(tankStage(c, l, 1, true, 2499) == TS_EMPTY);
  // Two drums: each counts only its own zones.
  Settings d = fresh();
  Layout l8 = {8, 4, ZONE_TANK_8, false, false};
  CHECK(roundMl(d, l8, 2) == 2000 && wateringsLeft(d, l8, 3, true, 6000) == 3);
  // No reserve set (0): empty as soon as the float drops, as before.
  CHECK(tankStage(d, l8, 1, true, 0) == TS_EMPTY);
}

int main(int argc, char **argv) {
  if (argc >= 2 && std::string(argv[1]) == "apply") {
    int zones = argc >= 3 ? atoi(argv[2]) : 2;
    if (zones < 1 || zones > MAX_ZONES) zones = 2;
    std::string in((std::istreambuf_iterator<char>(std::cin)), std::istreambuf_iterator<char>());
    Settings c = fresh();
    if (!apply(c, in.c_str())) { fprintf(stderr, "not settings\n"); return 2; }
    Layout l = {zones, 1, ZONE_TANK_8, false, false};
    JsonDocument out;
    settingsToJson(c, l, out.to<JsonObject>());
    serializeJson(out, std::cout);
    std::cout << "\n";
    return 0;
  }
  testDefaults();
  testCommuneSettings();
  testPartialAndRanges();
  testRoundTrip(2, ZONE_TANK_2, 1);
  testRoundTrip(8, ZONE_TANK_8, 4);
  testPerZone();
  testCommuneOnlyWhenChanged();
  testSlots();
  testStartDate();
  testDecisions();
  testReserve();
  printf("%d checks, %d failed\n", checks, failures);
  return failures ? 1 : 0;
}
