// The planter's rules, with no hardware in them: settings in and out of JSON, and when a zone is watered.
// main.cpp does the pins, sensors, Wi-Fi and SD card; this file only decides. Because it needs nothing but
// ArduinoJson, the same code is compiled on a computer by test/host/run.sh to check it.
#pragma once
#include <ArduinoJson.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Limits of this firmware. A planter uses ZONE_COUNT zones and TANK_COUNT tanks (planter_config.h), up to these.
#define MAX_ZONES 8
#define MAX_TANKS 4
#define MAX_HOURS 24  // every hour of the day, for hourly watering

// Defaults until Commune, the phone page or the SD card sends settings (planter_config.h can change them).
#ifndef DEFAULT_WAKE_MINUTES
#define DEFAULT_WAKE_MINUTES 60
#endif
#ifndef DEFAULT_REPORT_EVERY
#define DEFAULT_REPORT_EVERY 3
#endif
#ifndef DEFAULT_MIN_BATTERY
#define DEFAULT_MIN_BATTERY 25
#endif
#ifndef DEFAULT_SCHEDULE
#define DEFAULT_SCHEDULE false
#endif
#ifndef DEFAULT_EVERY_DAYS
#define DEFAULT_EVERY_DAYS 1
#endif
#ifndef DEFAULT_MOISTURE_BELOW
#define DEFAULT_MOISTURE_BELOW 40
#endif
#ifndef DEFAULT_ML
#define DEFAULT_ML 1000
#endif
#ifndef DEFAULT_MAX_ML_PER_DAY
#define DEFAULT_MAX_ML_PER_DAY 4000
#endif
#ifndef DEFAULT_WARN_WATERINGS
#define DEFAULT_WARN_WATERINGS 1
#endif
#ifndef UTC_OFFSET_FALLBACK
#define UTC_OFFSET_FALLBACK 0
#endif

inline int clampi(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }

// ---------------------------------------------------------------- settings
// Every zone has its own settings: how and when it waters, the battery it needs, when to warn about its drum, and how
// often to take readings and report. The board has one clock, so it wakes and reports at the most frequent zone's
// pace (boardWakeMinutes, boardReportEvery).
// mode "moisture": water only when the soil is drier than moistureBelow (Plantwatery's way).
// mode "schedule": water ml at every watering hour, every `everyDays` days, whatever the soil says (Rainmaker's way).
struct ZoneSettings {
  bool enabled, schedule;
  int everyDays, moistureBelow, ml, maxMlPerDay;
  int minBattery;       // don't water this zone when the battery is below this (%)
  int warnWaterings;    // warn when this zone's drum has this many waterings left (or fewer)
  int wakeMinutes;      // take a reading at least this often for this zone
  int reportEvery;      // report after this many readings
  uint32_t hours;       // on a schedule: watering hours, one bit per hour of the day (bit 7 = 7:00)
  int32_t startDay;     // on a schedule: the first watering day (local days since 1970), -1 if none was picked
};
struct Settings {
  int32_t utcOffset;
  ZoneSettings zones[MAX_ZONES];
};

inline uint32_t hourMask(const int *hours, int n) {
  uint32_t m = 0;
  for (int i = 0; i < n; i++) if (hours[i] >= 0 && hours[i] <= 23) m |= 1UL << hours[i];
  return m;
}

inline void defaultSettings(Settings &c, const int *hours, int nHours) {
  c.utcOffset = UTC_OFFSET_FALLBACK;
  for (int z = 0; z < MAX_ZONES; z++)
    c.zones[z] = {true, DEFAULT_SCHEDULE, DEFAULT_EVERY_DAYS, DEFAULT_MOISTURE_BELOW, DEFAULT_ML, DEFAULT_MAX_ML_PER_DAY,
                  DEFAULT_MIN_BATTERY, DEFAULT_WARN_WATERINGS, DEFAULT_WAKE_MINUTES, DEFAULT_REPORT_EVERY, hourMask(hours, nHours), -1};
}

