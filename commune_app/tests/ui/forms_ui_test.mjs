// Browser tests for every pop-up form and screen: each page opens with its parts in place, and every form that can't
// be sent yet marks what's missing or wrong in red, on the field itself, with what to fill in written under it.
// Nothing is saved until it's fixed; fixing a field takes its red away. Runs in a real (headless) Chrome against the
// real Commune server, with its data in a throwaway folder (see harness.mjs).
//   node --test tests/ui/forms_ui_test.mjs         (from commune_app/)

import { test } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, ev, waitFor, idle, sleep, openLog, saveModal, pageErrors } from "./harness.mjs";

useBrowser();

// Opens a page by its address and waits for it to show.
async function go(hash) {
  await ev(`location.hash = "${hash}"`);
  await waitFor(`!T.q("#step-${hash.slice(1)}").hidden`, `the ${hash} page`);
  await sleep(200);
}
// Every field marked in red in a form: {name: message}.
const redFields = (form = "#pl-mform") => ev(`return Object.fromEntries(T.qa('${form} [aria-invalid="true"]').map(el => [el.name || el.id, T.ferr("#" + (el.id || (el.id = "f-" + el.name)))]))`);
const records = async () => { const s = await ev(`return T.server()`); return ["harvests", "water", "labor", "checks", "costs", "households", "sightings", "plantings"].map(k => (s[k] || []).length).join(","); };
const RED = "rgb(166, 61, 61)";

// ---------------------------------------------------------------- screens
test("landing page: Planter, Garden ID and Database sit under the title; no Explore Topics or Choose Drive buttons; Queue stays in the top bar", async () => {
  await go("#home");
  assert.deepEqual(await ev(`return T.qa("#hero-nav .nav-btn").map(b => b.querySelector(".btn-label").textContent)`), ["Planter", "Garden ID", "Database"]);
  assert.ok(await ev(`return T.qa("#hero-nav .nav-btn").every(b => b.querySelector("svg"))`));      // icons kept
  assert.deepEqual(await ev(`return T.qa(".head-actions .nav-btn").map(b => b.id)`), ["queue-btn"]);
  assert.equal(await ev(`return T.qa("#step-home .hero-actions, #step-home .hero-cta, #step-home .hero-cta2").length`), 0);
});

test("landing page: Planter, Garden ID and Database at a glance, and no Favorites", async () => {
  await go("#home");
  assert.equal(await ev(`return T.qa("#step-home .fav, #step-home .fav-card, #step-home .star, #step-home .field-id").length`), 0);
  assert.deepEqual(await ev(`return T.qa("#step-home .glance .glance-title").map(h => h.textContent.trim())`), ["Planter", "Garden ID", "Database"]);
  assert.ok(await ev(`return T.qa("#step-home .glance-title").every(h => getComputedStyle(h).justifyContent !== "center")`));  // title and icon on the left
  assert.deepEqual(await ev(`return T.qa("#step-home .glance .glance-open").map(a => a.getAttribute("href"))`), ["#planter", "#field", "#pick"]);
  // each card has its four numbers
  assert.deepEqual(await ev(`return T.qa("#step-home .glance-stats").map(x => x.querySelectorAll(".db-stat").length)`), [4, 4, 4]);
  // the seeded planter: zone 2 is the driest, and its last report and watering show
  const pl = await ev(`return T.qa("#gl-pl-stats .db-stat > span").map(s => s.textContent.replace(/\\s+/g, " ").trim())`);
  assert.deepEqual(pl, ["driest soil in Zone 2 · Zone 2", "water drum", "battery", "last report"]);
  assert.ok(await ev(`return !!T.q("#gl-pl-stats .zone-tag .pl-dot")`));            // the zone as it looks everywhere
  assert.match(await ev(`return T.text("#gl-pl-note")`), /^Watered \d+ h ago/);
  assert.deepEqual(await ev(`return T.qa("#gl-fid-stats .db-stat span").map(s => s.textContent)`), ["identified", "need identifying", "pests", "last upload"]);
  assert.deepEqual(await ev(`return T.qa("#gl-db-stats .db-stat span").map(s => s.textContent)`), ["drive", "free space", "topics on your drive", "in your queue"]);
  // the three cards sit side by side on a wide window, under the title
  assert.ok(await ev(`const r = T.qa(".glance").map(c => c.getBoundingClientRect()); return innerWidth < 900 || (Math.abs(r[0].top - r[2].top) < 2 && r[0].right <= r[1].left)`));
});

test("no favorites anywhere: no stars on packages, no Add to favorites when saving a package", async () => {
  assert.equal(await ev(`return T.qa(".star, [data-act=fav], #save-pkg-form [name=favorite]").length`), 0);
});

