"""Auto planter vs. a normal garden: what each grows, what it costs, and what it means for families' food.

Two beds are compared: "auto" (watered by the solar planter) and "manual" (a normal bed watered by hand).
Sensor numbers come from the planter's journal (planter.py): each bed lists the planter zones whose soil sensors
sit in it, so a zone with "Water this zone" turned off just measures the normal bed. Everything a sensor can't see
is logged on the Planter page: plantings and their stage, harvests, hand watering, work time, soil and water checks,
costs, food-safe parts, and monthly family check-ins. metrics() turns both into the scoreboard.

Units: pounds, US gallons, square feet, °F and US dollars (the planter itself reports ml and °C).
Kept in planter/compare.json next to the planter's journal. Every function takes `pdir`, the planter folder.
"""

import datetime
import json
import math
import os
import statistics
import uuid

FILE = "compare.json"
ML_PER_GAL = 3785.41
DAYS_PER_MONTH = 30.44
BEDS = ("auto", "manual")
STAGES = ("seed", "sprout", "seedling", "sapling", "adult", "flowering", "fruiting", "harvesting", "finished")
FLOW = STAGES[:-1]   # the stages a planting moves through: harvesting is the last ("finished" is kept for old records)
STARTS = ("seed", "seedling")
LOSS_CAUSES = ("pests", "disease", "heat", "cold", "dry", "too-wet", "animals", "other")
PEST_DISEASE = ("pests", "disease")
TASKS = ("watering", "refilling", "weeding", "checking", "harvesting", "planting", "fixing", "other")
# What you spotted in a zone (by hand, or added from Garden identification). "helpful" visitors (bees, ladybugs) aren't
# problems: they're counted on their own, and more of them is better.
SIGHTING_KINDS = ("pest", "animal", "disease", "algae", "weed", "helpful")
# A problem seen in a zone (anything but a helpful visitor) can be marked resolved: it went away on its own, you fixed it
# (and what you did, up to REMEDY_WORDS words), or it was never solved and ended in a loss. That tells the planter the
# problem is over, and shows over time whether what you do is working.
RESOLVE_HOW = ("own", "fixed", "loss")
RESOLVE_LABELS = {"own": "went away on its own", "fixed": "fixed", "loss": "never solved, ended in a loss"}
REMEDY_WORDS = 200
SIGHTING_ROWS = {"pestSightings": ("pest", "animal"), "diseaseSightings": ("disease",), "algaeSightings": ("algae",),
                 "weedSightings": ("weed",), "helpfulSightings": ("helpful",)}
COST_KINDS = ("hardware", "supplies", "replacement")   # bought once · seeds, soil, fertilizer, water bills · parts replaced every few years
WATER_SOURCES = ("rain", "city", "well")
GROUPS = ("baseline", "auto", "manual")                # a family's month: before the garden, or growing mainly with one method
MAX_RECORDS = 5000

# Rough numbers for common crops, used for each planting's expected stage and for servings and grocery value.
# sproutDays: seed to sprout. harvestDays: seed to first harvest. seedlingDays: transplanted seedling to first harvest.
# servingLb: about one cup of vegetables (two cups of raw leafy greens). price: typical US grocery $/lb, edit in Settings.
CROPS = {
    "lettuce":  {"sproutDays": 7, "harvestDays": 45, "seedlingDays": 30, "servingLb": 0.15, "price": 2.50, "fruit": False},
    "spinach":  {"sproutDays": 7, "harvestDays": 40, "seedlingDays": 28, "servingLb": 0.15, "price": 4.00, "fruit": False},
    "kale":     {"sproutDays": 7, "harvestDays": 55, "seedlingDays": 40, "servingLb": 0.15, "price": 3.50, "fruit": False},
    "chard":    {"sproutDays": 7, "harvestDays": 50, "seedlingDays": 35, "servingLb": 0.15, "price": 3.50, "fruit": False},
    "collards": {"sproutDays": 7, "harvestDays": 60, "seedlingDays": 45, "servingLb": 0.15, "price": 3.00, "fruit": False},
    "arugula":  {"sproutDays": 5, "harvestDays": 35, "seedlingDays": 25, "servingLb": 0.15, "price": 6.00, "fruit": False},
    "basil":    {"sproutDays": 7, "harvestDays": 60, "seedlingDays": 30, "servingLb": 0.05, "price": 20.00, "fruit": False},
    "cilantro": {"sproutDays": 10, "harvestDays": 50, "seedlingDays": 30, "servingLb": 0.05, "price": 12.00, "fruit": False},
    "parsley":  {"sproutDays": 21, "harvestDays": 75, "seedlingDays": 40, "servingLb": 0.05, "price": 12.00, "fruit": False},
    "tomato":   {"sproutDays": 7, "harvestDays": 100, "seedlingDays": 70, "servingLb": 0.35, "price": 2.50, "fruit": True},
    "pepper":   {"sproutDays": 10, "harvestDays": 120, "seedlingDays": 75, "servingLb": 0.30, "price": 3.00, "fruit": True},
    "eggplant": {"sproutDays": 10, "harvestDays": 110, "seedlingDays": 70, "servingLb": 0.30, "price": 2.50, "fruit": True},
    "cucumber": {"sproutDays": 5, "harvestDays": 55, "seedlingDays": 45, "servingLb": 0.30, "price": 2.00, "fruit": True},
    "zucchini": {"sproutDays": 5, "harvestDays": 50, "seedlingDays": 40, "servingLb": 0.30, "price": 2.00, "fruit": True},
    "squash":   {"sproutDays": 7, "harvestDays": 90, "seedlingDays": 75, "servingLb": 0.30, "price": 1.80, "fruit": True},
    "bean":     {"sproutDays": 7, "harvestDays": 55, "seedlingDays": 45, "servingLb": 0.25, "price": 3.00, "fruit": True},
    "pea":      {"sproutDays": 10, "harvestDays": 60, "seedlingDays": 45, "servingLb": 0.25, "price": 4.00, "fruit": True},
    "okra":     {"sproutDays": 7, "harvestDays": 60, "seedlingDays": 50, "servingLb": 0.25, "price": 4.00, "fruit": True},
    "strawberry": {"sproutDays": 21, "harvestDays": 120, "seedlingDays": 60, "servingLb": 0.33, "price": 4.00, "fruit": True},
    "radish":   {"sproutDays": 4, "harvestDays": 28, "seedlingDays": 21, "servingLb": 0.25, "price": 3.00, "fruit": False},
    "carrot":   {"sproutDays": 14, "harvestDays": 70, "seedlingDays": 55, "servingLb": 0.25, "price": 1.50, "fruit": False},
    "beet":     {"sproutDays": 7, "harvestDays": 55, "seedlingDays": 45, "servingLb": 0.25, "price": 2.50, "fruit": False},
    "onion":    {"sproutDays": 10, "harvestDays": 100, "seedlingDays": 80, "servingLb": 0.25, "price": 1.50, "fruit": False},
    "green onion": {"sproutDays": 10, "harvestDays": 60, "seedlingDays": 40, "servingLb": 0.10, "price": 3.00, "fruit": False},
    "potato":   {"sproutDays": 14, "harvestDays": 90, "seedlingDays": 80, "servingLb": 0.33, "price": 1.00, "fruit": False},
}
GENERIC_CROP = {"sproutDays": 7, "harvestDays": 60, "seedlingDays": 45, "servingLb": 0.25, "price": 3.00, "fruit": False}

DEFAULT_SETTINGS = {
    "from": "", "to": "",              # the comparison period (empty: from the first record to today)
    "laborRate": 15.0,                 # $ an hour of garden work is worth
    "waterPricePerGal": 0.01,          # city water, $ a gallon
    "lastSpringFrost": "04-15", "firstFallFrost": "10-15",   # month-day: harvests outside these extend the season
    "householdSize": 4, "mealLbPerPerson": 0.25,              # one person's vegetables for one meal, in lb
    "tcoYears": 5, "bulkUnitCost": None,                      # projected price of one planter made in bulk
    "moistureLow": 35, "moistureHigh": 80,                    # healthy soil moisture, %
    "phLow": 6.0, "phHigh": 7.5, "ecLow": 0.1, "ecHigh": 1.5,  # healthy soil pH and EC (mS/cm)
    "heatF": 90, "freezeF": 32, "drumGal": 5.3,               # the 20 L rain drum
    "soilTempLow": 50, "soilTempHigh": 85,                    # soil temperature roots like, °F
    "prices": {},                                             # your local grocery prices: {crop: $/lb}
    "pace": {},                                               # your own "usual pace": {crop: {stage: days after planting}}
}

# Watering presets: pick a crop and a zone's watering settings fill in. Built-in ones can be edited; you can add your own.
DEFAULT_PRESETS = [
    {"id": "kale", "name": "Kale", "moistureBelow": 40, "ml": 500, "maxMlPerDay": 1500},
    {"id": "lettuce", "name": "Lettuce", "moistureBelow": 45, "ml": 300, "maxMlPerDay": 1200},
    {"id": "tomato", "name": "Cherry tomato", "moistureBelow": 35, "ml": 800, "maxMlPerDay": 3000},
    {"id": "pepper", "name": "Peppers", "moistureBelow": 35, "ml": 600, "maxMlPerDay": 2000},
    {"id": "bean", "name": "Bush beans", "moistureBelow": 40, "ml": 500, "maxMlPerDay": 1500},
    {"id": "basil", "name": "Basil", "moistureBelow": 40, "ml": 300, "maxMlPerDay": 1000},
    {"id": "cucumber", "name": "Cucumber", "moistureBelow": 45, "ml": 800, "maxMlPerDay": 3000},
    {"id": "strawberry", "name": "Strawberries", "moistureBelow": 40, "ml": 400, "maxMlPerDay": 1500},
]
EMAIL_WHAT = ("both", "metrics", "changes")
EMAIL_FREQ = ("day", "week", "month", "year", "range")

# The Planter vs gardening impact groups (A–Z) and the order rows show in. Rows not listed fall in their group's
# category after these. "name" is the short name shown on screen; "label" stays the full description.
CATS = [("conditions", "Conditions"), ("cost", "Cost"), ("harvest", "Harvest"), ("household", "Household"), ("resources", "Resources")]
CAT_OF_GROUP = {"food": "harvest", "quality": "conditions", "self": "resources", "cost": "cost", "family": "household"}
CAT_ROWS = {
    "harvest": ["survival", "yieldSqFt", "seasonWeeks", "turnaround", "hotSurvived", "freezeSurvived", "familyMeals",
                "yield", "yieldSqFtMonth", "servings", "onSchedule", "harvestWeeks", "value"],
    "resources": ["sunDays", "hoursPerWeek", "galPerLb", "pestChecks", "algaeFound",
                  "waterGal", "minutesPerLb", "visitGap", "pestLoss", "drumDays", "batteryLow", "cloudyStreak",
                  "lowPowerSkips", "uptime", "yearsToReplace"],
    "conditions": ["moistureInRange", "soilTempSafe", "phInRange", "heatDays", "freezeDays", "rainShare",
                   "pestSightings", "diseaseSightings", "algaeSightings",
                   "moistureSwing", "dryDays", "wetDays", "soilTempF", "ecInRange", "waterClean", "weedSightings", "helpfulSightings",
                   "fixedShare", "lostShare", "coldestF", "hottestF"],
    "cost": ["costPerLb", "tco", "payback", "waterBillSaved", "upfront", "bulkCost", "runningYear", "storePerLb", "laborValue"],
    "household": ["skippedMeals", "storeTrips", "daysNoProduce", "foodSpend", "gardenMeals", "worried"],
}
SHORT = {"survival": "Plants that lived", "yieldSqFt": "Food per sq ft", "seasonWeeks": "Extra weeks of harvest",
         "turnaround": "Days to first harvest", "hotSurvived": "Hot days survived", "freezeSurvived": "Freezing days survived",
         "familyMeals": "Family meals' worth", "sunDays": "Days on sun power", "hoursPerWeek": "Work per week",
         "galPerLb": "Water per lb of food", "pestChecks": "Pests or mold found", "algaeFound": "Standing water or algae found",
         "moistureInRange": "Soil moisture just right", "soilTempSafe": "Soil temperature safe", "phInRange": "pH in range",
         "heatDays": "Number of hot days", "freezeDays": "Number of freezing days", "rainShare": "Rainwater share",
         "costPerLb": "Cost per lb", "payback": "Months to pay for itself", "waterBillSaved": "Water bill saved a year",
         "skippedMeals": "Skipped meals a month", "storeTrips": "Store trips a month",
         "daysNoProduce": "Days with no fresh produce", "foodSpend": "Food spending a month", "gardenMeals": "Meals made with garden food",
         "worried": "Families worried food would run out", "pestSightings": "Pests and animals spotted",
         "diseaseSightings": "Mold or disease spotted", "algaeSightings": "Algae spotted", "weedSightings": "Weeds spotted",
         "helpfulSightings": "Helpful visitors spotted", "fixedShare": "Problems you fixed",
         "lostShare": "Problems that ended in a loss"}
