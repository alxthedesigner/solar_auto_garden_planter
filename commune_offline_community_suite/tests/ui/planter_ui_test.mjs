// Browser tests for the Planter page: its Watering, Compare & impact and Log tabs, each plant's journey, and every
// pop-up. Every button, form field and number is clicked and typed in a real (headless) Chrome against the real
// Commune server, with its data in a throwaway folder. Needs Node 22+ and Google Chrome (or CHROME=/path/to/chrome).
//   node --test tests/ui/planter_ui_test.mjs         (from commune_offline_community_suite/)

import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, ev, waitFor, idle, load, sleep, openZones, openLog, saveModal, pageErrors, data } from "./harness.mjs";

useBrowser();

// ---------------------------------------------------------------- tabs
test("three tabs; arrow keys move between them and the last one is remembered", async () => {
  const shown = () => ev(`return ["water", "journey", "compare", "log"].filter(t => !T.q("#pl-" + t).hidden)`);
  assert.deepEqual(await shown(), ["water"]);
  await ev(`T.click('[data-pltab="compare"]')`);
  assert.deepEqual(await shown(), ["compare"]);
  assert.equal(await ev(`return T.q("#pl-tab-compare").getAttribute("aria-selected")`), "true");
  await ev(`T.q("#pl-tabs").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))`);
  assert.deepEqual(await shown(), ["log"]);
  await ev(`T.q("#pl-tabs").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))`);
  assert.deepEqual(await shown(), ["water"]);
  await ev(`T.click('[data-pltab="log"]')`);
  assert.equal(await ev(`return localStorage.getItem("commune.plTab")`), "log");
  await load();
  assert.deepEqual(await shown(), ["log"]);
  await ev(`T.click('[data-pltab="water"]')`);
});

// ---------------------------------------------------------------- Watering
test("zones and side panels start closed, and remember what you open until you sign in again", async () => {
  const z = n => ev(`return T.q('[data-zone-toggle="${n}"]').getAttribute("aria-expanded")`);
  assert.equal(await z(1), "false");
  assert.equal(await z(2), "false");
  assert.match(await ev(`return T.text('.pl-zbox[data-zone="1"] .pl-zsum')`), /% moisture · Auto planter · waters below 40% · nothing planted/);
  assert.equal(await ev(`return T.q("#pl-fold-log").hidden && T.q("#pl-fold-settings").hidden`), true);
  await ev(`T.click('[data-zone-toggle="2"]')`);
  assert.equal(await z(2), "true");
  assert.ok(await ev(`return T.text('.pl-zbox[data-zone="2"]').includes("Plants in this zone")`));
  await ev(`T.click('[data-fold="log"]')`);
  assert.equal(await ev(`return T.q("#pl-fold-log").hidden`), false);
  await load();                                   // the same visit: still open
  assert.equal(await z(2), "true");
  assert.equal(await z(1), "false");
  assert.equal(await ev(`return T.q("#pl-fold-log").hidden`), false);
  await ev(`sessionStorage.clear()`);             // signing in again: back to closed
  await load();
  assert.equal(await z(2), "false");
  assert.equal(await ev(`return T.q("#pl-fold-log").hidden`), true);
  await ev(`T.click('[data-fold="settings"]')`);
  assert.equal(await ev(`return T.q("#pl-fold-settings").hidden`), false);
  await ev(`T.click('[data-fold="settings"]')`);
  assert.equal(await ev(`return T.q("#pl-fold-settings").hidden`), true);
});

test("the pencil renames a zone and moves it between the auto planter and the normal garden", async () => {
  await openZones(1, 2);
  await ev(`T.click('[data-zone-edit="2"]')`);
  await waitFor(`T.q('.pl-zbox[data-zone="2"] .pl-zedit')`, "the edit box");
  await ev(`T.setZ(2, "name", "Back bed")`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 2).name === "Back bed"`, "the new name");
  assert.equal((await ev(`return T.zoneSettings(2)`)).name, "Back bed");
  assert.match(await ev(`return T.flash()`), /renamed/);
  await ev(`T.setZ(2, "setup", "manual")`);
  await waitFor(`cmp.zones.find(z => z.zone === 2).setup === "manual"`, "the new setup");
  assert.ok(await ev(`return T.text('.pl-zbox[data-zone="2"] .pl-ztitle').includes("Normal garden")`));
  assert.deepEqual((await ev(`return T.server()`)).beds.map(b => b.zones), [[1], [2]]);
  await ev(`T.click('.pl-zbox[data-zone="2"] .pl-zedit .btn.primary')`);   // Done
  assert.equal(await ev(`return !!T.q('.pl-zbox[data-zone="2"] .pl-zedit')`), false);
  await ev(`T.click('[data-zone-edit="1"]')`);
  await ev(`T.setZ(1, "name", "Front bed")`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).name === "Front bed"`);
  await ev(`T.setZ(1, "name", "")`);             // the edit box is still open
  await sleep(100);
  assert.match(await ev(`return T.notice()`), /Give the zone a name/);
});

test("a normal-garden zone that still waters gets a warning and a fix", async () => {
  await waitFor(`T.q('.pl-zbox[data-zone="2"] .pl-zwarn')`, "the warning");
  assert.match(await ev(`return T.text('.pl-zbox[data-zone="2"] .pl-zwarn')`), /still waters itself/);
  await ev(`T.click('[data-zone-fix="2"]')`);
  await waitFor(`!pl.settings.zones.find(z => z.zone === 2).enabled`, "watering off");
  assert.equal((await ev(`return T.zoneSettings(2)`)).enabled, false);
  await waitFor(`!T.q('.pl-zbox[data-zone="2"] .pl-zwarn')`);
});

