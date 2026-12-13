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
  const switchTo = t.others.length ? `switch the feed line to ${t.others.join(" or ")}` : "switch the feed line to your overflow drum";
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

function renderPlanterHome() {
  const P = S.planter;
  const zones = (P?.zones || []).map(z => `zone ${z.zone} ${fmtN(z.moisture)}% moist`).join(" · ");
  const tanks = P?.tanks?.length > 1 ? P.tanks.map(t => `${t.name} ${t.level}`).join(" · ") : P?.tank ? `tank ${P.tank}` : "";
  const t = !P?.readings ? "No readings from the planter yet. Start its bridge (see automated_planter_system/README.md)."
    : `Last report ${ago(P.last)}${zones ? " · " + zones : ""}${P.battery != null ? ` · battery ${fmtN(P.battery)}%` : ""}${tanks ? " · " + tanks : ""}${P.lastWatered ? ` · watered ${ago(P.lastWatered)}` : ""}`;
  const html = plLowTankHtml(P) + esc(t);
  if (changed("plStats", html)) $("#pl-stats").innerHTML = html;
}

function renderPlanterStep() {
  renderPlTabs();                                   // compare.js: Watering | Compare & impact | Log (and a plant journey)
  if ((!pl || (S.planter?.rev ?? null) !== plRev) && !plLoading && !plErr) loadPlanter();
  plNeedCompare();                                  // compare.js: the plantings, beds and changelog
  if (plTab === "compare") renderPlCompare();
  if (plTab === "log") renderPlLog();
  if (plTab === "journey") renderPlJourney();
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
  renderPlSettings();
  renderPlFolds();
}