DEFAULT_BEDS = [
    {"bed": "auto", "name": "Auto planter", "areaSqFt": 12, "zones": [1, 2], "waterSource": "rain", "soilProbe": True},
    {"bed": "manual", "name": "Normal garden", "areaSqFt": 12, "zones": [], "waterSource": "city", "soilProbe": False},
]
# Every part that touches water on its way to the plants (from the parts list): is it documented food safe?
DEFAULT_MATERIALS = ["Rain drum (20 L)", "Drum spigot and shutoff valve", "Mesh water filter", "Barbed fittings and tee",
                     "Motorised ball valves", "Valve adapters", "Drip hose", "Hose end plugs", "Gutter and leaf guard",
                     "First-flush diverter", "Downspout diverter"]
GRANTS = [
    {"id": "stormwater", "label": "Catches roof rainwater (stormwater retention credit)"},
    {"id": "stem", "label": "Used to teach (STEM education equipment)"},
    {"id": "offgrid", "label": "Runs only on solar power (clean energy)"},
    {"id": "foodsafe", "label": "Every water-contact part documented food safe"},
    {"id": "foodaccess", "label": "Grows food for families who need it (food access)"},
]


# ------------------------------------------------------------------ small helpers
def _txt(v, n=200):
    return str(v).strip()[:n] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def _num(v, lo, hi):
    """A number in [lo, hi], or None (empty, unreadable or out of range)."""
    if v is None or v == "" or isinstance(v, bool):
        return None
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return round(v, 3) if lo <= v <= hi and not math.isnan(v) else None


def _int(v, lo, hi):
    n = _num(v, lo, hi)
    return int(n) if n is not None and n == int(n) else None


def _date(v):
    s = _txt(v, 10)
    try:
        return datetime.date.fromisoformat(s).isoformat()
    except ValueError:
        return None


def _month(v):
    s = _txt(v, 7)
    try:
        datetime.date.fromisoformat(s + "-01")
        return s
    except ValueError:
        return None


def _monthday(v, default):
    s = _txt(v, 5)
    try:
        datetime.date.fromisoformat("2024-" + s)  # a leap year, so 02-29 is allowed
        return s
    except ValueError:
        return default


def _bool(v):
    return v is True or v in ("on", "true", "yes", 1)


def _d(s):
    return datetime.date.fromisoformat(s)


def _need(v, msg):
    if v is None or v == "":
        raise ValueError(msg)
    return v


def _bed(v):
    if v not in BEDS:
        raise ValueError("Pick which bed: the auto planter or the normal garden")
    return v


def _new_id():
    return uuid.uuid4().hex[:10]


def _c_to_f(c):
    return c * 9 / 5 + 32


def _round(v, n=2):
    return None if v is None else round(v, n)


def _mean(xs):
    return sum(xs) / len(xs) if xs else None


def _pct(part, whole):
    return part / whole * 100 if whole else None


# ------------------------------------------------------------------ crops
def crop_key(name):
    """The CROPS entry a planting's crop name matches: "Cherry tomatoes" → "tomato"; None if none does."""
    n = _txt(name, 60).lower()
    if not n:
        return None
    for cand in (n, n[:-1] if n.endswith("s") else n, n[:-2] if n.endswith("es") else n):
        if cand in CROPS:
            return cand
    for k in sorted(CROPS, key=len, reverse=True):  # "green onion" before "onion"
        if k in n:
            return k
    return None


def crop_info(name, settings=None):
    """A crop's days, serving size and price (your price from Settings, when you set one)."""
    k = crop_key(name)
    info = dict(CROPS.get(k) or GENERIC_CROP)
    prices = (settings or {}).get("prices") or {}
    own = prices.get(_txt(name, 60).lower())
    if own is None and k:
        own = prices.get(k)
    if own is not None:
        info["price"] = own
    info["known"] = bool(k)
    return info


def crop_stages(name):
    """The stages a crop goes through: fruiting crops flower and fruit before they're harvested."""
    c = CROPS.get(crop_key(name)) or GENERIC_CROP
    return [s for s in FLOW if c["fruit"] or s not in ("flowering", "fruiting")]


def pace_key(name):
    return crop_key(name) or _txt(name, 60).lower()


def builtin_pace(name, settings=None):
    """The usual days after planting (from seed) each stage starts, from the crop's usual days."""
    c = crop_info(name, settings)
    t = c["harvestDays"]
    days = {"seed": 0, "sprout": c["sproutDays"], "seedling": c["sproutDays"] + 7, "sapling": math.ceil(0.3 * t),
            "adult": math.ceil(0.6 * t), "flowering": math.ceil(0.8 * t), "fruiting": math.ceil(0.9 * t), "harvesting": t}
    return {s: days[s] for s in crop_stages(name)}


def custom_pace(name, settings=None):
    return ((settings or {}).get("pace") or {}).get(pace_key(name))


def pace_table(name, settings=None):
    """The usual pace shown on a plant's journey: each stage, the day it usually starts, and the built-in day."""
    built, own = builtin_pace(name, settings), custom_pace(name, settings) or {}
    return [{"stage": s, "day": own.get(s, built[s]), "builtin": built[s]} for s in built]


def _walk_pace(p, today, settings):
    """With your own usual pace: the last stage, in order, whose day has come. A transplanted seedling starts at the
    seedling stage's day."""
    t = {r["stage"]: r["day"] for r in pace_table(p["crop"], settings)}
    age = (today - _d(p["planted"])).days + (t.get("seedling", 0) if p.get("startedAs") == "seedling" else 0)
    stage = "seedling" if p.get("startedAs") == "seedling" else "seed"
    for s, day in t.items():
        if s == "seed":
            continue
        if age < day:
            break
        if FLOW.index(s) > FLOW.index(stage):
            stage = s
    return stage


def expected_stage(p, today, settings=None):
    """The stage a planting should be at by `today`, from its crop's usual days (or your own usual pace)."""
    if custom_pace(p["crop"], settings):
        return _walk_pace(p, today, settings)
    c = crop_info(p["crop"], settings)
    d = (today - _d(p["planted"])).days
    if p.get("startedAs") == "seedling":
        total = c["seedlingDays"]
        if d < 0:
            return "seedling"
    else:
        total = c["harvestDays"]
        if d < c["sproutDays"]:
            return "seed"
        if d < c["sproutDays"] + 7:
            return "sprout"
    f = d / total
    if f < 0.3:
        return "seedling"
    if f < 0.6:
        return "sapling"
    if f < (0.8 if c["fruit"] else 1):
        return "adult"
    if f < 1:
        return "flowering"
    return "harvesting"


def expected_harvest(p, settings=None):
    own = custom_pace(p["crop"], settings)
    if own:
        t = {r["stage"]: r["day"] for r in pace_table(p["crop"], settings)}
        days = t["harvesting"] - (t.get("seedling", 0) if p.get("startedAs") == "seedling" else 0)
        return (_d(p["planted"]) + datetime.timedelta(days=max(0, days))).isoformat()
    c = crop_info(p["crop"], settings)
    days = c["seedlingDays"] if p.get("startedAs") == "seedling" else c["harvestDays"]
    return (_d(p["planted"]) + datetime.timedelta(days=days)).isoformat()


# ------------------------------------------------------------------ cleaning what's typed in
def clean_settings(s):
    s = s if isinstance(s, dict) else {}
    d = DEFAULT_SETTINGS

    def n(k, lo, hi):
        v = _num(s.get(k), lo, hi)
        return d[k] if v is None else v

    prices = {}
    for k, v in (s.get("prices") or {}).items() if isinstance(s.get("prices"), dict) else []:
        name, p = _txt(k, 60).lower(), _num(v, 0, 1000)
        if name and p is not None:
            prices[name] = p
    out = {"from": _date(s.get("from")) or "", "to": _date(s.get("to")) or "",
           "laborRate": n("laborRate", 0, 1000), "waterPricePerGal": n("waterPricePerGal", 0, 10),
           "lastSpringFrost": _monthday(s.get("lastSpringFrost"), d["lastSpringFrost"]),
           "firstFallFrost": _monthday(s.get("firstFallFrost"), d["firstFallFrost"]),
           "householdSize": int(n("householdSize", 1, 30)), "mealLbPerPerson": n("mealLbPerPerson", 0.01, 5),
           "tcoYears": int(n("tcoYears", 1, 30)), "bulkUnitCost": _num(s.get("bulkUnitCost"), 0, 1e6),
           "moistureLow": n("moistureLow", 0, 100), "moistureHigh": n("moistureHigh", 0, 100),
           "phLow": n("phLow", 0, 14), "phHigh": n("phHigh", 0, 14), "ecLow": n("ecLow", 0, 20), "ecHigh": n("ecHigh", 0, 20),
           "heatF": n("heatF", 50, 140), "freezeF": n("freezeF", -40, 50), "drumGal": n("drumGal", 0.1, 10000), "prices": prices,
           "soilTempLow": n("soilTempLow", -40, 140), "soilTempHigh": n("soilTempHigh", -40, 140), "pace": clean_pace(s.get("pace"))}
    for lo, hi in (("moistureLow", "moistureHigh"), ("phLow", "phHigh"), ("ecLow", "ecHigh"), ("soilTempLow", "soilTempHigh")):
        if out[lo] > out[hi]:
            out[lo], out[hi] = out[hi], out[lo]
    if out["from"] and out["to"] and out["from"] > out["to"]:
        out["from"], out["to"] = out["to"], out["from"]
    return out


def clean_pace(pace):
    """{crop: {stage: days after planting}}. Each stage comes no earlier than the one before it."""
    out = {}
    for crop, days in (pace.items() if isinstance(pace, dict) else []):
        name = _txt(crop, 60).lower()
        if not name or not isinstance(days, dict):
            continue
        row, last = {}, 0
        for s in FLOW[1:]:
            v = _int(days.get(s), 0, 2000)
            if v is not None:
                row[s] = last = max(v, last)
        if row:
            out[name] = row
    return out


def clean_beds(beds):
    """Always the two beds, auto then manual. A planter zone can only measure one bed, and the planter's one soil
    temperature probe can only be in one."""
    by = {b.get("bed"): b for b in beds if isinstance(b, dict)} if isinstance(beds, list) else {}
    out = []
    for dflt in DEFAULT_BEDS:
        b = by.get(dflt["bed"]) or {}
        zones = b.get("zones", dflt["zones"])
        zones = sorted({z for z in (_int(x, 1, 8) for x in zones) if z}) if isinstance(zones, list) else dflt["zones"]
        area = _num(b.get("areaSqFt"), 0.5, 100000)
        out.append({"bed": dflt["bed"], "name": _txt(b.get("name"), 60) or dflt["name"],
                    "areaSqFt": dflt["areaSqFt"] if area is None else area, "zones": zones,
                    "waterSource": b["waterSource"] if b.get("waterSource") in WATER_SOURCES else dflt["waterSource"],
                    "soilProbe": _bool(b["soilProbe"]) if "soilProbe" in b else dflt["soilProbe"]})
    both = set(out[0]["zones"]) & set(out[1]["zones"])
    if both:
        raise ValueError(f"Zone {min(both)} can't measure both beds. Pick one bed for it")
    if out[0]["soilProbe"] and out[1]["soilProbe"]:
        raise ValueError("The planter has one soil temperature probe. Pick one bed for it")
    return out


def _clean_planting(r, old=None):
    old = old or {}
    start = r.get("startedAs") if r.get("startedAs") in STARTS else old.get("startedAs", "seed")
    out = {"id": old.get("id") or _new_id(), "bed": _bed(r.get("bed", old.get("bed"))),
           "crop": _need(_txt(r.get("crop", old.get("crop")), 60), "Type the crop, like lettuce or tomato"),
           "count": _need(_int(r.get("count", old.get("count")), 1, 100000), "How many seeds or plants? (a whole number, 1 or more)"),
           "startedAs": start,
           "planted": _need(_date(r.get("planted", old.get("planted"))), "When was it planted? (a date)"),
           "notes": _txt(r.get("notes", old.get("notes", "")), 500),
           "zone": _int(r.get("zone", old.get("zone")), 1, 8)}   # the planter zone it grows in (its bed follows the zone)
    stage = r.get("stage", old.get("stage"))
    out["stage"] = stage if stage in STAGES else ("seedling" if start == "seedling" else "seed")
    out["stages"] = old.get("stages") or [{"stage": out["stage"], "date": out["planted"]}]
    out["losses"] = old.get("losses") or []
    return out