test("a zone's watering saves as you change it", async () => {
  await ev(`T.setZ(1, "moistureBelow", 33)`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).moistureBelow === 33`);
  await ev(`T.setZ(1, "mode", "schedule")`);
  await waitFor(`T.q('.pl-zbox[data-zone="1"] [data-zf="everyDays"]')?.closest("label").hidden === false`, "every-days box");
  assert.equal(await ev(`return T.q('.pl-zbox[data-zone="1"] [data-zf="moistureBelow"]').closest("label").hidden`), true);
  await ev(`T.setZ(1, "everyDays", 2)`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).everyDays === 2`);
  await ev(`T.setZ(1, "mode", "moisture")`);
  await ev(`T.setZ(1, "ml", 700)`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).ml === 700`);
  await ev(`T.setZ(1, "maxMlPerDay", 2100)`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).maxMlPerDay === 2100`);
  const z = await ev(`return T.zoneSettings(1)`);
  assert.deepEqual([z.mode, z.moistureBelow, z.everyDays, z.ml, z.maxMlPerDay], ["moisture", 33, 2, 700, 2100]);
  await ev(`T.setZ(1, "enabled", false)`);       // an auto-planter zone that won't water: warning, and the fix turns it back on
  await waitFor(`T.q('.pl-zbox[data-zone="1"] .pl-zwarn')`);
  assert.equal(await ev(`return !!T.q('.pl-zbox[data-zone="1"] [data-zf="ml"]')`), false);
  await ev(`T.click('[data-zone-fix="1"]')`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).enabled`);
});

test("watering times: tap hours on and off, or pick a shortcut", async () => {
  await ev(`plSetOpen({ settings: true }); render();`);
  const hours = () => ev(`return pl.settings.wateringHours`);
  assert.deepEqual(await hours(), [7, 19]);
  await ev(`T.click('[data-hour="12"]')`);
  await waitFor(`pl.settings.wateringHours.includes(12)`);
  assert.equal(await ev(`return T.q('[data-hour="12"]').getAttribute("aria-pressed")`), "true");
  assert.match(await ev(`return T.text("#pl-hours-text")`), /7 am, 12 pm, 7 pm \(3 times a day\)/);
  await ev(`T.click('[data-hour="12"]')`);
  await waitFor(`!pl.settings.wateringHours.includes(12)`);
  await ev(`T.btn("Every 4 hours", "#pl-settings")`);
  await waitFor(`pl.settings.wateringHours.length === 6`);
  assert.deepEqual((await ev(`return T.planter()`)).settings.wateringHours, [2, 6, 10, 14, 18, 22]);
  await ev(`T.btn("Every hour, 6 am–8 pm", "#pl-settings")`);
  await waitFor(`pl.settings.wateringHours.length === 15`);
  await ev(`T.btn("Morning & evening", "#pl-settings")`);
  await waitFor(`pl.settings.wateringHours.length === 2`);
  await ev(`T.click('[data-hour="7"]')`);
  await waitFor(`pl.settings.wateringHours.length === 1`);
  await ev(`T.click('[data-hour="19"]')`);        // the last hour can't be taken away
  await sleep(150);
  assert.match(await ev(`return T.notice()`), /Keep at least one watering time/);
  assert.deepEqual(await hours(), [19]);
  await ev(`T.click('[data-hour="7"]')`);
  await waitFor(`pl.settings.wateringHours.length === 2`);
});

test("the other planter settings save when changed", async () => {
  await ev(`T.setS("minBattery", 30)`);
  await waitFor(`pl.settings.minBattery === 30`);
  await ev(`T.setS("warnAtWaterings", 2)`);
  await waitFor(`pl.settings.warnAtWaterings === 2`);
  assert.equal(await ev(`return T.q('#pl-settings [name="wakeMinutes"]').value`), "60");   // a reading every hour
  await ev(`T.setS("wakeMinutes", 30)`);
  await waitFor(`pl.settings.wakeMinutes === 30`);
  await ev(`T.setS("reportEveryWakes", 4)`);
  await waitFor(`pl.settings.reportEveryWakes === 4`);
  await ev(`T.setS("t1-name", "Rain barrel")`);
  await waitFor(`pl.settings.tanks[0].name === "Rain barrel"`);
  const s = (await ev(`return T.planter()`)).settings;
  assert.deepEqual([s.minBattery, s.warnAtWaterings, s.wakeMinutes, s.reportEveryWakes, s.tanks[0].name], [30, 2, 30, 4, "Rain barrel"]);
});

test("status boxes and the moisture and temperature chart", async () => {
  const t = await ev(`return T.text("#pl-now")`);
  assert.match(t, /Outside air/);
  assert.match(t, /Soil/);
  assert.match(t, /°F/);
  assert.match(t, /Battery/);
  assert.equal(await ev(`return T.qa("#pl-now .pl-tile").some(x => /soil moisture/i.test(x.textContent))`), false); // moisture lives in the zones now
  assert.deepEqual(await ev(`return T.qa("#pl-lines [data-line]").map(b => b.textContent.trim())`),
    ["Front bed moisture (zone 1)", "Back bed moisture (zone 2)", "Soil temperature", "Outside air temperature"]);
  const op = k => ev(`return T.q('#pl-chart polyline[data-series="${k}"]').getAttribute("opacity")`);
  assert.equal(await op("soil"), "0.12");
  await ev(`T.click('[data-line="soil"]')`);
  assert.equal(await ev(`return T.q('[data-line="soil"]').getAttribute("aria-pressed")`), "true");
  assert.equal(await op("soil"), "1");
  await ev(`T.click('[data-line="soil"]')`);
  assert.equal(await op("soil"), "0.12");
  await ev(`T.click('[data-line="z1"]'); T.click('[data-line="z2"]')`);  // nothing picked: every line shows
  assert.equal(await op("soil"), "1");
  await ev(`T.click('[data-pl="range"][data-v="30"]')`);
  assert.equal(await ev(`return T.q('[data-pl="range"][data-v="30"]').getAttribute("aria-pressed")`), "true");
  assert.equal(await ev(`return localStorage.getItem("commune.plRange")`), "30");
});

test("Add a crop: the crop's preset sets the zone's watering; new crops can be added", async () => {
  await openZones(1, 2);
  await ev(`T.click('.pl-zbox[data-zone="1"] [data-log="planting"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.mtitle()`), "Add a crop to zone 1 · Front bed");
  assert.equal(await ev(`return T.q("#pl-preset-note").textContent`), "Zone 1 uses its own watering settings");
  await ev(`T.fill({ crop: "Kale", count: 4 })`);
  assert.equal(await ev(`return T.q("#pl-mform").elements.usePreset.checked`), true);
  await saveModal();
  await waitFor(`T.plant("Kale", 1)`, "the kale planting");
  assert.match(await ev(`return T.flash()`), /Kale added to zone 1, watering set from the Kale preset/);
  await waitFor(`cmp.zonePresets["1"] === "Kale"`);
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).ml === 500`, "the preset's watering");
  const z = await ev(`return T.zoneSettings(1)`);
  assert.deepEqual([z.moistureBelow, z.ml, z.maxMlPerDay], [40, 500, 1500]);
  assert.ok(await ev(`return T.text('.pl-zbox[data-zone="1"] .pl-ztools').includes("Preset: Kale")`));
  assert.ok(await ev(`return T.text('.pl-zbox[data-zone="1"] .pl-plant').includes("Kale · 4 plants")`));
  // a crop that isn't in the list
  await ev(`T.click('.pl-zbox[data-zone="1"] [data-log="planting"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.q('[data-field="newCrop"]').hidden`), true);
  await ev(`T.fill({ crop: "+ New crop…", count: 2, usePreset: false })`);
  assert.equal(await ev(`return T.q('[data-field="newCrop"]').hidden`), false);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.equal(await ev(`return T.merr()`), "Can't save yet: fix the field marked in red.");
  assert.equal(await ev(`return T.ferr("newCrop")`), "Type the new crop's name, like Okra.");
  await ev(`T.fill({ newCrop: "Okra" })`);
  await saveModal();
  await waitFor(`T.plant("Okra", 1)`);
  assert.equal(await ev(`return cmp.zonePresets["1"]`), "Kale");   // left alone: the box was unticked
  // the normal garden's kale, to compare with
  await ev(`T.click('.pl-zbox[data-zone="2"] [data-log="planting"]')`);
  await waitFor(`T.modal()`);
  await ev(`T.fill({ crop: "Kale", count: 4, usePreset: false })`);
  await saveModal();
  await waitFor(`T.plant("Kale", 2)`);
  assert.equal(await ev(`return T.plant("Kale", 2).bed`), "manual");
  await ev(`T.click('.pl-zbox[data-zone="1"] [data-log="planting"]')`);
  await waitFor(`T.modal()`);
  assert.ok(await ev(`return [...T.q("#pl-mform").elements.crop.options].some(o => o.value === "Okra")`));  // now in the list
  await ev(`T.click("[data-mclose]")`);
});