// "YYYY-MM-DD" <-> days since 1970-01-01 (Howard Hinnant's civil calendar algorithms).
inline int32_t daysFromCivil(int y, int m, int d) {
  y -= m <= 2;
  int32_t era = (y >= 0 ? y : y - 399) / 400;
  int32_t yoe = y - era * 400, doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + doe - 719468;
}
inline int32_t parseDate(const char *s) {  // -1 if it isn't a date
  int y, m, d;
  if (!s || strlen(s) != 10 || s[4] != '-' || s[7] != '-') return -1;
  y = atoi(s); m = atoi(s + 5); d = atoi(s + 8);
  if (y < 2000 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return -1;
  return daysFromCivil(y, m, d);
}
inline void formatDate(int32_t z, char *out) {  // out: 11 bytes
  z += 719468;
  int32_t era = (z >= 0 ? z : z - 146096) / 146097, doe = z - era * 146097;
  int32_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365, y = yoe + era * 400, doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
  int32_t mp = (5 * doy + 2) / 153, d = doy - (153 * mp + 2) / 5 + 1, m = mp + (mp < 10 ? 3 : -9);
  snprintf(out, 11, "%04d-%02d-%02d", (int)(y + (m <= 2)), (int)m, (int)d);
}

// The settings one zone's JSON (or, in the older planter-wide format, the top level) gives. Missing keys stay.
inline void applyZoneKeys(ZoneSettings &zs, JsonVariantConst z) {
  zs.minBattery = clampi(z["minBattery"] | zs.minBattery, 0, 90);
  zs.warnWaterings = clampi(z["warnAtWaterings"] | zs.warnWaterings, 1, 50);
  zs.wakeMinutes = clampi(z["wakeMinutes"] | zs.wakeMinutes, 5, 720);
  zs.reportEvery = clampi(z["reportEveryWakes"] | zs.reportEvery, 1, 24);
  JsonArrayConst hours = z["wateringHours"];
  if (!hours.isNull()) {
    zs.hours = 0;
    for (JsonVariantConst h : hours)
      if (h.is<int>() && h.as<int>() >= 0 && h.as<int>() <= 23) zs.hours |= 1UL << h.as<int>();
  }
}

// The board's pace: the most frequent of its zones (n = the zones this planter has).
inline int boardWakeMinutes(const Settings &c, int n) {
  int m = 720;
  for (int z = 0; z < n; z++) if (c.zones[z].wakeMinutes < m) m = c.zones[z].wakeMinutes;
  return m;
}
inline int boardReportEvery(const Settings &c, int n) {
  int m = 24;
  for (int z = 0; z < n; z++) if (c.zones[z].reportEvery < m) m = c.zones[z].reportEvery;
  return m;
}
// The battery the board needs to do anything for its zones (the pump add-on): the lowest limit of a zone that waters.
inline int boardMinBattery(const Settings &c, int n) {
  int m = 91;
  for (int z = 0; z < n; z++) if (c.zones[z].enabled && c.zones[z].minBattery < m) m = c.zones[z].minBattery;
  if (m == 91) for (int z = 0; z < n; z++) if (c.zones[z].minBattery < m) m = c.zones[z].minBattery;
  return m == 91 ? DEFAULT_MIN_BATTERY : m;
}
// Warned when the battery is too low for any zone that waters: the highest limit.
inline int boardBatteryWarn(const Settings &c, int n) {
  int m = -1;
  for (int z = 0; z < n; z++) if (c.zones[z].enabled && c.zones[z].minBattery > m) m = c.zones[z].minBattery;
  return m < 0 ? boardMinBattery(c, n) : m;
}
// The watering hours of the zones on a schedule (zones that water when the soil gets dry have none: they're checked at
// every reading).
inline uint32_t boardHours(const Settings &c, int n) {
  uint32_t m = 0;
  for (int z = 0; z < n; z++) if (c.zones[z].enabled && c.zones[z].schedule) m |= c.zones[z].hours;
  return m;
}

// Reads settings in planter.json's format: from Commune (through the bridge or the SD card), the SD card edited by
// hand, or the phone page. Anything missing keeps its current value; anything out of range is pulled into range.
// Settings at the top level (the older planter-wide format, or the phone page) apply to every zone; a zone's own
// settings then override them.
inline bool applySettings(Settings &c, JsonVariantConst s) {
  if (!s.is<JsonObjectConst>()) return false;
  c.utcOffset = clampi(s["utcOffset"] | (int)c.utcOffset, -14 * 3600, 14 * 3600);
  for (int z = 0; z < MAX_ZONES; z++) applyZoneKeys(c.zones[z], s);
  for (JsonVariantConst z : s["zones"].as<JsonArrayConst>()) {
    int n = (z["zone"] | 0) - 1;
    if (n < 0 || n >= MAX_ZONES) continue;
    ZoneSettings &zs = c.zones[n];
    applyZoneKeys(zs, z);
    zs.enabled = z["enabled"] | zs.enabled;
    zs.moistureBelow = clampi(z["moistureBelow"] | zs.moistureBelow, 0, 100);
    zs.ml = clampi(z["ml"] | zs.ml, 0, 20000);
    zs.maxMlPerDay = clampi(z["maxMlPerDay"] | zs.maxMlPerDay, 0, 100000);
    const char *mode = z["mode"] | (zs.schedule ? "schedule" : "moisture");
    zs.schedule = strcmp(mode, "schedule") == 0;
    zs.everyDays = clampi(z["everyDays"] | zs.everyDays, 1, 14);
    if (!z["startDate"].isNull()) zs.startDay = parseDate(z["startDate"] | "");
  }
  return true;
}

// What this planter is built with, so Commune shows exactly its zones and tanks. zoneTank[z] is the tank (1-based)
// that feeds zone z+1.
struct Layout { int zones, tanks; const int *zoneTank; bool pump, flow; };

inline void layoutToJson(const Layout &l, JsonObject o) {
  JsonArray zs = o["zones"].to<JsonArray>();
  for (int z = 0; z < l.zones; z++) {
    JsonObject zo = zs.add<JsonObject>();
    zo["zone"] = z + 1;
    zo["tank"] = l.zoneTank[z];
  }
  JsonArray ts = o["tanks"].to<JsonArray>();
  for (int t = 0; t < l.tanks; t++) {
    JsonObject to = ts.add<JsonObject>();
    to["tank"] = t + 1;
  }
  o["pump"] = l.pump;
  o["flow"] = l.flow;
}

inline void hoursToJson(uint32_t mask, JsonArray a) {
  for (int h = 0; h < 24; h++) if (mask & (1UL << h)) a.add(h);
}

// Each zone's settings, plus at the top level what the board does overall (for an older Commune or phone page).
inline void settingsToJson(const Settings &c, const Layout &l, JsonObject o) {
  o["communePlanterSettings"] = 2;
  o["wakeMinutes"] = boardWakeMinutes(c, l.zones);
  o["reportEveryWakes"] = boardReportEvery(c, l.zones);
  o["minBattery"] = boardMinBattery(c, l.zones);
  int warn = 1;
  for (int z = 0; z < l.zones; z++) if (c.zones[z].warnWaterings > warn) warn = c.zones[z].warnWaterings;
  o["warnAtWaterings"] = warn;
  o["utcOffset"] = c.utcOffset;
  hoursToJson(boardHours(c, l.zones), o["wateringHours"].to<JsonArray>());
  JsonArray zones = o["zones"].to<JsonArray>();
  for (int z = 0; z < l.zones; z++) {
    const ZoneSettings &zs = c.zones[z];
    JsonObject zo = zones.add<JsonObject>();
    zo["zone"] = z + 1;
    zo["enabled"] = zs.enabled;
    zo["mode"] = zs.schedule ? "schedule" : "moisture";
    zo["everyDays"] = zs.everyDays;
    zo["moistureBelow"] = zs.moistureBelow;
    zo["ml"] = zs.ml;
    zo["maxMlPerDay"] = zs.maxMlPerDay;
    zo["minBattery"] = zs.minBattery;
    zo["warnAtWaterings"] = zs.warnWaterings;
    zo["wakeMinutes"] = zs.wakeMinutes;
    zo["reportEveryWakes"] = zs.reportEvery;
    hoursToJson(zs.hours, zo["wateringHours"].to<JsonArray>());
    if (zs.startDay >= 0) { char d[11]; formatDate(zs.startDay, d); zo["startDate"] = d; }
  }
  layoutToJson(l, o["layout"].to<JsonObject>());
}

// Commune's settings are taken only when their settingsChanged differs from the last one taken, so a change made on
// the phone page or the SD card stays until someone changes the settings in Commune.
inline bool communeSettingsAreNew(const char *changed, const char *lastTaken) {
  return changed && *changed && strcmp(changed, lastTaken ? lastTaken : "") != 0;
}

// ---------------------------------------------------------------- when to water
inline bool isWateringHour(uint32_t hours, int hour) { return hours & (1UL << hour); }

// Zone z's current watering slot (local hours since 1970), or -1 if it can't water now. A zone that waters when the
// soil gets dry can at any hour (checked at every reading, at most once an hour); a zone on a schedule only at its own
// watering hours. Without the real time (no clock module, and nothing has set it since power-up) it allows one
// watering every 12 hours.
inline int32_t wateringSlot(const Settings &c, int z, bool timeValid, uint32_t now) {
  if (!timeValid) return (int32_t)(now / 43200);
  int32_t local = (int32_t)now + c.utcOffset;
  int hour = (local % 86400) / 3600;
  return !c.zones[z].schedule || isWateringHour(c.zones[z].hours, hour) ? local / 3600 : -1;
}

// Seconds until the next watering hour of any of the first n zones starts (plus a little), or 0 if there's none.
inline uint32_t secondsToNextWateringHour(const Settings &c, int n, uint32_t now) {
  int32_t local = (int32_t)now + c.utcOffset;
  uint32_t hours = boardHours(c, n);
  for (int ahead = 1; ahead <= 24; ahead++)
    if (isWateringHour(hours, ((local / 3600) + ahead) % 24)) return (uint32_t)(3600 - (local % 3600) + (ahead - 1) * 3600) + 20;
  return 0;
}

// ---------------------------------------------------------------- the reserve under a tank's float
// Each tank's float switch sits a few cm above its outlet. The water between the two (the reserve, TANK_RESERVE_ML)
// is counted down as zones use it, so the planter can say how many waterings are left and warn before the drum runs
// dry, not after. One watering of a tank is every zone it feeds getting its ml once. t is 1-based.
// The warning comes at warnAtWaterings left (1 by default, set for each zone in Commune or on the phone page; a drum
// uses the earliest warning of the zones it feeds), then at empty.
enum TankStage : uint8_t { TS_OK, TS_LOW, TS_LAST, TS_EMPTY };  // has water · on the reserve · warn now · empty

// When to warn about tank t: the earliest warning of the zones it feeds.
inline int tankWarnWaterings(const Settings &c, const Layout &l, int t) {
  int w = 0;
  for (int z = 0; z < l.zones; z++) if (l.zoneTank[z] == t && c.zones[z].warnWaterings > w) w = c.zones[z].warnWaterings;
  return w ? w : DEFAULT_WARN_WATERINGS;
}

inline int roundMl(const Settings &c, const Layout &l, int t) {
  int ml = 0;
  for (int z = 0; z < l.zones; z++) if (l.zoneTank[z] == t && c.zones[z].enabled) ml += c.zones[z].ml;
  return ml;
}

// Whole waterings left on the reserve; -1 while the float says the tank has water.
inline int wateringsLeft(const Settings &c, const Layout &l, int t, bool floatLow, uint32_t reserveMl) {
  if (!floatLow) return -1;
  int round = roundMl(c, l, t);
  return round > 0 ? (int)(reserveMl / (uint32_t)round) : 0;
}

inline uint8_t tankStage(const Settings &c, const Layout &l, int t, bool floatLow, uint32_t reserveMl) {
  if (!floatLow) return TS_OK;
  int smallest = 0;  // the least any zone on this tank asks for: below that, nothing more can be watered
  for (int z = 0; z < l.zones; z++)
    if (l.zoneTank[z] == t && c.zones[z].enabled && c.zones[z].ml > 0 && (!smallest || c.zones[z].ml < smallest)) smallest = c.zones[z].ml;
  if (smallest ? reserveMl < (uint32_t)smallest : reserveMl == 0) return TS_EMPTY;
  return wateringsLeft(c, l, t, floatLow, reserveMl) <= tankWarnWaterings(c, l, t) ? TS_LAST : TS_LOW;
}

// Whether a zone can have its full ml from its tank now.
inline bool tankCanGive(bool floatLow, uint32_t reserveMl, int ml) { return !floatLow || reserveMl >= (uint32_t)ml; }

enum Reason : uint8_t { R_NONE, R_MOIST, R_DAILY_MAX, R_BATTERY, R_TANK, R_RESET, R_NO_WATER, R_BARREL_RAN_LOW, R_NOT_TODAY, R_BY_HAND, R_NO_SENSOR,
                        R_TANK_LAST, R_TANK_EMPTY };

// What one zone needs at a watering slot.
struct ZoneInput {
  int moisture;          // %, -1 if the sensor isn't calibrated or isn't there
  bool tankLow;          // the tank that feeds this zone is low
  int battery;           // %, -1 unknown
  uint32_t mlToday;
  int32_t today;         // local day number
  int32_t lastWaterDay;  // local day of the last scheduled watering
};
struct ZoneDecision {
  bool water;
  int ml;          // when water is true
  uint8_t reason;  // when it isn't: why (R_NONE = the zone is off, nothing to report)
  int a, b;        // numbers for the reason
};

inline ZoneDecision decideZone(const Settings &c, int z, const ZoneInput &in) {
  const ZoneSettings &zs = c.zones[z];
  if (!zs.enabled || zs.ml <= 0) return {false, 0, R_NONE, 0, 0};
  if (zs.schedule) {
    // Scheduled: every watering hour of a watering day. With a start date, the watering days are that day and every
    // everyDays days after it. Without one, a day counts once it has had its first watering.
    if (zs.startDay >= 0) {
      if (in.today < zs.startDay) return {false, 0, R_NOT_TODAY, zs.everyDays, (int)(zs.startDay - in.today)};
      int rem = (int)((in.today - zs.startDay) % zs.everyDays);
      if (rem) return {false, 0, R_NOT_TODAY, zs.everyDays, zs.everyDays - rem};
    } else {
      int32_t since = in.today - in.lastWaterDay;
      if (since != 0 && since < zs.everyDays) return {false, 0, R_NOT_TODAY, zs.everyDays, (int)(zs.everyDays - since)};
    }
  } else {
    if (in.moisture < 0) return {false, 0, R_NO_SENSOR, 0, 0};
    if (in.moisture >= zs.moistureBelow) return {false, 0, R_MOIST, in.moisture, zs.moistureBelow};
  }
  if (in.tankLow) return {false, 0, R_TANK, 0, 0};
  if (in.battery >= 0 && in.battery < zs.minBattery) return {false, 0, R_BATTERY, in.battery, zs.minBattery};
  int ml = zs.ml;
  if ((int)in.mlToday + ml > zs.maxMlPerDay) ml = zs.maxMlPerDay - (int)in.mlToday;
  if (ml <= 0) return {false, 0, R_DAILY_MAX, zs.maxMlPerDay, 0};
  return {true, ml, R_NONE, 0, 0};
}
