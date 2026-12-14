// Planter page, Watering tab: the zones and their plants, what the planter is doing now, its moisture and
// temperature chart, and the settings it follows. Also the planter's connections (shown on the Log tab).
// Uses app.js's helpers ($, $$, esc, plural, when, changed, sigs, api, notice, render, refresh, S) and compare.js's
// shared pieces (plTab, cmp, plFlash, plOpen, plantStatus, CMP_STAGE, logButtonsHtml). Format: docs/integrations/planter.md.

let pl = null, plLoading = false, plErr = "", plRev = null;
let plRange = (() => { try { return localStorage.getItem("commune.plRange") || "7"; } catch { return "7"; } })();
let plBridgeShown = false;                // the bridge form was filled from the saved address
let plLines = null;                       // the chart lines picked to stand out (null: every zone's moisture)
let plFindsRev = null;                    // Garden ID's finds as of when pl.gardenFinds was loaded
let plEditZone = null;                    // the zone whose name and setup are being edited
const PL_COLORS = ["#2e7a64", "#c0622a", "#6a5acd", "#b03a6b", "#2f7fb3", "#8a8a1e", "#c0563a", "#5f6b73"];
// A zone looks the same everywhere in the app: its coloured dot, then "Zone 2 · Greens". The colour comes from the zone's
// number and the name from the planter's settings, so every page (and the Log, Compare, Garden ID) agrees.
const plZoneColor = n => PL_COLORS[((Number(n) || 1) - 1) % PL_COLORS.length];
function plZoneName(n) {
  n = Number(n);
  return (typeof pl !== "undefined" && pl?.settings?.zones?.find(z => z.zone === n)?.name)
    || (typeof cmp !== "undefined" && cmp?.zones?.find(z => z.zone === n)?.name)
    || S?.planter?.zoneNames?.[String(n)] || `Zone ${n}`;
}
const plZoneText = n => `Zone ${n} · ${plZoneName(n)}`;
const zoneTag = (n, after = "") => `<span class="zone-tag"><span class="pl-dot" style="background:${plZoneColor(n)}" aria-hidden="true"></span><b>${esc(plZoneText(n))}</b>${after ? ` <span class="muted">${after}</span>` : ""}</span>`;
// Nothing connected (not in any zone): the same dot, empty and grey.
const zoneNone = text => `<span class="zone-tag none"><span class="pl-dot pl-dot-none" aria-hidden="true"></span><span class="muted">${esc(text)}</span></span>`;
const PL_SOIL = "#7a5a1e", PL_AIR = "#2f63a8";
const PL_EVENT = {
  "watered": "Watered", "skipped": "Skipped", "tank-low": "Tank low", "low-battery": "Battery low", "slow-flow": "Water flowing slowly",
  "valve-closed-on-boot": "Closed valves after a restart", "pumped": "Refilled header tank", "pump-timeout": "Pump stopped: header didn't fill", "vent": "Vent", "error": "Problem", "other": "Note",
};
const fmtN = (v, d = 0) => v == null ? "–" : Number(v).toFixed(d);
const plF = c => c == null ? null : c * 9 / 5 + 32;    // the planter reports °C; the page shows °F like the comparison
const ago = s => {
  if (!s) return "never";
  const m = Math.round((Date.now() - new Date(s)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};
const PL_CHEVRON = open => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${open ? "M6 9l6 6l6-6" : "M9 6l6 6l-6 6"}"/></svg>`;
const PL_PENCIL = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

async function loadPlanter() {
  plLoading = true;
  const findsRev = S.field?.rev ?? null;
  try { pl = await api("/api/planter"); plErr = ""; plRev = S.planter?.rev ?? null; plFindsRev = findsRev; }
  catch (e) { plErr = e.message; }
  plLoading = false;
  render();
}

// ---------------------------------------------------------------- open/closed panels (this visit only)
// Zones start closed, and so do "Log something" and "Planter settings". What you open or close is remembered while
// you move around and reload; signing in again (a new browser session) starts closed again.
function plOpenState() {
  try { return JSON.parse(sessionStorage.getItem("commune.planter.open") || "null") || {}; } catch { return {}; }
}
function plSetOpen(patch) {
  const st = { ...plOpenState(), ...patch };
  try { sessionStorage.setItem("commune.planter.open", JSON.stringify(st)); } catch {}
  return st;
}
const plZoneOpen = z => !!(plOpenState().zones || {})[z];

// ---------------------------------------------------------------- low drum: what happens, and what to do
// When a drum's float drops, the planter counts down the water left under it (t.waterings: whole waterings of every
// zone it feeds). The summary lists a drum only once it's down to the waterings you chose to be warned at (1 by
// default), and again when it's empty. Older firmware sends no count: the drum is then treated as empty.
// P is the summary (S.planter).
const plStage = t => t.pump ? "low" : t.waterings == null ? "empty" : "last";
function plLowTankText(t, next) {
  const at = next ? `${new Date(next).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })} (in ${plIn(next)})` : "none: no watering hours are set";
  const zones = t.zones.length ? t.zones.join(", ") : "Its zones";
  const switchTo = t.others.length ? `switch the feed line to ${t.others.join(" or ")}` : "switch the feed line to your overflow water drum";
  const stage = plStage(t);
  return {
    title: t.pump ? `${t.name} is low` : stage === "empty" ? `${t.name} is ${t.level === "empty" ? "empty" : "low"}`
      : `${t.name} has ${plural(t.waterings, "watering", "waterings")} left`,
    what: t.pump ? `The header tank still waters ${zones} for now, and the pump waits for rain.`
      : stage === "empty" ? `${zones} won't be watered until it has water again.`
      : t.waterings <= 1 ? `${zones} ${t.zones.length === 1 ? "gets" : "get"} one more watering, then wait for water.` : `${zones} ${t.zones.length === 1 ? "gets" : "get"} about ${t.waterings} more waterings, then wait for water.`,
    next: `Next watering check: ${at}.`,
    todo: stage === "empty" ? `To start watering again, ${switchTo}, or fill ${t.name} by hand.` : `Before it runs out, ${switchTo}, or fill ${t.name} by hand.`,
  };
}
const plIn = iso => { const m = Math.max(0, Math.round((new Date(iso) - Date.now()) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const plCanNotify = () => "Notification" in window && window.isSecureContext;

function plLowTankHtml(P) {
  return (P?.lowTanks || []).map(t => {
    const x = plLowTankText(t, P.nextWatering);
    const ask = plCanNotify() && Notification.permission === "default"
      ? `<div class="row-actions" style="margin-top:8px"><button type="button" class="btn small" data-pl="notify">Notify me on this computer</button></div>` : "";
    return `<div class="notice warn" role="alert"><b>${esc(x.title)}.</b> ${esc(x.what)}<br>${esc(x.next)} ${esc(x.todo)}${ask}</div>`;
  }).join("");
}

// A desktop notification when a drum reaches the waterings you're warned at, and when it's empty. Needs
// Commune open in a browser tab on this computer.
const plNoteKey = t => `${t.tank}:${t.since}:${plStage(t)}`;
function plNotifyLowTanks(P) {
  if (!plCanNotify() || Notification.permission !== "granted") return;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem("commune.plNotified") || "[]"); } catch {}
  const fresh = (P?.lowTanks || []).filter(t => !seen.includes(plNoteKey(t)));
  if (!fresh.length) return;
  fresh.forEach(t => {
    const x = plLowTankText(t, P.nextWatering);
    try { new Notification(`Planter: ${x.title}`, { body: `${x.what} ${x.next} ${x.todo}`, tag: `planter-tank-${t.tank}` }); } catch {}
  });
  try { localStorage.setItem("commune.plNotified", JSON.stringify([...seen, ...fresh.map(plNoteKey)].slice(-20))); } catch {}
}

function renderPlanterHeader(st) {
  const P = S.planter;
  plNotifyLowTanks(P);
  const alert = P?.alert && (Date.now() - new Date(P.alert.time)) < 2 * 86400000;
  $("#planter-alert").hidden = !alert;
  $("#planter-btn").setAttribute("aria-label", "Planter" + (alert ? `: ${PL_EVENT[P.alert.type] || "alert"}` : ""));
  if (st === "planter") $("#planter-btn").setAttribute("aria-current", "page"); else $("#planter-btn").removeAttribute("aria-current");
}

// The landing page's Planter card: the driest soil, the water, the battery and the last report, then what needs doing.
function renderPlanterHome() {
  const P = S.planter;
  let stats = "", note;
  if (P?.readings) {
    const dry = (P.zones || []).filter(z => z.moisture != null).sort((a, b) => a.moisture - b.moisture)[0];
    const levels = P.tanks?.length ? P.tanks.map(t => t.level) : [P.tank];
    const water = levels.includes("empty") ? "Empty" : levels.includes("low") ? "Low" : levels.some(Boolean) ? "Has water" : "–";
    stats = glanceStats([[dry ? `${fmtN(dry.moisture)}%` : "–", dry ? "driest soil" : "soil moisture", dry ? `driest soil in ${zoneTag(dry.zone)}` : ""],
      [water, (P.tanks?.length || 1) > 1 ? "water drums" : "water drum"], [P.battery != null ? `${fmtN(P.battery)}%` : "–", "battery"],
      [ago(P.last), "last report"]]);
    const alert = P.alert && (Date.now() - new Date(P.alert.time)) < 2 * 86400000 && P.alert.type !== "tank-low";
    const next = P.nextWatering ? new Date(P.nextWatering).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
    note = alert ? `<span class="warn-text">${esc(PL_EVENT[P.alert.type] || "Problem")} ${esc(ago(P.alert.time))}.</span>`
      : esc([P.lastWatered ? `Watered ${ago(P.lastWatered)}` : "Not watered yet", next ? `next check at ${next}` : ""].filter(Boolean).join(" · "));
  } else note = esc("No readings from the planter yet. Start its bridge, or import its SD card on the Planter's Log tab.");
  const html = stats + plLowTankHtml(P) + note;
  if (changed("plGlance", html)) {
    $("#gl-pl-stats").innerHTML = stats;
    $("#gl-pl-note").innerHTML = plLowTankHtml(P) + note;
  }
}

function renderPlanterStep() {
  renderPlTabs();                                   // compare.js: Watering | Compare & impact | Log (and a plant journey)
  if ((!pl || (S.planter?.rev ?? null) !== plRev) && !plLoading && !plErr) loadPlanter();
  plNeedCompare();                                  // compare.js: the plantings, beds and changelog
  if (plTab === "compare") renderPlCompare();
  if (plTab === "log") renderPlLog();
  if (plJourneyOpen()) renderPlJourney();
  if (!pl) {
    if (changed("plMsg", "loading:" + plErr)) $("#pl-msg").innerHTML = plErr ? `<div class="notice error">${esc(plErr)}</div>` : `<p class="empty">Loading the planter…</p>`;
    return;
  }
  const msgs = [plLowTankHtml(S.planter)];
  // Settings changed on the planter itself (its phone page or SD card), newer than Commune's.
  (pl.boardChanges || []).forEach(c => msgs.push(`<div class="notice warn"><b>${esc(c.name)}'s settings were changed on the planter</b>
    (${c.source === "phone" ? "its phone page" : "its SD card"}${c.changedOnPlanter ? `, ${esc(when(c.changedOnPlanter))}` : ""}), so it isn't using the settings below.
    <div class="row-actions" style="margin-top:8px"><button type="button" class="btn small primary" data-pl="adopt" data-device="${esc(c.device)}">Keep the planter's settings</button>
    <button type="button" class="btn small" data-pl="resend">Send Commune's settings to it</button></div></div>`));
  if (pl.errors.length) msgs.push(`<div class="notice warn"><b>${plural(pl.errors.length, "file", "files")} from the planter couldn't be read</b>
    <ul>${pl.errors.map(x => `<li><code>${esc(x.file)}</code>: ${esc(x.error)}</li>`).join("")}</ul>
    <button type="button" class="btn small" data-pl="dismiss">Dismiss</button></div>`);
  if (!pl.total.readings && !pl.total.events) msgs.push(`<div class="notice">No readings yet. Plug in the planter's SD card, open its phone page, or connect the Wi-Fi bridge (Log tab, Connections).</div>`);
  if (changed("plMsg", msgs.join(""))) $("#pl-msg").innerHTML = msgs.join("");
  renderPlConn();
  renderPlStats();
  renderPlLinks();
  if (plTab !== "water") return;
  const zones = plZones();
  renderPlZones(zones);
  renderPlNow(zones);
  renderPlChart(zones);
  renderPlFolds();
}

// The zones the planter reports it has (2 zones on one tank until it reports), with your settings for each, its
// setup (auto planter or normal garden, from the comparison) and the latest soil moisture.
function plZones() {
  const last = pl.readings[pl.readings.length - 1] || {};
  return pl.layout.zones.map((l, i) => {
    const s = pl.settings.zones.find(z => z.zone === l.zone) || { zone: l.zone, name: `Zone ${l.zone}` };
    const c = cmp?.zones.find(z => z.zone === l.zone);
    return { ...s, tank: l.tank, color: plZoneColor(l.zone), setup: c?.setup || "auto",
      moisture: (last.zones || []).find(x => x.zone === l.zone)?.moisture, preset: cmp?.zonePresets?.[String(l.zone)] || "" };
  });
}
const plSetupName = s => s === "manual" ? "Normal garden" : "Auto planter";
function plHow(z) {
  if (!z.enabled) return "sensor only";
  return z.mode === "schedule" ? `waters every ${plural(z.everyDays, "day", "days")}` : `waters below ${z.moistureBelow}%`;
}

// ---------------------------------------------------------------- zones
function plZoneWarn(z) {
  if (z.setup === "manual" && z.enabled) return ["This zone is set up as a normal garden but still waters itself, so the comparison wouldn't be fair.", "Turn off watering", "off"];
  if (z.setup === "auto" && !z.enabled) return ["This zone is set up as the auto planter but won't water.", "Turn on watering", "on"];
  return null;
}
function plZonePlantings(zone) {
  if (!cmp) return [];
  const first = bed => cmp.beds.find(b => b.bed === bed)?.zones[0];
  return cmp.plantings.filter(p => (p.zone || first(p.bed) || 1) === zone);
}

// What was spotted in a zone (pests, mold, weeds, helpful visitors), one line per thing, most recent first.
function plZoneSightings(zone) {
  const by = new Map();
  (cmp?.sightings || []).filter(x => x.zone === zone).forEach(x => {
    const k = `${x.kind}:${x.name.toLowerCase()}`, g = by.get(k) || { name: x.name, kind: x.kind, times: 0, last: "", find: x.find, open: 0, ids: [] };
    g.times++; if (x.date > g.last) g.last = x.date; if (!x.resolved) { g.open++; g.ids.push(x.id); } by.set(k, g);
  });
  return [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
}
const plRecentProblems = zone => {  // pests, mold, algae and weeds seen in the last 30 days (helpful visitors don't count)
  const since = plIso(new Date(Date.now() - 30 * 86400000));
  return (cmp?.sightings || []).filter(x => x.zone === zone && x.kind !== "helpful" && !x.resolved && x.date >= since).length;
};

function renderPlZones(zones) {
  const many = pl.layout.tanks.length > 1;
  const html = zones.map(z => {
    const open = plZoneOpen(z.zone), editing = plEditZone === z.zone, warn = plZoneWarn(z);
    const plants = plZonePlantings(z.zone);
    const finds = pl.growing[String(z.zone)] || [];
    const crops = plants.map(p => p.crop).join(", ");
    const head = `<div class="pl-zhead">
        <div class="pl-ztitle">
          <button type="button" class="icon-btn" data-zone-toggle="${z.zone}" aria-expanded="${open}" aria-label="${open ? "Close" : "Open"} zone ${z.zone}">${PL_CHEVRON(open)}</button>
          <h4>${zoneTag(z.zone)}</h4>
          <span class="pill ${z.setup === "auto" ? "on-soft" : ""}">${plSetupName(z.setup)}</span>
          <span class="pl-zmoist"><b>${z.moisture != null ? `${fmtN(z.moisture)}%` : "–"}</b> soil moisture now</span>
        </div>
        <div class="pl-ztools">${z.preset ? `<span class="small muted">Preset: ${esc(z.preset)}</span>` : ""}
          <button type="button" class="icon-btn" data-zone-edit="${z.zone}" aria-expanded="${editing}" aria-label="Rename zone ${z.zone} or change its setup">${PL_PENCIL}</button></div>
      </div>`;
    const edit = editing ? `<div class="pl-zedit">
        <label>Zone name<input data-zf="name" data-zone="${z.zone}" value="${esc(z.name)}" maxlength="60"></label>
        <label>Setup<select data-zf="setup" data-zone="${z.zone}">
          <option value="auto" ${z.setup === "auto" ? "selected" : ""}>Auto planter setup</option>
          <option value="manual" ${z.setup === "manual" ? "selected" : ""}>Normal garden (sensor only)</option></select></label>
        <div><button type="button" class="btn primary" data-zone-edit="${z.zone}">Done</button></div>
        <p class="small muted">Commune still knows this as zone ${z.zone}, so its history stays together when you rename it.</p></div>` : "";
    const problems = plRecentProblems(z.zone);
    if (!open) return `<section class="card pl-zbox" data-zone="${z.zone}">${head}${edit}
      <p class="small muted pl-zsum">${z.moisture != null ? `${fmtN(z.moisture)}% moisture · ` : ""}${plSetupName(z.setup)} · ${plHow(z)} · ${esc(crops || "nothing planted")}${problems ? ` · <span class="warn-text">${plural(problems, "pest or problem", "pests or problems")} spotted in 30 days</span>` : ""}</p></section>`;
    const plantHtml = plants.length ? `<div class="pl-plants">${plants.map(p => {
      const st = plantStatus(p);
      const pw = warn && z.setup === "manual" ? "This zone still waters itself. Turn it off below for a fair test." : warn ? "Automatic watering is off for this zone." : "";
      return `<div class="pl-plant" data-planting="${esc(p.id)}">
        <div class="pl-plant-top"><b>${esc(p.crop)} · ${plural(p.left, "plant", "plants")}</b>
          <button type="button" class="btn small" data-act="remove-planting" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.crop)} from this zone">Remove</button></div>
        <div class="pl-plant-date">Planted ${esc(plDate(p.planted))}</div>
        <div class="small muted">${esc(st)}</div>
        ${pw ? `<div class="small warn-text">${esc(pw)}</div>` : ""}
        <div class="row-actions"><button type="button" class="btn small" data-log="harvest" data-pid="${esc(p.id)}">Harvest</button>
          <button type="button" class="btn small" data-log="loss" data-pid="${esc(p.id)}">Record a loss</button>
          <button type="button" class="btn small primary" data-journey="${esc(p.id)}">Plant journey</button></div>
      </div>`;
    }).join("")}</div>` : `<p class="small muted">Nothing planted here yet. Add a crop to start its plant journey.</p>`;
    const findHtml = finds.length ? `<div class="pl-finds small"><b>Linked from Garden identification:</b> ${finds.map(g => `<span class="pl-chipx">${esc(g.name)}
        <button type="button" class="btn small ghost" data-pl="ungrow" data-zone="${z.zone}" data-key="${esc(g.find.upload + "/" + g.find.entry)}" aria-label="Unlink ${esc(g.name)}">×</button></span>`).join(" ")}</div>` : "";
    const seen = plZoneSightings(z.zone), skey = `sight-${z.zone}`;
    const seenHtml = `<div class="pl-zsec"><div class="pl-head"><h4>Pests and visitors</h4><button type="button" class="btn small" data-log="sighting" data-zone="${z.zone}">+ Log a pest or visitor</button></div>
      ${seen.length ? `<ul class="pl-seen">${plTen(skey, seen).map(g => `<li><span class="pill ${g.kind === "helpful" ? "on-soft" : "warn"}">${esc(plCap(CMP_SIGHT_SHORT[g.kind]))}</span>
          <b>${esc(g.name)}</b><span class="small muted">seen ${plural(g.times, "time", "times")} · last ${esc(plShortDate(g.last))}${g.kind !== "helpful" && !g.open ? " · resolved" : ""}</span>${g.kind !== "helpful" && g.open
            ? `<button type="button" class="btn small pl-resolve-btn" data-resolve="${esc(g.ids.join(","))}" data-name="${esc(g.name)}">Resolved?</button>` : ""}</li>`).join("")}</ul>${plMoreBtn(skey, seen.length)}`
        : `<p class="small muted">Nothing spotted here yet. Scan a pest with the garden identifier or log one here.</p>`}</div>`;
    return `<section class="card pl-zbox" data-zone="${z.zone}">${head}${edit}
      <div class="pl-zsec"><div class="pl-head"><h4>Plants in this zone</h4><button type="button" class="btn small" data-log="planting" data-zone="${z.zone}">+ Add a crop</button></div>
      ${plantHtml}${findHtml}</div>${plWaterSchedule(z, warn, many)}${seenHtml}</section>`;
  }).join("");
  if (changed("plZones", [html])) $("#pl-zones").innerHTML = html;
}
// ---------------------------------------------------------------- a zone's water schedule
// Every setting the zone runs on: how and when it waters, the battery it needs, when to warn about its drum, and how
// often the planter checks it. Changes wait in a draft until Save (nothing is sent to the planter by itself).
const plZoneDrafts = {};   // zone -> the changes not saved yet
const PL_WAKE = [15, 30, 60, 120, 240];
function plWaterSchedule(z, warn, many) {
  const d = plZoneDrafts[z.zone] || {}, w = { ...z, ...d }, dirty = Object.keys(d).length > 0, sched = w.mode === "schedule";
  const hours = w.wateringHours || [];
  const fld = (label, name, attrs, hidden = false) => `<label ${hidden ? "hidden" : ""}>${label}<input type="number" data-zw="${name}" data-zone="${z.zone}" value="${esc(String(w[name] ?? ""))}" ${attrs}></label>`;
  const wake = PL_WAKE.includes(w.wakeMinutes) ? PL_WAKE : [...PL_WAKE, w.wakeMinutes].sort((a, b) => a - b);
  const hh = h => `${String(h).padStart(2, "0")}:00`;
  // On a schedule: a start date, how often, and the times of day (each with a time picker). When the soil gets dry:
  // no times at all, the planter checks the soil every time it takes a reading.
  const when = sched ? `<div class="pl-when" role="group" aria-label="When zone ${z.zone} waters">
        <div class="pl-grid2">
          <label>Start on<input type="date" data-zw="startDate" data-zone="${z.zone}" value="${esc(w.startDate || "")}"></label>
          ${fld("Every how many days", "everyDays", 'min="1" max="14"')}
        </div>
        <div class="pl-times"><b class="small">At</b>
          <div class="pl-timelist">${hours.map((h, i) => `<span class="pl-time"><input type="time" step="3600" data-ztime="${i}" data-zone="${z.zone}" value="${hh(h)}" aria-label="Watering time ${i + 1}">
            <button type="button" class="icon-btn" data-ztimedel="${i}" data-zone="${z.zone}" aria-label="Remove ${esc(plHour(h))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>`).join("")}
          <button type="button" class="btn small" data-ztimeadd="${z.zone}">+ Add a time</button></div>
          <span class="small muted">${hours.length ? esc(`Waters at ${hours.map(plHour).join(", ")}${w.startDate ? `, starting ${plDate(w.startDate)}` : ""}, ${(w.everyDays || 1) === 1 ? "every day" : `every ${w.everyDays} days`}. The planter waters at the start of each hour.`) : "Add at least one time."}</span></div>
      </div>` : "";
  return `<div class="pl-zsec pl-zwater" data-zwater="${z.zone}">
      <div class="pl-head"><h4>Water schedule</h4>${many ? `<span class="small muted">From ${esc(plTankName(z.tank))}</span>` : ""}</div>
      ${warn ? `<div class="notice warn pl-zwarn">${esc(warn[0])} <button type="button" class="btn small" data-zone-fix="${z.zone}" data-v="${warn[2]}">${warn[1]}</button></div>` : ""}
      <div class="pl-grid2">
        <label>When to water<select data-zw="mode" data-zone="${z.zone}"><option value="moisture" ${!sched ? "selected" : ""}>When the soil gets dry</option><option value="schedule" ${sched ? "selected" : ""}>On a schedule</option></select></label>
        ${fld("Water when moisture is below (%)", "moistureBelow", 'min="0" max="100"', sched)}
        ${fld("Water each time (ml)", "ml", 'min="0" max="20000" step="10"')}
        ${fld("Most in one day (ml)", "maxMlPerDay", 'min="0" max="100000" step="50"')}
      </div>
      ${when}
      <div class="pl-grid2">
        ${fld("Don't water when the battery is below (%)", "minBattery", 'min="0" max="90"')}
        ${fld("Warn me when its water drum has this many waterings left", "warnAtWaterings", 'min="1" max="50"')}
        <label>Take a reading every<select data-zw="wakeMinutes" data-zone="${z.zone}">${wake.map(m => `<option value="${m}" ${m === w.wakeMinutes ? "selected" : ""}>${m < 60 ? `${m} minutes` : plural(m / 60, "hour", "hours")}</option>`).join("")}</select></label>
        ${fld("Report after this many readings", "reportEveryWakes", 'min="1" max="24"')}
      </div>
      <p class="small muted">The planter has one clock, so it takes readings and reports as often as the most frequent zone asks.</p>
      <label class="pl-check"><input type="checkbox" data-zw="enabled" data-zone="${z.zone}" ${w.enabled ? "checked" : ""}> Water automatically</label>
      <div class="pl-zsave" data-zsave="${z.zone}" ${dirty ? "" : "hidden"}><span class="small">You have changes that aren't saved yet.</span>
        <div class="row-actions"><button type="button" class="btn small" data-zdiscard="${z.zone}">Discard</button>
        <button type="button" class="btn primary" data-zsavebtn="${z.zone}">Save</button></div></div>
    </div>`;
}
// What's typed or picked in a zone's water schedule, read from the page (a box you're still typing in counts too).
function plReadSchedule(zone) {
  const box = document.querySelector(`[data-zwater="${zone}"]`), d = { ...(plZoneDrafts[zone] || {}) };
  box?.querySelectorAll("[data-zw]").forEach(el => {
    const f = el.dataset.zw;
    d[f] = f === "enabled" ? el.checked : f === "mode" || f === "startDate" ? el.value : Number(el.value);
  });
  const times = box ? [...box.querySelectorAll("[data-ztime]")] : [];
  if (times.length || box?.querySelector("[data-ztimeadd]")) d.wateringHours = plTimesToHours(times.map(t => t.value));
  return d;
}
// Time pickers to watering hours: the planter waters on the hour, so 7:30 counts as 7:00. Each hour once, in order.
const plTimesToHours = vals => [...new Set(vals.filter(Boolean).map(v => Number(v.split(":")[0])).filter(h => h >= 0 && h <= 23))].sort((a, b) => a - b);
function plMarkDirty(zone) { const bar = document.querySelector(`[data-zsave="${zone}"]`); if (bar) bar.hidden = false; }
async function plSaveSchedule(zone) {
  const d = plReadSchedule(zone), z = plZones().find(x => x.zone === zone);
  const box = document.querySelector(`[data-zwater="${zone}"]`);
  // nothing is sent while a box is empty or out of range: it's marked in red with what to put in
  clearFormErrors(box);
  const errs = [...box.querySelectorAll('input[type="number"][data-zw]')].filter(el => !el.closest("label[hidden]")).flatMap(el => {
    const v = el.value.trim(), lo = Number(el.min), hi = Number(el.max);
    return v === "" ? [[el, `Type a number from ${lo} to ${hi}.`]] : Number(v) < lo || Number(v) > hi ? [[el, `Use a number from ${lo} to ${hi}.`]] : [];
  });
  const add = box.querySelector("[data-ztimeadd]");
  if (add && d.mode === "schedule" && !(d.wateringHours || []).length) errs.push([add, "Add at least one time to water on a schedule."]);
  if (showFormErrors(errs)) return;
  const { tankName, ...patch } = d;
  const s = plZoneSettings(zone, patch);
  delete plZoneDrafts[zone];
  sigs.plZones = null;
  await plSaveSettings(s, `${plZoneText(zone)}: water schedule saved. The planter picks it up the next time it reports in.`);
}

const plDate = iso => iso ? new Date(iso + "T12:00:00").toLocaleDateString([], { month: "short", day: "numeric" }) : "";

// Saves the planter's settings now (they reach the planter the next time it reports in). The change shows at once,
// and saves go out one after another, so a quick second change never overwrites the first.
let plSaving = Promise.resolve(), plSaveVer = 0;
function plSaveSettings(settings, msg = "Saved. The planter picks this up the next time it reports in.") {
  pl.settings = settings;
  const ver = ++plSaveVer;
  render();
  plSaving = plSaving.then(async () => {
    if (ver !== plSaveVer) return;   // a newer change is on its way: it carries this one too
    try {
      const r = await api("/api/planter/settings", { settings: pl.settings });
      if (ver === plSaveVer) pl.settings = r.settings;   // keep any change made while this one was saving
      plFlash(msg);
      await plReloadCompare();   // compare.js: a preset no longer matches once a zone is changed by hand
    } catch (e) { notice(esc(e.message), "error"); plRev = null; loadPlanter(); }
  });
  return plSaving;
}
function plZoneSettings(zone, patch) {
  const s = JSON.parse(JSON.stringify(pl.settings));
  const z = s.zones.find(x => x.zone === zone);
  if (z) Object.assign(z, patch); else s.zones.push({ zone, name: `Zone ${zone}`, ...patch });
  return s;
}

// ---------------------------------------------------------------- what the planter is doing now
function renderPlNow(zones) {
  const last = pl.readings[pl.readings.length - 1] || {};
  const tile = (label, value, sub = "", cls = "", extra = "") => `<div class="card pl-tile ${cls}"><span class="eyebrow">${label}</span>${value}${extra}<small class="muted">${sub}</small></div>`;
  const header = last.headerFull == null ? "" : last.headerFull ? "Header tank full" : "Header tank refilling";
  const lastPump = pl.events.filter(e => e.type === "pumped").pop();
  const sun = last.solarV == null ? "" : last.solarV > 4.5 ? "Solar charging" : last.solarV > 1 ? "Weak sun" : "No sun (night?)";
  const tt = pl.layout.tanks.map(({ tank: n }) => {
    const lv = (last.tanks || []).find(t => t.tank === n)?.level || (n === 1 && !last.tanks ? last.tank : null);
    const left = (last.tanks || []).find(t => t.tank === n)?.waterings;
    const fed = zones.filter(z => z.tank === n);
    const ml = fed.reduce((a, z) => a + (z.enabled ? Number(z.ml) || 0 : 0), 0);
    const pumped = header && n === 1;  // with the pump add-on, tank 1 is the barrel
    const big = left != null ? `<b>${plural(left, "watering", "waterings")}</b>` : `<b>${lv ? { ok: "Has water", low: "Low", empty: "Empty" }[lv] : "–"}</b>`;
    const line = left != null ? `<span class="small pl-tile-strong">left in the water drum</span>` : "";
    const sub = [ml && left != null ? `at ${ml} ml each` : "", pumped ? header : "", pumped && lastPump ? `pumped ${ago(lastPump.time)}` : "",
      lv && lv !== "ok" ? (pumped ? "The pump waits for rain" : "Its valves stay shut until it refills") : "",
      pl.layout.tanks.length > 1 && fed.length ? `Feeds ${fed.map(z => zoneTag(z.zone)).join(" ")}` : ""].filter(Boolean).join(" · ");
    return tile(esc(plTankName(n)), big, sub, lv && lv !== "ok" ? "warn" : "", line);
  }).join("");
  const temp = `<div class="pl-temp2"><div><b>${last.airTemp != null ? `${fmtN(plF(last.airTemp))}°F` : "–"}</b><small class="muted">Outside air</small></div>
    <div><b>${last.soilTemp != null ? `${fmtN(plF(last.soilTemp))}°F` : "–"}</b><small class="muted">Soil</small></div></div>`;
  const html = tt
    + tile("Battery", `<b>${last.battery != null ? `${fmtN(last.battery)}%` : "–"}</b>`, [last.batteryV != null ? `${fmtN(last.batteryV, 2)} V` : "", sun].filter(Boolean).join(" · "),
      last.battery != null && last.battery < pl.settings.minBattery ? "warn" : "")
    + tile("Temperature", temp, "")
    + tile("Last report", `<b>${last.time ? ago(last.time) : "never"}</b>`, last.time ? esc(when(last.time)) : "");
  if (changed("plNow", html)) $("#pl-now").innerHTML = html;
}

function plTankName(n) { return pl.settings.tanks.find(t => t.tank === n)?.name || plDrumDefault(n); }
const plDrumDefault = n => pl?.layout?.tanks?.length > 1 ? `Water drum ${n}` : "Water drum";

// The banner's numbers: zones, what's growing, the battery and when the planter last reported.
function renderPlStats() {
  const last = pl.readings[pl.readings.length - 1] || {};
  const crops = typeof cmp !== "undefined" && cmp ? cmp.plantings.filter(p => (p.left ?? p.count) > 0).length : null;
  const stats = [[plZones().length, "zones"], [crops ?? "–", "crops growing"],
    [last.battery != null ? `${fmtN(last.battery)}%` : "–", "battery"], [last.time ? ago(last.time) : "never", "last report"]]
    .map(([n, l]) => `<div class="db-stat"><b>${esc(String(n))}</b><span>${l}</span></div>`).join("");
  if (changed("plStats", stats)) $("#pl-hero-stats").innerHTML = stats;
}

// Shown at the top of the page: how the planter last reached Commune.
function renderPlConn() {
  const last = pl.readings[pl.readings.length - 1];
  const b = pl.bridge || {};
  const how = plConnPick() === "wifi" ? (b.lastSync ? `Wi-Fi bridge · synced ${ago(b.lastSync)}` : "Wi-Fi bridge · not synced yet")
    : plConnPick() === "phone" ? "Offline · phone page" : "Offline · SD card";
  const t = `${how}${last ? ` · last report ${ago(last.time)}` : ""}`;
  if (changed("plConn", t)) $("#pl-conn").textContent = t;
}
const plConnPick = () => { try { return localStorage.getItem("commune.plConn") || "sd"; } catch { return "sd"; } };

// Connections (Log tab): the SD card, the phone page and the Wi-Fi bridge. The one you pick opens; SD card first.
function renderPlLinks() {
  const pick = plConnPick();
  $$("#pl-connections [data-conn]").forEach(o => {
    const on = o.dataset.conn === pick;
    o.classList.toggle("on", on);
    o.querySelector("input").checked = on;
    const body = o.querySelector(".pl-conn-body");
    if (body) body.hidden = !on;
  });
  const b = pl.bridge || {};
  if (!plBridgeShown) {  // fill the form once, so a refresh doesn't wipe what the person is typing
    $("#pl-bridge-url").value = b.url ? b.url.replace(/^http:\/\//, "").replace(/:8650$/, "") : "";
    $("#pl-bridge-key").placeholder = b.hasKey ? "saved (leave empty to keep it)" : "the bridge's --key";
    plBridgeShown = true;
  }
  const st = !b.url ? `<span class="muted">Not set up.</span>`
    : b.error ? `<span class="warn-text">${esc(b.error)}</span>${b.lastSync ? ` <span class="muted">Last synced ${ago(b.lastSync)}.</span>` : ""}`
    : b.lastSync ? `Connected. Last synced ${ago(b.lastSync)}.` : `<span class="muted">Not synced yet.</span>`;
  if (changed("plBridgeSt", st)) $("#pl-bridge-status").innerHTML = st;
  const cards = (pl.cards || []).map(c => `<div class="pl-card"><div><b>${esc(c.name)}</b><small class="muted">${plural(c.logs, "log file", "log files")}${c.settings ? " · has settings" : ""}</small></div>
      <div class="row-actions"><button type="button" class="btn small primary" data-pl="card-import" data-path="${esc(c.path)}">Import readings</button>
      <button type="button" class="btn small" data-pl="card-write" data-path="${esc(c.path)}">Write settings to card</button></div></div>`).join("")
    || `<p class="muted small">No planter card plugged in. Plug it in, then press <b>Check for new readings</b>.</p>`;
  if (changed("plCards", cards)) $("#pl-cards").innerHTML = cards;
}

// ---------------------------------------------------------------- moisture and temperature chart
// Every zone's soil moisture (left scale) and the soil and outside air temperature (right scale, °F). Click a name
// to make its line stand out; click it again to let it go. With nothing picked, every line shows.
function plSeries(zones, rs) {
  const z = zones.map(s => ({ key: `z${s.zone}`, label: `${s.name} moisture (zone ${s.zone})`, color: s.color, pct: true, dash: "",
    zone: s, pts: rs.map(r => [new Date(r.time).getTime(), (r.zones || []).find(x => x.zone === s.zone)?.moisture]).filter(p => p[1] != null) }));
  const t = (key, label, color, dash, f) => ({ key, label, color, dash, pct: false, pts: rs.map(r => [new Date(r.time).getTime(), plF(r[f])]).filter(p => p[1] != null) });
  return [...z, t("soil", "Soil temperature", PL_SOIL, "2 4", "soilTemp"), t("air", "Outside air temperature", PL_AIR, "8 4", "airTemp")];
}

function renderPlChart(zones) {
  const ranges = [["1", "Day"], ["7", "Week"], ["30", "Month"]];
  const seg = ranges.map(([v, l]) => `<button type="button" data-pl="range" data-v="${v}" aria-pressed="${plRange === v}"><b>${l}</b></button>`).join("");
  if (changed("plRange", seg)) $("#pl-range").innerHTML = seg;
  const end = Date.now(), start = end - Number(plRange) * 86400000;
  const rs = pl.readings.filter(r => new Date(r.time) >= start);
  const series = plSeries(zones, rs);
  const pick = plLines ?? new Set(zones.map(s => `z${s.zone}`));
  const chips = series.map(s => `<button type="button" class="chip" data-line="${s.key}" aria-pressed="${pick.has(s.key)}">
      <svg class="pl-swatch" viewBox="0 0 24 8" aria-hidden="true"><line x1="0" y1="4" x2="24" y2="4" stroke="${s.color}" stroke-width="3" stroke-dasharray="${s.dash || "none"}"/></svg>${esc(s.label)}</button>`).join("");
  if (changed("plLines", chips)) $("#pl-lines").innerHTML = chips;
  // Drawn at the box's real width, so the labels stay readable on a phone.
  const W = Math.max(300, Math.min(1400, Math.round($("#pl-chart").clientWidth || 720))), H = W < 500 ? 200 : 240, L = 40, R = 46, T = 10, B = 26;
  const x = t => L + (W - L - R) * (t - start) / (end - start), y = v => T + (H - T - B) * (1 - v / 100), yF = f => y((f - 40) / 60 * 100);
  const any = pick.size > 0, temps = series.some(s => !s.pct && pick.has(s.key));
  let svg = "";
  [0, 50, 100].forEach(v => { svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pl-grid"/><text x="${L - 6}" y="${y(v) + 4}" class="pl-axis" text-anchor="end">${v}%</text>`; });
  [40, 70, 100].forEach(f => { svg += `<text x="${W - R + 6}" y="${yF(f) + 4}" class="pl-axis" opacity="${!any || temps ? 1 : .35}">${f}°F</text>`; });
  const fmtX = t => new Date(t).toLocaleString([], plRange === "1" ? { hour: "numeric" } : { month: "short", day: "numeric" });
  for (let i = 0; i <= 4; i++) { const t = start + (end - start) * i / 4; svg += `<text x="${x(t)}" y="${H - 6}" class="pl-axis" text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}">${esc(fmtX(t))}</text>`; }
  series.forEach(s => {
    const on = pick.has(s.key), op = !any || on ? 1 : 0.12;
    if (s.zone && s.zone.mode !== "schedule" && s.zone.enabled) svg += `<line x1="${L}" x2="${W - R}" y1="${y(s.zone.moistureBelow)}" y2="${y(s.zone.moistureBelow)}" class="pl-threshold" style="stroke:${s.color}" opacity="${op}"><title>${esc(s.zone.name)} waters below ${s.zone.moistureBelow}%</title></line>`;
    if (s.pts.length) svg += `<polyline data-series="${s.key}" fill="none" stroke-width="${on ? 3 : 2}" stroke-dasharray="${s.dash || "none"}" style="stroke:${s.color}" opacity="${op}" points="${s.pts.map(([t, v]) => `${x(t).toFixed(1)},${(s.pct ? y(v) : yF(v)).toFixed(1)}`).join(" ")}"/>`;
    if (s.zone) pl.events.filter(e => e.type === "watered" && e.zone === s.zone.zone && new Date(e.time) >= start)
      .forEach(e => { svg += `<circle cx="${x(new Date(e.time).getTime()).toFixed(1)}" cy="${H - B - 4}" r="4" style="fill:${s.color}" opacity="${op}"><title>${esc(s.zone.name)} watered ${esc(when(e.time))}: ${fmtN(e.ml)} ml</title></circle>`; });
  });
  const html = rs.length
    ? `<svg class="pl-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Soil moisture and temperatures">${svg}</svg>
       <p class="small muted">Click a name to make its line stand out; click it again to let it go. Moisture uses the left scale, temperatures the right. Dashed: waters below this. Dots: watered.</p>`
    : `<p class="empty">No readings in this time.</p>`;
  if (changed("plChart", html)) $("#pl-chart").innerHTML = html;
}

