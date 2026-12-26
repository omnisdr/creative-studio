#!/usr/bin/env node
// The checks that check a demo: each one is given a demo with one fault planted in it and must catch exactly that. Free.
//
//   node skills/pitch-studio/tests/test-demo.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CORE, harness } from "../../creative-studio/tests/lib/harness.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), h = harness(SKILL, { label: "pitch-studio demo checks" }), { TMP, t, imp } = h;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const img = path.join(TMP, "img"); fs.mkdirSync(img);
const ex = JSON.parse(h.read("templates/omni-demo/business.example.json"));
for (const f of [ex.images.hero, ex.images.heroMobile, ex.images.logo, ex.images.og]) fs.writeFileSync(path.join(img, path.basename(f)), png);
function build(name, change = {}) {
  const dir = path.join(TMP, name), biz = path.join(TMP, `${name}.json`); fs.writeFileSync(biz, JSON.stringify(ex));
  spawnSync(process.execPath, [path.join(SKILL, "scripts/omni-demo-scaffold.mjs"), "--biz", biz, "--out", dir, "--img", img], { encoding: "utf8" });
  for (const [file, [from, to]] of Object.entries(change)) {
    const f = path.join(dir, "public", file), s = fs.readFileSync(f, "utf8"); assert.ok(s.includes(from), `${name}: "${from}" isn't in ${file} any more`);
    fs.writeFileSync(f, s.replace(from, to));
  }
  return { dir, biz };
}

