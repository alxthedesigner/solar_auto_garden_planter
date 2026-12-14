// Shared by the browser tests: starts the real Commune server (its data in a throwaway folder) and a headless Chrome,
// and drives the page over the DevTools protocol. Needs Node 22+ and Google Chrome (or CHROME=/path/to/chrome).
//   import { useBrowser, ev, waitFor, … } from "./harness.mjs";  useBrowser();  (once, at the top of a test file)

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { before, after } from "node:test";
import assert from "node:assert/strict";

const SUITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome",
  "/usr/bin/chromium", "/usr/bin/chromium-browser", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"].find(p => fs.existsSync(p));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

let tmp, server, chrome, ws, msgId = 0;
export let data, url;  // the server's data folder (tmp/data) and address
const pending = new Map();
export const pageErrors = [];

export function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, m => m.error ? reject(new Error(m.error.message)) : resolve(m.result));
    ws.send(JSON.stringify({ id, method, params }));
  });
}
// Runs `body` (an async function body) in the page and returns its result.
export async function ev(body) {
  const r = await send("Runtime.evaluate", { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
export async function waitFor(expr, what = expr, ms = 8000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { if (await ev(`return !!(${expr});`)) return; } catch (e) { last = e; }
    await sleep(50);
  }
  throw new Error(`Timed out waiting for: ${what}${last ? ` (${last.message})` : ""}`);
}
export const idle = () => waitFor(`T.idle()`, "the page to finish loading");

// Small helpers put into the page after each load.
export const HELPERS = `
window.confirm = () => window.__confirm ?? true;
window.__downloads = [];
HTMLAnchorElement.prototype.click = function () { if (this.download) window.__downloads.push({ name: this.download, href: this.href }); };
window.T = {
  q: s => document.querySelector(s),
  qa: s => [...document.querySelectorAll(s)],
  click(sel) { const el = document.querySelector(sel); if (!el) throw new Error("nothing matches " + sel); el.click(); },
  btn(text, scope = document) {
    const root = typeof scope === "string" ? document.querySelector(scope) : scope;
    const b = [...root.querySelectorAll("button")].find(x => x.textContent.replace(/\\s+/g, " ").trim() === text);
    if (!b) throw new Error("no button: " + text);
    b.click();
  },
  text: s => (document.querySelector(s)?.textContent || "").replace(/\\s+/g, " ").trim(),
  modal: () => !document.querySelector("#pl-modal").hidden,
  mtitle: () => document.querySelector("#pl-modal-title")?.textContent || "",
  mtext: () => document.querySelector("#pl-dialog").textContent.replace(/\\s+/g, " "),
  fill(values) {
    const f = document.querySelector("#pl-mform");
    for (const [k, v] of Object.entries(values)) {
      const el = f.elements.namedItem(k);
      if (!el) throw new Error("no field " + k);
      if (el instanceof RadioNodeList) { [...el].find(r => r.value === v).checked = true; el[0].dispatchEvent(new Event("change", { bubbles: true })); continue; }
      if (el.type === "checkbox") el.checked = !!v; else el.value = v;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
  },
  save: () => document.querySelector("#pl-mform").requestSubmit(),
  merr() { const e = document.querySelector("#pl-merr"); return e && !e.hidden ? e.textContent : ""; },
  // The red message under a field of the pop-up (or of another form), "" when the field is fine.
  ferr(name, form = "#pl-mform") {
    const el = typeof name === "string" && !name.startsWith("#") ? document.querySelector(form).elements.namedItem(name) : document.querySelector(name);
    if (!el || el.getAttribute("aria-invalid") !== "true") return "";
    return document.getElementById(el.getAttribute("aria-describedby"))?.textContent || "";
  },
  flash: () => document.querySelector("#pl-flash").hidden ? "" : document.querySelector("#pl-flash-text").textContent,
  notice() { const n = document.querySelector("#notice"); return n.hidden ? "" : n.textContent; },
  idle: () => !cmpLoading && !plLoading && !logLoading && !jLoading && !!cmp && !!pl,
  settled: async () => { await plSaving; },
  zone: n => document.querySelector('.pl-zbox[data-zone="' + n + '"]'),
  setZ(zone, field, value) {
    const el = document.querySelector('.pl-zbox[data-zone="' + zone + '"] [data-zf="' + field + '"], .pl-zbox[data-zone="' + zone + '"] [data-zw="' + field + '"]');
    if (!el) throw new Error("no zone field " + field);
    if (el.type === "checkbox") el.checked = !!value; else el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  },
  // a zone's water schedule is sent only when its Save is pressed
  saveZ(zone) { const b = document.querySelector('[data-zsavebtn="' + zone + '"]'); if (!b) throw new Error("no Save for zone " + zone); b.click(); },
  server: async () => { await plSaving; return (await fetch("/api/planter/compare?all=1")).json(); },
  planter: async () => { await plSaving; return (await fetch("/api/planter")).json(); },          // after any save on its way
  zoneSettings: async z => { await plSaving; return (await (await fetch("/api/planter")).json()).settings.zones.find(x => x.zone === z); },
  plant: (crop, zone) => cmp.plantings.find(p => p.crop === crop && (p.zone || 0) === zone),
  box: id => document.querySelector('.pl-plant[data-planting="' + id + '"]'),
  rowCells: (table, id) => { const tr = document.querySelector(table + ' tr[data-row="' + id + '"], ' + table + ' tr[data-mrow="' + id + '"]'); return tr ? [...tr.children].map(c => c.textContent.replace(/\\s+/g, " ").trim()) : null; },
};`;

export async function load(hash = "#planter") {
  try { await ev(`window.__oldPage = true;`); } catch {}  // so we wait for the new page, not the one being left
  await send("Page.navigate", { url: `${url}/?load=${Date.now()}${hash}` });  // a new address each time: a real reload
  await waitFor(`!window.__oldPage && document.readyState === "complete" && typeof renderPlCompare === "function"`, "page load");
  await ev(HELPERS);
  await waitFor(`T.idle()`, "data");
}
export const openZones = (...zs) => ev(`plSetOpen({ zones: Object.fromEntries([${zs.join(",")}].map(z => [z, true])) }); render();`);
export const openLog = async (kind, extra = "") => { await ev(`plOpenLog("${kind}", { ${extra} })`); await waitFor(`T.modal()`, "the pop-up"); };
export const saveModal = async () => { await ev(`T.save()`); await waitFor(`!T.modal() || T.merr()`, "the pop-up to save"); await idle(); };

// Starts the server and Chrome before the file's tests, and stops them after. hash: the page to open first.
export function useBrowser(hash = "#planter") {
  before(async () => {
    assert.ok(CHROME, "Google Chrome wasn't found. Set CHROME=/path/to/chrome");
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pl-ui-"));
    data = path.join(tmp, "data");
    fs.mkdirSync(data);
    server = spawn("python3", [path.join(SUITE, "tests", "commune_test_server.py"), data], { cwd: SUITE });
    const port = await new Promise((resolve, reject) => {
      let out = "", err = "";
      server.stdout.on("data", d => { out += d; const m = out.match(/READY (\d+)/); if (m) resolve(m[1]); });
      server.stderr.on("data", d => { err += d; });
      server.on("exit", c => reject(new Error(`Test server stopped (${c}): ${err}`)));
    });
    url = `http://127.0.0.1:${port}`;
    const profile = path.join(tmp, "chrome");
    chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
      "--no-default-browser-check", "--disable-gpu", "--window-size=1280,1800", "about:blank"], { stdio: "ignore" });
    let devPort;
    for (let i = 0; i < 200 && !devPort; i++) {
      try { devPort = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(50); }
    }
    assert.ok(devPort, "Chrome didn't start");
    const targets = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
    ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      else if (m.method === "Runtime.exceptionThrown") pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      else if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") pageErrors.push(m.params.args.map(a => a.value ?? a.description).join(" "));
    };
    await send("Runtime.enable");
    await send("Page.enable");
    await load(hash);
    await ev(`localStorage.clear(); sessionStorage.clear();`);
    await load(hash);
  });

  after(async () => {
    try { ws?.close(); } catch {}
    chrome?.kill();
    server?.kill();
    await sleep(200);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  });
}