test("the Planter, Garden ID and Database banners have a logo: the icon beside the title, no bubble", async () => {
  assert.equal(await ev(`return T.qa(".db-badge").length`), 0);
  for (const step of ["planter", "field", "pick"]) {
    await go("#" + step);
    // the icon sits in the title, beside its words, and is about as tall as them: one logo
    assert.equal(await ev(`const i = T.q("#step-${step} .hero-title .hero-icon"); return !!i && !!i.querySelector("svg")`), true, step);
    const m = await ev(`const t = T.q("#step-${step} .hero-title"), i = t.querySelector(".hero-icon svg").getBoundingClientRect(), w = t.querySelector(".hero-icon + span").getBoundingClientRect();
      return { size: i.height / parseFloat(getComputedStyle(t).fontSize), beside: i.right <= w.left && Math.abs((i.top + i.bottom) / 2 - (w.top + w.bottom) / 2) < 8 }`);
    assert.ok(m.size > 1 && m.size < 1.4 && m.beside, JSON.stringify(m));
  }
});

test("no steps row anywhere; the logo says just Commune; the page's top-bar button is highlighted but stays an icon", async () => {
  assert.equal(await ev(`return !!T.q("#steps") || T.qa(".steps, .step-arrow").length > 0`), false);
  for (const [h, btn] of [["#pick", "topics-btn"], ["#drive", "topics-btn"], ["#field", "field-btn"], ["#planter", "planter-btn"]]) {
    await go(h);
    assert.equal(await ev(`return T.text(".brand")`), "Commune", h);
    assert.equal(await ev(`return !!T.q("#page-name")`), false, h);
    if (h === "#drive") continue;  // part of the Database, but not its page
    const b = await ev(`const b = T.q("#${btn}"); return { current: b.getAttribute("aria-current"), w: b.getBoundingClientRect().width, label: getComputedStyle(b.querySelector(".btn-label")).display }`);
    assert.deepEqual([b.current, b.w <= 46, b.label], ["page", true, "none"], h);
  }
});

test("light colorway on Planter and Garden ID: pale mint page, and mint (dark text) for what's selected", async () => {
  for (const [h, btn] of [["#planter", "planter-btn"], ["#field", "field-btn"]]) {
    await go(h);
    // the top bar's mint highlight slides under the page you're on
    await waitFor(`(() => { const g = T.q(".head-actions > .seg-glider"), b = T.q("#${btn}"); return g && !g.classList.contains("gone")
      && Math.abs(g.getBoundingClientRect().left - b.getBoundingClientRect().left) < 1; })()`, "the top bar highlight on " + h);
    const c = await ev(`return { page: getComputedStyle(document.body).backgroundColor, cur: getComputedStyle(T.q(".head-actions > .seg-glider")).backgroundColor, fg: getComputedStyle(T.q("#${btn}")).color }`);
    assert.deepEqual(c, { page: "rgb(242, 248, 245)", cur: "rgb(168, 227, 204)", fg: "rgb(22, 58, 48)" }, h);
  }
  await go("#planter");
  // the picked tab is marked by a mint highlight that slides under it
  await waitFor(`T.q("#pl-tabs .seg-glider")`, "the tab highlight");
  assert.equal(await ev(`return getComputedStyle(T.q("#pl-tabs .seg-glider")).backgroundColor`), "rgb(168, 227, 204)");
  await ev(`T.click("#pl-tab-log")`);
  await waitFor(`Math.abs(T.q("#pl-tabs .seg-glider").getBoundingClientRect().left - T.q("#pl-tab-log").getBoundingClientRect().left) < 1`, "the highlight to slide to Log");
  await ev(`T.click("#pl-tab-water")`);
});

test("every other page: the top bar has Planter, Garden ID, Database, Queue, in that order (no Packages button)", async () => {
  for (const h of ["#pick", "#field", "#planter", "#drive"]) {
    await go(h);
    assert.deepEqual(await ev(`return T.qa(".head-actions .nav-btn").map(b => b.id)`), ["planter-btn", "field-btn", "topics-btn", "queue-btn"], h);
    assert.equal(await ev(`return !!T.q("#packages-btn")`), false);
  }
});

