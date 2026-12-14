// Browser tests for choosing resources on the Database page: click anywhere on a resource to add it to the queue (it
// stays highlighted, no checkmark), the queue box at the bottom right (the same list as the Queue pop-up in the top
// bar), and saving the queue as a package, new or added to one you have. Runs in a real (headless) Chrome against the
// real Commune server, with its data in a throwaway folder (see harness.mjs).
//   node --test tests/ui/database_ui_test.mjs         (from commune_app/)

import { test } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, ev, waitFor, sleep, pageErrors } from "./harness.mjs";

useBrowser();

async function go(hash) {
  await ev(`location.hash = "${hash}"`);
  await waitFor(`!T.q("#step-${hash.slice(1)}").hidden`, `the ${hash} page`);
  await sleep(200);
}
const row = name => `T.q('.lib[data-pickrow="${name}"]')`;
const addBtn = name => `T.q('.lib[data-pickrow="${name}"] .lib-add')`;
const queued = () => ev(`return [...picked].sort()`);
let A, B, C;  // three resources that can be added

test("the left sidebar has topics only: no Packages section", async () => {
  await go("#pick");
  assert.equal(await ev(`return !!T.q("#side-pkgs") || !!T.q("#step-pick .sidebar .side-pkg")`), false);
  assert.equal(await ev(`return T.qa("#step-pick .sidebar .eyebrow").map(e => e.textContent)`).then(x => x.join()), "Topics");
  [A, B, C] = await ev(`return T.qa(".lib.pickable").slice(0, 3).map(r => r.dataset.pickrow)`);
  assert.ok(A && B && C, "three resources to pick");
});

test("clicking a resource opens its details and your notes; + Add puts it in the queue, highlighted in mint", async () => {
  await go("#pick");
  // the row opens the details pop-up (not the queue)
  await ev(`${row(A)}.querySelector(".desc").click()`);
  await waitFor(`T.q("#lib-info").open`, "the details pop-up");
  assert.deepEqual(await queued(), []);
  assert.equal(await ev(`return T.text("#lib-info-title")`), await ev(`return S.libraries[${JSON.stringify(A)}].title`));
  const facts = await ev(`return T.qa("#lib-info .lib-facts dt").map(d => d.textContent)`);
  assert.deepEqual(facts.slice(0, 2), ["Size", "Status"]);
  assert.ok(await ev(`return T.qa("#lib-info .lib-covers li").length > 0`));                  // the topics it covers
  // the eye button previews the website or file, as on the row
  await ev(`T.q('#lib-info-foot .eye-btn[data-act="preview-lib"]').click()`);
  await waitFor(`T.q("#preview").open`, "the preview");
  await ev(`T.q("#preview").close()`);
  // in the dark colorway, like the rest of the Database
  assert.equal(await ev(`return getComputedStyle(T.q("#lib-info")).backgroundColor`), "rgb(55, 106, 93)");
  // your notes are saved for it, and the row says so
  await ev(`const t = T.q("#lib-notes-form textarea"); t.value = "Get the full version next time"; t.dispatchEvent(new Event("input", { bubbles: true }))`);
  assert.equal(await ev(`return T.text("#lib-note-count")`), "30 of 2000 characters");
  await ev(`T.q('#lib-info [data-act="lib-note-save"]').click()`);
  await waitFor(`S.notes?.[${JSON.stringify(A)}] === "Get the full version next time"`, "the notes to save");
  assert.match(await ev(`return T.text('.lib[data-pickrow="${A}"]')`), /Your notes/);
  // Add to queue from the pop-up
  await ev(`T.q('#lib-info-foot [data-act="pick"]').click()`);
  assert.deepEqual(await queued(), [A]);
  assert.equal(await ev(`return T.text('#lib-info-foot [data-act="pick"]')`), "Take out of the queue");
  await ev(`T.q("#lib-info").close()`);
  assert.equal(await ev(`return ${row(A)}.classList.contains("added")`), true);
  assert.match(await ev(`return T.text('.lib[data-pickrow="${A}"]')`), /In your queue/);
  assert.equal(await ev(`return getComputedStyle(${row(A)}).backgroundColor`), "rgb(168, 227, 204)");   // highlighted: mint
  // + Add on the row toggles it too, without opening anything
  await ev(`${addBtn(A)}.click()`);
  assert.deepEqual(await queued(), []);
  assert.equal(await ev(`return T.q("#lib-info").open`), false);
  assert.equal(await ev(`return getComputedStyle(${row(A)}).backgroundColor`), "rgb(63, 114, 102)");    // plain: the row green
  // its own buttons don't open the details
  await ev(`${row(A)}.querySelector('[data-act="preview-lib"]').click()`);
  await waitFor(`T.q("#preview").open`, "the preview");
  assert.equal(await ev(`return T.q("#lib-info").open`), false);
  await ev(`T.q("#preview").close()`);
  await ev(`await api("/api/note", { name: ${JSON.stringify(A)}, text: "" }); await refresh();`);
});

