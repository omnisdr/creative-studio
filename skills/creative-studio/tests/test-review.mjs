#!/usr/bin/env node
// The choose-and-point page and the comment log it shares with the video editor. $0, offline. Browser parts skip without playwright-core.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { CORE, harness } from "./lib/harness.mjs";

const h = harness(CORE, { label: "review" }), { t, TMP } = h, D = path.join(TMP, "review"); fs.mkdirSync(path.join(D, "site/img"), { recursive: true }); const f = (n) => path.join(D, n);
const C = await h.imp("scripts/lib/comments.mjs"), R = await h.imp("scripts/review.mjs"), { ffmpegBin } = await h.imp("scripts/lib/media.mjs");
const page = (word, bg) => `<!doctype html><title>x</title><style>body{margin:0;background:${bg};font-family:sans-serif}h1{padding:60px;margin:0}.big{height:1600px}</style><h1 data-edit="headline">${word}</h1><p>Fresh every day</p><a href="https://example.com/">Order now</a><div class="big"></div><button id="last" onclick="document.title='pressed'">Last</button>`;
fs.writeFileSync(f("warm.html"), page("Warm bread", "#fff4e6")); fs.writeFileSync(f("cool.html"), page("Crisp crust", "#e6f2ff")); fs.writeFileSync(f(".env"), "SECRET=1"); fs.writeFileSync(f("site/index.html"), `<body><img src="/img/a.svg" alt="a loaf"><h1>Site</h1></body>`); fs.writeFileSync(f("site/img/a.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="tan"/></svg>`);
const get = (url, headers = {}) => new Promise((ok) => { const u = new URL(url); http.get({ host: u.hostname, port: u.port, path: u.pathname, headers }, (r) => { let b = ""; r.on("data", (d) => (b += d)); r.on("end", () => ok({ status: r.statusCode, body: b, headers: r.headers })); }); });

console.log("\n# comments");
await t("only the person accepts; done needs a sentence; the log is never rewritten", () => {
  const log = f("a.jsonl"), a = C.open(log, { item: "hero.png", x: 1.4, y: 0.5 }, "Too dark"); assert.equal(a.x, 1); assert.throws(() => C.open(log, {}, "  "), /Write what/);
  assert.throws(() => C.move(log, "c1", "accept", { by: "agent" }), /Only the person/); assert.throws(() => C.move(log, "c1", "accept", { by: "person" }), /is open/); assert.throws(() => C.move(log, "c1", "done", { by: "agent" }), /Say what changed/); assert.throws(() => C.move(log, "c9", "take", { by: "agent" }), /no comment c9/);
  C.move(log, "c1", "take", { by: "agent" }); const before = fs.readFileSync(log, "utf8"); C.move(log, "c1", "done", { by: "agent", note: "Lifted the shadows" }); assert.ok(fs.readFileSync(log, "utf8").startsWith(before)); assert.equal(C.waiting(log).length, 0);
  C.move(log, "c1", "reopen", { by: "person", note: "Still dark on the left" }); assert.match(C.say(C.waiting(log)[0]), /reopened.*Still not right: Still dark/); fs.appendFileSync(log, '{"do":"acc'); assert.equal(C.comments(C.readLog(log)).length, 1);
});
await t("the command line has no way to accept, and lists what is waiting", () => {
  const cli = (...a) => h.node([path.join(CORE, "scripts/review.mjs"), ...a, "--log", f("a.jsonl")]); assert.match(cli("list").stdout, /^c1 \[reopened\] hero\.png/); assert.notEqual(cli("accept", "c1").status, 0); assert.equal(cli("done", "c1", "--note", "Lit the left side").status, 0); assert.match(cli("list").stdout, /Nothing is waiting/);
});

console.log("\n# the page");
await t("two to four options, real files only, and nobody answering is not a choice", () => {
  const cli = (...a) => h.node([path.join(CORE, "scripts/review.mjs"), "pick", ...a, "--no-open", "--out", f("no.json")]); assert.match(cli(f("warm.html")).stderr, /two to four/); assert.match(cli(f("warm.html"), f("gone.html")).stderr, /no file/); assert.match(cli(f("warm.html"), f(".env")).stderr, /isn't a picture/);
  const r = cli(f("warm.html"), f("cool.html"), "--wait", "0.01"); assert.equal(r.status, 3); assert.match(r.stdout, /Nobody answered/); assert.ok(!fs.existsSync(f("no.json")));
});
await t("other sites can't press its buttons or read files beside the sketches", async () => {
  const s = await R.serve({ mode: "point", ask: "?", log: f("b.jsonl"), items: R.options([f("warm.html"), f("site/index.html")]).items });
  try {
    const st = JSON.parse((await get(s.url + "api/state")).body), post = (o) => fetch(s.url + "api/comment", { method: "POST", headers: o, body: JSON.stringify({ n: 0, text: "hi" }) });
    assert.ok(!JSON.stringify(st).includes(TMP), "full paths must stay out of the page"); assert.equal((await post({ origin: "https://evil.example" })).status, 403); assert.equal((await post({})).status, 403); assert.equal((await post({ origin: st.side })).status, 403); assert.equal((await post({ origin: s.url.slice(0, -1) })).status, 200);
    assert.equal((await get(s.url + "api/state", { host: "evil.example" })).status, 403); assert.equal((await get(st.side + "/0/.env")).status, 404); assert.equal((await get(st.side + "/1/..%2Fwarm.html")).status, 404); assert.equal((await get(st.side + "/1/%2e%2e/%2e%2e/etc/passwd")).status, 404);
    assert.match((await get(st.items[0].src)).body, /__inside\.js/); assert.ok(!fs.readFileSync(f("warm.html"), "utf8").includes("__inside")); assert.equal((await get(st.side + "/img/a.svg", { referer: st.items[1].src })).status, 200, "a site's own root-absolute pictures load");
  } finally { s.close(); }
});

let lib = null; try { lib = await h.imp("scripts/lib/browser.mjs"); lib.loadPlaywright(); } catch { lib = null; h.skip("the page in a browser", "playwright-core isn't installed"); }
if (lib) {
  const b = await lib.openBrowser(), start = (args) => new Promise((ok) => { const p = spawn(process.execPath, [path.join(CORE, "scripts/review.mjs"), ...args, "--no-open"], { cwd: D }); let out = ""; p.stdout.on("data", (d) => { out += d; const m = /http:\S+/.exec(out); if (m) ok({ url: m[0], end: new Promise((e) => p.on("exit", (code) => e({ code, out }))) }); }); });
  await t("choosing: the pick, the reason and the reworded headline come back; a click inside a sketch goes nowhere", async () => {
    const s = await start(["pick", "warm.html", "cool.html", "--ask", "Which opening?", "--out", "choice.json"]), p = await b.newPage({ viewport: { width: 1200, height: 900 } }); await p.goto(s.url); await p.locator(".option").nth(1).waitFor();
    const inside = p.frameLocator("iframe").nth(1), head = inside.locator("h1"); await p.locator(".option .soft:visible").nth(1).waitFor(); await head.fill("Crust that sings"); assert.equal(await p.locator(".option.on h2").textContent(), "Cool"); await inside.locator("a").click(); assert.match(await inside.locator("h1").textContent(), /sings/);
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, "pick.png"), fullPage: true });
    await p.fill("#why", "Sounds like us"); await p.click("button.go"); await p.locator(".thanks").waitFor(); const r = await s.end; assert.equal(r.code, 0); assert.match(r.out, /Chosen: Cool\. Why: Sounds like us\nNew words for headline: "Crust that sings" \(was "Crisp crust"\)/);
    const j = JSON.parse(fs.readFileSync(f("choice.json"))); assert.deepEqual(j.others, ["Warm"]); assert.match(fs.readFileSync(f("cool.html"), "utf8"), /Crisp crust/); await p.close();
  });
  await t("pointing at a web page: the element, its words and the place are kept; buttons don't fire; the page can still be used", async () => {
    const s = await start(["point", "warm.html", "--log", "p.jsonl"]), p = await b.newPage({ viewport: { width: 1200, height: 900 } }); await p.goto(s.url); const inside = p.frameLocator("iframe"); await inside.locator("html[style*=crosshair]").waitFor();
    await inside.locator("#last").click(); await p.fill(".top textarea", "Make this bigger"); if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, "point.png") }); await p.click("text=Add comment"); await p.locator(".notes li").waitFor();
    const c = C.waiting(f("p.jsonl"))[0]; assert.equal(c.target, "#last"); assert.equal(c.words, "Last"); assert.ok(c.y > 0.8, `y ${c.y}`); assert.equal(c.view, "computer"); assert.equal(await inside.locator("#studio-pins button").count(), 1); assert.notEqual(await inside.locator("body").evaluate(() => document.title), "pressed");
    await p.click("text=Use the page"); await inside.locator("#last").click(); assert.equal(await inside.locator("body").evaluate(() => document.title), "pressed"); await p.click("text=Send 1 comment"); const r = await s.end; assert.match(r.out, /1 to do:\nc1 \[open\] warm\.html.*Make this bigger \| element: #last/); await p.close();
  });
  await t("answers come back with before and after; accept and send back work", async () => {
    const shot = async (n, c) => { const p = await b.newPage({ viewport: { width: 200, height: 120 } }); await p.setContent(`<body style="background:${c}">`); await p.screenshot({ path: f(n) }); await p.close(); }; await shot("b4.png", "#777"); await shot("aft.png", "#eee"); C.open(f("p.jsonl"), { item: "warm.html" }, "Second one");
    for (const id of ["c1", "c2"]) C.move(f("p.jsonl"), id, "done", { by: "agent", note: "Doubled the size", before: "b4.png", after: "aft.png" });
    const s = await start(["point", "warm.html", "--log", "p.jsonl"]), p = await b.newPage({ viewport: { width: 1200, height: 900 } }); await p.goto(s.url); await p.locator(".ba img").nth(3).waitFor(); assert.ok(await p.locator(".ba img").evaluateAll((l) => Promise.all(l.map((i) => i.decode())).then(() => true)));
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, "answers.png") });
    await p.locator("text=Yes, that's right").first().click(); await p.locator(".state.accepted").waitFor(); await p.click("text=Not yet"); await p.fill(".notes li textarea", "Too big now"); await p.click("text=Send back"); await p.locator(".state.reopened").waitFor(); await p.click("text=Send 1 comment"); assert.match((await s.end).out, /c2 \[reopened\].*Too big now/); await p.close();
  });
  if (spawnSync(ffmpegBin(), ["-version"]).status === 0) await t("pointing at a film keeps the moment; a picture keeps the spot; a phone fits the screen", async () => {
    spawnSync(ffmpegBin(), ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:d=4:r=25", "-c:v", "libvpx", "-b:v", "1M", f("film.webm")]);
    const s = await start(["point", "film.webm", "b4.png", "--log", "v.jsonl"]), p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true }); await p.goto(s.url); await p.waitForFunction(() => document.querySelector("video")?.duration > 3); assert.ok(!await p.locator("#views").isVisible(), "a film has no phone view");
    await p.locator("input[type=range]").evaluate((r) => { r.value = 500; r.dispatchEvent(new Event("input")); }); await p.waitForFunction(() => Math.abs(document.querySelector("video").currentTime - 2) < 0.1); await p.locator("video").click({ position: { x: 90, y: 50 } }); await p.fill(".top textarea", "Logo sooner"); await p.click("text=Add comment"); await p.locator(".notes li").waitFor();
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, "film.png"), fullPage: true });
    await p.click(".tabs button:nth-child(2)"); await p.locator(".hold img").click(); await p.fill(".top textarea", "Lighter"); await p.click("text=Add comment"); await p.locator(".pin").waitFor(); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "sideways scroll on a phone"); await p.click("text=Send 2 comments"); await s.end;
    const [a, c] = C.waiting(f("v.jsonl")); assert.ok(Math.abs(a.t - 2) < 0.1); assert.ok(a.x > 0.2 && a.x < 0.3, `x ${a.x}`); assert.equal(c.item, "b4.png"); assert.equal(c.t, undefined); assert.ok(Math.abs(c.x - 0.5) < 0.05); await p.close();
  });
  await b.close();
}
h.done();