test("presets: use one, edit one, add and delete your own", async () => {
  await openLog("planting", `zone: "1"`);
  await ev(`T.click("[data-presets]")`);
  assert.equal(await ev(`return T.q("#pl-presets").hidden`), false);
  assert.equal(await ev(`return T.q("[data-presets]").textContent`), "Close presets");
  assert.equal(await ev(`return !!T.q('[data-pdel="kale"]')`), false);     // built-in ones can't be deleted
  await ev(`T.click('[data-puse="basil"]')`);
  await waitFor(`cmp.zonePresets["1"] === "Basil"`);
  assert.match(await ev(`return T.flash()`), /Zone 1 now waters like Basil/);
  assert.equal(await ev(`return T.q("#pl-preset-note").textContent`), "Zone 1 waters like: Basil");
  await waitFor(`pl.settings.zones.find(z => z.zone === 1).ml === 300`);
  await ev(`T.click("[data-presets]")`);
  await ev(`T.click('[data-pedit="kale"]')`);
  await ev(`const b = T.q('[data-preset="kale"]'); b.querySelector('[name="pbelow"]').value = 42;`);
  await ev(`T.click('[data-psave="kale"]')`);
  await waitFor(`cmp.presets.find(p => p.id === "kale").moistureBelow === 42`);
  assert.ok(await ev(`return T.text('[data-preset="kale"]').includes("Edited")`));
  await ev(`const b = T.q('[data-preset="new"]'); b.querySelector('[name="pname"]').value = "Sorrel"; b.querySelector('[name="pml"]').value = 450;`);
  await ev(`T.click('[data-psave="new"]')`);
  await waitFor(`cmp.presets.some(p => p.name === "Sorrel")`);
  const own = await ev(`return cmp.presets.find(p => p.name === "Sorrel")`);
  assert.deepEqual([own.builtin, own.ml, own.moistureBelow], [false, 450, 40]);
  assert.ok(await ev(`return T.text('[data-preset="${own.id}"]').includes("Yours")`));
  await ev(`T.click('[data-pdel="${own.id}"]')`);
  await waitFor(`!cmp.presets.some(p => p.name === "Sorrel")`);
  await ev(`T.click('[data-psave="new"]')`);                // no name
  assert.equal(await ev(`return T.text('[data-preset="new"] .field-msg')`), "Name the plant, like Okra.");
  assert.equal(await ev(`return T.q('[data-preset="new"] [name="pname"]').getAttribute("aria-invalid")`), "true");
  await ev(`T.click("[data-mclose]")`);
  assert.equal(await ev(`return T.modal()`), false);
  // changing that zone's watering by hand: it no longer follows the preset
  await ev(`T.setZ(1, "ml", 320)`);
  await waitFor(`!cmp.zonePresets["1"]`, "the preset label to go");
});

test("a plant's box: Harvest, Record a loss and Remove", async () => {
  const kale = await ev(`return T.plant("Kale", 1).id`);
  assert.deepEqual(await ev(`return T.qa('[data-planting="${kale}"] .row-actions button').map(b => b.textContent.trim())`), ["Harvest", "Record a loss", "Plant journey"]);
  assert.ok(await ev(`return T.q('[data-planting="${kale}"] [data-journey]').classList.contains("primary")`));
  await ev(`T.click('[data-planting="${kale}"] [data-log="harvest"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.mtitle()`), "Harvest · Kale, zone 1");
  await ev(`T.fill({ lb: 1.5 })`);
  await saveModal();
  await waitFor(`cmp.harvests.some(h => h.planting === "${kale}" && h.lb === 1.5)`);
  await ev(`T.click('[data-planting="${kale}"] [data-log="loss"]')`);
  await waitFor(`T.modal()`);
  await ev(`T.fill({ count: 9, cause: "pests" })`);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.match(await ev(`return T.merr()`), /Only 4 of this planting are left/);
  await ev(`T.fill({ count: 1 })`);
  await saveModal();
  await waitFor(`T.plant("Kale", 1).left === 3`);
  assert.ok(await ev(`return T.text('[data-planting="${kale}"]').includes("Kale · 3 plants")`));
  const okra = await ev(`return T.plant("Okra", 1).id`);
  await ev(`window.__confirm = false; T.click('[data-planting="${okra}"] [data-act="remove-planting"]')`);
  await sleep(150);
  assert.ok(await ev(`return !!T.plant("Okra", 1)`));        // "Cancel" keeps it
  await ev(`window.__confirm = true; T.click('[data-planting="${okra}"] [data-act="remove-planting"]')`);
  await waitFor(`!T.plant("Okra", 1)`);
});