test("the queue box shows at the bottom right with the same list as the Queue pop-up, and only while something is queued", async () => {
  await go("#pick");
  assert.equal(await ev(`return T.q("#q-dock").hidden`), true);                // nothing queued yet
  await ev(`${addBtn(A)}.click()`); await ev(`${addBtn(B)}.click()`);
  await waitFor(`!T.q("#q-dock").hidden`, "the queue box");
  const box = await ev(`const r = T.q("#q-dock").getBoundingClientRect(); return { right: innerWidth - r.right, bottom: innerHeight - r.bottom, pos: getComputedStyle(T.q("#q-dock")).position }`);
  assert.equal(box.pos, "fixed");
  assert.ok(box.right <= 24 && box.bottom <= 24, JSON.stringify(box));
  assert.match(await ev(`return T.text("#q-dock-sum")`), /^2 items · /);
  const titles = await ev(`return [${JSON.stringify(A)}, ${JSON.stringify(B)}].map(n => S.libraries[n].title)`);
  for (const t of titles) assert.ok((await ev(`return T.text("#q-dock-list")`)).includes(t), t);
  // the top bar's Queue still works, with the same rows
  await ev(`T.click("#queue-btn")`);
  await waitFor(`T.q("#queue").open`);
  assert.equal(await ev(`return T.text("#queue-list")`), await ev(`return T.text("#q-dock-list")`));
  await ev(`T.q("#queue").close()`);
  // taking one out from the box: the row on the page goes back to normal
  await ev(`T.q('#q-dock-list [data-act="pick"][data-name="${B}"]').click()`);
  assert.deepEqual(await queued(), [A]);
  assert.equal(await ev(`return ${row(B)}.classList.contains("added")`), false);
  // it starts as just its title bar; clicking anywhere on that opens it, and again closes it; remembered
  assert.equal(await ev(`return T.q("#q-dock").classList.contains("min")`), true);
  assert.equal(await ev(`return getComputedStyle(T.q("#q-dock-body")).display`), "none");
  await ev(`T.click("#q-dock-title")`);
  assert.equal(await ev(`return T.q("#q-dock").classList.contains("min") || store.get("commune.qdockMin")`), false);
  assert.notEqual(await ev(`return getComputedStyle(T.q("#q-dock-body")).display`), "none");
  await ev(`T.click("#q-dock-sum")`);
  assert.equal(await ev(`return T.q("#q-dock").classList.contains("min")`), true);
  await ev(`T.click("#q-dock-min")`);                                           // the arrow does the same
  assert.equal(await ev(`return T.q("#q-dock").classList.contains("min")`), false);
  // not on other pages
  await go("#field");
  assert.equal(await ev(`return T.q("#q-dock").hidden`), true);
  await go("#pick");
  assert.equal(await ev(`return T.q("#q-dock").hidden`), false);
  // no drive yet: the box points to choosing one
  assert.equal(await ev(`return T.q('#q-dock-foot a[href="#drive"]')?.textContent.trim()`), "Choose a drive →");
});