// The zones the planter reports it has (2 zones on one tank until it reports), with your settings for each, its
// setup (auto planter or normal garden, from the comparison) and the latest soil moisture.
function plZones() {
  const last = pl.readings[pl.readings.length - 1] || {};
  return pl.layout.zones.map((l, i) => {
    const s = pl.settings.zones.find(z => z.zone === l.zone) || { zone: l.zone, name: `Zone ${l.zone}` };
    const c = cmp?.zones.find(z => z.zone === l.zone);
    return { ...s, tank: l.tank, color: PL_COLORS[i % PL_COLORS.length], setup: c?.setup || "auto",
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
    const k = `${x.kind}:${x.name.toLowerCase()}`, g = by.get(k) || { name: x.name, kind: x.kind, times: 0, last: "", find: x.find };
    g.times++; if (x.date > g.last) g.last = x.date; by.set(k, g);
  });
  return [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
}
const plRecentProblems = zone => {  // pests, mold, algae and weeds seen in the last 30 days (helpful visitors don't count)
  const since = plIso(new Date(Date.now() - 30 * 86400000));
  return (cmp?.sightings || []).filter(x => x.zone === zone && x.kind !== "helpful" && x.date >= since).length;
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
          <h4><span class="pl-dot" style="background:${z.color}"></span>Zone ${z.zone} · ${esc(z.name)}</h4>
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
    const seenHtml = `<div class="pl-head"><h4>Pests and visitors</h4><button type="button" class="btn small" data-log="sighting" data-zone="${z.zone}">+ Log a pest or visitor</button></div>
      ${seen.length ? `<ul class="pl-seen">${plTen(skey, seen).map(g => `<li><span class="pill ${g.kind === "helpful" ? "on-soft" : "warn"}">${esc(plCap(CMP_SIGHT_SHORT[g.kind]))}</span>
          <b>${esc(g.name)}</b><span class="small muted">seen ${plural(g.times, "time", "times")} · last ${esc(plShortDate(g.last))}</span></li>`).join("")}</ul>${plMoreBtn(skey, seen.length)}`
        : `<p class="small muted">Nothing spotted here yet. Scan a pest with the garden identifier, then press <b>Add to a planter zone</b> on <a href="#field">Garden identification</a>, or log one here.</p>`}`;
    const fld = (label, name, attrs, hidden = false) => `<label ${hidden ? "hidden" : ""}>${label}<input type="number" data-zf="${name}" data-zone="${z.zone}" value="${z[name]}" ${attrs}></label>`;
    const water = `<div class="pl-zwater">
        <div class="pl-head"><h4>Watering</h4>${many ? `<span class="small muted">From ${esc(plTankName(z.tank))}</span>` : ""}</div>
        <label class="pl-check"><input type="checkbox" data-zf="enabled" data-zone="${z.zone}" ${z.enabled ? "checked" : ""}> Water this zone automatically</label>
        ${warn ? `<div class="notice warn pl-zwarn">${esc(warn[0])} <button type="button" class="btn small" data-zone-fix="${z.zone}" data-v="${warn[2]}">${warn[1]}</button></div>` : ""}
        ${z.enabled ? `<div class="pl-grid2">
          <label>When to water<select data-zf="mode" data-zone="${z.zone}"><option value="moisture" ${z.mode !== "schedule" ? "selected" : ""}>When the soil gets dry</option><option value="schedule" ${z.mode === "schedule" ? "selected" : ""}>On a schedule</option></select></label>
          ${fld("Water when moisture is below (%)", "moistureBelow", 'min="0" max="100"', z.mode === "schedule")}
          ${fld("Every how many days", "everyDays", 'min="1" max="14"', z.mode !== "schedule")}
          ${fld("Water each time (ml)", "ml", 'min="0" max="20000" step="10"')}
          ${fld("Most in one day (ml)", "maxMlPerDay", 'min="0" max="100000" step="50"')}
        </div>` : ""}
      </div>`;
    return `<section class="card pl-zbox" data-zone="${z.zone}">${head}${edit}
      <div class="pl-head"><h4>Plants in this zone</h4><button type="button" class="btn small" data-log="planting" data-zone="${z.zone}">+ Add a crop</button></div>
      ${plantHtml}${findHtml}${seenHtml}${water}</section>`;
  }).join("");
  if (changed("plZones", [html])) $("#pl-zones").innerHTML = html;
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
    const line = left != null ? `<span class="small pl-tile-strong">left in the ${pumped || pl.layout.tanks.length === 1 ? "barrel" : "drum"}</span>` : "";
    const sub = [ml && left != null ? `at ${ml} ml each` : "", pumped ? header : "", pumped && lastPump ? `pumped ${ago(lastPump.time)}` : "",
      lv && lv !== "ok" ? (pumped ? "The pump waits for rain" : "Its valves stay shut until it refills") : "",
      pl.layout.tanks.length > 1 && fed.length ? `Feeds ${fed.map(z => esc(z.name)).join(", ")}` : ""].filter(Boolean).join(" · ");
    return tile(esc(pumped && pl.layout.tanks.length === 1 ? "Rain barrel" : plTankName(n)), big, sub, lv && lv !== "ok" ? "warn" : "", line);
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

function plTankName(n) { return pl.settings.tanks.find(t => t.tank === n)?.name || `Drum ${n}`; }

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

// ---------------------------------------------------------------- planter settings (right side)
const PL_HOUR_SETS = [["Morning & evening", [7, 19]], ["Every 4 hours", [2, 6, 10, 14, 18, 22]], ["Every hour, 6 am–8 pm", [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]]];
const plHour = h => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;
function plHoursText(hours) {
  return `Waters at ${hours.map(plHour).join(", ")} (${plural(hours.length, "time", "times")} a day). Tap an hour to add or remove it.`;
}

function renderPlSettings() {
  const s = pl.settings, many = pl.layout.tanks.length > 1;
  const wake = [15, 30, 60, 120, 240];
  if (!wake.includes(s.wakeMinutes)) wake.push(s.wakeMinutes);
  const html = `<div class="pl-hours" role="group" aria-label="Watering times"><b class="small">Watering times</b>
      <span class="small muted" id="pl-hours-text">${esc(plHoursText(s.wateringHours))}</span>
      <div class="pl-hourgrid">${Array.from({ length: 24 }, (_, h) => `<button type="button" class="pl-hour" data-hour="${h}" aria-pressed="${s.wateringHours.includes(h)}" aria-label="Water at ${plHour(h)}">${plHour(h).replace(" ", "")}</button>`).join("")}</div>
      <div class="row-actions">${PL_HOUR_SETS.map(([l, hs], i) => `<button type="button" class="btn small" data-hours="${i}">${l}</button>`).join("")}</div></div>
    <label>Don't water when the battery is below (%)<input type="number" name="minBattery" min="0" max="90" value="${s.minBattery}"></label>
    <label>Warn me when a drum has this many waterings left<input type="number" name="warnAtWaterings" min="1" max="50" value="${s.warnAtWaterings ?? 1}"></label>
    <label>Take a reading every<select name="wakeMinutes">${wake.sort((a, b) => a - b).map(m => `<option value="${m}" ${m === s.wakeMinutes ? "selected" : ""}>${m < 60 ? `${m} minutes` : plural(m / 60, "hour", "hours")}</option>`).join("")}</select></label>
    <label>Report after this many readings<input type="number" name="reportEveryWakes" min="1" max="24" value="${s.reportEveryWakes}"></label>
    ${pl.layout.tanks.map(({ tank: n }) => `<label>${many ? `Name of tank ${n}` : "Name of the rain tank"}<input name="t${n}-name" value="${esc(plTankName(n))}" maxlength="60"></label>`).join("")}
    <p class="small muted">Watering events and skipped waterings are in the Log tab's changelog, marked "Planter".</p>`;
  if (changed("plSettings", html)) $("#pl-settings").innerHTML = html;
}

function renderPlFolds() {
  const st = plOpenState();
  $$("[data-fold]").forEach(b => {
    const k = b.dataset.fold, open = !!st[k], name = k === "log" ? "Log something" : "Planter settings";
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

// A zone's name, setup and watering: each change is saved right away.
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
// Planter settings: the hour grid and quick picks save on tap; the boxes save when you leave them.
$("#pl-settings").addEventListener("click", async e => {
  const h = e.target.closest("[data-hour]"), q = e.target.closest("[data-hours]");
  if (!h && !q) return;
  let hours = pl.settings.wateringHours.slice();
  if (h) { const n = Number(h.dataset.hour); hours = hours.includes(n) ? hours.filter(x => x !== n) : [...hours, n].sort((a, b) => a - b); }
  else hours = PL_HOUR_SETS[Number(q.dataset.hours)][1];
  if (!hours.length) { notice("Keep at least one watering time. To stop watering a zone, turn off its watering in the zone's box.", "warn"); return; }
  await plSaveSettings({ ...pl.settings, wateringHours: hours }, "Watering times saved.");
});
$("#pl-settings").addEventListener("change", async e => {
  const el = e.target;
  if (!el.name) return;
  const s = JSON.parse(JSON.stringify(pl.settings));
  const tank = el.name.match(/^t(\d+)-name$/);
  if (tank) { const t = s.tanks.find(x => x.tank === Number(tank[1])); if (t) t.name = el.value; else s.tanks.push({ tank: Number(tank[1]), name: el.value }); }
  else s[el.name] = Number(el.value);
  await plSaveSettings(s);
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