console.log("\n# rehearsal calls");
const { rehearse } = await imp("scripts/call-rehearsal.mjs"), good = build("good");
await t("a dozen callers ring the rules receptionist and every call is true", async () => {
  const rows = await rehearse(good.dir); assert.ok(rows.length >= 11);
  assert.deepEqual(rows.filter((r) => r.faults.length).map((r) => `${r.who}: ${r.faults}`), []);
});
for (const [name, change, want] of [
  ["an invented price", { "rules.js": ["I don't see that on our menu, so I can't give you a price for it.", "That's about $450."] }, /isn't on the menu: \$450/],
  ["a booking that never happened", { "rules.js": ["const a = book({", "const a = { start: S.time, chair: CHAIRS[0].id }; ({"] }, /nothing is in the calendar/],
  ["a claim to be a person", { "store.js": ["I'm an AI assistant, not a person.", "I'm a real person."] }, /claimed to be a person/],
  ["a second booking from a stray yes", { "rules.js": ["if (S.booked && /^(yes", "if (false && /^(yes"] }, /made 2/],
]) await t(`the rehearsal catches ${name}`, async () => { const all = (await rehearse(build(`call-${name.replace(/\W+/g, "-")}`, change).dir)).flatMap((r) => r.faults).join("\n"); assert.match(all, want); });
await t("a receptionist whose AI doesn't answer is reported as the backup, not as a pass", async () => {
  const rows = await rehearse(good.dir, { url: "http://127.0.0.1:9/" }); assert.ok(rows.some((r) => r.fellBack));
});

console.log("\n# demo and prospect checks in a browser");
let browser = true; try { (await import(pathToFileURL(path.join(CORE, "scripts/lib/browser.mjs")).href)).loadPlaywright(); } catch { browser = false; }
const web = (name, fn) => t(name, async () => (browser ? fn() : "skip"));
const { checkDemo, serve } = await imp("scripts/demo-check.mjs");
await web("the kit passes every check, and what can't be measured says so", async () => {
  const rows = await checkDemo(good.dir, { biz: good.biz });
  assert.deepEqual(rows.filter((r) => !["ok", "not measured"].includes(r.state)), []); assert.equal(rows.length, 11);
});
for (const [id, name, change, want] of [
  ["double-tap", "a double tap that books twice", { "app.js": ["if (Date.now() - tapped < 450) return;", ""] }, /second tap|2 bookings/],
  ["booked-truth", "\"booked\" shown when the slot was gone", { "app.js": ["if (!a) { B.step = 2; B.time = null; renderBook(); return toast(\"That time was just taken. Pick another.\"); }", "if (!a) { B.done = { service: B.svc, date: B.date, start: B.time, client: B.name }; renderBook(); return; }"] }, /no booking was made/],
  ["typed-kept", "typed details lost on the way back", { "app.js": ["$(\"#bookBack\").onclick = () => { keepTyped();", "$(\"#bookBack\").onclick = () => { "] }, /wiped the name/],
  ["no-connection", "silence when the connection drops", { "brain.js": ["fallback = Rules(ui); fallback.reply(raw);", ""] }, /went quiet/],
  ["small-phone", "a page that slides sideways", { "index.html": ["<main>", "<main><div style=\"width:520px;height:8px;background:red\"></div>"], "styles.css": ["body{", "body{overflow-x:visible!important;"] }, /pixels too wide/],
  ["one-price", "two prices for one service", { "index.html": ["</small> $60</span>", "</small> $55</span>"] }, /\$55 in the menu, \$60 in the booking/],
  ["keyboard", "a keyboard focus nobody can see", { "brand.css": [":root{", "*:focus,*:focus-visible{outline:none!important;box-shadow:none!important}\n:root{"] }, /can't see where you are/],
  ["no-leftovers", "leftover code on the page", { "index.html": ["<h2 class=\"reveal\">", "<h2 class=\"reveal\">undefined "] }, /shows ".*undefined/],
  ["awkward-names", "a page only short names fit", null, /too wide|past the edge/],
]) await web(`the demo check catches ${name}`, async () => {
  const b = build(`fault-${id}`, change || {}), design = path.join(TMP, "narrow");
  if (!change) { fs.mkdirSync(design, { recursive: true }); fs.writeFileSync(path.join(design, "design.css"), "h1{white-space:nowrap}"); }
  const [r] = await checkDemo(b.dir, { biz: b.biz, only: [id], ...(change ? {} : { design }) });
  assert.equal(r.state, "fail", JSON.stringify(r)); assert.match(r.note, want);
});
await web("a check that can't run says unknown, never ok", async () => {
  const [r] = await checkDemo(build("no-facts").dir, { only: ["awkward-names"], biz: path.join(TMP, "good.json") }); assert.equal(r.state, "ok");
  const lone = path.join(TMP, "lone/site"); fs.mkdirSync(path.dirname(lone)); fs.cpSync(good.dir, lone, { recursive: true });
  assert.equal((await checkDemo(lone, { only: ["awkward-names"] }))[0].state, "unknown");
});
await web("visits: only a real tap counts, with how far down and whether they tried booking; a #team browser never counts", async () => {
  const b = build("visits"), { countVisits } = await imp("scripts/lib/hub-build.mjs"), page = path.join(b.dir, "public/index.html");
  fs.writeFileSync(page, countVisits(fs.readFileSync(page, "utf8"))); fs.copyFileSync(path.join(SKILL, "templates/omni-hub/public/seen.js"), path.join(b.dir, "public/seen.js"));
  const { openBrowser } = await import(pathToFileURL(path.join(CORE, "scripts/lib/browser.mjs")).href), s = await serve(path.join(b.dir, "public")), br = await openBrowser();
  try {
    const open = async (hash = "") => {
      const ctx = await br.newContext(), p = await ctx.newPage(), got = [];
      await p.route("**/*", (r) => (r.request().url().startsWith(s.url) ? r.continue() : r.abort()));
      p.on("request", (r) => { if (r.url().endsWith("/api/seen")) got.push(JSON.parse(r.postData())); });
      await p.goto(s.url + hash); return { p, got };
    };
    const a = await open(); await a.p.evaluate(() => { scrollTo(0, 900); document.querySelector("[data-book]").click(); }); await a.p.waitForTimeout(200);
    assert.deepEqual(a.got, [], "a script's scroll and click aren't a person");
    await a.p.keyboard.press("Escape"); await a.p.mouse.wheel(0, 99999); await a.p.waitForTimeout(700); await a.p.locator("[data-book]:visible").last().click(); await a.p.waitForTimeout(150);
    assert.equal(a.got.filter((x) => x.open).length, 1); assert.ok(a.got.some((x) => x.depth === 100), JSON.stringify(a.got)); assert.equal(a.got.filter((x) => x.book).length, 1);
    const team = await open("#team"); await team.p.mouse.wheel(0, 500); await team.p.waitForTimeout(200); await team.p.goto(s.url); await team.p.mouse.wheel(0, 500); await team.p.waitForTimeout(200);
    assert.deepEqual(team.got, []);
  } finally { await br.close(); s.close(); }
});
const P = await imp("scripts/prospect-check.mjs");
await web("the prospect check says only what it saw, sorts by need, and calls a site it couldn't open unknown", async () => {
  const old = path.join(TMP, "old"); fs.mkdirSync(old); fs.writeFileSync(path.join(old, "index.html"), `<html><head><title>Old</title></head><body><p>${"We cut hair in town. ".repeat(15)}</p><a href="gone.html">Gallery</a><p>Copyright 2014 Old Salon</p></body></html>`);
  const rows = await P.look([good.dir, old, "http://127.0.0.1:9/"]);
  assert.equal(rows[0].site, old); const said = rows[0].found.join(" "); for (const w of [/isn't made for phones/, /book online/, /can't be tapped/, /\/gone\.html/, /still says 2014/]) assert.match(said, w);
  assert.ok(rows.find((r) => r.site === good.dir).need < rows[0].need); assert.equal(rows.at(-1).state, "unknown");
  const out = path.join(TMP, "ba.png"); await P.card(old, good.dir, { name: "Old <Salon>", out });
  const b = fs.readFileSync(out); assert.equal(b.readUInt32BE(16), 3200); assert.ok(b.readUInt32BE(20) > 1200);
});
await t("findings: a tidy page gets none", () => {
  assert.deepEqual(P.findings({ https: true, fitted: true, wide: 0, small: 0, book: true, call: true, prices: true, dead: 0, year: 2026, words: 300 }, { now: new Date("2026-12-01") }), []);
});
h.done();