test("the queue box has no package picker; + box next to Clear saves the queue as a package", async () => {
  await go("#pick");
  assert.equal(await ev(`return !!T.q("#q-dock-pkg") || /Save the queue in/.test(T.text("#q-dock"))`), false);
  const order = await ev(`return T.qa("#q-dock-foot button, #q-dock-foot a").map(b => b.dataset.act || b.getAttribute("href"))`);
  assert.deepEqual(order.slice(0, 2), ["clear", "save-pkg"]);                    // right after Clear
  assert.match(await ev(`return T.text('#q-dock-foot [data-act="save-pkg"]')`), /^\+/);
  assert.ok(await ev(`return !!T.q('#q-dock-foot [data-act="save-pkg"] svg')`)); // the box icon
  await ev(`T.q('#q-dock-foot [data-act="save-pkg"]').click()`);
  await waitFor(`T.q("#save-pkg").open`, "the Create package pop-up");
  await ev(`T.q('#save-pkg-form [name="name"]').value = "Seed saving"; T.q('#save-pkg [type="submit"]').click()`);
  await waitFor(`S.packages.some(p => p.name === "Seed saving")`, "the new package");
  assert.deepEqual(await ev(`return S.packages.find(p => p.name === "Seed saving").libraries`), [A]);
  assert.match(await ev(`return T.notice()`), /Created “Seed saving”/);
});

test("your saved packages show on the Database banner: + puts the whole package in the queue, and its resources can be seen", async () => {
  await go("#pick");
  await waitFor(`/Seed saving/.test(T.text("#db-pkg-list"))`, "the saved package on the banner");
  const card = `T.qa("#db-pkg-list .db-pkg").find(c => /Seed saving/.test(c.textContent))`;
  assert.equal(await ev(`return ${card}.classList.contains("added")`), true);   // it's in the queue already
  // take it out, then + puts the whole package back in
  await ev(`${card}.querySelector('[data-act="pkg-toggle"]').click()`);
  await waitFor(`!picked.has(${JSON.stringify(A)})`, "the package out of the queue");
  assert.equal(await ev(`return ${card}.querySelector('[data-act="pkg-toggle"]').getAttribute("aria-label")`), "Add the whole Seed saving package to the queue");
  await ev(`${card}.querySelector('[data-act="pkg-toggle"]').click()`);
  await waitFor(`picked.has(${JSON.stringify(A)})`, "the whole package in the queue");
  // What's inside lists its resources, on the banner and in the queue box
  const title = await ev(`return S.libraries[${JSON.stringify(A)}].title`);
  await ev(`${card}.querySelector("details.inside summary").click()`);
  assert.ok((await ev(`return ${card}.querySelector("details.inside ul").textContent`)).includes(title));
  const row = `T.qa("#q-dock-list .q-row").find(r => /Seed saving/.test(r.textContent))`;
  assert.match(await ev(`return ${row}.querySelector(".kind").textContent`), /Package/);
  await ev(`${row}.querySelector("details.inside summary").click()`);
  assert.equal(await ev(`return ${row}.querySelector("details.inside").open`), true);
  assert.ok((await ev(`return ${row}.querySelector("details.inside ul").textContent`)).includes(title));
  // the whole package row opens and closes it too, not just its arrow; its X still only removes
  await ev(`${row}.querySelector("b").click()`);
  assert.equal(await ev(`return ${row}.querySelector("details.inside").open`), false);
  await ev(`${row}.click()`);
  assert.equal(await ev(`return ${row}.querySelector("details.inside").open`), true);
  await ev(`${card}.querySelector("b").click()`);                                  // the banner's card too
  assert.equal(await ev(`return ${card}.querySelector("details.inside").open`), false);
  // in the queue, the card is mint like a queued resource row; otherwise the row green
  assert.equal(await ev(`return getComputedStyle(${card}).backgroundColor`), "rgb(168, 227, 204)");
  // one queue in two places: opening a package in the box opens it in the Queue pop-up too, and the buttons match
  await ev(`const r = ${row}; if (!r.querySelector("details.inside").open) r.click()`);
  assert.equal(await ev(`return ${row}.querySelector("details.inside").open`), true);
  await ev(`T.click("#queue-btn")`);
  await waitFor(`T.q("#queue").open`, "the Queue pop-up");
  const popRow = `T.qa("#queue-list .q-row").find(r => /Seed saving/.test(r.textContent))`;
  assert.equal(await ev(`return ${popRow}.querySelector("details.inside").open`), true);
  await ev(`${popRow}.click()`);                                                      // closing it there closes it in the box
  assert.equal(await ev(`return ${row}.querySelector("details.inside").open`), false);
  assert.equal(await ev(`return T.text("#queue-foot")`), await ev(`return T.text("#q-dock-foot")`));
  assert.equal(await ev(`return T.text("#queue-summary")`), await ev(`return T.text("#q-dock-sum")`));
  // both are dark green outside, with the light rows inside
  for (const box of ["#queue", "#q-dock"]) {
    assert.equal(await ev(`return getComputedStyle(T.q("${box}")).backgroundColor`).then(c => c.replace(/, 0\.9\d+\)$/, ")").replace("rgba", "rgb")), "rgb(34, 72, 61)", box);
    assert.equal(await ev(`return getComputedStyle(T.q("${box} .q-row")).backgroundColor`), "rgba(255, 255, 255, 0.08)", box);  // see-through green rows
    assert.equal(await ev(`return getComputedStyle(T.q("${box} .q-row b")).color`), "rgb(255, 255, 255)", box);
  }
  await ev(`T.q("#queue").close()`);
  // All packages opens the Packages list (there's no Packages button in the top bar any more)
  await ev(`T.q('#step-pick [data-act="open-packages"]').click()`);
  await waitFor(`T.q("#packages").open`, "the Packages list");
  await ev(`T.q("#packages").close()`);
});