test("Database: green portal banner, The Commune Database, search, numbers, Add, your packages, topics on the right", async () => {
  await go("#pick");
  assert.equal(await ev(`return document.body.classList.contains("green")`), true);
  assert.equal(await ev(`return T.text("#step-pick .hero-title")`), "Commune Database");
  assert.equal(await ev(`return !!T.q("#step-pick .db-search #filter")`), true);
  assert.deepEqual(await ev(`return T.qa("#db-stats .db-stat span").map(s => s.textContent)`), ["subjects", "topics", "libraries", "topics on your drive"]);
  assert.equal(await ev(`return T.text("#quick-add")`), "Add");
  assert.ok(await ev(`return !!T.q("#quick-add svg")`));                                         // the + icon
  // the garden identifier's uploads aren't here any more; your saved packages are
  assert.equal(await ev(`return T.q("#step-pick").contains(T.q("#field-import"))`), false);
  // your packages sit at the bottom of the page, below the topics
  assert.equal(await ev(`return T.q("#step-pick .hero").contains(T.q("#db-pkg-list"))`), false);
  assert.equal(await ev(`return T.q("#step-pick").lastElementChild.classList.contains("db-pkgs")`), true);
  assert.match(await ev(`return T.text("#db-pkg-list")`), /No saved packages yet/);
  // the Topics box is in A-Z order
  const subjects = await ev(`return T.qa("#cat-list .cat-btn b").map(b => b.textContent)`);
  assert.deepEqual(subjects, [...subjects].sort((a, b) => a.localeCompare(b)));
  // at most 4 topic boxes until "See more"
  assert.ok(await ev(`return T.qa("#topics .topic").length <= 4`));
  if (!(await ev(`return T.q("#topics-more").hidden`))) {
    await ev(`T.q("#topics-more button").click()`);
    assert.ok(await ev(`return T.qa("#topics .topic").length > 4`));
    assert.equal(await ev(`return T.q("#topics-more").hidden`), true);
  }
  // the Topics sidebar is on the right of the resources
  assert.ok(await ev(`return T.q("#step-pick .sidebar").getBoundingClientRect().left > T.q("#topics").getBoundingClientRect().left`));
});

test("Garden ID: light banner like the Database's, with search, numbers and kinds; no uploads sidebar", async () => {
  await go("#field");
  await waitFor(`T.qa("#field-list .find").length > 0`, "the finds");
  // Needs identification is the first tab, and Garden ID opens on it
  assert.deepEqual(await ev(`return T.qa("#field-tabs button").map(b => b.dataset.tab)`), ["needs", "identified"]);
  assert.equal(await ev(`return T.q('#field-tabs [aria-pressed="true"]').dataset.tab`), "needs");
  assert.equal(await ev(`return document.body.classList.contains("green")`), false);           // the light look
  assert.equal(await ev(`return T.text("#step-field h2")`), "Garden identification");
  assert.equal(await ev(`return !!T.q("#step-field .garden-hero .db-search #field-search")`), true);
  assert.deepEqual(await ev(`return T.qa("#field-stats .db-stat span").map(s => s.textContent)`), ["finds", "pests", "need identifying", "added to a zone"]);
  // the kinds of finds sit in one Filter button in the banner, not as a row of bubbles
  assert.equal(await ev(`return T.q("#step-field .garden-hero").contains(T.q("#field-cats"))`), false);
  // Filter sits to the right of the Identified / Needs identification tabs
  assert.equal(await ev(`return !!T.q("#step-field .field-tabs-row #field-filter-btn") && !T.q("#field-filter-btn").hidden`), true);
  assert.ok(await ev(`return T.q("#field-filter-btn").getBoundingClientRect().left >= T.q("#field-tabs").getBoundingClientRect().right`));
  assert.equal(await ev(`return /No drive is connected/.test(T.text("#step-field"))`), false);   // no drive notice on Garden ID
  // clicking a find opens its details in a pop-up; the list keeps just the short cards
  await ev(`T.q("#field-list .find .find-open").click()`);
  await waitFor(`T.q("#find-info").open`, "the find's pop-up");
  assert.equal(await ev(`return T.qa("#field-list .find.open").length`), 0);
  assert.ok(await ev(`return !!T.q("#find-info .find.open h3") && !T.q("#find-info textarea[data-note]")`));   // the whole find, without a notes box
  assert.equal(await ev(`return getComputedStyle(T.q("#find-info")).backgroundColor`), "rgb(242, 248, 245)");    // the light colorway
  await ev(`T.q("#find-info .find-info-close").click()`);
  assert.equal(await ev(`return T.q("#find-info").open`), false);
  await ev(`T.click("#field-filter-btn")`);
  await waitFor(`T.q("#field-filter").open`, "the Filter pop-up");
  assert.ok(await ev(`return T.qa("#field-filter #field-cats .chip").length > 1`));
  await ev(`T.q('#field-cats [data-cat="all"]').click()`);
  assert.equal(await ev(`return T.q("#field-filter").open`), false);                             // picking one closes it
  assert.equal(await ev(`return !!T.q("#step-field .sidebar")`), false);                         // no Uploads sidebar
  // no garden identifier uploads box (Check drive for uploads, Import upload, Uploads) on this page any more
  assert.equal(await ev(`return !!(T.q("#field-import") || T.q("#field-check") || T.q("#db-uploads"))`), false);
  await ev(`T.click('#field-tabs [data-tab="identified"]')`);
  await ev(`const i = T.q("#field-search"); i.value = "deer"; i.dispatchEvent(new Event("input", { bubbles: true }))`);
  await waitFor(`T.qa("#field-list .find").length === 1`, "search to find the deer");
  await ev(`const i = T.q("#field-search"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true }))`);
});