// ---------------------------------------------------------------- watering times (each zone's water schedule)
const plHour = h => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;

function renderPlFolds() {
  const st = plOpenState();
  $$("[data-fold]").forEach(b => {
    const k = b.dataset.fold, open = !!st[k], name = "Log something";
    b.setAttribute("aria-expanded", open); b.setAttribute("aria-label", `${open ? "Close" : "Open"} ${name}`);
    if (b.innerHTML !== PL_CHEVRON(open)) b.innerHTML = PL_CHEVRON(open);
    $(`#pl-fold-${k}`).hidden = !open;
  });
}

async function plGrow(zone, keys) {
  const links = keys.map(k => { const [upload, ...rest] = k.split("/"); return { upload, entry: rest.join("/") }; });
  try {
    const r = await api("/api/planter/grow", { zone, links });
    pl.growing = r.growing; render();
  }
  catch (e) { notice(esc(e.message), "error"); }
}

// ---------------------------------------------------------------- events
// "Notify me on this computer", on the home page or the Planter page.
document.addEventListener("click", async e => {
  if (!e.target.closest('[data-pl="notify"]') || !plCanNotify()) return;
  await Notification.requestPermission();
  sigs.plMsg = sigs.plStats = null;
  render();
});

// A zone's name and setup are saved right away. Its water schedule waits for Save.
$("#pl-zones").addEventListener("input", e => {
  const el = e.target.closest("[data-zw]");
  if (el) plMarkDirty(Number(el.dataset.zone));
});
$("#pl-zones").addEventListener("change", e => {
  const el = e.target.closest("[data-zw]");
  if (!el) return;
  const zone = Number(el.dataset.zone);
  plZoneDrafts[zone] = plReadSchedule(zone);
  if (el.dataset.zw === "mode") render();   // shows the moisture box, or the date and times
  else plMarkDirty(zone);
});
// A time picker: the planter waters on the hour, so the time snaps to it.
$("#pl-zones").addEventListener("change", e => {
  const t = e.target.closest("[data-ztime]");
  if (!t) return;
  const zone = Number(t.dataset.zone);
  plZoneDrafts[zone] = plReadSchedule(zone);
  render();
});
$("#pl-zones").addEventListener("click", async e => {
  const add = e.target.closest("[data-ztimeadd]"), del = e.target.closest("[data-ztimedel]"), sv = e.target.closest("[data-zsavebtn]"), dc = e.target.closest("[data-zdiscard]");
  if (sv) return plSaveSchedule(Number(sv.dataset.zsavebtn));
  if (dc) { delete plZoneDrafts[Number(dc.dataset.zdiscard)]; sigs.plZones = null; render(); return; }
  if (!add && !del) return;
  const zone = Number((add ? add.dataset.ztimeadd : del.dataset.zone)), d = plReadSchedule(zone);
  let hours = (d.wateringHours || []).slice();
  if (del) hours.splice(Number(del.dataset.ztimedel), 1);
  else { const next = [7, 19, 12, 6, 18, 9, 15, 21].find(h => !hours.includes(h)) ?? [...Array(24).keys()].find(h => !hours.includes(h)); if (next != null) hours = [...hours, next].sort((a, b) => a - b); }
  plZoneDrafts[zone] = { ...d, wateringHours: hours };
  render();
  if (add) document.querySelector(`[data-zwater="${zone}"] [data-ztimeadd]`)?.focus();
});
$("#pl-zones").addEventListener("change", async e => {
  const el = e.target.closest("[data-zf]");
  if (!el || !pl) return;
  const zone = Number(el.dataset.zone), f = el.dataset.zf;
  if (f === "setup") {
    if (await cmpAct({ action: "zone-setup", zone, setup: el.value })) plFlash(`Zone ${zone} is now ${el.value === "manual" ? "part of the normal garden (sensor only)" : "part of the auto planter"}.`);
    return;
  }
  if (f === "name") { const v = el.value.trim(); if (!v) { notice("Give the zone a name.", "error"); return; } return plSaveSettings(plZoneSettings(zone, { name: v }), "Zone renamed."); }
  const v = f === "enabled" ? el.checked : f === "mode" ? el.value : Number(el.value);
  await plSaveSettings(plZoneSettings(zone, { [f]: v }));
});
$("#pl-lines").addEventListener("click", e => {
  const b = e.target.closest("[data-line]");
  if (!b || !pl) return;
  const pick = new Set(plLines ?? plZones().map(s => `z${s.zone}`));
  pick.has(b.dataset.line) ? pick.delete(b.dataset.line) : pick.add(b.dataset.line);
  plLines = pick;
  render();
});
$("#pl-connections").addEventListener("change", e => {
  const r = e.target.closest('input[name="plconn"]');
  if (!r) return;
  try { localStorage.setItem("commune.plConn", r.value); } catch {}
  sigs.plConn = null; render();
});
$("#pl-check").addEventListener("click", async () => {
  try {
    const r = await api("/api/planter/import", {});
    let n = r.imported.length;
    if (pl?.bridge?.url) { const sy = await api("/api/planter/sync", {}); n += sy.imported; }
    notice(n ? `Imported ${plural(n, "report", "reports")} from the planter.` : r.errors.length ? esc(r.errors.join("; ")) : "Nothing new from the planter.", r.errors.length ? "warn" : "");
  } catch (e) { notice(esc(e.message), "error"); }
  plRev = null; pl = null; await refresh();
});
$("#pl-bridge").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target;
  try {
    const r = await api("/api/planter/bridge", { url: f.url.value, key: f.key.value });
    f.key.value = "";
    notice(f.url.value ? `Connected to the bridge${r.imported ? `: imported ${plural(r.imported, "report", "reports")}` : ""}.` : "The bridge is turned off.");
  } catch (ex) { clearFormErrors(f); showFormErrors([[/\bkey\b/i.test(ex.message) ? f.key : f.url, ex.message]]); return; }  // in red, on the field
  plBridgeShown = false; plRev = null; pl = null; await refresh();
});
$("#pl-sync").addEventListener("click", async () => {
  try { const r = await api("/api/planter/sync", {}); notice(r.imported ? `Imported ${plural(r.imported, "report", "reports")} from the bridge.` : "Synced: nothing new from the bridge."); }
  catch (e) { notice(esc(e.message), "error"); }
  plRev = null; pl = null; await refresh();
});
$("#step-planter").addEventListener("click", async e => {
  const zt = e.target.closest("[data-zone-toggle]"), ze = e.target.closest("[data-zone-edit]"), zf = e.target.closest("[data-zone-fix]"), fold = e.target.closest("[data-fold]");
  // Zone and fold headers open and close by clicking anywhere on them, not only on their arrow.
  const head = !zt && !ze && !zf && !fold && !e.target.closest("button, a, input, select, textarea, label") && e.target.closest(".pl-zhead, .pl-fold-head");
  if (head) { head.querySelector("[data-zone-toggle], [data-fold]")?.click(); return; }
  if (zt) { const z = zt.dataset.zoneToggle, st = plOpenState(); plSetOpen({ zones: { ...(st.zones || {}), [z]: !(st.zones || {})[z] } }); render(); return; }
  if (ze) { const z = Number(ze.dataset.zoneEdit); plEditZone = plEditZone === z ? null : z; render(); return; }
  if (zf) { await plSaveSettings(plZoneSettings(Number(zf.dataset.zoneFix), { enabled: zf.dataset.v === "on" })); return; }
  if (fold) { const k = fold.dataset.fold; plSetOpen({ [k]: !plOpenState()[k] }); render(); return; }
  const b = e.target.closest("[data-pl]");
  if (!b) return;
  const act = b.dataset.pl, zone = Number(b.dataset.zone);
  const current = () => (pl.growing[String(zone)] || []).map(g => g.find.upload + "/" + g.find.entry);
  if (act === "range") { plRange = b.dataset.v; try { localStorage.setItem("commune.plRange", plRange); } catch {} render(); }
  else if (act === "ungrow") await plGrow(zone, current().filter(k => k !== b.dataset.key));
  else if (act === "card-import") {
    try { const r = await api("/api/planter/card/import", { path: b.dataset.path });
      notice(`Imported ${plural(r.readings, "reading", "readings")} and ${plural(r.events, "event", "events")} from the card${r.skipped ? ` (${r.skipped} lines without a time were skipped)` : ""}.`); }
    catch (ex) { notice(esc(ex.message), "error"); }
    plRev = null; pl = null; await refresh();
  }
  else if (act === "card-write") {
    try { await api("/api/planter/card/write", { path: b.dataset.path }); notice("Settings written to the card. Put it back in the planter: it uses them at its next wake."); }
    catch (ex) { notice(esc(ex.message), "error"); }
  }
  else if (act === "adopt" || act === "resend") {
    try { await api("/api/planter/board", { action: act, device: b.dataset.device }); notice(act === "adopt" ? "Commune now uses the planter's settings." : "Commune's settings will reach the planter at its next report, or write them to its SD card."); }
    catch (ex) { notice(esc(ex.message), "error"); }
    sigs.plSettings = null; plRev = null; pl = null; await refresh();
  }
  else if (act === "dismiss") { try { await api("/api/planter/dismiss", {}); pl.errors = []; render(); } catch (ex) { notice(esc(ex.message), "error"); } }
});