test("Clear empties the queue, and the box goes away", async () => {
  await go("#pick");
  await ev(`T.q('#q-dock-foot [data-act="clear"]').click()`);
  await waitFor(`T.q("#q-dock").hidden`, "the box to go");
  assert.deepEqual(await queued(), []);
  assert.equal(await ev(`return T.qa(".lib.pickable.added").length`), 0);
});

test("queue box: a count circle that pops when something is added; + box and a bare arrow when closed; bare X buttons", async () => {
  await go("#pick");
  await ev(`T.q('#q-dock-foot [data-act="clear"]')?.click()`);
  await ev(`qDockMin = true; store.set("commune.qdockMin", true); render()`);
  await ev(`${addBtn(A)}.click()`);
  await waitFor(`!T.q("#q-dock").hidden`, "the queue box");
  assert.equal(await ev(`return T.text("#q-dock-count")`), "1");
  const c = await ev(`const s = getComputedStyle(T.q("#q-dock-count")); return { w: parseFloat(s.width), r: parseFloat(s.borderRadius), f: parseFloat(s.fontSize) }`);
  assert.ok(c.w >= 30 && c.r >= c.w / 2 - 1 && c.f >= 15, JSON.stringify(c));     // big, and a circle
  assert.ok(await ev(`return T.q("#q-dock-count").classList.contains("bump")`));    // it popped
  await ev(`${addBtn(B)}.click()`);
  assert.equal(await ev(`return T.text("#q-dock-count")`), "2");
  // closed: + box left of the arrow, and the arrow has no box
  const head = await ev(`const p = T.q("#q-dock-save"), a = T.q("#q-dock-min"); return { pkg: getComputedStyle(p).display !== "none" && !p.hidden, svg: !!p.querySelector("svg"),
    left: p.getBoundingClientRect().right <= a.getBoundingClientRect().left, border: getComputedStyle(a).borderTopColor, bg: getComputedStyle(a).backgroundColor }`);
  assert.ok(head.pkg && head.svg && head.left, JSON.stringify(head));
  assert.equal(head.border, "rgba(0, 0, 0, 0)");
  assert.equal(head.bg, "rgba(0, 0, 0, 0)");
  await ev(`T.q("#q-dock-save").click()`);                                         // opens Create package, doesn't open the box
  await waitFor(`T.q("#save-pkg").open`, "the Create package pop-up");
  assert.equal(await ev(`return T.q("#q-dock").classList.contains("min")`), true);
  await ev(`T.q("#save-pkg").close()`);
  // open: the + box moves to the bottom, and the arrow keeps its box
  await ev(`T.click("#q-dock-title")`);
  assert.equal(await ev(`return getComputedStyle(T.q("#q-dock-save")).display`), "none");
  assert.notEqual(await ev(`return getComputedStyle(T.q("#q-dock-min")).borderTopColor`), "rgba(0, 0, 0, 0)");
  // the X buttons have no box
  assert.ok(await ev(`return T.qa("#q-dock-list .x-btn").length >= 2 && T.qa("#q-dock-list .x-btn").every(b => getComputedStyle(b).borderTopColor === "rgba(0, 0, 0, 0)" && getComputedStyle(b).backgroundColor === "rgba(0, 0, 0, 0)")`));
});