test("Planter: the same banner as Garden ID and the Database, with its numbers; three tabs", async () => {
  await go("#planter");
  assert.equal(await ev(`return T.text("#step-planter .pl-hero .hero-title")`), "Planter");
  // messages (like "No readings yet") sit between the banner and the Watering / Compare / Log buttons
  assert.ok(await ev(`return T.q("#pl-msg").compareDocumentPosition(T.q("#pl-tabs")) & Node.DOCUMENT_POSITION_FOLLOWING`));
  // notices sit at the top, above the banner
  assert.ok(await ev(`return T.q("#pl-msg").compareDocumentPosition(T.q(".pl-hero")) & Node.DOCUMENT_POSITION_FOLLOWING`));
  assert.equal(await ev(`return T.q("#step-planter").firstElementChild.id`), "pl-msg");
  assert.deepEqual(await ev(`return T.qa("#pl-hero-stats .db-stat span").map(s => s.textContent)`), ["zones", "crops growing", "battery", "last report"]);
  assert.equal(await ev(`return T.q("#step-planter .pl-hero").contains(T.q("#pl-check")) && T.q("#step-planter .pl-hero").contains(T.q("#pl-conn"))`), true);
  assert.equal(await ev(`return !!T.q("#step-planter > .card.intro")`), false);
  assert.deepEqual(await ev(`return T.qa("#pl-tabs [role=tab] b").map(b => b.textContent)`), ["Watering", "Compare & impact", "Log"]);
  await go("#drive");
  assert.equal(await ev(`return !!T.q("#drive-form #drive-path")`), true);
});

// ---------------------------------------------------------------- planter pop-ups: what's missing
const MISSING = [
  ["harvest", "", { crop: "", date: "", lb: "" }, { crop: "Type the crop that was picked, or pick its planting above.", date: "Pick the day it was picked.", lb: "Type how many pounds were picked, like 1.5." }],
  ["water", "", { date: "", gal: "" }, { date: "Pick the day it was watered.", gal: "Type how many gallons, like 2.5." }],
  ["labor", "", { date: "", minutes: "" }, { date: "Pick the day the work was done.", minutes: "Type how many minutes of work, like 30." }],
  ["check", "", { date: "" }, { date: "Pick the day you checked." }],
  ["cost", "", { date: "", item: "", amount: "" }, { date: "Pick the day it was bought.", item: "Type what was bought, like potting soil.", amount: "Type how much it cost in dollars, like 12.50." }],
  ["household", "", { label: "", month: "" }, { label: "Type a code for the family, like F-03. No names needed.", month: "Pick the month this check-in is for.",
    skippedMeals: "Fill in at least one number for the month, like meals skipped or trips to the store." }],
  ["sighting", "zone: 1", { name: "", count: "", date: "" }, { name: "Type what you saw, like aphids or slugs. A best guess is fine.", count: "Type about how many you saw, like 3.", date: "Pick the day you saw it." }],
  ["planting", "", { count: "", planted: "" }, { count: "Type how many seeds or plants, like 4.", planted: "Pick the day it was planted." }],
];
for (const [kind, ctx, blank, want] of MISSING) {
  test(`${kind} pop-up: everything missing is marked in red with what to fill in, and nothing is saved`, async () => {
    await go("#planter"); await idle();
    const before = await records();
    await openLog(kind, ctx);
    await ev(`T.fill(${JSON.stringify(blank)})`);
    await ev(`T.save()`);
    await waitFor(`T.merr()`, "the pop-up to say what's wrong");
    const n = Object.keys(want).length;
    assert.equal(await ev(`return T.merr()`), `Can't save yet: fix ${n === 1 ? "the field" : `the ${n} fields`} marked in red.`);
    assert.deepEqual(await redFields(), want);
    for (const f of Object.keys(want)) {
      assert.ok(await ev(`return T.q("#pl-mform").elements.namedItem("${f}").closest("label").classList.contains("has-error")`), `${f}'s label is red`);
      assert.equal(await ev(`return getComputedStyle(T.q("#pl-mform").elements.namedItem("${f}").closest("label").querySelector(".field-msg")).color`), RED);
    }
    assert.equal(await ev(`return document.activeElement === T.q('#pl-mform [aria-invalid="true"]')`), true);  // the cursor is in the first one
    assert.equal(await ev(`return T.modal()`), true);                                                          // still open
    assert.equal(await records(), before);                                                                     // nothing sent
    await ev(`T.click("[data-mclose]")`);
  });
}

