// Planter page: the tabs, "Compare & impact", the Log, each plant's journey, and every pop-up form.
// Every number is worked out by planter_compare.py; this file shows them and sends what you log.
// Uses app.js's helpers ($, $$, esc, plural, changed, sigs, api, notice, render, S) and planter.js's pl, plZones,
// plOpenState and plSetOpen.

// ---------------------------------------------------------------- state
const plStore = {
  get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
let plTab = ["water", "compare", "log"].includes(plStore.get("commune.plTab")) ? plStore.get("commune.plTab") : "water";
let plJourneyId = null, jData = null, jLoading = false, jView = "growth", jSel = null;
let cmp = null, cmpLoading = false, cmpErr = "", cmpRev = null;               // the Compare tab's time span
let logV = null, logLoading = false, logStale = true;                          // the Log tab's time span
let cmpSpan = plStore.get("commune.cmpSpan", "ytd") === "all" ? "all" : "ytd";
let cmpCat = plStore.get("commune.cmpCat", "conditions");
let logSpan = plStore.get("commune.logSpan", "month"), logDates = { from: "", to: "" };
let logView = "metrics", logCat = "all";
const plMoreOpen = {};                                                         // tables showing all their rows (else 10)
let plModalState = null;                                                       // the open pop-up

const CMP_STAGE = { seed: "Seed", sprout: "Sprout", seedling: "Seedling", sapling: "Sapling", adult: "Adult",
  flowering: "Flowering", fruiting: "Fruiting", harvesting: "Harvesting", finished: "Finished" };
const CMP_CAUSE = { pests: "Pests", disease: "Mold, blight or other disease", heat: "Heat", cold: "Cold or frost", dry: "Too dry",
  "too-wet": "Too wet", animals: "Animals", other: "Not sure" };
const CMP_TASK = { watering: "Watering", refilling: "Refilling the water drum", weeding: "Weeding", checking: "Checking", harvesting: "Harvesting",
  planting: "Planting", fixing: "Fixing", other: "Other" };
const CMP_COST = { hardware: "Hardware (bought once)", supplies: "Supplies (seeds, soil, fertilizer, water bill)", replacement: "Replacement part (every few years)" };
const CMP_SRC_W = { "": "The bed's usual water", rain: "Rainwater", city: "City water", well: "Well water" };
const CMP_GROUP = { baseline: "Before the garden", auto: "Grew with the auto planter", manual: "Grew with the normal garden" };
const CMP_SOURCE = { sensor: "Sensors", logged: "Your log", calculated: "Calculated" };
// What was spotted in a zone (a "sighting"): every kind counts in its own Compare row.
const CMP_SIGHT = { pest: "Pest (bugs, slugs, snails…)", animal: "Animal eating or digging (deer, rabbits, birds…)",
  disease: "Mold, blight or other disease", algae: "Algae or mosquito larvae", weed: "Weed", helpful: "Helpful visitor (bees, ladybugs, worms…)" };
const CMP_SIGHT_SHORT = { pest: "pest", animal: "animal", disease: "mold or disease", algae: "algae", weed: "weed", helpful: "helpful visitor" };
const PL_GROWING = "growing";   // "Something I'm growing here": a plant find links to the zone instead of counting as a weed
const LOG_KINDS = [["sighting", "Pest or visitor"], ["harvest", "Harvest"], ["loss", "Plant loss"], ["stage", "Growth"], ["water", "Watering"], ["labor", "Work"],
  ["check", "Soil & water check"], ["cost", "Cost"], ["household", "Family check-in"]];
const REC_LIST = { harvest: "harvests", water: "water", labor: "labor", check: "checks", cost: "costs", household: "households", planting: "plantings",
  sighting: "sightings" };
const NEW_CROP = "+ New crop…";

// ---------------------------------------------------------------- small helpers
function cmpFmt(v, unit) {
  if (v == null) return "–";
  const n = Number(v);
  if (unit === "$") return `$${n.toFixed(2)}`;
  if (unit === "$/lb") return `$${n.toFixed(2)}/lb`;
  if (unit === "$/year") return `$${n.toFixed(2)}/year`;
  if (unit === "%") return `${Math.round(n)}%`;
  if (unit === "°F") return `${n.toFixed(0)}°F`;
  const d = unit === "lb/sq ft/mo" || unit === "lb/sq ft" ? 2 : Math.abs(n) < 10 && n % 1 ? 1 : 0;
  const one = n.toFixed(d) === "1" && /^(days|weeks|months|years|times|meals|trips|servings|points|grants)$/.test(unit);
  return `${n.toFixed(d)} ${one ? unit.slice(0, -1) : unit}`;
}
// A row's value, as "4 of 4" when it counts days out of a total.
const cmpVal = (r, bed) => r.of && r.of[bed] != null && r[bed] != null ? `${fmtNum(r[bed])} of ${fmtNum(r.of[bed])}` : cmpFmt(r[bed], r.unit);
const fmtNum = v => Number(v).toFixed(Number(v) % 1 ? 1 : 0);
const cmpBedName = b => cmp?.beds.find(x => x.bed === b)?.name || (b === "auto" ? "Auto planter" : "Normal garden");
const cmpToday = () => cmp?.today || new Date().toISOString().slice(0, 10);
const plDays = n => plural(n, "day", "days");
const plCap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const plShortDate = iso => iso ? new Date(iso + "T12:00:00").toLocaleDateString([], { month: "short", day: "numeric" }) : "";
const plIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function plFlash(msg) {
  $("#pl-flash-text").textContent = msg;
  $("#pl-flash").hidden = !msg;
  clearTimeout(plFlash.t);
  if (msg) plFlash.t = setTimeout(() => { $("#pl-flash").hidden = true; }, 8000);
}

// What a planting's box says: its stage against where it should be, or how much it's given so far.
function plantStatus(p) {
  const flow = cmp?.flow || ["seed", "sprout", "seedling", "sapling", "adult", "flowering", "fruiting", "harvesting"];
  const lb = (cmp?.harvests || []).filter(h => h.planting === p.id).reduce((a, h) => a + h.lb, 0);
  const due = plShortDate(p.expectedHarvest);
  if (p.stage === "harvesting") return `Harvesting · ${fmtNum(lb)} lb so far`;
  if (p.stage === "finished") return `Finished · ${fmtNum(lb)} lb in all`;
  const a = flow.indexOf(p.stage), b = flow.indexOf(p.expected);
  if (a < b) return `${CMP_STAGE[p.stage]} → should be ${CMP_STAGE[p.expected]} by now · harvest about ${due}`;
  if (a > b) return `${CMP_STAGE[p.stage]} · ahead of schedule · harvest about ${due}`;
  return `${CMP_STAGE[p.stage]} · on track · harvest about ${due}`;
}

// The time spans: Compare shows the year so far or all time; the Log can show any span.
function plSpanRange(kind) {
  const today = new Date(cmpToday() + "T12:00:00"), iso = plIso(today);
  if (kind === "all") return "all";
  if (kind === "ytd") return { from: `${today.getFullYear()}-01-01`, to: iso };
  if (kind === "week") return { from: plIso(new Date(today.getTime() - 6 * 86400000)), to: iso };
  if (kind === "month") return { from: iso.slice(0, 8) + "01", to: iso };
  if (kind === "season") {
    const s = cmp?.settings || { lastSpringFrost: "04-15", firstFallFrost: "10-15" }, y = today.getFullYear();
    const to = `${y}-${s.firstFallFrost}`;
    return { from: `${y}-${s.lastSpringFrost}`, to: to < iso ? to : iso };
  }
  return { from: logDates.from, to: logDates.to };
}
const plSpanQuery = sp => sp === "all" ? "all=1" : `from=${encodeURIComponent(sp.from || "")}&to=${encodeURIComponent(sp.to || "")}`;
const LOG_SPANS = [["week", "This week"], ["month", "This month"], ["season", "Season"], ["ytd", "Year to date"], ["all", "All time"], ["pick", "Pick dates"]];

// Every table and list shows 10 rows, then "Show more".
const plTen = (key, list) => plMoreOpen[key] ? list : list.slice(0, 10);
const plMoreBtn = (key, total) => total > 10 ? `<div class="pl-more"><button type="button" class="btn" data-more="${key}" aria-expanded="${!!plMoreOpen[key]}">${plMoreOpen[key] ? "Show less" : `Show more (${total - 10})`}</button></div>` : "";

// ---------------------------------------------------------------- loading
async function loadCompare() {
  cmpLoading = true;
  try { cmp = await api(`/api/planter/compare?${plSpanQuery(plSpanRange(cmpSpan))}`); cmpErr = ""; cmpRev = S?.planter?.rev ?? null; }
  catch (e) { cmpErr = e.message; }
  cmpLoading = false;
  render();
}
function plNeedCompare() {
  if ((!cmp || (S?.planter?.rev ?? null) !== cmpRev) && !cmpLoading && !cmpErr) loadCompare();
}
async function plReloadCompare() { cmpErr = ""; await loadCompare(); logStale = true; if (plJourneyOpen()) await loadJourney(); }
async function loadLog() {
  logLoading = true;
  try { logV = await api(`/api/planter/compare?${plSpanQuery(plSpanRange(logSpan))}`); logStale = false; }
  catch (e) { notice(esc(e.message), "error"); logStale = false; }
  logLoading = false;
  render();
}
async function loadJourney() {
  if (!plJourneyId) return;
  jLoading = true;
  try { jData = await api(`/api/planter/journey?id=${encodeURIComponent(plJourneyId)}`); }
  catch (e) { notice(esc(e.message), "error"); plCloseJourney(); }
  jLoading = false;
  render();
}

// Sends one change; the server answers with the whole updated view.
async function cmpAct(body, ok) {
  try {
    cmp = await api("/api/planter/compare", { ...body, span: plSpanRange(cmpSpan) });
    cmpRev = S?.planter?.rev ?? null;
    logStale = true;
    if (ok) plFlash(ok);
    if (plJourneyOpen()) await loadJourney();
    render();
    return true;
  } catch (e) {
    const msg = plServerMsg(e.message);
    if (plModalState && $("#pl-merr")) plModalError(msg); else notice(esc(msg), "error");
    return false;
  }
}
// The server is older than this page (Commune was left running while it was updated): it doesn't know the new
// kinds of records. Say how to fix it instead of "Unknown kind of record".
const plServerMsg = m => /^Unknown (kind of record|action)$/.test(m)
  ? "Commune needs a restart to save this: it's still running an older version. Close Commune, start it again, then try again. Nothing was saved."
  : m;

// ---------------------------------------------------------------- tabs
function plGoTab(t) {
  plTab = t;
  plStore.set("commune.plTab", t);
  render();
}
function renderPlTabs() {
  const shown = plTab;
  $$("#pl-tabs [data-pltab]").forEach(b => {
    const on = b.dataset.pltab === shown;
    b.setAttribute("aria-selected", on); b.setAttribute("aria-pressed", on); b.tabIndex = on ? 0 : -1;
  });
  $("#pl-water").hidden = plTab !== "water";
  $("#pl-compare").hidden = plTab !== "compare";
  $("#pl-log").hidden = plTab !== "log";
  const btns = LOG_KINDS.map(([k, l]) => `<button type="button" class="pl-logbtn" data-log="${k}">${l}</button>`).join("");
  if (changed("plLogBtns", btns)) $$("[data-logbtns]").forEach(d => { d.innerHTML = btns; });
}

// ---------------------------------------------------------------- Compare & impact
function renderPlCompare() {
  const seg = [["ytd", "Year to date"], ["all", "All time"]].map(([k, l]) => `<button type="button" data-cspan="${k}" aria-pressed="${cmpSpan === k}"><b>${l}</b></button>`).join("");
  if (changed("cmpSpan", seg)) $("#cmp-span").innerHTML = seg;
  if (!cmp) {
    const m = cmpErr ? `<div class="notice error">${esc(cmpErr)}</div>` : `<p class="empty">Loading the comparison…</p>`;
    if (changed("cmpMsg", m)) $("#cmp-msg").innerHTML = m;
    return;
  }
  if (changed("cmpMsg", "")) $("#cmp-msg").innerHTML = "";
  const M = cmp.metrics;
  if (!M.cats.some(c => c.id === cmpCat)) cmpCat = M.cats[0].id;
  const chips = M.cats.map(c => `<button type="button" class="chip" data-ccat="${c.id}" aria-pressed="${c.id === cmpCat}">${esc(c.label)}</button>`).join("");
  if (changed("cmpCats", chips)) $("#cmp-cats").innerHTML = chips;
  const all = M.rows.filter(r => r.cat === cmpCat), rows = plTen("impact", all);
  const html = `<div class="pl-scroll-x"><table class="pl-table pl-stripe"><thead><tr><th scope="col">Measure</th><th scope="col" class="r">${esc(cmpBedName("auto"))}</th>
      <th scope="col" class="r">${esc(cmpBedName("manual"))}</th><th scope="col">Better</th><th scope="col">Comes from</th></tr></thead><tbody>
      ${rows.map(r => `<tr data-row="${r.id}"><th scope="row" title="${esc(r.label)}">${esc(r.name)}${r.auto == null && r.manual == null && !r.shared ? `<small class="muted">Needs: ${esc(r.needs)}</small>` : ""}</th>
        <td class="r ${r.winner === "auto" ? "best" : ""}">${cmpVal(r, "auto")}</td><td class="r ${r.winner === "manual" ? "best" : ""}">${r.shared ? cmpVal(r, "auto") : cmpVal(r, "manual")}</td>
        <td>${plBetter(r)}</td><td class="muted">${CMP_SOURCE[r.source] || ""}</td></tr>`).join("")}</tbody></table></div>${plMoreBtn("impact", all.length)}`;
  if (changed("cmpImpact", [html])) $("#cmp-impact").innerHTML = html;
  renderPlResults(M);
}
function plBetter(r) {
  if (r.shared) return `<span class="pill">Same weather</span>`;
  if (r.winner === "auto") return `<span class="pill on-soft">Auto</span>`;
  if (r.winner === "manual") return `<span class="pill">Normal</span>`;
  if (r.winner === "tie") return `<span class="pill">Tie</span>`;
  return "";
}

// Results: what changed, from the very same rows. Each group folds; the first starts open.
function plResultText(x) {
  const signed = x.diff == null ? null : `${x.diff > 0 ? "+" : x.diff < 0 ? "−" : ""}${cmpFmt(Math.abs(x.diff), x.unit)}`;
  const name = x.name.replace(/^[A-Z](?![A-Z])/, c => c.toLowerCase());
  if (x.diff == null) return { big: x.of?.auto != null ? `${fmtNum(x.mine)} of ${fmtNum(x.of.auto)}` : cmpFmt(x.mine, x.unit),
    text: x.vs.startsWith("same") ? `${name} (${x.vs})` : `${name} (nothing to compare ${x.vs} yet)` };
  return { big: signed, text: `${name}: ${cmpFmt(x.mine, x.unit)} vs ${cmpFmt(x.other, x.unit)} ${x.vs}` };
}
function renderPlResults(M) {
  const open = plOpenState().results || [M.cats[0].id];
  const body = M.cats.map(c => {
    const xs = M.results.filter(x => x.cat === c.id), on = open.includes(c.id);
    return `<div class="pl-rgroup" data-rgroup="${c.id}">
      <button type="button" class="pl-rhead" data-rtoggle="${c.id}" aria-expanded="${on}"><span>${esc(c.label)} <span class="pl-rcount">· ${plural(xs.length, "measure", "measures")}</span></span>${PL_CHEVRON(on)}</button>
      ${on ? xs.length ? `<div class="pl-stats">${xs.map(x => { const t = plResultText(x); return `<div class="pl-stat"><b>${esc(t.big)}</b><span>${esc(t.text)}</span></div>`; }).join("")}</div>`
        : `<p class="small">Nothing to show yet. These fill in as you log and the planter reports.</p>` : ""}
    </div>`;
  }).join("");
  const per = M.period.from === M.period.to ? M.period.from : `${plShortDate(M.period.from)} – ${plShortDate(M.period.to)}`;
  const html = `<h3>Results</h3><p class="pl-rlead">What the auto planter changed compared with the normal garden, ${esc(per)}. Worked out from the sensors, your log and the family check-ins.</p>${body}`;
  if (changed("cmpResults", [html])) $("#cmp-results").innerHTML = html;
}

// ---------------------------------------------------------------- Log
function renderPlLog() {
  const views = [["metrics", "Metrics log"], ["changes", "Changelog"]].map(([k, l]) => `<button type="button" data-lview="${k}" aria-pressed="${logView === k}"><b>${l}</b></button>`).join("");
  if (changed("logViews", views)) $("#log-views").innerHTML = views;
  $("#log-metrics").hidden = logView !== "metrics";
  $("#log-changes").hidden = logView !== "changes";
  const spans = LOG_SPANS.map(([k, l]) => `<button type="button" data-lspan="${k}" aria-pressed="${logSpan === k}">${l}</button>`).join("");
  if (changed("logSpan", spans)) $("#log-span").innerHTML = spans;
  $("#log-dates").hidden = logSpan !== "pick";
  renderPlSensorTiles();
  if (cmp) renderPlEmails();
  if (cmp) renderPlChanges();
  if ((!logV || logStale) && !logLoading && cmp) loadLog();
  if (!logV) return;
  const M = logV.metrics;
  if (changed("logPeriod", M.period)) $("#log-period").textContent = `${M.period.from} to ${M.period.to} (${plDays(M.period.days)}). This is what Download report saves.`;
  const cats = [{ id: "all", label: "All" }, ...M.cats, { id: "results", label: "Results" }];
  const chips = cats.map(c => `<button type="button" class="chip" data-lcat="${c.id}" aria-pressed="${logCat === c.id}">${esc(c.label)}</button>`).join("");
  if (changed("logCats", chips)) $("#log-cats").innerHTML = chips;
  const catName = Object.fromEntries(M.cats.map(c => [c.id, c.label]));
  const rows = [];
  if (logCat !== "results") M.rows.filter(r => logCat === "all" || r.cat === logCat).forEach(r => rows.push(`<tr data-mrow="${r.id}"><td class="muted">${esc(catName[r.cat])}</td>
      <th scope="row" title="${esc(r.label)}">${esc(r.name)}</th><td class="r">${cmpVal(r, "auto")}</td><td class="r">${r.shared ? cmpVal(r, "auto") : cmpVal(r, "manual")}</td>
      <td class="r">${r.cat === "household" ? cmpFmt(r.baseline, r.unit) : "–"}</td><td>${plBetter(r)}</td><td class="muted">${CMP_SOURCE[r.source] || ""}</td></tr>`));
  if (logCat === "all" || logCat === "results") M.results.forEach(x => { const t = plResultText(x); rows.push(`<tr data-mrow="result-${x.id}"><td class="muted">Results · ${esc(catName[x.cat])}</td>
      <th scope="row">${esc(x.name)}</th><td class="r">${esc(t.big)}</td><td class="r">${x.other == null ? "–" : cmpFmt(x.other, x.unit)}</td><td class="r">–</td><td>${esc(x.vs)}</td><td class="muted">Calculated</td></tr>`); });
  const total = rows.length;
  const table = `<table class="pl-table pl-stripe"><thead><tr><th scope="col">Group</th><th scope="col">Measure</th><th scope="col" class="r">${esc(cmpBedName("auto"))}</th>
      <th scope="col" class="r">${esc(cmpBedName("manual"))}</th><th scope="col" class="r">Before the garden</th><th scope="col">Better</th><th scope="col">Comes from</th></tr></thead>
      <tbody>${plTen("metrics", rows).join("")}</tbody></table>${plMoreBtn("metrics", total)}`;
  if (changed("logTable", [table])) $("#log-table").innerHTML = table;
  const cnt = plural(total, "measure", "measures");
  if (changed("logCount", cnt)) $("#log-count").textContent = cnt;
}

// The changelog: newest first, ten at a time.
function renderPlChanges() {
  const all = cmp.changelog;
  const list = plTen("changes", all);
  const html = all.length ? `<ul class="pl-changes">${list.map(c => `<li data-change="${esc(c.key)}">
      <span class="muted">${esc(plShortDate(c.date))}</span><span><span class="pill ${c.kind === "loss" || c.kind === "sighting" ? "warn" : c.kind === "harvest" || c.kind === "planting" || c.kind === "resolved" ? "on-soft" : ""}">${esc(c.kindLabel)}</span></span>
      <span><b>${esc(c.text)}</b><br><small class="muted">${c.zone ? `${zoneTag(c.zone)} · ${esc(String(c.where || "").split(" · ").pop())}` : esc(c.where || "")}</small></span>
      <span class="row-actions">${c.record ? `<button type="button" class="btn small" data-cedit="${esc(c.record)}" data-id="${esc(c.rid)}">Edit</button>
        <button type="button" class="btn small ghost danger" data-cdel="${esc(c.record)}" data-id="${esc(c.rid)}">Delete</button>` : ""}</span></li>`).join("")}</ul>
      ${plMoreBtn("changes", all.length)}`
    : `<p class="empty">Nothing logged yet.</p>`;
  if (changed("logList", [html])) $("#log-list").innerHTML = html;
  const cnt = plural(all.length, "entry", "entries");
  if (changed("logChangeCount", cnt)) $("#log-change-count").textContent = cnt;
}

const plCirc = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const PL_SENSORS = [
  ["Soil moisture", "Each zone, at every reading", ["M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z"]],
  ["Soil & air temperature", "For safe soil and hot or freezing days", ["M10 4a2 2 0 0 1 4 0v10a4 4 0 1 1-4 0z", "M12 9v8"]],
  ["Water used", "Every automatic watering", ["M3 7h9a3 3 0 0 1 3 3v2", "M6 7V4h4v3", "M15 15c0 1.5-1.5 2.5-1.5 3.5a1.5 1.5 0 0 0 3 0c0-1-1.5-2-1.5-3.5z"]],
  ["Sun & battery", "Days on sun power, skipped waterings", [plCirc(12, 12, 4), "M12 2v2", "M12 20v2", "M2 12h2", "M20 12h2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"]],
  ["Planter running", "From how often it reports in", ["M3 12h4l3-7l4 14l3-7h4"]]];
const PL_CALCS = [
  ["Extra weeks of harvest", "Harvests outside your frost dates", ["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4"]],
  ["Family meals' worth", "Pounds ÷ (vegetables a person a meal × family size)", [plCirc(12, 12, 8), plCirc(12, 12, 4)]],
  ["Where a plant should be", "Days since planting vs. the usual pace", ["M12 21v-8", "M12 13c0-4-3-6-7-6c0 4 3 6 7 6z", "M12 13c0-4 3-6 7-6c0 4-3 6-7 6z"]],
  ["Rainwater share", "Rainwater ÷ all water used", ["M7 15a4 4 0 0 1 0-8a5 5 0 0 1 9.6-1A4 4 0 0 1 17 15z", "M8 18l-1 3", "M12 18l-1 3", "M16 18l-1 3"]],
  ["Cost per lb", "Money spent ÷ pounds grown", ["M3 12V4h8l10 10-8 8z", plCirc(7.5, 7.5, 1.5)]],
  ["Months to pay for itself", "Planter cost ÷ monthly food and work savings", [plCirc(12, 12, 9), "M12 7v5l3 2"]],
  ["Total cost over the years", "Parts, supplies, repairs and water", ["M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z", "M4 7v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7", "M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5"]]];
function renderPlSensorTiles() {
  const tiles = list => list.map(([t, how, paths]) => `<div class="pl-itile"><span class="pl-iic"><svg viewBox="0 0 24 24" aria-hidden="true">${paths.map(d => `<path d="${d}"/>`).join("")}</svg></span><b>${esc(t)}</b><span class="small muted">${esc(how)}</span></div>`).join("");
  if (changed("logTiles", 1)) { $("#log-sensors").innerHTML = tiles(PL_SENSORS); $("#log-calc").innerHTML = tiles(PL_CALCS); }
}

const EM_WHAT = { both: "Metrics log and changelog", metrics: "Metrics log", changes: "Changelog" };
const EM_FREQ = { day: "Every day", week: "Every week", month: "Every month", year: "Every year", range: "Once, for dates I pick" };
function renderPlEmails() {
  const list = cmp.emails.map(e => `<div class="pl-email" data-email="${esc(e.id)}">
      <div class="pl-head"><b>${esc(EM_WHAT[e.what])} · ${esc(e.freq === "range" ? `${e.from} to ${e.to}` : EM_FREQ[e.freq])}</b><span class="pill ${e.on ? "on-soft" : ""}">${e.on ? "On" : "Paused"}</span></div>
      <small class="muted">To ${esc(e.addr)}. ${esc(e.next)}.</small>
      <div class="row-actions"><button type="button" class="btn small" data-etoggle="${esc(e.id)}">${e.on ? "Pause" : "Turn on"}</button>
        <button type="button" class="btn small ghost danger" data-edel="${esc(e.id)}" aria-label="Delete this email report">Delete</button></div></div>`).join("");
  const html = (list || `<p class="small muted">No email reports yet.</p>`)
    + (cmp.emailReady ? "" : `<p class="small warn-text">This computer has no email server set up yet, so reports wait here and go out once it has one (see the README, "Email reports").</p>`);
  if (changed("logEmails", [html])) $("#log-emails").innerHTML = html;
}

// ---------------------------------------------------------------- a plant's journey
function plOpenJourney(id) {
  plMoreOpen.diary = false;
  plJourneyId = id; jData = null; jView = "growth"; jSel = null;
  sigs.plJourney = null;
  $("#pl-jmodal").hidden = false;
  document.body.classList.add("pl-noscroll");
  render();
  $("#pl-jmodal .pl-jclose").focus();
  loadJourney();
}
const plJourneyOpen = () => !$("#pl-jmodal").hidden;
function plCloseJourney() {
  if (!plJourneyOpen()) return;
  $("#pl-jmodal").hidden = true;
  document.body.classList.remove("pl-noscroll");
  plJourneyId = null; jData = null;
  render();
}
function renderPlJourney() {
  if (!jData) { if (changed("plJourney", "loading")) $("#pl-journey").innerHTML = `<p class="empty">Loading the plant's journey…</p>`; return; }
  const J = jData, me = J.me, pa = J.partner;
  const color = zone => (typeof plZones === "function" && pl ? plZones().find(z => z.zone === zone)?.color : null) || (zone === pa?.zone ? "#c0622a" : "#2e7a64");
  const myColor = color(me.zone), paColor = pa ? color(pa.zone) : "#c0622a";
  const flow = J.stages;
  const idx = s => { let k = 0; flow.forEach((x, i) => { if (cmp.flow.indexOf(x) <= cmp.flow.indexOf(s)) k = i; }); return k; };
  const expDay = Object.fromEntries(J.pace.map(r => [r.stage, r.day]));
  const at = s => me.history.find(h => h.stage === s);
  const ai = idx(me.stage), ei = idx(me.expected);
  const note = ai < ei ? `Behind: should be ${CMP_STAGE[me.expected].toLowerCase()} by now` : ai > ei ? `Ahead: usually ${CMP_STAGE[me.expected].toLowerCase()} by now` : "On track for its age";
  const stepper = flow.map((s, i) => {
    const h = at(s), cur = i === ai, passed = i < ai, e = expDay[s];
    let sub = "";
    if (h && i > 0) sub = h.day < e ? `${plDays(e - h.day)} early` : h.day > e ? `${plDays(h.day - e)} late` : "right on time";
    else if (!h && !passed && !cur) sub = `usually day ${e}`;
    return `<button type="button" class="pl-stg ${cur ? "now" : h || passed ? "done" : ""}" data-stage="${s}" aria-label="Set ${esc(me.crop)} to ${CMP_STAGE[s]}">
      <span class="pl-stg-ic">${PL_STAGE_ICON[s] || PL_STAGE_ICON.adult}</span><b>${CMP_STAGE[s]}</b><span>${h ? `${plShortDate(h.date)} · day ${h.day}` : ""}</span><span>${cur ? (sub ? `now · ${sub}` : "now") : sub}</span></button>`;
  }).join("");
  const tiles = [["Age", plDays(me.age), `planted ${plShortDate(me.planted)}`],
    ["Plants alive", `${me.left} of ${me.count}`, me.losses.length ? `lost ${me.losses.map(l => `${l.count} to ${(CMP_CAUSE[l.cause] || l.cause).toLowerCase()}`).join(", ")}` : "none lost"],
    ["Harvested", `${fmtNum(me.lb)} lb`, me.firstHarvestDay != null ? `first on day ${me.firstHarvestDay}` : `usually ready ${plShortDate(me.expectedHarvest)}`],
    ["Soil just right", me.moistInRange != null ? `${Math.round(me.moistInRange)}%` : "–", "of days since planting"],
    ["Work", `${fmtNum(me.workHours)} h`, `in ${cmpBedName(me.bed).toLowerCase()} since planting`]]
    .map(([l, b, s]) => `<div class="card pl-tile"><span class="eyebrow">${l}</span><b>${esc(b)}</b><small class="muted">${esc(s)}</small></div>`).join("");
  const views = [["growth", "Growth"], ["moisture", "Moisture & temperature"], ["harvest", "Harvest"]];
  const title = { growth: "Growth vs. the usual pace", moisture: "Moisture and temperature since planting", harvest: "Harvest so far" }[jView];
  const short = { growth: "growth", moisture: "moisture and temperature", harvest: "harvest" }[jView];
  const imps = plImplications(J, note).filter(i => i.view === jView || i.view === "all");
  const diary = cmp.changelog.filter(c => c.pid === me.id || (!c.pid && ((c.zone && c.zone === me.zone) || (!c.zone && c.bed === me.bed))));
  const html = `<div class="pl-head pl-jhead"><div><span class="eyebrow">Plant journey</span><h3 class="pl-h1">${esc(me.crop)} · ${plural(me.left, "plant", "plants")}</h3>
      <p class="muted"><span class="pl-dot" style="background:${myColor}"></span>Zone ${me.zone ?? "–"} · ${esc(me.zoneName)} · ${esc(cmpBedName(me.bed))} · planted ${esc(plShortDate(me.planted))} (${plDays(me.age)} ago)</p></div>
      <div class="pl-jcmp"><small class="muted">Compared with</small><b>${pa ? `${esc(pa.crop)} · zone ${pa.zone ?? "–"} · ${esc(pa.zoneName)} (${esc(cmpBedName(pa.bed))})` : `No ${esc(me.crop.toLowerCase())} in the ${me.bed === "auto" ? "normal garden" : "auto planter"} yet`}</b></div></div>
    <section class="card"><div class="pl-head"><div><h3>Lifecycle</h3><p class="small muted">Click a stage to set where the plant is now.</p></div><span class="small muted" data-jnote>${esc(note)}</span></div>
      <div class="pl-stgs">${stepper}</div></section>
    <div class="pl-tiles">${tiles}</div>
    <div class="pl-cols2"><div class="pl-main">
      <section class="card"><div class="pl-head"><h3>${title}</h3><div class="seg" role="group" aria-label="Graph to show">${views.map(([k, l]) => `<button type="button" data-jview="${k}" aria-pressed="${jView === k}"><b>${l}</b></button>`).join("")}</div></div>
        ${plJourneyGraph(J, myColor, paColor)}</section>
      <section class="card"><h3>What this means: ${short}</h3><ul class="pl-imps">${imps.map(i => `<li><div class="pl-head"><b>${esc(i.title)}</b><span class="pill ${i.cls}">${esc(i.tag)}</span></div><span class="muted">${esc(i.text)}</span></li>`).join("")}</ul></section>
    </div><aside class="pl-side">
      <section class="card"><h3>Plant diary</h3><p class="small muted">Everything logged for this plant and its bed. Use the buttons on its box, or Log something, to add more.</p>
        ${diary.length ? `<ul class="pl-diary">${plTen("diary", diary).map(c => `<li><div class="pl-head"><b>${esc(c.text)}</b><span class="pill">${esc(c.kindLabel)}</span></div><small class="muted">${esc(plShortDate(c.date))}</small></li>`).join("")}</ul>${plMoreBtn("diary", diary.length)}` : `<p class="empty">Nothing logged yet.</p>`}</section>
    </aside></div>`;
  if (changed("plJourney", [html])) $("#pl-journey").innerHTML = html;
}
const PL_STAGE_ICON = Object.fromEntries(Object.entries({
  seed: ["M12 4c4 3 5 9 0 16c-5-7-4-13 0-16z"],
  sprout: ["M12 21v-8", "M12 13c0-4-3-6-7-6c0 4 3 6 7 6z", "M12 13c0-4 3-6 7-6c0 4-3 6-7 6z"],
  seedling: ["M12 21V8", "M12 16c-3 0-6-2-6-5c3 0 6 2 6 5z", "M12 12c3 0 6-2 6-5c-3 0-6 2-6 5z"],
  sapling: ["M12 22V5", "M8 22h8", "M12 15c-3 0-6-2-6-6c3 0 6 2 6 6z", "M12 11c3 0 6-2 6-6c-3 0-6 2-6 6z"],
  adult: ["M12 22v-6", "M8 22h8", plCirc(8.5, 11, 4), plCirc(15.5, 11, 4), plCirc(12, 6.5, 4)],
  flowering: ["M12 22v-8", plCirc(12, 4.5, 2.5), plCirc(12, 11.5, 2.5), plCirc(8.5, 8, 2.5), plCirc(15.5, 8, 2.5)],
  fruiting: ["M12 3v4", "M12 7c-2 0-4 1-5 3", "M12 7c2 0 4 1 5 2", plCirc(8, 15, 4), plCirc(16, 14, 3.5)],
  harvesting: ["M3 10h18", "M5 10l2 10h10l2-10", "M8 10l4-6l4 6"],
}).map(([k, ps]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${ps.map(d => `<path d="${d}"/>`).join("")}</svg>`]));

function plJourneyGraph(J, myColor, paColor) {
  const me = J.me, pa = J.partner, H = 210;
  const avail = $("#pl-journey").clientWidth || 1200, W = Math.max(360, Math.round((avail >= 900 ? avail - 340 : avail) - 44)), R = W - 20;
  const maxDay = Math.max((J.pace.find(r => r.stage === "harvesting")?.day || 60) + 10, me.age + 5, pa ? pa.age + 5 : 0);
  const X = d => (80 + d / maxDay * (R - 90)).toFixed(1);
  const xl = []; for (let d = 0; d <= maxDay; d += Math.max(7, Math.round(maxDay / 6 / 7) * 7)) xl.push(`<text x="${X(d)}" y="204" class="pl-axis" text-anchor="middle">day ${d}</text>`);
  const legend = items => `<div class="pl-legend small">${items.map(([l, c, dash, help]) => `<span><svg class="pl-swatch" viewBox="0 0 24 8" aria-hidden="true"><line x1="0" y1="4" x2="24" y2="4" stroke="${c}" stroke-width="3" stroke-dasharray="${dash || "none"}"/></svg>${esc(l)}${help || ""}</span>`).join("")}</div>`;
  if (jView === "growth") {
    const n = J.stages.length, Y = i => (180 - i * 160 / Math.max(n - 1, 1)).toFixed(1);
    const sIdx = s => { let k = 0; J.stages.forEach((x, i) => { if (cmp.flow.indexOf(x) <= cmp.flow.indexOf(s)) k = i; }); return k; };
    const steps = (hist, end) => { const pts = []; let prev = 0; hist.forEach((h, k) => { const i = sIdx(h.stage); if (k > 0) pts.push(`${X(h.day)},${Y(prev)}`); pts.push(`${X(h.day)},${Y(i)}`); prev = i; }); pts.push(`${X(end)},${Y(prev)}`); return pts.join(" "); };
    const usual = steps(J.pace.map(r => ({ stage: r.stage, day: r.day })), maxDay);
    let svg = J.stages.map((s, i) => `<line x1="80" x2="${R}" y1="${Y(i)}" y2="${Y(i)}" class="pl-grid"/><text x="0" y="${Number(Y(i)) + 4}" class="pl-axis">${CMP_STAGE[s]}</text>`).join("") + xl.join("");
    svg += `<line x1="${X(me.age)}" x2="${X(me.age)}" y1="14" y2="184" stroke="#363c3a" stroke-dasharray="2 3"/><text x="${X(me.age)}" y="11" class="pl-axis" text-anchor="middle">today</text>`;
    svg += `<polyline data-jline="usual" fill="none" stroke="#a9b4b0" stroke-width="2" stroke-dasharray="6 5" points="${usual}"/>`;
    if (pa) svg += `<polyline data-jline="partner" fill="none" stroke="${paColor}" stroke-width="2.5" points="${steps(pa.history, pa.age)}"/>`;
    svg += `<polyline data-jline="me" fill="none" stroke="${myColor}" stroke-width="3.5" points="${steps(me.history, me.age)}"/>`;
    return legend([[`This one (zone ${me.zone ?? "–"})`, myColor], ...(pa ? [[`Zone ${pa.zone ?? "–"} · ${pa.zoneName}`, paColor]] : []),
      ["Usual pace", "#a9b4b0", "6 5", `<button type="button" class="pl-q" data-open="pace" data-crop="${esc(me.crop)}" aria-label="What is the usual pace? Change it">?</button>`]])
      + `<svg class="pl-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Growth stage by days since planting">${svg}</svg>
      <p class="small muted">Higher line = further along. Both plantings are lined up by days since planting, so a later planting still compares fairly.</p>`;
  }
  if (jView === "moisture") {
    const S2 = [{ key: "me", label: `${me.zoneName || "This zone"} moisture (zone ${me.zone ?? "–"})`, color: myColor, pct: true, pts: me.moisture },
      ...(pa ? [{ key: "partner", label: `${pa.zoneName || "Other zone"} moisture (zone ${pa.zone ?? "–"})`, color: paColor, pct: true, pts: pa.moisture }] : []),
      { key: "soil", label: "Soil temperature", color: PL_SOIL, dash: "2 4", pts: J.soilTemp }, { key: "air", label: "Outside air temperature", color: PL_AIR, dash: "8 4", pts: J.airTemp }];
    const pick = jSel ?? new Set(["me", "partner"]), any = pick.size > 0;
    const md = Math.max(me.age, 1), X2 = d => (40 + d / md * (W - 100)).toFixed(1), Y = v => (180 - v * 1.6).toFixed(1), YF = f => (180 - (f - 40) / 60 * 160).toFixed(1);
    let svg = `<rect x="40" width="${W - 100}" y="${Y(J.moistureHigh)}" height="${(J.moistureHigh - J.moistureLow) * 1.6}" fill="#e1f3eb"/>`;
    svg += [0, 50, 100].map(v => `<text x="0" y="${Number(Y(v)) + 4}" class="pl-axis">${v}%</text>`).join("") + [40, 70, 100].map(f => `<text x="${W - 54}" y="${Number(YF(f)) + 4}" class="pl-axis">${f}°F</text>`).join("");
    svg += `<text x="40" y="204" class="pl-axis">planted ${esc(plShortDate(me.planted))}</text><text x="${W - 60}" y="204" class="pl-axis" text-anchor="end">today</text>`;
    S2.forEach(s => { if (!s.pts.length) return; const on = pick.has(s.key);
      svg += `<polyline data-jline="${s.key}" fill="none" stroke="${s.color}" stroke-width="${on ? 3 : 2}" stroke-dasharray="${s.dash || "none"}" opacity="${!any || on ? 1 : 0.12}" points="${s.pts.map(p => `${X2(p.day)},${s.pct ? Y(p.value) : YF(p.value)}`).join(" ")}"/>`; });
    const chips = `<div class="chips" role="group" aria-label="Lines to highlight">${S2.map(s => `<button type="button" class="chip" data-jsel="${s.key}" aria-pressed="${pick.has(s.key)}"><svg class="pl-swatch" viewBox="0 0 24 8" aria-hidden="true"><line x1="0" y1="4" x2="24" y2="4" stroke="${s.color}" stroke-width="3" stroke-dasharray="${s.dash || "none"}"/></svg>${esc(s.label)}</button>`).join("")}</div>`;
    const none = S2.every(s => !s.pts.length);
    return chips + (none ? `<p class="empty">No readings since this was planted yet.</p>` : `<svg class="pl-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Soil moisture and temperatures since planting">${svg}</svg>`)
      + `<p class="small muted">Green band = just right (${J.moistureLow}–${J.moistureHigh}%). Click a name to make its line stand out; click again to let it go. Moisture uses the left scale, temperatures the right.</p>`;
  }
  const top = Math.max(me.lb || 0, pa?.lb || 0, 1), HY = lb => (180 - lb / top * 160).toFixed(1);
  const cum = h => { let t = 0; const pts = [`${X(0)},180`]; h.harvests.forEach(x => { pts.push(`${X(x.day)},${HY(t)}`); t += x.lb; pts.push(`${X(x.day)},${HY(t)}`); }); pts.push(`${X(h.age)},${HY(t)}`); return pts.join(" "); };
  if (!me.lb && !pa?.lb) return `<p class="empty">No harvest yet. ${esc(me.crop)} is usually ready about ${esc(plShortDate(me.expectedHarvest))}.</p>`;
  let svg = `<text x="0" y="24" class="pl-axis">${fmtNum(top)} lb</text><text x="0" y="104" class="pl-axis">${fmtNum(top / 2)} lb</text><text x="0" y="184" class="pl-axis">0 lb</text>`
    + [20, 100, 180].map(y => `<line x1="80" x2="${R}" y1="${y}" y2="${y}" class="pl-grid"/>`).join("") + xl.join("");
  if (pa) svg += `<polyline data-jline="partner" fill="none" stroke="${paColor}" stroke-width="3" points="${cum(pa)}"/>`;
  svg += `<polyline data-jline="me" fill="none" stroke="${myColor}" stroke-width="3" points="${cum(me)}"/>`;
  return legend([[`This one (zone ${me.zone ?? "–"})`, myColor], ...(pa ? [[`Zone ${pa.zone ?? "–"} · ${pa.zoneName}`, paColor]] : [])])
    + `<svg class="pl-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Pounds harvested since planting">${svg}</svg><p class="small muted">Adds up every harvest logged for it, by days since planting.</p>`;
}

// "between 66 and 71°F", or "about 70°F" when it barely moved.
const plSpan = vs => { const lo = Math.round(Math.min(...vs)), hi = Math.round(Math.max(...vs)); return lo === hi ? `about ${lo}°F` : `between ${lo} and ${hi}°F`; };
// What the graph shows, in plain words: each note belongs to the graph it's about.
function plImplications(J, note) {
  const me = J.me, pa = J.partner, out = [];
  const bedOf = x => x.bed === "auto" ? "auto" : "manual";
  const tag = winMe => winMe == null ? ["Too early", ""] : ((winMe ? bedOf(me) : bedOf(pa)) === "auto" ? ["Planter ahead", "on-soft"] : ["Garden ahead", "warn"]);
  out.push({ view: "growth", title: "Against the usual pace", text: `${note}. ${me.crop} usually starts harvesting about day ${J.pace.find(r => r.stage === "harvesting")?.day} (${plShortDate(me.expectedHarvest)}). Use the ? next to "Usual pace" if it grows faster or slower where you live.`,
    tag: note.startsWith("Behind") ? "Behind" : note.startsWith("Ahead") ? "Ahead" : "On track", cls: note.startsWith("Behind") ? "warn" : "on-soft" });
  if (!pa) {
    out.push({ view: "all", title: "Nothing to compare with yet", text: `Add ${me.crop.toLowerCase()} to a zone set up as the ${me.bed === "auto" ? "normal garden" : "auto planter"} to see how the two do side by side.`, tag: "Waiting", cls: "" });
  } else {
    const common = [...J.stages].reverse().find(s => s !== "seed" && me.history.some(h => h.stage === s) && pa.history.some(h => h.stage === s));
    if (common) {
      const d = pa.history.find(h => h.stage === common).day - me.history.find(h => h.stage === common).day;
      const [t, c] = tag(d === 0 ? null : d > 0);
      out.push({ view: "growth", title: "Growth speed", text: d === 0 ? `Both reached ${CMP_STAGE[common].toLowerCase()} on the same day of their life.`
        : `This one reached ${CMP_STAGE[common].toLowerCase()} ${plDays(Math.abs(d))} ${d > 0 ? "sooner" : "later"} than in zone ${pa.zone ?? "–"}. ${d > 0 ? "Faster growth means food reaches the table sooner and the bed can be replanted sooner." : "Slower growth pushes the first harvest back."}`, tag: d === 0 ? "Even" : t, cls: d === 0 ? "" : c });
    }
    const pm = me.left / me.count, pp = pa.left / pa.count;
    const [t1, c1] = tag(pm === pp ? null : pm > pp);
    out.push({ view: "growth", title: "Survival", text: `${me.left} of ${me.count} alive here; ${pa.left} of ${pa.count} in zone ${pa.zone ?? "–"}. Every plant lost is food a family doesn't get.`, tag: pm === pp ? "Even" : t1, cls: pm === pp ? "" : c1 });
    const [t2, c2] = tag(me.waterGal === pa.waterGal ? null : me.waterGal < pa.waterGal);
    const wpl = x => x.lb ? x.waterGal / x.lb : null;
    out.push({ view: "moisture", title: "Water", text: wpl(me) != null && wpl(pa) != null ? `${fmtNum(wpl(me))} gal per pound here vs ${fmtNum(wpl(pa))} gal in zone ${pa.zone ?? "–"}.`
      : `${fmtNum(me.waterGal)} gal used here vs ${fmtNum(pa.waterGal)} gal in zone ${pa.zone ?? "–"} so far. Water per pound shows once both are harvested.`, tag: me.waterGal === pa.waterGal ? "Even" : t2, cls: me.waterGal === pa.waterGal ? "" : c2 });
    if (me.moistInRange != null && pa.moistInRange != null) { const [t3, c3] = tag(me.moistInRange === pa.moistInRange ? null : me.moistInRange > pa.moistInRange);
      out.push({ view: "moisture", title: "Growing conditions", text: `Soil moisture was just right on ${Math.round(me.moistInRange)}% of days here vs ${Math.round(pa.moistInRange)}%. Pests or mold seen ${me.pests} vs ${pa.pests} times. Steady moisture usually means less stress and fewer losses.`, tag: t3, cls: c3 }); }
    if (me.lb || pa.lb) { const [t4, c4] = tag((me.perPlant ?? 0) === (pa.perPlant ?? 0) ? null : (me.perPlant ?? 0) > (pa.perPlant ?? 0));
      out.push({ view: "harvest", title: "Food grown", text: `${fmtNum(me.lb)} lb here (${fmtNum(me.perPlant ?? 0)} lb a plant) vs ${fmtNum(pa.lb)} lb (${fmtNum(pa.perPlant ?? 0)} lb a plant). That's about ${fmtNum(me.meals)} vs ${fmtNum(pa.meals)} family meals' worth so far.`, tag: t4, cls: c4 }); }
    else out.push({ view: "harvest", title: "Food grown", text: `No harvest yet in either bed. ${me.crop} is usually ready about ${plShortDate(me.expectedHarvest)}.`, tag: "Too early", cls: "" });
    const [t5, c5] = tag(me.workHours === pa.workHours ? null : me.workHours < pa.workHours);
    out.push({ view: "harvest", title: "Work", text: `${fmtNum(me.workHours)} h of work in this bed since planting vs ${fmtNum(pa.workHours)} h. Time saved is time a family can spend elsewhere.`, tag: me.workHours === pa.workHours ? "Even" : t5, cls: me.workHours === pa.workHours ? "" : c5 });
  }
  const soil = J.soilTemp.map(p => p.value), air = J.airTemp.map(p => p.value);
  if (soil.length || air.length) out.push({ view: "moisture", title: "Temperature", tag: "Same weather", cls: "",
    text: `${soil.length ? `The soil stayed ${plSpan(soil)}` : "No soil temperature yet"}${air.length ? ` while the outside air was ${plSpan(air)}` : ""}. Both beds get the same weather.` });
  if (me.lb && me.firstHarvestDay != null) { const perMonth = me.lb / Math.max(me.age - me.firstHarvestDay, 1) * 30;
    out.push({ view: "harvest", title: "For families", text: `At this pace it grows about ${fmtNum(perMonth)} lb a month, or ${fmtNum(perMonth / Math.max(me.lb / Math.max(me.meals, 0.01), 0.01))} family meals' worth.`, tag: "Food", cls: "on-soft" }); }
  return out;
}

// ---------------------------------------------------------------- pop-ups
// One dialog for every form. spec: {title, intro, warn, body (fields html), submitLabel, onSubmit(form) -> true when done, extra}
function plModal(spec) {
  plModalState = { ...spec, opener: document.activeElement };
  const d = $("#pl-dialog");
  d.innerHTML = `<div class="pl-head"><h3 id="pl-modal-title">${esc(spec.title)}</h3><button type="button" class="icon-btn" data-mclose aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    ${spec.intro ? `<p class="muted">${esc(spec.intro)}</p>` : ""}${spec.introHtml || ""}${spec.warn ? `<div class="notice warn">${esc(spec.warn)}</div>` : ""}
    <form id="pl-mform" class="pl-mform" autocomplete="off" novalidate>${spec.body}
      <div class="notice error" id="pl-merr" hidden></div>
      ${spec.extra || ""}
      ${spec.feeds ? `<p class="small muted"><b>Feeds:</b> ${esc(spec.feeds)}</p>` : ""}
      <div class="row-actions pl-mbtns">${spec.more || ""}<button type="button" class="btn" data-mclose>Cancel</button>${spec.submitLabel === false ? "" : `<button type="submit" class="btn primary">${esc(spec.submitLabel || "Save")}</button>`}</div>
    </form>`;
  $("#pl-modal").hidden = false;
  (d.querySelector("input:not([type=hidden]), select, textarea") || d.querySelector("button")).focus();
  if (spec.init) spec.init(d);
}
function plCloseModal() {
  const op = plModalState?.opener;
  plModalState = null;
  $("#pl-modal").hidden = true;
  $("#pl-dialog").innerHTML = "";
  if (op && document.contains(op)) op.focus();
}
function plModalError(msg) { const e = $("#pl-merr"); if (e) { e.textContent = msg; e.hidden = !msg; } }

// What's missing or wrong in a pop-up, before it's sent: [[field element, what to do]], each shown in red on its field.
// A field can say: need (the message when it's left empty), min, max, gt (must be more than), pattern + bad, and
// step "1" for whole numbers. check(values) adds rules across fields, as [[field name, message]].
function plCheck(form, fields, check) {
  const errs = [], el = n => form.elements.namedItem(n);
  fields.forEach(f => {
    const e = el(f.name);
    if (!e || e instanceof RadioNodeList || ["hidden", "check"].includes(f.type) || e.closest("[hidden]")) return;
    const raw = String(e.value ?? "").trim(), label = `“${f.label.replace(/ \(optional\)$/, "")}”`;
    if (e.validity?.badInput) return errs.push([e, `Type a number for ${label}.`]);
    if (raw === "") { if (f.need) errs.push([e, f.need]); return; }
    if (f.type === "number") {
      const n = Number(raw);
      if (!Number.isFinite(n)) errs.push([e, `Type a number for ${label}.`]);
      else if (f.step === "1" && !Number.isInteger(n)) errs.push([e, f.bad || `Use a whole number for ${label}.`]);
      else if (f.gt != null && n <= f.gt) errs.push([e, f.bad || `${label} must be more than ${f.gt}.`]);
      else if (f.min != null && n < f.min) errs.push([e, f.bad || `${label} must be ${f.min} or more.`]);
      else if (f.max != null && n > f.max) errs.push([e, f.bad || `${label} must be ${f.max} or less.`]);
    } else if (f.pattern && !f.pattern.test(raw)) errs.push([e, f.bad]);
  });
  if (check) check(plRead(form, fields)).forEach(([n, m]) => { const e = el(n); if (e && !errs.some(x => x[0] === e)) errs.push([e, m]); });
  return errs;
}
// Marks the fields in red and says so next to Save. Returns true when there was something to fix.
function plShowErrors(errs) {
  if (!errs.length) return false;
  showFormErrors(errs);
  plModalError(`Can't save yet: fix ${errs.length === 1 ? "the field" : `the ${errs.length} fields`} marked in red.`);
  return true;
}

// Form fields: {name, label, type: text|number|date|month|select|check|hidden, options, value, step, min, today, hide}
function plField(f, val) {
  const v0 = val ?? f.value;
  if (f.type === "hidden") return `<input type="hidden" name="${f.name}" value="${esc(v0 ?? "")}">`;
  if (f.type === "check") return `<label class="pl-check" data-field="${f.name}"${f.hide ? " hidden" : ""}><input type="checkbox" name="${f.name}" ${v0 ? "checked" : ""}> ${esc(f.label)}</label>`;
  if (f.type === "select") {
    const opts = Array.isArray(f.options) ? f.options : Object.entries(f.options);
    const v = String(v0 ?? opts[0]?.[0] ?? "");
    return `<label data-field="${f.name}"${f.hide ? " hidden" : ""}>${esc(f.label)}<select name="${f.name}">${opts.map(([o, l]) => `<option value="${esc(o)}" ${String(o) === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  }
  const type = ["number", "date", "month"].includes(f.type) ? f.type : "text";
  const v = v0 ?? (f.today ? cmpToday() : f.type === "month" ? cmpToday().slice(0, 7) : "");
  return `<label data-field="${f.name}"${f.hide ? " hidden" : ""}>${esc(f.label)}<input type="${type}" name="${f.name}" value="${esc(v)}"${f.step ? ` step="${f.step}"` : ""}${f.min != null ? ` min="${f.min}"` : ""}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""}${type === "text" ? ` maxlength="${f.name === "notes" || f.name === "note" ? 500 : 80}"` : ""}></label>`;
}
function plRead(form, fields) {
  const out = {};
  fields.forEach(f => {
    const el = form.elements.namedItem(f.name);  // not elements[name]: a field called "item" would give elements.item()
    if (!el) return;
    if (f.type === "check") out[f.name] = el.checked;
    else if (f.type === "number") out[f.name] = el.value === "" ? null : Number(el.value);
    else out[f.name] = el.value;
  });
  return out;
}

const bedOpts = () => ({ auto: cmpBedName("auto"), manual: cmpBedName("manual") });
const zoneOf = p => p.zone || cmp.beds.find(b => b.bed === p.bed)?.zones[0] || null;
const plantLabel = p => `${p.crop} · ${zoneOf(p) ? `zone ${zoneOf(p)} · ` : ""}${cmpBedName(p.bed)} · planted ${plShortDate(p.planted)}`;
const plantOpts = (none) => [...(none ? [["", none]] : []), ...cmp.plantings.map(p => [p.id, plantLabel(p)])];
function plCropNames() {
  const names = [...(cmp.presets || []).map(p => p.name), ...Object.keys(cmp.crops).map(plCap), ...cmp.plantings.map(p => p.crop)];
  const seen = new Set();
  return names.filter(n => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

// The forms behind "Log something" and the buttons on each plant's box.
function plKind(kind, ctx = {}) {
  const p = ctx.pid ? cmp.plantings.find(x => x.id === ctx.pid) : null;
  const edit = ctx.edit ? cmp[REC_LIST[kind]].find(r => r.id === ctx.edit) : null;
  const dateF = (label = "Date", need = "Pick the date.") => ({ name: "date", label, type: "date", today: true, need });
  const notes = { name: "notes", label: "Notes", type: "text" };
  const bedF = { name: "bed", label: "Bed", type: "select", options: bedOpts(), value: p?.bed };
  const forP = p ? ` · ${p.crop}, ${zoneOf(p) ? `zone ${zoneOf(p)}` : cmpBedName(p.bed)}` : "";
  switch (kind) {
    case "harvest": return { title: `Harvest${forP}`, feeds: "Food per sq ft, days to first harvest, family meals' worth, cost per lb",
      fields: [...(p ? [] : [{ name: "planting", label: "From which planting", type: "select", options: plantOpts("None (type the crop)") },
        { name: "crop", label: "Crop (if not from a planting)", type: "text" }, bedF]), dateF("Date", "Pick the day it was picked."),
        { name: "lb", label: "Pounds picked", type: "number", step: "0.01", min: 0, gt: 0, need: "Type how many pounds were picked, like 1.5.", bad: "Pounds picked must be more than 0." }, notes],
      check: v => !p && !v.planting && !(v.crop || "").trim() ? [["crop", "Type the crop that was picked, or pick its planting above."]] : [],
      record: v => ({ ...v, planting: p ? p.id : v.planting }) };
    case "loss": return { title: `Plant loss${forP}`, feeds: "Plants that lived, hot and freezing days survived",
      fields: [...(p ? [] : [{ name: "id", label: "Which planting", type: "select", options: plantOpts(), need: "Pick which planting the plants were in." }]),
        { name: "count", label: "How many plants died", type: "number", step: "1", min: 1, need: "Type how many plants died, like 2.", bad: "Type a whole number of plants, 1 or more." },
        { name: "cause", label: "Why", type: "select", options: CMP_CAUSE }, dateF("Date", "Pick the day they died.")],
      action: v => ({ action: "loss", id: p ? p.id : v.id, count: v.count, cause: v.cause, date: v.date }), ok: "Loss recorded." };
    case "stage": {
      const target = ctx.stage, flow = cmp.flow;
      if (target && p) {
        const from = flow.indexOf(p.stage), to = flow.indexOf(target);
        return { title: `${p.crop}, ${zoneOf(p) ? `zone ${zoneOf(p)}` : cmpBedName(p.bed)}: ${CMP_STAGE[target]}`,
          intro: to > from ? `Mark it as ${CMP_STAGE[target].toLowerCase()}. Right now it's ${CMP_STAGE[p.stage].toLowerCase()}.` : to === from ? `It's already ${CMP_STAGE[target].toLowerCase()}. Save to change the day it got there.` : "",
          warn: to < from ? `This moves it back from ${CMP_STAGE[p.stage].toLowerCase()} to ${CMP_STAGE[target].toLowerCase()}. The dates for the later stages will be cleared.` : "",
          feeds: "Where each plant is vs. the usual pace, growth speed",
          fields: [{ name: "date", label: `When did it reach ${CMP_STAGE[target].toLowerCase()}?`, type: "date", today: true, need: `Pick the day it reached ${CMP_STAGE[target].toLowerCase()}.` },
            ...(target === "harvesting" ? [{ name: "lb", label: "Pounds picked so far (optional)", type: "number", step: "0.01", min: 0, bad: "Pounds can't be less than 0." }] : []),
            { name: "note", label: "Anything to note? (optional)", type: "text", placeholder: "like: leaves turning yellow" }],
          action: v => ({ action: "stage", id: p.id, stage: target, date: v.date, note: v.note }), after: v => v.lb > 0 ? { action: "add", kind: "harvest", record: { planting: p.id, date: v.date, lb: v.lb } } : null,
          ok: `${p.crop} is now ${CMP_STAGE[target].toLowerCase()}.` };
      }
      return { title: `Growth${forP}`, feeds: "Where each plant is vs. the usual pace, growth speed",
        fields: [...(p ? [] : [{ name: "id", label: "Which planting", type: "select", options: plantOpts(), need: "Pick which planting grew." }]),
          { name: "stage", label: "Stage it has reached", type: "select", options: (p ? p.stagesList : flow).map(s => [s, CMP_STAGE[s]]), value: p?.next || p?.stage },
          dateF("Date", "Pick the day it reached this stage."), { name: "note", label: "Anything to note? (optional)", type: "text" }],
        action: v => ({ action: "stage", id: p ? p.id : v.id, stage: v.stage, date: v.date, note: v.note }), ok: "Growth recorded." };
    }
    case "water": return { title: "Watering", feeds: "Water per lb of food, rainwater share, water bill saved",
      fields: [bedF, dateF("Date", "Pick the day it was watered."), { name: "gal", label: "Gallons", type: "number", step: "0.01", min: 0, gt: 0, need: "Type how many gallons, like 2.5.", bad: "Gallons must be more than 0." },
        { name: "source", label: "Water from", type: "select", options: CMP_SRC_W }, notes] };
    case "labor": return { title: "Work", feeds: "Work per week, minutes of work per pound",
      fields: [bedF, dateF("Date", "Pick the day the work was done."), { name: "minutes", label: "Minutes", type: "number", step: "1", min: 1, max: 1440, need: "Type how many minutes of work, like 30.", bad: "Type a whole number of minutes, from 1 to 1440 (a full day)." },
        { name: "task", label: "What you did", type: "select", options: CMP_TASK }, notes] };
    case "check": return { title: "Soil & water check", feeds: "pH in range, pests or mold found, standing water or algae found",
      fields: [bedF, dateF("Date", "Pick the day you checked."), { name: "moisture", label: "Soil moisture (%, from a meter)", type: "number", step: "1", min: 0, max: 100, bad: "Soil moisture is a whole number from 0 to 100." },
        { name: "soilTempF", label: "Soil temperature (°F)", type: "number", step: "0.1", min: -40, max: 140, bad: "Soil temperature must be from -40 to 140°F." },
        { name: "ph", label: "Soil pH", type: "number", step: "0.1", min: 0, max: 14, bad: "Soil pH goes from 0 to 14." },
        { name: "ec", label: "Soil EC (mS/cm)", type: "number", step: "0.01", min: 0, max: 20, bad: "Soil EC must be from 0 to 20." }, { name: "pests", label: "Saw pests", type: "check" },
        { name: "disease", label: "Saw mold, blight or disease", type: "check" }, { name: "waterChecked", label: "Looked at the stored water", type: "check" },
        { name: "algae", label: "Algae in the water", type: "check" }, { name: "larvae", label: "Mosquito larvae in the water", type: "check" },
        { name: "cleaned", label: "Cleaned the water drum or can", type: "check" }, notes] };
    case "cost": return { title: "Cost", feeds: "Cost per lb, total cost, months to pay for itself",
      fields: [bedF, dateF("Date", "Pick the day it was bought."), { name: "item", label: "What", type: "text", placeholder: "like: potting soil", need: "Type what was bought, like potting soil." },
        { name: "amount", label: "Cost ($)", type: "number", step: "0.01", min: 0, need: "Type how much it cost in dollars, like 12.50.", bad: "The cost can't be less than $0." },
        { name: "kind", label: "Kind", type: "select", options: CMP_COST }, { name: "lifespanYears", label: "Lasts how many years (hardware and parts)", type: "number", step: "0.5", min: 0.1, max: 50, bad: "Type how many years it lasts, from 0.5 to 50, or leave it empty." }, notes] };
    case "household": return { title: "Family check-in", feeds: "Skipped meals, store trips, food spending, days with no fresh produce",
      fields: [{ name: "label", label: "Family code (no names needed)", type: "text", placeholder: "like: F-03", need: "Type a code for the family, like F-03. No names needed." },
        { name: "month", label: "Month", type: "month", need: "Pick the month this check-in is for." },
        { name: "group", label: "That month the family", type: "select", options: CMP_GROUP }, { name: "people", label: "People in the family", type: "number", step: "1", min: 1, bad: "Type a whole number of people, 1 or more." },
        { name: "skippedMeals", label: "Meals skipped because of not enough food", type: "number", step: "1", min: 0 },
        { name: "storeTrips", label: "Trips to the store for food", type: "number", step: "1", min: 0 }, { name: "foodSpend", label: "Spent on food ($)", type: "number", step: "0.01", min: 0 },
        { name: "gardenMeals", label: "Meals made with garden food", type: "number", step: "1", min: 0 },
        { name: "daysNoProduce", label: "Days with no fresh fruit or vegetables", type: "number", step: "1", min: 0 },
        { name: "worried", label: "Worried food would run out before there was money to buy more", type: "check" }, notes],
      check: v => ["skippedMeals", "storeTrips", "foodSpend", "gardenMeals", "daysNoProduce"].every(k => v[k] == null)
        ? [["skippedMeals", "Fill in at least one number for the month, like meals skipped or trips to the store."]] : [] };
    case "sighting": {
      // From Garden identification (ctx.find: the name is fixed), a zone's box (ctx.zone), the Log buttons, or Edit.
      const zones = cmp.zones.length ? cmp.zones : [{ zone: 1, name: "Zone 1" }, { zone: 2, name: "Zone 2" }];
      // A find that still needs identifying (f.unknown) can be added too: its name is the best guess, and can be changed.
      const f = ctx.find, src = edit?.find || f;
      const finds = !f && !edit ? ((typeof pl !== "undefined" && pl?.gardenFinds) || []) : [];
      const kinds = Object.entries(CMP_SIGHT);
      if (f?.category === "plant" && !f.unknown) kinds.unshift([PL_GROWING, "Something I'm growing here"]);
      const nameNeed = "Type what you saw, like aphids or slugs. A best guess is fine.";
      return { title: f ? `Add ${f.name || "this find"} to a planter zone` : "Pest or visitor",
        intro: f?.unknown ? "It isn't identified yet, so type your best guess. It still counts in the Compare and Log tabs, and you can identify it later on Garden ID."
          : f ? "It counts in the Compare and Log tabs, for the bed the zone is in." : "",
        feeds: "Pests and animals spotted, mold or disease spotted, algae spotted, weeds, helpful visitors (Compare and Log), and the plant journey",
        fields: [{ name: "zone", label: "Which zone", type: "select", options: zones.map(x => [String(x.zone), `Zone ${x.zone} · ${x.name}${x.setup ? ` (${x.setup === "manual" ? "normal garden" : "auto planter"})` : ""}`]),
            value: String(ctx.zone || edit?.zone || zones[0].zone), need: "Pick the zone you saw it in." },
          ...(finds.length ? [{ name: "from", label: "Something from Garden ID (optional)", type: "select",
            options: [["", "None: type it below"], ...finds.map(g => [`${g.upload}/${g.entry}`, `${g.name} (${CMP_SIGHT_SHORT[g.kind]}${g.identified === false ? ", not identified yet" : ""})`])] }] : []),
          f && !f.unknown ? { name: "name", type: "hidden", value: f.name }
            : { name: "name", label: f ? "What do you think it is?" : "What did you see?", type: "text", placeholder: "like: aphids", value: f?.name || "", need: nameNeed },
          { name: "kind", label: "It's a", type: "select", options: kinds, value: f?.kind },
          { name: "count", label: "About how many", type: "number", step: "1", min: 1, value: 1, need: "Type about how many you saw, like 3.", bad: "Type a whole number, 1 or more." },
          { name: "date", label: "When", type: "date", today: true, need: "Pick the day you saw it." },
          { name: "planting", label: "On which plant (optional)", type: "select", options: plantOpts("Not on one plant") },
          { name: "findUpload", type: "hidden", value: src?.upload || "" }, { name: "findEntry", type: "hidden", value: src?.entry || "" },
          { name: "notes", label: "Notes", type: "text", placeholder: "like: under the kale leaves" }],
        record: v => ({ zone: Number(v.zone), name: (v.name || "").trim(), kind: v.kind, count: v.count, date: v.date, planting: v.planting,
          notes: v.notes, ...(v.findUpload ? { find: { upload: v.findUpload, entry: v.findEntry } } : {}) }) };
    }
    case "planting": {
      const zones = (cmp.zones.length ? cmp.zones : [{ zone: 1, name: "Zone 1" }, { zone: 2, name: "Zone 2" }]);
      const z = ctx.zone ? zones.find(x => x.zone === Number(ctx.zone)) : null;
      const countF = { name: "count", label: "How many plants", type: "number", step: "1", min: 1, need: "Type how many seeds or plants, like 4.", bad: "Type a whole number of plants, 1 or more." };
      if (edit) return { title: "Edit planting", fields: [{ name: "crop", label: "Crop", type: "text", need: "Type the crop, like lettuce or tomato." },
        { name: "zone", label: "Zone", type: "select", options: zones.map(x => [String(x.zone), `Zone ${x.zone} · ${x.name}`]), value: String(edit.zone || zoneOf(edit) || "") },
        countF, { name: "startedAs", label: "Started from", type: "select", options: { seed: "Seeds", seedling: "Seedlings (transplants)" } },
        { name: "planted", label: "Planted on", type: "date", need: "Pick the day it was planted." }, notes],
        record: v => ({ ...v, zone: Number(v.zone) }) };
      const finds = (typeof pl !== "undefined" && pl?.finds) || [];
      return { title: z ? `Add a crop to zone ${z.zone} · ${z.name}` : "New planting", feeds: "Every Harvest measure, and where each plant should be by now",
        fields: [...(z ? [] : [{ name: "zone", label: "Zone", type: "select", options: zones.map(x => [String(x.zone), `Zone ${x.zone} · ${x.name} (${x.setup === "manual" ? "normal garden" : "auto planter"})`]) }]),
          { name: "crop", label: "Crop", type: "select", options: [...plCropNames().map(n => [n, n]), [NEW_CROP, NEW_CROP]] },
          { name: "newCrop", label: "Name of the new crop", type: "text", placeholder: "like: Okra", hide: true },
          { ...countF, placeholder: "4" },
          { name: "startedAs", label: "Started from", type: "select", options: { seed: "Seeds", seedling: "Seedlings (transplants)" } },
          { name: "planted", label: "Planted on", type: "date", today: true, need: "Pick the day it was planted." },
          { name: "usePreset", label: "Set this zone's watering from the crop's preset, if it has one", type: "check", value: true },
          ...(finds.length ? [{ name: "find", label: "Link a plant your garden identifier found (optional)", type: "select", options: [["", "None"], ...finds.map(f => [`${f.upload}/${f.entry}`, f.name])] }] : []),
          notes],
        check: v => v.crop === NEW_CROP && !(v.newCrop || "").trim() ? [["newCrop", "Type the new crop's name, like Okra."]] : [],
        zone: z?.zone, presets: !!z };
    }
  }
  return null;
}

// Opens a log form. ctx: {pid} for one plant, {zone} to add a crop there, {stage} to set a stage, {edit: record id}.
async function plOpenLog(kind, ctx = {}) {
  if (!cmp) return;
  // New finds since the planter was loaded (an upload, the sample, one just identified): fetch them, so the pop-up's
  // "Something from Garden ID" list has them.
  if (kind === "sighting" && !ctx.find && !ctx.edit && pl && plFindsRev !== (S.field?.rev ?? null)) await loadPlanter();
  const k = plKind(kind, ctx);
  if (!k) return;
  const p = ctx.pid ? cmp.plantings.find(x => x.id === ctx.pid) : null;
  if (["loss", "stage"].includes(kind) && !p && !cmp.plantings.length) { notice("Add a planting first (Watering tab, + Add a crop).", "warn"); return; }
  const edit = ctx.edit ? cmp[REC_LIST[kind]].find(r => r.id === ctx.edit) : null;
  const body = `<div class="pl-mgrid">${k.fields.map(f => plField(f, edit ? edit[f.name] : undefined)).join("")}</div>`;
  plModal({
    title: edit && kind !== "planting" ? `Edit: ${k.title}` : k.title, intro: k.intro, warn: k.warn, feeds: k.feeds, body,
    fields: k.fields, check: k.check,
    submitLabel: edit ? "Save changes" : "Save",
    extra: k.presets ? `<div class="pl-head pl-psep"><span class="small muted" id="pl-preset-note"></span><button type="button" class="btn small" data-presets>Presets</button></div><div id="pl-presets" hidden></div>` : "",
    init: d => { if (k.presets) plRenderPresetNote(k.zone); },
    onChange: e => {
      if (e.target.name === "crop" && kind === "planting") d$("[data-field=newCrop]").hidden = e.target.value !== NEW_CROP;
      if (e.target.name === "from") {  // picked something identified: its name, kind and link fill in
        const [u, ...rest] = e.target.value.split("/"), g = (pl?.gardenFinds || []).find(x => x.upload === u && x.entry === rest.join("/"));
        const fm = e.target.form;
        fm.elements.namedItem("name").value = g ? g.name : "";
        clearFieldError(fm.elements.namedItem("name"));
        if (g) fm.elements.namedItem("kind").value = g.kind;
        fm.elements.namedItem("findUpload").value = g ? g.upload : "";
        fm.elements.namedItem("findEntry").value = g ? g.entry : "";
      }
    },
    onSubmit: async form => {
      const v = plRead(form, k.fields);
      if (kind === "sighting") return plSaveSighting(k, v, edit);
      if (kind === "planting" && !edit) {
        const crop = v.crop === NEW_CROP ? (v.newCrop || "").trim() : v.crop;
        const zone = k.zone || Number(v.zone);
        const ok = await cmpAct({ action: "add", kind: "planting", record: { crop, count: v.count, startedAs: v.startedAs, planted: v.planted, notes: v.notes, zone, stage: v.startedAs } });
        if (!ok) return false;
        const pre = v.usePreset && (cmp.presets || []).find(x => x.name.toLowerCase() === crop.toLowerCase());
        if (pre) { await cmpAct({ action: "use-preset", zone, id: pre.id }); plReloadPlanter(); }
        if (v.find) { const cur = (pl?.growing?.[String(zone)] || []).map(g => g.find.upload + "/" + g.find.entry); if (!cur.includes(v.find)) await plGrow(zone, [...cur, v.find]); }
        plFlash(`${crop} added to zone ${zone}${pre ? `, watering set from the ${pre.name} preset` : ""}.`);
        return true;
      }
      const body = edit ? { action: "update", kind, id: edit.id, record: k.record ? k.record(v) : v }
        : k.action ? k.action(v) : { action: "add", kind, record: k.record ? k.record(v) : v };
      const ok = await cmpAct(body, edit ? "Saved." : k.ok || `Saved. The Log, Compare page and plant journey now include it.`);
      if (ok && k.after) { const extra = k.after(v); if (extra) await cmpAct(extra); }
      return ok;
    },
  });
}
const d$ = sel => $("#pl-dialog").querySelector(sel);

// Saves a pest or visitor (or, for a plant from Garden identification, links it as growing in the zone).
async function plSaveSighting(k, v, edit) {
  const say = m => (step() === "planter" ? plFlash(m) : notice(esc(m)));
  const r = k.record(v);
  if (v.kind === PL_GROWING) {
    if (!pl) await loadPlanter();
    const key = `${v.findUpload}/${v.findEntry}`, cur = (pl?.growing?.[String(r.zone)] || []).map(g => g.find.upload + "/" + g.find.entry);
    if (!cur.includes(key)) await plGrow(r.zone, [...cur, key]);
    say(`${r.name} is now linked as growing in ${plZoneText(r.zone)}.`);
    return true;
  }
  const ok = await cmpAct(edit ? { action: "update", kind: "sighting", id: edit.id, record: r } : { action: "add", kind: "sighting", record: r });
  if (ok) say(edit ? "Saved." : `${r.name} added to ${plZoneText(r.zone)} as ${/^[aeiou]/.test(CMP_SIGHT_SHORT[r.kind]) ? "an" : "a"} ${CMP_SIGHT_SHORT[r.kind]}. It counts in the Compare and Log tabs.`);
  return ok;
}

// "Add to planter" on Garden identification: loads what the pop-up needs, then opens it on that page.
async function plAddFind(find) {
  if (!cmp) { cmpErr = ""; await loadCompare(); }
  if (!cmp) { notice(esc(cmpErr || "Couldn't load the planter's zones."), "error"); return; }
  if (find.category === "plant" && !pl) await loadPlanter();
  plOpenLog("sighting", { find });
}

// "Resolved?" on Garden identification: how a pest, weed or other problem in a zone ended. It went away on its own, you
// fixed it (and what you did, up to 200 words), or it was never solved and ended in a loss. Marks every open time it was
// added to a zone as over, and counts in Compare ("Problems you fixed", "Problems that ended in a loss") and the Log.
const PL_HOW = [["own", "It went away on its own"], ["fixed", "I did something to fix it"], ["loss", "It was never solved, and it ended in a loss"]];
const plWords = s => (String(s || "").trim().match(/\S+/g) || []).length;
async function plOpenResolve(find) {
  if (!cmp) { cmpErr = ""; await loadCompare(); }
  if (!cmp) { notice(esc(cmpErr || "Couldn't load the planter's zones."), "error"); return; }
  const max = cmp.remedyWords || 200;
  // find: a Garden ID find ({upload, entry}), or {ids} for problems logged on the Planter page
  const mine = x => find.ids ? find.ids.includes(x.id) : x.find?.upload === find.upload && x.find?.entry === find.entry;
  const zones = [...new Set(cmp.sightings.filter(x => mine(x) && x.kind !== "helpful" && !x.resolved).map(x => x.zone))].sort();
  const counter = n => `${n} of ${max} words`;
  plModal({
    title: `Is ${find.name} resolved?`,
    intro: `Tell Commune how it ended. That marks the problem as over, and shows over time whether what you do is working.`,
    introHtml: zones.length ? `<p class="pl-resolve-zones">${zones.map(z => zoneTag(z)).join("")}</p>` : "",
    feeds: "Problems you fixed, problems that ended in a loss (Compare), and the Log",
    body: `<div class="pl-mgrid pl-resolve">
      <fieldset class="label pl-how" tabindex="-1" data-field="how"><legend>What happened?</legend>
        ${PL_HOW.map(([v, l]) => `<label class="pl-radio"><input type="radio" name="how" value="${v}"> ${esc(l)}</label>`).join("")}
      </fieldset>
      <label data-field="remedy" class="pl-remedy" hidden>What did you do to fix it?
        <textarea name="remedy" rows="4" placeholder="like: sprayed neem oil every 3 days for two weeks"></textarea>
        <small class="muted pl-words" id="pl-words">${counter(0)}</small></label>
      <label data-field="date">When was it over?<input type="date" name="date" value="${cmpToday()}"></label>
    </div>`,
    submitLabel: "Save",
    onChange: e => {
      if (e.target.name !== "how") return;
      clearFieldError(d$("fieldset.pl-how"));
      d$("[data-field=remedy]").hidden = e.target.value !== "fixed";
    },
    onInput: e => {
      if (e.target.name !== "remedy") return;
      const n = plWords(e.target.value), w = d$("#pl-words");
      w.textContent = counter(n);
      w.classList.toggle("err-text", n > max);
    },
    onSubmit: async form => {
      const how = form.querySelector("input[name=how]:checked")?.value || "", remedy = form.elements.namedItem("remedy").value.trim();
      const date = form.elements.namedItem("date").value, n = plWords(remedy), errs = [];
      if (!how) errs.push([d$("fieldset.pl-how"), "Pick what happened to it."]);
      if (how === "fixed" && !remedy) errs.push([form.elements.namedItem("remedy"), "Type what you did to fix it, like: sprayed neem oil every 3 days."]);
      if (how === "fixed" && n > max) errs.push([form.elements.namedItem("remedy"), `Keep it to ${max} words or fewer. It's ${n} words now.`]);
      if (!date) errs.push([form.elements.namedItem("date"), "Pick the day it was over."]);
      if (plShowErrors(errs)) return false;
      const ok = await cmpAct({ action: "resolve", ...(find.ids ? { ids: find.ids } : { find: { upload: find.upload, entry: find.entry } }), how, remedy: how === "fixed" ? remedy : "", date });
      if (ok) {
        const m = `${find.name} marked resolved: ${{ own: "it went away on its own", fixed: "you fixed it", loss: "it ended in a loss" }[how]}. It counts in the Planter's Compare and Log tabs.`;
        step() === "planter" ? plFlash(m) : notice(esc(m));
      }
      return ok;
    },
  });
}

// Watering presets, inside "Add a crop": pick one and the zone's watering fills in; edit them, or add your own.
let plPresetEdit = null;
function plRenderPresetNote(zone) {
  const name = cmp.zonePresets?.[String(zone)];
  const n = d$("#pl-preset-note");
  if (n) n.textContent = name ? `Zone ${zone} waters like: ${name}` : `Zone ${zone} uses its own watering settings`;
}
function plRenderPresets(zone) {
  const box = d$("#pl-presets");
  if (!box) return;
  const row = p => plPresetEdit === p.id
    ? `<div class="pl-pedit" data-preset="${esc(p.id)}"><label>Name<input name="pname" value="${esc(p.name)}" maxlength="60"></label>
        <label>Water below (%)<input type="number" name="pbelow" min="0" max="100" value="${p.moistureBelow}"></label>
        <label>Each time (ml)<input type="number" name="pml" min="0" step="10" value="${p.ml}"></label>
        <label>Most a day (ml)<input type="number" name="pmax" min="0" step="50" value="${p.maxMlPerDay}"></label>
        <span class="row-actions"><button type="button" class="btn small primary" data-psave="${esc(p.id)}">Save preset</button><button type="button" class="btn small" data-pcancel>Cancel</button></span></div>`
    : `<div class="pl-prow" data-preset="${esc(p.id)}"><span><b>${esc(p.name)}</b> <span class="pill ${p.builtin ? (p.edited ? "warn" : "") : "on-soft"}">${p.builtin ? (p.edited ? "Edited" : "Built in") : "Yours"}</span><br>
        <small class="muted">waters below ${p.moistureBelow}% · ${p.ml} ml each time · up to ${p.maxMlPerDay} ml a day</small></span>
        <span class="row-actions"><button type="button" class="btn small primary" data-puse="${esc(p.id)}">Use</button><button type="button" class="btn small" data-pedit="${esc(p.id)}">Edit</button>
        ${p.builtin ? "" : `<button type="button" class="btn small ghost danger" data-pdel="${esc(p.id)}">Delete</button>`}</span></div>`;
  box.innerHTML = `<p class="small muted">Pick a plant and zone ${zone}'s watering settings fill in. You can still change them in the zone's box.</p>
    ${cmp.presets.map(row).join("")}
    <div class="pl-pedit" data-preset="new"><label>Your own plant<input name="pname" placeholder="like: Okra" maxlength="60"></label>
      <label>Water below (%)<input type="number" name="pbelow" min="0" max="100" placeholder="40"></label>
      <label>Each time (ml)<input type="number" name="pml" min="0" step="10" placeholder="500"></label>
      <label>Most a day (ml)<input type="number" name="pmax" min="0" step="50" placeholder="1500"></label>
      <span><button type="button" class="btn small" data-psave="new">+ Add preset</button></span></div>`;
}
function plPresetValues(id) {
  const box = d$(`[data-preset="${id}"]`), val = n => box.querySelector(`[name="${n}"]`).value;
  const num = n => val(n) === "" ? undefined : Number(val(n));
  return { ...(id === "new" ? {} : { id }), name: val("pname").trim(), moistureBelow: num("pbelow"), ml: num("pml"), maxMlPerDay: num("pmax") };
}
const plReloadPlanter = () => { plRev = null; loadPlanter(); };

// The usual pace: what it is, and your own days for this crop.
function plOpenPace(crop) {
  api(`/api/planter/journey?id=${encodeURIComponent(plJourneyId)}`).then(J => {
    const rows = J.pace.filter(r => r.stage !== "seed");
    const fields = rows.map(r => ({ name: r.stage, label: `${CMP_STAGE[r.stage]}: day ${r.day} after planting${r.builtin !== r.day ? ` (built-in: day ${r.builtin})` : ""}`, type: "number", step: "1", min: 0, max: 1000, placeholder: String(r.day),
      bad: `Type a whole number of days for ${CMP_STAGE[r.stage].toLowerCase()}, from 0 to 1000, or leave it empty.` }));
    plModal({ title: `What is the usual pace? (${crop.toLowerCase()})`,
      intro: `The dashed "usual pace" line shows how many days after planting most ${crop.toLowerCase()} take to reach each stage. Commune compares your plants with it to say "early", "late" or "should be … by now". If ${crop.toLowerCase()} grows faster or slower where you live, change the days below. Leave a box blank to keep it. It applies to every ${crop.toLowerCase()} planting.`,
      body: `<div class="pl-mgrid">${fields.map(f => plField(f, "")).join("")}</div>`, feeds: "Usual pace line, early and late notes, behind and ahead", fields,
      more: J.paceCustom ? `<button type="button" class="btn" data-pace-reset>Use the built-in pace</button>` : "",
      onSubmit: async form => {
        const v = plRead(form, fields), days = {};
        rows.forEach(r => { days[r.stage] = v[r.stage] ?? r.day; });
        return cmpAct({ action: "pace", crop, days }, `Usual pace for ${crop.toLowerCase()} saved.`);
      },
      onClick: async e => { if (e.target.closest("[data-pace-reset]") && await cmpAct({ action: "pace", crop, days: {} }, `${plCap(crop)} is back to the built-in pace.`)) plCloseModal(); } });
  }).catch(e => notice(esc(e.message), "error"));
}

// Download report: what to include and where it goes (this computer, the phone page, or the planter's SD card).
function plOpenDownload() {
  const cards = pl?.cards || [];
  const where = [["device", "This computer", "Saves the file through your web browser."],
    ["phone", "Your phone", "Not yet: the planter's phone page can't hand out reports until its firmware is updated. Use this computer or the SD card for now."],
    ["sd", "Planter SD card", cards.length ? `Writes the file onto ${cards[0].name}, plugged into this computer.` : "No planter SD card plugged in. Plug it into this computer, then check for it."]];
  plModal({ title: "Download report",
    intro: `A spreadsheet file (CSV) for the Log's time span: ${$("#log-period").textContent.split(" (")[0] || "the time picked on the Log tab"}.`,
    body: `<fieldset class="pl-fs"><legend>What to include</legend>${Object.entries(EM_WHAT).map(([k, l], i) => `<label class="pl-check"><input type="radio" name="what" value="${k}" ${i === 0 ? "checked" : ""}> ${l}</label>`).join("")}</fieldset>
      <fieldset class="pl-fs"><legend>Where to save it</legend>${where.map(([k, l, d]) => { const off = k === "phone" || (k === "sd" && !cards.length);
        return `<label class="pl-opt ${off ? "off" : ""}"><input type="radio" name="where" value="${k}" ${k === "device" ? "checked" : ""} ${off ? "disabled" : ""}><span><b>${l}</b><br><small class="muted">${esc(d)}</small></span></label>`; }).join("")}</fieldset>
      ${cards.length ? "" : `<div><button type="button" class="btn small" data-check-card>Check for SD card</button></div>`}`,
    submitLabel: "Save report",
    onClick: async e => { if (e.target.closest("[data-check-card]")) { plCloseModal(); plRev = null; await loadPlanter(); plOpenDownload(); } },
    onSubmit: async form => {
      const what = form.elements.what.value, where = form.elements.where.value, span = plSpanRange(logSpan);
      if (where === "sd") {
        try { const r = await api("/api/planter/report/card", { path: cards[0].path, what, span }); plFlash(`Saved to the SD card: ${r.file}.`); return true; }
        catch (ex) { plModalError(ex.message); return false; }
      }
      const r = await fetch(`/api/planter/report.csv?what=${what}&${plSpanQuery(span)}`);
      if (!r.ok) { plModalError("Couldn't make the report."); return false; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = `planter-${what}-${span === "all" ? "all-time" : `${span.from}-to-${span.to}`}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      plFlash(`Downloaded ${EM_WHAT[what].toLowerCase()}.`);
      return true;
    } });
}

function plOpenEmail() {
  const fields = [{ name: "what", label: "Which logs", type: "select", options: EM_WHAT }, { name: "freq", label: "How often", type: "select", options: EM_FREQ, value: "month" },
    { name: "from", label: "From", type: "date", hide: true }, { name: "to", label: "To", type: "date", hide: true },
    { name: "addr", label: "Send to (email address)", type: "text", placeholder: "name@example.org", need: "Type the email address to send to, like name@example.org.",
      pattern: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, bad: "That isn't a full email address. Type one like name@example.org." }];
  const covers = { day: "Each email covers the day before.", week: "Each email covers the week before.", month: "Each email covers the month before.", year: "Each email covers the year before.", range: "One email covering the dates you pick, sent right away." };
  plModal({ title: "Email reports automatically",
    intro: "Commune emails the logs as a spreadsheet file (CSV). It sends when this computer has internet, and catches up later if it was offline.",
    body: `<div class="pl-mgrid">${fields.map(f => plField(f)).join("")}</div><p class="small muted" id="pl-covers">${covers.month}</p><p class="small muted">The address stays on this computer. It's only used to send these reports.</p>`,
    onChange: e => { if (e.target.name === "freq") { const r = e.target.value === "range"; d$("[data-field=from]").hidden = !r; d$("[data-field=to]").hidden = !r; d$("#pl-covers").textContent = covers[e.target.value]; } },
    fields, check: v => v.freq !== "range" ? [] : [...(v.from ? [] : [["from", "Pick the first day the email should cover."]]),
      ...(v.to ? [] : [["to", "Pick the last day the email should cover."]]), ...(v.from && v.to && v.from > v.to ? [["to", "The last day can't be before the first day."]] : [])],
    onSubmit: async form => {
      const v = plRead(form, fields);
      return cmpAct({ action: "email-add", email: { ...v, addr: v.addr.trim() } }, v.freq === "range" ? `${EM_WHAT[v.what]} will be emailed to ${v.addr.trim()}.` : `${EM_WHAT[v.what]} will be emailed to ${v.addr.trim()}, ${EM_FREQ[v.freq].toLowerCase()}.`);
    } });
}

// Comparison settings: the two beds, prices and numbers, food-safe parts, and grants.
const CMP_SETTINGS = [
  { name: "laborRate", label: "An hour of garden work is worth ($)", type: "number", step: "0.5", min: 0 },
  { name: "waterPricePerGal", label: "City water price ($ per gallon)", type: "number", step: "0.001", min: 0 },
  { name: "lastSpringFrost", label: "Last spring frost (month-day, like 04-15)", type: "text", pattern: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, bad: "Type the last spring frost as month-day, like 04-15." },
  { name: "firstFallFrost", label: "First fall frost (month-day, like 10-15)", type: "text", pattern: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, bad: "Type the first fall frost as month-day, like 10-15." },
  { name: "householdSize", label: "People in a typical family", type: "number", step: "1", min: 1 },
  { name: "mealLbPerPerson", label: "Vegetables per person per meal (lb)", type: "number", step: "0.05", min: 0 },
  { name: "tcoYears", label: "Years to count total cost over", type: "number", step: "1", min: 1 },
  { name: "bulkUnitCost", label: "Projected planter price if made in bulk ($)", type: "number", step: "1", min: 0 },
  { name: "moistureLow", label: "Healthy soil moisture from (%)", type: "number", step: "1", min: 0 },
  { name: "moistureHigh", label: "Healthy soil moisture to (%)", type: "number", step: "1", min: 0 },
  { name: "soilTempLow", label: "Safe soil temperature from (°F)", type: "number", step: "1" },
  { name: "soilTempHigh", label: "Safe soil temperature to (°F)", type: "number", step: "1" },
  { name: "phLow", label: "Healthy pH from", type: "number", step: "0.1", min: 0 },
  { name: "phHigh", label: "Healthy pH to", type: "number", step: "0.1", min: 0 },
  { name: "ecLow", label: "Healthy EC from (mS/cm)", type: "number", step: "0.05", min: 0 },
  { name: "ecHigh", label: "Healthy EC to (mS/cm)", type: "number", step: "0.05", min: 0 },
  { name: "heatF", label: "A hot day is at least (°F)", type: "number", step: "1" },
  { name: "freezeF", label: "A freezing day is at most (°F)", type: "number", step: "1" },
  { name: "drumGal", label: "Water drum size (gallons)", type: "number", step: "0.1", min: 0 }];
function plOpenSettings(which) {
  if (which === "beds") {
    const fields = cmp.beds.flatMap(b => [{ name: `${b.bed}-name`, label: `${b.bed === "auto" ? "Auto planter" : "Normal garden"}: name`, type: "text", need: `Give the ${b.bed === "auto" ? "auto planter" : "normal garden"} a name.` },
      { name: `${b.bed}-areaSqFt`, label: "Size (square feet)", type: "number", step: "0.5", min: 0.5, need: `Type the ${b.bed === "auto" ? "auto planter" : "normal garden"}'s size in square feet, like 8.`, bad: "The size must be at least 0.5 square feet." },
      { name: `${b.bed}-waterSource`, label: "Hand watering comes from", type: "select", options: { rain: "Rainwater", city: "City water", well: "Well water" } },
      { name: `${b.bed}-soilProbe`, label: "The planter's soil temperature probe is in this bed", type: "check" }]);
    const vals = Object.fromEntries(cmp.beds.flatMap(b => [[`${b.bed}-name`, b.name], [`${b.bed}-areaSqFt`, b.areaSqFt], [`${b.bed}-waterSource`, b.waterSource], [`${b.bed}-soilProbe`, b.soilProbe]]));
    return plModal({ title: "Beds", intro: "Which zone is in which bed is set with the pencil on each zone's box (Watering tab).",
      body: `<div class="pl-mgrid">${fields.map(f => plField(f, vals[f.name])).join("")}</div><p class="small muted">${cmp.beds.map(b => `${esc(b.name)}: ${b.zones.length ? b.zones.map(z => zoneTag(z)).join(" ") : zoneNone("no zones yet")}`).join("<br>")}</p>`, fields,
      onSubmit: async form => { const v = plRead(form, fields);
        return cmpAct({ action: "beds", beds: cmp.beds.map(b => ({ bed: b.bed, zones: b.zones, name: v[`${b.bed}-name`], areaSqFt: v[`${b.bed}-areaSqFt`], waterSource: v[`${b.bed}-waterSource`], soilProbe: v[`${b.bed}-soilProbe`] })) }, "Beds saved."); } });
  }
  if (which === "numbers") {
    const used = [...new Set([...cmp.plantings.map(p => p.crop), ...cmp.harvests.map(h => h.crop)].map(c => c.toLowerCase()))].sort();
    const prices = used.map(c => ({ name: `price:${c}`, label: `${plCap(c)} ($ per lb)`, type: "number", step: "0.01", min: 0, placeholder: cmp.crops[c]?.price != null ? `about ${cmp.crops[c].price}` : "3.00" }));
    return plModal({ title: "Prices and numbers",
      body: `<div class="pl-mgrid">${CMP_SETTINGS.map(f => plField(f, cmp.settings[f.name])).join("")}</div><h4>Your local grocery prices</h4>
        ${prices.length ? `<div class="pl-mgrid">${prices.map(f => plField(f, cmp.settings.prices[f.name.slice(6)] ?? "")).join("")}</div>` : `<p class="small muted">Crops show here once you plant or harvest them.</p>`}`,
      fields: [...CMP_SETTINGS, ...prices], check: v => [["moistureLow", "moistureHigh", "soil moisture"], ["soilTempLow", "soilTempHigh", "safe soil temperature"], ["phLow", "phHigh", "pH"], ["ecLow", "ecHigh", "EC"]]
        .filter(([a, b]) => v[a] != null && v[b] != null && v[a] > v[b]).map(([, b, what]) => [b, `The healthy ${what} "to" number can't be lower than its "from" number.`]),
      onSubmit: async form => { const v = plRead(form, [...CMP_SETTINGS, ...prices]), out = { ...cmp.settings, prices: {} };
        CMP_SETTINGS.forEach(f => { out[f.name] = v[f.name]; }); prices.forEach(f => { if (v[f.name] != null) out.prices[f.name.slice(6)] = v[f.name]; });
        return cmpAct({ action: "settings", settings: out }, "Settings saved."); } });
  }
}

// ---------------------------------------------------------------- events
$("#pl-tabs").addEventListener("click", e => {
  const b = e.target.closest("[data-pltab]");
  if (b) plGoTab(b.dataset.pltab);
});
$("#pl-tabs").addEventListener("keydown", e => {  // arrow keys move between the tabs
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  const order = ["water", "compare", "log"], i = order.indexOf(plTab);
  plGoTab(order[(i + (e.key === "ArrowRight" ? 1 : order.length - 1)) % order.length]);
  $(`#pl-tab-${plTab}`).focus();
});
$("#pl-flash-close").addEventListener("click", () => plFlash(""));
$("#log-dates").addEventListener("submit", e => {
  e.preventDefault();
  const f = e.target.elements, v = { from: f.from.value, to: f.to.value };
  clearFormErrors(e.target);
  const errs = [...(v.from ? [] : [[f.from, "Pick the first day to show."]]), ...(v.to ? [] : [[f.to, "Pick the last day to show."]]),
    ...(v.from && v.to && v.from > v.to ? [[f.to, "The last day can't be before the first day."]] : [])];
  if (showFormErrors(errs)) return;
  logDates = v;
  logStale = true; render();
});

$("#step-planter").addEventListener("click", async e => {
  const t = e.target;
  const q = sel => t.closest(sel);
  let b;
  if ((b = q("[data-log]"))) return plOpenLog(b.dataset.log, { pid: b.dataset.pid, zone: b.dataset.zone });
  if ((b = q("[data-resolve]"))) return plOpenResolve({ ids: b.dataset.resolve.split(","), name: b.dataset.name });
  if ((b = q("[data-journey]"))) return plOpenJourney(b.dataset.journey);
  if (q("[data-jclose]") || t === $("#pl-jmodal")) return plCloseJourney();
  if ((b = q("[data-stage]"))) return plOpenLog("stage", { pid: jData.me.id, stage: b.dataset.stage });
  if ((b = q("[data-jview]"))) { jView = b.dataset.jview; render(); return; }
  if ((b = q("[data-jsel]"))) { const pick = new Set(jSel ?? ["me", "partner"]); pick.has(b.dataset.jsel) ? pick.delete(b.dataset.jsel) : pick.add(b.dataset.jsel); jSel = pick; render(); return; }
  if ((b = q("[data-open]"))) {
    const w = b.dataset.open;
    if (w === "pace") return plOpenPace(b.dataset.crop);
    if (w === "download") return plOpenDownload();
    if (w === "email") return plOpenEmail();
    return plOpenSettings(w);
  }
  if ((b = q('[data-act="remove-planting"]'))) {
    const p = cmp.plantings.find(x => x.id === b.dataset.id);
    if (p && confirm(`Remove ${p.crop} from this zone? Its harvests stay in the log.`)) await cmpAct({ action: "delete", kind: "planting", id: p.id }, `${p.crop} removed.`);
    return;
  }
  if ((b = q("[data-cspan]"))) { cmpSpan = b.dataset.cspan; plStore.set("commune.cmpSpan", cmpSpan); cmp = null; await loadCompare(); return; }
  if ((b = q("[data-ccat]"))) { cmpCat = b.dataset.ccat; plMoreOpen.impact = false; plStore.set("commune.cmpCat", cmpCat); render(); return; }
  if ((b = q("[data-rtoggle]"))) { const M = cmp.metrics, open = plOpenState().results || [M.cats[0].id], id = b.dataset.rtoggle;
    plSetOpen({ results: open.includes(id) ? open.filter(x => x !== id) : [...open, id] }); render(); return; }
  if ((b = q("[data-lview]"))) { logView = b.dataset.lview; render(); return; }
  if ((b = q("[data-lspan]"))) { logSpan = b.dataset.lspan; plMoreOpen.metrics = false; plStore.set("commune.logSpan", logSpan); if (logSpan !== "pick" || (logDates.from && logDates.to)) logStale = true; render(); return; }
  if ((b = q("[data-lcat]"))) { logCat = b.dataset.lcat; plMoreOpen.metrics = false; render(); return; }
  if ((b = q("[data-more]"))) { plMoreOpen[b.dataset.more] = !plMoreOpen[b.dataset.more]; render(); return; }
  if ((b = q("[data-cedit]"))) return plOpenLog(b.dataset.cedit, { edit: b.dataset.id });
  if ((b = q("[data-cdel]"))) { if (confirm(b.dataset.cdel === "planting" ? "Delete this planting? Its harvests stay." : "Delete this entry?")) await cmpAct({ action: "delete", kind: b.dataset.cdel, id: b.dataset.id }, "Deleted."); return; }
  if ((b = q("[data-etoggle]"))) return cmpAct({ action: "email-toggle", id: b.dataset.etoggle });
  if ((b = q("[data-edel]"))) { if (confirm("Delete this email report?")) await cmpAct({ action: "email-delete", id: b.dataset.edel }, "Email report deleted."); return; }
});

// The pop-up: close with Cancel, ×, Escape or a click outside; Save runs the form's onSubmit.
$("#pl-modal").addEventListener("click", async e => {
  if (e.target === $("#pl-modal") || e.target.closest("[data-mclose]")) return plCloseModal();
  const st = plModalState;
  if (!st) return;
  const zone = st.title.match(/zone (\d+)/)?.[1];
  let b;
  if (e.target.closest("[data-presets]")) {
    const box = d$("#pl-presets"); box.hidden = !box.hidden; plPresetEdit = null;
    e.target.closest("[data-presets]").textContent = box.hidden ? "Presets" : "Close presets";
    if (!box.hidden) plRenderPresets(Number(zone));
    return;
  }
  if ((b = e.target.closest("[data-puse]"))) {
    if (await cmpAct({ action: "use-preset", zone: Number(zone), id: b.dataset.puse })) {
      const p = cmp.presets.find(x => x.id === b.dataset.puse);
      plFlash(`Zone ${zone} now waters like ${p.name}.`); plReloadPlanter(); plRenderPresetNote(Number(zone));
      d$("#pl-presets").hidden = true; d$("[data-presets]").textContent = "Presets";
    }
    return;
  }
  if ((b = e.target.closest("[data-pedit]"))) { plPresetEdit = b.dataset.pedit; plRenderPresets(Number(zone)); return; }
  if (e.target.closest("[data-pcancel]")) { plPresetEdit = null; plRenderPresets(Number(zone)); return; }
  if ((b = e.target.closest("[data-psave]"))) {
    const v = plPresetValues(b.dataset.psave);
    if (!v.name) { showFormErrors([[d$(`[data-preset="${b.dataset.psave}"] [name="pname"]`), "Name the plant, like Okra."]]); plModalError("Can't save the preset yet: fix the field marked in red."); return; }
    if (await cmpAct({ action: "preset-save", preset: v }, b.dataset.psave === "new" ? `Preset ${v.name} added.` : `Preset ${v.name} saved.`)) { plPresetEdit = null; plRenderPresets(Number(zone)); }
    return;
  }
  if ((b = e.target.closest("[data-pdel]"))) { if (await cmpAct({ action: "preset-delete", id: b.dataset.pdel }, "Preset deleted.")) plRenderPresets(Number(zone)); return; }
  if (st.onClick) await st.onClick(e);
});
$("#pl-modal").addEventListener("change", e => { plModalState?.onChange?.(e); });
$("#pl-modal").addEventListener("input", e => { plModalState?.onInput?.(e); });
$("#pl-modal").addEventListener("keydown", e => { if (e.key === "Escape") plCloseModal(); });
$("#pl-modal").addEventListener("submit", async e => {
  e.preventDefault();
  const st = plModalState;
  if (!st?.onSubmit) return;
  plModalError("");
  clearFormErrors(e.target);
  if (st.fields && plShowErrors(plCheck(e.target, st.fields, st.check))) return;  // nothing is sent until it's all filled in
  const btn = e.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try { if (await st.onSubmit(e.target)) plCloseModal(); }
  finally { if (btn && document.contains(btn)) btn.disabled = false; }
});

// The journey pop-up closes with Escape too (unless one of its own pop-ups is open on top of it).
// (Caught before the small pop-up's own Escape closes it, so one Escape closes one pop-up.)
document.addEventListener("keydown", e => { if (e.key === "Escape" && plJourneyOpen() && $("#pl-modal").hidden) plCloseJourney(); }, true);
