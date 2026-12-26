#!/usr/bin/env node
// Pitch Studio validation — zero spend: the demo site kit, the pitch brief contract, the rep's Gemini skill, the demo
// hub and its Worker, all against local fakes.
//
//   node skills/pitch-studio/tests/validate.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkDocs, CORE, harness, hasFF } from "../../creative-studio/tests/lib/harness.mjs";

const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HX = harness(SKILL);
const { TMP, t, imp, read, node } = HX;
await checkDocs(HX, { workflows: ["01", "02"], roots: [SKILL, CORE] });

console.log("\n# omni-demo kit ($0)");

{
  const KIT = path.join(SKILL, "templates/omni-demo");
  const SCAF = path.join(SKILL, "scripts/omni-demo-scaffold.mjs");
  const ex = JSON.parse(read("templates/omni-demo/business.example.json"));
  const od = path.join(TMP, "omni-demo");

  await t("scaffold --check passes the example and names schema errors", () => {
    const ok = node([SCAF, "--biz", path.join(KIT, "business.example.json"), "--check"]);
    assert.equal(ok.status, 0, ok.stderr);
    const bad = structuredClone(ex);
    bad.services[0].cat = "nope"; bad.hours.closedDays = [7]; bad.categories.hair.uses = "laser";
    const bp = path.join(TMP, "bad-biz.json"); fs.writeFileSync(bp, JSON.stringify(bad));
    const r = node([SCAF, "--biz", bp, "--check"]);
    assert.equal(r.status, 1);
    for (const want of ["unknown category", "closedDays", "matches no resource type"]) assert.match(r.stderr, new RegExp(want));
  });

  await t("scaffold fills every token, reports missing images, and every JS file parses", () => {
    const r = node([SCAF, "--biz", path.join(KIT, "business.example.json"), "--out", od]);
    assert.equal(r.status, 3, "example has no images, so exit 3 is expected\n" + r.stdout + r.stderr);
    assert.match(r.stdout, /missing images/);
    const html = fs.readFileSync(path.join(od, "public/index.html"), "utf8"), toml = fs.readFileSync(path.join(od, "wrangler.toml"), "utf8");
    assert.ok(!/\{\{\w+\}\}/.test(html + toml), "unfilled {{token}}");
    assert.match(toml, new RegExp(`name = "${ex.worker}"`)); assert.match(toml, /\[\[ratelimits\]\]/);
    for (const id of ["bookDlg", "callDlg", "omni", "swSite", "swOmni", "svcTabs", "svcMenu"]) assert.ok(html.includes(`id="${id}"`), `index.html lacks #${id}`);
    assert.match(html, /<meta name="robots" content="noindex/); assert.match(html, /og:image/);
    const js = ["public/business.js", "public/store.js", "public/rules.js", "public/brain.js", "public/app.js", "public/omni.js", "src/worker.js", "src/business.js", "serve-check.mjs", "scripts/put-claude-secret.mjs"];
    for (const f of js) { const c = node(["--check", path.join(od, f)]); assert.equal(c.status, 0, `${f}: ${c.stderr}`); }
  });

  await t("store + rules: closed days have no slots, booking takes the slot, hours come from business.json", async () => {
    const vm = await import("node:vm");
    const mem = new Map();
    const win = vm.createContext({ addEventListener() {}, dispatchEvent() {}, localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }, CustomEvent: class { constructor(n) { this.type = n; } }, console });
    vm.runInContext("var window = globalThis;", win); // browser scripts read globals both as window.X and bare X
    for (const f of ["business.js", "store.js", "rules.js"]) vm.runInContext(fs.readFileSync(path.join(od, "public", f), "utf8"), win, { filename: f });
    const OD = win.OD;
    assert.ok(OD && win.ODCall, "store or rules did not register");
    let d = new Date(); d.setDate(d.getDate() + 1);
    const day = (want) => { for (let i = 0; i < 14; i++, d.setDate(d.getDate() + 1)) if (OD.isClosed(OD.iso(d)) === want) return OD.iso(d); };
    const closed = day(true); assert.ok(closed, "example has a closed day");
    assert.equal(OD.slots(ex.services[0].id, closed).length, 0, "closed day offers slots");
    assert.equal(OD.book({ service: ex.services[0].id, date: closed, start: "10:00" }), null, "booked a closed day");
    d = new Date(); d.setDate(d.getDate() + 1); const open = day(false);
    const before = OD.slots("facial", open); assert.ok(before.length, "no facial slots on an open day");
    const a = OD.book({ service: "facial", date: open, start: before[0], client: "Test" });
    assert.ok(a && a.chair === "S1", "facial should land in the only skin room");
    assert.ok(!OD.slots("facial", open).includes(before[0]), "slot still offered after booking");
    const calls = OD.load().calls; assert.ok(calls.some((c) => JSON.stringify(c).includes(ex.hours.spoken)), "seeded hours call does not use hours.spoken");
    const said = []; const call = win.ODCall({ onAI: (x) => said.push(x), onEnd() {}, onBook() {}, onState() {} });
    call.open(); call.reply("what are your hours");
    assert.ok(said.at(-1).includes(ex.hours.spoken), "rules hours answer: " + said.at(-1));
  });

  await t("receptionist: says it is an AI and that the call is transcribed, in every language, before the microphone opens", async () => {
    const vm = await import("node:vm");
    const load = (biz, brain) => {
      const win = vm.createContext({ addEventListener() {}, dispatchEvent() {}, localStorage: { getItem: () => null, setItem() {} }, CustomEvent: class {}, console, fetch: () => { throw new Error("no model may be asked"); } });
      vm.runInContext("var window = globalThis; window.BIZ = " + JSON.stringify(biz), win);
      for (const f of ["store.js", "rules.js", ...(brain ? ["brain.js"] : [])]) vm.runInContext(fs.readFileSync(path.join(KIT, "public", f), "utf8"), win, { filename: f });
      return win;
    };
    const langs = load(ex).OD.languages; assert.ok(langs.length);
    for (const lang of langs) for (const brain of [false, true]) for (const greeting of [undefined, "Welcome in, what can I book for you?"]) {
      const said = [], w = load({ ...ex, lang, greeting }, brain), call = w.ODCall({ onAI: (x) => said.push(x), onEnd() {} });
      call.open();
      assert.match(said[0], /AI assistant/); assert.match(said[0], /transcribed/);
      if (greeting) assert.ok(said[0].endsWith(greeting));
      for (const q of ["are you a real person?", "Are you real", "am I talking to a robot", "is this an AI?", "you sound like a machine"]) {
        await call.reply(q); assert.match(said.at(-1), /AI assistant, not a person/, `${lang}: "${q}" got "${said.at(-1)}"`);
      }
      await call.reply("is this call being recorded?"); assert.match(said.at(-1), /^Yes/);
    }
    const OD = load(ex).OD;
    for (const q of ["can I talk to a real person", "do you work with real estate people", "is this the right place for a haircut", "are you open on Monday"]) assert.equal(OD.straightAnswer(q), null, q);
    const app = fs.readFileSync(path.join(KIT, "public/app.js"), "utf8"), page = fs.readFileSync(path.join(KIT, "public/index.html"), "utf8");
    assert.ok(page.indexOf('id="callNotice"') < page.indexOf('id="callStart"') && /callNotice"\)\.textContent = OD\.notice/.test(app), "the notice stands beside the Start button");
    const start = app.slice(app.indexOf("function startCall()"), app.indexOf("function finish()"));
    assert.ok(!/openMic|listen\(|getUserMedia/.test(start), "starting a call must not open the microphone before the greeting");
  });

  await t("receptionist: old, new, plain, cut-off and empty model replies are read or refused, never read out as rubbish", async () => {
    const { readReply, createSite } = await import(pathToFileURL(path.join(KIT, "src/site.js")).href);
    const book = { say: "Booked for two.", check: null, book: { service: "cut", date: "2027-01-05", time: "14:00", name: "Dana" }, message: null, end: false };
    const chat = (content, finish_reason = "stop") => ({ choices: [{ message: { content }, finish_reason }] });
    assert.equal(readReply({ response: JSON.stringify(book) }).book.name, "Dana");
    assert.equal(readReply({ response: book }).say, "Booked for two.");
    assert.equal(readReply(chat(JSON.stringify(book))).book.time, "14:00");
    assert.equal(readReply(chat("We open at nine.")).say, "We open at nine.");
    const cut = JSON.stringify(book).slice(0, 40);
    for (const bad of [{ response: cut }, chat(cut, "length"), chat(cut), chat(""), {}, null, { response: "{}" }]) assert.throws(() => readReply(bad), /reply/, JSON.stringify(bad));
    let asked; const env = (out) => ({ AI: { run: async (model, input) => { asked = { model, input }; return out; } } });
    const ask = (out) => createSite(ex).handle(new Request("https://" + ex.host + "/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }) }), env(out), { waitUntil() {} });
    assert.equal((await (await ask(chat(JSON.stringify(book)))).json()).book.service, "cut");
    assert.equal(asked.input.chat_template_kwargs.enable_thinking, false); assert.ok(asked.input.max_completion_tokens && !asked.input.max_tokens);
    assert.equal((await ask(chat(""))).status, 502, "an empty reply must hand the call to the rules engine");
  });

  await t("worker meter: paid calls add up, the budget answers 402, /api/usage reports spend", async () => {
    const toml = fs.readFileSync(path.join(od, "wrangler.toml"), "utf8");
    assert.match(toml, /BUDGET_USD = "3"/); assert.match(toml, /new_sqlite_classes = \["Meter"\]/);
    const W = await import(pathToFileURL(path.join(od, "src/worker.js")).href + "?t=" + Date.now());
    const store = new Map();
    const obj = new W.Meter({ storage: { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); } } });
    const waits = [];
    const env = {
      BUDGET_USD: "0.002",
      ASSETS: { fetch: async () => new Response("asset") },
      AI: { run: async () => new Response("mp3") },
      METER: { idFromName: () => "site", get: () => ({ fetch: (u) => obj.fetch(new Request(u)) }) },
    };
    const ctx = { waitUntil: (p) => waits.push(p) };
    const host = `https://${ex.host}`;
    const tts = () => W.default.fetch(new Request(host + "/api/tts", { method: "POST", headers: { origin: host, "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(100) }) }), env, ctx);
    assert.equal((await tts()).status, 200);
    await Promise.all(waits);
    const u = await (await W.default.fetch(new Request(host + "/api/usage"), env, ctx)).json();
    assert.ok(Math.abs(u.spentUsd - 0.0015) < 1e-6, "100 chars of Aura-1 should meter $0.0015, got " + u.spentUsd);
    assert.equal(u.budgetUsd, 0.002);
    assert.equal((await tts()).status, 200, "still under budget");
    await Promise.all(waits);
    const over = await tts();
    assert.equal(over.status, 402, "over budget must answer 402 so the page falls back to free voice");
    assert.equal((await over.json()).budget, true);
  });

  await t("page as served: every service, price and the business details are there before any script runs", async () => {
    const { servedText, readLd, localBusiness } = await imp("scripts/lib/site-facts.mjs");
    const html = fs.readFileSync(path.join(od, "public/index.html"), "utf8"), text = servedText(html);
    for (const s of ex.services) { assert.ok(text.includes(s.name), s.name); assert.ok(text.includes("$" + s.price), s.name + " price"); }
    assert.deepEqual(readLd(html), JSON.parse(JSON.stringify(localBusiness(ex)))); assert.ok(!/aggregateRating/.test(html));
    assert.equal(readLd(html).openingHoursSpecification[0].dayOfWeek.length, 6);
    const evil = structuredClone(ex); evil.services[0].name = "</script><script>x()</script>"; evil.description = "a </script> b";
    const ep = path.join(TMP, "evil-biz.json"); fs.writeFileSync(ep, JSON.stringify(evil));
    node([SCAF, "--biz", ep, "--out", path.join(TMP, "evil-demo")]);
    const eh = fs.readFileSync(path.join(TMP, "evil-demo/public/index.html"), "utf8");
    assert.ok(!eh.includes("<script>x()"), "a service name must not become a script"); assert.equal(readLd(eh).description, "a </script> b");
  });

  await t("go-live: sample data, a 555 number, a changed price, an unconfirmed fact and a hidden page each block; a good site passes", async () => {
    const G = await imp("scripts/omni-golive.mjs"), { factsHash } = await imp("scripts/lib/site-facts.mjs");
    const real = structuredClone(ex); Object.assign(real, { name: "Maple Hair", short: "Maple", phone: "(217) 243-9900", phoneE164: "+12172439900", menuNote: "Prices are starting prices.", tagline: "Hair in Springfield.", description: "A hair studio in Springfield." });
    real.address = { line1: "12 Oak Avenue", line2: "Springfield, IL 62701", spoken: "12 Oak Avenue in Springfield", mapQuery: "12 Oak Avenue, Springfield" };
    real.live = { host: "maplehair.com" };
    const bp = path.join(TMP, "live-biz.json"), out = path.join(TMP, "live-site"), GO = path.join(SKILL, "scripts/omni-golive.mjs");
    fs.writeFileSync(bp, JSON.stringify(real));
    let r = node([SCAF, "--biz", bp, "--out", out, "--live"]); assert.equal(r.status, 3, r.stderr); // images only
    assert.equal(node([GO, "confirm", "--biz", bp, "--by", "Sam"]).status, 0);
    r = node([GO, "questions", "--biz", bp, "--site", out]); assert.equal(r.status, 0, r.stderr);
    const qa = path.join(out, "customer-questions.json"), list = JSON.parse(fs.readFileSync(qa, "utf8")); assert.equal(list.length, 5);
    const quotes = ["Cut and style 60 min from $60", "Root colour 120 min", "Monday closed", "12 Oak Avenue", "(217) 243-9900"];
    fs.writeFileSync(qa, JSON.stringify(list.map((q, i) => ({ ...q, quote: quotes[i] }))));
    r = node([GO, "check", "--biz", bp, "--site", out, "--demo", od]); assert.equal(r.status, 0, r.stdout + r.stderr);
    r = node([GO, "check", "--biz", bp, "--site", out]); assert.equal(r.status, 1); assert.match(r.stdout, /demo copy was not looked at/);
    const B = JSON.parse(fs.readFileSync(bp, "utf8")), page = fs.readFileSync(path.join(out, "public/index.html"), "utf8"), answers = JSON.parse(fs.readFileSync(qa, "utf8"));
    const faults = (over = {}) => G.goLiveFaults({ B, page, demo: false, answers, ...over }).join("\n");
    assert.equal(faults(), "");
    assert.ok(!/bookDlg|callDlg|id="omni"|noindex/.test(page) && !fs.existsSync(path.join(out, "public/brain.js")) && !fs.existsSync(path.join(out, "src")), "no demo parts in a live site");
    assert.match(page, /href="tel:\+12172439900">Call to book/);
    assert.match(faults({ page: page.replace("$60<", "$65<") }), /price of "Cut and style" does not match/);
    assert.match(faults({ page: page.replace('"price":"60"', '"price":"65"') }), /price of "Cut and style" does not match/);
    const dearer = structuredClone(B); dearer.services[0].price = 75; assert.match(faults({ B: dearer }), /changed after Sam confirmed/);
    assert.match(faults({ B: { ...B, live: { host: "maplehair.com" } } }), /owner has not confirmed/);
    assert.match(faults({ page: page.replace("</head>", '<meta name="robots" content="noindex"></head>') }), /still hidden from search/);
    assert.match(faults({ headers: "/*\n  X-Robots-Tag: noindex" }), /still hidden from search/);
    assert.match(faults({ demo: { page: "<p>demo</p>", headers: "" } }), /demo copy is not hidden/);
    assert.match(faults({ page: page.replace("Maple Hair.</p>", "Maple Hair. Concept preview by Us.</p>") }), /demo wording/);
    assert.match(faults({ answers: answers.map((a, i) => (i === 2 ? { ...a, quote: "We open every day" } : a)) }), /quote is not on the page/);
    assert.match(faults({ answers: answers.map((a, i) => (i === 0 ? { ...a, quote: "Root colour 120 min" } : a)) }), /does not answer it/);
    const fake = { ...B, phone: "(555) 010-0100", phoneE164: "+15550100100" }; fake.live = { ...B.live, confirmed: { by: "Sam", on: "2026-12-25", facts: factsHash(fake) } };
    assert.match(faults({ B: fake }), /made-up 555 number/);
    B.live.bookingUrl = "https://book.maplehair.com/"; fs.writeFileSync(bp, JSON.stringify(B)); node([SCAF, "--biz", bp, "--out", out, "--live", "--force"]);
    assert.match(fs.readFileSync(path.join(out, "public/index.html"), "utf8"), /href="https:\/\/book\.maplehair\.com\/">Book online/);
    r = node([GO, "note", "--biz", bp, "--out", path.join(TMP, "note.md")]); assert.equal(r.status, 0); assert.match(fs.readFileSync(path.join(TMP, "note.md"), "utf8"), /12 Oak Avenue/);
  });

  await t("kit carries no client data and no private names", () => {
    const banned = new RegExp(["roz" + "ina", "ven" + "ice blvd", "omni" + "sdr", "cd" + "sec"].join("|"), "i");
    const hits = [];
    const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (!/\.local\./.test(e.name) && /\.(js|mjs|json|html|css|md|toml|txt)$|_headers$/.test(e.name) && banned.test(fs.readFileSync(p, "utf8"))) hits.push(path.relative(SKILL, p)); } };
    walk(KIT);
    for (const f of [SCAF, path.join(SKILL, "workflows/01-demo-site.md")]) if (banned.test(fs.readFileSync(f, "utf8"))) hits.push(path.relative(SKILL, f));
    assert.deepEqual(hits, []);
  });
}

// ---- team builder kit: package → review round trip, tamper check, deploy slot, Mac setup invariants ----------
await t("omni-demo package → review --slot: hash verified, slot rewritten, tampered package refused", () => {
  const root = path.join(TMP, "team-kit"), site = path.join(root, "linden", "site");
  fs.mkdirSync(root, { recursive: true });
  let r = node([path.join(SKILL, "scripts/omni-demo-scaffold.mjs"), "--biz", path.join(SKILL, "templates/omni-demo/business.example.json"), "--out", site]);
  assert.ok([0, 3].includes(r.status), "scaffold: " + r.stdout + r.stderr); // 3 = images still to add; the site is written
  r = node([path.join(SKILL, "scripts/omni-demo-deploy.mjs"), "package", "--site", site, "--budget", "2", "--requester", "test", "--no-reveal"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const tgz = fs.readdirSync(path.dirname(site)).find((f) => f.endsWith(".omnidemo.tgz"));
  assert.ok(tgz, "package wrote no .omnidemo.tgz");
  const into = path.join(root, "slot", "site");
  r = node([path.join(SKILL, "scripts/omni-demo-deploy.mjs"), "review", "--package", path.join(path.dirname(site), tgz), "--into", into, "--slot", "demo-slot@preview.example.com", "--no-serve"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const toml = fs.readFileSync(path.join(into, "wrangler.toml"), "utf8");
  assert.match(toml, /^name = "demo-slot"/m); assert.match(toml, /pattern = "preview\.example\.com"/); assert.match(toml, /^BUDGET_USD = "2"/m);
  assert.ok(!fs.readFileSync(path.join(into, "public/index.html"), "utf8").includes("linden-lane.example.com"), "old host left in index.html");
  const t2 = path.join(root, "t2"); fs.mkdirSync(t2);
  fs.copyFileSync(path.join(path.dirname(site), tgz), path.join(t2, "p.tgz"));
  spawnSync("tar", ["-xzf", "p.tgz"], { cwd: t2, stdio: "ignore" });
  fs.appendFileSync(path.join(t2, "site/public/index.html"), "<!-- tampered -->");
  spawnSync("tar", ["-czf", "bad.tgz", "site"], { cwd: t2, stdio: "ignore" });
  r = node([path.join(SKILL, "scripts/omni-demo-deploy.mjs"), "review", "--package", path.join(t2, "bad.tgz"), "--into", path.join(root, "bad", "site"), "--no-serve"]);
  assert.equal(r.status, 4, "tampered package must be refused");
  assert.match(r.stderr, /files do not match the request/);
});

await t("setup-mac.sh: no sudo, hidden key prompt, private key file, allow-list policy, keeps projects", () => {
  const sh = fs.readFileSync(path.join(SKILL, "../../scripts/setup-mac.sh"), "utf8");
  assert.ok(!/\bsudo\b/.test(sh), "setup must never need sudo");
  assert.match(sh, /read -rs KEY/); assert.match(sh, /umask 077/);
  assert.match(sh, /\.gemini\/policies\/creative-studio\.toml/); assert.match(sh, /mcpName = "nano-banana"/);
  assert.match(sh, /--exclude "\/creative\/"/, "re-running setup must not touch the builder's projects");
  assert.match(sh, /gemini -i /, "studio should open with a welcome");
  const guide = fs.readFileSync(path.join(SKILL, "docs/start-here.html"), "utf8");
  assert.match(guide, /data-name/); assert.match(guide, /data-reviewer/);
});

// ---- rep pitch pack: Gemini app skill → omni-brief/1 → business.json --------------------------------------------
await t("omni-brief: example brief passes; quote; import from a smart-quoted email → business.json the scaffold accepts", async () => {
  const OB = await imp("scripts/omni-brief.mjs");
  const ex = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  assert.deepEqual(OB.checkBrief(ex).errors, []);
  const q = OB.quote(ex);
  assert.equal(q.rows[0].usd, +(2 * OB.PRICE.still2k).toFixed(4)); assert.ok(q.upToUsd >= q.baseUsd * 1.2 - 0.01); assert.equal(q.liveVoiceCapUsd, 3);
  const mail = "Hi,\n\n```json\n" + JSON.stringify(ex, null, 2).replace('"Dana (owner)"', "\u201CDana (owner)\u201D").replace(/("price": 18)/, "$1,") + "\n```\nThanks";
  assert.equal(OB.extractBrief(mail).prospect.contact, "Dana (owner)");
  const raw = JSON.stringify(ex, null, 2).replace('"Dana (owner)"', "“Dana (owner)”");
  const qp = Buffer.from(raw, "utf8").toString("latin1").replace(/[^\n -<>-~]/g, (c) => "=" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")).replace(/(.{70})(?=.)/g, "$1=\n");
  assert.equal(OB.extractBrief("Content-Transfer-Encoding: quoted-printable\n\n" + qp).prospect.contact, "Dana (owner)", "saved .eml (quoted-printable)");
  const html = "<div>Hi</div><div>" + raw.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").split("\n").join("<br>") + "</div>";
  assert.equal(OB.extractBrief(html).business.name, "Linden Lane Studio", "HTML mail part");
  const f = path.join(TMP, "brief-mail.txt"); fs.writeFileSync(f, mail);
  const r = node([path.join(SKILL, "scripts/omni-brief.mjs"), "import", f, "--out", path.join(TMP, "jobs"), "--slot", "demo-slot@preview.example.com"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const biz = JSON.parse(fs.readFileSync(path.join(TMP, "jobs/linden-lane/business.json"), "utf8"));
  assert.equal(biz.worker, "demo-slot"); assert.equal(biz.host, "preview.example.com"); assert.equal(biz.phoneE164, "+15550100100");
  assert.deepEqual(biz.hours.label, ["Tuesday to Saturday, 9am to 6pm", "Sunday and Monday closed"]);
  assert.match(biz.hours.spoken, /^nine to six, Tuesday through Saturday, and closed on Sundays and Mondays/);
  assert.equal(new Set(biz.services.map((x) => x.id)).size, biz.services.length);
  assert.ok(biz.services.every((x) => x.kw.length));
  const job = fs.readFileSync(path.join(TMP, "jobs/linden-lane/job.md"), "utf8");
  assert.match(job, /## Quote/); assert.match(job, /Owner sign-off/); assert.match(job, /Google lists closing/);
  assert.equal(node([path.join(SKILL, "scripts/omni-brief.mjs"), "import", f, "--out", path.join(TMP, "jobs")]).status, 3, "re-import without --force must refuse");
});

await t("omni-brief: empty placeholders dropped; colour words become the accent", async () => {
  const { normalize, accentFromWords, toBusiness } = await imp("scripts/omni-brief.mjs");
  assert.deepEqual(normalize({ business: { website: "", about: null, parking: "x", brand: { accent: null } }, photos: [{ url: "", use: "logo" }], rep: {} }),
    { business: { about: null, parking: "x" }, photos: [{ use: "logo" }] });
  assert.equal(accentFromWords(["cream walls", "sage green", "gold accents"]), "#8a9a73");
  assert.equal(accentFromWords(["white", "cream"]), null);
  const ex = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  delete ex.business.brand.accent; ex.business.brand.colorsSeen = ["blush pink walls"];
  assert.equal(toBusiness(ex).brand.accent, "#d9928c");
});

await t("omni-brief/1 is closed everywhere; normalize strips unknown keys (reported) and meetingAt must be ISO", async () => {
  const { normalize, checkBrief, SCHEMA } = await imp("scripts/omni-brief.mjs");
  const open = [];
  const walk = (o, p) => { if (!o || typeof o !== "object") return; if ((o.type === "object" || o.properties) && o.additionalProperties === undefined) open.push(p); for (const [k, v] of Object.entries(o)) walk(v, p + "/" + k); };
  walk(SCHEMA, ""); assert.deepEqual(open, [], "open objects in the schema");
  const ex = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  ex.business.services[0].notes = "x"; ex.business.categories.hair.color = "red"; ex.pack.ads.size = "big"; ex.extra = 1;
  const dropped = []; const n = normalize(ex, dropped);
  assert.deepEqual(dropped.sort(), ["business.categories.hair.color", "business.services[0].notes", "extra", "pack.ads.size"]);
  assert.deepEqual(checkBrief(n).errors, []);
  // Sources written as plain lines (as Gemini sometimes sends them) become { what, where }, so the stored brief passes.
  const lines = normalize({ ...JSON.parse(read("gemini-app/omni-pitch/brief-example.json")), sources: ["Google listing: https://example.com/biz.", "owner on the phone"] });
  assert.deepEqual(lines.sources, [{ what: "Google listing", where: "https://example.com/biz" }, { what: "owner on the phone", where: "owner on the phone" }]);
  assert.deepEqual(checkBrief(lines).errors, []);
  assert.ok(checkBrief({ ...n, sources: [{ what: "x" }] }).errors.some((e) => /sources\[0\] needs what and where/.test(e)));
  n.prospect.meetingAt = "next Tuesday";
  assert.ok(checkBrief(n).errors.some((e) => /meetingAt "next Tuesday" must be a date like 2026-12-18/.test(e)));
});

await t("omni-brief: the mistakes a chat model makes come back as plain, fixable sentences", async () => {
  const { checkBrief } = await imp("scripts/omni-brief.mjs");
  const ex = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  const bad = structuredClone(ex);
  bad.business.services[0].mins = 50; bad.business.services[1].price = "$90+"; bad.business.services[2].cat = "nails";
  bad.business.hours.close = 6; bad.business.hours.closedDays = ["Monday"]; bad.business.phone = "555-0100";
  bad.business.categories = { a: { label: "A", uses: "hair" }, b: { label: "B", uses: "hair" }, c: { label: "C", uses: "hair" }, d: { label: "D", uses: "hair" }, e: { label: "E", uses: "spa" } };
  const { errors } = checkBrief(bad);
  for (const want of [/minutes must be 15, 30/, /needs a price as a number/, /category "nails"/, /open before close/, /0 = Sunday/, /not a full US number/, /at most 4/, /matches no resource type/])
    assert.ok(errors.some((e) => want.test(e)), "missing error " + want + " in\n" + errors.join("\n"));
});

await t("Gemini app skill: placeholders only in the source; make-gemini-skill zips SKILL.md at the root, filled", () => {
  const src = read("gemini-app/omni-pitch/SKILL.md");
  assert.match(src, /^---\nname: omni-pitch\ndescription: >/); assert.match(src, /\{\{REP\}\}/);
  for (const must of [/one question at a time/i, /Real or absent/, /Never show \{\{REP\}\} the brief, a summary of the demo or a preview of it in this chat/, /call `submit_brief` straight away/, /Never send it to \{\{REVIEWER\}\} until \{\{REP\}\} says to/, /Never contact the business/, /brief-guide\.md/, /brief-example\.json/]) assert.match(src, must);
  const out = path.join(TMP, "gskill");
  const r = node([path.join(SKILL, "../../scripts/make-gemini-skill.mjs"), "--rep", "Sam", "--reviewer", "Alex", "--agency", "OmniSDR", "--out", out]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const zip = fs.readFileSync(path.join(out, "omni-pitch-sam.zip"));
  assert.equal(zip.readUInt32LE(0), 0x04034b50); assert.equal(zip.toString("latin1", 30, 30 + zip.readUInt16LE(26)), "SKILL.md");
  const filled = fs.readFileSync(path.join(out, "omni-pitch-sam/SKILL.md"), "utf8");
  assert.ok(!/\{\{/.test(filled)); assert.match(filled, /Sam's demo builder at OmniSDR/);
  const ex = JSON.parse(fs.readFileSync(path.join(out, "omni-pitch-sam/brief-example.json"), "utf8"));
  assert.equal(ex.rep.name, "Sam"); assert.equal(ex.rep.agency, "OmniSDR");
  JSON.parse(fs.readFileSync(path.join(out, "omni-pitch-sam/brief-schema.json"), "utf8"));
  if (spawnSync("unzip", ["-v"]).status === 0) assert.equal(spawnSync("unzip", ["-tq", path.join(out, "omni-pitch-sam.zip")]).status, 0, "zip fails integrity test");
});

await t("omni-demo-reel: parses, refuses a missing site, and only taps selectors the kit renders", () => {
  const reel = path.join(SKILL, "scripts/omni-demo-reel.mjs");
  assert.equal(node(["--check", reel]).status, 0);
  assert.equal(node([reel]).status, 2);
  assert.equal(node([reel, "--site", path.join(TMP, "nope"), "--out", path.join(TMP, "r.mp4")]).status, 2);
  const kit = ["index.html", "app.js", "omni.js"].map((f) => read("templates/omni-demo/public/" + f)).join("\n");
  for (const hook of ['id="menu"', "data-book", 'id="bookNext"', "data-cat", "data-svc", "data-d=", "data-t=", 'id="fn"', 'id="ph"', 'id="swOmni"', 'data-tab="cal"', 'data-day="1"', "fresh"])
    assert.ok(kit.includes(hook), "kit no longer renders " + hook + " (the reel taps it)");
});

// ---- demo hub (pitch-hub.mjs): many demos on one Worker, emailed brief → approve → live ----------------------------
const hubRun = (args, hub) => node([path.join(SKILL, "scripts/pitch-hub.mjs"), ...args, "--hub", hub]);

await t("demo hub: init validates, a brief builds for $0 (photos cropped, wordmark logo), approve + publish assemble the hub", async () => {
  const hub = path.join(TMP, "hub"), inbox = path.join(TMP, "inbox");
  fs.mkdirSync(inbox, { recursive: true });
  assert.equal(hubRun(["init", "--host", "bad host!", "--inbox", inbox], hub).status, 2, "bad host accepted");
  const r0 = hubRun(["init", "--host", "preview.example.com", "--inbox", inbox, "--rep", "Sam:sam@example.com", "--agency", "Test Agency"], hub);
  assert.equal(r0.status, 0, r0.stderr);
  const cfg = JSON.parse(fs.readFileSync(path.join(hub, "hub.json"), "utf8"));
  assert.ok(cfg.reps.sam.token.length >= 10 && cfg.reps.sam.emails[0] === "sam@example.com");
  cfg.reel = false; fs.writeFileSync(path.join(hub, "hub.json"), JSON.stringify(cfg));
  // A submission as the mailroom writes it: an email body with the brief, one photo, meta.json last.
  const sub = path.join(inbox, "20261214-1200-abc"); fs.mkdirSync(sub);
  fs.writeFileSync(path.join(sub, "message.txt"), "Here it is\n```json\n" + read("gemini-app/omni-pitch/brief-example.json") + "\n```\n");
  assert.equal(spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x7a5c45:s=1600x1000", "-frames:v", "1", path.join(sub, "IMG_1.jpg")]).status, 0);
  fs.writeFileSync(path.join(sub, "meta.json"), JSON.stringify({ from: "Sam <SAM@example.com>", messageId: "abc" }));
  const bad = path.join(inbox, "20261214-1201-bad"); fs.mkdirSync(bad);
  fs.writeFileSync(path.join(bad, "message.txt"), '{"schema":"omni-brief/1","business":{"name":"Half Spa"}}');
  fs.writeFileSync(path.join(bad, "meta.json"), JSON.stringify({ from: "sam@example.com" }));
  const stranger = path.join(inbox, "20261214-1202-x"); fs.mkdirSync(stranger);
  fs.writeFileSync(path.join(stranger, "message.txt"), "hi"); fs.writeFileSync(path.join(stranger, "meta.json"), JSON.stringify({ from: "who@else.com" }));
  const ri = hubRun(["intake"], hub);
  assert.equal(ri.status, 0, ri.stderr + ri.stdout);
  assert.equal(JSON.parse(fs.readFileSync(path.join(sub, "result.json"), "utf8")).status, "review");
  const fix = JSON.parse(fs.readFileSync(path.join(bad, "result.json"), "utf8"));
  assert.equal(fix.status, "needs-fix"); assert.ok(fix.problems.some((p) => /owner/.test(p)));
  assert.ok(!fs.existsSync(path.join(stranger, "result.json")), "a stranger's email must get no reply");
  const st = JSON.parse(fs.readFileSync(path.join(hub, "state.json"), "utf8"));
  const d = Object.values(st.demos)[0];
  assert.match(d.id, /^linden-lane-[0-9a-f]{4}$/); assert.equal(d.status, "ready");
  const img = path.join(hub, "demos", d.id, "site/public/img");
  for (const f of ["hero.jpg", "hero-mobile.jpg", "og.jpg", "logo.png"]) assert.ok(fs.existsSync(path.join(img, f)), "missing " + f);
  assert.ok(!fs.existsSync(path.join(img, "_src")), "downloaded sources leaked into the site");
  assert.ok(d.notes.some((n) => /wordmark/.test(n)), "no-logo note missing");
  const tried = d.notes.filter((n) => n.startsWith("Tried as a customer: ")); assert.ok(!tried.some((n) => /PROBLEM/.test(n)), tried.join("\n"));   // no browser here: it must say so
  assert.ok(!d.talk.tryIt.join(" ").includes("tomorrow"), "talk track must name a weekday, not 'tomorrow'");
  // Approve and publish in-process (the review page does the same after its own checks); no deploy command set.
  process.argv.push("--hub", hub); // pitch-hub reads --hub once, when it loads
  const H = await import(pathToFileURL(path.join(SKILL, "scripts/pitch-hub.mjs")).href + "?hub=" + Date.now());
  process.argv.splice(-2, 2);
  const s2 = H.loadState(); const c2 = H.loadCfg();
  assert.ok(s2 && c2 && c2.host === "preview.example.com", "pitch-hub exports read the hub");
  H.approveDemo(c2, s2, d.id);
  assert.equal(s2.demos[d.id].status, "approved");
  const pub = H.publish(c2, s2, { log: () => {} });
  assert.equal(pub.notDeployed, true);
  const site = path.join(hub, "site");
  assert.match(fs.readFileSync(path.join(site, "wrangler.toml"), "utf8"), /name = "demo-hub"[\s\S]*POOL_USD = "20"[\s\S]*run_worker_first = true/);
  assert.ok(fs.existsSync(path.join(site, "public/_kit/app.js")) && !fs.existsSync(path.join(site, `public/${d.id}/app.js`)), "kit files must be stored once");
  assert.ok(fs.existsSync(path.join(site, "public/_rep/sam/index.html")), "rep page missing");
  assert.ok(fs.existsSync(path.join(site, "src/access.js")) && fs.existsSync(path.join(site, "src/vendor/webauthn-server.js")) && fs.existsSync(path.join(site, "public/_auth/auth.js")), "sign-in files missing");
  assert.match(fs.readFileSync(path.join(site, "wrangler.toml"), "utf8"), /name = "ACCESS"[\s\S]*new_sqlite_classes = \["Access"\][\s\S]*/);
  assert.ok(fs.readFileSync(path.join(site, `public/${d.id}/index.html`), "utf8").includes(`https://preview.example.com/${d.id}/`), "canonical URL must carry the demo path");
}, { needs: "ffmpeg" });

await t("demo hub Worker: one path per demo, kit fallback, per-demo + pool meters, 410 after expiry, no list at /", async () => {
  const site = path.join(TMP, "hub/site");
  const hub = (await import(pathToFileURL(path.join(site, "src/hub.js")).href)).default;
  const id = Object.keys(hub.demos)[0];
  const W = await import(pathToFileURL(path.join(site, "src/worker.js")).href + "?t=" + Date.now());
  const pub = path.join(site, "public");
  const ASSETS = { fetch: async (req) => { let p = decodeURIComponent(new URL(req.url).pathname); if (p.endsWith("/")) p += "index.html"; const f = path.join(pub, p); return fs.existsSync(f) && fs.statSync(f).isFile() ? new Response(fs.readFileSync(f)) : new Response("nf", { status: 404 }); } };
  const store = new Map();
  const env = { ASSETS, POOL_USD: "0.0002", AI: { run: async () => new Response("mp3") }, METER: { idFromName: (n) => n, get: (n) => ({ fetch: async (u) => { const x = new URL(u); let s = store.get(n) || 0; if (x.pathname === "/add") { s += Number(x.searchParams.get("usd")); store.set(n, s); } return Response.json({ spent: s }); } }) } };
  const waits = []; const ctx = { waitUntil: (p) => waits.push(p) };
  const go = (p, init) => W.default.fetch(new Request("https://preview.example.com" + p, init), env, ctx);
  assert.equal((await go("/")).status, 200);
  assert.ok(!(await (await go("/")).text()).includes(id), "the root page must not list demos");
  assert.equal((await go(`/${id}`)).status, 301);
  assert.equal((await go(`/${id}/`)).status, 200);
  assert.equal((await go(`/${id}/app.js`)).status, 200, "kit fallback");
  assert.equal((await go("/someone-else/")).status, 404);
  const tts = () => go(`/${id}/api/tts`, { method: "POST", headers: { origin: "https://preview.example.com", "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(10) }) });
  assert.equal((await tts()).status, 200); await Promise.all(waits);
  assert.ok(store.get(`demo-${id}`) > 0 && [...store.keys()].some((k) => /^pool-\d{4}-\d{2}$/.test(k)), "both meters charged");
  assert.equal((await tts()).status, 200); await Promise.all(waits);
  assert.equal((await tts()).status, 402, "the monthly pool caps every demo");
  hub.demos[id].expiresAt = "2000-01-01T00:00:00Z";
  const gone = await go(`/${id}/`); assert.equal(gone.status, 410); assert.match(await gone.text(), /preview has ended/);
}, { needs: "ffmpeg" });

await t("demo hub sign-in: rep page only behind a passkey or password; invites single-use; lockout; revoke signs out", async () => {
  const site = path.join(TMP, "hub/site");
  const hub = (await import(pathToFileURL(path.join(site, "src/hub.js")).href)).default;
  const W = await import(pathToFileURL(path.join(site, "src/worker.js")).href + "?auth=" + Date.now());
  const { Access, sha256 } = await import(pathToFileURL(path.join(site, "src/access.js")).href);
  const pub = path.join(site, "public");
  const ASSETS = { fetch: async (req) => { let p = decodeURIComponent(new URL(req.url).pathname); if (p.endsWith("/")) p += "index.html"; const f = path.join(pub, p); return fs.existsSync(f) && fs.statSync(f).isFile() ? new Response(fs.readFileSync(f)) : new Response("nf", { status: 404 }); } };
  const mem = new Map(), obj = new Access({ storage: { get: async (k) => structuredClone(mem.get(k)), put: async (k, v) => void mem.set(k, structuredClone(v)), delete: async (k) => void mem.delete(k) } });
  const env = { ASSETS, HOST: "preview.example.com", ACCESS: { idFromName: (n) => n, get: () => ({ fetch: (u, init) => obj.fetch(new Request(u, init)) }) } };
  const O = "https://preview.example.com";
  const go = (p, init = {}) => W.default.fetch(new Request(O + p, init), env, { waitUntil() {} });
  const post = (p, body, cookie, origin = O) => go(p, { method: "POST", headers: { origin, "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const cookieOf = (r) => (r.headers.get("set-cookie") || "").split(";")[0];

  const front = await go("/");
  assert.equal(front.status, 200); const fh = await front.text();
  assert.match(fh, /Face ID or fingerprint/); assert.match(fh, /current-password/, "the password option is always on the sign-in page");
  assert.ok(!fh.includes("Sam") && !Object.keys(hub.demos).some((id) => fh.includes(id)), "the sign-in page must not show the rep or any demo");
  assert.equal((await go("/_rep/sam/")).status, 404, "rep pages are never served directly");
  assert.equal((await go("/r/oldtoken/")).status, 302, "old rep links go to sign-in");
  assert.equal((await go("/join/" + "x".repeat(32))).status, 410);

  const token = "T".repeat(10) + "inviteToken0123456789";
  hub.reps.sam.invites = [{ hash: await sha256(token), exp: new Date(Date.now() + 864e5).toISOString() }];
  const jp = await go("/join/" + token); assert.equal(jp.status, 200);
  const jh = await jp.text(); assert.match(jh, /Hi Sam/); assert.match(jh, /new-password/); assert.match(jh, /Set up Face ID or fingerprint/);
  assert.equal((await post("/_auth/password/set", { invite: token, password: "short" })).status, 400, "8+ characters");
  assert.equal((await post("/_auth/password/set", { invite: token, password: "a-good-pass" }, null, "https://evil.example")).status, 403, "other origins are refused");
  const set = await post("/_auth/password/set", { invite: token, password: "a-good-pass" });
  assert.equal(set.status, 200); const c1 = cookieOf(set);
  assert.match(set.headers.get("set-cookie"), /^__Host-hub_s=[^;]+; Path=\/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await post("/_auth/password/set", { invite: token, password: "another-pass" })).status, 410, "an invite works once");
  assert.equal((await go("/join/" + token)).status, 410);
  const page = await go("/", { headers: { cookie: c1 } });
  const ph = await page.text(); assert.match(ph, /Sam’s demos/); assert.match(ph, /Sign-in options/); assert.equal(page.headers.get("cache-control"), "no-store");
  // Signed in, the rep can add a passkey on this device (options only here; the browser test does the ceremony).
  const ro = await post("/_auth/register/options", {}, c1); assert.equal(ro.status, 200);
  const roj = await ro.json(); assert.equal(roj.options.rp.id, "preview.example.com"); assert.equal(roj.options.authenticatorSelection.userVerification, "required");
  assert.equal((await post("/_auth/register/options", {})).status, 401, "adding a passkey needs a sign-in or an invite");
  const lo = await (await post("/_auth/login/options", {})).json(); assert.ok(lo.flow && lo.options.challenge && lo.options.userVerification === "required");
  assert.equal((await post("/_auth/login/verify", { flow: lo.flow, response: { id: "nope" } })).status, 401);
  // Password sign-in on another device; wrong guesses lock the account.
  assert.equal((await post("/_auth/password/login", { email: "SAM@example.com", password: "a-good-pass" })).status, 200, "email is case-insensitive");
  assert.equal((await post("/_auth/password/login", { email: "who@else.com", password: "a-good-pass" })).status, 401);
  for (let i = 0; i < 9; i++) assert.equal((await post("/_auth/password/login", { email: "sam@example.com", password: "wrong-" + i })).status, 401);
  assert.equal((await post("/_auth/password/login", { email: "sam@example.com", password: "wrong-9" })).status, 429, "10 misses lock it");
  assert.equal((await post("/_auth/password/login", { email: "sam@example.com", password: "a-good-pass" })).status, 429, "locked even with the right password");
  mem.delete("miss:sam");
  // Change the password while signed in; then revoke (epoch bump) signs every session out and turns the password off.
  assert.equal((await post("/_auth/password/set", { password: "brand-new-pass" }, c1)).status, 200);
  assert.equal((await post("/_auth/password/login", { email: "sam@example.com", password: "a-good-pass" })).status, 401, "old password stops working");
  hub.reps.sam.epoch = 1;
  assert.match(await (await go("/", { headers: { cookie: c1 } })).text(), /Sign in/, "a revoked session sees the sign-in page");
  assert.equal((await post("/_auth/password/login", { email: "sam@example.com", password: "brand-new-pass" })).status, 401, "revoke turns the password off");
  const out = await post("/_auth/logout", {}, c1); assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
}, { needs: "ffmpeg" });

await t("demo hub: mailroom replies only to listed reps, only with links on the hub host; talk track and capacity", async () => {
  const vm = await import("node:vm");
  const ctx = vm.createContext({});
  vm.runInContext(read("templates/omni-hub/apps-script.gs") + "\nthis.compose_ = compose_;", ctx);
  const meta = { rep: "Sam", from: "sam@example.com" };
  assert.equal(ctx.compose_({ status: "live", business: "X", url: "https://evil.example/x" }, meta), null, "a foreign link must never be emailed");
  const live = ctx.compose_({ status: "live", business: "X", url: "https://preview.example.com/x-1a2b/", tryIt: ["a", "b"], toConfirm: ["c"] }, meta);
  assert.match(live, /^Hi Sam,/); assert.match(live, /https:\/\/preview\.example\.com\/x-1a2b\//); assert.match(live, /- c/);
  assert.match(ctx.compose_({ status: "needs-fix", business: "X", problems: ["business.owner is missing"] }, meta), /fix the brief/);
  const { talkTrack, capacity, repPage } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-build.mjs")).href);
  const brief = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  const biz = { services: [{ name: "Cut" }], hours: { closedDays: [0, 6] }, parking: "", walkIns: "" };
  const tk = talkTrack(brief, biz);
  assert.match(tk.tryIt[1], /Friday/, "Saturday is closed, so the booking step names Friday");
  const cap = capacity({ files: 30, demos: 2, plan: "free" });
  assert.equal(cap.limit, 20000); assert.ok(cap.max > 1000 && cap.max < 2600, "free plan holds about 1,000 to 2,500 demos, got " + cap.max);
  assert.equal(capacity({ files: 30, demos: 2, plan: "paid" }).limit, 100000);
  const page = repPage({ rep: { name: "Sam" }, demos: [{ id: "x-1a2b", slug: "x", name: "<b>X</b>", liveAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 864e5).toISOString(), talk: tk }], host: "preview.example.com", agency: "A" });
  assert.ok(page.includes("&lt;b&gt;X&lt;/b&gt;") && !page.includes("<b>X</b>"), "rep page must escape names");
  assert.match(page, /noindex/);
});

// ---- briefs straight from the rep's Gemini app (templates/omni-hub/src/inbox.js + pitch-hub listen) ------------------
const memStore = () => { const m = new Map(); return { get: async (k) => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)), delete: async (k) => void m.delete(k),
  list: async ({ prefix = "", startAfter, limit = Infinity } = {}) => new Map([...m.keys()].filter((k) => k.startsWith(prefix) && (!startAfter || k > startAfter)).sort().slice(0, limit).map((k) => [k, structuredClone(m.get(k))])) }; };
const doNs = (obj) => ({ idFromName: (n) => n, get: () => ({ fetch: (u, init) => obj.fetch(u instanceof Request ? u : new Request(u, init)) }) });

await t("demo hub Gemini intake: OAuth for Gemini only, consent behind the rep's sign-in, MCP tools, photos, signed ops feed, revoke", async () => {
  const crypto = await import("node:crypto");
  const { assembleHub } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-build.mjs")).href);
  const { ensureOpsKey, opsClient } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-ops.mjs")).href);
  const out = path.join(TMP, "ghub"), keyFile = path.join(TMP, "ghub-key.pem");
  const pubKey = ensureOpsKey(keyFile);
  assert.equal(ensureOpsKey(keyFile), pubKey, "the key is made once");
  const tok = "T".repeat(10) + "inviteToken0123456789", sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
  assembleHub({ out, demos: [], cfg: { host: "preview.example.com", worker: "demo-hub", agency: "Acme", reviewer: "Chris", opsKey: pubKey,
    reps: { sam: { name: "Sam", emails: ["sam@example.com"], invites: [{ hash: sha(tok), exp: new Date(Date.now() + 864e5).toISOString() }] } } } });
  assert.match(fs.readFileSync(path.join(out, "wrangler.toml"), "utf8"), /name = "INBOX"[\s\S]*tag = "v3"\s+new_sqlite_classes = \["Inbox"\]/);
  assert.ok(!fs.readFileSync(path.join(out, "src/hub.js"), "utf8").includes("PRIVATE"), "only the public half of the ops key is published");
  const hub = (await import(pathToFileURL(path.join(out, "src/hub.js")).href)).default;
  const W = await import(pathToFileURL(path.join(out, "src/worker.js")).href);
  const { Access } = await import(pathToFileURL(path.join(out, "src/access.js")).href);
  const { Inbox } = await import(pathToFileURL(path.join(out, "src/inbox.js")).href);
  const pub = path.join(out, "public");
  const ASSETS = { fetch: async (req) => { let p = decodeURIComponent(new URL(req.url).pathname); if (p.endsWith("/")) p += "index.html"; const f = path.join(pub, p); return fs.existsSync(f) && fs.statSync(f).isFile() ? new Response(fs.readFileSync(f)) : new Response("nf", { status: 404 }); } };
  const env = { ASSETS, HOST: "preview.example.com", ACCESS: doNs(new Access({ storage: memStore() })), INBOX: doNs(new Inbox({ storage: memStore() })) };
  const O = "https://preview.example.com";
  const go = (p, init = {}) => W.default.fetch(new Request(p.startsWith("http") ? p : O + p, init), env, { waitUntil() {}, passThroughOnException() {} });
  const cookies = (r) => r.headers.getSetCookie().map((c) => c.split(";")[0]);
  const formPost = (p, cookie, fields) => go(p, { method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded", origin: O }, body: new URLSearchParams(fields) });

  const prm = await (await go("/.well-known/oauth-protected-resource/mcp")).json();
  assert.equal(prm.resource, O + "/mcp"); assert.deepEqual(prm.authorization_servers, [O]);
  const asm = await (await go("/.well-known/oauth-authorization-server")).json();
  assert.equal(asm.registration_endpoint, O + "/register");
  const no = await go("/mcp", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(no.status, 401); assert.match(no.headers.get("www-authenticate"), /resource_metadata=/);
  const reg = (uris) => go("/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: uris, client_name: "Gemini", token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] }) });
  assert.equal((await reg(["https://evil.example/cb"])).status, 400, "only Gemini's redirect host may register");
  await new Promise((r) => setTimeout(r, 30));
  const rejected = await (await env.INBOX.get(env.INBOX.idFromName("inbox")).fetch("https://inbox/", { method: "POST", body: JSON.stringify({ op: "reg.rejected" }) })).json();
  assert.deepEqual(rejected.map((x) => x.host), ["evil.example"], "a refused app's host is kept for the reviewer (host only)");
  assert.equal((await reg(["http://oauth-redirect.googleusercontent.com/r/x"])).status, 400, "https only");
  const CB = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1";
  const client = await (await reg([CB])).json(); assert.ok(client.client_id);
  // What the Gemini app really sends: one user-bound id on Google's three relays, under /r/ and /a/.
  const six = ["oauth-redirect-sandbox", "oauth-redirect-test", "oauth-redirect"].flatMap((h) => ["r", "a"].map((p) => `https://${h}.googleusercontent.com/${p}/user_bound_custom-mcp-1`));
  assert.equal((await reg(six)).status, 201, "Gemini's six-callback registration is accepted");
  assert.equal((await reg([...six, "https://evil.example/cb"])).status, 400, "one foreign callback still refuses the lot");

  const verifier = crypto.randomBytes(32).toString("base64url"), challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  const q = "/authorize?" + new URLSearchParams({ response_type: "code", client_id: client.client_id, redirect_uri: CB, code_challenge: challenge, code_challenge_method: "S256", state: "s1", resource: O + "/mcp", scope: "briefs" });
  const signedOut = await go(q); assert.match(await signedOut.text(), /Sign in to connect your AI app/, "consent needs the rep's own sign-in");
  const set = await go("/_auth/password/set", { method: "POST", headers: { origin: O, "content-type": "application/json" }, body: JSON.stringify({ invite: tok, password: "a-good-pass" }) });
  const sess = cookies(set)[0];
  const consent = await go(q, { headers: { cookie: sess } }); const page = await consent.text();
  assert.match(page, /Connect Gemini, Sam\?/); assert.match(page, /can't publish anything/); assert.equal(consent.headers.get("x-frame-options") || "DENY", "DENY");
  const handle = page.match(/name="handle" value="([^"]+)"/)[1], cc = cookies(consent);
  const denied = await formPost("/authorize", [sess, ...cc].join("; "), { handle, decision: "deny" });
  assert.match(denied.headers.get("location"), /error=access_denied/);
  const consent2 = await go(q, { headers: { cookie: sess } }); const page2 = await consent2.text();
  const ok = await formPost("/authorize", [sess, ...cookies(consent2)].join("; "), { handle: page2.match(/name="handle" value="([^"]+)"/)[1], decision: "approve" });
  assert.equal(ok.status, 302); const code = new URL(ok.headers.get("location")).searchParams.get("code"); assert.ok(code);
  const tk = await (await go("/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id, redirect_uri: CB, resource: O + "/mcp" }) })).json();
  assert.ok(tk.access_token && tk.refresh_token, JSON.stringify(tk));

  let n = 0;
  const rpc = async (method, params) => { const r = await go("/mcp", { method: "POST", headers: { authorization: "Bearer " + tk.access_token, "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params }) }); return { status: r.status, body: r.status === 200 ? await r.json() : null }; };
  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "gemini", version: "1" } })).status, 200);
  const tools = (await rpc("tools/list", {})).body.result.tools;
  assert.deepEqual(tools.map((x) => x.name), ["check_brief", "design_sheet", "submit_brief", "get_draft", "start_here", "edit_demo", "send_for_approval", "my_demos", "log_contact", "follow_up_draft", "do_not_contact"]);
  const writes = ["submit_brief", "edit_demo", "send_for_approval", "log_contact", "do_not_contact"];
  assert.ok(tools.every((x) => x.annotations.readOnlyHint === !writes.includes(x.name)), "Gemini asks the rep before every write, and only those");
  const call = async (name, args) => (await rpc("tools/call", { name, arguments: args })).body.result;
  const guide = (await call("start_here", {})).content[0].text;
  assert.match(guide, /Sam/); assert.ok(!/\{\{[A-Z]+\}\}/.test(guide), "the guide is filled in for this rep"); assert.match(guide, /submit_brief/); assert.match(guide, /# Brief guide/);
  const brief = read("gemini-app/omni-pitch/brief-example.json");
  const bad = await call("check_brief", { brief_json: '{"schema":"omni-brief/1"}' });
  assert.equal(bad.structuredContent.ok, false); assert.ok(bad.structuredContent.problems.some((p) => /owner/.test(p)));
  assert.equal((await call("check_brief", { brief_json: brief })).structuredContent.ok, true);
  const refused = await call("submit_brief", { brief_json: '{"schema":"omni-brief/1"}' });
  assert.equal(refused.isError, true, "a brief with problems is never sent");
  const sent = await call("submit_brief", { brief_json: brief, note: "Owner free after 2" });
  assert.match(sent.content[0].text, /Building the demo for Linden Lane Studio/); assert.match(sent.content[0].text, /Nothing goes to Chris until you say so/);
  const sid = sent.structuredContent.id;
  assert.match(sent.structuredContent.addPhotos, new RegExp("^https://preview\\.example\\.com/add/" + sid + "$"));
  assert.equal((await call("submit_brief", { brief_json: brief })).structuredContent.duplicate, true, "a retried send isn't a second brief");

  // Photos from the phone: signed-in rep, same origin, images only.
  const photo = (body, type = "image/jpeg", cookie = sess, origin = O) => go("/_inbox/photo/" + sid, { method: "POST", headers: { cookie, origin, "content-type": type }, body });
  assert.equal((await photo(new Uint8Array([1, 2, 3]), "text/html")).status, 415);
  assert.equal((await photo(new Uint8Array([1, 2, 3]), "image/jpeg", "")).status, 401);
  assert.equal((await photo(new Uint8Array([1, 2, 3]), "image/jpeg", sess, "https://evil.example")).status, 403);
  const big = new Uint8Array(200 * 1024).fill(7);
  assert.equal((await photo(big)).status, 200);
  assert.match(await (await go("/add/" + sid, { headers: { cookie: sess } })).text(), /Photos for Linden Lane Studio/);
  assert.match(await (await go("/add/" + sid)).text(), /Sign in to add photos/);
  const mine = await (await go("/_inbox/mine", { headers: { cookie: sess } })).json();
  assert.equal(mine.submissions[0].status, "received"); assert.equal(mine.submissions[0].photos, 1);
  assert.ok(!JSON.stringify(mine).includes('"brief"'), "the rep's list doesn't echo the whole brief");

  // The reviewer machine's feed: unsigned or stale requests fail; signed ones see the brief and the photo, bytes intact.
  assert.equal((await go("/_ops/pending")).status, 401);
  const opsFetch = (u, init) => go(u, init);
  const ops = opsClient({ host: "preview.example.com", keyFile, fetchImpl: opsFetch });
  const pend = await ops.pending(); assert.equal(pend.length, 1); assert.ok(!("brief" in pend[0]));
  const full = await ops.sub(sid); assert.equal(full.brief.business.name, "Linden Lane Studio"); assert.equal(full.note, "Owner free after 2");
  const ph = await ops.photo(sid, 1); assert.equal(ph.bytes.length, big.length); assert.equal(ph.bytes[100], 7);
  const otherKey = path.join(TMP, "other-key.pem"); ensureOpsKey(otherKey);
  await assert.rejects(opsClient({ host: "preview.example.com", keyFile: otherKey, fetchImpl: opsFetch }).pending(), /401/, "another machine's key is refused");
  assert.equal((await ops.status(sid, { status: "planning", from: ["received"] })).ok, true);
  assert.equal((await ops.status(sid, { status: "planning", from: ["received"] })).ok, false, "a claim works once");
  // The rep's loop: a draft goes up, only its rep can open it, edits queue, send hands it to the reviewer.
  assert.match((await call("edit_demo", { change: "x" })).content[0].text, /isn't ready yet/, "no edits before the first build");
  await ops.draftReset(sid);
  await ops.draftPut(sid, "index.html", Buffer.from("<!doctype html><title>Draft</title><script src=\"app.js\"></script>"), "text/html");
  await ops.draftPut(sid, "img/hero.jpg", Buffer.alloc(150 * 1024, 5), "image/jpeg");
  await ops.status(sid, { status: "draft", draft: { v: 1, files: 2 }, repPlan: { summary: "Their site with booking.", checks: ["Check the brow prices"] } });
  const gd = await call("get_draft", {});
  assert.equal(gd.structuredContent.preview, `${O}/draft/${sid}/`); assert.match(gd.content[0].text, /Check the brow prices/);
  const dr = await go(`/draft/${sid}/`, { headers: { cookie: sess } }); assert.equal(dr.status, 200); assert.match(await dr.text(), /<title>Draft/);
  assert.equal((await (await go(`/draft/${sid}/img/hero.jpg`, { headers: { cookie: sess } })).arrayBuffer()).byteLength, 150 * 1024, "chunked files come back whole");
  assert.equal((await go(`/draft/${sid}/app.js?v=1`, { headers: { cookie: sess } })).status, 200, "kit files come from /_kit/");
  assert.match(await (await go(`/draft/${sid}/`)).text(), /Sign in to see your demo build/, "drafts are behind the rep's sign-in");
  // The design sheet: made from a brief before it's sent, for the rep's own eyes, printable.
  const sheetBrief = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  sheetBrief.photos.push({ url: "https://linden-lane.example.com/img/chair.jpg", use: "space", caption: "Chair by the window" }, { url: "javascript:alert(1)", use: "gallery" }, { url: "https://linden-lane.example.com/v.mp4", use: "video" });
  const ds = await call("design_sheet", { brief_json: JSON.stringify(sheetBrief) });
  assert.ok(!ds.isError, ds.content[0].text); const sheetUrl = ds.structuredContent.url; assert.match(sheetUrl, /^https:\/\/preview\.example\.com\/sheet\/s[0-9a-f]{16}\/$/);
  const sh = await go(sheetUrl, { headers: { cookie: sess } }); assert.equal(sh.status, 200);
  const shHtml = await sh.text();
  assert.match(shHtml, /Linden Lane Studio/); assert.match(shHtml, /Chair by the window/); assert.match(shHtml, /#c29a4b/); assert.match(shHtml, /Save as PDF/); assert.match(shHtml, /Still needed/);
  assert.ok(!/javascript:/.test(shHtml), "only https pictures"); assert.match(sh.headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(await (await go(sheetUrl)).text(), /Sign in to see your design sheet/, "sheets are behind the rep's sign-in");
  assert.equal((await go(`${O}/sheet/s0000000000000000/`, { headers: { cookie: sess } })).status, 404);
  assert.equal((await go(`/draft/${sid}/api/tts`, { headers: { cookie: sess } })).status, 404);
  // The reviewer's signed preview link (agency app decision page): opens with no sign-in, trades for a cookie scoped to
  // this draft; expired, over-long, wrong-key or other-draft links are refused.
  {
    const { reviewLink } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-ops.mjs")).href);
    const link = reviewLink(keyFile, "preview.example.com", sid);
    const r0 = await go(link.replace("https://preview.example.com", O), { redirect: "manual" });
    assert.equal(r0.status, 302); const ck = r0.headers.get("set-cookie");
    assert.match(ck, new RegExp(`Path=/draft/${sid}/;.*HttpOnly`)); assert.match(ck, /Secure/);
    const rc = ck.split(";")[0];
    const r1 = await go(`/draft/${sid}/`, { headers: { cookie: rc } }); assert.equal(r1.status, 200); assert.match(await r1.text(), /<title>Draft/);
    assert.equal((await go(`/draft/${sid}/img/hero.jpg`, { headers: { cookie: rc } })).status, 200, "the page's pictures load with the cookie");
    const bad = async (u, why) => assert.match(await (await go(u.replace("https://preview.example.com", O), { redirect: "manual" })).text(), /Sign in to see your demo build/, why);
    await bad(reviewLink(keyFile, "preview.example.com", sid, { nowMs: Date.now() - 8 * 86400e3 }), "an expired link is refused");
    await bad(reviewLink(keyFile, "preview.example.com", sid, { ttlMs: 30 * 86400e3 }), "a link longer than 7 days is refused");
    const other = path.join(TMP, "rv-other.pem"); ensureOpsKey(other);
    await bad(reviewLink(other, "preview.example.com", sid), "another key's link is refused");
    await bad(link.replace(`/draft/${sid}/`, `/draft/w000000-0000000000/`), "a link for one draft never opens another");
  }
  await assert.rejects(ops.draftPut(sid, "../x", Buffer.from("x"), "text/plain"), /40[01]/, "no path escapes");
  const e1 = await call("edit_demo", { change: "Brow tint is $40" });
  assert.equal(e1.structuredContent.status, "editing");
  await call("edit_demo", { change: "Headline about walk-ins" });
  const pend2 = await ops.pending(); assert.ok(pend2.some((p) => p.id === sid && p.status === "editing"), "edits reach the reviewer's machine");
  assert.match((await call("send_for_approval", {})).content[0].text, /still being made/, "can't send mid-edit");
  await ops.status(sid, { status: "draft", editsDone: 1 });
  assert.equal((await call("get_draft", {})).structuredContent.status, "editing", "a second change still to do keeps it editing");
  await ops.status(sid, { status: "draft", editsDone: 2, editProblem: "" });
  assert.equal((await ops.sub(sid)).edits.map((e) => e.text).join("|"), "Brow tint is $40|Headline about walk-ins");
  const sentR = await call("send_for_approval", { note: "Owner wants gold" });
  assert.match(sentR.content[0].text, /Sent Linden Lane Studio to Chris/);
  assert.ok((await ops.pending()).some((p) => p.id === sid && p.status === "review"), "the reviewer's machine hears about the send");
  await ops.status(sid, { status: "review", seen: true });
  assert.ok(!(await ops.pending()).some((p) => p.id === sid), "once seen, it leaves the queue");
  assert.match((await call("edit_demo", { change: "y" })).content[0].text, /with the reviewer now/);
  await ops.status(sid, { status: "live", url: "https://evil.example/x" });
  const afterEvil = (await call("my_demos", {})).structuredContent.submissions[0];
  assert.equal(afterEvil.url, null, "only links on the hub's own host reach the rep");
  // Several leads at once: a second brief builds alongside; with two going, a change without a name asks which one,
  // and the business name picks it.
  const second = await call("submit_brief", { brief_json: brief.replace(/Linden Lane Studio/g, "Maple Row Barbers") });
  assert.ok(!second.isError, second.content[0].text); const sid2 = second.structuredContent.id; assert.notEqual(sid2, sid);
  await ops.status(sid2, { status: "draft", draft: { v: 1, files: 1 } });
  await ops.status(sid, { status: "draft" });
  const which = await call("edit_demo", { change: "bigger logo" });
  assert.equal(which.isError, true); assert.match(which.content[0].text, /Which one\?[\s\S]*Maple Row Barbers[\s\S]*Linden Lane Studio|Which one\?[\s\S]*Linden Lane Studio[\s\S]*Maple Row Barbers/);
  assert.equal(which.structuredContent.which.length, 2);
  const named = await call("edit_demo", { id: "maple row barbers", change: "bigger logo" });
  assert.ok(!named.isError, named.content[0].text); assert.equal(named.structuredContent.id, sid2, "the business name picks the demo");
  assert.match((await call("get_draft", { id: "Linden" })).content[0].text, /^Linden Lane Studio/, "part of the name works too");
  await ops.status(sid2, { status: "denied", note: "test lead" });
  // The reviewer builds one for the rep from their machine: a signed submit, filed under the rep, on the rep's list.
  const viaOps = await ops.submit({ rep: "sam", brief_json: brief.replace(/Linden Lane Studio/g, "Oak Street Nails"), send: true });
  assert.equal(viaOps.ok, true, JSON.stringify(viaOps));
  const full3 = await ops.sub(viaOps.id); assert.equal(full3.rep, "sam"); assert.equal(full3.autoSend, true); assert.equal(full3.byReviewer, true);
  assert.match((await call("my_demos", {})).content[0].text, /Oak Street Nails/, "it's on the rep's list");
  assert.equal((await ops.submit({ rep: "nobody", brief_json: brief })).error, "no such rep");
  assert.equal((await ops.submit({ rep: "sam", brief_json: "{}" })).ok, false, "a bad brief is refused");
  assert.equal((await go("/_ops/submit", { method: "POST", body: "{}" })).status, 401, "unsigned submits are refused");
  await ops.status(viaOps.id, { status: "denied", note: "test" });
  await ops.status(sid, { status: "review" });
  // Live: the rep can still ask for changes (no id needed); the live link stays, and a turned-down update says why.
  await ops.status(sid, { status: "live", url: "https://preview.example.com/linden/", updateNote: "" });
  const le = await call("edit_demo", { change: "Gift cards in the hero" });
  assert.ok(!le.isError, le.content[0].text); assert.match(le.content[0].text, /live link stays as it is/);
  assert.ok((await ops.pending()).some((p) => p.id === sid && p.status === "editing"), "the edit reaches the reviewer's machine");
  await ops.status(sid, { status: "draft", editsDone: 99 });
  assert.match((await call("send_for_approval", {})).content[0].text, /Publishing your update[\s\S]*preview\.example\.com\/linden\//, "after the first approval the rep's update goes live when sent");
  const hubSrc = read("scripts/pitch-hub.mjs");
  assert.match(hubSrc, /d\?\.status === "live-update" && cfg\.repLiveEdits !== false\) selfPublish = d/, "the listener publishes a live demo's update itself");
  assert.match(hubSrc, /decide\(cfg, selfPublish\.id, "approve"/);
  await ops.status(sid, { status: "live", url: "https://preview.example.com/linden/", updateNote: "Keep the old hero" });
  assert.match((await call("my_demos", {})).content[0].text, /didn't take your last update: Keep the old hero/);
  await ops.status(sid, { status: "denied", note: "They closed in November" });
  const md = await call("my_demos", {});
  assert.match(md.content[0].text, /Not going out: They closed in November/);
  // The hub's own connection limit answers a tool call with words Gemini reads out, naming it as the MCP limit.
  env.LIMITER = { limit: async () => ({ success: false }) };
  const lim = await call("my_demos", {});
  assert.equal(lim.isError, true); assert.match(lim.content[0].text, /MCP connection limit/); assert.match(lim.content[0].text, /isn't the design studio's usage limit/);
  assert.equal((await rpc("tools/list", {})).status, 429, "anything else gets a plain 429");
  delete env.LIMITER;
  // Visits, follow-ups and the do-not-contact list on a live demo.
  hub.demos["oak-1234"] = { rep: "sam", name: "Oak Street Nails", expiresAt: null, liveAt: new Date().toISOString(), contact: { phone: "(415) 555-0142" }, biz: { owner: "Dana Reyes", address: { line2: "Portland, OR 97214" } } };
  const beacon = (o, headers = {}) => go("/oak-1234/api/seen", { method: "POST", headers: { origin: O, ...headers }, body: JSON.stringify(o) });
  const oak = async () => (await call("my_demos", {})).structuredContent.live.find((d) => d.id === "oak-1234");
  assert.equal((await go("/oak-1234/api/seen")).status, 204, "a link preview's GET counts nothing");
  assert.equal((await beacon({ open: 1 }, { origin: "https://evil.example" })).status, 403);
  await beacon({ open: 1 }, { cookie: sess });
  assert.match((await oak()).seen, /Not opened yet/, "the rep's own visit doesn't count");
  const b1 = await beacon({ open: 1 }); assert.equal(b1.status, 204); assert.equal(b1.headers.get("set-cookie"), null, "no cookie for a visitor");
  await beacon({ depth: 100, name: "Dana", ip: "1.2.3.4" }); await beacon({ book: 1 }); await beacon({ depth: 7 });
  assert.match((await oak()).seen, /^Opened 1 time, last on \d{4}-\d\d-\d\d\. Someone read to the bottom, tried booking\.$/);
  assert.ok(!JSON.stringify((await ops.activity())).includes("1.2.3.4"), "nothing but counts is kept");
  assert.match((await call("follow_up_draft", { id: "oak" })).content[0].text, /no postal address/, "no email draft without the address US law asks for");
  hub.postalAddress = "12 Main St, Springfield, IL 62701";
  const m1 = await call("follow_up_draft", { id: "Oak Street Nails" });
  assert.ok(!m1.isError, m1.content[0].text); assert.match(m1.structuredContent.body, /Hi Dana,[\s\S]*oak-1234[\s\S]*12 Main St[\s\S]*Reply "stop"/); assert.match(m1.content[0].text, /send it yourself/);
  assert.match((await call("log_contact", { id: "oak", how: "email" })).content[0].text, /Next follow-up from/);
  assert.match((await call("follow_up_draft", { id: "oak" })).content[0].text, /Next follow-up from/, "not before it's due");
  await call("log_contact", { id: "oak", how: "call" }); await call("log_contact", { id: "oak", how: "text" });
  assert.match((await call("follow_up_draft", { id: "oak" })).content[0].text, /which is the most/);
  assert.match((await call("log_contact", { id: "oak", how: "text" })).content[0].text, /4 contacts, more than the 3/);
  const linden = JSON.parse(brief).business;
  assert.ok(!(await call("do_not_contact", { business: "the " + linden.name.toUpperCase() + ", LLC", why: "asked on the phone" })).isError);
  for (const tool of ["check_brief", "submit_brief"]) { const r = await call(tool, { brief_json: brief }); assert.equal(r.isError, true, tool); assert.match(r.content[0].text, /do-not-contact list \("asked on the phone"\)/); }
  assert.equal((await ops.submit({ rep: "sam", brief_json: brief })).ok, false, "the reviewer's own submit is stopped too");
  await call("do_not_contact", { business: "Someone else", phone: "+1 415 555 0142" });
  assert.equal((await oak()).followUp.state, "never", "one matching phone number is enough");
  assert.equal((await ops.dnc()).list.length, 2);
  assert.equal((await ops.dnc({ op: "remove", business: linden.name })).ok, true, "the reviewer can take a business off");
  assert.equal((await call("check_brief", { brief_json: brief })).structuredContent.ok, true);
  assert.equal((await go("/_ops/dnc", { method: "POST", body: "{}" })).status, 401);
  const page1 = await (await go("/_inbox/mine", { headers: { cookie: sess } })).json(); assert.match(page1.live[0].seen, /Opened 1 time/);
  delete hub.demos["oak-1234"];
  // Revoke (epoch bump) ends the Gemini connection too.
  hub.reps.sam.epoch = 1;
  assert.equal((await rpc("tools/list", {})).status, 401);
});

await t("contact rules: list matches, follow-up timing, US email rules, still-trading check, visit note on the page", async () => {
  const C = await imp("scripts/lib/contact-rules.mjs"), D = 864e5, now = Date.parse("2026-12-20T12:00:00Z");
  const list = [C.dncEntry({ business: "Café Luna & Co.", phone: "(415) 555-0100" }, now)];
  for (const q of [{ business: "cafe luna and co" }, { business: "Other", phone: "+1 415-555-0100" }]) assert.ok(C.dncMatch(list, q), JSON.stringify(q));
  for (const q of [{ business: "Cafe Lunar" }, { business: "" }, { phone: "555" }, {}]) assert.equal(C.dncMatch(list, q), null, JSON.stringify(q));
  assert.throws(() => C.dncEntry({ why: "x" }), /business name, its phone number or its email/);
  const at = (...days) => days.map((d) => ({ how: "text", at: now - d * D }));
  assert.equal(C.followUp({ contacts: [], now }).state, "send"); assert.equal(C.followUp({ contacts: at(3), now }).state, "wait");
  assert.equal(C.followUp({ contacts: at(4), now }).state, "due"); assert.equal(C.followUp({ contacts: at(30, 20, 10), now }).state, "done");
  assert.equal(C.followUp({ contacts: at(4), now, blocked: list[0] }).state, "never");
  const good = C.followUpDraft({ business: "Luna", owner: "Ana", rep: "Sam", url: "https://x.example/l/", contacts: 1, postalAddress: "1 Main St, Reno, NV 89501", country: "US" });
  assert.deepEqual(good.bad, []); assert.deepEqual(good.unknown, []);
  assert.equal(C.followUpDraft({ business: "Luna", url: "u", postalAddress: "x", country: "unknown" }).unknown.length, 1);
  const no = C.emailFaults({ subject: "Re: your site", body: "Hello", postalAddress: "1 Main St, Reno, NV 89501" }).bad.join(" ");
  assert.match(no, /postal address is missing/); assert.match(no, /no way to say no/); assert.match(no, /not a reply/);
  assert.equal(C.countryOf({ line2: "Portland, OR 97214" }), "US"); assert.equal(C.countryOf({ line2: "Leeds LS1 4AP" }), "unknown");
  const tc = (p) => C.tradingCheck(p, now);
  assert.match(tc({ stage: "called", trading: { closed: true } }).errors[0], /permanently closed/);
  assert.match(tc({ stage: "cold", trading: { lastActive: "2026-05-01" } }).errors[0], /Call them first/);
  assert.deepEqual(tc({ stage: "called", trading: { lastActive: "2026-05-01" } }), { errors: [], warnings: [] });
  assert.deepEqual(tc({ stage: "cold", trading: { lastActive: "2026-12-01" } }), { errors: [], warnings: [] });
  assert.equal(tc({ stage: "cold" }).warnings.length, 1); assert.match(tc({ stage: "cold", trading: { lastActive: "2027-05-01" } }).errors[0], /must be a past date/);
  const { countVisits } = await imp("scripts/lib/hub-build.mjs"), pg = countVisits("<body><footer>x</footer></body>");
  assert.match(pg, /Visits to this preview are counted[^<]*<\/p><\/footer><script src="seen\.js" defer>/);
});

await t("demo hub agent runs keep the reviewer's own Claude Code hooks out (unless hub.json says hooks: true)", async () => {
  const src = read("scripts/lib/hub-agent.mjs");
  assert.match(src, /a\.hooks \? \[\] : \["--settings", JSON\.stringify\(\{ disableAllHooks: true \}\)\]/);
  assert.match(src, /"--strict-mcp-config"/); assert.match(src, /"--no-session-persistence"/);
});

await t("auto-sourcing: logo, photos and video are found in a business page (structured data, og tags, icons, img, video); trackers skipped; logo colour read", async () => {
  const S = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-source.mjs")).href);
  const html = `<html><head><meta property="og:image" content="/share.jpg"><link rel="apple-touch-icon" sizes="180x180" href="/icon-180.png">
    <script type="application/ld+json">{"@type":"HairSalon","logo":"https://cdn.example/logo.png","image":["https://cdn.example/a.jpg",{"url":"https://cdn.example/b.jpg"}],"subjectOf":{"@type":"VideoObject","contentUrl":"https://cdn.example/tour.mp4"}}</script></head>
    <body><img class="site-logo" src="/hdr-logo.png"><img src="/x.jpg" srcset="/s.jpg 400w, /l.jpg 1600w" alt="The salon floor"><img src="https://www.facebook.com/tr?id=1">
    <div style="background-image:url('/bg.webp')"></div><video><source src="/reel.mp4" type="video/mp4"></video><iframe src="https://www.youtube.com/embed/abc123"></iframe></body></html>`;
  const h = S.harvest(html, "https://salon.example/");
  assert.deepEqual(h.logos.map((x) => x.url), ["https://cdn.example/logo.png", "https://salon.example/icon-180.png", "https://salon.example/hdr-logo.png"]);
  for (const u of ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg", "https://salon.example/share.jpg", "https://salon.example/l.jpg", "https://salon.example/bg.webp"]) assert.ok(h.photos.some((x) => x.url === u), u);
  assert.ok(!h.photos.some((x) => /facebook/.test(x.url)), "tracking pixels skipped");
  assert.deepEqual(h.videos.map((x) => x.url), ["https://cdn.example/tour.mp4", "https://salon.example/reel.mp4"]);
  assert.equal(h.embeds.length, 1);
  if (hasFF) {
    const lp = path.join(TMP, "logo-col.png");
    spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0xb03a2e:s=200x80", "-frames:v", "1", lp]);
    const hex = S.logoColour(lp, TMP);
    assert.ok(hex && parseInt(hex.slice(1, 3), 16) > 150 && parseInt(hex.slice(3, 5), 16) < 90, "the logo's red comes out: " + hex);
  }
});


await t("design layer: a demo's own look splices into the kit page; scripts, outside URLs and lost booking hooks are refused", async () => {
  const D = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-design.mjs")).href);
  const kit = D.kitSite();
  assert.deepEqual(D.checkDesign({ "site.html": kit }), [], "the kit's own site passes");
  assert.match(kit, /id="svcTabs"[\s\S]*\{\{agency\}\}/);
  const bad = D.checkDesign({ "site.html": kit.replace('id="svcMenu"', "").replace(/data-book/g, "data-x") + '<img src="https://evil.example/a.png" onerror="x()"><script>1</script>',
    "design.css": "@import url(https://evil.example/a.css); #bookDlg{display:none} .h{background:url(https://evil.example/b.png)}", "head.html": '<script src="https://evil.example/x.js"></script>' });
  for (const re of [/<script>/, /event handler/, /evil\.example\/a\.png/, /svcMenu/, /no Book button/, /imports/, /hides part of booking/, /evil\.example\/b\.png/, /head\.html may only/])
    assert.ok(bad.some((p) => re.test(p)), `refused: ${re}`);
  assert.deepEqual(D.checkDesign({ "site.html": kit.replace("<main>", '<main><img src="img/hero.jpg" alt="">'), "design.css": ".a{background:url(img/hero.jpg)}", "head.html": '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link href="https://fonts.googleapis.com/css2?family=Fraunces" rel="stylesheet">' }), [], "local pictures and Google Fonts are fine");
  const out = path.join(TMP, "dsplice"), dz = path.join(TMP, "dsplice-design");
  fs.mkdirSync(dz, { recursive: true });
  fs.writeFileSync(path.join(dz, "site.html"), kit.replace('<section class="hero"', '<section class="hero magazine"'));
  fs.writeFileSync(path.join(dz, "design.css"), ".magazine{min-height:100dvh}");
  fs.writeFileSync(path.join(dz, "head.html"), '<link href="https://fonts.googleapis.com/css2?family=Fraunces" rel="stylesheet">');
  spawnSync(process.execPath, [path.join(SKILL, "scripts/omni-demo-scaffold.mjs"), "--biz", path.join(SKILL, "templates/omni-demo/business.example.json"), "--out", out, "--design", dz, "--force"], { encoding: "utf8" });
  const page = fs.readFileSync(path.join(out, "public/index.html"), "utf8");
  assert.match(page, /class="hero magazine"/); assert.match(page, /family=Fraunces[\s\S]*design\.css\?v=/);
  assert.ok(page.indexOf("design.css") > page.indexOf("brand.css"), "the design loads last");
  assert.match(page, /id="bookDlg"[\s\S]*id="omni"/, "booking and Omni-App are untouched");
  assert.ok(!/\{\{\w+\}\}/.test(page), "tokens in the design are filled");
  // Scroll motion: data-sc-* in the design brings the vendored scroll-craft engine and its mount file, nothing else.
  fs.writeFileSync(path.join(dz, "site.html"), kit.replace('<section class="hero"', '<section class="hero" data-sc-act="pin" data-sc-span="2"'));
  spawnSync(process.execPath, [path.join(SKILL, "scripts/omni-demo-scaffold.mjs"), "--biz", path.join(SKILL, "templates/omni-demo/business.example.json"), "--out", out, "--design", dz, "--force"], { encoding: "utf8" });
  const mp = fs.readFileSync(path.join(out, "public/index.html"), "utf8");
  assert.ok(fs.existsSync(path.join(out, "public/scrollcraft.js")) && fs.readFileSync(path.join(out, "public/scrollcraft.js"), "utf8") === fs.readFileSync(path.join(CORE, "vendor/scroll-craft/engine/scrollcraft.js"), "utf8"), "the engine is the vendored file, byte for byte");
  assert.match(mp, /omni\.js\?v=\d+"><\/script>\n<script src="scrollcraft\.js[^"]*"><\/script>\n<script src="sc-mount\.js/); assert.match(mp, /scrollcraft\.css\?v=[\s\S]*design\.css\?v=/);
  assert.deepEqual(D.checkDesign({ "site.html": kit.replace("<main>", '<main data-sc-act="scrub" data-sc-scrub="img/clip.mp4">') }), []);
  assert.ok(D.checkDesign({ "site.html": kit.replace("<main>", '<main data-sc-scrub="https://evil.example/c.mp4">') }).some((p) => /through scroll-craft/.test(p)), "scroll-craft can't load outside files");
  // craft-lint (creative-studio's slop and engine-bug linter) gates the design files.
  assert.ok(D.craftLint({ "design.css": ".a{transition:all .2s}" }, path.join(TMP, "dlint")).some((p) => /slop-transition-all/.test(p)));
  assert.deepEqual(D.craftLint({ "design.css": ".a{transition:opacity .2s}" }, path.join(TMP, "dlint")), []);
  // The two limits read differently.
  const A = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-agent.mjs")).href);
  assert.equal(A.limitOf("Claude AI usage limit reached|1767225600").resets, "2026-01-01T00:00:00.000Z");
  assert.equal(A.limitOf("5-hour limit reached ∙ resets 3pm").resets, "3pm");
  assert.equal(A.limitOf("the site didn't build"), null);
  const cm = A.creativeLimitMessage({ resets: "3pm" }, "the design change");
  assert.match(cm, /^Creative usage limit reached/); assert.match(cm, /resets 3pm/); assert.match(cm, /Nothing is lost/); assert.match(cm, /isn't the Gemini connection/);
  const lr = D.designEdit({}, path.join(TMP, "dlimit"), "x", { rebuild: () => ({ ok: true }), shootFn: () => ({ cantRun: true }), agent: () => ({ ok: false, limit: { resets: "9pm" } }) });
  assert.equal(lr.ok, false); assert.match(lr.problems[0], /Creative usage limit reached.*design change.*resets 9pm/s);
  fs.rmSync(dz, { recursive: true });
  spawnSync(process.execPath, [path.join(SKILL, "scripts/omni-demo-scaffold.mjs"), "--biz", path.join(SKILL, "templates/omni-demo/business.example.json"), "--out", out, "--force"], { encoding: "utf8" });
  assert.ok(!fs.existsSync(path.join(out, "public/design.css")) && !fs.existsSync(path.join(out, "public/scrollcraft.js")), "dropping the design drops its stylesheet and the engine");
  assert.ok(!/magazine/.test(fs.readFileSync(path.join(out, "public/index.html"), "utf8")));
});

await t("multi-run: several leads build at once; state saves merge per demo across processes; one submission never runs twice at once", async () => {
  const hub = path.join(TMP, "mhub");
  fs.mkdirSync(hub, { recursive: true });
  fs.writeFileSync(path.join(hub, "hub.json"), JSON.stringify({ host: "preview.example.com", reps: {} }));
  process.argv.push("--hub", hub);
  const H = await import(pathToFileURL(path.join(SKILL, "scripts/pitch-hub.mjs")).href + "?mhub=" + Date.now());
  process.argv.splice(-2, 2);
  // Three-way merge: untouched entries keep what's on disk, changed ones win, deletions stick.
  const m = H.mergeState({ demos: { a: { v: 1 }, b: { v: 1 }, c: { v: 1 } } }, { demos: { a: { v: 2 }, b: { v: 1 } } }, { demos: { a: { v: 1 }, b: { v: 9 }, c: { v: 1 }, d: { v: 1 } }, omni: { x: 1 } });
  assert.deepEqual(m.demos, { a: { v: 2 }, b: { v: 9 }, d: { v: 1 } }); assert.deepEqual(m.omni, { x: 1 });
  // Real processes saving at the same moment: every one's demo is there at the end.
  const url = pathToFileURL(path.join(SKILL, "scripts/pitch-hub.mjs")).href;
  const script = `const H = await import(${JSON.stringify(url)}); const k = process.argv.at(-3);
    for (let i = 0; i < 15; i++) { const s = H.loadState(); s.demos[k + i] = { by: k, i }; H.saveState(s); }`;
  const kids = ["p", "q", "r", "s"].map((k) => new Promise((res) => {
    const c = spawn(process.execPath, ["--input-type=module", "-e", script, k, "--hub", hub], { stdio: ["ignore", "ignore", "pipe"] });
    let err = ""; c.stderr.on("data", (d) => (err += d)); c.on("exit", (code) => res({ code, err }));
  }));
  for (const r of await Promise.all(kids)) assert.equal(r.code, 0, r.err);
  const st = JSON.parse(fs.readFileSync(path.join(hub, "state.json"), "utf8"));
  assert.equal(Object.keys(st.demos).length, 60, "no run's save was lost to another's");
  assert.ok(!fs.readdirSync(hub).some((f) => f.endsWith(".tmp") || f.endsWith(".lock")), "no temp or lock files left behind");
  // The scheduler: up to max at once, one submission never twice at once, repeats of a waiting job collapse.
  const live = new Set(); let peak = 0; const ran = []; const gates = [];
  const run = (id, why) => new Promise((res) => { live.add(id); peak = Math.max(peak, live.size); ran.push(`${id}:${why}`); gates.push(() => { live.delete(id); res({}); }); });
  const R = H.makeRunner({ max: 3, run });
  for (const id of ["A", "B", "C", "D"]) R.add(id, "new");
  R.add("A", "edit"); R.add("A", "edit"); R.add("D", "new");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(R.running().sort(), ["A", "B", "C"], "three at once"); assert.deepEqual(R.waiting().sort(), ["A", "D"]);
  while (gates.length) { gates.shift()(); await new Promise((r) => setTimeout(r, 10)); }
  assert.equal(peak, 3); assert.deepEqual(ran.filter((x) => x.startsWith("A")), ["A:new", "A:edit"], "A's edit waited for A's build and ran once");
  assert.equal(ran.filter((x) => x === "D:new").length, 1, "a repeated job runs once");
  // A run marker from a live process keeps a second run of the same submission off, and approve waits for that demo.
  fs.mkdirSync(path.join(hub, "runs"), { recursive: true });
  const sleeper = spawn(process.execPath, ["-e", "setTimeout(()=>{},5000)"], { stdio: "ignore" });
  fs.writeFileSync(path.join(hub, "runs", "w1.json"), JSON.stringify({ pid: sleeper.pid, why: "edit", demo: "demo-1" }));
  assert.ok(H.demosInRun().has("demo-1"));
  assert.deepEqual(await H.handleOne({}, {}, "w1", "edit", { log: () => {} }), { retry: 20e3 }, "the other run holds it");
  const s1 = H.loadState(); s1.demos["demo-1"] = { id: "demo-1", status: "ready" }; H.saveState(s1);
  const dec = await H.decide({}, "demo-1", "approve", "", {});
  sleeper.kill();
  assert.equal(dec.ok, false); assert.match(dec.message, /being rebuilt right now/);
  const src = read("scripts/pitch-hub.mjs");
  assert.match(src, /if \(demosInRun\(\)\.has\(id\)\) return \{ ok: false, message: "That demo is being rebuilt right now/);
  assert.match(src, /spawn\(process\.execPath, \[fileURLToPath\(import\.meta\.url\), "work", id, why/, "each job runs in its own process");
  assert.match(src, /writeJson\(mine, \{ pid: process\.pid, why: "rebuild", demo: id/, "a rebuild holds only its own demo, not the publish lock");
  assert.doesNotMatch(src, /lock\("rebuild"\)/);
  const skill = read("gemini-app/omni-pitch/SKILL.md");
  assert.match(skill, /Several leads at once[\s\S]*business name in `id`/);
});

await t("demo hub Gemini intake, local side: first build goes to the rep as a draft, their edits rebuild it, send puts it on the review page, Edit and Deny", async () => {
  const hub = path.join(TMP, "lhub");
  fs.mkdirSync(hub, { recursive: true });
  fs.writeFileSync(path.join(hub, "hub.json"), JSON.stringify({ host: "preview.example.com", worker: "demo-hub", agency: "Acme", reviewer: "Chris", reel: false, demoCheck: false, agent: { off: true }, reps: { sam: { name: "Sam", emails: ["sam@example.com"] } } }));
  process.argv.push("--hub", hub);
  const H = await import(pathToFileURL(path.join(SKILL, "scripts/pitch-hub.mjs")).href + "?lhub=" + Date.now());
  process.argv.splice(-2, 2);
  const cfg = H.loadCfg();
  const brief = JSON.parse(read("gemini-app/omni-pitch/brief-example.json"));
  const sid = "w261215-0123456789";
  const jpg = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0x7a5c45:s=1600x1000", "-frames:v", "1", "-f", "mjpeg", "-"], { maxBuffer: 1 << 24 }).stdout;
  const sent = [], drafts = new Map(), hubSub = { id: sid, rep: "sam", at: Date.now(), status: "received", business: brief.business.name, brief, note: "Owner free after 2", photos: 1, edits: [] };
  const fake = { sub: async () => structuredClone(hubSub), photo: async () => ({ type: "image/jpeg", bytes: jpg }), pending: async () => [],
    status: async (id, body) => { sent.push({ id, ...body }); return { ok: true }; },
    draftReset: async () => drafts.clear(), draftPut: async (id, p, bytes) => void drafts.set(p, Buffer.from(bytes)) };
  // The reviewer's own files (pitch-hub submit --photos) wait under _staged/<business> and join the build.
  const stagedDir = path.join(hub, "web", "_staged", "linden-lane-studio");
  fs.mkdirSync(stagedDir, { recursive: true }); fs.writeFileSync(path.join(stagedDir, "logo.png"), spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=white:s=400x400", "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], { maxBuffer: 1 << 24 }).stdout);
  const r = await H.processWeb(cfg, fake, sid, { log: () => {} });
  assert.equal(r.status, "review", JSON.stringify(r));
  assert.ok(fs.existsSync(path.join(hub, "web", sid, "photo-1.jpg")), "the phone photo came down");
  assert.ok(fs.existsSync(path.join(hub, "web", sid, "logo.png")) && !fs.existsSync(stagedDir), "staged files moved into the build");
  assert.match(read("scripts/pitch-hub.mjs"), /if \(arg\("photos"\)\) \{[\s\S]*"_staged", slugify\(name\)/, "submit --photos stages by business name");
  let st = H.loadState(), d = st.demos[r.id];
  assert.equal(d.stage, "draft", "the first build is the rep's to look at, not the reviewer's yet");
  assert.ok(drafts.has("index.html") && drafts.has("img/hero.jpg") && !drafts.has("app.js"), "the demo's own files go up; kit files don't");
  assert.ok(d.plan && d.plan.by === "checks", "a plan even without the agent");
  await H.flushOutbox(cfg, fake);
  assert.deepEqual(sent.map((x) => x.status), ["planning", "draft"]);
  assert.equal(sent[1].draft.files, drafts.size); assert.ok(sent[1].repPlan.summary.includes("Linden Lane Studio"));
  // rebuild: the same demo goes through the whole first build again (AI pictures included), same id and link.
  let imCalls = 0;
  const rb = await H.processWeb(cfg, fake, sid, { log: () => {}, fresh: true, imagery: async (c, dir, o) => { imCalls++; assert.equal(o.first, true); return { made: [], notes: [], spentUsd: 0 }; } });
  assert.equal(rb.status, "review"); assert.equal(rb.id, r.id, "same demo, same link"); assert.equal(imCalls, 1, "the AI picture step runs again");
  await H.flushOutbox(cfg, fake);
  // The rep asks Gemini for two changes; the listener makes them in one rebuild.
  hubSub.status = "editing"; hubSub.edits = [{ n: 1, text: "headline about booking speed" }, { n: 2, text: "warmer" }];
  let seen = "";
  const revise = (c, b, instr) => { seen = instr; return { ok: true, brief: { ...b, business: { ...b.business, copy: { ...b.business.copy, headline: "Brows and colour, <em>booked in a minute</em>" } } }, changes: ["new headline"] }; };
  const e = await H.applyRepEdits(cfg, fake, sid, { revise, log: () => {} });
  assert.equal(e.status, "draft"); assert.equal(seen, "headline about booking speed\nwarmer");
  assert.match(drafts.get("index.html").toString(), /booked in a minute/, "the rep's preview shows the change");
  await H.flushOutbox(cfg, fake);
  assert.deepEqual(sent.at(-1).editsDone, 2); assert.equal(sent.at(-1).editProblem, "");
  hubSub.editsDone = 2;
  assert.equal((await H.applyRepEdits(cfg, fake, sid, { revise })).status, "nothing", "nothing to do twice");
  hubSub.edits.push({ n: 3, text: "price the brow tint at $999" });
  assert.equal((await H.applyRepEdits(cfg, fake, sid, { revise: () => ({ ok: false, problems: ["needs a source"] }), log: () => {} })).status, "edit-failed");
  await H.flushOutbox(cfg, fake);
  assert.match(sent.at(-1).editProblem, /needs a source/); assert.equal(sent.at(-1).status, "draft");
  // A look change goes to the design agent (stubbed: it edits files in its folder like the real one). Its first try adds
  // a script and is thrown away; the second passes, and the rep's preview carries the new design.
  const D = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-design.mjs")).href);
  hubSub.editsDone = 3; hubSub.edits.push({ n: 4, text: "black background, hero full screen, gold buttons" });
  let tries = 0, asked = "";
  const agent = (c, prompt, schema, ms, o) => {
    tries++; asked = prompt;
    assert.equal(o.tools, "Read,Edit,Write,Glob,Grep"); assert.ok(fs.existsSync(path.join(o.cwd, "REFERENCE/design-layer.md")), "the design rules are in its folder");
    for (const k of ["scroll-craft/SKILL.md", "scroll-craft/references/taste.md", "creative-studio/SKILL.md", "creative-studio/references/design-layer.md", "creative-studio/workflows/08-web-ui.md", "pitch-studio/workflows/01-demo-site.md", "nano-banana-3/SKILL.md", "premium-kit/components.html", "premium-kit/tokens.css", "premium-kit/brands/luxe.css"])
      assert.ok(fs.existsSync(path.join(o.cwd, "REFERENCE/skills", k)), `the agent studies ${k}`);
    assert.ok(!fs.existsSync(path.join(o.cwd, "REFERENCE/skills/scroll-craft/scripts")) && !fs.existsSync(path.join(o.cwd, "REFERENCE/skills/creative-studio/scripts")), "no scripts handed over");
    assert.ok(!fs.readdirSync(path.join(o.cwd, "REFERENCE/skills/premium-kit/brands")).some((x) => /local/.test(x)), "private brand overlays stay out");
    assert.match(prompt, /REFERENCE\/skills\/[\s\S]*hallmark for direction[\s\S]*scroll-craft/);
    const site = fs.readFileSync(path.join(o.cwd, "site.html"), "utf8").replace(/<script>.*<\/script>/, "").replace('<section class="hero"', '<section class="hero hero-full"');
    fs.writeFileSync(path.join(o.cwd, "site.html"), tries === 1 ? site + "<script>alert(1)</script>" : site);
    fs.writeFileSync(path.join(o.cwd, "design.css"), "body{background:#0b0b0b;color:#f3ead8} .hero-full{min-height:100dvh}");
    return { ok: true, out: { summary: "Dark and full screen.", changes: ["black background", "full-screen hero"], not_done: [] } };
  };
  const design = (c, dir, v, o) => D.designEdit(c, dir, v, { ...o, agent, shootFn: () => ({ cantRun: true }) });
  const lookRevise = (c, b) => ({ ok: true, brief: b, changes: [], visual: "black background, hero full screen, gold buttons" });
  const ve = await H.applyRepEdits(cfg, fake, sid, { revise: lookRevise, design, log: () => {} });
  assert.equal(ve.status, "draft", JSON.stringify(ve)); assert.equal(tries, 2, "the scripted try was rejected and retried");
  assert.match(asked, /rejected[\s\S]*<script>/, "the retry is told what was wrong");
  assert.match(drafts.get("index.html").toString(), /hero hero-full[\s\S]*design\.css|design\.css[\s\S]*hero hero-full/, "the preview has the new markup and stylesheet");
  assert.match(drafts.get("design.css").toString(), /#0b0b0b/);
  assert.ok(!/alert\(1\)/.test(drafts.get("index.html").toString()), "the rejected try never reaches the page");
  assert.match(drafts.get("index.html").toString(), /id="bookDlg"/, "booking is still the kit's");
  // A later brief edit rebuilds the page and keeps the design.
  hubSub.editsDone = 4; hubSub.edits.push({ n: 5, text: "headline about walk-ins" });
  await H.applyRepEdits(cfg, fake, sid, { revise, design, log: () => {} });
  assert.match(drafts.get("index.html").toString(), /hero-full[\s\S]*booked in a minute|booked in a minute[\s\S]*hero-full/, "words and look together");
  hubSub.editsDone = 5;
  // A request sent while one is being made joins it: one design pass for both, and both count as done.
  hubSub.edits.push({ n: 6, text: "logo bigger" });
  let designs = 0, designAsk = "", revisions = [];
  const foldRevise = (c, b, instr) => {
    revisions.push(instr);
    if (revisions.length === 1) hubSub.edits.push({ n: 7, text: "plain black hero" });   // arrives mid-run
    return { ok: true, brief: b, changes: [], visual: instr };
  };
  const foldDesign = (c, dir, v) => { designs++; designAsk = v; return { ok: true, changes: ["done"], notDone: [] }; };
  const fe = await H.applyRepEdits(cfg, fake, sid, { revise: foldRevise, design: foldDesign, log: () => {} });
  assert.equal(fe.status, "draft"); assert.deepEqual(revisions, ["logo bigger", "plain black hero"]);
  assert.equal(designs, 1, "one design pass for both requests"); assert.match(designAsk, /1\. logo bigger[\s\S]*2\. plain black hero[\s\S]*later one wins/);
  await H.flushOutbox(cfg, fake);
  assert.equal(sent.at(-1).editsDone, 7, "the folded request counts as done");
  hubSub.editsDone = 7;
  assert.equal((await H.applyRepEdits(cfg, fake, sid, { revise: foldRevise, design: foldDesign })).status, "nothing", "the folded request isn't made twice");
  // Not on the review page until the rep sends it.
  assert.equal(H.loadState().demos[r.id].stage, "draft");
  H.markForReview(sid, "Owner wants gold");
  st = H.loadState(); d = st.demos[r.id];
  assert.equal(d.stage, "review"); assert.equal(d.sentNote, "Owner wants gold");
  // The reviewer's Edit and Deny.
  const e2 = await H.editDemo(cfg, r.id, "lead with walk-ins", { revise });
  assert.equal(e2.ok, true, e2.message); assert.equal(H.loadState().demos[r.id].edits.length, 7, "six from the rep (the refused one not counted, the folded one counted), one from the reviewer");
  assert.equal((await H.editDemo(cfg, r.id, "  ")).ok, false, "an empty instruction does nothing");
  H.rejectDemo(cfg, H.loadState(), r.id, "They closed in November");
  await H.flushOutbox(cfg, fake);
  assert.deepEqual(sent.at(-1), { id: sid, status: "denied", note: "They closed in November" });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(hub, "outbox.json"), "utf8")), [], "the outbox drains");
  // Once it's live the rep can keep editing: the change is a new version for review and the live site stays up.
  const stFile = path.join(hub, "state.json"), live = JSON.parse(fs.readFileSync(stFile, "utf8"));
  Object.assign(live.demos[r.id], { status: "live", stage: "review", liveAt: "2026-12-16T10:00:00Z" });
  fs.writeFileSync(stFile, JSON.stringify(live));
  hubSub.status = "editing"; hubSub.edits.push({ n: 6, text: "headline about gift cards" });
  assert.equal((await H.applyRepEdits(cfg, fake, sid, { revise, log: () => {} })).status, "draft");
  d = H.loadState().demos[r.id];
  assert.equal(d.status, "live-update", "an edit to a live demo waits for approval"); assert.equal(d.stage, "draft"); assert.equal(d.pendingSubmission, sid);
  H.markForReview(sid); assert.equal(H.loadState().demos[r.id].stage, "review");
  const s3 = H.loadState(); H.rejectDemo(cfg, s3, r.id, "Keep the old headline"); fs.writeFileSync(stFile, JSON.stringify(s3));   // decide() saves
  await H.flushOutbox(cfg, fake);
  assert.equal(H.loadState().demos[r.id].status, "live", "turning down the update leaves the live demo up");
  assert.equal(sent.at(-1).status, "live"); assert.equal(sent.at(-1).updateNote, "Keep the old headline"); assert.match(sent.at(-1).url, /^https:\/\/preview\.example\.com\//);
}, { needs: "ffmpeg" });

await t("demo hub agent: plain plan without the CLI; the Gemini skill sends through the app and keeps email as the fallback", async () => {
  const A = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-agent.mjs")).href);
  const { normalize } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/brief-core.mjs")).href);
  const b = normalize(JSON.parse(read("gemini-app/omni-pitch/brief-example.json")));
  const p = A.planBrief({ agent: { off: true } }, b, { notes: ["no logo"] });
  assert.equal(p.by, "checks"); assert.match(p.agentProblem, /turned off/); assert.ok(p.risks.includes("no logo"));
  assert.equal(A.reviseBrief({ agent: { off: true } }, b, "x").ok, false);
  assert.equal(A.planBrief({ agent: { cmd: path.join(TMP, "no-such-claude") } }, b).by, "checks", "a missing CLI falls back");
  const skill = read("gemini-app/omni-pitch/SKILL.md");
  for (const w of ["check_brief", "submit_brief", "get_draft", "edit_demo", "send_for_approval", "my_demos", "{{INTAKE}}", "{{HUB}}", "Shaping the build"]) assert.ok(skill.includes(w), "skill lacks " + w);
  assert.ok(!/practi[cs]e call|talking points|play the owner/i.test(skill), "the skill is about building demos, not call coaching");
  assert.match(skill, /Never guess one/);
  const outDir = path.join(TMP, "gskill");
  const mk = node([path.join(SKILL, "../../scripts/make-gemini-skill.mjs"), "--rep", "Sam", "--intake", "in@example.com", "--hub", "preview.example.com", "--out", outDir]);
  assert.equal(mk.status, 0, mk.stderr);
  const built = fs.readFileSync(path.join(outDir, "omni-pitch-sam/SKILL.md"), "utf8");
  assert.ok(built.includes("preview.example.com") && built.includes("in@example.com") && !/\{\{[A-Z]+\}\}/.test(built));
  assert.equal(node([path.join(SKILL, "../../scripts/make-gemini-skill.mjs"), "--rep", "Sam", "--hub", "bad host", "--out", outDir]).status, 2);
});

await t("AI pictures: nothing runs without a spend grant; the plan runs under the per-demo cap, charges the grant first, reviews and fixes, and the next build makes the plate the hero", async () => {
  const I = await imp("scripts/lib/hub-imagery.mjs");
  // Through a credential broker the generator is plain `node <…nano-banana-mcp…/plate.mjs> <job>`, which a broker
  // pattern like "node *nano-banana-mcp*" matches (a full path to node.exe never did, and refused every call).
  const echo = path.join(TMP, "echo-argv.mjs");
  fs.writeFileSync(echo, `const i = process.argv.indexOf("--"); console.log(JSON.stringify({ ok: false, error: JSON.stringify(process.argv.slice(i + 1)) }));`);
  const argv = JSON.parse(I.runPlate({ imagery: { runner: [process.execPath, echo, "--"] } }, "job.json").error);
  assert.equal(argv[0], "node"); assert.match(argv.slice(0, 2).join(" "), /^node \S*nano-banana-mcp\S*plate\.mjs$/); assert.equal(argv[2], "job.json");
  const demo = path.join(TMP, "imagery-demo");
  fs.mkdirSync(path.join(demo, "img"), { recursive: true });
  const ff = (out, size, col) => spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `color=c=${col}:s=${size}`, "-frames:v", "1", out]);
  ff(path.join(demo, "img/hero.jpg"), "1920x1080", "0x335577"); ff(path.join(demo, "img/owner.jpg"), "960x1200", "0x775533");
  fs.writeFileSync(path.join(demo, "photos.json"), JSON.stringify({ "img/hero.jpg": "hero: their space photo", "img/owner.jpg": "the owner, Sam" }));
  fs.writeFileSync(path.join(demo, "business.json"), "{}");
  // No approval set up: skipped, nothing generated.
  let calls = 0;
  const gen = (cfg, jf) => { calls++; const j = JSON.parse(fs.readFileSync(jf, "utf8")); spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x223344:s=640x360", "-frames:v", "1", "-f", "image2", "-c:v", "png", j.out]); seen.push(j); return { ok: true, out: j.out }; };
  const seen = [];
  const none = await I.makeImagery({ imagery: {} }, demo, { first: true, generate: gen });
  assert.equal(none.ok, false); assert.match(none.skipped, /spend approval/); assert.equal(calls, 0);
  // A grant with room: the plan's jobs run, each charged before its call; refs resolve to their photos and @earlier images.
  let charged = 0; const gate = { ok: true, take: (usd) => { charged += usd; return charged <= 0.5; } };
  const plan = { why: "their room, merged", jobs: [
    { name: "hero", purpose: "hero", caption: "the salon", prompt: "P1", refs: ["REFERENCE/photos/hero.jpg", "REFERENCE/photos/owner.jpg", "../../etc/passwd"], aspectRatio: "16:9" },
    { name: "hero-mobile", purpose: "hero phone", caption: "the salon", prompt: "P2", refs: ["@hero"], aspectRatio: "9:16" } ] };
  let asks = 0;
  const agent = (cfg, prompt, schema, timeout, opts) => {
    asks++;
    assert.equal(opts.tools, "Read,Glob,Grep"); assert.ok(fs.existsSync(path.join(opts.cwd, "REFERENCE/photos/owner.jpg")) && fs.existsSync(path.join(opts.cwd, "REFERENCE/hero-recipe.md")));
    if (schema.properties.jobs) { assert.match(prompt, /Budget: \$1\.00/); return { ok: true, out: plan }; }
    return { ok: true, out: { verdicts: asks === 2 ? [{ name: "hero", ok: false, problem: "seam", fix: "Keep everything; soften the seam." }, { name: "hero-mobile", ok: true }] : [{ name: "hero", ok: true }, { name: "hero-mobile", ok: true }] } };
  };
  const r = await I.makeImagery({ imagery: {} }, demo, { first: true, agent, generate: gen, gate });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(r.made, ["hero", "hero-mobile"]);
  assert.equal(calls, 3, "two jobs and one fix");
  assert.equal(seen[0].refs.length, 2, "only their photos, never a path outside the work folder");
  assert.ok(seen[1].refs[0].endsWith(path.join("imagery", "hero.jpg")), "@hero is the plate just made");
  assert.ok(seen[2].refs[0].endsWith(path.join("imagery", "hero.jpg")) && seen[2].prompt.startsWith("Keep everything"), "a fix edits the current picture");
  const m = JSON.parse(fs.readFileSync(path.join(demo, "imagery/manifest.json"), "utf8"));
  assert.ok(Math.abs(m.spentUsd - 3 * I.PRICE["2K"]) < 1e-6 && Math.abs(charged - m.spentUsd) < 1e-6, "every image charged to the grant and counted");
  // The per-demo cap holds across runs: at $1 a 4K job that would pass it is refused before any call or charge.
  m.spentUsd = 0.95; fs.writeFileSync(path.join(demo, "imagery/manifest.json"), JSON.stringify(m));
  const before = calls, chargedBefore = charged;
  const capped = await I.makeImagery({ imagery: {} }, demo, { direction: "a 4K team band", agent: () => ({ ok: true, out: { why: "x", jobs: [{ name: "band", purpose: "team", caption: "c", prompt: "p", refs: ["REFERENCE/photos/owner.jpg"], aspectRatio: "21:9", imageSize: "4K" }] } }), generate: gen, gate });
  // Real photos only: a job with no real photo behind it is skipped, unless the rep asked for generated pictures.
  const demo2 = path.join(TMP, "imagery-demo2"); fs.cpSync(demo, demo2, { recursive: true }); fs.rmSync(path.join(demo2, "imagery"), { recursive: true, force: true });
  let ran = 0; const gate2 = { ok: true, take: () => true };
  const gen2 = (c, jf) => { ran++; const j = JSON.parse(fs.readFileSync(jf, "utf8")); spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x223344:s=64x36", "-frames:v", "1", "-f", "image2", "-c:v", "png", j.out]); return { ok: true, out: j.out }; };
  const made2 = await I.makeImagery({ imagery: {} }, demo2, { direction: "a nicer team band", agent: (c, p, sch) => sch.required.includes("verdicts") ? { ok: true, out: { verdicts: [] } } : ({ ok: true, out: { why: "x", jobs: [{ name: "inv", purpose: "x", caption: "c", prompt: "p", refs: [], aspectRatio: "16:9" }] } }), generate: gen2, gate: gate2 });
  assert.equal(ran, 0); assert.match(made2.notes.join(" "), /wasn't made from one of their real photos/);
  const made3 = await I.makeImagery({ imagery: {} }, demo2, { direction: "generate a new picture of a spa room", agent: (c, p, sch) => sch.required.includes("verdicts") ? { ok: true, out: { verdicts: [] } } : ({ ok: true, out: { why: "x", jobs: [{ name: "inv2", purpose: "x", caption: "c", prompt: "p", refs: [], aspectRatio: "16:9" }] } }), generate: gen2, gate: gate2 });
  assert.equal(ran, 1, "asked for in so many words, it is made"); void made3;
  const logoOnly = path.join(TMP, "imagery-logo-only"); fs.mkdirSync(path.join(logoOnly, "img"), { recursive: true });
  fs.copyFileSync(path.join(demo, "img/owner.jpg"), path.join(logoOnly, "img/logo.png"));
  fs.writeFileSync(path.join(logoOnly, "photos.json"), JSON.stringify({ "img/logo.png": "their logo" }));
  const noReal = await I.makeImagery({ imagery: {} }, logoOnly, { first: true, agent: () => { throw new Error("the planner never runs"); }, generate: gen2, gate: gate2 });
  assert.match(noReal.skipped, /no real photos/); assert.equal(ran, 1);
  // A hero is never built from "their work" (clients); it needs their space or the owner.
  const workOnly = path.join(TMP, "imagery-work-only"); fs.mkdirSync(path.join(workOnly, "img"), { recursive: true });
  fs.copyFileSync(path.join(demo, "img/owner.jpg"), path.join(workOnly, "img/g4.jpg"));
  fs.writeFileSync(path.join(workOnly, "photos.json"), JSON.stringify({ "img/g4.jpg": "their work: a finished cut" }));
  const wk = await I.makeImagery({ imagery: {} }, workOnly, { first: true, agent: (c, p, sch) => sch.required.includes("verdicts") ? { ok: true, out: { verdicts: [] } } : { ok: true, out: { why: "x", jobs: [{ name: "hero", purpose: "hero", caption: "c", prompt: "p", refs: ["REFERENCE/photos/g4.jpg"], aspectRatio: "16:9" }] } }, generate: gen2, gate: gate2 });
  assert.equal(ran, 1, "no client close-up becomes the hero"); assert.match(wk.notes.join(" "), /space or the owner/);
  assert.equal(calls, before); assert.equal(charged, chargedBefore); assert.match(capped.notes.join(" "), /limit for this demo/);
  // A used-up grant stops the run.
  m.spentUsd = 0; fs.writeFileSync(path.join(demo, "imagery/manifest.json"), JSON.stringify(m));
  const spent = await I.makeImagery({ imagery: {} }, demo, { agent: () => ({ ok: true, out: { why: "x", jobs: [plan.jobs[0]] } }), generate: gen, gate: { ok: true, take: () => false } });
  assert.match(spent.notes.join(" "), /grant is used up/);
  // The build makes the plate the hero (desktop, phone, share card) and keeps the space photo for the place section.
  const H = await imp("scripts/lib/hub-images.mjs");
  const out = path.join(TMP, "imagery-img"); fs.mkdirSync(out, { recursive: true });
  const sp = (n) => { const p = path.join(TMP, `sp${n}.jpg`); ff(p, "1600x1200", "0x44" + n + n + "33"); return p; };
  const brief = { business: { name: "Sam's", owner: "Sam", team: [{ name: "Ana Ruiz" }, { name: "Bo" }] }, photos: [] };
  const sourced = [1, 2, 3, 4].map((n) => ({ use: "space", path: sp(n) })).concat([{ use: "owner", people: true, path: sp(5) }, { use: "team", caption: "Bo at her chair", path: sp(6) }, { use: "team", path: sp(7) }, { use: "gallery", path: sp(8) }, { use: "gallery", path: sp(9) }]);
  const res = await H.prepareImages({ brief, imgDir: out, workDir: path.join(TMP, "imagery-src"), brand: {}, fetchRemote: false, sourced, plates: { hero: path.join(demo, "imagery/hero.jpg"), heroMobile: path.join(demo, "imagery/hero-mobile.jpg") } });
  assert.equal(res.plated, true);
  assert.equal(res.place.length, 4, "all four space photos go to the place mosaic");
  assert.ok(res.owner && fs.existsSync(path.join(out, "owner.jpg")), "people photos are on the draft");
  assert.equal(res.team["Bo"].src, "img/t-1.jpg", "a caption naming the person wins"); assert.equal(res.team["Ana Ruiz"].src, "img/t-2.jpg");
  assert.equal(res.gallery.length, 2);
  assert.match(res.warnings.join(" "), /show people: they're on the draft/);
}, { needs: "ffmpeg" });

await t("auto-sourcing: a logo used as a cover or portrait is a graphic, never a photo; visible copy loses its em dashes", async () => {
  const S = await imp("scripts/lib/hub-source.mjs");
  const logo = path.join(TMP, "g-logo.png"), photo = path.join(TMP, "g-photo.jpg");
  spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=900x900", "-vf", "drawbox=x=300:y=300:w=300:h=300:color=red:t=fill", "-frames:v", "1", logo]);
  spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=900x900", "-vf", "noise=alls=60:allf=t", "-frames:v", "1", photo]);
  assert.equal(S.looksLikeGraphic(logo), true); assert.equal(S.looksLikeGraphic(photo), false);
  // A flat-looking photo from a person slot is only the logo when its address says logo (a portrait once became the logo).
  assert.match(read("scripts/lib/hub-source.mjs"), /else if \(k && \/logo\|brand\|wordmark\/i\.test\(c\.url\) && !out\.photos\.some/);
  const { toBusiness, normalize } = await imp("scripts/omni-brief.mjs");
  const b = normalize(JSON.parse(read("gemini-app/omni-pitch/brief-example.json")));
  b.business.copy = { ...(b.business.copy || {}), tagline: "Textures in Madison — cuts and weaves" };
  assert.equal(toBusiness(b).tagline, "Textures in Madison, cuts and weaves");
}, { needs: "ffmpeg" });

await t("demo floor: a built page below the floor is sent back (missing sections, unused photos, generic headings); the kit page with full data passes", async () => {
  const D = await imp("scripts/lib/hub-design.mjs");
  const photos = { "img/hero.jpg": "hero", "img/p1.jpg": "space", "img/p2.jpg": "space", "img/p3.jpg": "space", "img/owner.jpg": "the owner", "img/g1.jpg": "their work", "img/g2.jpg": "their work" };
  const biz = { about: { title: "x" }, team: [{ name: "Ana Ruiz" }], address: { line1: "12 Main St" } };
  const words = Array(120).fill("real").join(" ");
  const thin = `<!-- @design:site --><main><section class="hero"><img src="img/hero.jpg"><h1>Hi</h1></section><section id="menu"><h2>Our services</h2></section><section id="visit"><a href="tel:1">call</a> 12 Main St</section></main><!-- /@design:site -->`;
  const p = D.floorCheck(thin, "", photos, biz);
  for (const re of [/photos aren't on the page/, /place section/, /meet-the-owner/, /Ana Ruiz/, /generic heading.*Our services/, /words on the page/, /sections for the material/]) assert.ok(p.some((x) => re.test(x)), "missing: " + re + " in " + p.join(" | "));
  const full = `<!-- @design:site --><main><section class="hero"><img src="img/hero.jpg"><h1>Short cuts with a following in Madison</h1></section><section id="menu"><h2>Cuts, colour and weaves</h2><img src="img/g1.jpg"><img src="img/g2.jpg"></section><section class="ground place" id="place"><h2>Two chairs and a window on Main</h2><img src="img/p1.jpg"><img src="img/p2.jpg"><img src="img/p3.jpg"></section><section class="about" id="about"><img src="img/owner.jpg"><h2>Twenty years behind the chair</h2><h3>Ana Ruiz</h3><p>${words}</p></section><section id="visit"><a href="tel:1">call</a> 12 Main St</section></main><!-- /@design:site -->`;
  assert.deepEqual(D.floorCheck(full, "", photos, biz), []);
  assert.ok(read("references/demo-floor.md").includes("floorCheck"));
});

await t("demo hub: approve opens only from a real terminal; new files carry no private names", () => {
  // Its own hub, so this runs the same with or without the ffmpeg tests before it.
  const hub = path.join(TMP, "tty-hub"), inbox = path.join(TMP, "tty-inbox"); fs.mkdirSync(inbox, { recursive: true });
  assert.equal(hubRun(["init", "--host", "preview.example.com", "--inbox", inbox, "--rep", "Sam:sam@example.com", "--agency", "Test Agency"], hub).status, 0);
  const r = node([path.join(SKILL, "scripts/pitch-hub.mjs"), "approve", "--hub", hub], { input: "" });
  assert.equal(r.status, 3, "approve must refuse without a TTY: " + r.stdout + r.stderr);
  const banned = new RegExp(["omni" + "sdr", "cd" + "sec", "salon" + "-remake"].join("|"), "i");
  for (const f of ["scripts/pitch-hub.mjs", "scripts/lib/hub-build.mjs", "scripts/lib/hub-images.mjs", "scripts/lib/hub-imagery.mjs", "scripts/lib/hub-omniapp.mjs", "scripts/lib/hub-design.mjs", "references/demo-floor.md", "templates/omni-hub/src/worker.js", "templates/omni-hub/wrangler.toml", "templates/omni-hub/apps-script.gs", "templates/omni-hub/src/access.js", "templates/omni-hub/src/inbox.js", "templates/omni-hub/src/sheet.js", "templates/omni-hub/public/_auth/auth.js", "templates/omni-hub/public/_auth/account.js", "templates/omni-hub/public/_auth/briefs.js", "templates/omni-hub/public/_auth/photos.js", "scripts/lib/hub-agent.mjs", "scripts/lib/hub-ops.mjs", "scripts/lib/brief-core.mjs", "scripts/lib/vendor-mcp-oauth.mjs", "gemini-app/omni-pitch/SKILL.md", "templates/omni-demo/src/site.js", "references/demo-hub.md"])
    assert.ok(!banned.test(read(f)), f + " names a private name");
});

await t("agency app link: demo events in the app's strict shape, signed; decisions applied once, failures retried, acks sent", async () => {
  const crypto = await import("node:crypto");
  const { ensureOpsKey } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-ops.mjs")).href);
  const { omniClient, omniSync, pendingEvents, omniType } = await import(pathToFileURL(path.join(SKILL, "scripts/lib/hub-omniapp.mjs")).href);
  const keyFile = path.join(TMP, "omni-app-key.pem"), pub = ensureOpsKey(keyFile);
  const cfg = { host: "preview.example.com", reps: { sam: { name: "Sam" } } };
  const state = { demos: {
    a: { id: "a", slug: "a-salon", name: "A Salon", city: "Nashville", rep: "sam", status: "ready", stage: "review", builtAt: "2026-12-15T10:00:00Z", people: true, imageryUsd: 0.1 },
    b: { id: "b", slug: "b-spa", name: "B Spa", rep: "sam", status: "ready", stage: "draft", builtAt: "2026-12-15T11:00:00Z" },
    c: { id: "c", slug: "c-cuts", name: "C Cuts", status: "live", liveAt: "2026-12-14T09:00:00Z", expiresAt: "2027-01-13T09:00:00Z" },
    d: { id: "d", slug: "d", name: "D", status: "retired", retiredAt: "2026-12-15T12:00:00Z" },
  } };
  assert.equal(omniType(state.demos.d).type, "demo.revoked");
  const allowed = new Set(["event_id", "type", "at", "demo"]), demoKeys = new Set(["id", "slug", "name", "city", "rep", "preview_url", "reel_url", "imagery_usd", "people", "expires_at", "note"]);
  const evs = pendingEvents(cfg, state);
  assert.deepEqual(evs.map((e) => e.type).sort(), ["demo.live", "demo.review", "demo.revoked", "demo.submitted"]);
  for (const e of evs) {
    assert.ok(Object.keys(e).every((k) => allowed.has(k)) && Object.keys(e.demo).every((k) => demoKeys.has(k)), `only the app's fields: ${JSON.stringify(e)}`);
    assert.match(e.at, /Z$|[+-]\d\d:\d\d$/); assert.ok(e.demo.slug);
    for (const v of Object.values(e.demo)) assert.notEqual(v, null, "optional fields are left out, never null");
  }
  const live = evs.find((e) => e.type === "demo.live");
  assert.equal(live.demo.preview_url, "https://preview.example.com/c/"); assert.ok(live.demo.expires_at);
  assert.equal(evs.find((e) => e.type === "demo.review").demo.preview_url, undefined, "no https preview before it's live");
  assert.equal(evs.find((e) => e.type === "demo.review").demo.rep, "Sam");
  const withPrev = pendingEvents(cfg, state, { preview: (d) => (d.id === "a" ? "https://preview.example.com/draft/w1/?rv=1.x" : "http://127.0.0.1/x") });
  assert.equal(withPrev.find((e) => e.type === "demo.review").demo.preview_url, "https://preview.example.com/draft/w1/?rv=1.x", "a review event carries the signed draft link");
  assert.equal(withPrev.find((e) => e.type === "demo.submitted").demo.preview_url, undefined, "only review events, only https");
  // A fake app that checks every signature the way the app does (base64url, METHOD\npath\nts\nsha256hex(body)).
  const pk = crypto.createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: pub }, format: "jwk" });
  const got = [], acks = []; let decisions = [{ id: "a", act: "approve", note: "", approver: "Alex", approvalId: "ap1", at: "x" }, { id: "b", act: "reject", note: "thin", approver: "Alex", approvalId: "ap2", at: "x" }, { id: "zz", act: "approve", approvalId: "ap3" }];
  const fetchImpl = async (url, init) => {
    const u = new URL(url), body = init.body || "", ts = init.headers["x-ops-ts"];
    const ok = crypto.verify(null, Buffer.from(`${init.method}\n${u.pathname}\n${ts}\n${crypto.createHash("sha256").update(body).digest("hex")}`), pk, Buffer.from(init.headers["x-ops-sig"], "base64url"));
    if (!ok) return new Response("bad sig", { status: 401 });
    if (u.pathname === "/hooks/demo-hub/events") { got.push(JSON.parse(body)); return new Response("{}"); }
    if (u.pathname === "/hooks/demo-hub/decisions") return Response.json({ decisions });
    if (u.pathname === "/hooks/demo-hub/decisions/ack") { acks.push(...JSON.parse(body).approvalIds); return new Response("{}"); }
    return new Response("", { status: 404 });
  };
  const client = omniClient({ origin: "https://app.example.com/", keyFile, fetchImpl });
  const calls = [];
  const decide = async (id, act, note, who) => {
    calls.push([id, act, who.approvalId]);
    if (act === "reject") return { ok: false, message: "busy" };   // retried next round, not acked
    state.demos[id] = { ...state.demos[id], status: "approved", approvedAt: "2026-12-15T13:00:00Z", expiresAt: "2027-01-14T13:00:00Z", decidedBy: who.approver };
    return { ok: true };
  };
  const r1 = await omniSync(cfg, state, { client, decide });
  assert.equal(got.length >= 5, true, "four states then the approved one");
  assert.ok(got.some((e) => e.type === "demo.approved" && e.demo.id === "a"));
  assert.deepEqual(calls, [["a", "approve", "ap1"], ["b", "reject", "ap2"]], "an unknown demo is never decided");
  assert.deepEqual(acks.sort(), ["ap1", "ap3"], "the failed reject isn't acked; the unknown one is dropped");
  assert.equal(r1.applied, 1);
  // Next round: nothing new to send; the ack for ap1 was lost, so it comes back and is acked without applying again.
  got.length = 0; acks.length = 0; calls.length = 0;
  decisions = [{ id: "a", act: "approve", approvalId: "ap1" }];
  await omniSync(cfg, state, { client, decide });
  assert.equal(got.length, 0, "a state is sent once");
  assert.deepEqual(calls, [], "applied once"); assert.deepEqual(acks, ["ap1"]);
  // Briefs: once per change, only for demos the app knows, a refused one isn't retried until it changes.
  const briefs = [], briefStatus = { a: 200, b: 422 };
  const bFetch = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/hooks/demo-hub/briefs") { const b = JSON.parse(init.body); briefs.push(b.demo_id); assert.ok(b.brief && Object.keys(b).length === 2); return new Response("{}", { status: briefStatus[b.demo_id] || 404 }); }
    return fetchImpl(url, init);
  };
  const bClient = omniClient({ origin: "https://app.example.com", keyFile, fetchImpl: bFetch });
  const files = { a: { schema: "omni-brief/1", v: 1 }, b: { schema: "omni-brief/1" }, zz: { schema: "omni-brief/1" } };
  decisions = [];
  await omniSync(cfg, state, { client: bClient, decide, briefOf: (id) => files[id] || null });
  assert.deepEqual(briefs.sort(), ["a", "b", "c", "d"].filter((x) => files[x]), "only demos the app knows, each once");
  briefs.length = 0;
  await omniSync(cfg, state, { client: bClient, decide, briefOf: (id) => files[id] || null });
  assert.deepEqual(briefs, [], "unchanged briefs aren't sent again; a refused one waits for a change");
  files.a.v = 2;
  await omniSync(cfg, state, { client: bClient, decide, briefOf: (id) => files[id] || null });
  assert.deepEqual(briefs, ["a"], "a changed brief goes again");
  // A refused event (400 with paths) is parked until its demo changes and doesn't hold up the others.
  const s2 = { demos: { p: { id: "p", slug: "p", name: "P", status: "ready", stage: "draft", builtAt: "2026-12-15T09:00:00Z" }, q: { id: "q", slug: "q", name: "Q", status: "ready", stage: "draft", builtAt: "2026-12-15T10:00:00Z" } } };
  const evGot = [], logs = [];
  const eFetch = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/hooks/demo-hub/events") { const e = JSON.parse(init.body); evGot.push(e.demo.id); return e.demo.id === "p" ? Response.json({ error: "invalid", paths: ["demo.name"] }, { status: 400 }) : new Response("{}"); }
    if (u.pathname === "/hooks/demo-hub/decisions") return Response.json({ decisions: [] });
    return new Response("{}");
  };
  const eClient = omniClient({ origin: "https://app.example.com", keyFile, fetchImpl: eFetch });
  await omniSync(cfg, s2, { client: eClient, decide, log: (m) => logs.push(m) });
  assert.deepEqual(evGot, ["p", "q"], "the refused one doesn't block the next");
  assert.ok(logs.some((m) => m.includes("HTTP 400 (demo.name)")), "the failing path is logged");
  evGot.length = 0;
  await omniSync(cfg, s2, { client: eClient, decide });
  assert.deepEqual(evGot, [], "not retried every minute");
  s2.demos.p.builtAt = "2026-12-15T12:00:00Z";
  await omniSync(cfg, s2, { client: eClient, decide });
  assert.deepEqual(evGot, ["p"], "goes again once the demo changes");
  // Another machine's key is refused.
  const other = path.join(TMP, "omni-other.pem"); ensureOpsKey(other);
  await assert.rejects(omniClient({ origin: "https://app.example.com", keyFile: other, fetchImpl }).decisions(), /401/);
});

await t("the review page answers only itself: no other site, no borrowed name, no missing key", async () => {
  const http = await import("node:http"), { startReviewServer } = await import(pathToFileURL(path.join(SKILL, "scripts/pitch-hub.mjs")).href);
  const got = await startReviewServer({ business: "T", reviewer: "T" }), server = got.server || got, port = server.address().port;
  const ask = (o, body) => new Promise((r) => { const q = http.request({ host: "127.0.0.1", port, ...o }, (s) => { s.resume(); s.on("end", () => r(s.statusCode)); }); q.end(body); });
  try {
    assert.equal(await ask({ path: "/", headers: { host: "evil.example" } }), 403); assert.equal(await ask({ path: "/" }), 200);
    assert.equal(await ask({ path: "/act", method: "POST", headers: { origin: `http://127.0.0.1:${port}` } }, "{}"), 403, "no key");
    assert.equal(await ask({ path: "/act", method: "POST", headers: { origin: "https://evil.example", "x-key": "guess" } }, "{}"), 403);
    assert.equal(await ask({ path: "/preview/x/site" }), 404, "demo pages are on another port, so their scripts can't reach this one");
  } finally { server.close(); server.closeAllConnections?.(); }
});

await t("the demo receptionist: closed isn't full, no promises, nobody in two chairs", async () => {
  const rules = read("templates/omni-demo/public/rules.js"), store = read("templates/omni-demo/public/store.js");
  assert.match(rules, /OD\.isClosed\(d\) \? `We're closed on/); assert.ok(!/call you back today/.test(rules + store)); assert.match(store, /client: free\(/);
});

await t("a wordmark is made even when ffmpeg can't draw words (a Mac with Homebrew's ffmpeg)", async () => {
  const IM = await imp("scripts/lib/hub-images.mjs"), dir = fs.mkdtempSync(path.join(TMP, "wm-"));
  if (!IM.hasFfmpeg()) return;
  for (const drawText of [false, ...(IM.canDrawText() ? [true] : [])]) {
    const out = path.join(dir, `${drawText}.png`); await IM.wordmark(out, "Willow & <Fern>", dir, { drawText });
    assert.deepEqual(IM.probe(out), { w: 1515, h: 300 }); assert.equal(fs.readFileSync(out)[25], 6, "transparent"); assert.ok(fs.statSync(out).size > 5000, "has words on it");
  }
});
await t("two runs saving at once on Windows: a lock on its way out is waited for, a folder that can't be written is an error", () => {
  const go = (times) => node(["--input-type=module", "-e", `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
    const real = fs.writeFileSync; let left = ${times}, tries = 0; Atomics.wait = () => "timed-out";
    fs.writeFileSync = (f, ...a) => { if (String(f).endsWith(".state.lock") && (tries++, left-- > 0)) throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" }); return real(f, ...a); }; syncBuiltinESMExports();
    const H = await import(${JSON.stringify(pathToFileURL(path.join(SKILL, "scripts/pitch-hub.mjs")).href)}); console.log(H.withFileLock("state", () => "saved"), tries);`],
  { cwd: fs.mkdtempSync(path.join(TMP, "lock-")) });
  const ok = go(3); assert.equal(ok.stdout.trim(), "saved 4", ok.stderr); const never = go(1e9); assert.notEqual(never.status, 0); assert.match(never.stderr, /EPERM/);
});
await t("every script answers --help with its guide, not an error", () => {
  for (const dir of [path.join(SKILL, "scripts"), path.join(CORE, "scripts")]) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mjs"))) {
    if (dir !== path.join(SKILL, "scripts") && !fs.existsSync(path.join(SKILL, "scripts", f))) continue; // the core skill tests its own
    const r = node([path.join(dir, f), "--help"]); assert.equal(r.status, 0, `${f}: ${r.stderr}`); assert.ok(r.stdout.trim().length > 40, `${f} says nothing`); assert.equal(r.stderr, "", f);
  }
});
await t("old creative-studio paths forward here with their arguments, and say what to install when the add-on is missing", () => {
  const old = (f) => path.join(CORE, "scripts", f);
  for (const f of ["omni-brief.mjs", "omni-demo-approve.mjs", "omni-demo-deploy.mjs", "omni-demo-reel.mjs", "omni-demo-scaffold.mjs", "omni-demo-shots.mjs", "pitch-hub.mjs"]) assert.ok(fs.existsSync(old(f)), f);
  const biz = path.join(SKILL, "templates/omni-demo/business.example.json");
  const ok = node([old("omni-demo-scaffold.mjs"), "--biz", biz, "--check"]);
  assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /ok: 5 services/);
  const help = node([old("pitch-hub.mjs"), "help"]); assert.equal(help.status, 0); assert.match(help.stdout, /Demo hub/);
  const gone = node([old("omni-demo-scaffold.mjs"), "--biz", biz, "--check"], { env: { ...process.env, PITCH_STUDIO_SKILL: path.join(TMP, "nowhere") } });
  assert.equal(gone.status, 4); assert.match(gone.stderr, /plugin install pitch-studio/);
});

HX.done();