const WRONG = [
  ["labor", "", { minutes: "2000" }, { minutes: "Type a whole number of minutes, from 1 to 1440 (a full day)." }],
  ["check", "", { ph: "15", moisture: "120", ec: "-1" }, { ph: "Soil pH goes from 0 to 14.", moisture: "Soil moisture is a whole number from 0 to 100.", ec: "Soil EC must be from 0 to 20." }],
  ["water", "", { gal: "0" }, { gal: "Gallons must be more than 0." }],
  ["cost", "", { item: "Soil", amount: "-3", lifespanYears: "80" }, { amount: "The cost can't be less than $0.", lifespanYears: "Type how many years it lasts, from 0.5 to 50, or leave it empty." }],
  ["sighting", "zone: 1", { name: "Aphids", count: "2.5" }, { count: "Type a whole number, 1 or more." }],
  ["planting", "", { crop: "+ New crop…", count: "3" }, { newCrop: "Type the new crop's name, like Okra." }],
  ["household", "", { label: "F-01", people: "0", storeTrips: "2" }, { people: "Type a whole number of people, 1 or more." }],
];
for (const [kind, ctx, values, want] of WRONG) {
  test(`${kind} pop-up: numbers out of range are marked in red and say what's allowed`, async () => {
    await go("#planter"); await idle();
    await openLog(kind, ctx);
    await ev(`T.fill(${JSON.stringify(values)})`);
    await ev(`T.save()`);
    await waitFor(`T.merr()`);
    assert.deepEqual(await redFields(), want);
    await ev(`T.click("[data-mclose]")`);
  });
}

test("fixing a field takes its red away, and then it saves", async () => {
  await go("#planter"); await idle();
  await openLog("water");
  await ev(`T.fill({ gal: "" })`);
  await ev(`T.save()`);
  await waitFor(`T.ferr("gal")`);
  await ev(`T.fill({ gal: "2" })`);
  assert.equal(await ev(`return T.ferr("gal")`), "");
  assert.equal(await ev(`return T.q("#pl-mform").elements.gal.closest("label").classList.contains("has-error")`), false);
  await saveModal();
  assert.equal(await ev(`return T.modal()`), false);
  assert.ok((await ev(`return T.server()`)).water.some(w => w.gal === 2));
});

test("plant loss and growth pop-ups say what's missing too", async () => {
  await go("#planter"); await idle();
  await openLog("planting");
  await ev(`T.fill({ crop: "Kale", count: "4", usePreset: false })`);
  await saveModal();
  await waitFor(`cmp.plantings.some(p => p.crop === "Kale")`);
  await openLog("loss");
  await ev(`T.fill({ count: "", date: "" })`);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.deepEqual(await redFields(), { count: "Type how many plants died, like 2.", date: "Pick the day they died." });
  await ev(`T.click("[data-mclose]")`);
  await openLog("stage");
  await ev(`T.fill({ date: "" })`);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.deepEqual(await redFields(), { date: "Pick the day it reached this stage." });
  await ev(`T.click("[data-mclose]")`);
});

test("email, beds, prices and usual pace pop-ups mark what's wrong in red", async () => {
  await go("#planter"); await idle();
  await ev(`plOpenEmail()`); await waitFor(`T.modal()`);
  await ev(`T.save()`); await waitFor(`T.merr()`);
  assert.deepEqual(await redFields(), { addr: "Type the email address to send to, like name@example.org." });
  await ev(`T.fill({ addr: "a@b.org", freq: "range", from: "2026-06-10", to: "2026-06-01" })`);
  await ev(`T.save()`); await waitFor(`T.ferr("to")`);
  assert.deepEqual(await redFields(), { to: "The last day can't be before the first day." });
  await ev(`T.click("[data-mclose]")`);

  await ev(`plOpenSettings("beds")`); await waitFor(`T.modal()`);
  await ev(`T.fill({ "auto-name": "", "auto-areaSqFt": "0.2" })`);
  await ev(`T.save()`); await waitFor(`T.merr()`);
  assert.deepEqual(await redFields(), { "auto-name": "Give the auto planter a name.", "auto-areaSqFt": "The size must be at least 0.5 square feet." });
  await ev(`T.click("[data-mclose]")`);

  await ev(`plOpenSettings("numbers")`); await waitFor(`T.modal()`);
  await ev(`T.fill({ lastSpringFrost: "April 15", moistureLow: "70", moistureHigh: "30" })`);
  await ev(`T.save()`); await waitFor(`T.merr()`);
  assert.deepEqual(await redFields(), { lastSpringFrost: "Type the last spring frost as month-day, like 04-15.",
    moistureHigh: `The healthy soil moisture "to" number can't be lower than its "from" number.` });
  await ev(`T.click("[data-mclose]")`);

  await ev(`plJourneyId = cmp.plantings.find(p => p.crop === "Kale").id; plOpenPace("Kale")`); await waitFor(`T.modal()`);
  const first = await ev(`return T.q("#pl-mform input").name`);
  await ev(`T.fill({ ${JSON.stringify(first)}: "-4" })`);
  await ev(`T.save()`); await waitFor(`T.merr()`);
  assert.match((await redFields())[first], /^Type a whole number of days for .+, from 0 to 1000, or leave it empty\.$/);
  await ev(`T.click("[data-mclose]")`);
});

