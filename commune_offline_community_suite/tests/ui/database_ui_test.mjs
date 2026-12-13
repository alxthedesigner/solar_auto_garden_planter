// Browser tests for choosing resources on the Database page: click anywhere on a resource to add it to the queue (it
// stays highlighted, no checkmark), the queue box at the bottom right (the same list as the Queue pop-up in the top
// bar), and saving the queue as a package, new or added to one you have. Runs in a real (headless) Chrome against the
// real Commune server, with its data in a throwaway folder (see harness.mjs).
//   node --test tests/ui/database_ui_test.mjs         (from commune_offline_community_suite/)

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
const queued = () => ev(`return [...picked].sort()`);
let A, B, C;  // three resources that can be added

test("the left sidebar has topics only: no Packages section", async () => {
  await go("#pick");
  assert.equal(await ev(`return !!T.q("#side-pkgs") || !!T.q("#step-pick .sidebar .side-pkg")`), false);
  assert.equal(await ev(`return T.qa("#step-pick .sidebar .eyebrow").map(e => e.textContent)`).then(x => x.join()), "Topics");
  [A, B, C] = await ev(`return T.qa(".lib.pickable").slice(0, 3).map(r => r.dataset.pickrow)`);
  assert.ok(A && B && C, "three resources to pick");
});

test("click anywhere on a resource to add it: it stays highlighted, with no checkmark; click again to take it out", async () => {
  await go("#pick");
  assert.equal(await ev(`return T.qa('.lib.pickable .btn.add, .lib.pickable .icon-add').length`), 0);   // no + or ✓ buttons
  await ev(`${row(A)}.querySelector(".desc").click()`);                                                 // its description
  assert.deepEqual(await queued(), [A]);
  assert.equal(await ev(`return ${row(A)}.classList.contains("added")`), true);
  assert.equal(await ev(`return ${row(A)}.querySelector(".lib-pick").getAttribute("aria-pressed")`), "true");
  assert.match(await ev(`return T.text('.lib[data-pickrow="${A}"]')`), /In your queue/);
  assert.equal(await ev(`return getComputedStyle(${row(A)}).backgroundColor`), "rgb(217, 240, 230)");    // highlighted
  assert.equal(await ev(`return ${row(A)}.querySelector("svg path[d^='M5 12l5 5']") === null`), true);   // no checkmark
  await ev(`${row(A)}.click()`);                                                                         // the row's edge
  assert.deepEqual(await queued(), []);
  assert.equal(await ev(`return ${row(A)}.classList.contains("added")`), false);
  // its own buttons don't add it
  await ev(`${row(A)}.querySelector('[data-act="preview-lib"]').click()`);
  await waitFor(`T.q("#preview").open`, "the preview");
  assert.deepEqual(await queued(), []);
  await ev(`T.q("#preview").close()`);
});

test("the queue box shows at the bottom right with the same list as the Queue pop-up, and only while something is queued", async () => {
  await go("#pick");
  assert.equal(await ev(`return T.q("#q-dock").hidden`), true);                // nothing queued yet
  await ev(`${row(A)}.click()`); await ev(`${row(B)}.click()`);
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

test("the page ran without errors", () => {
  assert.deepEqual(pageErrors, []);
});