def _clean_harvest(r, old=None, plantings=()):
    old = old or {}
    pid = _txt(r.get("planting", old.get("planting", "")), 20)
    p = next((x for x in plantings if x["id"] == pid), None)
    if pid and not p:
        raise ValueError("That planting isn't in the list any more")
    out = {"id": old.get("id") or _new_id(),
           "bed": p["bed"] if p else _bed(r.get("bed", old.get("bed"))), "planting": pid,
           "crop": p["crop"] if p else _need(_txt(r.get("crop", old.get("crop")), 60), "Which crop was harvested?"),
           "date": _need(_date(r.get("date", old.get("date"))), "When was it harvested? (a date)"),
           "lb": _need(_num(r.get("lb", old.get("lb")), 0.001, 10000), "How many pounds? (more than 0)"),
           "notes": _txt(r.get("notes", old.get("notes", "")), 500)}
    return out


def _clean_water(r, old=None, beds=()):
    old = old or {}
    bed = _bed(r.get("bed", old.get("bed")))
    dflt = next((b["waterSource"] for b in beds if b["bed"] == bed), "city")
    src = r.get("source", old.get("source"))
    return {"id": old.get("id") or _new_id(), "bed": bed,
            "date": _need(_date(r.get("date", old.get("date"))), "When was it watered? (a date)"),
            "gal": _need(_num(r.get("gal", old.get("gal")), 0.001, 10000), "How many gallons? (more than 0)"),
            "source": src if src in WATER_SOURCES else dflt, "notes": _txt(r.get("notes", old.get("notes", "")), 500)}


def _clean_labor(r, old=None):
    old = old or {}
    task = r.get("task", old.get("task"))
    return {"id": old.get("id") or _new_id(), "bed": _bed(r.get("bed", old.get("bed"))),
            "date": _need(_date(r.get("date", old.get("date"))), "When was the work done? (a date)"),
            "minutes": _need(_num(r.get("minutes", old.get("minutes")), 1, 1440), "How many minutes? (1 to 1440)"),
            "task": task if task in TASKS else "other", "notes": _txt(r.get("notes", old.get("notes", "")), 500)}


def _clean_check(r, old=None):
    old = dict(old or {})
    old.update(r)
    r = old
    out = {"id": r.get("id") or _new_id(), "bed": _bed(r.get("bed")),
           "date": _need(_date(r.get("date")), "When did you check? (a date)"),
           "moisture": _num(r.get("moisture"), 0, 100), "soilTempF": _num(r.get("soilTempF"), -40, 140),
           "ph": _num(r.get("ph"), 0, 14), "ec": _num(r.get("ec"), 0, 20),
           "pests": _bool(r.get("pests")), "disease": _bool(r.get("disease")),
           "waterChecked": _bool(r.get("waterChecked")), "notes": _txt(r.get("notes"), 500)}
    for k in ("algae", "larvae", "cleaned"):  # only meaningful when the stored water was looked at
        out[k] = _bool(r.get(k)) and out["waterChecked"]
    return out


def _clean_sighting(r, old=None, plantings=()):
    """A pest, animal, mold, algae, weed or helpful visitor seen in a planter zone. `find` links it to the Garden
    identification find it came from ({upload, entry}), so the same pest can be counted every time it's seen."""
    old = dict(old or {})
    old.update(r)
    r = old
    kind = r.get("kind")
    pid = _txt(r.get("planting"), 20)
    if pid and not any(p["id"] == pid for p in plantings):
        pid = ""  # the planting was removed: keep the sighting, drop the link
    f = r.get("find") if isinstance(r.get("find"), dict) else {}
    find = {"upload": _txt(f.get("upload"), 80), "entry": _txt(f.get("entry"), 80)}
    return {"id": r.get("id") or _new_id(),
            "zone": _need(_int(r.get("zone"), 1, 8), "Which zone was it in?"),
            "bed": _bed(r.get("bed")),
            "date": _need(_date(r.get("date")), "When did you see it? (a date)"),
            "name": _need(_txt(r.get("name"), 80), "What did you see? (like aphids or slugs)"),
            "kind": kind if kind in SIGHTING_KINDS else "pest",
            "count": _int(r.get("count"), 1, 100000) or 1,
            "planting": pid,
            "find": find if find["upload"] and find["entry"] else None,
            "notes": _txt(r.get("notes"), 500),
            "resolved": _clean_resolved(r.get("resolved")) if kind != "helpful" else None}


def _clean_resolved(v):
    """How a problem in a zone ended: {date, how, remedy}, or None while it's still going on."""
    if not isinstance(v, dict) or v.get("how") not in RESOLVE_HOW:
        return None
    return {"date": _date(v.get("date")) or datetime.date.today().isoformat(), "how": v["how"],
            "remedy": _txt(v.get("remedy"), 4000) if v["how"] == "fixed" else ""}


def resolve(pdir, find, how, remedy="", date=None, ids=None):
    """Marks open problems resolved: every one a Garden identification find was added to a zone for, or (ids) the ones
    listed, like a pest logged by hand on the Planter page. Returns how many."""
    f = find if isinstance(find, dict) else {}
    up, en = _txt(f.get("upload"), 80), _txt(f.get("entry"), 80)
    ids = {_txt(i, 20) for i in ids} if isinstance(ids, list) else None
    if how not in RESOLVE_HOW:
        raise ValueError("Pick what happened to it")
    remedy = str(remedy or "").strip() if isinstance(remedy, str) else ""
    if how == "fixed":
        if not remedy:
            raise ValueError("Say what you did to fix it, like: sprayed neem oil every 3 days")
        words = len(remedy.split())
        if words > REMEDY_WORDS:
            raise ValueError(f"Keep what you did to {REMEDY_WORDS} words or fewer (it's {words} now)")
    d = _date(date) if date else datetime.date.today().isoformat()
    if not d:
        raise ValueError("Pick the day it was resolved")
    data = load(pdir)
    mine = (lambda x: x["id"] in ids) if ids else \
        (lambda x: (x.get("find") or {}).get("upload") == up and (x.get("find") or {}).get("entry") == en)
    open_ = [x for x in data["sightings"] if mine(x) and x.get("kind") != "helpful" and not x.get("resolved")]
    if not open_:
        raise ValueError("Nothing is open here: it was already resolved, or isn't in a zone")
    for x in open_:
        x["resolved"] = {"date": d, "how": how, "remedy": remedy if how == "fixed" else ""}
    save(pdir, data)
    return len(open_)


def _clean_cost(r, old=None):
    old = old or {}
    kind = r.get("kind", old.get("kind"))
    kind = kind if kind in COST_KINDS else "hardware"
    life = _num(r.get("lifespanYears", old.get("lifespanYears")), 0.1, 50)
    if kind != "supplies" and life is None:
        life = 5.0 if kind == "hardware" else 1.0
    return {"id": old.get("id") or _new_id(), "bed": _bed(r.get("bed", old.get("bed"))),
            "date": _date(r.get("date", old.get("date"))) or datetime.date.today().isoformat(),
            "item": _need(_txt(r.get("item", old.get("item")), 80), "What was bought?"),
            "amount": _need(_num(r.get("amount", old.get("amount")), 0, 1e6), "How much did it cost? (dollars)"),
            "kind": kind, "lifespanYears": None if kind == "supplies" else life,
            "notes": _txt(r.get("notes", old.get("notes", "")), 500)}


HOUSEHOLD_NUMS = {"people": (1, 30), "skippedMeals": (0, 300), "storeTrips": (0, 100), "foodSpend": (0, 100000),
                  "gardenMeals": (0, 300), "daysNoProduce": (0, 31)}


def _clean_household(r, old=None):
    old = dict(old or {})
    old.update(r)
    r = old
    if r.get("group") not in GROUPS:
        raise ValueError("Pick how this family grew food that month: before the garden, the auto planter, or the normal garden")
    out = {"id": r.get("id") or _new_id(),
           "label": _need(_txt(r.get("label"), 40), "Give the family a code, like Family A (no names needed)"),
           "month": _need(_month(r.get("month")), "Which month? (like 2026-06)"), "group": r["group"],
           "worried": _bool(r.get("worried")), "notes": _txt(r.get("notes"), 500)}
    for k, (lo, hi) in HOUSEHOLD_NUMS.items():
        out[k] = _num(r.get(k), lo, hi)
    if all(out[k] is None for k in HOUSEHOLD_NUMS if k != "people"):
        raise ValueError("Fill in at least one number for the month, like skipped meals or store trips")
    return out


def _clean_material(r, old=None):
    old = dict(old or {})
    old.update(r)
    r = old
    st = r.get("status")
    return {"id": r.get("id") or _new_id(), "part": _need(_txt(r.get("part"), 80), "Name the part"),
            "material": _txt(r.get("material"), 80), "status": st if st in ("yes", "no", "unknown") else "unknown",
            "proof": _txt(r.get("proof"), 200)}


KINDS = {"planting": "plantings", "harvest": "harvests", "water": "water", "labor": "labor", "check": "checks",
         "cost": "costs", "household": "households", "material": "materials", "sighting": "sightings"}


def _clean(kind, data, r, old=None):
    if not isinstance(r, dict):
        raise ValueError("Nothing to save")
    if kind == "planting":
        return _clean_planting(r, old)
    if kind == "harvest":
        return _clean_harvest(r, old, data["plantings"])
    if kind == "water":
        return _clean_water(r, old, data["beds"])
    if kind == "sighting":
        return _clean_sighting(r, old, data["plantings"])
    return {"labor": _clean_labor, "check": _clean_check, "cost": _clean_cost,
            "household": _clean_household, "material": _clean_material}[kind](r, old)