test("Log: picked dates mark a missing or backwards date in red", async () => {
  await go("#planter"); await idle();
  await ev(`T.click('[data-pltab="log"]'); logSpan = "pick"; render();`);
  await waitFor(`!T.q("#log-dates").hidden`);
  await ev(`const f = T.q("#log-dates"); f.from.value = ""; f.to.value = ""; f.requestSubmit()`);
  assert.deepEqual(await redFields("#log-dates"), { from: "Pick the first day to show.", to: "Pick the last day to show." });
  await ev(`const f = T.q("#log-dates"); f.from.value = "2026-06-10"; f.to.value = "2026-06-01"; f.from.dispatchEvent(new Event("input", { bubbles: true })); f.to.dispatchEvent(new Event("input", { bubbles: true })); f.requestSubmit()`);
  assert.deepEqual(await redFields("#log-dates"), { to: "The last day can't be before the first day." });
  await ev(`logSpan = "all"; T.click('[data-pltab="water"]')`);
});

// ---------------------------------------------------------------- Garden ID → a planter zone
test("Garden ID: an identified pest goes into a zone and the pop-up saves", async () => {
  await go("#field");
  await ev(`fieldCat = "all"; fieldTab = "identified"; render()`);
  await waitFor(`T.q('#field-list .find[data-key="commune-sample/a-001"] [data-act="field-zone"]')`, "the deer's button");
  const before = (await ev(`return T.server()`)).sightings.length;
  await ev(`T.click('#field-list .find[data-key="commune-sample/a-001"] [data-act="field-zone"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.mtitle()`), "Add Black-tailed deer to a planter zone");
  await ev(`T.fill({ zone: "1", count: "2" })`);
  await ev(`T.save()`);
  await waitFor(`!T.modal()`, "the pop-up to save");
  assert.match(await ev(`return T.notice()`), /Black-tailed deer added to Zone 1 · Zone 1 as a pest/);
  assert.equal((await ev(`return T.server()`)).sightings.length, before + 1);
});