// ---------------------------------------------------------------- a plant's journey
test("plant journey: set stages from the icons, with questions first", async () => {
  const kale = await ev(`return T.plant("Kale", 1).id`);
  await ev(`T.click('[data-planting="${kale}"] [data-journey]')`);
  await waitFor(`!T.q("#pl-journey").hidden && jData && T.q(".pl-stgs")`, "the journey");
  assert.equal(await ev(`return T.q("#pl-tab-water").getAttribute("aria-selected")`), "true");
  assert.match(await ev(`return T.text(".pl-jhead")`), /Kale · 3 plants.*Zone 1 · Front bed · Auto planter/);
  assert.match(await ev(`return T.text(".pl-jcmp")`), /Kale · zone 2 · Back bed \(Normal garden\)/);
  assert.deepEqual(await ev(`return T.qa(".pl-stg b").map(b => b.textContent)`), ["Seed", "Sprout", "Seedling", "Sapling", "Adult", "Harvesting"]);
  assert.ok(await ev(`return T.q('.pl-stg[data-stage="seed"]').classList.contains("now")`));
  await ev(`T.click('.pl-stg[data-stage="sprout"]')`);
  await waitFor(`T.modal()`);
  assert.match(await ev(`return T.mtext()`), /Mark it as sprout. Right now it's seed/);
  await ev(`T.fill({ note: "first leaves" })`);
  await saveModal();
  await waitFor(`jData.me.stage === "sprout"`);
  assert.ok(await ev(`return T.q('.pl-stg[data-stage="sprout"]').classList.contains("now")`));
  assert.ok(await ev(`return T.q('.pl-stg[data-stage="seed"]').classList.contains("done")`));
  await ev(`T.click('.pl-stg[data-stage="harvesting"]')`);   // the last stage asks how much was picked
  await waitFor(`T.modal()`);
  assert.ok(await ev(`return !!T.q("#pl-mform").elements.lb`));
  await ev(`T.fill({ lb: 0.5 })`);
  await saveModal();
  await waitFor(`jData.me.stage === "harvesting" && jData.me.lb === 2`);
  assert.ok(await ev(`return T.q('.pl-stg[data-stage="adult"]').classList.contains("done")`));   // passed, with no date
  assert.equal(await ev(`return T.q('.pl-stg[data-stage="adult"] span:nth-of-type(2)').textContent`), "");
  await ev(`T.click('.pl-stg[data-stage="seedling"]')`);     // moving back warns first
  await waitFor(`T.modal()`);
  assert.match(await ev(`return T.mtext()`), /moves it back from harvesting to seedling. The dates for the later stages will be cleared/);
  await saveModal();
  await waitFor(`jData.me.stage === "seedling"`);
  assert.deepEqual(await ev(`return jData.me.history.map(h => h.stage)`), ["seed", "sprout", "seedling"]);
  assert.match(await ev(`return T.text("[data-jnote]")`), /Behind|On track|Ahead/);
});

test("plant journey: three graphs, and 'What this means' follows the one shown", async () => {
  const imps = () => ev(`return T.qa(".pl-imps li b").map(b => b.textContent)`);
  assert.match(await ev(`return T.text("#pl-journey .pl-main h3")`), /Growth vs. the usual pace/);
  assert.ok(await ev(`return !!T.q('[data-jline="usual"]') && !!T.q('[data-jline="me"]') && !!T.q('[data-jline="partner"]')`));
  assert.deepEqual(await imps(), ["Against the usual pace", "Survival"]);   // the normal garden's kale has no stage to compare yet
  assert.match(await ev(`return T.text(".pl-imps")`), /3 of 4 alive here; 4 of 4 in zone 2/);
  await ev(`T.click('[data-jview="moisture"]')`);
  assert.match(await ev(`return T.text("#pl-journey .pl-main h3")`), /Moisture and temperature since planting/);
  const moist = await imps();
  assert.ok(moist.includes("Water") && moist.includes("Temperature"), moist.join());
  assert.equal(await ev(`return T.q('[data-jsel="soil"]').getAttribute("aria-pressed")`), "false");
  await ev(`T.click('[data-jsel="soil"]')`);
  assert.equal(await ev(`return T.q('[data-jsel="soil"]').getAttribute("aria-pressed")`), "true");
  await ev(`T.click('[data-jview="harvest"]')`);
  assert.ok(await ev(`return !!T.q('[data-jline="me"]')`));
  assert.deepEqual((await imps()).slice(0, 2), ["Food grown", "Work"]);
  assert.match(await ev(`return T.text(".pl-imps")`), /2 lb here/);
  assert.match(await ev(`return T.text(".pl-diary")`), /Kale · 1.5 lb/);
  const diary = await ev(`return T.qa(".pl-diary li").length`);
  assert.ok(diary > 0 && diary <= 10, `diary shows ${diary}`);   // ten at most, then Show more
});

test("plant journey: the ? explains the usual pace and lets you change it", async () => {
  await ev(`T.click('[data-jview="growth"]')`);
  await ev(`T.click(".pl-q")`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.mtitle()`), "What is the usual pace? (kale)");
  assert.match(await ev(`return T.mtext()`), /dashed "usual pace" line shows how many days after planting/);
  assert.equal(await ev(`return !!T.q("[data-pace-reset]")`), false);
  await ev(`T.fill({ sprout: 3, harvesting: 50 })`);
  await saveModal();
  await waitFor(`jData.paceCustom && jData.pace.find(r => r.stage === "sprout").day === 3`);
  assert.equal(await ev(`return jData.pace.find(r => r.stage === "harvesting").day`), 50);
  assert.ok((await ev(`return T.server()`)).settings.pace.kale);
  await ev(`T.click(".pl-q")`);
  await waitFor(`T.modal() && T.q("[data-pace-reset]")`);
  assert.match(await ev(`return T.mtext()`), /built-in: day 7/);
  await ev(`T.click("[data-pace-reset]")`);
  await waitFor(`!T.modal() && !jData.paceCustom`);
  await ev(`T.click("[data-jback]")`);
  assert.equal(await ev(`return T.q("#pl-water").hidden`), false);
});

// ---------------------------------------------------------------- Log something (every kind)
test("Log something: every kind saves from its pop-up, without leaving the page", async () => {
  await ev(`T.click('[data-pltab="compare"]')`);
  assert.deepEqual(await ev(`return T.qa('#pl-compare [data-logbtns] button').map(b => b.textContent)`),
    ["Pest or visitor", "Harvest", "Plant loss", "Growth", "Watering", "Work", "Soil & water check", "Cost", "Family check-in"]);
  const before = await ev(`return T.server()`);
  const logIt = async (label, values) => {
    await ev(`T.btn("${label}", "#pl-compare [data-logbtns]")`);
    await waitFor(`T.modal()`);
    assert.equal(await ev(`return T.q("#pl-compare").hidden`), false);   // still on the same page
    await ev(`T.fill(${JSON.stringify(values)})`);
    await saveModal();
    assert.equal(await ev(`return T.merr()`), "");
  };
  const k2 = await ev(`return T.plant("Kale", 2).id`);
  await logIt("Harvest", { planting: "", crop: "Lettuce", bed: "manual", lb: 2 });
  await logIt("Plant loss", { id: k2, count: 1, cause: "heat" });
  await logIt("Growth", { id: k2, stage: "sprout" });
  await logIt("Watering", { bed: "manual", gal: 3, source: "city" });
  await logIt("Work", { bed: "manual", minutes: 25, task: "weeding" });
  await logIt("Soil & water check", { bed: "manual", ph: 6.8, waterChecked: true, algae: true });
  await logIt("Cost", { bed: "auto", item: "Planter kit", amount: 150, kind: "hardware", lifespanYears: 5 });
  await logIt("Family check-in", { label: "F1", month: "2026-04", group: "baseline", skippedMeals: 5, storeTrips: 8 });
  await logIt("Family check-in", { label: "F1", month: "2026-06", group: "auto", skippedMeals: 2, storeTrips: 6 });
  await logIt("Family check-in", { label: "F2", month: "2026-06", group: "manual", skippedMeals: 4, storeTrips: 7 });
  const after = await ev(`return T.server()`);
  assert.equal(after.harvests.length, before.harvests.length + 1);
  assert.equal(after.harvests.find(h => h.crop === "Lettuce").bed, "manual");
  assert.equal(after.plantings.find(p => p.id === k2).losses[0].cause, "heat");
  assert.equal(after.plantings.find(p => p.id === k2).stage, "sprout");
  assert.equal(after.water[0].gal, 3);
  assert.equal(after.labor[0].task, "weeding");
  assert.deepEqual([after.checks[0].ph, after.checks[0].algae], [6.8, true]);
  assert.equal(after.costs[0].item, "Planter kit");
  assert.equal(after.households.length, 3);
  // a form with a missing answer keeps the pop-up open and says what's needed
  await ev(`T.btn("Watering", "#pl-compare [data-logbtns]")`);
  await waitFor(`T.modal()`);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.equal(await ev(`return T.ferr("gal")`), "Type how many gallons, like 2.5.");
  await ev(`T.click("[data-mclose]")`);
});

// ---------------------------------------------------------------- Compare & impact
test("Compare: only Year to date and All time; groups A to Z; the planter's column and Better", async () => {
  assert.deepEqual(await ev(`return T.qa("#cmp-span button").map(b => b.textContent)`), ["Year to date", "All time"]);
  assert.equal(await ev(`return cmp.metrics.period.from.slice(5)`), "01-01");
  await ev(`T.click('[data-cspan="all"]')`);
  await waitFor(`cmp.span === "all"`);
  assert.equal(await ev(`return localStorage.getItem("commune.cmpSpan")`), "all");
  await ev(`T.click('[data-cspan="ytd"]')`);
  await waitFor(`cmp.span !== "all"`);
  assert.deepEqual(await ev(`return T.qa("#cmp-cats button").map(b => b.textContent)`), ["Conditions", "Cost", "Harvest", "Household", "Resources"]);
  await ev(`T.click('[data-ccat="household"]')`);
  const row = await ev(`return T.rowCells("#cmp-impact", "skippedMeals")`);
  assert.deepEqual(row.slice(0, 4), ["Skipped meals a month", "2 meals", "4 meals", "Auto"]);
  assert.equal(row[4], "Your log");
  await ev(`T.click('[data-ccat="harvest"]')`);
  assert.equal((await ev(`return T.rowCells("#cmp-impact", "survival")`))[0], "Plants that lived");
  await ev(`T.click('[data-ccat="conditions"]')`);
  assert.equal((await ev(`return T.rowCells("#cmp-impact", "heatDays")`))[3], "Same weather");
  const n = await ev(`return cmp.metrics.rows.filter(r => r.cat === "conditions").length`);
  assert.ok(n > 10, `only ${n} rows`);
  assert.equal(await ev(`return T.qa("#cmp-impact tbody tr").length`), 10);
  assert.equal(await ev(`return T.q('#cmp-impact [data-more="impact"]').textContent`), `Show more (${n - 10})`);
  await ev(`T.click('#cmp-impact [data-more="impact"]')`);
  assert.equal(await ev(`return T.qa("#cmp-impact tbody tr").length`), n);
  assert.equal(await ev(`return T.q('#cmp-impact [data-more="impact"]').textContent`), "Show less");
  await ev(`T.click('[data-ccat="cost"]'); T.click('[data-ccat="conditions"]')`);
  assert.equal(await ev(`return T.qa("#cmp-impact tbody tr").length`), 10);
  assert.ok(await ev(`return T.q("#cmp-impact table").classList.contains("pl-stripe")`));  // every other column shaded
  assert.equal(await ev(`return !!T.q("#cmp-results") && T.q(".cmp-green") !== null`), true);
});

test("Results: groups fold (first open), and remember it this visit", async () => {
  const open = () => ev(`return T.qa("[data-rtoggle]").map(b => b.getAttribute("aria-expanded"))`);
  assert.deepEqual(await open(), ["true", "false", "false", "false", "false"]);
  await ev(`T.click('[data-rtoggle="household"]')`);
  assert.deepEqual(await open(), ["true", "false", "false", "true", "false"]);
  assert.match(await ev(`return T.text('[data-rgroup="household"]')`), /−3.*skipped meals a month: 2 meals vs 5 meals before the garden/);
  await ev(`T.click('[data-rtoggle="conditions"]')`);
  await load();
  await ev(`T.click('[data-pltab="compare"]')`);
  assert.deepEqual(await open(), ["false", "false", "false", "true", "false"]);
});

test("Comparison settings: bed sizes and water, and prices and numbers (no food-safe parts or grants)", async () => {
  assert.deepEqual(await ev(`return T.qa(".pl-setbtns button").map(b => b.textContent)`), ["Beds", "Prices and numbers"]);
  await ev(`T.click('[data-open="beds"]')`);
  await waitFor(`T.modal()`);
  await ev(`T.fill({ "auto-areaSqFt": 20, "manual-waterSource": "well" })`);
  await saveModal();
  const s1 = await ev(`return T.server()`);
  assert.deepEqual([s1.beds[0].areaSqFt, s1.beds[1].waterSource, s1.beds[1].zones], [20, "well", [2]]);  // zones stay where they were
  await ev(`T.click('[data-open="numbers"]')`);
  await waitFor(`T.modal()`);
  await ev(`T.fill({ laborRate: 20, soilTempHigh: 80, "price:kale": 4 })`);
  await saveModal();
  const s2 = (await ev(`return T.server()`)).settings;
  assert.deepEqual([s2.laborRate, s2.soilTempHigh, s2.prices.kale], [20, 80, 4]);
  const ids = await ev(`return cmp.metrics.rows.map(r => r.id)`);
  assert.ok(!ids.includes("foodSafe") && !ids.includes("grantsFit"));
});

// ---------------------------------------------------------------- Log
test("Log: metrics log time spans, picked dates, groups, ten rows then Show more", async () => {
  await ev(`T.click('[data-pltab="log"]')`);
  await waitFor(`logV && !logLoading && T.q("#log-table table")`);
  assert.deepEqual(await ev(`return T.qa("#log-span button").map(b => b.textContent)`), ["This week", "This month", "Season", "Year to date", "All time", "Pick dates"]);
  for (const k of ["week", "season", "ytd", "all", "month"]) {
    await ev(`T.click('[data-lspan="${k}"]')`);
    await waitFor(`!logStale && !logLoading && logV.span ${k === "all" ? '=== "all"' : '!== "all"'}`, `span ${k}`);
  }
  assert.match(await ev(`return T.text("#log-period")`), /-01 to .*This is what Download report saves/);
  await ev(`T.click('[data-lspan="pick"]')`);
  assert.equal(await ev(`return T.q("#log-dates").hidden`), false);
  await ev(`const f = T.q("#log-dates"); f.elements.from.value = "2026-04-01"; f.elements.to.value = "2026-04-30"; f.requestSubmit();`);
  await waitFor(`!logLoading && logV.metrics.period.from === "2026-04-01" && logV.metrics.period.to === "2026-04-30"`);
  await ev(`T.click('[data-lspan="all"]')`);
  await waitFor(`!logLoading && logV.span === "all"`);
  assert.deepEqual(await ev(`return T.qa("#log-cats button").map(b => b.textContent)`), ["All", "Conditions", "Cost", "Harvest", "Household", "Resources", "Results"]);
  const total = await ev(`return logV.metrics.rows.length + logV.metrics.results.length`);
  assert.equal(await ev(`return T.qa("#log-table tbody tr").length`), 10);
  assert.equal(await ev(`return T.text("#log-count")`), `${total} measures`);
  await ev(`T.click('#log-table [data-more="metrics"]')`);
  assert.equal(await ev(`return T.qa("#log-table tbody tr").length`), total);
  await ev(`T.click('#log-table [data-more="metrics"]')`);
  assert.equal(await ev(`return T.qa("#log-table tbody tr").length`), 10);
  await ev(`T.click('[data-lcat="household"]')`);
  const hh = await ev(`return T.qa("#log-table tbody tr").map(tr => tr.children[1].textContent)`);
  assert.ok(hh.includes("Skipped meals a month") && hh.length < total);
  assert.deepEqual((await ev(`return T.rowCells("#log-table", "skippedMeals")`)).slice(2, 5), ["2 meals", "4 meals", "5 meals"]);  // with Before the garden
  await ev(`T.click('[data-lcat="results"]')`);
  assert.ok(await ev(`return T.qa("#log-table tbody tr").every(tr => tr.children[0].textContent.startsWith("Results"))`));
  await ev(`T.click('[data-lcat="all"]')`);
});

test("Log: the changelog shows ten, then more; entries can be edited and deleted", async () => {
  await ev(`T.click('[data-lview="changes"]')`);
  assert.equal(await ev(`return T.q("#log-changes").hidden`), false);
  const n = await ev(`return cmp.changelog.length`);
  assert.ok(n > 10, `only ${n} entries`);
  assert.equal(await ev(`return T.qa("#log-list li").length`), 10);
  await ev(`T.click('[data-more="changes"]')`);
  assert.equal(await ev(`return T.qa("#log-list li").length`), n);
  assert.equal(await ev(`return T.q('[data-more="changes"]').textContent`), "Show less");
  assert.ok(await ev(`return T.qa("#log-list li").some(li => li.textContent.includes("Planter") && !li.querySelector("[data-cedit]"))`));  // planter events can't be edited
  const water = await ev(`return cmp.water[0].id`);
  await ev(`T.click('[data-cedit="water"][data-id="${water}"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.q("#pl-mform").elements.gal.value`), "3");
  await ev(`T.fill({ gal: 4 })`);
  await saveModal();
  await waitFor(`cmp.water[0].gal === 4`);
  const cost = await ev(`return cmp.costs[0].id`);
  await ev(`T.click('[data-cdel="cost"][data-id="${cost}"]')`);
  await waitFor(`cmp.costs.length === 0`);
  await ev(`T.click('[data-more="changes"]')`);
  assert.equal(await ev(`return T.qa("#log-list li").length`), 10);
  await ev(`T.click('[data-lview="metrics"]')`);
});

test("Download report: this computer, or the planter's SD card once it's plugged in", async () => {
  await ev(`T.click('[data-open="download"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.q('input[name="where"][value="phone"]').disabled`), true);
  assert.equal(await ev(`return T.q('input[name="where"][value="sd"]').disabled`), true);
  await ev(`T.fill({ what: "metrics" })`);
  await saveModal();
  await waitFor(`window.__downloads.length === 1`);
  const dl = await ev(`const d = window.__downloads[0]; return { name: d.name, text: await (await fetch(d.href)).text() }`);
  assert.match(dl.name, /^planter-metrics-all-time\.csv$/);
  assert.match(dl.text, /^"Metrics log, /);
  assert.doesNotMatch(dl.text, /Changelog,/);
  assert.match(await ev(`return T.flash()`), /Downloaded metrics log/);
  fs.mkdirSync(path.join(data, "sdcard"));         // plug in the card
  await ev(`T.click('[data-open="download"]')`);
  await waitFor(`T.modal() && T.q("[data-check-card]")`);
  await ev(`T.click("[data-check-card]")`);
  await waitFor(`T.modal() && T.q('input[name="where"][value="sd"]') && !T.q('input[name="where"][value="sd"]').disabled`, "the card to show");
  await ev(`T.fill({ where: "sd", what: "both" })`);
  await saveModal();
  const dir = path.join(data, "sdcard", "CommuneReports");
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 1);
  const text = fs.readFileSync(path.join(dir, files[0]), "utf8");
  assert.match(text, /^"Metrics log, /);
  assert.match(text, /"Changelog, /);
  assert.match(await ev(`return T.flash()`), /Saved to the SD card: CommuneReports/);
});

test("Email reports: checked address, picked dates, pause and delete", async () => {
  assert.match(await ev(`return T.text("#log-emails")`), /no email server set up yet/);
  await ev(`T.click('[data-open="email"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.q("#pl-mform").elements.freq.value`), "month");
  await ev(`T.fill({ addr: "nope" })`);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.equal(await ev(`return T.ferr("addr")`), "That isn't a full email address. Type one like name@example.org.");
  await ev(`T.fill({ freq: "range" })`);
  assert.equal(await ev(`return T.q('[data-field="from"]').hidden`), false);
  assert.match(await ev(`return T.text("#pl-covers")`), /dates you pick/);
  await ev(`T.fill({ addr: "garden@example.org" })`);
  await ev(`T.save()`);
  await waitFor(`T.ferr("from") === "Pick the first day the email should cover." && T.ferr("to") === "Pick the last day the email should cover."`);
  await ev(`T.fill({ from: "2026-06-01", to: "2026-06-30", what: "changes" })`);
  await saveModal();
  await waitFor(`cmp.emails.length === 1`);
  assert.match(await ev(`return T.text("#log-emails")`), /Changelog · 2026-06-01 to 2026-06-30.*To garden@example.org/);
  await ev(`T.click('[data-open="email"]')`);
  await waitFor(`T.modal()`);
  await ev(`T.fill({ addr: "team@example.org", what: "both" })`);
  await saveModal();
  await waitFor(`cmp.emails.length === 2`);
  assert.match(await ev(`return T.text("#log-emails")`), /Metrics log and changelog · Every month.*Next: /);
  const id = await ev(`return cmp.emails[1].id`);
  await ev(`T.click('[data-etoggle="${id}"]')`);
  await waitFor(`!cmp.emails[1].on`);
  assert.match(await ev(`return T.text('[data-email="${id}"]')`), /Paused/);
  await ev(`T.click('[data-etoggle="${id}"]')`);
  await waitFor(`cmp.emails[1].on`);
  await ev(`T.click('[data-edel="${id}"]')`);
  await waitFor(`cmp.emails.length === 1`);
});

test("Connections: SD card first; the one you pick opens and is remembered", async () => {
  const picked = () => ev(`return T.qa('#pl-connections input[name="plconn"]').find(r => r.checked).value`);
  assert.equal(await picked(), "sd");
  assert.equal(await ev(`return T.q('[data-conn="wifi"] .pl-conn-body').hidden`), true);
  assert.match(await ev(`return T.text("#pl-cards")`), /PLANTER-SD/);
  assert.match(await ev(`return T.text("#pl-conn")`), /^Offline · SD card/);
  await ev(`const r = T.q('input[name="plconn"][value="wifi"]'); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true }));`);
  assert.equal(await ev(`return T.q('[data-conn="wifi"] .pl-conn-body').hidden`), false);
  assert.equal(await ev(`return T.q('[data-conn="sd"] .pl-conn-body').hidden`), true);
  assert.match(await ev(`return T.text("#pl-conn")`), /^Wi-Fi bridge/);
  await load();
  assert.equal(await picked(), "wifi");
  await ev(`const r = T.q('input[name="plconn"][value="phone"]'); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true }));`);
  assert.match(await ev(`return T.text("#pl-conn")`), /^Offline · phone page/);
  await ev(`const r = T.q('input[name="plconn"][value="sd"]'); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true }));`);
});

// ---------------------------------------------------------------- Garden identification -> planter zones
test("Garden identification: garden kinds first, add a pest to a zone, and it counts in the zone, Compare and Log", async () => {
  await ev(`await fetch("/api/field/sample", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); localStorage.setItem("commune.fieldCat", '"all"'); localStorage.setItem("commune.fieldTab", '"identified"'); await refresh(); location.hash = "#field";`);
  await waitFor(`!T.q("#step-field").hidden && T.qa("#field-list .find").length > 0 && !!cmp`, "the Garden identification page");
  assert.equal(await ev(`return T.text("#step-field h2")`), "Garden identification");
  assert.equal(await ev(`return T.text("#field-btn .btn-label")`), "Garden ID");
  // the filters: garden kinds first, each with its count on this tab; other scans last
  const chips = await ev(`return T.qa("#field-cats .chip").map(c => c.firstChild.textContent.trim())`);
  assert.deepEqual(chips, ["Everything", "Pests", "Plants", "Animals & bugs", "Mold & fungi", "Other scans"]);
  assert.equal(await ev(`return T.text('#field-cats [data-cat="pest"] .chip-n')`), "1");
  await ev(`T.click('#field-cats [data-cat="pest"]')`);
  await waitFor(`T.qa("#field-list .find").length === 1`, "only the pest");
  assert.match(await ev(`return T.text("#field-list .find")`), /Pest.*Black-tailed deer.*Not in a planter zone yet/);
  assert.equal(await ev(`return store.get("commune.fieldCat")`), "pest");   // the kind you picked is remembered
  // other scans (languages, tech, first aid) have no zone button: they don't grow in a planter
  await ev(`T.click('#field-cats [data-cat="other"]')`);
  await waitFor(`T.qa("#field-list .find").length > 0 && T.qa("#field-list .find").every(f => !f.querySelector('[data-act="field-zone"]'))`, "other scans without a zone button");

  // Add to a planter zone: a pop-up on this page, with the find's name and a suggested kind
  await ev(`T.click('#field-cats [data-cat="pest"]')`);
  await waitFor(`T.qa("#field-list .find").length === 1`);
  await ev(`T.click('#field-list [data-act="field-zone"]')`);
  await waitFor(`T.modal()`, "the pop-up");
  assert.equal(await ev(`return T.q("#step-field").hidden`), false);                    // still on Garden identification
  assert.equal(await ev(`return T.mtitle()`), "Add Black-tailed deer to a planter zone");
  assert.equal(await ev(`return T.q("#pl-mform").elements.kind.value`), "pest");
  assert.equal(await ev(`return [...T.q("#pl-mform").elements.kind.options].some(o => o.value === "growing")`), false);  // only for plants
  await ev(`T.fill({ zone: "2", count: 3, notes: "ate the kale tops" })`);
  await ev(`T.save()`);
  await waitFor(`!T.modal()`, "the pop-up to save");
  assert.match(await ev(`return T.notice()`), /Black-tailed deer added to zone 2 as a pest/);
  await waitFor(`/Seen 1 time in zone 2/.test(T.text("#field-list .find"))`, "the card to say where it was seen");
  assert.equal(await ev(`return T.text('#field-list [data-act="field-zone"]')`), "Add again");
  let srv = await ev(`return T.server()`);
  const deer = srv.sightings.find(x => x.name === "Black-tailed deer");
  assert.deepEqual([deer.zone, deer.kind, deer.count, deer.notes, deer.find], [2, "pest", 3, "ate the kale tops", { upload: "commune-sample", entry: "a-001" }]);
  const row = srv.metrics.rows.find(r => r.id === "pestSightings");
  assert.equal(row[deer.bed], 1);                                                        // counted for the bed zone 2 is in
  assert.equal(row[deer.bed === "auto" ? "manual" : "auto"], 0);

  // a plant can be linked as growing in a zone instead of counting as a weed
  await ev(`T.click('#field-cats [data-cat="plant"]')`);
  await waitFor(`T.qa("#field-list .find").length === 1`);
  await ev(`T.click('#field-list [data-act="field-zone"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.q("#pl-mform").elements.kind.value`), "weed");
  await ev(`T.fill({ zone: "1", kind: "growing" })`);
  await ev(`T.save()`);
  await waitFor(`!T.modal()`);
  await waitFor(`/Growing in zone 1/.test(T.text("#field-list .find"))`, "the plant card to say it's growing");
  assert.ok((await ev(`return T.planter()`)).growing["1"].some(g => g.name === "Common yarrow"));
  assert.equal((await ev(`return T.server()`)).sightings.length, 1);                    // not counted as a weed

  // the zone box on the Planter page lists it, and logs another from what you identified
  await load();
  await ev(`T.click('[data-pltab="water"]')`);   // zones are on the Watering tab (an earlier test may have left another open)
  await openZones(2);
  await waitFor(`/Pests and visitors.*Pest Black-tailed deer\s*seen 1 time/.test(T.text('.pl-zbox[data-zone="2"]'))`, "the zone's pests");
  await ev(`T.click('.pl-zbox[data-zone="2"] [data-log="sighting"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.q("#pl-mform").elements.zone.value`), "2");
  await ev(`T.fill({ from: "commune-sample/a-001" })`);
  assert.deepEqual(await ev(`const f = T.q("#pl-mform").elements; return [f.name.value, f.kind.value, f.findEntry.value]`), ["Black-tailed deer", "pest", "a-001"]);
  await saveModal();
  await waitFor(`/Black-tailed deer\s*seen 2 times/.test(T.text('.pl-zbox[data-zone="2"]'))`, "two sightings in the zone");
  srv = await ev(`return T.server()`);
  assert.equal(srv.sightings.filter(x => x.find?.entry === "a-001").length, 2);
  assert.equal(srv.metrics.rows.find(r => r.id === "pestSightings")[deer.bed], 2);

  // a name is needed when nothing identified is picked
  await openLog("sighting", "zone: 1");
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.equal(await ev(`return T.ferr("name")`), "Type what you saw, like aphids or slugs. A best guess is fine.");
  await ev(`T.click("[data-mclose]")`);

  // Compare shows the row; the Log's changelog lists both, with Edit and Delete
  await ev(`T.click('[data-pltab="compare"]'); T.click('[data-ccat="conditions"]')`);
  await waitFor(`T.rowCells("#cmp-impact", "pestSightings")`, "the pests row");
  assert.equal((await ev(`return T.rowCells("#cmp-impact", "pestSightings")`))[0], "Pests and animals spotted");
  await ev(`T.click('[data-pltab="log"]'); T.click('[data-lview="changes"]'); plMoreOpen.changes = true; render();`);  // every entry, not just 10
  await waitFor(`/Black-tailed deer · pest · 3 seen/.test(T.text("#log-list"))`, "the changelog entry");
  await ev(`T.qa('#log-list [data-cdel="sighting"]').forEach(b => b.click())`);   // confirm() answers yes in these tests
  await waitFor(`!/Black-tailed deer/.test(T.text("#log-list"))`, "both deleted");
  assert.equal((await ev(`return T.server()`)).sightings.length, 0);
  await ev(`plMoreOpen.changes = false; T.click('[data-lview="metrics"]'); T.click('[data-pltab="water"]')`);
});

test("pop-ups close with Cancel, ×, Escape or a click outside", async () => {
  for (const how of ["cancel", "x", "escape", "outside"]) {
    await openLog("water");
    if (how === "cancel") await ev(`T.btn("Cancel", "#pl-dialog")`);
    if (how === "x") await ev(`T.click('#pl-dialog .icon-btn[data-mclose]')`);
    if (how === "escape") await ev(`T.q("#pl-dialog input").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    if (how === "outside") await ev(`T.q("#pl-modal").dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
    assert.equal(await ev(`return T.modal()`), false, how);
  }
});

test("the page ran without errors", () => {
  assert.deepEqual(pageErrors, []);
});