# ------------------------------------------------------------------ the file
def load(pdir):
    try:
        with open(os.path.join(pdir, FILE), encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = {}
    d = d if isinstance(d, dict) else {}
    out = {"settings": clean_settings(d.get("settings")), "grants": {}}
    try:
        out["beds"] = clean_beds(d.get("beds") or DEFAULT_BEDS)
    except ValueError:
        out["beds"] = clean_beds(DEFAULT_BEDS)
    for key in KINDS.values():
        out[key] = [r for r in d.get(key) or [] if isinstance(r, dict) and r.get("id")]
    if "materials" not in d:
        # fixed ids, so the list can be changed before it's first saved
        out["materials"] = [{"id": f"part{i + 1}", "part": p, "material": "", "status": "unknown", "proof": ""}
                            for i, p in enumerate(DEFAULT_MATERIALS)]
    g = d.get("grants") if isinstance(d.get("grants"), dict) else {}
    out["grants"] = {x["id"]: g.get(x["id"]) is True for x in GRANTS}
    if isinstance(d.get("presets"), list):
        out["presets"] = [p for p in (_clean_preset(x, x) for x in d["presets"] if isinstance(x, dict)) if p]
    else:
        out["presets"] = [{**p, "builtin": True, "edited": False} for p in DEFAULT_PRESETS]
    zp = d.get("zonePresets") if isinstance(d.get("zonePresets"), dict) else {}
    out["zonePresets"] = {str(z): _txt(n, 60) for z, n in zp.items() if _int(z, 1, 8) and _txt(n, 60)}
    out["emails"] = [e for e in d.get("emails") or [] if isinstance(e, dict) and e.get("id")]
    return out


def bed_of_zone(beds, zone):
    """The bed a planter zone measures: the normal garden when it's listed there, else the auto planter."""
    return "manual" if any(b["bed"] == "manual" and zone in b["zones"] for b in beds) else "auto"


def _follow_zones(data):
    """Plantings and sightings in a zone move to the zone's bed, and plantings' harvests go with them."""
    for x in data["sightings"]:
        x["bed"] = bed_of_zone(data["beds"], x["zone"])
    for p in data["plantings"]:
        if p.get("zone"):
            p["bed"] = bed_of_zone(data["beds"], p["zone"])
    beds = {p["id"]: p["bed"] for p in data["plantings"]}
    for h in data["harvests"]:
        if h.get("planting") in beds:
            h["bed"] = beds[h["planting"]]


def save(pdir, data):
    os.makedirs(pdir, exist_ok=True)
    path = os.path.join(pdir, FILE)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    os.replace(path + ".tmp", path)


def _kind(kind):
    if kind not in KINDS:
        raise ValueError("Unknown kind of record")
    return KINDS[kind]


def add(pdir, kind, record):
    data = load(pdir)
    key = _kind(kind)
    if len(data[key]) >= MAX_RECORDS:
        raise ValueError(f"There are already {MAX_RECORDS} of these. Delete old ones first")
    if kind in ("planting", "sighting") and isinstance(record, dict) and _int(record.get("zone"), 1, 8):
        record = {**record, "bed": bed_of_zone(data["beds"], _int(record.get("zone"), 1, 8))}
    r = _clean(kind, data, record)
    data[key].append(r)
    save(pdir, data)
    return r


def update(pdir, kind, rid, record):
    data = load(pdir)
    key = _kind(kind)
    i = next((i for i, r in enumerate(data[key]) if r["id"] == rid), None)
    if i is None:
        raise ValueError("That record isn't there any more")
    record = {**(record or {}), "id": rid}
    if kind in ("planting", "sighting") and _int(record.get("zone", data[key][i].get("zone")), 1, 8):
        record["bed"] = bed_of_zone(data["beds"], _int(record.get("zone", data[key][i].get("zone")), 1, 8))
    r = _clean(kind, data, record, data[key][i])
    data[key][i] = r
    if kind == "planting":  # its harvests follow it to its bed and crop
        for h in data["harvests"]:
            if h.get("planting") == rid:
                h["bed"], h["crop"] = r["bed"], r["crop"]
    save(pdir, data)
    return r


def delete(pdir, kind, rid):
    data = load(pdir)
    key = _kind(kind)
    if not any(r["id"] == rid for r in data[key]):
        raise ValueError("That record isn't there any more")
    data[key] = [r for r in data[key] if r["id"] != rid]
    if kind == "planting":  # its harvests and sightings stay (they were real), with the crop name kept
        for h in data["harvests"] + data["sightings"]:
            if h.get("planting") == rid:
                h["planting"] = ""
    save(pdir, data)


def _planting(data, rid):
    p = next((p for p in data["plantings"] if p["id"] == rid), None)
    if not p:
        raise ValueError("That planting isn't in the list any more")
    return p


def set_stage(pdir, rid, stage, date=None, note=""):
    """Records the stage a planting has reached, and when. Moving it back to an earlier stage clears the dates of
    the stages after it. A stage left out on the way (sapling straight to flowering) just has no date."""
    if stage not in STAGES:
        raise ValueError("Pick a stage")
    data = load(pdir)
    p = _planting(data, rid)
    date = _date(date) or datetime.date.today().isoformat()
    if date < p["planted"]:
        raise ValueError(f"That's before it was planted ({p['planted']})")
    p["stage"] = stage
    keep = [s for s in p.get("stages") or [] if STAGES.index(s["stage"]) < STAGES.index(stage)]
    entry = {"stage": stage, "date": date}
    if _txt(note, 300):
        entry["note"] = _txt(note, 300)
    p["stages"] = sorted(keep + [entry], key=lambda s: (STAGES.index(s["stage"]), s["date"]))
    save(pdir, data)
    return p


def next_stage(pdir, rid, date=None):
    data = load(pdir)
    p = _planting(data, rid)
    nxt = next((s for s in crop_stages(p["crop"]) if FLOW.index(s) > STAGES.index(p["stage"])), None) \
        if p["stage"] in FLOW else None
    if not nxt:
        raise ValueError("This planting is already at its last stage (harvesting)")
    return set_stage(pdir, rid, nxt, date)


def set_zone_setup(pdir, zone, setup):
    """Puts a planter zone in the auto planter's setup or the normal garden's. Its plantings follow."""
    z = _int(zone, 1, 8)
    if not z:
        raise ValueError("Pick a zone")
    if setup not in BEDS:
        raise ValueError("Pick the auto planter or the normal garden")
    data = load(pdir)
    for b in data["beds"]:
        b["zones"] = sorted(set(b["zones"]) - {z} | ({z} if b["bed"] == setup else set()))
    data["beds"] = clean_beds(data["beds"])
    _follow_zones(data)
    save(pdir, data)
    return data["beds"]


def set_pace(pdir, crop, days):
    """Your own usual pace for a crop: {stage: days after planting}. Empty, or the same as the built-in one, resets it."""
    name = _need(pace_key(crop), "Which crop?")
    data = load(pdir)
    pace = dict(data["settings"].get("pace") or {})
    row = clean_pace({name: days if isinstance(days, dict) else {}}).get(name, {})
    built = builtin_pace(crop, data["settings"])
    row = {s: v for s, v in row.items() if s in built}
    if not row or all(row.get(s, built[s]) == built[s] for s in built):
        pace.pop(name, None)
    else:
        pace[name] = {s: row.get(s, built[s]) for s in built if s != "seed"}
    data["settings"] = clean_settings({**data["settings"], "pace": pace})
    save(pdir, data)
    return pace_table(crop, data["settings"])


# ------------------------------------------------------------------ watering presets
def _clean_preset(r, old=None):
    old = old or {}
    name = _txt(r.get("name", old.get("name")), 60)
    if not name:
        return None
    num = lambda k, lo, hi, d: _int(r.get(k, old.get(k)), lo, hi) if _int(r.get(k, old.get(k)), lo, hi) is not None else d
    return {"id": _txt(old.get("id") or r.get("id"), 20) or _new_id(), "name": name,
            "moistureBelow": num("moistureBelow", 0, 100, 40), "ml": num("ml", 0, 20000, 500),
            "maxMlPerDay": num("maxMlPerDay", 0, 100000, 1500), "builtin": old.get("builtin") is True,
            "edited": old.get("edited") is True or (old.get("builtin") is True and r is not old and any(
                r.get(k) is not None and r.get(k) != old.get(k) for k in ("name", "moistureBelow", "ml", "maxMlPerDay")))}


def save_preset(pdir, preset):
    """Adds a preset of your own, or changes one (built-in ones are marked edited)."""
    if not isinstance(preset, dict):
        raise ValueError("Nothing to save")
    data = load(pdir)
    pid = _txt(preset.get("id"), 20)
    i = next((i for i, p in enumerate(data["presets"]) if p["id"] == pid), None) if pid else None
    p = _clean_preset(preset, data["presets"][i] if i is not None else {})
    if not p:
        raise ValueError("Name the plant, like Okra")
    if i is None:
        same = next((x for x in data["presets"] if x["name"].lower() == p["name"].lower()), None)
        if same:
            raise ValueError(f"There's already a preset called {same['name']}")
        p["id"] = _new_id()
        data["presets"].append(p)
    else:
        data["presets"][i] = p
    save(pdir, data)
    return p


def delete_preset(pdir, pid):
    data = load(pdir)
    p = next((p for p in data["presets"] if p["id"] == pid), None)
    if not p:
        raise ValueError("That preset isn't there any more")
    if p["builtin"]:
        raise ValueError("Built-in presets can be edited but not deleted")
    data["presets"] = [x for x in data["presets"] if x["id"] != pid]
    save(pdir, data)


def preset_for(data, name_or_id):
    k = _txt(name_or_id, 60).lower()
    return next((p for p in data["presets"] if p["id"] == k or p["name"].lower() == k), None) or \
        next((p for p in data["presets"] if crop_key(p["name"]) and crop_key(p["name"]) == crop_key(k)), None)


def set_zone_preset(pdir, zone, name):
    """Notes which preset a zone's watering came from ("" when you changed it by hand)."""
    z = _int(zone, 1, 8)
    if not z:
        raise ValueError("Pick a zone")
    data = load(pdir)
    if _txt(name, 60):
        data["zonePresets"][str(z)] = _txt(name, 60)
    else:
        data["zonePresets"].pop(str(z), None)
    save(pdir, data)
    return data["zonePresets"]


def apply_preset(planter_settings, zone, preset):
    """The planter's settings with one zone watering the way a preset says (when the soil gets dry)."""
    s = json.loads(json.dumps(planter_settings or {}))
    zones = s.setdefault("zones", [])
    z = next((x for x in zones if x.get("zone") == zone), None)
    if z is None:
        z = {"zone": zone, "name": f"Zone {zone}", "enabled": True}
        zones.append(z)
    z.update(mode="moisture", moistureBelow=preset["moistureBelow"], ml=preset["ml"], maxMlPerDay=preset["maxMlPerDay"])
    return s


WATERING_KEYS = ("mode", "moistureBelow", "everyDays", "ml", "maxMlPerDay")


def clear_hand_changed_presets(pdir, before, after):
    """A zone whose watering was changed by hand no longer follows its preset."""
    old = {z.get("zone"): z for z in (before or {}).get("zones") or []}
    data = load(pdir)
    changed = False
    for z in (after or {}).get("zones") or []:
        o = old.get(z.get("zone")) or {}
        if str(z.get("zone")) in data["zonePresets"] and any(o.get(k) != z.get(k) for k in WATERING_KEYS):
            data["zonePresets"].pop(str(z.get("zone")))
            changed = True
    if changed:
        save(pdir, data)
    return data["zonePresets"]


# ------------------------------------------------------------------ email reports
EMAIL_RE = __import__("re").compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _clean_email(r):
    if not isinstance(r, dict):
        raise ValueError("Nothing to save")
    addr = _txt(r.get("addr"), 200)
    if not EMAIL_RE.match(addr):
        raise ValueError("Type an email address like name@example.org")
    freq = r.get("freq") if r.get("freq") in EMAIL_FREQ else "month"
    out = {"id": _new_id(), "what": r.get("what") if r.get("what") in EMAIL_WHAT else "both", "freq": freq, "addr": addr,
           "on": True, "created": datetime.date.today().isoformat(), "lastSent": None}
    if freq == "range":
        f, t = _date(r.get("from")), _date(r.get("to"))
        if not f or not t:
            raise ValueError("Pick both dates")
        out["from"], out["to"] = min(f, t), max(f, t)
    return out


def add_email(pdir, r, today=None):
    data = load(pdir)
    e = _clean_email(r)
    if e["freq"] != "range":  # the first one goes out at the end of the first full day, week, month or year
        e["lastSent"] = (today or datetime.date.today()).isoformat()
    data["emails"].append(e)
    save(pdir, data)
    return e


def toggle_email(pdir, eid):
    data = load(pdir)
    e = next((e for e in data["emails"] if e["id"] == eid), None)
    if not e:
        raise ValueError("That email report isn't there any more")
    e["on"] = not e.get("on")
    save(pdir, data)
    return e


def delete_email(pdir, eid):
    data = load(pdir)
    if not any(e["id"] == eid for e in data["emails"]):
        raise ValueError("That email report isn't there any more")
    data["emails"] = [e for e in data["emails"] if e["id"] != eid]
    save(pdir, data)


def email_due(e, today):
    """The dates an email report covers if it's due today, else None. Each one covers the full period before it."""
    if not e.get("on"):
        return None
    last = _date(e.get("lastSent"))
    if e["freq"] == "range":
        return None if last else (e["from"], e["to"])
    last = _d(last) if last else today - datetime.timedelta(days=400)
    y = today - datetime.timedelta(days=1)
    if e["freq"] == "day":
        return (y.isoformat(), y.isoformat()) if last < today else None
    if e["freq"] == "week":
        return ((today - datetime.timedelta(days=7)).isoformat(), y.isoformat()) if (today - last).days >= 7 else None
    if e["freq"] == "month":
        if (last.year, last.month) == (today.year, today.month):
            return None
        first = (today.replace(day=1) - datetime.timedelta(days=1)).replace(day=1)
        return first.isoformat(), (today.replace(day=1) - datetime.timedelta(days=1)).isoformat()
    if e["freq"] == "year":
        return (f"{today.year - 1}-01-01", f"{today.year - 1}-12-31") if last.year < today.year else None
    return None


def email_next(e, today):
    """When an email report goes out next, in words."""
    if not e.get("on"):
        return "Paused"
    if e["freq"] == "range":
        return f"Sent {e['lastSent']}" if e.get("lastSent") else "Sends the next time this computer is online"
    if email_due(e, today):
        return "Sends the next time this computer is online"
    last = _d(e.get("lastSent") or today.isoformat())
    nxt = {"day": today + datetime.timedelta(days=1), "week": last + datetime.timedelta(days=7),
           "month": (today.replace(day=28) + datetime.timedelta(days=4)).replace(day=1),
           "year": datetime.date(today.year + 1, 1, 1)}[e["freq"]]
    return f"Next: {nxt.isoformat()}"


def send_due_emails(pdir, today, make_csv, send):
    """Sends every email report that's due. make_csv(what, from, to) gives the file; send(addr, subject, body, filename,
    csv_text) sends it. A report that fails stays due for next time. Returns how many were sent."""
    data = load(pdir)
    sent = 0
    for e in data["emails"]:
        span = email_due(e, today)
        if not span:
            continue
        what = {"both": "metrics log and changelog", "metrics": "metrics log", "changes": "changelog"}[e["what"]]
        name = f"planter-{e['what']}-{span[0]}-to-{span[1]}.csv"
        send(e["addr"], f"Planter report: {what}, {span[0]} to {span[1]}",
             f"Attached: the planter's {what} for {span[0]} to {span[1]}, from Commune.", name, make_csv(e["what"], span[0], span[1]))
        e["lastSent"] = today.isoformat()
        sent += 1
    if sent:
        save(pdir, data)
    return sent


def add_loss(pdir, rid, count, cause, date=None):
    """Plants that died, and why. A planting can't lose more plants than it has left."""
    data = load(pdir)
    p = _planting(data, rid)
    n = _int(count, 1, 100000)
    if not n:
        raise ValueError("How many plants died? (a whole number, 1 or more)")
    left = p["count"] - sum(x["count"] for x in p.get("losses") or [])
    if n > left:
        raise ValueError(f"Only {left} of this planting {'is' if left == 1 else 'are'} left")
    p["losses"] = (p.get("losses") or []) + [{"date": _date(date) or datetime.date.today().isoformat(), "count": n,
                                               "cause": cause if cause in LOSS_CAUSES else "other"}]
    save(pdir, data)
    return p


def set_settings(pdir, s):
    data = load(pdir)
    data["settings"] = clean_settings(s)
    save(pdir, data)
    return data["settings"]


def set_beds(pdir, beds):
    data = load(pdir)
    data["beds"] = clean_beds(beds)
    _follow_zones(data)
    save(pdir, data)
    return data["beds"]


def set_materials(pdir, materials):
    """Saves the whole food-safe parts list at once (each part keeps its id)."""
    if not isinstance(materials, list):
        raise ValueError("Nothing to save")
    data = load(pdir)
    have = {m["id"]: m for m in data["materials"]}
    data["materials"] = [_clean_material(m, have.get(_txt((m or {}).get("id"), 20))) for m in materials[:200] if isinstance(m, dict)]
    save(pdir, data)
    return data["materials"]


def set_grants(pdir, grants):
    data = load(pdir)
    g = grants if isinstance(grants, dict) else {}
    data["grants"] = {x["id"]: g.get(x["id"]) is True for x in GRANTS}
    save(pdir, data)
    return data["grants"]


# ------------------------------------------------------------------ the numbers
def clean_span(span):
    """A time span picked on the page: "all" (everything), or {"from": date, "to": date} (either may be empty)."""
    if span == "all":
        return "all"
    if isinstance(span, dict):
        f, t = _date(span.get("from")), _date(span.get("to"))
        if f and t and f > t:
            f, t = t, f
        return {"from": f or "", "to": t or ""}
    return None


def period(data, today, span=None):
    """The comparison's first and last day: the span picked on the page, else Settings' dates, else from the first
    record to today."""
    s = data["settings"]
    span = clean_span(span)
    f, t = (("", "") if span == "all" else (span["from"], span["to"]) if span else (s["from"], s["to"]))
    firsts = [r["planted"] for r in data["plantings"]] + [r["date"] for k in ("harvests", "water", "labor", "checks") for r in data[k]]
    start = f or (min(firsts) if firsts else (today - datetime.timedelta(days=89)).isoformat())
    end = t or today.isoformat()
    if end < start:
        start, end = end, start
    return start, end, (_d(end) - _d(start)).days + 1


def _local_date(t):
    return datetime.datetime.fromisoformat(t.replace("Z", "+00:00")).astimezone().date().isoformat()


def _sensor_moisture(readings, zones):
    by_day = {}
    for r in readings:
        for z in r.get("zones") or []:
            if z.get("zone") in zones and z.get("moisture") is not None:
                by_day.setdefault(r["_day"], []).append(z["moisture"])
    return by_day


def _moisture_stats(by_day, lo, hi):
    vals = [v for vs in by_day.values() for v in vs]
    if not vals:
        return {}
    return {"inRange": _pct(sum(lo <= v <= hi for v in vals), len(vals)), "swing": statistics.pstdev(vals),
            "dryDays": sum(min(vs) < lo for vs in by_day.values()), "wetDays": sum(_mean(vs) > hi for vs in by_day.values()),
            "average": _mean(vals), "count": len(vals)}


def _weeks(dates):
    return {_d(x).isocalendar()[:2] for x in dates}


def bed_numbers(data, bed, readings, events, start, end, days, today, hot_days=None, freeze_days=None):
    """Every raw number for one bed over the period."""
    s, b = data["settings"], bed["bed"]
    inp = lambda d: start <= d <= end
    plantings = [p for p in data["plantings"] if p["bed"] == b and p["planted"] <= end]
    harvests = [h for h in data["harvests"] if h["bed"] == b and inp(h["date"])]
    lb = sum(h["lb"] for h in harvests)
    months = days / DAYS_PER_MONTH
    out = {"bed": b, "name": bed["name"], "areaSqFt": bed["areaSqFt"], "plantings": len(plantings), "harvests": len(harvests),
           "lb": lb if harvests else None}

    # food supply
    out["lbPerSqFt"] = lb / bed["areaSqFt"] if harvests else None
    out["lbPerSqFtMonth"] = out["lbPerSqFt"] / months if harvests else None
    out["servings"] = sum(h["lb"] / crop_info(h["crop"], s)["servingLb"] for h in harvests) if harvests else None
    out["familyMeals"] = lb / (s["householdSize"] * s["mealLbPerPerson"]) if harvests else None
    out["value"] = sum(h["lb"] * crop_info(h["crop"], s)["price"] for h in harvests) if harvests else None
    planted = sum(p["count"] for p in plantings)
    lost = sum(min(p["count"], sum(x["count"] for x in p.get("losses") or [])) for p in plantings)
    pests = sum(x["count"] for p in plantings for x in p.get("losses") or [] if x["cause"] in PEST_DISEASE)
    out["planted"], out["lost"] = planted, lost
    out["survival"] = _pct(planted - lost, planted)
    out["pestLoss"] = _pct(min(pests, planted), planted)
    active = [p for p in plantings if p["stage"] != "finished" and p["count"] > sum(x["count"] for x in p.get("losses") or [])]
    on = [STAGES.index(p["stage"]) >= STAGES.index(expected_stage(p, today, s)) for p in active]
    out["onSchedule"] = _pct(sum(on), len(on))
    out["harvestWeeks"] = len(_weeks(h["date"] for h in harvests)) if harvests else None
    outside = [h["date"] for h in harvests if h["date"][5:] < s["lastSpringFrost"] or h["date"][5:] > s["firstFallFrost"]]
    out["seasonWeeks"] = len(_weeks(outside)) if harvests else None
    firsts = []
    for p in plantings:
        hd = [h["date"] for h in data["harvests"] if h.get("planting") == p["id"] and h["date"] <= end]
        if hd:
            firsts.append((_d(min(hd)) - _d(p["planted"])).days)
    out["turnaround"] = _mean(firsts)

    # soil, from the planter's sensors in this bed, or else from your checks
    checks = [c for c in data["checks"] if c["bed"] == b and inp(c["date"])]
    by_day = _sensor_moisture(readings, set(bed["zones"]))
    out["moistureSource"] = "sensor" if by_day else "logged"
    if not by_day:
        for c in checks:
            if c["moisture"] is not None:
                by_day.setdefault(c["date"], []).append(c["moisture"])
    m = _moisture_stats(by_day, s["moistureLow"], s["moistureHigh"])
    out.update(moistureInRange=m.get("inRange"), moistureSwing=m.get("swing"), dryDays=m.get("dryDays"),
               wetDays=m.get("wetDays"), moistureAvg=m.get("average"))
    soil = [r["soilTemp"] for r in readings if r.get("soilTemp") is not None] if bed["soilProbe"] else []
    out["soilTempSource"] = "sensor" if soil else "logged"
    out["soilTempF"] = _c_to_f(_mean(soil)) if soil else _mean([c["soilTempF"] for c in checks if c["soilTempF"] is not None])
    temps = [_c_to_f(v) for v in soil] if soil else [c["soilTempF"] for c in checks if c["soilTempF"] is not None]
    out["soilTempSafe"] = _pct(sum(s["soilTempLow"] <= v <= s["soilTempHigh"] for v in temps), len(temps))
    ph = [c["ph"] for c in checks if c["ph"] is not None]
    ec = [c["ec"] for c in checks if c["ec"] is not None]
    out["phInRange"] = _pct(sum(s["phLow"] <= v <= s["phHigh"] for v in ph), len(ph))
    out["ecInRange"] = _pct(sum(s["ecLow"] <= v <= s["ecHigh"] for v in ec), len(ec))
    out["pestChecks"] = _pct(sum(c["pests"] or c["disease"] for c in checks), len(checks))
    wc = [c for c in checks if c["waterChecked"]]
    out["waterClean"] = _pct(sum(not (c["algae"] or c["larvae"]) for c in wc), len(wc))
    out["algaeFound"] = _pct(sum(bool(c["algae"] or c["larvae"]) for c in wc), len(wc))
    # what you spotted in this bed's zones: each sighting counts once, however many were there
    seen = [x for x in data["sightings"] if x["bed"] == b and inp(x["date"])]
    for rid, kinds in SIGHTING_ROWS.items():  # blank until anything has been logged: then none seen is a real 0
        out[rid] = sum(1 for x in seen if x["kind"] in kinds) if data["sightings"] else None
    out["sightings"] = len(seen)
    # problems that ended in this period: how many you fixed, and how many ended in a loss (blank until one has ended)
    ended = [x for x in data["sightings"] if x["bed"] == b and x.get("resolved") and inp(x["resolved"]["date"])]
    out["fixedShare"] = _pct(sum(x["resolved"]["how"] == "fixed" for x in ended), len(ended))
    out["lostShare"] = _pct(sum(x["resolved"]["how"] == "loss" for x in ended), len(ended))
    cleaned = [c["date"] for c in wc if c["cleaned"]]
    out["lastCleaned"] = max(cleaned) if cleaned else None

    # water: the planter's waterings of this bed's zones (from its water drum), plus hand watering
    auto_gal = sum(e.get("ml") or 0 for e in events if e["type"] == "watered" and e.get("zone") in bed["zones"]) / ML_PER_GAL
    logs = [w for w in data["water"] if w["bed"] == b and inp(w["date"])]
    gal = auto_gal + sum(w["gal"] for w in logs)
    rain = auto_gal + sum(w["gal"] for w in logs if w["source"] == "rain")
    city = sum(w["gal"] for w in logs if w["source"] == "city")
    has_water = bool(logs) or auto_gal > 0
    out["waterGal"] = gal if has_water else None
    out["waterSource"] = "sensor" if auto_gal > 0 else "logged"
    out["sensorGal"] = auto_gal
    out["galPerLb"] = gal / lb if has_water and harvests and lb else None
    out["galPerSqFt"] = gal / bed["areaSqFt"] if has_water else None
    out["rainShare"] = _pct(rain, gal) if has_water else None
    out["rainGal"] = rain if has_water else None
    out["drumDays"] = s["drumGal"] / (auto_gal / days) if auto_gal > 0 else None
    out["waterBillSaved"] = rain * s["waterPricePerGal"] / (days / 365) if has_water else None  # rainwater not bought, a year

    # work
    labor = [w for w in data["labor"] if w["bed"] == b and inp(w["date"])]
    mins = sum(w["minutes"] for w in labor)
    out["laborHours"] = mins / 60 if labor else None
    out["hoursPerWeek"] = mins / 60 / (days / 7) if labor else None
    out["minutesPerLb"] = mins / lb if labor and harvests and lb else None
    visits = sorted({w["date"] for w in labor})
    out["visitGap"] = (_d(visits[-1]) - _d(visits[0])).days / (len(visits) - 1) if len(visits) > 1 else None

    # money
    costs = [c for c in data["costs"] if c["bed"] == b and c["date"] <= end]
    hw = [c for c in costs if c["kind"] == "hardware"]
    repl = [c for c in costs if c["kind"] == "replacement"]
    supplies = sum(c["amount"] for c in costs if c["kind"] == "supplies" and c["date"] >= start)
    water_cost = city * s["waterPricePerGal"]
    year = days / 365
    out["upfront"] = sum(c["amount"] for c in hw) if costs else None
    repl_year = sum(c["amount"] / c["lifespanYears"] for c in repl)
    out["runningYear"] = (supplies + water_cost) / year + repl_year if costs or city else None
    spread = sum(c["amount"] / c["lifespanYears"] for c in hw) * year + repl_year * year
    out["periodCost"] = spread + supplies + water_cost if costs or city else None
    out["costPerLb"] = out["periodCost"] / lb if out["periodCost"] is not None and harvests and lb else None
    out["storePerLb"] = out["value"] / lb if harvests and lb else None
    out["laborValue"] = out["laborHours"] * s["laborRate"] if labor else None
    n = s["tcoYears"]
    if costs or city:
        extra = sum(c["amount"] * (math.ceil(n / c["lifespanYears"] - 1e-9) - 1) for c in hw)
        out["tco"] = (out["upfront"] or 0) + extra + (out["runningYear"] or 0) * n
    else:
        out["tco"] = None
    lives = [c["lifespanYears"] for c in hw]
    out["yearsToReplace"] = min(lives) if lives else None
    out["months"] = months

    # hot and freezing days the bed's plants got through: days with no plants lost that day or the next
    lost_days = {x["date"] for p in plantings for x in p.get("losses") or []}
    for key, days_list in (("hot", hot_days or []), ("freeze", freeze_days or [])):
        hit = [d for d in days_list if d >= min((p["planted"] for p in plantings), default="9999")]
        ok = [d for d in hit if d not in lost_days and (_d(d) + datetime.timedelta(days=1)).isoformat() not in lost_days]
        out[key + "Survived"], out[key + "Total"] = (len(ok), len(hit)) if hit else (None, None)
    return out


def planter_numbers(readings, events, start, end, today, settings):
    """The planter's own health over the period: sun, battery, uptime, and the weather it worked through."""
    if not readings:
        return {}
    days = {}
    for r in readings:
        days.setdefault(r["_day"], []).append(r)
    sunny = {d for d, rs in days.items() if any(r.get("charging") is True or (r.get("solarV") or 0) > 4.5 for r in rs)}
    streak = best = 0
    d, last = _d(min(days)), _d(max(days))
    while d <= last:  # the longest run of days with readings but no sun
        k = d.isoformat()
        streak = streak + 1 if k in days and k not in sunny else 0
        best = max(best, streak)
        d += datetime.timedelta(days=1)
    span = (min(_d(end), today) - _d(min(days))).days + 1
    batt = [r["battery"] for r in readings if r.get("battery") is not None]
    air = [r["airTemp"] for r in readings if r.get("airTemp") is not None]
    daily_air = {k: [r["airTemp"] for r in rs if r.get("airTemp") is not None] for k, rs in days.items()}
    hot = sum(1 for v in daily_air.values() if v and _c_to_f(max(v)) >= settings["heatF"])
    cold = sum(1 for v in daily_air.values() if v and _c_to_f(min(v)) <= settings["freezeF"])
    skipped = sum(1 for e in events if e["type"] == "low-battery" or (e["type"] == "skipped" and "batter" in (e.get("reason") or "").lower()))
    return {"sunDays": _pct(len(sunny), len(days)), "batteryLow": min(batt) if batt else None, "cloudyStreak": best,
            "uptime": min(100.0, _pct(len(days), span)) if span > 0 else None, "lowPowerSkips": skipped,
            "coldestF": _c_to_f(min(air)) if air else None, "hottestF": _c_to_f(max(air)) if air else None,
            "heatDays": hot if air else None, "freezeDays": cold if air else None,
            "errors": sum(1 for e in events if e["type"] in ("error", "pump-timeout", "slow-flow"))}


FAMILY = [("skippedMeals", "Skipped meals per family per month", "lower", "meals"),
          ("storeTrips", "Store trips per family per month", "lower", "trips"),
          ("foodSpend", "Food spending per family per month", "lower", "$"),
          ("gardenMeals", "Meals made with garden food per month", "higher", "meals"),
          ("daysNoProduce", "Days without fresh fruit or vegetables per month", "lower", "days"),
          ("worried", "Families worried food would run out", "lower", "%")]


def family_numbers(households):
    out = {}
    for g in GROUPS:
        hs = [h for h in households if h["group"] == g]
        row = {"checkins": len(hs), "families": len({h["label"] for h in hs})}
        for k, _, _, _ in FAMILY:
            if k == "worried":
                row[k] = _pct(sum(h["worried"] for h in hs), len(hs))
            else:
                row[k] = _mean([h[k] for h in hs if h.get(k) is not None])
        out[g] = row
    return out


def _winner(a, m, better):
    if better not in ("higher", "lower") or a is None or m is None:
        return None
    a, m = round(a, 2), round(m, 2)
    if a == m:
        return "tie"
    return "auto" if (a > m) == (better == "higher") else "manual"


def _hot_cold_days(readings, settings):
    daily = {}
    for r in readings:
        if r.get("airTemp") is not None:
            daily.setdefault(r["_day"], []).append(r["airTemp"])
    hot = sorted(d for d, v in daily.items() if _c_to_f(max(v)) >= settings["heatF"])
    cold = sorted(d for d, v in daily.items() if _c_to_f(min(v)) <= settings["freezeF"])
    return hot, cold


def metrics(data, journal, today=None, span=None):
    """The scoreboard: every measure for both beds, which one is better, and the headline differences."""
    today = today or datetime.date.today()
    start, end, days = period(data, today, span)
    readings = []
    for r in journal.get("readings") or []:
        day = _local_date(r["time"])
        if start <= day <= end:
            readings.append({**r, "_day": day})
    events = [e for e in journal.get("events") or [] if start <= _local_date(e["time"]) <= end]
    hot, cold = _hot_cold_days(readings, data["settings"])
    beds = {b["bed"]: bed_numbers(data, b, readings, events, start, end, days, today, hot, cold) for b in data["beds"]}
    zones = set().union(*(set(b["zones"]) for b in data["beds"]))
    plant = planter_numbers(readings, events, start, end, today, data["settings"]) if zones else {}
    fam = family_numbers(data["households"])
    A, M = beds["auto"], beds["manual"]
    s = data["settings"]

    # payback: the planter's upfront cost against the food it grows and the work it saves (vs the normal garden)
    for x, other in ((A, M), (M, None)):
        monthly = ((x["value"] or 0) - (x["runningYear"] or 0) / 12 * x["months"]) / x["months"]
        if other is not None and x["laborHours"] is not None and other["laborHours"] is not None:
            monthly += (other["laborHours"] - x["laborHours"]) * s["laborRate"] / x["months"]
        x["payback"] = None if x["upfront"] is None else 0.0 if x["upfront"] == 0 else x["upfront"] / monthly if monthly > 0 else None

    rows = []

    def row(group, rid, label, unit, better, source, a, m, needs="", baseline=None, note="", of=None):
        rows.append({"group": group, "id": rid, "label": label, "unit": unit, "better": better, "source": source,
                     "auto": _round(a, 3), "manual": _round(m, 3), "baseline": _round(baseline, 3),
                     "winner": _winner(a, m, better), "needs": needs, "note": note, "of": of})

    both = lambda k: (A[k], M[k])
    # 1. Food supply
    row("food", "yield", "Food harvested", "lb", "higher", "logged", *both("lb"), "Log harvests")
    row("food", "yieldSqFt", "Food per square foot", "lb/sq ft", "higher", "calculated", *both("lbPerSqFt"), "Log harvests")
    row("food", "yieldSqFtMonth", "Food per square foot per month", "lb/sq ft/mo", "higher", "calculated", *both("lbPerSqFtMonth"), "Log harvests")
    row("food", "servings", "Vegetable servings grown", "servings", "higher", "calculated", *both("servings"), "Log harvests")
    row("food", "familyMeals", f"Family meals' worth of vegetables (family of {s['householdSize']})", "meals", "higher", "calculated",
        *both("familyMeals"), "Log harvests")
    row("food", "survival", "Plants that survived", "%", "higher", "logged", *both("survival"), "Add plantings")
    row("food", "onSchedule", "Plants at or ahead of their expected stage", "%", "higher", "calculated", *both("onSchedule"),
        "Add plantings and update their stage")
    row("food", "harvestWeeks", "Weeks with a harvest", "weeks", "higher", "logged", *both("harvestWeeks"), "Log harvests")
    row("food", "seasonWeeks", "Harvest weeks outside the frost-free season", "weeks", "higher", "calculated", *both("seasonWeeks"),
        "Log harvests", note=f"Before {s['lastSpringFrost']} or after {s['firstFallFrost']} (month-day)")
    row("food", "turnaround", "Days from planting to first harvest", "days", "lower", "calculated", *both("turnaround"),
        "Log harvests from a planting")
    row("food", "hotSurvived", f"Hot days ({s['heatF']:g}°F or hotter) the plants got through with no losses", "days", "higher",
        "calculated", *both("hotSurvived"), "Planter air readings and plantings", of={"auto": A["hotTotal"], "manual": M["hotTotal"]})
    row("food", "freezeSurvived", f"Freezing days ({s['freezeF']:g}°F or colder) the plants got through with no losses", "days",
        "higher", "calculated", *both("freezeSurvived"), "Planter air readings and plantings",
        of={"auto": A["freezeTotal"], "manual": M["freezeTotal"]})
    row("food", "value", "Grocery value of the food", "$", "higher", "calculated", *both("value"), "Log harvests")
    # 2. Food quality and safety
    row("quality", "moistureInRange", f"Soil moisture in the healthy range ({s['moistureLow']:g}–{s['moistureHigh']:g}%)", "%", "higher",
        A["moistureSource"] if A["moistureInRange"] is not None else "sensor", A["moistureInRange"], M["moistureInRange"],
        "Link a planter zone to the bed, or log soil checks with moisture")
    row("quality", "moistureSwing", "Soil moisture swing (ups and downs)", "points", "lower", "sensor", *both("moistureSwing"),
        "Link a planter zone to the bed, or log soil checks with moisture")
    row("quality", "dryDays", "Days the soil got too dry", "days", "lower", "sensor", *both("dryDays"), "Soil moisture readings")
    row("quality", "wetDays", "Days the soil stayed too wet", "days", "lower", "sensor", *both("wetDays"), "Soil moisture readings")
    row("quality", "soilTempF", "Average soil temperature", "°F", None, "sensor", *both("soilTempF"), "Soil temperature probe or checks")
    row("quality", "soilTempSafe", f"Soil temperature readings in the safe range ({s['soilTempLow']:g}–{s['soilTempHigh']:g}°F)", "%",
        "higher", "sensor", *both("soilTempSafe"), "Soil temperature probe or checks")
    row("quality", "phInRange", f"Soil checks with pH in range ({s['phLow']:g}–{s['phHigh']:g})", "%", "higher", "logged", *both("phInRange"),
        "Log soil checks with pH")
    row("quality", "ecInRange", f"Soil checks with nutrients (EC) in range ({s['ecLow']:g}–{s['ecHigh']:g})", "%", "higher", "logged",
        *both("ecInRange"), "Log soil checks with EC")
    row("quality", "pestLoss", "Plants lost to pests or disease", "%", "lower", "logged", *both("pestLoss"), "Add plantings")
    row("quality", "pestChecks", "Checks that found pests or disease", "%", "lower", "logged", *both("pestChecks"), "Log soil checks")
    row("quality", "waterClean", "Stored-water checks with no algae or mosquito larvae", "%", "higher", "logged", *both("waterClean"),
        "Log a check of the stored water")
    row("quality", "algaeFound", "Stored-water checks that found standing water problems (algae or mosquito larvae)", "%", "lower",
        "logged", *both("algaeFound"), "Log a check of the stored water")
    row("quality", "pestSightings", "Times pests or plant-eating animals were spotted in the bed's zones", "times", "lower", "logged",
        *both("pestSightings"), "Add pests to a zone from Garden identification, or log a pest or visitor")
    row("quality", "diseaseSightings", "Times mold, blight or other disease was spotted", "times", "lower", "logged",
        *both("diseaseSightings"), "Log a pest or visitor")
    row("quality", "algaeSightings", "Times algae or mosquito larvae were spotted", "times", "lower", "logged", *both("algaeSightings"),
        "Log a pest or visitor")
    row("quality", "weedSightings", "Times weeds were spotted", "times", "lower", "logged", *both("weedSightings"), "Log a pest or visitor")
    row("quality", "helpfulSightings", "Times helpful visitors (bees, ladybugs, worms…) were spotted", "times", "higher", "logged",
        *both("helpfulSightings"), "Log a pest or visitor")
    row("quality", "fixedShare", "Problems in the zones (pests, mold, weeds…) that ended because you fixed them", "%", "higher",
        "logged", *both("fixedShare"), "Press Resolved? on a find in Garden identification",
        note="Of the problems marked resolved: the rest went away on their own or ended in a loss")
    row("quality", "lostShare", "Problems in the zones that were never solved and ended in a loss", "%", "lower", "logged",
        *both("lostShare"), "Press Resolved? on a find in Garden identification")
    row("quality", "drumDays", "Days water sits in the water drum before it's used", "days", "lower", "calculated", A["drumDays"], None,
        "Planter waterings", note="Less time sitting means less chance of algae and mosquitoes")
    # 3. Self-sufficiency
    row("self", "waterGal", "Water used", "gal", "lower", "sensor", *both("waterGal"), "Planter waterings or hand watering logs")
    row("self", "galPerLb", "Water per pound of food", "gal/lb", "lower", "calculated", *both("galPerLb"), "Water use and harvests")
    row("self", "rainShare", "Water that was rainwater", "%", "higher", "calculated", *both("rainShare"), "Water use")
    row("self", "hoursPerWeek", "Work per week", "h/week", "lower", "logged", *both("hoursPerWeek"), "Log work time")
    row("self", "minutesPerLb", "Minutes of work per pound of food", "min/lb", "lower", "calculated", *both("minutesPerLb"),
        "Work time and harvests")
    row("self", "visitGap", "Days between garden visits", "days", "higher", "logged", *both("visitGap"), "Log work time on 2+ days")
    row("self", "sunDays", "Days the planter charged from the sun", "%", None, "sensor", plant.get("sunDays"), None, "Planter readings")
    row("self", "batteryLow", "Lowest battery", "%", None, "sensor", plant.get("batteryLow"), None, "Planter readings")
    row("self", "cloudyStreak", "Longest run of days without sun it kept working", "days", None, "sensor", plant.get("cloudyStreak"), None,
        "Planter readings")
    row("self", "lowPowerSkips", "Waterings skipped for low battery", "times", None, "sensor", plant.get("lowPowerSkips"), None,
        "Planter readings")
    row("self", "uptime", "Days the planter reported in", "%", None, "sensor", plant.get("uptime"), None, "Planter readings")
    row("self", "coldestF", "Coldest air it worked through", "°F", None, "sensor", plant.get("coldestF"), None, "Planter readings")
    row("self", "hottestF", "Hottest air it worked through", "°F", None, "sensor", plant.get("hottestF"), None, "Planter readings")
    row("self", "heatDays", f"Days at {s['heatF']:g}°F or hotter", "days", None, "sensor", plant.get("heatDays"), None, "Planter readings")
    row("self", "freezeDays", f"Days at {s['freezeF']:g}°F or colder", "days", None, "sensor", plant.get("freezeDays"), None, "Planter readings")
    row("self", "yearsToReplace", "Years before a major part needs replacing", "years", "higher", "logged", *both("yearsToReplace"),
        "Add hardware costs with how long they last")
    # 4. Affordability
    row("cost", "upfront", "Upfront cost", "$", "lower", "logged", *both("upfront"), "Add costs")
    row("cost", "bulkCost", "Projected cost if made in bulk", "$", None, "logged", s["bulkUnitCost"], None, "Set it in Settings")
    row("cost", "runningYear", "Running cost per year (supplies, water, replacement parts)", "$/year", "lower", "calculated",
        *both("runningYear"), "Add costs")
    row("cost", "costPerLb", "Cost per pound of food", "$/lb", "lower", "calculated", *both("costPerLb"), "Costs and harvests",
        note="Hardware spread over how long it lasts, plus supplies and water")
    row("cost", "storePerLb", "Store price for the same food", "$/lb", None, "calculated", *both("storePerLb"), "Log harvests")
    row("cost", "laborValue", f"Value of work time (${s['laborRate']:g}/h)", "$", "lower", "calculated", *both("laborValue"), "Log work time")
    row("cost", "payback", "Months to pay for itself", "months", "lower", "calculated", *both("payback"),
        "Costs and harvests", note="Auto planter: food value plus work saved compared with the normal garden")
    row("cost", "tco", f"Total cost over {s['tcoYears']} years", "$", "lower", "calculated", *both("tco"), "Add costs")
    row("cost", "waterBillSaved", "City water bill saved by using rainwater", "$/year", "higher", "calculated", *both("waterBillSaved"),
        "Water use", note=f"At ${s['waterPricePerGal']:g} a gallon")
    # 5. Families' food
    for k, label, better, unit in FAMILY:
        row("family", k, label, unit, better, "logged", fam["auto"][k], fam["manual"][k], "Add family check-ins",
            baseline=fam["baseline"][k])

    # where each row shows on the page: its category, short name and order; planter-wide rows read the same for both beds
    order = {rid: (cat, i) for cat, ids in CAT_ROWS.items() for i, rid in enumerate(ids)}
    for i, r in enumerate(rows):
        cat, n = order.get(r["id"], (CAT_OF_GROUP[r["group"]], 100 + i))
        r.update(cat=cat, order=n, name=SHORT.get(r["id"], r["label"]),
                 shared=r["group"] == "self" and r["manual"] is None and r["id"] in ("heatDays", "freezeDays", "coldestF", "hottestF"))
        if r["id"] in ("tco",):
            r["name"] = f"Total over {s['tcoYears']} years"
    rows.sort(key=lambda r: ([c for c, _ in CATS].index(r["cat"]), r["order"]))

    scored = [r for r in rows if r["winner"]]
    score = {w: sum(r["winner"] == w for r in scored) for w in ("auto", "manual", "tie")}

    def diff(a, b):
        return None if a is None or b is None else a - b

    base_or_manual = lambda k: fam["baseline"][k] if fam["baseline"][k] is not None else fam["manual"][k]
    headlines = {
        "moreFood": diff(A["lb"], M["lb"]),
        "waterLessPct": (None if A["galPerLb"] is None or not M["galPerLb"] else (M["galPerLb"] - A["galPerLb"]) / M["galPerLb"] * 100),
        "hoursSavedWeek": diff(M["hoursPerWeek"], A["hoursPerWeek"]),
        "fewerSkippedMeals": diff(base_or_manual("skippedMeals"), fam["auto"]["skippedMeals"]),
        "fewerStoreTrips": diff(base_or_manual("storeTrips"), fam["auto"]["storeTrips"]),
        "comparedWith": "baseline" if fam["baseline"]["checkins"] else "manual",
        "paybackMonths": A["payback"],
    }
    return {"period": {"from": start, "to": end, "days": days}, "beds": beds, "planter": plant, "families": fam,
            "rows": rows, "score": score, "results": results(rows), "cats": [{"id": c, "label": l} for c, l in CATS],
            "headlines": {k: _round(v, 2) if isinstance(v, float) else v for k, v in headlines.items()}}


def results(rows):
    """What changed, worked out from the very same rows: the auto planter minus the normal garden (or, for household
    rows, auto-planter families minus the same families before the garden, when there is a before)."""
    out = []
    for r in rows:
        base = r["cat"] == "household" and r["baseline"] is not None
        other = r["baseline"] if base else r["manual"]
        if r["shared"]:
            out.append({"cat": r["cat"], "id": r["id"], "name": r["name"], "unit": r["unit"], "mine": r["auto"], "other": r["auto"],
                        "diff": None, "vs": "same weather in both beds", "winner": None, "of": r.get("of")})
            continue
        if r["auto"] is None:
            continue
        diff = None if other is None else _round(r["auto"] - other, 3)
        win = None if other is None or not r["better"] else ("tie" if diff == 0 else
              "auto" if (diff > 0) == (r["better"] == "higher") else "other")
        out.append({"cat": r["cat"], "id": r["id"], "name": r["name"], "unit": r["unit"], "mine": r["auto"], "other": other,
                    "diff": diff, "vs": "before the garden" if base else "in the normal garden", "winner": win, "of": r.get("of")})
    return out


PLANTER_EVENTS = {"watered": "Watered", "skipped": "Skipped a watering", "tank-low": "Water drum low", "low-battery": "Battery low",
                  "slow-flow": "Water flowing slowly", "pumped": "Refilled the header tank", "pump-timeout": "Pump stopped: header didn't fill",
                  "valve-closed-on-boot": "Closed valves after a restart", "error": "Problem", "vent": "Vent", "other": "Note"}
CHANGE_KINDS = {"planting": "New planting", "stage": "Growth", "loss": "Plant loss", "harvest": "Harvest", "water": "Watering",
                "labor": "Work", "check": "Soil & water check", "cost": "Cost", "household": "Family check-in", "planter": "Planter",
                "sighting": "Pest or visitor", "resolved": "Problem resolved"}
SIGHTING_LABELS = {"pest": "pest", "animal": "animal", "disease": "mold or disease", "algae": "algae", "weed": "weed",
                   "helpful": "helpful visitor"}


def _n(v):
    return f"{v:g}" if isinstance(v, (int, float)) else str(v)


def changelog(data, journal=None, zone_names=None, events=300):
    """Everything you and the planter did, newest first: what the Log tab's changelog and the report list."""
    bed = {b["bed"]: b["name"] for b in data["beds"]}
    zn = zone_names or {}
    out = []

    def add(kind, date, text, where, **kw):
        out.append({"kind": kind, "kindLabel": CHANGE_KINDS[kind], "date": date, "time": kw.pop("time", date), "text": text,
                    "where": where, **kw})

    for p in data["plantings"]:
        z = p.get("zone")
        where = (f"Zone {z} · {zn.get(z, 'Zone ' + str(z))} · " if z else "") + bed.get(p["bed"], p["bed"])
        add("planting", p["planted"], f"{p['crop']} · {p['count']} {'seeds' if p.get('startedAs') == 'seed' else 'plants'}", where,
            pid=p["id"], rid=p["id"], record="planting", zone=p.get("zone"), bed=p["bed"])
        for s in (p.get("stages") or [])[1:]:
            add("stage", s["date"], f"{p['crop']} · reached {s['stage']}" + (f" · {s['note']}" if s.get("note") else ""), where,
                pid=p["id"], zone=p.get("zone"), bed=p["bed"])
        for x in p.get("losses") or []:
            add("loss", x["date"], f"{p['crop']} · {x['count']} lost to {x['cause'].replace('-', ' ')}", where,
                pid=p["id"], zone=p.get("zone"), bed=p["bed"])
    for h in data["harvests"]:
        add("harvest", h["date"], f"{h['crop']} · {_n(h['lb'])} lb", bed.get(h["bed"], h["bed"]), pid=h.get("planting") or None,
            rid=h["id"], record="harvest", bed=h["bed"])
    for w in data["water"]:
        add("water", w["date"], f"{_n(w['gal'])} gal of {w['source']} water", bed.get(w["bed"]), rid=w["id"], record="water", bed=w["bed"])
    for w in data["labor"]:
        add("labor", w["date"], f"{w['task'].capitalize()} · {_n(w['minutes'])} min", bed.get(w["bed"]), rid=w["id"], record="labor", bed=w["bed"])
    for c in data["checks"]:
        bits = [c["moisture"] is not None and f"moisture {_n(c['moisture'])}%", c["ph"] is not None and f"pH {_n(c['ph'])}",
                c["ec"] is not None and f"EC {_n(c['ec'])}", c["soilTempF"] is not None and f"soil {_n(c['soilTempF'])}°F",
                c["pests"] and "pests", c["disease"] and "mold or disease", c.get("algae") and "algae", c.get("larvae") and "mosquito larvae",
                c.get("cleaned") and "cleaned"]
        add("check", c["date"], " · ".join(b for b in bits if b) or "Checked", bed.get(c["bed"]), rid=c["id"], record="check", bed=c["bed"])
    for x in data["sightings"]:
        z = x["zone"]
        crop = next((p["crop"] for p in data["plantings"] if p["id"] == x.get("planting")), "")
        add("sighting", x["date"], f"{x['name']} · {SIGHTING_LABELS[x['kind']]}" + (f" · {x['count']} seen" if x["count"] > 1 else "")
            + (f" · on {crop}" if crop else ""), f"Zone {z} · {zn.get(z, 'Zone ' + str(z))} · " + bed.get(x["bed"], x["bed"]),
            rid=x["id"], record="sighting", zone=z, bed=x["bed"], pid=x.get("planting") or None)
        r = x.get("resolved")
        if r:
            add("resolved", r["date"], f"{x['name']} · {RESOLVE_LABELS[r['how']]}" + (f": {r['remedy']}" if r.get("remedy") else ""),
                f"Zone {z} · {zn.get(z, 'Zone ' + str(z))} · " + bed.get(x["bed"], x["bed"]), zone=z, bed=x["bed"],
                pid=x.get("planting") or None)
    for c in data["costs"]:
        add("cost", c["date"], f"{c['item']} · ${c['amount']:.2f} · {c['kind']}", bed.get(c["bed"]), rid=c["id"], record="cost", bed=c["bed"])
    for h in data["households"]:
        bits = [h.get("skippedMeals") is not None and f"{_n(h['skippedMeals'])} skipped meals",
                h.get("storeTrips") is not None and f"{_n(h['storeTrips'])} store trips"]
        add("household", h["month"] + "-01", f"{h['label']} · {h['month']} · " + (", ".join(b for b in bits if b) or "checked in"),
            {"baseline": "Before the garden", "auto": bed.get("auto"), "manual": bed.get("manual")}[h["group"]],
            rid=h["id"], record="household")
    for e in ((journal or {}).get("events") or [])[-events:]:
        text = PLANTER_EVENTS.get(e.get("type"), e.get("type") or "Note")
        if e.get("type") == "watered" and e.get("ml") is not None:
            text += f" · {_n(e['ml'])} ml"
        if e.get("reason"):
            text += f" · {e['reason']}"
        z = e.get("zone")
        add("planter", _local_date(e["time"]), text, f"Zone {z} · {zn.get(z, f'Zone {z}')}" if z else "Whole planter", time=e["time"], zone=z)
    out.sort(key=lambda x: (x["date"], x["time"]), reverse=True)
    for i, x in enumerate(out):
        x["key"] = f"{x['kind']}-{x.get('rid') or i}"
    return out


def _daily(journal, key, zone=None):
    """{local date: average} of one reading: a zone's soil moisture, or the soil/air temperature in °F."""
    days = {}
    for r in (journal or {}).get("readings") or []:
        if zone is not None:
            v = next((z.get("moisture") for z in r.get("zones") or [] if z.get("zone") == zone), None)
        else:
            v = r.get(key)
            v = _c_to_f(v) if v is not None else None
        if v is not None:
            days.setdefault(_local_date(r["time"]), []).append(v)
    return {d: _mean(vs) for d, vs in days.items()}


def journey(data, journal, pid, today=None, zone_names=None):
    """Everything on one planting's journey page: its stages against the usual pace, its harvests, the soil and
    weather it grew in, and the same crop in the other bed to compare with."""
    today = today or datetime.date.today()
    s = data["settings"]
    p = _planting(data, pid)
    bed_zone = lambda pl: pl.get("zone") or next((z for b in data["beds"] if b["bed"] == pl["bed"] for z in b["zones"]), None)
    others = [q for q in data["plantings"] if q["id"] != p["id"] and q["bed"] != p["bed"] and pace_key(q["crop"]) == pace_key(p["crop"])]
    partner = min(others, key=lambda q: abs((_d(q["planted"]) - _d(p["planted"])).days), default=None)

    def one(pl):
        planted = _d(pl["planted"])
        age = (today - planted).days
        day = lambda d: (_d(d) - planted).days
        left = pl["count"] - sum(x["count"] for x in pl.get("losses") or [])
        hs = sorted((h for h in data["harvests"] if h.get("planting") == pl["id"]), key=lambda h: h["date"])
        lb = sum(h["lb"] for h in hs)
        zone = bed_zone(pl)
        moist = {d: v for d, v in _daily(journal, None, zone).items() if d >= pl["planted"]} if zone else {}
        since = lambda rows: [r for r in rows if r["bed"] == pl["bed"] and r["date"] >= pl["planted"]]
        water = since(data["water"])
        auto_ml = sum(e.get("ml") or 0 for e in (journal or {}).get("events") or []
                      if e.get("type") == "watered" and zone and e.get("zone") == zone and _local_date(e["time"]) >= pl["planted"])
        checks = since(data["checks"])
        lo, hi = s["moistureLow"], s["moistureHigh"]
        return {"id": pl["id"], "crop": pl["crop"], "bed": pl["bed"], "zone": zone, "zoneName": (zone_names or {}).get(zone, f"Zone {zone}" if zone else ""),
                "planted": pl["planted"], "age": age, "stage": pl["stage"], "expected": expected_stage(pl, today, s),
                "expectedHarvest": expected_harvest(pl, s), "startedAs": pl.get("startedAs", "seed"),
                "history": [{"stage": x["stage"], "date": x["date"], "day": day(x["date"]), "note": x.get("note", "")} for x in pl.get("stages") or []],
                "count": pl["count"], "left": left, "losses": pl.get("losses") or [],
                "harvests": [{"date": h["date"], "day": day(h["date"]), "lb": h["lb"]} for h in hs],
                "lb": _round(lb, 3), "perPlant": _round(lb / left, 3) if left else None,
                "meals": _round(lb / (s["householdSize"] * s["mealLbPerPerson"]), 2),
                "firstHarvestDay": day(hs[0]["date"]) if hs else None,
                "moisture": [{"day": day(d), "value": _round(v, 1)} for d, v in sorted(moist.items())][-365:],
                "moistInRange": _round(_pct(sum(lo <= v <= hi for v in moist.values()), len(moist)), 1),
                "waterGal": _round(auto_ml / ML_PER_GAL + sum(w["gal"] for w in water), 2),
                "workHours": _round(sum(w["minutes"] for w in since(data["labor"])) / 60, 2),
                "pests": sum(1 for c in checks if c["pests"] or c["disease"])
                         + sum(1 for x in data["sightings"] if x["date"] >= pl["planted"] and x["kind"] in ("pest", "animal", "disease")
                               and (x.get("planting") == pl["id"] or (not x.get("planting") and x["zone"] == zone)))}

    me = one(p)
    first = p["planted"]
    weather = lambda key: [{"day": (_d(d) - _d(first)).days, "value": _round(v, 1)}
                           for d, v in sorted(_daily(journal, key).items()) if d >= first][-365:]
    return {"me": me, "partner": one(partner) if partner else None, "pace": pace_table(p["crop"], s),
            "paceCustom": bool(custom_pace(p["crop"], s)), "stages": [r["stage"] for r in pace_table(p["crop"], s)],
            "soilTemp": weather("soilTemp"), "airTemp": weather("airTemp"),
            "moistureLow": s["moistureLow"], "moistureHigh": s["moistureHigh"], "heatF": s["heatF"], "freezeF": s["freezeF"],
            "today": today.isoformat()}


def report_csv(v, what="both", changes=None):
    """The report Download report and email reports send: the metrics log and/or the changelog, as a spreadsheet."""
    import csv
    import io
    buf = io.StringIO()
    w = csv.writer(buf)
    M = v["metrics"]
    names = {b["bed"]: b["name"] for b in v["beds"]}
    if what in ("both", "metrics"):
        w.writerow([f"Metrics log, {M['period']['from']} to {M['period']['to']}"])
        w.writerow(["Group", "Measure", "Unit", names["auto"], names["manual"], "Before the garden", "Better", "Comes from", "Full description"])
        cat = dict(CATS)
        for r in M["rows"]:
            better = {"auto": names["auto"], "manual": names["manual"], "tie": "Even"}.get(r["winner"], "Same weather" if r["shared"] else "")
            w.writerow([cat[r["cat"]], r["name"], r["unit"], r["auto"], r["auto"] if r["shared"] else r["manual"], r["baseline"],
                        better, r["source"], r["label"]])
        for x in M["results"]:
            w.writerow([f"Results · {cat[x['cat']]}", x["name"], x["unit"], x["mine"], x["other"], "", x["vs"], "calculated",
                        f"Difference: {x['diff']}" if x["diff"] is not None else ""])
        w.writerow([])
    if what in ("both", "changes"):
        f, t = M["period"]["from"], M["period"]["to"]
        w.writerow([f"Changelog, {f} to {t}"])
        w.writerow(["Date", "Kind", "What", "Where"])
        for c in changes if changes is not None else v.get("changelog") or []:
            if f <= c["date"] <= t:
                w.writerow([c["date"], c["kindLabel"], c["text"], c["where"]])
    return buf.getvalue()


def view(pdir, journal, layout=None, settings=None, today=None, span=None, email_ready=False):
    """What the Planter page's Compare and Log tabs show: records, the scoreboard, the changelog, and what to pick from."""
    today = today or datetime.date.today()
    data = load(pdir)
    for p in data["plantings"]:
        p["expected"] = expected_stage(p, today, data["settings"])
        p["expectedHarvest"] = expected_harvest(p, data["settings"])
        p["left"] = p["count"] - sum(x["count"] for x in p.get("losses") or [])
        p["cropKnown"] = crop_info(p["crop"], data["settings"])["known"]
        p["stagesList"] = crop_stages(p["crop"])
        p["next"] = next((x for x in p["stagesList"] if p["stage"] in FLOW and FLOW.index(x) > FLOW.index(p["stage"])), None)
    names = {z["zone"]: z for z in (settings or {}).get("zones") or []}
    zones = [{"zone": z["zone"], "name": (names.get(z["zone"]) or {}).get("name") or f"Zone {z['zone']}",
              "watering": (names.get(z["zone"]) or {}).get("enabled", True), "setup": bed_of_zone(data["beds"], z["zone"])}
             for z in (layout or {}).get("zones") or []]
    zone_names = {z["zone"]: z["name"] for z in zones}
    for e in data["emails"]:
        e["next"] = email_next(e, today)
    return {**data, "metrics": metrics(data, journal, today, span), "zones": zones, "today": today.isoformat(),
            "changelog": changelog(data, journal, zone_names), "span": clean_span(span) or "settings", "emailReady": bool(email_ready),
            "crops": {k: {**v, "price": crop_info(k, data["settings"])["price"]} for k, v in CROPS.items()},
            "stages": STAGES, "flow": FLOW, "lossCauses": LOSS_CAUSES, "sightingKinds": SIGHTING_KINDS, "remedyWords": REMEDY_WORDS, "tasks": TASKS, "costKinds": COST_KINDS,
            "waterSources": WATER_SOURCES, "groups": GROUPS, "grantList": GRANTS}


def act(pdir, b):
    """One change from the Compare tab: {"action": ..., ...}."""
    a = (b or {}).get("action")
    if a == "add":
        return add(pdir, b.get("kind"), b.get("record"))
    if a == "update":
        return update(pdir, b.get("kind"), _txt(b.get("id"), 20), b.get("record"))
    if a == "delete":
        return delete(pdir, b.get("kind"), _txt(b.get("id"), 20))
    if a == "stage":
        return set_stage(pdir, _txt(b.get("id"), 20), b.get("stage"), b.get("date"), b.get("note"))
    if a == "zone-setup":
        return set_zone_setup(pdir, b.get("zone"), b.get("setup"))
    if a == "pace":
        return set_pace(pdir, b.get("crop"), b.get("days"))
    if a == "preset-save":
        return save_preset(pdir, b.get("preset"))
    if a == "preset-delete":
        return delete_preset(pdir, _txt(b.get("id"), 20))
    if a == "zone-preset":
        return set_zone_preset(pdir, b.get("zone"), b.get("name"))
    if a == "email-add":
        return add_email(pdir, b.get("email"))
    if a == "email-toggle":
        return toggle_email(pdir, _txt(b.get("id"), 20))
    if a == "email-delete":
        return delete_email(pdir, _txt(b.get("id"), 20))
    if a == "next-stage":
        return next_stage(pdir, _txt(b.get("id"), 20), b.get("date"))
    if a == "resolve":
        return resolve(pdir, b.get("find"), b.get("how"), b.get("remedy"), b.get("date"), b.get("ids"))
    if a == "loss":
        return add_loss(pdir, _txt(b.get("id"), 20), b.get("count"), b.get("cause"), b.get("date"))
    if a == "settings":
        return set_settings(pdir, b.get("settings"))
    if a == "beds":
        return set_beds(pdir, b.get("beds"))
    if a == "materials":
        return set_materials(pdir, b.get("materials"))
    if a == "grants":
        return set_grants(pdir, b.get("grants"))
    raise ValueError("Unknown action")