test("Garden ID: a find that isn't identified yet goes in too, under its best guess, which can be changed", async () => {
  await go("#field");
  await ev(`fieldCat = "all"; fieldTab = "needs"; render()`);
  await waitFor(`T.q('#field-list .find[data-key="commune-sample/p-002"] [data-act="field-zone"]')`, "the button on an unidentified find");
  await ev(`T.click('#field-list .find[data-key="commune-sample/p-002"] [data-act="field-zone"]')`);
  await waitFor(`T.modal()`);
  assert.equal(await ev(`return T.mtitle()`), "Add Golden chanterelle to a planter zone");
  assert.match(await ev(`return T.mtext()`), /isn't identified yet, so type your best guess/);
  assert.equal(await ev(`return T.q("#pl-mform").elements.name.type`), "text");                // can be changed
  assert.equal(await ev(`return T.q("#pl-mform").elements.name.value`), "Golden chanterelle");
  assert.equal(await ev(`return T.q("#pl-mform").elements.kind.value`), "disease");
  await ev(`T.fill({ name: "" })`);
  await ev(`T.save()`);
  await waitFor(`T.merr()`);
  assert.deepEqual(await redFields(), { name: "Type what you saw, like aphids or slugs. A best guess is fine." });
  await ev(`T.fill({ name: "Orange mold", zone: "2" })`);
  await ev(`T.save()`);
  await waitFor(`!T.modal()`, "the pop-up to save");
  const s = (await ev(`return T.server()`)).sightings.find(x => x.name === "Orange mold");
  assert.deepEqual([s.zone, s.kind, s.find], [2, "disease", { upload: "commune-sample", entry: "p-002" }]);
  await waitFor(`/Zone 2 · Zone 2 seen 1 time/.test(T.text('#field-list .find[data-key="commune-sample/p-002"]'))`, "the card to say where it was seen");
  // the Planter's own form offers unidentified finds too
  await go("#planter"); await idle();
  await openLog("sighting", "zone: 1");
  assert.ok(await ev(`return [...T.q("#pl-mform").elements.from.options].some(o => /not identified yet/.test(o.textContent))`));
  await ev(`T.click("[data-mclose]")`);
});

test("an older Commune still running: the pop-up says to restart it, in red", async () => {
  await go("#planter"); await idle();
  await ev(`window.__fetch = window.fetch; window.fetch = (u, o) => String(u).startsWith("/api/planter/compare") && o?.method === "POST"
    ? Promise.resolve(new Response(JSON.stringify({ error: "Unknown kind of record" }), { status: 400, headers: { "Content-Type": "application/json" } })) : window.__fetch(u, o);`);
  try {
    await openLog("sighting", "zone: 1");
    await ev(`T.fill({ name: "Slugs" })`);
    await ev(`T.save()`);
    await waitFor(`T.merr()`);
    assert.equal(await ev(`return T.merr()`), "Commune needs a restart to save this: it's still running an older version. Close Commune, start it again, then try again. Nothing was saved.");
    assert.equal(await ev(`return getComputedStyle(T.q("#pl-merr")).color`), RED);
    assert.equal(await ev(`return T.modal()`), true);
  } finally { await ev(`window.fetch = window.__fetch; if (T.modal()) T.click("[data-mclose]")`); }
});

test("Garden ID: Identify it marks the name and source in red until they're filled in", async () => {
  await go("#field");
  await ev(`fieldCat = "all"; fieldTab = "needs"; fieldLocal++; openFindInfo("commune-sample/a-002")`);   // in its pop-up
  await waitFor(`T.q('.find-confirm[data-key="commune-sample/a-002"]')`, "the Identify it form");
  await ev(`T.q('.find-confirm[data-key="commune-sample/a-002"]').requestSubmit()`);
  await waitFor(`T.q('.find-confirm[data-key="commune-sample/a-002"] [aria-invalid="true"]')`);
  const red = await redFields('.find-confirm[data-key="commune-sample/a-002"]');
  // the device's first guess starts picked, so only the source is missing
  assert.deepEqual(Object.values(red), ["Add your source: the website, book or person you identified it with.",
    "Add the source's website, starting with https://: where this information can be found."]);
  assert.match(await ev(`return T.text('[data-confirm-msg="commune-sample/a-002"]')`), /fix the 2 fields marked in red/);
  await ev(`document.activeElement?.blur(); T.q("#find-info").close()`);
});

test("Garden ID: Identify it offers the device's 2 guesses plus Other / add new, which asks for a name", async () => {
  await go("#field");
  await ev(`fieldCat = "all"; fieldTab = "needs"; fieldLocal++; openFindInfo("commune-sample/p-002")`);
  const f = '.find-confirm[data-key="commune-sample/p-002"]';
  await waitFor(`T.q('${f}')`, "the Identify it form");
  assert.deepEqual(await ev(`return T.qa('${f} .cands > *').map(c => c.querySelector("b").textContent)`), ["Golden chanterelle", "Jack-o'-lantern mushroom", "Other / add new"]);
  const text = await ev(`return T.text('${f}')`);
  assert.doesNotMatch(text, /What is it\?|Where did you check|Title or name|Page or details|Kind/);
  assert.match(text, /Resource type/); assert.match(text, /Details\s*\(optional\)/);
  assert.equal(await ev(`return !!T.q('#find-info .find-notes, #find-info textarea[data-note]')`), false);   // no notes box
  assert.doesNotMatch(text, /Your source|Required/);                                          // no heading on the source box
  // the first guess starts picked
  assert.deepEqual(await ev(`return T.qa('${f} .cands [aria-pressed="true"] b').map(b => b.textContent)`), ["Golden chanterelle"]);
  assert.equal(await ev(`return T.q('${f} [name=name]').type`), "hidden");
  // Submit sits on the right, above the line over Add to planter
  assert.equal(await ev(`return T.text('${f} [type=submit]')`), "Submit");
  assert.ok(await ev(`const b = T.q('${f} [type=submit]').getBoundingClientRect(), r = T.q('${f}').getBoundingClientRect(), z = T.q('#find-info .find-zone').getBoundingClientRect();
    return Math.abs(b.right - r.right) < 2 && b.bottom <= z.top`));
  await ev(`T.click('${f} [data-act="field-other"]')`);
  await waitFor(`T.q('${f} .cand-other [name=name]')`, "the name box");
  await ev(`T.q('${f}').requestSubmit()`);
  await waitFor(`T.q('${f} [name=name][aria-invalid="true"]')`);
  assert.equal(await ev(`return T.ferr("name", '${f}')`), "Type what it is.");
  await ev(`document.activeElement?.blur(); T.q("#find-info").close()`);
});

// ---------------------------------------------------------------- the other dialogs (the browser's own checks, shown in red)
test("Add a resource: a missing or wrong website address, file or new topic name is marked in red", async () => {
  await go("#pick");
  await ev(`T.click("#quick-add")`);
  await waitFor(`T.q("#qa").open`);
  assert.equal(await ev(`return T.text("#qa-title")`), "Add a resource");
  await ev(`T.click("#qa-submit")`);
  await waitFor(`T.ferr("#qa-url")`);
  assert.equal(await ev(`return T.ferr("#qa-url")`), "Type the website's address, like https://example.org/guide/.");
  assert.ok(await ev(`return T.q("#qa-url").closest(".label").classList.contains("has-error")`));
  await ev(`const i = T.q("#qa-url"); i.value = "not a web address"; i.dispatchEvent(new Event("input", { bubbles: true })); T.click("#qa-submit")`);
  await waitFor(`T.ferr("#qa-url")`);
  assert.equal(await ev(`return T.ferr("#qa-url")`), "Type a full web address, starting with https:// (like https://example.org/guide/).");
  await ev(`const i = T.q("#qa-url"); i.value = "https://example.org/guide/"; i.dispatchEvent(new Event("input", { bubbles: true })); T.click("#qa-submit")`);
  await waitFor(`/Added example.org/.test(T.text("#qa-status"))`, "the site to be added");
  assert.equal(await ev(`return T.ferr("#qa-url")`), "");
  await ev(`const i = T.q("#qa-url"); i.value = "https://example.org/guide/"; T.click("#qa-submit")`);    // the same one again
  await waitFor(`T.ferr("#qa-url")`);
  assert.equal(await ev(`return T.ferr("#qa-url")`), "example.org is already added. Type a different address.");
  // a new main topic needs a name
  await ev(`const c = T.q("#qa-cat"); c.value = "__new"; c.dispatchEvent(new Event("change", { bubbles: true })); T.q("#qa-url").value = "https://example.net/"; T.click("#qa-submit")`);
  await waitFor(`T.ferr("#qa-cat-new")`);
  assert.equal(await ev(`return T.ferr("#qa-cat-new")`), "Type a name for the new main topic, like Beekeeping.");
  // a file needs picking
  await ev(`const c = T.q("#qa-cat"); c.value = c.options[0].value; c.dispatchEvent(new Event("change", { bubbles: true })); T.click('#qa-mode [data-mode="file"]'); T.click("#qa-submit")`);
  await waitFor(`T.ferr("#qa-file")`);
  assert.equal(await ev(`return T.ferr("#qa-file")`), "Choose a PDF, Word (.doc, .docx) or PNG file to add.");
  // it opens clean next time
  await ev(`T.q("#qa").close(); T.click("#quick-add")`);
  await waitFor(`T.q("#qa").open`);
  assert.equal(await ev(`return T.qa('#qa [aria-invalid="true"]').length`), 0);
  await ev(`T.q("#qa").close()`);
});

test("Create package, Edit topic and Edit package: an empty name is marked in red", async () => {
  await go("#pick");
  await ev(`openSavePackage()`);                       // the website added above is in the queue
  await waitFor(`T.q("#save-pkg").open`);
  await ev(`T.q('#save-pkg [type="submit"]').click()`);
  await waitFor(`T.ferr('#save-pkg-form [name="name"]')`);
  assert.equal(await ev(`return T.ferr('#save-pkg-form [name="name"]')`), "Name the package, like Family first-aid kit.");
  assert.equal(await ev(`return T.q("#save-pkg").open`), true);
  await ev(`T.q("#save-pkg").close()`);

  await ev(`openEditTopic(allCats()[0].topics[0].id)`);
  await waitFor(`T.q("#edit-topic").open`);
  await ev(`T.q('#edit-topic-form [name="title"]').value = ""; T.q('#edit-topic [type="submit"]').click()`);
  await waitFor(`T.ferr('#edit-topic-form [name="title"]')`);
  assert.equal(await ev(`return T.ferr('#edit-topic-form [name="title"]')`), "Give the topic a name.");
  await ev(`T.q("#edit-topic").close()`);

  await ev(`openEditPackage(COMMUNE_PACKS[0].id)`);
  await waitFor(`T.q("#edit-pkg").open`);
  await ev(`T.q('#edit-pkg-form [name="name"]').value = ""; T.q('#edit-pkg [type="submit"]').click()`);
  await waitFor(`T.ferr('#edit-pkg-form [name="name"]')`);
  assert.equal(await ev(`return T.ferr('#edit-pkg-form [name="name"]')`), "Give the package a name.");
  await ev(`T.q("#edit-pkg").close()`);
});

test("Drive: an empty folder path is marked in red", async () => {
  await go("#drive");
  await ev(`T.q("#drive-path").value = ""; T.q("#drive-form").requestSubmit()`);
  await waitFor(`T.ferr("#drive-path")`);
  assert.equal(await ev(`return T.ferr("#drive-path")`), "Type the folder's path, like /Volumes/MyDrive.");
  await ev(`const i = T.q("#drive-path"); i.value = "/x"; i.dispatchEvent(new Event("input", { bubbles: true })); i.value = ""`);
  assert.equal(await ev(`return T.ferr("#drive-path")`), "");
});

test("the pages ran without errors", () => {
  assert.deepEqual(pageErrors, []);
});