test("landing page: the same queue box at the bottom right, in the dark green, even when empty; no full-width bar", async () => {
  await go("#home");
  assert.equal(await ev(`return !!T.q("#bar")`), false);
  assert.equal(await ev(`return T.q("#q-dock").hidden`), false);
  assert.ok(await ev(`return T.q("#q-dock").classList.contains("on-green")`));
  assert.equal(await ev(`return T.text("#q-dock-count")`), "2");
  await ev(`T.q('#q-dock-foot [data-act="clear"]')?.click() || (picked.clear(), pending.length = 0, render())`);
  await waitFor(`T.text("#q-dock-count") === "0"`, "the queue to empty");
  assert.equal(await ev(`return T.q("#q-dock").hidden`), false);
  assert.equal(await ev(`return T.q("#q-dock-save").hidden`), true);                // nothing to save
  assert.match(await ev(`return T.text("#q-dock-sum")`), /^Empty/);
});

test("rows in the queue are mint; the queue box is that green on the Database too; X and arrow buttons have no box", async () => {
  await go("#pick");
  await ev(`${addBtn(C)}.click()`);
  await waitFor(`${row(C)}.classList.contains("added")`, "the row to be added");
  assert.equal(await ev(`return getComputedStyle(${row(C)}).backgroundColor`), "rgb(168, 227, 204)");
  assert.equal(await ev(`return getComputedStyle(${row(C)}.querySelector(".info b")).color`), "rgb(22, 58, 48)");
  assert.ok(await ev(`return T.q("#q-dock").classList.contains("on-green")`));
  const bare = await ev(`return T.qa('.icon-btn[data-close], .icon-btn.x-btn').filter(b => b.offsetParent || b.closest("dialog")).map(b => getComputedStyle(b).borderTopColor)`);
  assert.ok(bare.length && bare.every(c => c === "rgba(0, 0, 0, 0)"), JSON.stringify(bare));
  await ev(`${addBtn(C)}.click()`);
});

test("the Database colorway: panels #376A5D, rows #3F7266 with white text, the current topic in mint", async () => {
  await go("#pick");
  const c = await ev(`const g = el => getComputedStyle(el); return { topic: g(T.q(".topic")).backgroundColor, h: g(T.q(".topic-head h3")).color,
    row: g(T.q(".topic .lib:not(.added)")).backgroundColor, name: g(T.q(".topic .lib:not(.added) b")).color, side: g(T.q("#step-pick .sidebar")).backgroundColor,
    cur: g(T.q('.cat-btn[aria-current="true"]')).backgroundColor }`);
  assert.deepEqual(c, { topic: "rgb(55, 106, 93)", h: "rgb(255, 255, 255)", row: "rgb(63, 114, 102)", name: "rgb(255, 255, 255)",
    side: "rgb(55, 106, 93)", cur: "rgb(168, 227, 204)" });
});

test("the page ran without errors", () => {
  assert.deepEqual(pageErrors, []);
});
